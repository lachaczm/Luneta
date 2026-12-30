package io.github.lachaczm.luneta.android

import android.content.ContentValues
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.provider.MediaStore
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.core.app.ActivityScenario
import androidx.core.content.FileProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Exercises the actual system pickers/camera and Activity Result callbacks in the headless AVD. */
@RunWith(AndroidJUnit4::class)
class MaterialPickerUiTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val app get() = instrumentation.targetContext.applicationContext as LunetaApp
    private val repo get() = app.repository
    private val automation get() = instrumentation.uiAutomation
    private val http = OkHttpClient()
    private fun main(action: () -> Unit) = instrumentation.runOnMainSync(action)
    private fun control(path: String): JsonObject = http.newCall(Request.Builder().url("http://127.0.0.1:8798" + path).build()).execute().use {
        val text = it.body!!.string(); check(it.isSuccessful) { text }; wireJson.parseToJsonElement(text).jsonObject
    }
    private fun nodes(): List<AccessibilityNodeInfo> {
        val all = mutableListOf<AccessibilityNodeInfo>()
        fun visit(n: AccessibilityNodeInfo?) { if (n != null) { all += n; for (i in 0 until n.childCount) visit(n.getChild(i)) } }
        visit(automation.rootInActiveWindow)
        return all
    }
    private fun waitFor(label: String, predicate: () -> Boolean) {
        val end = System.currentTimeMillis() + 30000
        while (System.currentTimeMillis() < end) { if (predicate()) return; Thread.sleep(100) }
        fail(label + " / " + repo.state.value.error + " / " + nodes().mapNotNull { it.text ?: it.contentDescription }.joinToString(" | "))
    }
    private fun click(label: String, predicate: (AccessibilityNodeInfo) -> Boolean) {
        waitFor(label) {
            var node = nodes().firstOrNull { it.isVisibleToUser && predicate(it) }
            while (node != null) { if (node.isEnabled && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return@waitFor true; node = node.parent }
            false
        }
    }
    private fun text(value: String) = click(value) { it.text?.toString() == value || it.contentDescription?.toString() == value }
    private fun reveal(value: String) {
        waitFor("reachable: $value") {
            if (nodes().any { it.isVisibleToUser && it.text?.toString() == value }) true
            else {
                nodes().filter { it.isVisibleToUser && it.isScrollable }.reversed().forEach { it.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) }
                Thread.sleep(200)
                false
            }
        }
    }
    private fun back() {
        instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
    }
    private fun screenshot(name: String) {
        instrumentation.waitForIdleSync()
        Thread.sleep(350)
        val file = File(app.getExternalFilesDir(null), "qa-materials/$name.png").apply { parentFile!!.mkdirs() }
        automation.takeScreenshot()?.let { bitmap -> file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }; bitmap.recycle() }
    }
    private fun source(key: String) { text(t("add_material")); text(t(key)) }
    private fun connected() = waitFor("connected") { repo.state.value.status == "connected" && repo.state.value.view?.obj("chat") != null }
    private fun selected(target: DraftTarget) = repo.draftMaterials(target)

    @Test fun systemPickersCameraRotationAndLanguages() {
        main { repo.foreground(false); while (repo.state.value.hosts.isNotEmpty()) repo.forget(); repo.store.setOutbox(jsonObject()); repo.language("pl") }
        control("/reset")
        val pairing = control("/pair")
        val seeded = mutableListOf<Uri>()
        val gallery = app.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "qa-gallery-110.png"); put(MediaStore.MediaColumns.MIME_TYPE, "image/png"); put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/LunetaQA")
        })!!
        seeded += gallery
        Bitmap.createBitmap(120, 80, Bitmap.Config.ARGB_8888).also { bitmap ->
            bitmap.eraseColor(Color.GREEN); app.contentResolver.openOutputStream(gallery)!!.use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }; bitmap.recycle()
        }
        val document = app.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "qa-document-110.txt"); put(MediaStore.MediaColumns.MIME_TYPE, "text/plain"); put(MediaStore.MediaColumns.RELATIVE_PATH, "Download")
        })!!
        seeded += document
        app.contentResolver.openOutputStream(document)!!.use { it.write("PL Łódź / EN / RU Русский".toByteArray()) }
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                main { repo.add(pairing.toString()); repo.foreground(true) }
                waitFor("pairing confirmation") { repo.state.value.status == "confirm" }; control("/approve"); connected()
                val target = DraftTarget(repo.state.value.activeHost, repo.state.value.view!!.obj("chat")!!.s("tabId"))
                main { repo.saveDraft(target.tabId, "Szkic wyboru materiałów") }
                // A cancelled real picker must return to the same draft.
                source("gallery")
                waitFor("system photo picker") { nodes().any { it.packageName?.toString() != app.packageName && it.text?.toString() == "Photos" } }
                screenshot("system-gallery")
                back()
                waitFor("cancelled picker returned") { repo.store.picker() == null && nodes().any { it.text?.toString() == t("add_material") } }
                connected(); assertTrue(selected(target).isEmpty()); assertEquals("Szkic wyboru materiałów", repo.draft(target.tabId))
                source("gallery")
                click("seeded gallery photo") { it.contentDescription?.toString()?.let { d -> d.contains("Photo taken", true) || d.contains("qa-gallery") } == true }
                click("confirm photo selection") { it.text?.toString()?.let { label -> label.startsWith("Add") || label == "Done" } == true }
                waitFor("gallery callback imported") { repo.state.value.preparing == null && selected(target).size == 1 }; connected()
                assertTrue(selected(target).first().isImage)
                // OpenMultipleDocuments returns a real persistable document URI.
                source("files")
                text("qa-document-110.txt")
                waitFor("document callback imported") { repo.state.value.preparing == null && selected(target).size == 2 }; connected()
                assertEquals("text/plain", selected(target).last().mime)
                // Denied camera permission leaves both the text and selected materials intact.
                source("camera")
                click("deny camera permission") { it.viewIdResourceName?.endsWith("permission_deny_button") == true }
                waitFor("camera denial handled") { repo.state.value.error == "CAMERA_DENIED" }; connected()
                assertEquals(2, selected(target).size); assertEquals("Szkic wyboru materiałów", repo.draft(target.tabId))
                source("camera")
                click("allow camera permission") { it.viewIdResourceName?.endsWith("permission_allow_foreground_only_button") == true || it.text?.toString() == "While using the app" }
                // The stock emulator camera exposes the shutter through its description.
                click("camera shutter") { it.contentDescription?.toString()?.let { d -> d.equals("Shutter", true) || d.equals("Take photo", true) || d.equals("Capture photo", true) } == true }
                click("accept captured photo") { it.contentDescription?.toString()?.let { d -> d.equals("Done", true) || d.equals("Save", true) } == true || it.text?.toString() in listOf("OK", "Done", "Save") }
                waitFor("camera callback imported") { repo.state.value.preparing == null && selected(target).size == 3 }; connected()
                assertEquals("image/jpeg", selected(target).last().mime)
                scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
                waitFor("landscape recreation") { app.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE }
                connected(); assertEquals(3, selected(target).size)
                instrumentation.waitForIdleSync(); Thread.sleep(900)
                screenshot("landscape")
                reveal(t("send")); screenshot("landscape-send")
                scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
                waitFor("portrait recreation") { app.resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT }
                scenario.recreate(); connected()
                instrumentation.waitForIdleSync(); Thread.sleep(600)
                assertEquals(3, selected(target).size); assertEquals("Szkic wyboru materiałów", repo.draft(target.tabId))
                for (language in listOf("pl", "en", "ru")) {
                    main { repo.language(language) }
                    waitFor("translated add button") { nodes().any { it.text?.toString() == t("add_material") } }
                    screenshot("composer-$language")
                    text(selected(target).first().name)
                    waitFor("preview dialog") { nodes().any { it.text?.toString() == t("close") } }
                    screenshot("preview-$language"); text(t("close"))
                }
                val removed = selected(target).first()
                text(t("remove_material") + ": " + removed.name)
                waitFor("remove through UI") { selected(target).size == 2 }; assertFalse(repo.materials.exists(removed))
                val retained = selected(target).map { it.id }
                val cancelSource = File(app.cacheDir, "camera/cancel-import.bin").apply { parentFile!!.mkdirs(); writeBytes(kotlin.random.Random(15).nextBytes(6 * 1024 * 1024)) }
                main {
                    repo.importMaterials(target, listOf(FileProvider.getUriForFile(app, app.packageName + ".materials", cancelSource)), "file")
                    repo.cancelMaterialImport()
                }
                waitFor("cancelled import cleaned") { repo.state.value.preparing == null }
                assertEquals(retained, selected(target).map { it.id })
                val privateFiles = File(app.noBackupFilesDir, "materials").listFiles()!!.toList()
                assertFalse(privateFiles.any { it.extension == "part" })
                assertEquals(retained.toSet(), privateFiles.filter { it.extension == "bin" }.map { it.nameWithoutExtension }.toSet())
                main { repo.importMaterials(target, listOf(FileProvider.getUriForFile(app, app.packageName + ".materials", cancelSource)), "file") }
                waitFor("offline cancel fixture imported") { repo.state.value.preparing == null && selected(target).size == 3 }
                cancelSource.delete()
                control("/materials/slow")
                main { repo.saveDraft(target.tabId, "Anulowanie offline"); repo.send("Anulowanie offline", "qa-model", "high") }
                waitFor("offline cancel progress") { (repo.state.value.transfer?.received ?: 0) > 0 }
                main { repo.foreground(false) }
                waitFor("offline paused") { repo.state.value.outbox.firstOrNull()?.s("phase") == "paused" }
                main { repo.cancelTransfer(repo.state.value.outbox.first().s("id")) }
                waitFor("offline cancel unlocks draft") { repo.state.value.outbox.isEmpty() }
                assertEquals(3, selected(target).size); assertEquals("Anulowanie offline", repo.draft(target.tabId))
                main { repo.foreground(true) }; connected()
                assertEquals("0", control("/summary").s("requests"))
            }
        } finally { for (uri in seeded) app.contentResolver.delete(uri, null, null) }
    }
}
