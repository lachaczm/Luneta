package io.github.lachaczm.luneta.android

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*

class PhoneStore(context: Context) {
    private val prefs = context.getSharedPreferences("luneta_secure", Context.MODE_PRIVATE)
    private val handler = Handler(Looper.getMainLooper())
    private val alias = "luneta_remote_store_v1"
    private val key: SecretKey
    private var data = buildJsonObject {}
    var damaged = false
        private set

    private val pending = Runnable { flush() }

    init {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        key =
            if (store.containsAlias(alias)) (store.getKey(alias, null) as SecretKey)
            else
                KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                    init(
                        KeyGenParameterSpec.Builder(
                                alias,
                                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                            )
                            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                            .setRandomizedEncryptionRequired(true)
                            .build()
                    )
                    generateKey()
                }
        prefs.getString("state", null)?.let { raw ->
            try {
                val bytes = android.util.Base64.decode(raw, android.util.Base64.NO_WRAP)
                require(bytes.size > 28)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(
                    Cipher.DECRYPT_MODE,
                    key,
                    GCMParameterSpec(128, bytes.copyOfRange(0, 12)),
                )
                data =
                    wireJson
                        .parseToJsonElement(
                            String(
                                cipher.doFinal(bytes.copyOfRange(12, bytes.size)),
                                Charsets.UTF_8,
                            )
                        )
                        .jsonObject
            } catch (_: Exception) {
                damaged = true
            }
        }
    }

    @Synchronized fun language() = data.s("language")

    @Synchronized
    fun hosts(): List<PairedHost> =
        try {
            wireJson.decodeFromString<List<PairedHost>>(
                (data["hosts"] ?: JsonArray(emptyList())).toString()
            )
        } catch (_: Exception) {
            emptyList()
        }

    @Synchronized fun activeHost() = data.s("activeHost")

    @Synchronized fun draft(key: String) = data.obj("drafts")?.s(key) ?: ""

    @Synchronized fun outbox(): JsonObject = data.obj("outbox") ?: buildJsonObject {}

    @Synchronized
    fun update(key: String, value: JsonElement, immediate: Boolean = true) {
        check(!damaged) { "STORAGE" }
        data = JsonObject(data.toMutableMap().apply { put(key, value) })
        handler.removeCallbacks(pending)
        if (immediate) flush() else handler.postDelayed(pending, 350)
    }

    fun setLanguage(value: String) = update("language", JsonPrimitive(value))

    fun setActive(value: String) = update("activeHost", JsonPrimitive(value))

    fun setHosts(hosts: List<PairedHost>) =
        update("hosts", wireJson.parseToJsonElement(wireJson.encodeToString(hosts)))

    @Synchronized
    fun setDraft(key: String, value: String) =
        update(
            "drafts",
            JsonObject(
                (data.obj("drafts") ?: buildJsonObject {}).toMutableMap().apply {
                    if (value.isEmpty()) remove(key) else put(key, JsonPrimitive(value))
                }
            ),
            false,
        )

    fun setOutbox(value: JsonObject) = update("outbox", value)

    @Synchronized
    fun flush() {
        if (damaged) return
        handler.removeCallbacks(pending)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val bytes = cipher.iv + cipher.doFinal(data.toString().toByteArray(Charsets.UTF_8))
        check(
            prefs
                .edit()
                .putString(
                    "state",
                    android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP),
                )
                .commit()
        )
    }
}
