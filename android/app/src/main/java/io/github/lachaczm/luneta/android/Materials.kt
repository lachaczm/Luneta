package io.github.lachaczm.luneta.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.io.InputStream
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.UUID
import javax.crypto.CipherOutputStream
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class DraftTarget(val hostId: String, val tabId: String) {
    val key: String get() = "$hostId:$tabId"
}

@Serializable
data class DraftMaterial(
    val id: String,
    val name: String,
    val mime: String,
    val size: Long,
    val sha256: String,
    val source: String = "file",
    val uploadId: String = "",
) {
    val isImage: Boolean get() = mime.startsWith("image/")
    val remoteId: String get() = uploadId.ifBlank { id }
}

data class MaterialLimits(
    val count: Int = 6,
    val fileBytes: Long = 20L * 1024 * 1024,
    val totalBytes: Long = 32L * 1024 * 1024,
    val imageBytes: Long = 10L * 1024 * 1024,
    val chunkBytes: Int = 192 * 1024,
) {
    fun check(existing: List<DraftMaterial>, size: Long, mime: String = "application/octet-stream") {
        require(existing.size < count) { "MATERIAL_COUNT" }
        require(!mime.startsWith("image/") || mime in imageTypes) { "MATERIAL_TYPE" }
        require(size >= 0 && size <= (if (mime.startsWith("image/")) imageBytes else fileBytes)) { "MATERIAL_SIZE" }
        require(existing.sumOf { it.size } + size <= totalBytes) { "MATERIAL_TOTAL" }
    }

    fun validate(materials: List<DraftMaterial>) {
        val accepted = mutableListOf<DraftMaterial>()
        materials.forEach { check(accepted, it.size, it.mime); accepted += it }
    }

    companion object {
        val imageTypes = setOf("image/png", "image/jpeg", "image/webp")

        fun from(view: JsonObject?): MaterialLimits? {
            val c = view?.obj("capabilities")?.obj("attachments") ?: return null
            if (c.s("version") != "1") return null
            fun number(name: String, max: Long) = c.s(name).toLongOrNull()?.takeIf { it in 1..max }
            return MaterialLimits(
                number("maxAttachments", 6)?.toInt() ?: return null,
                number("maxFileBytes", 20L * 1024 * 1024) ?: return null,
                number("maxMessageBytes", 32L * 1024 * 1024) ?: return null,
                number("maxImageBytes", 10L * 1024 * 1024) ?: return null,
                number("chunkBytes", 192L * 1024)?.toInt() ?: return null,
            )
        }
    }
}

fun materialName(value: String): String {
    var name = value.substringAfterLast('/').substringAfterLast('\\')
        .map { if (it.code < 32 || it.code == 127 || it in "<>:\"/\\|?*") '_' else it }.joinToString("")
        .trim().trimEnd('.', ' ').ifBlank { "file" }
    if (name.substringBefore('.').uppercase() in setOf("CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9")) name = "_$name"
    if (name.length > 160) {
        val extension = Regex("\\.[A-Za-z0-9]{1,12}$").find(name)?.value.orEmpty()
        var base = name.take(160 - extension.length)
        if (base.lastOrNull()?.isHighSurrogate() == true) base = base.dropLast(1)
        name = base + extension
    }
    return name.trimEnd('.', ' ')
}

/** Copies content while the temporary URI permission is held. Only encrypted bytes are retained. */
class MaterialStore(private val context: Context, private val phone: PhoneStore) {
    private val directory = File(context.noBackupFilesDir, "materials").apply {
        check(mkdirs() || isDirectory) { "STORAGE" }
    }

    private fun file(id: String): File {
        require(runCatching { UUID.fromString(id).toString() == id }.getOrDefault(false))
        return File(directory, "$id.bin")
    }

    fun open(material: DraftMaterial): InputStream = try {
        phone.openMaterial(file(material.id))
    } catch (_: Exception) {
        error("MATERIAL_MISSING")
    }

    fun exists(material: DraftMaterial) = file(material.id).isFile

    fun delete(material: DraftMaterial) { file(material.id).delete() }

    fun cleanOrphans(retained: Set<String>) {
        directory.listFiles()?.filter {
            it.extension == "part" || (it.extension == "bin" && it.nameWithoutExtension !in retained)
        }?.forEach { it.delete() }
    }

    private fun oriented(bitmap: Bitmap, input: () -> InputStream?): Bitmap {
        val orientation = runCatching {
            input()?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        }.getOrNull()
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(270f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
        }
        return if (matrix.isIdentity) bitmap else Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true).also {
            if (it !== bitmap) bitmap.recycle()
        }
    }

    fun import(
        uri: Uri,
        source: String,
        existing: List<DraftMaterial>,
        limits: MaterialLimits,
        checkpoint: () -> Unit = {},
    ): DraftMaterial {
        var name = uri.lastPathSegment.orEmpty()
        var declaredSize: Long? = null
        val resolver = context.contentResolver
        if (uri.scheme == "content") {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (n >= 0 && !c.isNull(n)) name = c.getString(n)
                    val s = c.getColumnIndex(OpenableColumns.SIZE)
                    if (s >= 0 && !c.isNull(s)) declaredSize = c.getLong(s).takeIf { it >= 0 }
                }
            }
        }
        var mime = if (source == "camera") "image/jpeg" else
            resolver.getType(uri)?.substringBefore(';')?.lowercase()?.takeIf { it.length <= 120 } ?: "application/octet-stream"
        if (!mime.matches(Regex("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+"))) mime = "application/octet-stream"
        if (source == "file" && mime.startsWith("image/") && mime !in MaterialLimits.imageTypes) mime = "application/octet-stream"
        var normalized: ByteArray? = null
        if (source == "gallery" && mime !in MaterialLimits.imageTypes) {
            require((declaredSize ?: 0) <= 64L * 1024 * 1024) { "MATERIAL_SIZE" }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            require(bounds.outWidth > 0 && bounds.outHeight > 0) { "MATERIAL_TYPE" }
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 4096) sample *= 2
            checkpoint()
            val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: error("MATERIAL_TYPE")
            val bitmap = oriented(decoded) { resolver.openInputStream(uri) }
            try { normalized = ByteArrayOutputStream().use { out -> check(bitmap.compress(Bitmap.CompressFormat.JPEG, 92, out)); out.toByteArray() } } finally { bitmap.recycle() }
            mime = "image/jpeg"
            name = name.substringBeforeLast('.', name) + ".jpg"
            declaredSize = normalized.size.toLong()
        }
        limits.check(existing, declaredSize ?: 0, mime)
        val id = UUID.randomUUID().toString()
        val target = file(id)
        val temporary = File(directory, "$id.part")
        val digest = MessageDigest.getInstance("SHA-256")
        var size = 0L
        try {
            val cipher = phone.encryptMaterial()
            temporary.outputStream().buffered().use { raw ->
                raw.write(cipher.iv)
                CipherOutputStream(raw, cipher).use { encrypted ->
                    (normalized?.let(::ByteArrayInputStream) ?: resolver.openInputStream(uri) ?: error("MATERIAL_READ")).use { input ->
                        val buffer = ByteArray(48 * 1024)
                        while (true) {
                            checkpoint()
                            val read = input.read(buffer)
                            if (read < 0) break
                            size += read
                            limits.check(existing, size, mime)
                            digest.update(buffer, 0, read)
                            encrypted.write(buffer, 0, read)
                        }
                    }
                }
            }
            require(size > 0) { "MATERIAL_EMPTY" }
            checkpoint()
            check(temporary.renameTo(target)) { "STORAGE" }
            return DraftMaterial(id, materialName(name), mime, size, digest.digest().joinToString("") { "%02x".format(it) }, source)
        } finally {
            temporary.delete()
        }
    }

    /** Subsample before decoding; photographs never allocate their full camera resolution for UI. */
    fun thumbnail(material: DraftMaterial, maxEdge: Int = 768): Bitmap? = runCatching {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open(material).use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > maxEdge) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        val bitmap = open(material).use { BitmapFactory.decodeStream(it, null, options) } ?: return@runCatching null
        oriented(bitmap) { open(material) }
    }.getOrNull()
}
