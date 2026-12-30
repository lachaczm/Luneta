package io.github.lachaczm.luneta.android

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.net.Uri
import java.io.File
import kotlin.coroutines.resume
import kotlinx.serialization.encodeToString
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.*

data class PhoneState(
    val language: String = "",
    val hosts: List<PairedHost> = emptyList(),
    val activeHost: String = "",
    val status: String = "offline",
    val view: JsonObject? = null,
    val error: String = "",
    val notice: String = "",
    val history: List<JsonObject> = emptyList(),
    val historyProject: String = "",
    val more: Boolean = false,
    val loading: Boolean = false,
    val outbox: List<JsonObject> = emptyList(),
    val pushReady: Boolean = false,
    val materialRevision: Long = 0,
    val preparing: DraftTarget? = null,
    val transfer: MaterialProgress? = null,
)

class RemoteRepository(private val context: Context) {
    val store = PhoneStore(context)
    val materials = MaterialStore(context, store)
    private val work = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var importJob: Job? = null
    private val mutable =
        MutableStateFlow(
            PhoneState(
                language = store.language(),
                hosts = store.hosts(),
                activeHost = store.activeHost(),
                error = if (store.damaged) "STORAGE" else "",
            )
        )
    val state = mutable.asStateFlow()
    private val handler = Handler(Looper.getMainLooper())
    private val http =
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(25, TimeUnit.SECONDS)
            .build()
    private var socket: WebSocket? = null
    private var cipher: RemoteCipher? = null
    private var visible = false
    private var generation = 0
    private var retry = 0
    private var currentToken = ""
    private var pendingNotification = ""
    private val callbacks = mutableMapOf<String, (JsonObject) -> Unit>()
    private val attachmentRequests = mutableSetOf<String>()
    private val transfers = MaterialTransfers(store, materials, work, { state.value },
        { method, params -> awaitAttachment(method, params) }, ::refreshOutbox,
        { progress -> mutable.update { it.copy(transfer = progress) } },
        { id -> mutable.update { if (it.transfer?.requestId == id) it.copy(transfer = null) else it } },
        { code -> if (code == "MATERIAL_CANCELLED") mutable.update { it.copy(notice = code, error = "") } else reportMaterialError(code) },
        { id, params -> request("send", params, id = id) },
    )

    private data class Chunk(val total: Int, var next: Int, val text: StringBuilder, val at: Long)

    private val chunks = mutableMapOf<String, Chunk>()

    init {
        Texts.language = state.value.language.ifBlank { "pl" }
        if (!store.damaged) {
            materials.cleanOrphans(store.materialFileIds())
            for (record in store.outbox().values.mapNotNull { it as? JsonObject }) {
                val tab = record.obj("params")?.s("tabId").orEmpty()
                if (tab.isNotBlank()) store.migrateDraft(DraftTarget(record.s("hostId"), tab).key, tab)
            }
        }
        refreshOutbox()
        val pendingImport = store.pendingImport()
        if (pendingImport != null) {
            importMaterials(
                DraftTarget(pendingImport.s("hostId"), pendingImport.s("tabId")),
                pendingImport.strings("uris").map(Uri::parse),
                pendingImport.s("source", "file"),
                pendingImport.s("cameraPath"),
            )
        }
    }

    private fun host() = state.value.hosts.find { it.pair.hostId == state.value.activeHost }

    fun language(value: String) {
        if (value !in listOf("pl", "en", "ru")) return
        store.setLanguage(value)
        Texts.language = value
        mutable.update { it.copy(language = value) }
        registerToken()
        PushRegistrationWorker.enqueue(context)
    }

    fun foreground(active: Boolean) {
        if (active && visible && socket != null) return
        visible = active
        if (active) connect()
        else {
            disconnect()
            store.flush()
        }
    }

    fun add(raw: String) {
        try {
            val pair = Pairing.parse(raw)
            val hosts =
                state.value.hosts.filterNot { it.pair.hostId == pair.hostId } + PairedHost(pair)
            store.setHosts(hosts)
            store.setActive(pair.hostId)
            mutable.update {
                it.copy(hosts = hosts, activeHost = pair.hostId, error = "", notice = "")
            }
            connect()
        } catch (_: Exception) {
            mutable.update { it.copy(error = "PAIRING") }
        }
    }

    fun selectHost(id: String) {
        if (state.value.hosts.none { it.pair.hostId == id }) return
        store.setActive(id)
        mutable.update {
            it.copy(activeHost = id, view = null, history = emptyList(), historyProject = "")
        }
        pendingNotification = ""
        connect()
        refreshOutbox()
    }

    fun forget() {
        val id = state.value.activeHost
        disconnect()
        val hosts = state.value.hosts.filterNot { it.pair.hostId == id }
        store.setHosts(hosts)
        store.setActive(hosts.firstOrNull()?.pair?.hostId ?: "")
        mutable.update {
            it.copy(
                hosts = hosts,
                activeHost = hosts.firstOrNull()?.pair?.hostId ?: "",
                view = null,
                history = emptyList(),
                historyProject = "",
                status = "offline",
                error = "",
            )
        }
        refreshOutbox()
        connect()
    }

    fun reconnect() = connect()

    private fun disconnect() {
        transfers.pause()
        generation++
        cipher?.close()
        cipher = null
        socket?.cancel()
        socket = null
        synchronized(callbacks) { callbacks.clear() }
        synchronized(attachmentRequests) { attachmentRequests.clear() }
        chunks.clear()
        mutable.update { it.copy(status = "offline", loading = false) }
    }

    fun connect() {
        disconnect()
        if (!visible || store.damaged) return
        val selected = host() ?: return
        if (!selected.approved && selected.pair.expiresAt < System.currentTimeMillis()) {
            mutable.update { it.copy(error = "PAIRING_EXPIRED") }
            return
        }
        val epoch = generation
        mutable.update { it.copy(status = "connecting", error = "", view = null) }
        val url =
            selected.pair.relay.trimEnd('/').replaceFirst("http", "ws") +
                "/v1/hosts/" +
                selected.pair.hostId +
                "/devices/" +
                selected.pair.deviceId
        socket =
            http.newWebSocket(
                Request.Builder()
                    .url(url)
                    .header("Authorization", "Bearer " + selected.pair.token)
                    .build(),
                object : WebSocketListener() {
                    override fun onOpen(ws: WebSocket, response: Response) {
                        if (epoch != generation) {
                            ws.cancel()
                            return
                        }
                        try {
                            cipher =
                                RemoteCipher(
                                    selected.pair,
                                    { raw ->
                                        if (epoch == generation && !ws.send(raw))
                                            error("Connection closed")
                                    },
                                    { value -> if (epoch == generation) message(value) },
                                    {
                                        if (epoch == generation) {
                                            retry = 0
                                            mutable.update { it.copy(status = "connected") }
                                            request(
                                                "state",
                                                jsonObject(
                                                    "deviceName" to
                                                        (Build.MANUFACTURER + " " + Build.MODEL)
                                                ),
                                            )
                                        }
                                    },
                                    {
                                        if (epoch == generation) {
                                            mutable.update { it.copy(error = "CRYPTO") }
                                            ws.close(1008, "Connection could not be verified")
                                        }
                                    },
                                )
                            cipher!!.start()
                        } catch (_: Throwable) {
                            mutable.update { it.copy(error = "CRYPTO") }
                            ws.cancel()
                        }
                    }

                    override fun onMessage(ws: WebSocket, text: String) {
                        if (epoch == generation) cipher?.receive(text)
                    }

                    override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                        closed(epoch, null)
                    }

                    override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                        closed(epoch, response?.code)
                    }
                },
            )
    }

    private fun closed(epoch: Int, code: Int?) {
        if (epoch != generation) return
        transfers.pause()
        cipher?.close()
        cipher = null
        socket = null
        synchronized(callbacks) { callbacks.clear() }
        synchronized(attachmentRequests) { attachmentRequests.clear() }
        mutable.update {
            it.copy(
                status = "offline",
                loading = false,
                error = if (code == 401) "REVOKED" else it.error,
            )
        }
        if (visible && code != 401) {
            val delay = minOf(30000L, 2000L shl minOf(retry++, 4))
            handler.postDelayed({ if (epoch == generation && visible) connect() }, delay)
        }
    }

    private fun message(value: JsonObject) {
        if (value.s("type") == "response") {
            val id = value.s("id")
            val attachmentReply = synchronized(attachmentRequests) { attachmentRequests.remove(id) }
            val record = store.outbox().obj(id)
            if (record != null) {
                if (value.b("ok")) {
                    val params = record.obj("params") ?: jsonObject()
                    val key = record.s("hostId") + ":" + params.s("tabId")
                    val sentIds = record.strings("materialIds").toSet()
                    val sent = store.materials(key).filter { it.id in sentIds }
                    store.finishDraft(key, params.s("text"), sentIds)
                    store.putRequest(id, null)
                    sent.forEach(materials::delete)
                    mutable.update { it.copy(notice = "SENT", error = "", materialRevision = it.materialRevision + 1) }
                } else {
                    val code = value.obj("error")?.s("code") ?: "ERROR"
                    if (code != "UNCERTAIN") store.putRequest(id, null)
                    else store.putRequest(id, JsonObject(record.toMutableMap().apply { put("phase", JsonPrimitive("uncertain")) }))
                    mutable.update { it.copy(error = code) }
                }
                refreshOutbox()
            } else if (!value.b("ok") && !attachmentReply) {
                mutable.update {
                    it.copy(error = value.obj("error")?.s("code") ?: "ERROR", loading = false)
                }
            }
            val result = value.obj("result")
            if (value.b("ok") && result?.containsKey("sequence") == true) applyView(result)
            synchronized(callbacks) { callbacks.remove(id) }?.invoke(value)
            return
        }
        if (value.s("type") != "event") return
        when (value.s("event")) {
            "state" -> value.obj("data")?.let(::applyView)
            "paired" -> {
                markApproved()
                request("state")
                registerToken()
            }
            "revoked" -> {
                mutable.update { it.copy(error = "REVOKED") }
                disconnect()
            }
            "notice" -> mutable.update { it.copy(notice = "NOTICE") }
            "chunk" -> {
                val d = value.obj("data") ?: return
                val id = d.s("id")
                val index = d.s("index").toIntOrNull() ?: return
                val total = d.s("total").toIntOrNull() ?: return
                require(total in 1..256 && index in 0 until total)
                if (index == 0) {
                    require(chunks.size < 4)
                    chunks[id] = Chunk(total, 0, StringBuilder(), System.currentTimeMillis())
                }
                val chunk = chunks[id] ?: error("Missing chunk")
                require(
                    chunk.total == total &&
                        chunk.next == index &&
                        System.currentTimeMillis() - chunk.at < 30000
                )
                chunk.text.append(d.s("text"))
                require(chunk.text.length <= 8 * 1024 * 1024)
                chunk.next++
                if (chunk.next == total) {
                    chunks.remove(id)
                    message(wireJson.parseToJsonElement(chunk.text.toString()).jsonObject)
                }
            }
        }
    }

    private fun markApproved() {
        val id = state.value.activeHost
        val hosts =
            state.value.hosts.map { if (it.pair.hostId == id) it.copy(approved = true) else it }
        store.setHosts(hosts)
        mutable.update { it.copy(hosts = hosts) }
    }

    private fun applyView(incoming: JsonObject) {
        val previous = state.value.view
        val newer = incoming.s("sequence").toLongOrNull() ?: return
        if (previous != null && newer < (previous.s("sequence").toLongOrNull() ?: 0)) return
        var view = incoming
        val chat = incoming.obj("chat")
        val old = previous?.obj("chat")
        if (
            !incoming.b("full") && chat != null && old != null && chat.s("tabId") == old.s("tabId")
        ) {
            val turns = (old.rows("turns") + chat.rows("turns")).associateBy { it.s("id") }
            val ids = incoming.strings("turnIds")
            if (ids.any { !turns.containsKey(it) }) {
                request("state")
                return
            }
            val merged =
                JsonObject(
                    chat.toMutableMap().apply {
                        put("turns", JsonArray(ids.map { turns.getValue(it) }))
                    }
                )
            view = JsonObject(incoming.toMutableMap().apply { put("chat", merged) })
        }
        val name = view.obj("host")?.s("name").orEmpty()
        val active = state.value.activeHost
        if (host()?.name != name && name.isNotEmpty()) {
            val hosts =
                state.value.hosts.map { if (it.pair.hostId == active) it.copy(name = name) else it }
            store.setHosts(hosts)
            mutable.update { it.copy(hosts = hosts) }
        }
        mutable.update {
            it.copy(
                view = view,
                status = if (view.b("paired")) "connected" else "confirm",
                loading = false,
            )
        }
        if (view.b("paired")) {
            if (host()?.approved != true) {
                markApproved()
                registerToken()
            }
            if (pendingNotification.isNotEmpty()) {
                val event = pendingNotification
                pendingNotification = ""
                request("notification.open", jsonObject("eventId" to event))
            }
        }
    }

    private fun request(
        method: String,
        params: JsonObject = jsonObject(),
        callback: ((JsonObject) -> Unit)? = null,
        id: String = UUID.randomUUID().toString(),
    ): String {
        val c = cipher
        if (c == null) {
            mutable.update { it.copy(error = "OFFLINE", loading = false) }
            return id
        }
        if (callback != null) synchronized(callbacks) { callbacks[id] = callback }
        try {
            c.send(
                jsonObject(
                    "v" to 1,
                    "type" to "request",
                    "id" to id,
                    "method" to method,
                    "params" to params,
                )
            )
        } catch (_: Exception) {
            mutable.update { it.copy(error = "OFFLINE", loading = false) }
        }
        return id
    }

    private suspend fun awaitAttachment(method: String, params: JsonObject): JsonObject = withTimeout(25000L) {
        suspendCancellableCoroutine { continuation ->
            val id = UUID.randomUUID().toString()
            synchronized(attachmentRequests) { attachmentRequests.add(id) }
            continuation.invokeOnCancellation {
                synchronized(callbacks) { callbacks.remove(id) }
                synchronized(attachmentRequests) { attachmentRequests.remove(id) }
            }
            request(method, params, { reply -> if (continuation.isActive) continuation.resume(reply) }, id)
        }
    }

    fun refresh() {
        request("state")
    }

    fun selectTab(id: String) {
        mutable.update {
            it.copy(historyProject = "", history = emptyList(), loading = true, error = "")
        }
        request("select", jsonObject("tabId" to id))
    }

    fun history(project: String, query: String = "", more: Boolean = false) {
        mutable.update {
            it.copy(
                historyProject = project,
                history = if (more) it.history else emptyList(),
                loading = true,
                error = "",
            )
        }
        request(
            "history",
            jsonObject("projectId" to project, "query" to query, "more" to more),
            { reply ->
                mutable.update {
                    it.copy(
                        history =
                            if (reply.b("ok")) {
                                val rows = reply.obj("result")?.rows("rows") ?: emptyList()
                                if (more) it.history + rows else rows
                            } else it.history,
                        more = reply.obj("result")?.b("more") ?: false,
                        loading = false,
                    )
                }
            },
        )
    }

    fun closeHistory() {
        mutable.update { it.copy(historyProject = "", history = emptyList()) }
    }

    fun open(project: String, id: String) {
        mutable.update { it.copy(historyProject = "", loading = true, error = "") }
        request("open", jsonObject("projectId" to project, "threadId" to id))
    }

    fun fresh(project: String) {
        mutable.update { it.copy(historyProject = "", loading = true, error = "") }
        request("fresh", jsonObject("projectId" to project))
    }

    private fun draftKey(tab: String) = state.value.activeHost + ":" + tab

    fun draft(tab: String) = store.migrateDraft(draftKey(tab), tab)

    fun saveDraft(tab: String, text: String) {
        store.setDraft(draftKey(tab), text)
    }

    fun draftMaterials(target: DraftTarget) = store.materials(target.key)

    fun materialsLocked(target: DraftTarget) = store.outbox().values.any {
        val record = it as? JsonObject
        record?.s("hostId") == target.hostId && record.obj("params")?.s("tabId") == target.tabId
    }

    fun reportMaterialError(code: String) {
        mutable.update { it.copy(error = code) }
    }

    fun importMaterials(target: DraftTarget, uris: List<Uri>, source: String, cameraPath: String = "") {
        if (uris.isEmpty()) return
        if (importJob?.isActive == true || materialsLocked(target)) {
            reportMaterialError("BUSY")
            return
        }
        if (state.value.hosts.none { it.pair.hostId == target.hostId }) {
            reportMaterialError("FORBIDDEN")
            return
        }
        val limited = uris.take(MaterialLimits().count + 1)
        fun pending(remaining: List<Uri>): JsonObject? = if (remaining.isEmpty()) null else jsonObject(
                "hostId" to target.hostId, "tabId" to target.tabId, "source" to source,
                "cameraPath" to cameraPath,
                "uris" to JsonArray(remaining.map { JsonPrimitive(it.toString()) }),
            )
        store.setPendingImport(pending(limited))
        mutable.update { it.copy(preparing = target, error = "") }
        importJob = work.launch {
            try {
                for ((index, uri) in limited.withIndex()) {
                    val existing = draftMaterials(target)
                    val coroutine = currentCoroutineContext()
                    val material = withContext(Dispatchers.IO) {
                        materials.import(uri, source, existing, MaterialLimits.from(state.value.view) ?: MaterialLimits()) { coroutine.ensureActive() }
                    }
                    store.finishMaterialImport(target.key, material, pending(limited.drop(index + 1)))
                    mutable.update { it.copy(materialRevision = it.materialRevision + 1) }
                }
            } catch (_: CancellationException) {
                mutable.update { it.copy(notice = "MATERIAL_CANCELLED") }
            } catch (e: Exception) {
                val code = e.message?.takeIf { it in setOf("MATERIAL_COUNT", "MATERIAL_SIZE", "MATERIAL_TOTAL", "MATERIAL_EMPTY", "MATERIAL_TYPE", "STORAGE") } ?: "MATERIAL_READ"
                reportMaterialError(code)
            } finally {
                withContext(NonCancellable) {
                    store.setPendingImport(null)
                    for (uri in uris) runCatching {
                        context.contentResolver.releasePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    if (cameraPath.isNotBlank()) runCatching {
                        val camera = File(context.cacheDir, "camera").canonicalFile
                        val file = File(cameraPath).canonicalFile
                        if (file.parentFile == camera) file.delete()
                    }
                    withContext(Dispatchers.IO) { materials.cleanOrphans(store.materialFileIds()) }
                    mutable.update { it.copy(preparing = null) }
                }
            }
        }
    }

    fun cancelMaterialImport() { importJob?.cancel() }

    fun removeMaterial(target: DraftTarget, id: String) {
        if (materialsLocked(target) || state.value.preparing == target) return
        val existing = draftMaterials(target)
        val material = existing.find { it.id == id } ?: return
        store.setMaterials(target.key, existing.filterNot { it.id == id })
        materials.delete(material)
        mutable.update { it.copy(materialRevision = it.materialRevision + 1) }
    }

    fun send(text: String, model: String, effort: String, steer: Boolean = false, textOnly: Boolean = false) {
        val chat = state.value.view?.obj("chat") ?: return
        if (text.isBlank() || state.value.status != "connected" || state.value.outbox.isNotEmpty() || state.value.preparing != null) return
        val target = DraftTarget(state.value.activeHost, chat.s("tabId"))
        val selected = if (textOnly) emptyList() else draftMaterials(target)
        if (selected.isNotEmpty()) {
            if (steer) { reportMaterialError("MATERIAL_STEER"); return }
            val limits = MaterialLimits.from(state.value.view) ?: run { reportMaterialError("MATERIAL_UPDATE"); return }
            try { limits.validate(selected) } catch (e: Exception) { reportMaterialError(e.message ?: "MATERIAL_SIZE"); return }
        }
        store.flush()
        val id = UUID.randomUUID().toString()
        val method = if (steer) "steer" else "send"
        val params =
            JsonObject(jsonObject(
                "tabId" to chat.s("tabId"),
                "text" to text,
                "model" to model,
                "effort" to effort,
                "turnId" to chat.s("active"),
            ).toMutableMap().apply { if (selected.isNotEmpty()) put("attachmentIds", JsonArray(selected.map { JsonPrimitive(it.remoteId) })) })
        val record =
            jsonObject(
                "id" to id,
                "hostId" to state.value.activeHost,
                "method" to method,
                "params" to params,
                "created" to System.currentTimeMillis(),
                "phase" to if (selected.isEmpty()) "sending" else "uploading",
                "materialIds" to JsonArray(selected.map { JsonPrimitive(it.id) }),
                "materials" to wireJson.parseToJsonElement(wireJson.encodeToString(selected)),
            )
        store.putRequest(id, record)
        refreshOutbox()
        mutable.update { it.copy(error = "", notice = "SENDING") }
        if (selected.isEmpty()) request(method, params, id = id) else transfers.resume(id)
    }

    fun resumeTransfer(id: String) = transfers.resume(id)

    fun cancelTransfer(id: String) = transfers.cancel(id)

    private fun refreshOutbox() {
        mutable.update {
            it.copy(
                outbox =
                    store
                        .outbox()
                        .values
                        .mapNotNull { x -> x as? JsonObject }
                        .filter { x -> x.s("hostId") == it.activeHost }
            )
        }
    }

    fun checkRequest(id: String) {
        request(
            "request.status",
            jsonObject("requestId" to id),
            { reply ->
                val result = reply.obj("result") ?: return@request
                val response = result.obj("response")
                if (result.s("state") == "done" && response != null) message(response)
                else {
                    store.outbox().obj(id)?.let { record ->
                        store.putRequest(id, JsonObject(record.toMutableMap().apply {
                            put("phase", JsonPrimitive(if (result.s("state") == "unknown") "unreceived" else "uncertain"))
                        }))
                        refreshOutbox()
                    }
                    mutable.update {
                        it.copy(
                            error =
                                if (result.s("state") == "unknown") "NOT_RECEIVED" else "UNCERTAIN"
                        )
                    }
                }
            },
        )
    }

    fun retryUnreceived(id: String) {
        val record = store.outbox().obj(id) ?: return
        if (record.s("phase") != "unreceived" || record.s("hostId") != state.value.activeHost || state.value.status != "connected") return
        store.putRequest(id, JsonObject(record.toMutableMap().apply { put("phase", JsonPrimitive("sending")) }))
        refreshOutbox()
        request(record.s("method"), record.obj("params")!!, id = id)
    }

    fun discardUncertain(id: String) {
        store.setOutbox(JsonObject(store.outbox().toMutableMap().apply { remove(id) }))
        refreshOutbox()
    }

    fun stop() {
        val chat = state.value.view?.obj("chat") ?: return
        request("stop", jsonObject("tabId" to chat.s("tabId"), "turnId" to chat.s("active")))
    }

    fun older() {
        val chat = state.value.view?.obj("chat") ?: return
        request("older", jsonObject("tabId" to chat.s("tabId")))
    }

    fun decide(approval: JsonObject, allow: Boolean, answers: Map<String, String>) {
        val chat = state.value.view?.obj("chat") ?: return
        request(
            "decide",
            jsonObject(
                "tabId" to chat.s("tabId"),
                "turnId" to chat.s("active"),
                "key" to approval.s("key"),
                "allow" to allow,
                "answers" to JsonObject(answers.mapValues { JsonPrimitive(it.value) }),
            ),
        )
    }

    fun setToken(token: String) {
        currentToken = token
        mutable.update { it.copy(pushReady = token.isNotEmpty()) }
        registerToken()
    }

    private fun registerToken() {
        if (currentToken.isNotEmpty() && host()?.approved == true && cipher != null)
            request(
                "push.register",
                jsonObject(
                    "token" to currentToken,
                    "language" to state.value.language.ifBlank { "pl" },
                ),
            )
    }

    fun notification(hostId: String, eventId: String) {
        if (state.value.hosts.none { it.pair.hostId == hostId }) return
        if (state.value.activeHost != hostId) selectHost(hostId)
        pendingNotification = eventId
        if (state.value.status == "connected") request("state")
    }

    fun clearError() {
        mutable.update { it.copy(error = "", notice = "") }
    }
}
