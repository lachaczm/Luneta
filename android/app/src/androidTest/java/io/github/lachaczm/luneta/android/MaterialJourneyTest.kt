package io.github.lachaczm.luneta.android

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import androidx.core.content.FileProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.RandomAccessFile
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Real Android storage/transport, real Windows RemoteHost and an isolated local relay. */
@RunWith(AndroidJUnit4::class)
class MaterialJourneyTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val app get() = instrumentation.targetContext.applicationContext as LunetaApp
    private val repo get() = app.repository
    private val http = OkHttpClient()
    private fun main(action: () -> Unit) = instrumentation.runOnMainSync(action)
    private fun control(path: String): JsonObject = http.newCall(Request.Builder().url("http://127.0.0.1:8798" + path).build()).execute().use {
        check(it.isSuccessful) { it.body?.string().orEmpty() }
        wireJson.parseToJsonElement(it.body!!.string()).jsonObject
    }
    private fun waitFor(label: String, predicate: () -> Boolean) {
        val end = System.currentTimeMillis() + 45000
        while (System.currentTimeMillis() < end) {
            if (predicate()) return
            Thread.sleep(60)
        }
        fail(label + ": " + repo.state.value.status + " / " + repo.state.value.error + " / " + repo.state.value.outbox)
    }
    private fun start() = main {
        app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        repo.foreground(true)
    }
    private fun connected() = waitFor("connected view") { repo.state.value.status == "connected" && repo.state.value.view?.obj("chat") != null }
    private fun target() = DraftTarget(repo.state.value.activeHost, repo.state.value.view!!.obj("chat")!!.s("tabId"))
    private fun input(name: String, bytes: ByteArray): File = File(app.cacheDir, "camera/" + name).apply { parentFile!!.mkdirs(); writeBytes(bytes) }
    private fun add(target: DraftTarget, file: File, source: String = "file"): DraftMaterial {
        val before = repo.draftMaterials(target).size
        val uri = FileProvider.getUriForFile(app, app.packageName + ".materials", file)
        main { repo.importMaterials(target, listOf(uri), source, if (source == "camera") file.absolutePath else "") }
        waitFor("material imported") { repo.state.value.preparing == null && repo.draftMaterials(target).size == before + 1 }
        file.delete() // The draft must no longer depend on the source URI.
        return repo.draftMaterials(target).last()
    }
    private fun photo(name: String, jpeg: Boolean): File {
        val file = input(name, byteArrayOf())
        val bitmap = Bitmap.createBitmap(80, 48, Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(Color.BLUE)
        file.outputStream().use { bitmap.compress(if (jpeg) Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.PNG, 95, it) }
        bitmap.recycle()
        return file
    }
    private fun complete() {
        control("/complete")
        waitFor("task completed") { repo.state.value.view?.obj("chat")?.s("active") == "" }
    }
    private fun sent() = control("/materials/summary")
    private fun send(text: String) = main { repo.saveDraft(target().tabId, text); repo.send(text, "qa-model", "high") }
    private fun removeAll(t: DraftTarget) = main { repo.draftMaterials(t).toList().forEach { repo.removeMaterial(t, it.id) } }

    @Test fun prepareAndPauseForProcessRestart() {
        assertTrue(BuildConfig.DEBUG)
        main {
            repo.foreground(false)
            while (repo.state.value.hosts.isNotEmpty()) repo.forget()
            repo.store.setOutbox(jsonObject())
            repo.language("pl")
        }
        control("/reset")
        val pair = control("/pair")
        start()
        main { repo.add(pair.toString()); repo.foreground(true) }
        waitFor("confirmation required") { repo.state.value.status == "confirm" }
        control("/approve")
        connected()
        val t = target()
        assertNotNull(MaterialLimits.from(repo.state.value.view))
        main {
            val oldTab = "migration-" + java.util.UUID.randomUUID()
            repo.store.setDraft(oldTab, "Szkic 1.0.0")
            assertEquals("Szkic 1.0.0", repo.draft(oldTab))
            assertEquals("", repo.store.draft(oldTab))
        }
        val gallery = add(t, photo("galeria-Łódź.png", false), "gallery")
        val camera = add(t, photo("aparat.jpg", true), "camera")
        val removable = add(t, input("usuń.txt", "usunąć".toByteArray()))
        main { repo.removeMaterial(t, removable.id) }
        assertEquals(2, repo.draftMaterials(t).size)
        assertFalse(repo.materials.exists(removable))
        val document = add(t, input("dokument-Русский.txt", "Treść pliku — Łódź, Русский".toByteArray()))
        assertNotNull(repo.materials.thumbnail(gallery))
        assertNotNull(repo.materials.thumbnail(camera))
        val expected = repo.draftMaterials(t).map { jsonObject("name" to it.name, "sha256" to it.sha256) }
        val encrypted = File(app.noBackupFilesDir, "materials/" + document.id + ".bin").readBytes()
        val plain = repo.materials.open(document).use { it.readBytes() }
        assertFalse(encrypted.contentEquals(plain))
        assertEquals("Treść pliku — Łódź, Русский", String(plain))
        val large = input("za-duży.bin", byteArrayOf())
        RandomAccessFile(large, "rw").use { it.setLength(21L * 1024 * 1024) }
        main { repo.importMaterials(t, listOf(FileProvider.getUriForFile(app, app.packageName + ".materials", large)), "file") }
        waitFor("size rejected") { repo.state.value.preparing == null && repo.state.value.error == "MATERIAL_SIZE" }
        large.delete()
        assertEquals(3, repo.draftMaterials(t).size)
        main { repo.importMaterials(t, listOf(android.net.Uri.fromFile(File(app.cacheDir, "missing.bin"))), "file") }
        waitFor("read error") { repo.state.value.preparing == null && repo.state.value.error == "MATERIAL_READ" }
        assertEquals(3, repo.draftMaterials(t).size)
        control("/materials/drop-reply")
        send("Zdjęcia i plik")
        waitFor("host dispatched once") { sent().s("requests") == "1" }
        assertEquals(1, repo.state.value.outbox.size)
        assertEquals("Zdjęcia i plik", repo.draft(t.tabId))
        assertEquals(3, PhoneStore(app).materials(t.key).size)
        main { repo.saveDraft(t.tabId, "Nowszy szkic zachowany") }
        val id = repo.state.value.outbox.first().s("id")
        main { repo.checkRequest(id) }
        waitFor("ledger confirms lost ACK") { repo.state.value.outbox.isEmpty() }
        assertEquals("Nowszy szkic zachowany", repo.draft(t.tabId))
        assertTrue(repo.draftMaterials(t).isEmpty())
        val received = sent().rows("sentMaterials").first()
        assertEquals(t.tabId, received.s("tabId"))
        for (e in expected) assertEquals(e.s("sha256"), received.rows("attachments").single { it.s("name") == e.s("name") }.s("sha256"))
        assertEquals(listOf("image", "image", "file"), received.rows("attachments").map { it.s("kind") })
        complete()
        val restart = add(t, input("restart.bin", kotlin.random.Random(7).nextBytes(3 * 1024 * 1024)))
        control("/materials/slow")
        send("Wznów po restarcie procesu")
        waitFor("confirmed upload progress") { (repo.state.value.transfer?.received ?: 0) > 0 }
        main { repo.foreground(false) }
        waitFor("upload paused") { repo.state.value.outbox.firstOrNull()?.s("phase") == "paused" }
        val record = repo.state.value.outbox.first()
        main { repo.store.update("qaMaterialRestart", jsonObject("hostId" to t.hostId, "tabId" to t.tabId, "requestId" to record.s("id"), "sha256" to restart.sha256)) }
        assertEquals(record, PhoneStore(app).outbox().obj(record.s("id")))
        assertEquals("Wznów po restarcie procesu", PhoneStore(app).draft(t.key))
    }

    @Test fun resumeAfterProcessRestartAndExerciseFailures() {
        val saved = repo.store.run { outbox().values.first().jsonObject }
        val t = DraftTarget(saved.s("hostId"), saved.obj("params")!!.s("tabId"))
        assertEquals("paused", saved.s("phase"))
        start()
        connected()
        assertEquals(t, target())
        assertEquals(1, repo.draftMaterials(t).size)
        main { repo.resumeTransfer(saved.s("id")) }
        waitFor("resume succeeds") { repo.state.value.outbox.isEmpty() }
        assertEquals("2", sent().s("requests"))
        val afterRestart = sent().rows("sentMaterials").last()
        assertEquals(t.tabId, afterRestart.s("tabId"))
        val expected = wireJson.decodeFromString<List<DraftMaterial>>(saved.getValue("materials").toString()).first()
        assertEquals(expected.sha256, afterRestart.rows("attachments").first().s("sha256"))
        assertTrue(sent().getValue("chunkOffsets").jsonArray.any { it.jsonPrimitive.long > 0 })
        complete()
        add(t, input("anuluj.bin", kotlin.random.Random(8).nextBytes(3 * 1024 * 1024)))
        send("Anuluj przesyłanie")
        waitFor("cancellable progress") { (repo.state.value.transfer?.received ?: 0) > 0 }
        val cancelId = repo.state.value.outbox.first().s("id")
        main { repo.cancelTransfer(cancelId) }
        waitFor("cancel completed") { repo.state.value.outbox.isEmpty() }
        assertEquals("2", sent().s("requests"))
        assertEquals("Anuluj przesyłanie", repo.draft(t.tabId))
        assertEquals(1, repo.draftMaterials(t).size)
        removeAll(t)
        control("/materials/normal")
        val missing = add(t, input("utracony.txt", byteArrayOf(1, 2, 3)))
        repo.materials.delete(missing)
        send("Brak kopii")
        waitFor("missing local data preserved") { repo.state.value.error == "MATERIAL_MISSING" }
        main { repo.cancelTransfer(repo.state.value.outbox.first().s("id")) }
        waitFor("cancel missing material") { repo.state.value.outbox.isEmpty() }
        removeAll(t)
        add(t, input("starszy-host.txt", "PL EN RU".toByteArray()))
        control("/materials/legacy")
        waitFor("legacy capability") { MaterialLimits.from(repo.state.value.view) == null }
        send("Tekst z Windows 2.5")
        assertEquals("MATERIAL_UPDATE", repo.state.value.error)
        assertTrue(repo.state.value.outbox.isEmpty())
        main { repo.send("Tekst z Windows 2.5", "qa-model", "high", textOnly = true) }
        waitFor("legacy text ACK") { repo.state.value.outbox.isEmpty() && repo.draft(t.tabId).isEmpty() }
        assertEquals("3", sent().s("requests"))
        assertTrue(sent().rows("sentMaterials").last().rows("attachments").isEmpty())
        assertEquals(1, repo.draftMaterials(t).size)
        control("/materials/modern")
        waitFor("modern capability") { MaterialLimits.from(repo.state.value.view) != null }
        complete()
        control("/materials/drop-request")
        send("Ponów identyczne żądanie")
        waitFor("request lost before dispatch") { sent().rows("sendAttempts").lastOrNull()?.obj("params")?.s("text") == "Ponów identyczne żądanie" }
        val retryId = repo.state.value.outbox.first().s("id")
        main { repo.checkRequest(retryId) }
        waitFor("ledger says unknown") { repo.state.value.outbox.firstOrNull()?.s("phase") == "unreceived" }
        main { repo.retryUnreceived(retryId) }
        waitFor("same request succeeds") { repo.state.value.outbox.isEmpty() }
        val attempts = sent().rows("sendAttempts").takeLast(2)
        assertEquals(attempts.first(), attempts.last())
        assertEquals("4", sent().s("requests"))
        complete()
        add(t, input("cel-rozmowy.bin", kotlin.random.Random(9).nextBytes(2 * 1024 * 1024)))
        control("/materials/slow")
        send("Stały cel rozmowy")
        waitFor("target transfer started") { (repo.state.value.transfer?.received ?: 0) > 0 }
        val project = repo.state.value.view!!.rows("projects").first().s("id")
        main { repo.fresh(project) }
        waitFor("different tab selected") { repo.state.value.view?.obj("chat")?.s("tabId") != t.tabId }
        waitFor("original tab receives upload") { repo.state.value.outbox.isEmpty() }
        assertEquals("5", sent().s("requests"))
        assertEquals(t.tabId, sent().rows("sentMaterials").last().s("tabId"))
        main { repo.selectTab(t.tabId) }
        waitFor("original tab restored") { target() == t }
        complete()
        control("/materials/normal")
        add(t, input("niepewne.txt", "zachowaj".toByteArray()))
        control("/uncertain")
        send("Niepewna wysyłka materiału")
        waitFor("uncertain retained") { repo.state.value.outbox.firstOrNull()?.s("phase") == "uncertain" }
        val uncertain = repo.state.value.outbox.first().s("id")
        main { repo.reconnect() }
        connected()
        main { repo.checkRequest(uncertain) }
        Thread.sleep(600)
        assertEquals("6", sent().s("requests"))
        assertEquals(uncertain, repo.state.value.outbox.first().s("id"))
        assertEquals("Niepewna wysyłka materiału", repo.draft(t.tabId))
        assertEquals(1, PhoneStore(app).materials(t.key).size)
        assertEquals("Szkic na komputerze — zachowaj", control("/summary").s("desktopDraft"))
        assertTrue(control("/summary").b("desktopSelected"))
    }
}
