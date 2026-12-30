package io.github.lachaczm.luneta.android

import android.graphics.Bitmap
import android.os.Build
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.fail

/** Shared controls for UI tests on the isolated Android QA emulator. */
abstract class UiJourney(private val screenshotDir: String) {
    protected val instrumentation = InstrumentationRegistry.getInstrumentation()
    protected val app get() = instrumentation.targetContext.applicationContext as LunetaApp
    protected val repo get() = app.repository
    private val automation get() = instrumentation.uiAutomation
    private val http = OkHttpClient()
    protected fun main(action: () -> Unit) = instrumentation.runOnMainSync(action)

    protected fun control(path: String): JsonObject =
        http.newCall(Request.Builder().url("http://127.0.0.1:8798" + path).build()).execute().use {
            val text = it.body!!.string()
            check(it.isSuccessful) { text }
            wireJson.parseToJsonElement(text).jsonObject
        }

    protected fun nodes(): List<AccessibilityNodeInfo> {
        // Compose updates can leave cached children from the previous animation frame.
        val ui = automation
        if (Build.VERSION.SDK_INT >= 34) ui.clearCache()
        val all = mutableListOf<AccessibilityNodeInfo>()
        fun visit(n: AccessibilityNodeInfo?) {
            if (n == null) return
            if (Build.VERSION.SDK_INT < 34 && !n.refresh()) return
            all += n
            for (i in 0 until n.childCount) visit(n.getChild(i))
        }
        visit(ui.rootInActiveWindow)
        return all
    }

    protected fun waitFor(label: String, predicate: () -> Boolean) {
        val end = System.currentTimeMillis() + 30000
        while (System.currentTimeMillis() < end) {
            if (predicate()) return
            Thread.sleep(100)
        }
        val labels = nodes().mapNotNull { it.text ?: it.contentDescription }.joinToString(" | ")
        fail("$label / "+ repo.state.value.error + " / " + labels)
    }

    protected fun click(label: String, predicate: (AccessibilityNodeInfo) -> Boolean) {
        waitFor(label) { tryClick(predicate) }
    }

    protected fun tryClick(predicate: (AccessibilityNodeInfo) -> Boolean): Boolean {
        var node = nodes().firstOrNull { it.isVisibleToUser && predicate(it) }
        while (node != null) {
            if (node.isEnabled && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            node = node.parent
        }
        return false
    }

    private fun AccessibilityNodeInfo.matches(value: String) =
        text?.toString() == value || contentDescription?.toString() == value

    protected fun visible(vararg values: String): Boolean {
        val snapshot = nodes()
        return values.all { value -> snapshot.any { it.isVisibleToUser && it.matches(value) } }
    }
    protected fun text(value: String) = click(value) { it.matches(value) }

    protected fun reveal(value: String) {
        waitFor("reachable: $value") {
            if (visible(value)) return@waitFor true
            nodes().filter { it.isVisibleToUser && it.isScrollable }.reversed().forEach {
                it.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            }
            Thread.sleep(200)
            false
        }
    }

    protected fun back() = instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)

    protected fun screenshot(name: String) {
        instrumentation.waitForIdleSync()
        Thread.sleep(350)
        val file = File(app.getExternalFilesDir(null), "$screenshotDir/$name.png")
        file.parentFile!!.mkdirs()
        automation.takeScreenshot()?.let { bitmap ->
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            bitmap.recycle()
        }
    }

    protected fun connected() = waitFor("connected") {
        repo.state.value.status == "connected" && repo.state.value.view?.obj("chat") != null
    }
}
