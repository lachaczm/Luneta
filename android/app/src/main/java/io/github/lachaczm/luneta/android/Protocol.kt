package io.github.lachaczm.luneta.android

import com.goterl.lazysodium.LazySodiumAndroid
import com.goterl.lazysodium.SodiumAndroid
import com.goterl.lazysodium.interfaces.SecretStream
import java.net.URI
import java.security.SecureRandom
import java.util.Base64
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

val wireJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
}

fun JsonObject.s(key: String, default: String = "") =
    (this[key] as? JsonPrimitive)?.contentOrNull ?: default

fun JsonObject.b(key: String) = (this[key] as? JsonPrimitive)?.booleanOrNull == true

fun JsonObject.obj(key: String) = this[key] as? JsonObject

fun JsonObject.rows(key: String) =
    (this[key] as? JsonArray)?.mapNotNull { it as? JsonObject } ?: emptyList()

fun JsonObject.strings(key: String) =
    (this[key] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull } ?: emptyList()

fun jsonObject(vararg fields: Pair<String, Any?>): JsonObject = buildJsonObject {
    fields.forEach { (key, value) ->
        put(
            key,
            when (value) {
                null -> JsonNull
                is JsonElement -> value
                is Boolean -> JsonPrimitive(value)
                is Number -> JsonPrimitive(value)
                else -> JsonPrimitive(value.toString())
            },
        )
    }
}

fun encode64(bytes: ByteArray): String =
    Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

fun decode64(value: String, expected: Int? = null): ByteArray {
    require(value.length <= 1024 * 1024 && value.matches(Regex("[A-Za-z0-9_-]+")))
    val decoded = Base64.getUrlDecoder().decode(value)
    require(encode64(decoded) == value && (expected == null || expected == decoded.size))
    return decoded
}

@Serializable
data class Pairing(
    val v: Int,
    val relay: String,
    val hostId: String,
    val deviceId: String,
    val token: String,
    val secret: String,
    val expiresAt: Long,
) {
    companion object {
        fun parse(raw: String, fresh: Boolean = true): Pairing {
            require(raw.length < 10000)
            val p = wireJson.decodeFromString<Pairing>(raw)
            val uuid =
                Regex("[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}")
            require(p.v == 1 && p.hostId.matches(uuid) && p.deviceId.matches(uuid))
            decode64(p.token, 32)
            decode64(p.secret, 32)
            val uri = URI(p.relay)
            require(
                uri.userInfo == null &&
                    uri.rawQuery == null &&
                    uri.rawFragment == null &&
                    (uri.path.isNullOrEmpty() || uri.path == "/")
            )
            val debugLocal =
                BuildConfig.DEBUG &&
                    uri.scheme == "http" &&
                    uri.host in listOf("127.0.0.1", "10.0.2.2", "localhost")
            require(
                debugLocal ||
                    (uri.scheme == "https" &&
                        p.relay.trimEnd('/') == BuildConfig.RELAY_ORIGIN.trimEnd('/') &&
                        BuildConfig.RELAY_ORIGIN.isNotEmpty())
            )
            if (fresh)
                require(
                    p.expiresAt > System.currentTimeMillis() &&
                        p.expiresAt <= System.currentTimeMillis() + 360000
                )
            return p
        }
    }
}

@Serializable
data class PairedHost(
    val pair: Pairing,
    val approved: Boolean = false,
    val name: String = "Komputer",
)

class RemoteCipher(
    private val pair: Pairing,
    private val sendFrame: (String) -> Unit,
    private val message: (JsonObject) -> Unit,
    private val readyCallback: () -> Unit,
    private val failed: () -> Unit,
    private val ownNonce: ByteArray = ByteArray(32).also { SecureRandom().nextBytes(it) },
) {
    private val sodium = LazySodiumAndroid(SodiumAndroid(), Charsets.UTF_8)
    private val root = decode64(pair.secret, 32)
    private val tx =
        ByteArray(32).also {
            require(sodium.cryptoKdfDeriveFromKey(it, 32, 2L, "Luneta01".toByteArray(), root) == 0)
        }
    private val rx =
        ByteArray(32).also {
            require(sodium.cryptoKdfDeriveFromKey(it, 32, 1L, "Luneta01".toByteArray(), root) == 0)
        }
    private var hostNonce = ""
    private var push: SecretStream.State? = null
    private var pull: SecretStream.State? = null
    private var ready = false
    private var closed = false
    private val waiting = ArrayDeque<JsonObject>()

    init {
        root.fill(0)
    }

    @Synchronized
    fun start() {
        sendFrame(jsonObject("kind" to "hello", "nonce" to encode64(ownNonce)).toString())
    }

    private fun aad(role: String) =
        listOf("LunetaRemote/1", pair.hostId, pair.deviceId, hostNonce, encode64(ownNonce), role)
            .joinToString("\n")
            .toByteArray(Charsets.UTF_8)

    @Synchronized
    fun send(value: JsonObject) {
        check(!closed)
        if (!ready) {
            check(waiting.size < 32)
            waiting.addLast(value)
            return
        }
        val plain = value.toString().toByteArray(Charsets.UTF_8)
        require(plain.size <= 512 * 1024)
        val output = ByteArray(plain.size + 17)
        val size = LongArray(1)
        val ad = aad("device")
        check(
            sodium.cryptoSecretStreamPush(
                push!!,
                output,
                size,
                plain,
                plain.size.toLong(),
                ad,
                ad.size.toLong(),
                0.toByte(),
            )
        )
        sendFrame(
            jsonObject("kind" to "data", "body" to encode64(output.copyOf(size[0].toInt())))
                .toString()
        )
    }

    @Synchronized
    fun receive(raw: String) {
        if (closed) return
        try {
            require(raw.toByteArray(Charsets.UTF_8).size <= 1024 * 1024)
            val frame = wireJson.parseToJsonElement(raw).jsonObject
            when (frame.s("kind")) {
                "hello" -> {
                    require(hostNonce.isEmpty())
                    hostNonce = encode64(decode64(frame.s("nonce"), 32))
                    val state = SecretStream.State()
                    val header = ByteArray(24)
                    check(sodium.cryptoSecretStreamInitPush(state, header, tx))
                    push = state
                    sendFrame(
                        jsonObject("kind" to "stream", "header" to encode64(header)).toString()
                    )
                }
                "stream" -> {
                    require(hostNonce.isNotEmpty() && pull == null && push != null)
                    val state = SecretStream.State()
                    check(
                        sodium.cryptoSecretStreamInitPull(
                            state,
                            decode64(frame.s("header"), 24),
                            rx,
                        )
                    )
                    pull = state
                    ready = true
                    while (waiting.isNotEmpty()) send(waiting.removeFirst())
                    readyCallback()
                }
                "data" -> {
                    require(ready)
                    val encrypted = decode64(frame.s("body"))
                    require(encrypted.size >= 17)
                    val plain = ByteArray(encrypted.size - 17)
                    val size = LongArray(1)
                    val tag = ByteArray(1)
                    val ad = aad("host")
                    check(
                        sodium.cryptoSecretStreamPull(
                            pull!!,
                            plain,
                            size,
                            tag,
                            encrypted,
                            encrypted.size.toLong(),
                            ad,
                            ad.size.toLong(),
                        ) && tag[0] == 0.toByte()
                    )
                    val value =
                        wireJson
                            .parseToJsonElement(String(plain, 0, size[0].toInt(), Charsets.UTF_8))
                            .jsonObject
                    require(
                        value.s("v") == "1" &&
                            value.s("type") in listOf("response", "event", "request")
                    )
                    message(value)
                }
                else -> error("Unexpected frame")
            }
        } catch (_: Exception) {
            close()
            failed()
        }
    }

    @Synchronized
    fun close() {
        if (closed) return
        closed = true
        tx.fill(0)
        rx.fill(0)
        ownNonce.fill(0)
        push?.clear()
        pull?.clear()
        push = null
        pull = null
        waiting.clear()
    }
}
