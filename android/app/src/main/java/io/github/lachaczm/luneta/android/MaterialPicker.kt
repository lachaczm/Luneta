package io.github.lachaczm.luneta.android

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File
import java.util.UUID

data class MaterialActions(
    val gallery: (DraftTarget) -> Unit,
    val camera: (DraftTarget) -> Unit,
    val files: (DraftTarget) -> Unit,
)

/** Registered on the activity, so returning from a picker survives reconnects and rotation. */
class MaterialPicker(private val activity: ComponentActivity, private val repo: RemoteRepository) {
    private val pictures = activity.registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(6)) { finish(it) }
    private val documents = activity.registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { finish(it) }
    private val picture = activity.registerForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        val pending = repo.store.picker()
        val uri = pending?.s("uri").orEmpty()
        if (success && uri.isNotBlank()) finish(listOf(Uri.parse(uri))) else cancel()
    }
    private val permission = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launchCamera() else { cancel(); repo.reportMaterialError("CAMERA_DENIED") }
    }

    val actions = MaterialActions(
        gallery = { target -> launch(target, "gallery") { pictures.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) } },
        files = { target -> launch(target, "file") { documents.launch(arrayOf("*/*")) } },
        camera = { target -> launch(target, "camera") {
            if (ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) launchCamera()
            else permission.launch(Manifest.permission.CAMERA)
        } },
    )

    private fun launch(target: DraftTarget, source: String, action: () -> Unit) {
        if (repo.materialsLocked(target) || repo.state.value.preparing != null) return
        repo.store.flush()
        repo.store.setPicker(jsonObject("hostId" to target.hostId, "tabId" to target.tabId, "source" to source))
        try { action() } catch (_: Exception) { cancel(); repo.reportMaterialError("MATERIAL_PICKER") }
    }

    private fun launchCamera() {
        val pending = repo.store.picker() ?: return
        try {
            val folder = File(activity.cacheDir, "camera").apply { check(mkdirs() || isDirectory) }
            val file = File(folder, "Luneta-${UUID.randomUUID()}.jpg")
            val uri = FileProvider.getUriForFile(activity, activity.packageName + ".materials", file)
            repo.store.setPicker(kotlinx.serialization.json.JsonObject(pending.toMutableMap().apply {
                put("cameraPath", kotlinx.serialization.json.JsonPrimitive(file.absolutePath))
                put("uri", kotlinx.serialization.json.JsonPrimitive(uri.toString()))
            }))
            picture.launch(uri)
        } catch (_: Exception) { cancel(); repo.reportMaterialError("MATERIAL_PICKER") }
    }

    private fun finish(uris: List<Uri>) {
        val pending = repo.store.picker() ?: return
        if (uris.isEmpty()) { cancel(); return }
        for (uri in uris) runCatching {
            activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        repo.importMaterials(
            DraftTarget(pending.s("hostId"), pending.s("tabId")), uris,
            pending.s("source", "file"), pending.s("cameraPath"),
        )
        repo.store.setPicker(null)
    }

    private fun cancel() {
        val path = repo.store.picker()?.s("cameraPath").orEmpty()
        if (path.isNotBlank()) runCatching {
            val file = File(path).canonicalFile
            if (file.parentFile == File(activity.cacheDir, "camera").canonicalFile) file.delete()
        }
        repo.store.setPicker(null)
    }
}
