package io.github.lachaczm.luneta.android

import org.junit.Assert.*
import org.junit.Test

class MaterialPolicyTest {
    private fun item(size: Long, mime: String = "application/pdf") = DraftMaterial("00000000-0000-4000-8000-000000000001", "plik.pdf", mime, size, "0".repeat(64))

    private fun rejected(code: String, action: () -> Unit) {
        try { action(); fail("Expected $code") } catch (e: IllegalArgumentException) { assertEquals(code, e.message) }
    }

    @Test fun filenamesAreSafeOnWindowsAndKeepUnicodeAndExtensions() {
        assertEquals("zażółć-файл.txt", materialName("folder/zażółć-файл.txt"))
        assertEquals("_CON.txt", materialName("CON.txt"))
        assertEquals("_LPT9.log", materialName("lpt9.log").uppercase().replace(".LOG", ".log"))
        assertEquals("report____.pdf", materialName("report<>?:.pdf "))
        assertEquals("file", materialName("../... "))
        val long = materialName("ą".repeat(200) + ".docx")
        assertEquals(160, long.length)
        assertTrue(long.endsWith(".docx"))
        assertFalse(materialName("😀".repeat(200)).last().isHighSurrogate())
    }

    @Test fun messageCountAndTotalAreCheckedBeforeAddingAnotherMaterial() {
        val limits = MaterialLimits()
        limits.check(emptyList(), 20L * 1024 * 1024)
        rejected("MATERIAL_COUNT") { limits.check(List(6) { item(1) }, 1) }
        rejected("MATERIAL_TOTAL") { limits.check(listOf(item(20L * 1024 * 1024)), 13L * 1024 * 1024) }
        limits.validate(listOf(item(20L * 1024 * 1024), item(12L * 1024 * 1024)))
    }

    @Test fun photoAndFileLimitsAndUnsupportedImagesAreDistinct() {
        val limits = MaterialLimits()
        limits.check(emptyList(), 10L * 1024 * 1024, "image/jpeg")
        rejected("MATERIAL_SIZE") { limits.check(emptyList(), 10L * 1024 * 1024 + 1, "image/jpeg") }
        rejected("MATERIAL_SIZE") { limits.check(emptyList(), 20L * 1024 * 1024 + 1) }
        rejected("MATERIAL_TYPE") { limits.check(emptyList(), 100, "image/heic") }
        rejected("MATERIAL_SIZE") { limits.check(emptyList(), -1) }
    }

    @Test fun oldHostAndUnknownCapabilityVersionKeepTextCompatibility() {
        assertNull(MaterialLimits.from(jsonObject("host" to jsonObject("version" to "2.5.0"))))
        val capability = jsonObject("version" to 1, "maxAttachments" to 6, "maxImageBytes" to 10485760, "maxFileBytes" to 20971520, "maxMessageBytes" to 33554432, "chunkBytes" to 196608)
        assertEquals(MaterialLimits(), MaterialLimits.from(jsonObject("capabilities" to jsonObject("attachments" to capability))))
        assertNull(MaterialLimits.from(jsonObject("capabilities" to jsonObject("attachments" to jsonObject("version" to 2)))))
        assertNull(MaterialLimits.from(jsonObject("capabilities" to jsonObject("attachments" to jsonObject("version" to 1, "chunkBytes" to -1)))))
    }

    @Test fun hostAndConversationAreBothPartOfDraftIdentity() {
        assertNotEquals(DraftTarget("first", "tab").key, DraftTarget("second", "tab").key)
        assertNotEquals(DraftTarget("host", "one").key, DraftTarget("host", "two").key)
    }

    @Test fun everyNewActionAndFailureHasThreeTranslations() {
        val keys = listOf("add_material", "gallery", "camera", "files", "preview", "close", "remove_material", "preview_unavailable", "material_missing_short", "material_importing", "material_uploading", "material_paused", "material_cancelling", "resume_upload", "cancel_upload", "send_text_only", "MATERIAL_UPDATE", "MATERIAL_COUNT", "MATERIAL_SIZE", "MATERIAL_TOTAL", "MATERIAL_EMPTY", "MATERIAL_TYPE", "MATERIAL_READ", "MATERIAL_MISSING", "MATERIAL_PICKER", "CAMERA_DENIED", "MATERIAL_REPLY", "MATERIAL_STEER", "MATERIAL_CANCELLED", "INCOMPATIBLE")
        for (language in listOf("pl", "en", "ru")) {
            Texts.language = language
            keys.forEach { assertNotEquals("$language $it", Texts.get("ERROR"), Texts.get(it)); assertTrue(Texts.get(it).isNotBlank()) }
        }
        Texts.language = "pl"
    }
}
