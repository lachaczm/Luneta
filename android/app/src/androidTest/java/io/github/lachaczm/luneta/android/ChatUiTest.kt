package io.github.lachaczm.luneta.android

import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/** A draft and the reader's position survive an incoming update while searching. */
@RunWith(AndroidJUnit4::class)
class ChatUiTest : UiJourney("qa-chat") {
    private fun enter(value: String) {
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
        }
        waitFor("editable field") {
            nodes().singleOrNull { it.isVisibleToUser && it.isEditable && it.isEnabled }
                ?.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args) == true
        }
    }

    private fun result(counter: String, message: String) {
        waitFor("$counter: $message") { visible(counter, message) }
    }

    @Test fun searchAndReturnToLatest() {
        main {
            repo.foreground(false)
            while (repo.state.value.hosts.isNotEmpty()) repo.forget()
            repo.language("pl")
        }
        control("/reset")
        control("/chat")
        val pairing = control("/pair")
        val first = "Zaznacz na mapie gwiazdozbiór Oriona."
        val second = "Odszukaj jasną gwiazdę w pasie Oriona."
        val latest = "Podsumowanie obserwacji jest gotowe."
        val draft = "Dodaj jeszcze prognozę pogody."

        ActivityScenario.launch(MainActivity::class.java).use {
            main { repo.add(pairing.toString()); repo.foreground(true) }
            waitFor("pairing confirmation") { repo.state.value.status == "confirm" }
            control("/approve")
            connected()
            val tab = repo.state.value.view!!.obj("chat")!!.s("tabId")
            waitFor("starts at the end") { visible("Zapisz plan na jutro.") }
            text(t("projects"))
            waitFor("projects menu") { visible(t("tabs"), "Projekt QA Łódź") }
            screenshot("projects")
            back()
            val options = t("options") + ": qa-model · "
            var initial = ""
            waitFor("model options") {
                val tree = nodes().filter { it.isVisibleToUser }
                initial = listOf("high", "low").firstOrNull { level ->
                    tree.any { it.contentDescription?.toString() == options + level }
                }.orEmpty()
                initial.isNotEmpty() && tree.none { it.text?.toString() == t("tabs") }
            }
            val chosen = if (initial == "high") "low" else "high"
            text(options + initial)
            text(t("effort") + ": " + initial)
            text(chosen)
            text(options + chosen)
            click("message field") { it.isEditable }
            enter(draft)
            waitFor("visible and stored draft") { visible(draft) && repo.draft(tab) == draft }
            screenshot("composer")

            text(t("chat_search"))
            waitFor("search mode") { visible(t("previous_match")) && !visible(draft) }
            enter("Kasjopeja")
            waitFor("empty search") { visible(t("no_matches")) }
            enter("oriona")
            result("2/2", second)
            text(t("previous_match"))
            result("1/2", first)
            text(t("next_match"))
            result("2/2", second)
            text(t("previous_match"))
            result("1/2", first)

            control("/chat-update")
            waitFor("incoming answer") {
                repo.state.value.view?.obj("chat")?.rows("turns")?.lastOrNull()?.s("id") == "sky-summary"
            }
            instrumentation.waitForIdleSync()
            result("1/2", first)
            screenshot("search")
            text(t("close"))
            waitFor("draft and choices restored at search result") {
                visible(first, draft, options + chosen, t("latest"))
            }
            screenshot("reading")
            text(t("latest"))
            waitFor("follow latest answer") { visible(latest) && !visible(t("latest")) }
            screenshot("latest")
            assertEquals(draft, repo.draft(tab))
            assertEquals("0", control("/summary").s("requests"))
        }
    }
}
