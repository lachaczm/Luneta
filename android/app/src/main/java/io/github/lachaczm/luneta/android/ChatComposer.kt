package io.github.lachaczm.luneta.android

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject

@Composable
internal fun ChatComposer(
    state: PhoneState,
    chat: JsonObject,
    repo: RemoteRepository,
    actions: MaterialActions?,
    available: Dp,
    online: Boolean,
    searching: Boolean,
    clear: (String) -> Unit,
) {
    val tab = chat.s("tabId")
    val target = remember(state.activeHost, tab) { DraftTarget(state.activeHost, tab) }
    val materials = remember(target, state.materialRevision, state.outbox) { repo.draftMaterials(target) }
    val supported = MaterialLimits.from(state.view) != null
    val active = chat.s("active").isNotBlank()
    val textOnly = materials.isNotEmpty() && (active || !supported)
    val models = remember(chat["models"]) { chat.rows("models") }
    var model by rememberSaveable(target.key) {
        mutableStateOf(chat.s("model").ifBlank {
            models.find { it.b("default") }?.s("name") ?: models.firstOrNull()?.s("name").orEmpty()
        })
    }
    var effort by rememberSaveable(target.key) { mutableStateOf(chat.s("effort")) }
    val chosen = models.find { it.s("name") == model }
    val efforts = chosen?.strings("efforts").orEmpty().ifEmpty { listOf(effort.ifBlank { "medium" }) }
    val level = effort.takeIf { it in efforts } ?: chosen?.s("defaultEffort")?.takeIf { it in efforts } ?: efforts.first()
    var options by rememberSaveable(target.key) { mutableStateOf(false) }
    var draft by remember(target.key) { mutableStateOf(repo.draft(tab)) }
    LaunchedEffect(state.outbox) {
        if (repo.draft(tab).isEmpty() && state.outbox.none { it.obj("params")?.s("tabId") == tab }) draft = ""
    }
    // Keep the draft and the user's model choices while the search field owns focus.
    if (searching) return
    val ready = online && draft.isNotBlank() && state.outbox.isEmpty() && state.preparing == null
    val colors = MaterialTheme.colorScheme
    val compact = available < 320.dp
    val area = if (compact) available else available * 0.68f
    val mainColor by animateColorAsState(if (options) Accent else colors.onSurfaceVariant, label = "settings")
    Column(
        Modifier.fillMaxWidth().heightIn(max = area).verticalScroll(rememberScrollState())
            .padding(horizontal = 10.dp, vertical = 6.dp),
    ) {
        PendingMaterials(state, repo, online, clear)
        Surface(shape = RoundedCornerShape(26.dp), color = colors.surfaceContainer) {
            Column(Modifier.fillMaxWidth().padding(4.dp)) {
                AnimatedVisibility(visible = options) {
                    Column(Modifier.padding(horizontal = 8.dp)) {
                        Choice(t("model"), model, models.map { it.s("name") }, !active) { model = it }
                        Choice(t("effort"), level, efforts, !active) { effort = it }
                        HorizontalDivider()
                    }
                }
                if (materials.isNotEmpty() || state.preparing == target || !supported) {
                    Column(Modifier.padding(horizontal = 10.dp, vertical = 4.dp)) {
                        MaterialComposer(state, target, repo, materials)
                        if (textOnly) TextButton(
                            onClick = { repo.send(draft, model, level, active, textOnly = true) },
                            enabled = ready,
                        ) { Text(t("send_text_only")) }
                    }
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                    MaterialButton(state, target, repo, actions, materials.size)
                    BasicTextField(
                        value = draft,
                        onValueChange = {
                            if (it.length <= 64000) {
                                draft = it
                                repo.saveDraft(tab, it)
                            }
                        },
                        modifier = Modifier.weight(1f).padding(horizontal = 4.dp),
                        textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface),
                        cursorBrush = SolidColor(Accent),
                        maxLines = if (compact) 2 else 5,
                        decorationBox = { input ->
                            Box(Modifier.heightIn(min = 48.dp).padding(vertical = 10.dp), contentAlignment = Alignment.CenterStart) {
                                if (draft.isEmpty()) Text(
                                    t(if (active) "hint" else "message"),
                                    color = colors.onSurfaceVariant,
                                    style = MaterialTheme.typography.bodyMedium,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                input()
                            }
                        },
                    )
                    IconToggleButton(checked = options, onCheckedChange = { options = it }) {
                        Icon(Icons.Outlined.Tune, t("options") + ": $model · $level", tint = mainColor)
                    }
                    FilledIconButton(
                        onClick = { repo.send(draft, model, level, active) },
                        enabled = ready && !textOnly,
                    ) {
                        Icon(if (active) Icons.Outlined.NearMe else Icons.Outlined.ArrowUpward, t(if (active) "steer" else "send"))
                    }
                }
            }
        }
    }
}
