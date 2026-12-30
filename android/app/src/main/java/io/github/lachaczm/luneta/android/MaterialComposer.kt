package io.github.lachaczm.luneta.android

import android.text.format.Formatter
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
private fun MaterialImage(material: DraftMaterial, repo: RemoteRepository, modifier: Modifier) {
    val bitmap by produceState<ImageBitmap?>(null, material.id) {
        value = withContext(Dispatchers.IO) { repo.materials.thumbnail(material)?.asImageBitmap() }
    }
    if (bitmap != null) Image(bitmap!!, material.name, modifier, contentScale = ContentScale.Fit)
    else Box(modifier, contentAlignment = Alignment.Center) { Icon(Icons.Outlined.Image, t("preview_unavailable")) }
}

@Composable
fun MaterialButton(state: PhoneState, target: DraftTarget, repo: RemoteRepository, actions: MaterialActions?, count: Int) {
    val limits = MaterialLimits.from(state.view)
    val enabled = limits != null && count < limits.count && actions != null &&
        state.preparing == null && !repo.materialsLocked(target)
    var menu by remember(target.key) { mutableStateOf(false) }
    Box {
        IconButton(onClick = { menu = true }, enabled = enabled) {
            Icon(Icons.Outlined.AddCircleOutline, t("add_material"), tint = if (enabled) MaterialTheme.colorScheme.primary else LocalContentColor.current)
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(text = { Text(t("gallery")) }, leadingIcon = { Icon(Icons.Outlined.PhotoLibrary, null) }, onClick = { menu = false; actions?.gallery?.invoke(target) })
            DropdownMenuItem(text = { Text(t("camera")) }, leadingIcon = { Icon(Icons.Outlined.PhotoCamera, null) }, onClick = { menu = false; actions?.camera?.invoke(target) })
            DropdownMenuItem(text = { Text(t("files")) }, leadingIcon = { Icon(Icons.Outlined.Description, null) }, onClick = { menu = false; actions?.files?.invoke(target) })
        }
    }
}

@Composable
fun MaterialComposer(state: PhoneState, target: DraftTarget, repo: RemoteRepository, selected: List<DraftMaterial>) {
    val limits = MaterialLimits.from(state.view)
    val supported = limits != null
    val maximum = limits?.count ?: MaterialLimits().count
    val locked = repo.materialsLocked(target) || state.preparing == target
    var preview by remember(target.key) { mutableStateOf<DraftMaterial?>(null) }
    val context = LocalContext.current
    if (selected.isNotEmpty()) Text("${selected.size}/$maximum · ${Formatter.formatFileSize(context, selected.sumOf { it.size })}", fontSize = 11.sp)
    if (!supported) Text(t("MATERIAL_UPDATE"), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (selected.isNotEmpty()) LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().heightIn(max = 92.dp)) {
        items(selected, key = { it.id }) { material ->
            OutlinedCard(modifier = Modifier.width(228.dp).height(80.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxSize().padding(start = 8.dp)) {
                    Row(modifier = Modifier.weight(1f).clickable { preview = material }, verticalAlignment = Alignment.CenterVertically) {
                        if (material.isImage) MaterialImage(material, repo, Modifier.size(48.dp))
                        else Icon(Icons.Outlined.Description, t("preview"), Modifier.size(36.dp))
                        Column(Modifier.weight(1f).padding(start = 6.dp)) {
                            Text(material.name, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(Formatter.formatFileSize(context, material.size), fontSize = 10.sp)
                            if (!repo.materials.exists(material)) Text(t("material_missing_short"), fontSize = 10.sp, color = MaterialTheme.colorScheme.error)
                        }
                    }
                    IconButton(onClick = { repo.removeMaterial(target, material.id) }, enabled = !locked) { Icon(Icons.Outlined.Close, t("remove_material") + ": " + material.name, Modifier.size(18.dp)) }
                }
            }
        }
    }
    if (state.preparing == target) Row(verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
        Text(t("material_importing"), Modifier.weight(1f).padding(start = 8.dp), fontSize = 12.sp)
        TextButton(onClick = repo::cancelMaterialImport) { Text(t("cancel")) }
    }
    preview?.let { material ->
        AlertDialog(
            onDismissRequest = { preview = null },
            title = { Text(material.name) },
            text = { Column {
                if (material.isImage) MaterialImage(material, repo, Modifier.fillMaxWidth().heightIn(min = 120.dp, max = 360.dp))
                Text(material.mime + " · " + Formatter.formatFileSize(context, material.size))
                if (!repo.materials.exists(material)) Text(t("MATERIAL_MISSING"), color = MaterialTheme.colorScheme.error)
            } },
            confirmButton = { TextButton(onClick = { preview = null }) { Text(t("close")) } },
            dismissButton = { TextButton(onClick = { repo.removeMaterial(target, material.id); preview = null }, enabled = !locked) { Text(t("remove_material")) } },
        )
    }
}

@Composable
fun PendingMaterials(state: PhoneState, repo: RemoteRepository, online: Boolean, clear: (String) -> Unit) {
    if (state.outbox.isEmpty()) return
    Surface(color = MaterialTheme.colorScheme.secondaryContainer) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
            for (record in state.outbox) {
                val id = record.s("id")
                val phase = record.s("phase")
                val staged = phase in setOf("uploading", "paused", "failed", "cancelling")
                val progress = state.transfer?.takeIf { it.requestId == id }
                Text(t(if (phase == "cancelling") "material_cancelling" else if (phase == "unreceived") "NOT_RECEIVED" else if (staged && progress != null) "material_uploading" else if (staged) "material_paused" else "uncertain"), fontSize = 12.sp)
                if (progress != null) {
                    LinearProgressIndicator(progress = { if (progress.total > 0) (progress.received.toFloat() / progress.total).coerceIn(0f, 1f) else 0f }, modifier = Modifier.fillMaxWidth())
                    Text("${(100L * progress.received / progress.total.coerceAtLeast(1)).coerceIn(0, 100)}% · ${progress.name}", fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Row {
                    if (staged) {
                        if (progress == null && phase != "cancelling") TextButton(onClick = { repo.resumeTransfer(id) }, enabled = online) { Text(t("resume_upload"), fontSize = 11.sp) }
                        TextButton(onClick = { repo.cancelTransfer(id) }) { Text(t("cancel_upload"), fontSize = 11.sp) }
                    } else {
                        TextButton(onClick = { repo.checkRequest(id) }, enabled = online) { Text(t("check"), fontSize = 11.sp) }
                        if (phase == "unreceived") TextButton(onClick = { repo.retryUnreceived(id) }, enabled = online) { Text(t("retry_same_send"), fontSize = 11.sp) }
                        if (record.strings("materialIds").isEmpty()) TextButton(onClick = { clear(id) }) { Text(t("clear_attempt"), fontSize = 11.sp) }
                    }
                }
            }
        }
    }
}
