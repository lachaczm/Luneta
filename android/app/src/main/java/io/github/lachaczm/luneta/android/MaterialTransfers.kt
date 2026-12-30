package io.github.lachaczm.luneta.android

import java.util.Base64
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*

data class MaterialProgress(val requestId: String, val target: DraftTarget, val received: Long, val total: Long, val name: String)

private class MaterialFailure(val code: String) : Exception(code)

/** Uploads only stage bytes. The single persisted send is dispatched after every finish ACK. */
class MaterialTransfers(
    private val phone: PhoneStore,
    private val files: MaterialStore,
    private val scope: CoroutineScope,
    private val state: () -> PhoneState,
    private val call: suspend (String, JsonObject) -> JsonObject,
    private val changed: () -> Unit,
    private val progress: (MaterialProgress) -> Unit,
    private val ended: (String) -> Unit,
    private val report: (String) -> Unit,
    private val dispatch: (String, JsonObject) -> Unit,
) {
    private var job: Job? = null

    fun pause() { job?.cancel() }

    private fun record(id: String) = phone.outbox().obj(id)
    private fun save(id: String, value: JsonObject) { phone.putRequest(id, value); changed() }
    private fun fields(value: JsonObject, vararg values: Pair<String, Any?>) = JsonObject(value.toMutableMap().apply { putAll(jsonObject(*values)) })
    private fun phase(id: String, value: String) { record(id)?.let { save(id, fields(it, "phase" to value)) } }
    private fun target(value: JsonObject) = DraftTarget(value.s("hostId"), value.obj("params")!!.s("tabId"))
    private fun snapshot(value: JsonObject) = wireJson.decodeFromString<List<DraftMaterial>>(value.getValue("materials").toString())

    private suspend fun request(method: String, params: JsonObject): JsonObject {
        val reply = call(method, params)
        if (!reply.b("ok")) throw MaterialFailure(reply.obj("error")?.s("code") ?: "ERROR")
        return reply.obj("result") ?: throw MaterialFailure("MATERIAL_REPLY")
    }

    private fun descriptor(result: JsonObject, material: DraftMaterial): JsonObject {
        val d = result.obj("attachment") ?: throw MaterialFailure("MATERIAL_REPLY")
        val received = d.s("received").toLongOrNull() ?: -1L
        if (d.s("id") != material.remoteId || d.s("size").toLongOrNull() != material.size ||
            d.s("name") != material.name || d.s("mime") != material.mime ||
            d.s("kind") != (if (material.isImage) "image" else "file") ||
            received !in 0..material.size || d.s("state") !in setOf("uploading", "ready", "submitted") ||
            (d.s("state") != "uploading" && received != material.size)) throw MaterialFailure("MATERIAL_REPLY")
        return d
    }

    fun resume(id: String) {
        if (job?.isActive == true) return
        val first = record(id) ?: return
        if (first.s("hostId") != state().activeHost || state().status != "connected") { report("OFFLINE"); return }
        if (first.s("phase") == "cancelling") { cancel(id); return }
        if (first.s("phase") !in setOf("uploading", "paused", "failed")) return
        val limits = MaterialLimits.from(state().view) ?: run { report("MATERIAL_UPDATE"); return }
        job = scope.launch {
            val destination = target(first)
            try {
                phase(id, "uploading")
                var selected = snapshot(record(id)!!)
                limits.validate(selected)
                val total = selected.sumOf { it.size }
                var completed = 0L
                for (index in selected.indices) {
                    currentCoroutineContext().ensureActive()
                    var material = selected[index]
                    if (!files.exists(material)) throw MaterialFailure("MATERIAL_MISSING")
                    fun params() = jsonObject("tabId" to destination.tabId, "uploadId" to material.remoteId)
                    var ack = try {
                        descriptor(request("attachment.status", params()), material)
                    } catch (e: MaterialFailure) {
                        if (e.code != "STALE") throw e
                        material = material.copy(uploadId = UUID.randomUUID().toString())
                        selected = selected.toMutableList().apply { set(index, material) }
                        val current = record(id) ?: return@launch
                        val send = JsonObject(current.obj("params")!!.toMutableMap().apply { put("attachmentIds", JsonArray(selected.map { JsonPrimitive(it.remoteId) })) })
                        phone.setMaterials(destination.key, phone.materials(destination.key).map { if (it.id == material.id) material else it })
                        save(id, fields(current, "params" to send, "materials" to wireJson.parseToJsonElement(wireJson.encodeToString(selected))))
                        descriptor(request("attachment.begin", fields(params(), "name" to material.name, "mime" to material.mime, "size" to material.size, "sha256" to material.sha256)), material)
                    }
                    if (ack.s("state") == "submitted") throw MaterialFailure("UNCERTAIN")
                    var offset = ack.s("received").toLong()
                    progress(MaterialProgress(id, destination, completed + offset, total, material.name))
                    if (ack.s("state") == "uploading") {
                        withContext(Dispatchers.IO) {
                            files.open(material).use { input ->
                                val buffer = ByteArray(limits.chunkBytes)
                                var skip = offset
                                while (skip > 0) {
                                    currentCoroutineContext().ensureActive()
                                    val count = input.read(buffer, 0, minOf(skip, buffer.size.toLong()).toInt())
                                    if (count <= 0) throw MaterialFailure("MATERIAL_MISSING")
                                    skip -= count
                                }
                                while (offset < material.size) {
                                    currentCoroutineContext().ensureActive()
                                    val count = minOf(buffer.size.toLong(), material.size - offset).toInt()
                                    var read = 0
                                    while (read < count) {
                                        val n = input.read(buffer, read, count - read)
                                        if (n <= 0) throw MaterialFailure("MATERIAL_MISSING")
                                        read += n
                                    }
                                    val next = descriptor(request("attachment.chunk", fields(params(), "offset" to offset, "data" to Base64.getEncoder().encodeToString(buffer.copyOf(count)))), material)
                                    if (next.s("received").toLong() != offset + count) throw MaterialFailure("MATERIAL_REPLY")
                                    offset += count
                                    progress(MaterialProgress(id, destination, completed + offset, total, material.name))
                                }
                            }
                        }
                        ack = descriptor(request("attachment.finish", params()), material)
                    }
                    if (ack.s("state") != "ready") throw MaterialFailure("MATERIAL_REPLY")
                    completed += material.size
                }
                currentCoroutineContext().ensureActive()
                val final = record(id) ?: return@launch
                if (final.s("phase") != "uploading" || state().activeHost != destination.hostId || state().status != "connected") throw CancellationException()
                // The payload is immutable from this durable point, including after a lost response.
                phase(id, "sending")
                dispatch(id, final.obj("params")!!)
            } catch (_: CancellationException) {
                if (record(id)?.s("phase") == "uploading") phase(id, "paused")
            } catch (e: Exception) {
                val code = (e as? MaterialFailure)?.code ?: e.message?.takeIf { it.startsWith("MATERIAL_") } ?: "MATERIAL_READ"
                phase(id, if (code == "UNCERTAIN") "uncertain" else "failed")
                report(code)
            } finally { ended(id) }
        }
    }

    fun cancel(id: String) {
        val value = record(id) ?: return
        if (value.s("phase") !in setOf("uploading", "paused", "failed", "cancelling")) return
        phase(id, "cancelling")
        val previous = job
        previous?.cancel()
        job = scope.launch {
            previous?.join()
            try {
                val destination = target(value)
                if (state().status == "connected" && state().activeHost == value.s("hostId")) {
                    for (material in snapshot(record(id) ?: return@launch)) {
                        try {
                            val reply = request("attachment.cancel", jsonObject("tabId" to destination.tabId, "uploadId" to material.remoteId))
                            if (!reply.b("cancelled")) throw MaterialFailure("MATERIAL_REPLY")
                        } catch (e: MaterialFailure) {
                            if (e.code !in setOf("STALE", "FORBIDDEN", "BAD_REQUEST")) throw e
                        }
                    }
                }
                // No send exists in these phases. Offline staging expires on the host.
                phone.putRequest(id, null)
                changed()
                report("MATERIAL_CANCELLED")
            } catch (_: CancellationException) {
                // The durable cancelling phase can be completed after reconnecting.
            } catch (e: Exception) { report((e as? MaterialFailure)?.code ?: "OFFLINE") }
            finally { ended(id) }
        }
    }
}
