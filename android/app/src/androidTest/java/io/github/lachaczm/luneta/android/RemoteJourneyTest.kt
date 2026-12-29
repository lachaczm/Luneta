package io.github.lachaczm.luneta.android

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RemoteJourneyTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val app
    get() = instrumentation.targetContext.applicationContext as LunetaApp

  private val repo
    get() = app.repository

  private val http = OkHttpClient()

  private fun control(path: String): JsonObject =
      http.newCall(Request.Builder().url("http://127.0.0.1:8788$path").build()).execute().use {
          response ->
        val text = response.body!!.string()
        check(response.isSuccessful) { text }
        wireJson.parseToJsonElement(text).jsonObject
      }

  private fun main(action: () -> Unit) = instrumentation.runOnMainSync(action)

  private fun waitFor(label: String, predicate: () -> Boolean) {
    val until = System.currentTimeMillis() + 20000
    while (System.currentTimeMillis() < until) {
      if (predicate()) return
      Thread.sleep(50)
    }
    fail(label + ": status=" + repo.state.value.status + ", error=" + repo.state.value.error)
  }

  @Test
  fun nativeTransportAndRemoteJourney() {
    assertTrue(BuildConfig.DEBUG)
    main {
      while (repo.state.value.hosts.isNotEmpty()) repo.forget()
      repo.language("pl")
    }
    control("/reset")
    val pair = control("/pair")
    main {
      val intent = Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      app.startActivity(intent)
      repo.add(pair.toString())
      repo.foreground(true)
    }
    waitFor("encrypted preapproval state") { repo.state.value.status == "confirm" }
    assertTrue(repo.state.value.view!!.rows("projects").isEmpty())
    control("/approve")
    waitFor("desktop approved") { repo.state.value.status == "connected" }
    val view = repo.state.value.view!!
    assertEquals(1, view.rows("projects").size)
    assertEquals("Projekt QA Łódź", view.rows("projects").first().s("name"))
    assertEquals("qa-model", view.obj("chat")!!.rows("models").first().s("name"))
    val tab = view.obj("chat")!!.s("tabId")
    main {
      repo.saveDraft(tab, "Wiadomość QA")
      repo.send("Wiadomość QA", "qa-model", "high")
    }
    waitFor("first response stream") {
      repo.state.value.view?.obj("chat")?.rows("turns")?.lastOrNull()?.rows("messages")?.any {
        it.s("text") == "Odpowiedź częściowa"
      } == true
    }
    waitFor("send acknowledged") { repo.state.value.outbox.isEmpty() }
    assertEquals("", repo.draft(tab))
    main { repo.send("Wskazówka QA", "qa-model", "high", true) }
    waitFor("steer acknowledged") { repo.state.value.outbox.isEmpty() }
    control("/complete")
    waitFor("stream finished") {
      repo.state.value.view?.obj("chat")?.rows("turns")?.lastOrNull()?.s("status") == "completed"
    }
    assertTrue(
        repo.state.value.view!!
            .obj("chat")!!
            .rows("turns")
            .last()
            .rows("messages")
            .last()
            .s("text")
            .contains("Русский")
    )
    control("/large")
    waitFor("large encrypted response reassembled") {
      repo.state.value.view?.obj("chat")?.rows("turns")?.lastOrNull()?.rows("messages")?.any {
        it.s("id") == "large" && it.s("text").length > 600000
      } == true
    }
    control("/approval")
    waitFor("approval delivered") {
      repo.state.value.view?.obj("chat")?.rows("approvals")?.isNotEmpty() == true
    }
    val approval = repo.state.value.view!!.obj("chat")!!.rows("approvals").first()
    main { repo.decide(approval, true, emptyMap()) }
    waitFor("approval completed") {
      repo.state.value.view?.obj("chat")?.rows("approvals")?.isEmpty() == true
    }
    main { repo.stop() }
    waitFor("stopped") { repo.state.value.view?.obj("chat")?.s("active") == "" }
    val project = view.rows("projects").first().s("id")
    main { repo.history(project) }
    waitFor("remote history") { repo.state.value.history.isNotEmpty() }
    assertEquals("Historia QA", repo.state.value.history.first().s("name"))
    main {
      repo.closeHistory()
      repo.foreground(false)
    }
    waitFor("background disconnected") { repo.state.value.status == "offline" }
    main { repo.foreground(true) }
    waitFor("foreground reconnect and full chat restored") {
      repo.state.value.status == "connected" &&
          repo.state.value.view?.obj("chat")?.s("tabId") == tab
    }
    control("/uncertain")
    main {
      repo.saveDraft(tab, "Niepewna wiadomość")
      repo.send("Niepewna wiadomość", "qa-model", "high")
    }
    waitFor("uncertain preserved") {
      repo.state.value.error == "UNCERTAIN" && repo.state.value.outbox.size == 1
    }
    val id = repo.state.value.outbox.first().s("id")
    main { repo.reconnect() }
    waitFor("reconnected with uncertain outbox") {
      repo.state.value.status == "connected" && repo.state.value.outbox.size == 1
    }
    main { repo.checkRequest(id) }
    Thread.sleep(500)
    val summary = control("/summary")
    assertEquals("2", summary.s("requests"))
    assertEquals("1", summary.s("steers"))
    assertEquals("1", summary.s("stops"))
    assertEquals("1", summary.s("decisions"))
    assertTrue(summary.b("desktopSelected"))
    assertEquals("Szkic na komputerze — zachowaj", summary.s("desktopDraft"))
    assertEquals("Niepewna wiadomość", repo.draft(tab))
    control("/revoke")
    waitFor("device revoked") {
      repo.state.value.hosts.isEmpty() || repo.state.value.error == "REVOKED"
    }
  }
}
