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
import androidx.activity.compose.rememberLauncherForActivityResult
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
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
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
        enableEdgeToEdge()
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

private val Accent = Color(0xFFAC9EFF)
private val Palette =
    darkColorScheme(
        primary = Accent,
        background = Color(0xFF10131F),
        surface = Color(0xFF171C2B),
        surfaceVariant = Color(0xFF232A40),
        onSurface = Color(0xFFF0F1F8),
        onSurfaceVariant = Color(0xFFB5BCD0),
        outline = Color(0xFF3B4360),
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
        ModalNavigationDrawer(
            drawerState = drawer,
            gesturesEnabled = paired,
            drawerContent = {
                ModalDrawerSheet(Modifier.widthIn(max = 340.dp)) {
                    Text(
                        t("projects"),
                        style = MaterialTheme.typography.titleLarge,
                        modifier = Modifier.padding(24.dp),
                    )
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
                                                else "●",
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
                        title = {
                            Column {
                                Text("Luneta", fontWeight = FontWeight.Bold)
                                if (state.hosts.isNotEmpty())
                                    Text(
                                        state.hosts
                                            .find { it.pair.hostId == state.activeHost }
                                            ?.name ?: "",
                                        fontSize = 12.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                            }
                        },
                        navigationIcon = {
                            if (paired)
                                IconButton(onClick = { scope.launch { drawer.open() } }) {
                                    Icon(Icons.Outlined.Menu, t("projects"))
                                }
                        },
                        actions = {
                            if (state.hosts.isNotEmpty())
                                IconButton(onClick = repo::reconnect) {
                                    Icon(Icons.Outlined.Refresh, t("connect"))
                                }
                            Box {
                                IconButton(onClick = { menu = true }) {
                                    Icon(Icons.Outlined.MoreVert, t("language"))
                                }
                                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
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
                Column(Modifier.fillMaxSize().padding(padding)) {
                    if (state.language.isBlank()) {
                        Column(
                            Modifier.fillMaxSize().padding(28.dp),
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
                                Modifier.fillMaxSize().padding(26.dp),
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
                            StatusBar(state)
                            if (!permission && paired)
                                TextButton(
                                    onClick = {
                                        if (Build.VERSION.SDK_INT >= 33)
                                            requestPermission.launch(
                                                Manifest.permission.POST_NOTIFICATIONS
                                            )
                                    }
                                ) {
                                    Icon(Icons.Outlined.Notifications, NoneDescription)
                                    Spacer(Modifier.width(7.dp))
                                    Text(t("notifications"))
                                }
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
                                chat != null -> ChatScreen(state, chat, repo, Modifier.weight(1f), materialActions)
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

private val NoneDescription: String? = null

@Composable
private fun Brand() {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            Modifier.size(90.dp)
                .background(
                    Brush.linearGradient(listOf(Color(0xFF7060DC), Color(0xFF41345D))),
                    shape = MaterialTheme.shapes.extraLarge,
                ),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.Devices, null, modifier = Modifier.size(48.dp), tint = Color.White)
        }
        Spacer(Modifier.height(22.dp))
        Text("Luneta", fontSize = 38.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(10.dp))
        Text(t("subtitle"), color = MaterialTheme.colorScheme.onSurfaceVariant, lineHeight = 24.sp)
    }
}

@Composable
private fun StatusBar(state: PhoneState) {
    Row(
        Modifier.fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = .5f))
            .padding(horizontal = 18.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(7.dp)
                .background(
                    if (state.status == "connected") Color(0xFF6BDFB1) else Color(0xFFEBC979),
                    shape = MaterialTheme.shapes.small,
                )
        )
        Spacer(Modifier.width(9.dp))
        Text(
            t(
                when (state.status) {
                    "confirm" -> "confirm"
                    "connecting" -> "connecting"
                    "connected" -> "connected"
                    else -> "offline"
                }
            ),
            fontSize = 12.sp,
            maxLines = 2,
        )
    }
}

@Composable
private fun ProjectCard(project: JsonObject, onNew: () -> Unit, onHistory: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.FolderOpen, null, tint = Accent)
                Spacer(Modifier.width(10.dp))
                Text(project.s("name"), style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilledTonalButton(onClick = onNew) { Text(t("new")) }
                TextButton(onClick = onHistory) { Text(t("history")) }
            }
        }
    }
}

@Composable
private fun HistoryScreen(state: PhoneState, repo: RemoteRepository) {
    var query by rememberSaveable(state.historyProject) { mutableStateOf("") }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        TextButton(onClick = repo::closeHistory) {
            Icon(Icons.Outlined.ArrowBack, null)
            Text(t("back"))
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                query,
                { query = it },
                placeholder = { Text(t("search")) },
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
                    Modifier.fillMaxWidth().clickable {
                        repo.open(state.historyProject, row.s("id"))
                    }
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

@Composable
private fun MarkdownText(text: String) {
    val context = LocalContext.current
    val markwon =
        remember(context) {
            Markwon.builder(context)
                .usePlugin(TablePlugin.create(context))
                .usePlugin(StrikethroughPlugin.create())
                .build()
        }
    val rendered by
        produceState<CharSequence>(text, key1 = text) {
            value = withContext(Dispatchers.Default) { markwon.toMarkdown(text) }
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
        update = { it.text = rendered },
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
private fun Choice(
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
) {
    val tab = chat.s("tabId")
    val target = DraftTarget(state.activeHost, tab)
    val selectedMaterials = repo.draftMaterials(target)
    val supportsMaterials = MaterialLimits.from(state.view) != null
    val active = chat.s("active").isNotBlank()
    val online = state.status == "connected" && chat.b("online")
    var draft by rememberSaveable(target.key) { mutableStateOf(repo.draft(tab)) }
    val models = chat.rows("models")
    var model by
        rememberSaveable(tab) {
            mutableStateOf(
                chat.s("model").ifBlank {
                    models.find { it.b("default") }?.s("name")
                        ?: models.firstOrNull()?.s("name").orEmpty()
                }
            )
        }
    var effort by rememberSaveable(tab) { mutableStateOf(chat.s("effort")) }
    val chosen = models.find { it.s("name") == model }
    val efforts =
        (chosen?.strings("efforts") ?: emptyList()).ifEmpty { listOf(effort.ifBlank { "medium" }) }
    LaunchedEffect(model) {
        if (effort !in efforts)
            effort = chosen?.s("defaultEffort")?.takeIf { it in efforts } ?: efforts.first()
    }
    LaunchedEffect(state.outbox) {
        if (repo.draft(tab).isBlank() && state.outbox.none { it.obj("params")?.s("tabId") == tab })
            draft = ""
    }
    val turns = chat.rows("turns")
    val messages = turns.flatMap { turn ->
        turn.rows("messages").map { turn.s("id") + ":" + it.s("id") to it }
    }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var clearAttempt by remember { mutableStateOf("") }
    val lastText = messages.lastOrNull()?.second?.s("text").orEmpty()
    LaunchedEffect(tab) { if (messages.isNotEmpty()) list.scrollToItem(messages.size) }
    LaunchedEffect(lastText) {
        val last = list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
        if (
            !list.isScrollInProgress &&
                last >= list.layoutInfo.totalItemsCount - 3 &&
                list.layoutInfo.totalItemsCount > 0
        )
            list.scrollToItem(list.layoutInfo.totalItemsCount - 1)
    }
    BoxWithConstraints(modifier) {
        val composerHeight = maxHeight * 0.8f
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    chat.s("title").ifBlank { "Luneta" },
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 2,
                    modifier = Modifier.weight(1f),
                )
                if (active)
                    IconButton(onClick = repo::stop, enabled = online) {
                        Icon(
                            Icons.Outlined.StopCircle,
                            t("stop"),
                            tint = MaterialTheme.colorScheme.error,
                        )
                    }
            }
            LazyColumn(
                state = list,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item(key = "older") {
                    if (chat.b("older"))
                        TextButton(onClick = repo::older, enabled = online) { Text(t("older")) }
                }
                if (messages.isEmpty())
                    item {
                        Text(
                            t("empty"),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(vertical = 40.dp),
                        )
                    }
                items(messages, key = { it.first }) { (_, message) ->
                    val user = message.s("who") == "user"
                    Column(
                        Modifier.fillMaxWidth(),
                        horizontalAlignment = if (user) Alignment.End else Alignment.Start,
                    ) {
                        if (user)
                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = MaterialTheme.shapes.large,
                                modifier = Modifier.widthIn(max = 340.dp),
                            ) {
                                SelectionContainer {
                                    Text(
                                        message.s("text"),
                                        modifier = Modifier.padding(14.dp),
                                        lineHeight = 23.sp,
                                    )
                                }
                            }
                        else {
                            MarkdownText(message.s("text"))
                            CopyButton(message.s("text"))
                        }
                    }
                }
                val last = turns.lastOrNull()
                val events = last?.rows("events") ?: emptyList()
                if (events.isNotEmpty())
                    item(key = "events") {
                        var expanded by remember { mutableStateOf(false) }
                        OutlinedCard(Modifier.fillMaxWidth()) {
                            TextButton(onClick = { expanded = !expanded }) {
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
                items(chat.rows("approvals"), key = { "approval:" + it.s("key") }) { approval ->
                    ApprovalCard(approval, online) { allow, answers ->
                        repo.decide(approval, allow, answers)
                    }
                }
                if (last?.s("error")?.isNotBlank() == true)
                    item { Text(last.s("error"), color = MaterialTheme.colorScheme.error) }
            }
            Column(Modifier.fillMaxWidth().heightIn(max = composerHeight).verticalScroll(rememberScrollState())) {
                PendingMaterials(state, repo, online) { clearAttempt = it }
                Surface(tonalElevation = 4.dp) {
                    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
                        Row {
                            Choice(t("model"), model, models.map { it.s("name") }, !active) { model = it }
                            Choice(t("effort"), effort.ifBlank { efforts.first() }, efforts, !active) {
                                effort = it
                            }
                        }
                        MaterialComposer(state, target, repo, materialActions)
                        OutlinedTextField(
                            value = draft,
                            onValueChange = {
                                if (it.length <= 64000) {
                                    draft = it
                                    repo.saveDraft(tab, it)
                                }
                            },
                            placeholder = { Text(t(if (active) "hint" else "message")) },
                            minLines = 2,
                            maxLines = 6,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            if (selectedMaterials.isNotEmpty() && (active || !supportsMaterials))
                                TextButton(onClick = { repo.send(draft, model, effort.ifBlank { efforts.first() }, active, textOnly = true) },
                                    enabled = online && draft.isNotBlank() && state.outbox.isEmpty() && state.preparing == null) { Text(t("send_text_only"), fontSize = 12.sp) }
                            Button(
                                onClick = {
                                    repo.send(draft, model, effort.ifBlank { efforts.first() }, active)
                                },
                                enabled = online && draft.isNotBlank() && state.outbox.isEmpty() && state.preparing == null &&
                                    (selectedMaterials.isEmpty() || (supportsMaterials && !active)),
                                modifier = Modifier.padding(top = 8.dp),
                            ) {
                                Icon(Icons.Outlined.Send, null, modifier = Modifier.size(17.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(t(if (active) "steer" else "send"))
                            }
                        }
                    }
                }
            }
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
