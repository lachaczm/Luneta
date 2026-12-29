package io.github.lachaczm.luneta.android

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.work.*
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

class LunetaApp : Application() {
    val repository by lazy { RemoteRepository(this) }
    var visible = false

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(
                NotificationChannel(
                    "luneta_tasks",
                    "Luneta",
                    NotificationManager.IMPORTANCE_DEFAULT,
                )
            )
        try {
            if (FirebaseApp.initializeApp(this) != null)
                FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                    repository.setToken(token)
                    PushRegistrationWorker.enqueue(this)
                }
        } catch (_: Exception) {}
    }
}

class LunetaMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        (application as LunetaApp).repository.setToken(token)
        PushRegistrationWorker.enqueue(this)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val app = application as LunetaApp
        if (app.visible) return
        val host = message.data["hostId"] ?: return
        val event = message.data["eventId"] ?: return
        if (app.repository.state.value.hosts.none { it.pair.hostId == host && it.approved }) return
        val intent =
            Intent(this, MainActivity::class.java)
                .putExtra("hostId", host)
                .putExtra("eventId", event)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending =
            PendingIntent.getActivity(
                this,
                event.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        val body =
            if (message.data["kind"] == "approval") t("decision")
            else
                when (Texts.language) {
                    "en" -> "Your task is complete."
                    "ru" -> "Задача завершена."
                    else -> "Zadanie zakończone."
                }
        val notification =
            NotificationCompat.Builder(this, "luneta_tasks")
                .setSmallIcon(R.drawable.ic_luneta)
                .setContentTitle("Luneta")
                .setContentText(body)
                .setContentIntent(pending)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .build()
        try {
            getSystemService(NotificationManager::class.java).notify(event.hashCode(), notification)
        } catch (_: SecurityException) {}
    }
}

class PushRegistrationWorker(context: Context, parameters: WorkerParameters) :
    Worker(context, parameters) {
    override fun doWork(): Result {
        try {
            if (FirebaseApp.initializeApp(applicationContext) == null) return Result.failure()
            val app = applicationContext as LunetaApp
            val token = Tasks.await(FirebaseMessaging.getInstance().token, 25, TimeUnit.SECONDS)
            app.repository.setToken(token)
            val store = PhoneStore(applicationContext)
            if (store.damaged) return Result.failure()
            val client =
                OkHttpClient.Builder()
                    .connectTimeout(10, TimeUnit.SECONDS)
                    .readTimeout(15, TimeUnit.SECONDS)
                    .followRedirects(false)
                    .build()
            for (host in store.hosts().filter { it.approved }) {
                val pair =
                    Pairing.parse(wireJson.encodeToString(Pairing.serializer(), host.pair), false)
                val url =
                    pair.relay.trimEnd('/') +
                        "/v1/hosts/" +
                        pair.hostId +
                        "/devices/" +
                        pair.deviceId +
                        "/push"
                val body =
                    jsonObject("token" to token, "language" to store.language().ifBlank { "pl" })
                        .toString()
                        .toRequestBody("application/json".toMediaType())
                client
                    .newCall(
                        Request.Builder()
                            .url(url)
                            .header("Authorization", "Bearer " + pair.token)
                            .post(body)
                            .build()
                    )
                    .execute()
                    .use { response ->
                        if (response.code >= 500 || response.code == 429)
                            return if (runAttemptCount < 4) Result.retry() else Result.failure()
                    }
            }
            return Result.success()
        } catch (_: Exception) {
            return if (runAttemptCount < 4) Result.retry() else Result.failure()
        }
    }

    companion object {
        fun enqueue(context: Context) {
            WorkManager.getInstance(context)
                .enqueueUniqueWork(
                    "luneta-push-registration",
                    ExistingWorkPolicy.REPLACE,
                    OneTimeWorkRequestBuilder<PushRegistrationWorker>()
                        .setConstraints(
                            Constraints.Builder()
                                .setRequiredNetworkType(NetworkType.CONNECTED)
                                .build()
                        )
                        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                        .build(),
                )
        }
    }
}
