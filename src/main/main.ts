import { LanguagePreference } from './language.ts'
import { tr, language, diagnostic } from '../i18n.ts'
import { spawn } from 'node:child_process'
import { version } from '../shared.ts'
import { installation, Updater } from './updates.ts'
import { ensureIdle, prepareUpgrade } from './upgrade.ts'
import type { UpdateAction, UpdateState } from '../updates.ts'
import {
  app,
  nativeTheme,
  safeStorage,
  nativeImage,
  Notification,
  BrowserWindow,
  dialog,
  clipboard,
  shell,
  ipcMain,
  Menu,
  session,
  screen,
  protocol,
  type IpcMainInvokeEvent,
} from 'electron'
import { join, basename, extname } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync, renameSync, statSync, existsSync, rmSync } from 'node:fs'
import { Profiles, ProfileError } from './profiles.ts'
import { Rpc } from './rpc.ts'
import { profileTransport, discoverLocal } from './transport.ts'
import type { ProfileAction, ProfileResult } from '../profiles.ts'
import { Recovery } from './recovery.ts'
import { Workspace, type Saved } from './workspace.ts'
import { maxImage } from './attachments.ts'
import { markdown } from './markdown.ts'
import { problem } from './items.ts'
import { fullView, ViewPublisher } from './view.ts'
import type { Draft, Prefs } from '../shared.ts'
import { RemoteHost } from './remote.ts'
import type { RemoteAction } from '../remote-settings.ts'

app.setName('Luneta')
// Keep the original application, its Chromium lock and its window settings independent.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const dir = join(app.getPath('appData'), 'Luneta-2.1')
  mkdirSync(dir, { recursive: true })
  app.setPath('userData', dir)
  app.setPath('sessionData', dir)
}
app.setAppUserModelId('pl.luneta.universal.ui21')
app.enableSandbox()
protocol.registerSchemesAsPrivileged([{ scheme: 'luneta', privileges: { standard: true, secure: true } }])
let win: BrowserWindow | null = null
let closing = false,
  quitting = false
let queue: NodeJS.Timeout | undefined
const destination = 'luneta://desktop/index.html'
function assets() {
  const types: Record<string, string> = {
    'index.html': 'text/html; charset=utf-8',
    'ui.js': 'text/javascript; charset=utf-8',
    'ui.css': 'text/css; charset=utf-8',
    'icon.png': 'image/png',
  }
  protocol.handle('luneta', (request) => {
    const url = new URL(request.url)
    const file = url.pathname.slice(1)
    const type = Object.hasOwn(types, file)
      ? types[file]
      : /^[a-zA-Z0-9-]+\.woff2$/.test(file)
        ? 'font/woff2'
        : ''
    if (url.host !== 'desktop' || !type || request.method !== 'GET')
      return new Response(null, { status: 403 })
    try {
      return new Response(new Uint8Array(readFileSync(join(__dirname, file))), {
        headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}
const root = app.getPath('userData')
let remote: RemoteHost | undefined
let preference: LanguagePreference
const profiles = new Profiles(root, safeStorage, discoverLocal)
let appState = new Workspace(() => {}),
  recovery = new Recovery(appState)
let folder = '',
  pending = 0,
  editing: Promise<ProfileResult> | undefined
const views = new ViewPublisher()
let frozen: ReturnType<typeof snapshot> | undefined
function viewState() {
  const state = appState.snapshot
  // A local CLI can confirm a custom model on thread/start or resume even
  // when its static model/list omits it. Keep this choice on this thread only.
  if (
    profiles.current?.kind === 'local' &&
    state.thread &&
    state.model &&
    !state.models.some((m) => m.name === state.model)
  ) {
    state.models = [{ name: state.model, default: false, images: false, efforts: [] }, ...state.models]
  }
  state.profiles = profiles.state
  return state
}
function snapshot() {
  return fullView(viewState())
}
function publish() {
  remote?.observe()
  if (frozen) return
  recovery.observe()
  if (queue || closing) return
  queue = setTimeout(() => {
    queue = undefined
    if (frozen || !win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('view', views.packet(viewState()))
  }, 40)
}
const config = () => join(folder, 'luneta.json')
const privateFile = () => join(folder, 'workspace.bin')
let timer: NodeJS.Timeout | undefined,
  writing = Promise.resolve(),
  locked = false
async function restore() {
  const path = config()
  let json: any = {},
    saved: Saved | undefined
  try {
    if (existsSync(path)) json = JSON.parse(readFileSync(path, 'utf8')) || {}
    if (existsSync(privateFile()) && json.prefs?.storeDrafts !== false) {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw Error()
      const { result } = await safeStorage.decryptStringAsync(readFileSync(privateFile()))
      saved = JSON.parse(result)
    }
    appState.restore(json, saved)
  } catch {
    locked = existsSync(privateFile())
    appState.restore(json)
    appState.global.storageError = locked
      ? 'Nie można odczytać szyfrowanych szkiców. Zachowano poprzedni plik. Nowe szkice pozostają w pamięci.'
      : 'Nie można odczytać ustawień. Zastosowano wartości domyślne.'
  }
}
function atomic(path: string, data: string | Buffer) {
  writeFileSync(path + '.tmp', data, { flush: true })
  renameSync(path + '.tmp', path)
}
async function save() {
  if (!folder) return
  clearTimeout(timer)
  const persist = async () => {
    const { recent, prefs, pinned, favorite } = appState.global,
      project = appState.current.s.project
    try {
      mkdirSync(folder, { recursive: true })
      atomic(config(), JSON.stringify({ recent, prefs, project, pinned, favorite }))
      if (!prefs.storeDrafts) {
        rmSync(privateFile(), { force: true })
        rmSync(privateFile() + '.tmp', { force: true })
        locked = false
      } else {
        if (locked) throw Error()
        if (!(await safeStorage.isAsyncEncryptionAvailable())) throw Error()
        const body = JSON.stringify(appState.backup())
        const encrypted = await safeStorage.encryptStringAsync(body)
        if (appState.global.prefs.storeDrafts) atomic(privateFile(), encrypted)
      }
      if (appState.global.storageError) {
        appState.global.storageError = ''
        appState.changed()
      }
    } catch {
      appState.global.storageError = locked
        ? 'Zachowano nieczytelny plik szkiców. Zapis jest wstrzymany.'
        : 'Nie udało się zapisać ustawień lub zaszyfrować szkiców. Sprawdź dostęp do profilu Windows.'
      appState.changed()
      throw Error(appState.global.storageError)
    }
  }
  writing = writing.catch(() => {}).then(persist)
  return writing
}
async function activate() {
  const profile = profiles.current
  folder = profile ? join(root, 'profiles', profile.id) : ''
  const home = join(folder, 'codex')
  const executable = join(
    app.isPackaged ? process.resourcesPath : join(app.getAppPath(), '..', 'build-tools'),
    'cli',
    'bin',
    'codex.exe',
  )
  const w: Workspace = new Workspace(
    () => {
      if (w === appState) publish()
    },
    () => {
      if (!profile) throw Error('Wybierz profil.')
      return new Rpc(profileTransport({ ...profile, home, executable }))
    },
  )
  appState = w
  w.remoteChanged = () => { if (appState === w) remote?.observe() }
  recovery = new Recovery(w)
  views.reset()
  locked = false
  if (profile) await restore()
  else w.global.connection = 'offline'
  w.dirty = () => {
    if (appState !== w || frozen) return
    clearTimeout(timer)
    if (!closing) timer = setTimeout(() => void save().catch(() => {}), 450)
  }
  w.checkpoint = async () => {
    if (w === appState) await save()
  }
  w.alert = (type, tab) => {
    if (w !== appState || frozen) return
    if (type === 'done' || type === 'decisions') remote?.notify(type === 'done' ? 'completed' : 'approval', tab)
    if (
      !win ||
      closing ||
      win.isFocused() ||
      !appState.global.prefs.notifications[type] ||
      !Notification.isSupported()
    )
      return
    try {
      const n = new Notification({
        title: 'Luneta',
        body: {
          done: tr('Zadanie zakończone.'),
          errors: tr('Zadanie przerwane lub zakończone błędem.'),
          decisions: tr('Asystent czeka na Twoją decyzję.'),
        }[type],
        silent: true,
        icon: join(__dirname, 'icon.png'),
      })
      n.on('click', () => {
        if (!win || closing || w !== appState || frozen) return
        win.restore()
        win.show()
        win.focus()
        void appState.select(tab).catch(() => {})
      })
      n.show()
    } catch {}
  }
}
function connect() {
  const w = appState
  if (closing || !profiles.current) return
  void w.connect().catch((e) => {
    if (w !== appState) return
    if (!w.hub.online) w.hub.offline(problem(e))
    else w.current.setWarning(problem(e))
    w.changed()
  })
}
async function manage(request: ProfileAction): Promise<ProfileResult> {
  try {
    if (request.action === 'scan') {
      profiles.scan()
      publish()
      return { message: 'Odświeżono listę profili CLI.' }
    }
    if (request.action === 'models' || request.action === 'test')
      return await profiles.probe(request.input, request.action)
    const w = appState
    if (
      pending ||
      w.running ||
      w.global.action ||
      w.global.approvals.length ||
      w.pages.some((p) => p.ctl.busy || p.loading || p.ctl.s.draftPending || p.ctl.s.approvals.length)
    )
      return { error: 'Zakończ bieżące zadanie lub poczekaj na zakończenie operacji.' }
    if (request.action === 'delete' && request.id !== profiles.current?.id) {
      await profiles.update(request)
      publish()
      return {}
    }
    if (
      (!w.global.prefs.storeDrafts || locked) &&
      (w.queue.length || w.snapshot.tabs.some((t) => t.hasDraft))
    )
      return { error: 'Przed zmianą profilu zabezpiecz szkice i opróżnij kolejkę lub włącz ich zapis.' }
    frozen = snapshot()
    recovery.close()
    if (w.queue.length) w.paused = 'Po zmianie profilu sprawdź kolejkę i wznów ją ręcznie.'
    clearTimeout(timer)
    if (!locked) await save()
    await profiles.update(request)
    await w.close()
    await activate()
    win?.setTitleBarOverlay(titlebar())
    connect()
    return {}
  } catch (err) {
    if (frozen) recovery = new Recovery(appState)
    return {
      error:
        err instanceof ProfileError
          ? err.message
          : 'Nie udało się zmienić profilu. Sprawdź dostęp do danych i zapis szkiców.',
    }
  } finally {
    if (frozen) {
      frozen = undefined
      publish()
    }
  }
}
function titlebar() {
  const dark = appState.global.prefs.system
    ? nativeTheme.shouldUseDarkColors
    : appState.global.prefs.theme === 'dark'
  return { color: dark ? '#0e1019' : '#f5f6fb', symbolColor: dark ? '#dce4ef' : '#253249', height: 47 }
}
function trusted(e: IpcMainInvokeEvent) {
  return (
    !!win &&
    e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame &&
    e.senderFrame.url === destination
  )
}
let updater: Updater
let installing = false
function notifyUpdate(state: UpdateState) {
  if (!closing && win && !win.isDestroyed() && !win.webContents.isDestroyed())
    win.webContents.send('updateState', state)
}
function launchInstaller(path: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(path, ['/S', '/UPDATE', '/OTA', '/LANG=' + language()], { detached: true, stdio: 'ignore' })
    child.once('error', () =>
      reject(Error('Nie udało się otworzyć instalatora. Sprawdź ustawienia Windows i spróbuj ponownie.')),
    )
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
async function upgrade(): Promise<UpdateState> {
  if (
    installation(process.execPath) !== 'installed' ||
    !updater.state().installed ||
    updater.state().status !== 'ready'
  )
    throw Error('Najpierw pobierz instalator w zainstalowanej kopii Lunety.')
  const check = () => ensureIdle(appState, Boolean(closing || editing || pending), locked)
  check()
  installing = true
  frozen = snapshot()
  recovery.close()
  clearTimeout(timer)
  try {
    await prepareUpgrade(appState, check, save, () => updater.verifiedPath(), launchInstaller)
    const state: UpdateState = { ...updater.state(), status: 'installing' }
    notifyUpdate(state)
    void shutdown(true)
    return state
  } catch (error) {
    installing = false
    frozen = undefined
    recovery = new Recovery(appState)
    publish()
    throw error
  }
}
let started = false
function startServices() {
  if (started || closing) return
  started = true
  updater.start()
  remote?.start()
  connect()
}
function handlers() {
  ipcMain.handle('remote', async (e, action: RemoteAction) => {
    if (!trusted(e) || closing || installing || !remote) throw Error('Okno niedostępne.')
    return remote.action(action)
  })
  ipcMain.handle('language', (e, choice) => {
    if (!trusted(e) || closing || installing) throw Error('Window unavailable')
    if (choice === undefined) return preference.state
    const result = preference.choose(choice)
    if (result.selected) startServices()
    return result
  })
  ipcMain.handle('update', async (e, action: UpdateAction) => {
    if (!trusted(e) || closing) throw Error('Okno niedostępne.')
    if (installing) return { ...updater.state(), status: 'installing' }
    try {
      if (action === 'install') return await upgrade()
      if (action === 'show') {
        if (updater.state().installed) throw Error('Ta kopia korzysta z instalatora.')
        const path = await updater.verifiedPath()
        if (!closing) shell.showItemInFolder(path)
        return updater.state()
      }
      return await updater.action(action)
    } catch (error) {
      return { ...updater.state(), error: problem(error) }
    }
  })
  ipcMain.handle('read', (e) => (trusted(e) ? (frozen ?? snapshot()) : null))
  ipcMain.handle('profile', async (e, request: ProfileAction) => {
    if (!trusted(e) || closing || editing || installing)
      return { error: 'Poczekaj na zakończenie operacji.' }
    editing = manage(request)
    try {
      return await editing
    } finally {
      editing = undefined
    }
  })
  function handle(name: string, fn: (...args: any[]) => unknown, returns = false) {
    ipcMain.handle(name, async (e, ...args) => {
      if (!trusted(e) || closing) throw Error('Okno niedostępne.')
      if (frozen || !profiles.current) {
        if (returns) throw Error('Wybierz profil.')
        return 'Wybierz profil.'
      }
      pending++
      try {
        const result = await fn(...args)
        return returns ? result : ''
      } catch (err) {
        if (returns) throw Error(problem(err))
        return problem(err)
      } finally {
        pending--
      }
    })
  }
  handle('pick', async () => {
    const result = await dialog.showOpenDialog(win!, {
      title: tr('Wybierz folder projektu'),
      buttonLabel: tr('Otwórz projekt'),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!result.canceled && result.filePaths[0]) await appState.open(result.filePaths[0])
  })
  handle('open', (_i: number, path: string) => {
    if (!appState.global.recent.includes(path)) throw Error('Odśwież listę projektów.')
    return appState.open(path)
  })
  handle('forget', (i, path) => appState.forget(i, path))
  handle('fresh', () => appState.fresh())
  handle('resume', (id) => appState.resume(id))
  handle('continueChat', (id) => appState.resume(id, true))
  handle(
    'history',
    async (q, t, m, a, p) => {
      try {
        return await appState.current.history(q, t, m, a, p)
      } catch (err) {
        return { rows: [], more: false, error: problem(err) }
      }
    },
    true,
  )
  handle('refresh', () => appState.current.list())
  handle('more', () => appState.current.list(true))
  handle('older', () => {
    const c = appState.current
    return c.run('older', () => c.older())
  })
  handle('draft', (id, d) => appState.setDraft(id, d))
  handle('enqueue', (id, d) => appState.enqueue(id, d))
  handle('send', (draft: Draft, id: string) => appState.send(id, draft))
  handle('steer', (turn, text, id, files) => appState.steer(turn, text, id, files))
  handle('stop', (id) => appState.stop(id))
  handle('decide', (key, allow, answers) => appState.current.decide(key, allow, answers))
  handle('reconnect', () => appState.connect())
  handle('selectTab', (id) => appState.select(id))
  handle('closeTab', (id, discard) => appState.closeTab(id, discard))
  handle('control', (action, id, value) => appState.control(action, id, value))
  handle('organize', (action, id, name) => appState.organize(action, id, name))
  handle('clearDrafts', () => {
    appState.clearDrafts()
    return save()
  })
  handle('prefs', async (prefs: Prefs) => {
    const before = appState.global.prefs.storeDrafts
    appState.prefs(prefs)
    win?.setTitleBarOverlay(titlebar())
    if (before !== appState.global.prefs.storeDrafts) await save()
  })
  handle('copy', (text: string) => {
    if (typeof text === 'string' && text.length <= 2000000) clipboard.writeText(text)
    else throw Error('Tekst jest zbyt długi do skopiowania.')
  })
  handle('files', (id, q) => appState.files(id, q), true)
  function image(id: string, data: Uint8Array, name = tr('Wklejony obraz'), thumbnail?: Uint8Array) {
    appState.page(id)
    if (!(data instanceof Uint8Array) || !data.byteLength || data.byteLength > maxImage)
      throw Error('Limit rozmiaru obrazu wynosi 10 MiB.')
    const raw = Buffer.from(data)
    // Windows nativeImage only decodes JPEG/PNG. Use the sandboxed Chromium decoder for WebP.
    const webp = raw.toString('latin1', 0, 4) === 'RIFF' && raw.toString('latin1', 8, 12) === 'WEBP'
    if (webp && !thumbnail) return { webp: raw, name }
    if (thumbnail && (!webp || !(thumbnail instanceof Uint8Array) || thumbnail.byteLength > 100000))
      throw Error('Nieprawidłowa miniatura obrazu.')
    const img = nativeImage.createFromBuffer(thumbnail ? Buffer.from(thumbnail) : raw),
      size = img.getSize()
    if (img.isEmpty() || size.width * size.height > 40e6)
      throw Error('Uszkodzony obraz lub rozdzielczość powyżej 40 megapikseli.')
    const preview = img.resize(size.width > size.height ? { width: 96 } : { height: 96 }).toDataURL()
    return appState.assets.image(id, name, data, preview)
  }
  handle('pasteImage', (id, data, name, thumbnail) => image(id, data, name, thumbnail), true)
  handle(
    'pickImages',
    async (id) => {
      appState.page(id)
      const result = await dialog.showOpenDialog(win!, {
        title: tr('Dołącz obrazy'),
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: tr('Obrazy'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      })
      if (result.canceled) return []
      if (result.filePaths.length > 6) throw Error('Wybierz maksymalnie 6 obrazów.')
      return result.filePaths.map((path) => {
        if (statSync(path).size > maxImage) throw Error('Obraz przekracza 10 MiB.')
        return image(id, readFileSync(path), basename(path))
      })
    },
    true,
  )
  handle('exportChat', async (id) => {
    const s = appState.page(id).ctl.s
    if (!s.turns.length) throw Error('Brak wiadomości do eksportu.')
    const data = markdown(s)
    const result = await dialog.showSaveDialog(win!, {
      title: tr('Eksportuj wczytaną rozmowę'),
      defaultPath: 'Luneta-' + new Date().toISOString().slice(0, 10) + '.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (!result.canceled && result.filePath) {
      if (extname(result.filePath).toLowerCase() !== '.md') throw Error('Wybierz nazwę z rozszerzeniem .md')
      writeFileSync(result.filePath, data, 'utf8')
    }
  })
}
async function shutdown(afterUpgrade = false) {
  if (closing) return
  closing = true
  remote?.stop()
  win?.hide()
  const stopped = updater?.stop()
  await editing
  recovery.close()
  try {
    await appState.close()
    await stopped
  } finally {
    // Close the dispatch gate before any async write. Pending RPCs then settle
    // before the final snapshot, including a queued task awaiting confirmation.
    if (!afterUpgrade && started) await save().catch(() => {})
    quitting = true
    if (win && !win.isDestroyed()) win.destroy()
    app.quit()
  }
}
async function main() {
  assets()
  remote = new RemoteHost({ root, storage: safeStorage, workspace: () => appState, profile: () => profiles.current, available: () => started && !closing && !installing && !frozen, begin: () => { pending++ }, end: () => { pending-- } })
  preference = new LanguagePreference(root, app.getLocale())
  await profiles.load()
  profiles.scan()
  updater = new Updater({
    root,
    exe: process.execPath,
    hasProfiles: profiles.state.list.length > 0,
    notify: notifyUpdate,
  })
  await activate()
  nativeTheme.on('updated', () => win?.setTitleBarOverlay(titlebar()))
  Menu.setApplicationMenu(null)
  handlers()
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  const bounds = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    width: Math.min(bounds.width, 1440),
    height: Math.min(bounds.height, 908),
    minWidth: 820,
    minHeight: 520,
    title: 'Luneta ' + version + ' Universal',
    icon: join(__dirname, 'icon.png'),
    show: false,
    backgroundColor: titlebar().color,
    titleBarStyle: 'hidden',
    titleBarOverlay: titlebar(),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', () => {
    if (!closing) void shutdown()
  })
  win.once('ready-to-show', () => win?.show())
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    if (closing || installing) return
    if (appState.running) {
      const choice = dialog.showMessageBoxSync(win!, {
        type: 'question',
        title: tr('Zamknąć Lunetę?'),
        message: tr('Zadanie jest w toku.'),
        detail: tr(
          'Zamknięcie przerwie zadanie i rozłączy CLI. Zapisane zmiany w plikach pozostaną na dysku.',
        ),
        buttons: [tr('Wróć'), tr('Zatrzymaj i zamknij')],
        defaultId: 0,
        cancelId: 0,
      })
      if (choice !== 1) return
    }
    void shutdown()
  })
  await win.loadURL(destination)
  if (preference.state.selected) startServices()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })
  app.on('window-all-closed', () => {
    if (!closing) void shutdown()
  })
  app
    .whenReady()
    .then(main)
    .catch((e) => {
      if (!app.isPackaged) console.error('Nie udało się uruchomić aplikacji', e)
      dialog.showErrorBox('Luneta', tr('Nie udało się otworzyć aplikacji.') + ' ' + diagnostic(problem(e)))
      void shutdown()
    })
}
