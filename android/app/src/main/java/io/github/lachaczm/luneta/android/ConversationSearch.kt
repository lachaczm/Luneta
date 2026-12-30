package io.github.lachaczm.luneta.android

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

@Composable
internal fun ConversationSearch(
    query: String,
    change: (String) -> Unit,
    position: Int,
    count: Int,
    move: (Int) -> Unit,
    close: () -> Unit,
    older: Boolean,
) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Column(Modifier.padding(horizontal = 12.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query,
                onValueChange = change,
                singleLine = true,
                modifier = Modifier.weight(1f).focusRequester(focus),
                shape = RoundedCornerShape(18.dp),
                placeholder = { Text(t("chat_search"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { defaultKeyboardAction(ImeAction.Done) }),
            )
            IconButton(onClick = { move(-1) }, enabled = count > 1) {
                Icon(Icons.Outlined.KeyboardArrowUp, t("previous_match"))
            }
            IconButton(onClick = { move(1) }, enabled = count > 1) {
                Icon(Icons.Outlined.KeyboardArrowDown, t("next_match"))
            }
            IconButton(onClick = close) { Icon(Icons.Outlined.Close, t("close")) }
        }
        Row(Modifier.padding(vertical = 4.dp, horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (query.isNotBlank()) {
                Text(
                    if (count == 0) t("no_matches") else "${position + 1}/$count",
                    color = Accent,
                    style = MaterialTheme.typography.labelMedium,
                )
                Spacer(Modifier.width(12.dp))
            }
            if (older) Text(t("loaded_only"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
