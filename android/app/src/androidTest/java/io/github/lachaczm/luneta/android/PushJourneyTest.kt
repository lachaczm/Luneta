package io.github.lachaczm.luneta.android

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PushJourneyTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val app
    get() = instrumentation.targetContext.applicationContext as LunetaApp

  private val repo
    get() = app.repository

  private val manager
    get() = app.getSystemService(NotificationManager::class.java)

  private val http = OkHttpClient()

  private fun main(action: () -> Unit) = instrumentation.runOnMainSync(action)

  private fun token(): String {
    var failure: Exception? = null
    repeat(6) {
      try {
        return Tasks.await(FirebaseMessaging.getInstance().token, 30, TimeUnit.SECONDS)
      } catch (error: Exception) {
        failure = error
        Thread.sleep(3000)
      }
    }
    throw failure!!
  }

  private fun control(path: String): JsonObject =
      http.newCall(Request.Builder().url("http://127.0.0.1:8789$path").build()).execute().use {
          response ->
        val text = response.body!!.string()
        check(response.isSuccessful) { text }
        wireJson.parseToJsonElement(text).jsonObject
      }

  private fun waitFor(label: String, predicate: () -> Boolean) {
    val until = System.currentTimeMillis() + 90000
    while (System.currentTimeMillis() < until) {
      if (predicate()) return
      Thread.sleep(100)
    }
    fail(label + ": status=" + repo.state.value.status + ", error=" + repo.state.value.error)
  }

  private fun background() {
    main {
      app.startActivity(
          Intent(Intent.ACTION_MAIN)
              .addCategory(Intent.CATEGORY_HOME)
              .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }
    waitFor("activity in background") { !app.visible && repo.state.value.status == "offline" }
  }

  @Test
  fun actualFirebaseBackgroundDeliveryAndTap() {
    assumeTrue(InstrumentationRegistry.getArguments().getString("lunetaPush") == "true")
    assertTrue(BuildConfig.DEBUG)
    instrumentation.uiAutomation.grantRuntimePermission(
        app.packageName,
        Manifest.permission.POST_NOTIFICATIONS,
    )
    manager.cancelAll()
    pair()
    background()
    try {
      val completion = control("/push-completed")
      waitFor("actual background completion push") {
        manager.activeNotifications.any { it.tag == completion.s("eventId") }
      }
      val notification = manager.activeNotifications.first { it.tag == completion.s("eventId") }
      assertEquals(
          "Luneta",
          notification.notification.extras.getCharSequence("android.title").toString(),
      )
      notification.notification.contentIntent.send()
      waitFor("completion notification opened the shared conversation") {
        app.visible &&
            repo.state.value.status == "connected" &&
            repo.state.value.view?.s("selectedTabId") == completion.s("tabId")
      }
      manager.cancelAll()
      background()
      val approval = control("/push-approval")
      waitFor("actual background approval push") {
        manager.activeNotifications.any { it.tag == approval.s("eventId") }
      }
      manager.activeNotifications
          .first { it.tag == approval.s("eventId") }
          .notification
          .contentIntent
          .send()
      waitFor("approval notification opened pending decision") {
        app.visible && repo.state.value.view?.obj("chat")?.rows("approvals")?.isNotEmpty() == true
      }
      manager.cancelAll()
      background()
      Tasks.await(FirebaseMessaging.getInstance().deleteToken(), 30, TimeUnit.SECONDS)
      val freshToken = token()
      main { repo.setToken(freshToken) }
      PushRegistrationWorker.enqueue(app)
      waitFor("background token registration completed") {
        androidx.work.WorkManager.getInstance(app)
            .getWorkInfosForUniqueWork("luneta-push-registration")
            .get()
            .any { it.state == androidx.work.WorkInfo.State.SUCCEEDED }
      }
      val refreshed = control("/push-completed")
      waitFor("push after background token refresh") {
        manager.activeNotifications.any { it.tag == refreshed.s("eventId") }
      }
    } finally {
      manager.cancelAll()
      control("/revoke")
    }
  }

  private fun pair() {
    token()
    main {
      while (repo.state.value.hosts.isNotEmpty()) repo.forget()
      repo.language("pl")
    }
    control("/reset")
    val pair = control("/pair")
    assertTrue(pair.s("relay").startsWith("https://"))
    main {
      app.startActivity(
          Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
      repo.add(pair.toString())
      repo.foreground(true)
    }
    waitFor("pending desktop approval") { repo.state.value.status == "confirm" }
    control("/approve")
    waitFor("approved connection through public relay") { repo.state.value.status == "connected" }
    Thread.sleep(3000)
  }

  @Test
  fun deniedNotificationPermissionKeepsChatAvailable() {
    assumeTrue(InstrumentationRegistry.getArguments().getString("lunetaDenied") == "true")
    assertFalse(manager.areNotificationsEnabled())
    pair()
    background()
    try {
      control("/push-completed")
      Thread.sleep(10000)
      assertEquals(0, manager.activeNotifications.size)
      main {
        app.startActivity(
            Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
      }
      waitFor("chat works with notification permission denied") {
        repo.state.value.status == "connected" &&
            repo.state.value.view?.obj("chat")?.rows("turns")?.lastOrNull()?.rows("messages")?.any {
              it.s("text") == "Push QA"
            } == true
      }
      assertFalse(manager.areNotificationsEnabled())
    } finally {
      control("/revoke")
    }
  }
}
