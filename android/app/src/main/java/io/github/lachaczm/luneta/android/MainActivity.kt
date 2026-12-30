package io.github.lachaczm.luneta.android

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import io.noties.markwon.Markwon
import io.noties.markwon.ext.strikethrough.StrikethroughPlugin
import io.noties.markwon.ext.tables.TablePlugin
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*

class MainActivity : ComponentActivity() {
    private lateinit var materialPicker: MaterialPicker
    private val repository
        get() = (application as LunetaApp).repository

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        materialPicker = MaterialPicker(this, repository)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(0xCC0E0E19.toInt()),
        )
        notification(intent)
        setContent { LunetaScreen(repository, materialPicker.actions) }
    }

    override fun onStart() {
        super.onStart()
        (application as LunetaApp).visible = true
        repository.foreground(true)
    }

    override fun onStop() {
        (application as LunetaApp).visible = false
        repository.foreground(false)
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        notification(intent)
    }

    private fun notification(intent: Intent?) {
        if (BuildConfig.DEBUG) intent?.getStringExtra("qaPairing")?.let { repository.add(it) }
        val host = intent?.getStringExtra("hostId")
        val event = intent?.getStringExtra("eventId")
        if (host != null && event != null) repository.notification(host, event)
    }
}

internal val Accent = Color(0xFFC0ABFF)
private val Palette = darkColorScheme(
    primary = Accent,
    onPrimary = Color(0xFF26154F),
    primaryContainer = Color(0xFF3B2B68),
    onPrimaryContainer = Color(0xFFECE5FF),
    secondaryContainer = Color(0xFF322952),
    onSecondaryContainer = Color(0xFFDED2FF),
    background = Color(0xFF0E0E19),
    surface = Color(0xFF161623),
    surfaceContainer = Color(0xFF1D1C2D),
    surfaceVariant = Color(0xFF26243A),
    onSurface = Color(0xFFF3F1FC),
    onSurfaceVariant = Color(0xFFB9B6CE),
    outline = Color(0xFF514C6A),
    outlineVariant = Color(0xFF36334B),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LunetaScreen(repo: RemoteRepository, materialActions: MaterialActions? = null) {
    val state by repo.state.collectAsStateWithLifecycle()
    MaterialTheme(colorScheme = Palette) {
        var paste by remember { mutableStateOf(false) }
        var pairText by remember { mutableStateOf("") }
        var menu by remember { mutableStateOf(false) }
        var forget by remember { mutableStateOf(false) }
        val drawer = rememberDrawerState(DrawerValue.Closed)
        val scope = rememberCoroutineScope()
        val context = LocalContext.current
        val scanner =
            rememberLauncherForActivityResult(ScanContract()) { result ->
                result.contents?.let(repo::add)
            }
        var permission by remember {
            mutableStateOf(
                Build.VERSION.SDK_INT < 33 ||
                    ContextCompat.checkSelfPermission(
                        context,
                        Manifest.permission.POST_NOTIFICATIONS,
                    ) == PackageManager.PERMISSION_GRANTED
            )
        }
        val requestPermission =
            rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
                permission = it
            }
        fun scan() {
            scanner.launch(
                ScanOptions()
                    .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                    .setPrompt(t("scan"))
                    .setBeepEnabled(false)
                    .setOrientationLocked(false)
            )
        }
        val view = state.view
        val chat = view?.obj("chat")
        val paired = view?.b("paired") == true
        val inHistory = state.historyProject.isNotBlank()
        val inChat = chat != null && !inHistory && state.status != "confirm"
        var searching by rememberSaveable(state.activeHost, chat?.s("tabId"), inChat) { mutableStateOf(false) }
        val screen = when {
            state.language.isBlank() -> "language"
            state.hosts.isEmpty() -> "pair"
            state.status == "confirm" -> "confirm"
            inHistory -> "history"
            inChat -> "chat"
            paired -> "projects"
            else -> "offline"
        }
        val entrance = remember(screen) { Animatable(0f) }
        LaunchedEffect(screen) { entrance.animateTo(1f, tween(210)) }
        BackHandler(enabled = drawer.isClosed && (searching || inHistory)) {
            if (searching) searching = false else repo.closeHistory()
        }
        ModalNavigationDrawer(
            drawerState = drawer,
            gesturesEnabled = paired,
            drawerContent = {
                ModalDrawerSheet(drawerState = drawer, drawerContainerColor = Palette.surface) {
                    Row(Modifier.padding(horizontal = 20.dp, vertical = 18.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.FolderOpen, null, tint = Accent)
                        Spacer(Modifier.width(12.dp))
                        Text(t("projects"), style = MaterialTheme.typography.titleMedium)
                    }
                    HorizontalDivider(color = Palette.outlineVariant)
                    LazyColumn(
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val tabs = view?.rows("tabs") ?: emptyList()
                        if (tabs.isNotEmpty())
                            item {
                                Text(
                                    t("tabs"),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(8.dp),
                                )
                            }
                        items(tabs, key = { it.s("id") }) { tab ->
                            NavigationDrawerItem(
                                label = {
                                    Column {
                                        Text(tab.s("title").ifBlank { "Luneta" }, maxLines = 2)
                                        if (tab.s("status") in listOf("running", "waiting"))
                                            Text(
                                                if (tab.s("status") == "waiting") t("decision")
                                                else t("working"),
                                                color = Accent,
                                                fontSize = 12.sp,
                                            )
                                    }
                                },
                                selected = tab.s("id") == view?.s("selectedTabId"),
                                onClick = {
                                    repo.selectTab(tab.s("id"))
                                    scope.launch { drawer.close() }
                                },
                            )
                        }
                        items(
                            view?.rows("projects") ?: emptyList(),
                            key = { "project:" + it.s("id") },
                        ) { project ->
                            ProjectCard(
                                project,
                                onNew = {
                                    repo.fresh(project.s("id"))
                                    scope.launch { drawer.close() }
                                },
                                onHistory = {
                                    repo.history(project.s("id"))
                                    scope.launch { drawer.close() }
                                },
                            )
                        }
                    }
                }
            },
        ) {
            Scaffold(
                modifier = Modifier.imePadding(),
                topBar = {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(containerColor = Palette.background),
                        title = {
                            Column {
                                Text(
                                    when {
                                        inHistory -> t("history")
                                        inChat -> chat!!.s("title").ifBlank { "Luneta" }
                                        state.hosts.isEmpty() -> ""
                                        else -> "Luneta"
                                    },
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (state.hosts.isNotEmpty()) StatusBar(state)
                            }
                        },
                        navigationIcon = {
                            if (inHistory) IconButton(onClick = repo::closeHistory) {
                                Icon(Icons.AutoMirrored.Outlined.ArrowBack, t("back"))
                            } else if (paired) IconButton(onClick = { scope.launch { drawer.open() } }) {
                                Icon(Icons.Outlined.Menu, t("projects"))
                            }
                        },
                        actions = {
                            if (inChat && chat!!.s("active").isNotBlank()) {
                                IconButton(onClick = repo::stop, enabled = state.status == "connected" && chat.b("online")) {
                                    Icon(Icons.Outlined.StopCircle, t("stop"), tint = Palette.error)
                                }
                            }
                            if (inChat && !searching) IconButton(onClick = { searching = true }) {
                                Icon(Icons.Outlined.Search, t("chat_search"))
                            }
                            Box {
                                IconButton(onClick = { menu = true }) {
                                    Icon(Icons.Outlined.MoreVert, t("more_options"))
                                }
                                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                    if (state.hosts.isNotEmpty()) {
                                        DropdownMenuItem(
                                            text = { Text(t("connect")) },
                                            leadingIcon = { Icon(Icons.Outlined.Refresh, null) },
                                            onClick = { menu = false; repo.reconnect() },
                                        )
                                        if (!permission && paired && Build.VERSION.SDK_INT >= 33) {
                                            DropdownMenuItem(
                                                text = { Text(t("notifications")) },
                                                leadingIcon = { Icon(Icons.Outlined.Notifications, null) },
                                                onClick = {
                                                    menu = false
                                                    requestPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                                                },
                                            )
                                        }
                                        HorizontalDivider()
                                    }
                                    listOf("pl" to "Polski", "en" to "English", "ru" to "Русский")
                                        .forEach { (code, label) ->
                                            DropdownMenuItem(
                                                text = { Text(label) },
                                                onClick = {
                                                    repo.language(code)
                                                    menu = false
                                                },
                                            )
                                        }
                                    state.hosts.forEach { host ->
                                        DropdownMenuItem(
                                            text = { Text(host.name) },
                                            onClick = {
                                                repo.selectHost(host.pair.hostId)
                                                menu = false
                                            },
                                        )
                                    }
                                    DropdownMenuItem(
                                        text = { Text(t("add")) },
                                        onClick = {
                                            paste = true
                                            menu = false
                                        },
                                    )
                                    if (state.hosts.isNotEmpty())
                                        DropdownMenuItem(
                                            text = { Text(t("forget")) },
                                            onClick = {
                                                forget = true
                                                menu = false
                                            },
                                        )
                                }
                            }
                        },
                    )
                },
            ) { padding ->
                Column(Modifier.fillMaxSize().padding(padding).graphicsLayer {
                    alpha = entrance.value
                    translationY = (1f - entrance.value) * 12.dp.toPx()
                }) {
                    if (state.language.isBlank()) {
                        Column(
                            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(28.dp),
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Brand()
                            Spacer(Modifier.height(32.dp))
                            listOf("pl" to "Polski", "en" to "English", "ru" to "Русский")
                                .forEach { (code, label) ->
                                    FilledTonalButton(
                                        onClick = { repo.language(code) },
                                        modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp),
                                    ) {
                                        Text(label)
                                    }
                                }
                        }
                    } else {
                        if (state.error.isNotEmpty())
                            Surface(color = MaterialTheme.colorScheme.errorContainer) {
                                Row(
                                    Modifier.fillMaxWidth().padding(start = 16.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        t(state.error),
                                        modifier = Modifier.weight(1f).padding(vertical = 12.dp),
                                        fontSize = 13.sp,
                                    )
                                    IconButton(onClick = repo::clearError) {
                                        Icon(Icons.Outlined.Close, t("cancel"))
                                    }
                                }
                            }
                        if (state.hosts.isEmpty()) {
                            Column(
                                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(26.dp),
                                verticalArrangement = Arrangement.Center,
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Brand()
                                Spacer(Modifier.height(30.dp))
                                Text(
                                    t("pair_help"),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    lineHeight = 24.sp,
                                )
                                Spacer(Modifier.height(24.dp))
                                Button(onClick = { scan() }, modifier = Modifier.fillMaxWidth()) {
                                    Icon(Icons.Outlined.QrCodeScanner, null)
                                    Spacer(Modifier.width(9.dp))
                                    Text(t("scan"))
                                }
                                OutlinedButton(
                                    onClick = { paste = true },
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text(t("paste"))
                                }
                            }
                        } else {
                            when {
                                state.status == "confirm" ->
                                    Column(
                                        Modifier.fillMaxSize().padding(28.dp),
                                        verticalArrangement = Arrangement.Center,
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                    ) {
                                        Icon(
                                            Icons.Outlined.VerifiedUser,
                                            null,
                                            tint = Accent,
                                            modifier = Modifier.size(56.dp),
                                        )
                                        Spacer(Modifier.height(22.dp))
                                        Text(
                                            t("confirm"),
                                            style = MaterialTheme.typography.titleLarge,
                                        )
                                        Spacer(Modifier.height(20.dp))
                                        CircularProgressIndicator()
                                    }
                                state.historyProject.isNotBlank() -> HistoryScreen(state, repo)
                                chat != null -> key(state.activeHost, chat.s("tabId")) {
                                    ChatScreen(state, chat, repo, Modifier.weight(1f), materialActions, searching) { searching = false }
                                }
                                paired ->
                                    LazyColumn(
                                        contentPadding = PaddingValues(20.dp),
                                        verticalArrangement = Arrangement.spacedBy(14.dp),
                                    ) {
                                        if (view!!.rows("projects").isEmpty())
                                            item { Text(t("no_projects")) }
                                        items(view.rows("projects"), key = { it.s("id") }) { p ->
                                            ProjectCard(
                                                p,
                                                onNew = { repo.fresh(p.s("id")) },
                                                onHistory = { repo.history(p.s("id")) },
                                            )
                                        }
                                    }
                                else ->
                                    Column(
                                        Modifier.fillMaxSize().padding(28.dp),
                                        verticalArrangement = Arrangement.Center,
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                    ) {
                                        if (state.status == "connecting")
                                            CircularProgressIndicator()
                                        else
                                            Icon(
                                                Icons.Outlined.CloudOff,
                                                null,
                                                modifier = Modifier.size(48.dp),
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        Spacer(Modifier.height(20.dp))
                                        Text(
                                            t(
                                                if (state.status == "connecting") "connecting"
                                                else "offline"
                                            )
                                        )
                                        Spacer(Modifier.height(12.dp))
                                        Text(
                                            t("OFFLINE"),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        TextButton(onClick = repo::reconnect) { Text(t("connect")) }
                                    }
                            }
                        }
                    }
                }
            }
        }
        if (paste)
            AlertDialog(
                onDismissRequest = { paste = false },
                title = { Text(t("paste")) },
                text = {
                    OutlinedTextField(
                        value = pairText,
                        onValueChange = { if (it.length < 10000) pairText = it },
                        minLines = 4,
                        maxLines = 9,
                        textStyle = LocalTextStyle.current.copy(fontFamily = FontFamily.Monospace),
                        modifier = Modifier.fillMaxWidth(),
                    )
                },
                confirmButton = {
                    TextButton(
                        onClick = {
                            repo.add(pairText)
                            pairText = ""
                            paste = false
                        }
                    ) {
                        Text(t("connect"))
                    }
                },
                dismissButton = {
                    TextButton(
                        onClick = {
                            paste = false
                            pairText = ""
                        }
                    ) {
                        Text(t("cancel"))
                    }
                },
            )
        if (forget)
            AlertDialog(
                onDismissRequest = { forget = false },
                title = { Text(t("forget")) },
                text = { Text(t("forget_help")) },
                confirmButton = {
                    TextButton(
                        onClick = {
                            repo.forget()
                            forget = false
                        }
                    ) {
                        Text(t("forget"))
                    }
                },
                dismissButton = { TextButton(onClick = { forget = false }) { Text(t("cancel")) } },
            )
    }
}

@Composable
private fun Brand() {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            Modifier.size(84.dp)
                .background(
                    Brush.linearGradient(listOf(Color(0xFFAB86FF), Color(0xFF5033A0))),
                    shape = MaterialTheme.shapes.extraLarge,
                ),
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(R.drawable.ic_luneta), null, modifier = Modifier.size(70.dp), tint = Color.Unspecified)
        }
        Spacer(Modifier.height(22.dp))
        Text("Luneta", fontSize = 38.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(10.dp))
        Text(t("subtitle"), color = Palette.onSurfaceVariant, lineHeight = 24.sp, textAlign = TextAlign.Center)
    }
}

@Composable
private fun StatusBar(state: PhoneState) {
    val connected = state.status == "connected"
    val dot by animateColorAsState(if (connected) Color(0xFF70E4B9) else Color(0xFFFFCC85), label = "connection")
    val host = state.hosts.find { it.pair.hostId == state.activeHost }?.name.orEmpty()
    val status = t(when (state.status) {
        "connecting", "confirm", "connected" -> state.status
        else -> "offline"
    })
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(7.dp).background(dot, CircleShape))
        Spacer(Modifier.width(7.dp))
        Text(
            if (connected) "$host · E2E" else status,
            style = MaterialTheme.typography.labelSmall,
            color = if (connected) Palette.onSurfaceVariant else dot,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun ProjectCard(project: JsonObject, onNew: () -> Unit, onHistory: () -> Unit) {
    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = Palette.surfaceContainer)) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.FolderOpen, null, tint = Accent)
                Spacer(Modifier.width(10.dp))
                Text(project.s("name"), style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilledTonalButton(onClick = onNew, modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 10.dp)) { Text(t("new"), textAlign = TextAlign.Center) }
                TextButton(onClick = onHistory) { Text(t("history")) }
            }
        }
    }
}

@Composable
private fun HistoryScreen(state: PhoneState, repo: RemoteRepository) {
    var query by rememberSaveable(state.historyProject) { mutableStateOf("") }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                query,
                { query = it },
                placeholder = { Text(t("search")) },
                shape = RoundedCornerShape(20.dp),
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = { repo.history(state.historyProject, query) }) {
                Icon(Icons.Outlined.Search, t("search"))
            }
        }
        if (state.loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(vertical = 14.dp),
        ) {
            items(state.history, key = { it.s("id") }) { row ->
                Card(
                    onClick = { repo.open(state.historyProject, row.s("id")) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                ) {
                    Column(Modifier.padding(16.dp)) {
                        Text(row.s("name").ifBlank { "Luneta" }, fontWeight = FontWeight.SemiBold)
                        val at = row.s("at").toDoubleOrNull()?.toLong()
                        if (at != null)
                            Text(
                                DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
                                    .format(Date(at)),
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                    }
                }
            }
            if (state.more)
                item {
                    TextButton(onClick = { repo.history(state.historyProject, query, true) }) {
                        Text(t("more"))
                    }
                }
        }
    }
}

private data class ChatMessage(
    val key: String,
    val user: Boolean,
    val text: String,
    val live: Boolean,
    val files: List<String>,
)

@Composable
private fun MessageRow(message: ChatMessage, selected: Boolean, markdown: Markwon) {
    val background by animateColorAsState(
        if (selected) Palette.primaryContainer else if (message.user) Palette.surfaceVariant else Color.Transparent,
        label = "match",
    )
    Column(Modifier.fillMaxWidth(), horizontalAlignment = if (message.user) Alignment.End else Alignment.Start) {
        Surface(
            color = background,
            contentColor = Palette.onSurface,
            shape = RoundedCornerShape(20.dp, 20.dp, if (message.user) 6.dp else 20.dp, 20.dp),
            border = if (selected) androidx.compose.foundation.BorderStroke(1.dp, Accent) else null,
            modifier = if (message.user) Modifier.widthIn(max = 340.dp) else Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(if (message.user) 14.dp else 6.dp)) {
                for (file in message.files) Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.AttachFile, null, Modifier.size(16.dp), tint = Accent)
                    Text(file, style = MaterialTheme.typography.labelMedium, color = Accent)
                }
                if (message.user || message.live) {
                    SelectionContainer { Text(message.text, lineHeight = 23.sp) }
                } else MarkdownText(message.text, markdown)
            }
        }
        if (!message.user) CopyButton(message.text)
    }
}

@Composable
private fun MarkdownText(text: String, markwon: Markwon) {
    val rendered by produceState<CharSequence>(text, text, markwon) {
        value = withContext(Dispatchers.Default) { synchronized(markwon) { markwon.toMarkdown(text) } }
    }
    AndroidView(
        factory = {
            TextView(it).apply {
                setTextColor(android.graphics.Color.rgb(237, 239, 249))
                textSize = 16f
                setLineSpacing(7f, 1f)
                setTextIsSelectable(true)
                linksClickable = false
                setPadding(0, 4, 0, 4)
            }
        },
        update = {
            if (it.tag !== rendered) {
                it.text = rendered
                it.tag = rendered
            }
        },
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun CopyButton(value: String) {
    val context = LocalContext.current
    TextButton(
        onClick = {
            (context.getSystemService(ClipboardManager::class.java)).setPrimaryClip(
                ClipData.newPlainText("Luneta", value)
            )
            Toast.makeText(context, t("copied"), Toast.LENGTH_SHORT).show()
        },
        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
    ) {
        Icon(Icons.Outlined.ContentCopy, null, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(5.dp))
        Text(t("copy"), fontSize = 11.sp)
    }
}

@Composable
internal fun Choice(
    label: String,
    value: String,
    values: List<String>,
    enabled: Boolean = true,
    selected: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        TextButton(
            onClick = { open = true },
            enabled = enabled,
            contentPadding = PaddingValues(horizontal = 7.dp),
        ) {
            Text(label + ": " + value, fontSize = 12.sp, maxLines = 1)
            Icon(Icons.Outlined.ArrowDropDown, null, modifier = Modifier.size(16.dp))
        }
        DropdownMenu(
            expanded = open,
            onDismissRequest = { open = false },
            modifier = Modifier.heightIn(max = 280.dp),
        ) {
            values.forEach { x ->
                DropdownMenuItem(
                    text = { Text(x) },
                    onClick = {
                        selected(x)
                        open = false
                    },
                )
            }
        }
    }
}

@Composable
private fun ChatScreen(
    state: PhoneState,
    chat: JsonObject,
    repo: RemoteRepository,
    modifier: Modifier,
    materialActions: MaterialActions?,
    searching: Boolean,
    closeSearch: () -> Unit,
) {
    val online = state.status == "connected" && chat.b("online")
    val turns = remember(chat["turns"]) { chat.rows("turns") }
    val messages = remember(turns) {
        turns.flatMap { turn ->
            turn.rows("messages").map { message ->
                ChatMessage(
                    key = turn.s("id") + ":" + message.s("id"),
                    user = message.s("who") == "user",
                    text = message.s("text"),
                    live = message.b("live"),
                    files = message.rows("attachments").map { it.s("name") },
                )
            }
        }
    }
    val approvals = chat.rows("approvals")
    val context = LocalContext.current
    val markdown = remember(context) {
        Markwon.builder(context)
            .usePlugin(TablePlugin.create(context))
            .usePlugin(StrikethroughPlugin.create())
            .build()
    }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var clearAttempt by remember { mutableStateOf("") }
    var following by rememberSaveable { mutableStateOf(true) }
    var newContent by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable(searching) { mutableStateOf("") }
    var matches by remember(query) { mutableStateOf<List<String>>(emptyList()) }
    var selected by rememberSaveable(query) { mutableStateOf<String?>(null) }
    val older = chat.b("older")
    val currentMessages by rememberUpdatedState(messages)
    LaunchedEffect(query) {
        val term = query.trim()
        if (term.isEmpty()) return@LaunchedEffect
        // Finish each search even if another chunk of the response arrives meanwhile.
        snapshotFlow { currentMessages }.collect { snapshot ->
            val results = withContext(Dispatchers.Default) {
                snapshot.filter { message ->
                    message.text.contains(term, ignoreCase = true) || message.files.any { it.contains(term, ignoreCase = true) }
                }.map { it.key }
            }
            matches = results
            if (selected !in results) selected = results.lastOrNull()
        }
    }
    val position = matches.indexOf(selected)
    LaunchedEffect(selected, older) {
        val index = messages.indexOfFirst { it.key == selected }
        if (index >= 0) {
            following = false
            list.animateScrollToItem(index + if (older) 1 else 0)
        }
    }
    // Only an actual scroll can suspend following. Layout changes from the IME,
    // streaming text or Markdown must not be mistaken for the reader scrolling up.
    LaunchedEffect(list, searching) {
        if (searching) return@LaunchedEffect
        snapshotFlow { list.isScrollInProgress to list.canScrollForward }.collect { (scrolling, below) ->
            if (scrolling && below) following = false
            if (!below && !scrolling) {
                following = true
                newContent = false
            }
        }
    }
    LaunchedEffect(following, searching) {
        if (!following || searching) return@LaunchedEffect
        snapshotFlow {
            if (!list.isScrollInProgress && list.canScrollForward) list.layoutInfo.totalItemsCount else 0
        }.collect { count ->
            if (count > 0 && following && !list.isScrollInProgress) list.scrollToItem(count - 1)
        }
    }
    val tail = messages.lastOrNull()
    val changes = Triple(tail?.key, tail?.text, approvals.lastOrNull()?.s("key"))
    var lastSeen by remember { mutableStateOf(changes) }
    LaunchedEffect(changes) {
        if (changes != lastSeen && (!following || searching)) newContent = true
        lastSeen = changes
    }
    BoxWithConstraints(modifier) {
        val available = maxHeight
        Column(Modifier.fillMaxSize()) {
            if (searching) ConversationSearch(
                query = query,
                change = { query = it },
                position = position,
                count = matches.size,
                move = { delta -> if (matches.isNotEmpty()) selected = matches[(position + delta + matches.size) % matches.size] },
                close = closeSearch,
                older = older,
            )
            Box(Modifier.weight(1f).fillMaxWidth()) {
                LazyColumn(
                    state = list,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (older) item(key = "older") {
                        TextButton(onClick = repo::older, enabled = online) { Text(t("older")) }
                    }
                    if (messages.isEmpty()) item(key = "empty") {
                        Column(Modifier.fillMaxWidth().padding(vertical = 32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(Icons.Outlined.AutoAwesome, null, Modifier.size(34.dp), tint = Accent)
                            Spacer(Modifier.height(14.dp))
                            Text(t("empty"), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                        }
                    }
                    items(messages, key = { it.key }) { message ->
                        MessageRow(message, message.key == selected, markdown)
                    }
                    val last = turns.lastOrNull()
                    val events = last?.rows("events") ?: emptyList()
                    if (events.isNotEmpty())
                        item(key = "events") {
                            var expanded by remember { mutableStateOf(false) }
                            OutlinedCard(Modifier.fillMaxWidth()) {
                                TextButton(onClick = {
                                    expanded = !expanded
                                    if (expanded) following = false
                                }) {
                                    Icon(Icons.Outlined.Terminal, null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(7.dp))
                                    Text(t("details") + " (" + events.size + ")")
                                }
                                if (expanded)
                                    Column(
                                        Modifier.padding(14.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        events.takeLast(20).forEach { event ->
                                            Text(
                                                event.s("title"),
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.SemiBold,
                                            )
                                            val output = event.s("output").ifBlank { event.s("detail") }
                                            if (output.isNotBlank())
                                                SelectionContainer {
                                                    Text(
                                                        output.take(16000),
                                                        fontFamily = FontFamily.Monospace,
                                                        fontSize = 11.sp,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    )
                                                }
                                        }
                                    }
                            }
                        }
                    items(approvals, key = { "approval:" + it.s("key") }) { approval ->
                        ApprovalCard(approval, online) { allow, answers ->
                            repo.decide(approval, allow, answers)
                        }
                    }
                    if (last?.s("error")?.isNotBlank() == true)
                        item { Text(last.s("error"), color = MaterialTheme.colorScheme.error) }
                    item(key = "end") { Spacer(Modifier.height(1.dp)) }
                }
                androidx.compose.animation.AnimatedVisibility(
                    visible = !searching && !following,
                    modifier = Modifier.align(Alignment.BottomEnd).padding(end = 14.dp, bottom = 8.dp),
                ) {
                    FilledTonalButton(
                        onClick = {
                            scope.launch {
                                list.animateScrollToItem((list.layoutInfo.totalItemsCount - 1).coerceAtLeast(0))
                                following = true
                                newContent = false
                            }
                        },
                        contentPadding = PaddingValues(12.dp),
                    ) {
                        Icon(Icons.Outlined.ArrowDownward, t("latest"))
                        if (newContent) {
                            Spacer(Modifier.width(6.dp))
                            Text(t("new_content"))
                        }
                    }
                }
            }
            ChatComposer(state, chat, repo, materialActions, available, online, searching) { clearAttempt = it }
        }
    }
    if (clearAttempt.isNotBlank())
        AlertDialog(
            onDismissRequest = { clearAttempt = "" },
            title = { Text(t("clear_attempt")) },
            text = { Text(t("clear_attempt_help")) },
            confirmButton = {
                TextButton(
                    onClick = {
                        repo.discardUncertain(clearAttempt)
                        clearAttempt = ""
                    }
                ) {
                    Text(t("clear_attempt"))
                }
            },
            dismissButton = { TextButton(onClick = { clearAttempt = "" }) { Text(t("cancel")) } },
        )
}

@Composable
private fun ApprovalCard(
    approval: JsonObject,
    enabled: Boolean,
    decide: (Boolean, Map<String, String>) -> Unit,
) {
    val answers = remember(approval.s("key")) { mutableStateMapOf<String, String>() }
    val questions = approval.rows("questions")
    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF2C2846)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(t("decision"), fontWeight = FontWeight.Bold, color = Accent)
            Text(approval.s("title"), fontWeight = FontWeight.SemiBold)
            if (approval.s("reason").isNotBlank()) Text(approval.s("reason"), fontSize = 13.sp)
            if (approval.s("detail").isNotBlank())
                SelectionContainer {
                    Text(
                        approval.s("detail").take(32000),
                        fontFamily = FontFamily.Monospace,
                        fontSize = 12.sp,
                    )
                }
            approval.rows("files").forEach { file ->
                Text(file.s("path"), fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                if (file.s("diff").isNotBlank())
                    SelectionContainer {
                        Text(
                            file.s("diff").take(32000),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp,
                        )
                    }
            }
            questions.forEach { q ->
                val id = q.s("id")
                Text(q.s("title"), fontWeight = FontWeight.SemiBold)
                q.rows("options").forEach { option ->
                    Row(
                        Modifier.fillMaxWidth().clickable(enabled) {
                            answers[id] = option.s("label")
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(
                            selected = answers[id] == option.s("label"),
                            onClick = { answers[id] = option.s("label") },
                            enabled = enabled,
                        )
                        Column {
                            Text(option.s("label"))
                            if (option.s("description").isNotBlank())
                                Text(
                                    option.s("description"),
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                        }
                    }
                }
                OutlinedTextField(
                    value = answers[id] ?: "",
                    onValueChange = { if (it.length < 10000) answers[id] = it },
                    label = { Text(t("answer")) },
                    enabled = enabled,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (approval.b("canAllow"))
                    Button(
                        onClick = { decide(true, answers.toMap()) },
                        enabled = enabled && questions.all { !answers[it.s("id")].isNullOrBlank() },
                    ) {
                        Text(t(if (questions.isEmpty()) "approve" else "answers"))
                    }
                OutlinedButton(onClick = { decide(false, emptyMap()) }, enabled = enabled) {
                    Text(t("deny"))
                }
            }
        }
    }
}
