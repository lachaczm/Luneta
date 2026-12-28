import { statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { normalize, isAbsolute } from 'node:path'
import {
  defaults,
  emptyDraft,
  type State,
  type Draft,
  type Prefs,
  type Turn,
  type HistoryPage,
  type HistoryEntry,
  type Model,
} from '../shared.ts'
import { Rpc, type Wire } from './rpc.ts'
import { clean, makeTurn, problem, event, updateItem } from './items.ts'
import { completeFiles, prompt, response } from './approval.ts'
import { touchTurn } from './view.ts'

const keyPath = (s: string) =>
  normalize(s.replace(/^\\\\\?\\/, ''))
    .replace(/[\\/]$/, '')
    .toLowerCase()
export const sources = ['cli', 'vscode', 'appServer', 'exec', 'unknown']
const terminalStatuses = ['completed', 'interrupted', 'failed']
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const sourceName = (t: Wire) =>
  t.originator === 'luneta_desktop'
    ? 'Luneta'
    : t.originator === 'codex-tui' || t.originator === 'codex_cli_rs' || t.source === 'cli'
      ? 'Terminal'
      : t.source === 'exec'
        ? 'Exec'
        : t.source === 'vscode'
          ? 'Edytor'
          : 'Codex'
export const folder = (s: string) => {
  try {
    return typeof s === 'string' && isAbsolute(s) && statSync(s).isDirectory()
  } catch {
    return false
  }
}
export const initial = (): State => ({
  draftRevision: 0,
  tabId: randomUUID(),
  tabs: [],
  draft: emptyDraft(),
  runningTab: '',
  queue: [],
  paused: '',
  storageError: '',
  pinned: [],
  favorite: [],
  connection: 'connecting',
  version: '',
  problem: '',
  warning: '',
  prefs: structuredClone(defaults),
  project: '',
  recent: [],
  sessions: [],
  more: false,
  loadingList: false,
  thread: '',
  older: false,
  turns: [],
  active: '',
  approvals: [],
  models: [],
  model: '',
  effort: '',
  permissions: '',
  fullAccess: false,
  action: '',
  retryText: '',
})
export function validatePrefs(p: Prefs): Prefs {
  const size = (n: number, min: number, max: number, def: number) =>
    Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def
  const flags = <T extends Record<string, unknown>>(base: T, options: T) =>
    Object.fromEntries(
      Object.entries(base).map(([key, value]) => [
        key,
        typeof value === 'boolean' && typeof options?.[key] === 'boolean' ? options[key] : value,
      ]),
    ) as T
  return {
    ...flags(defaults, p),
    fx: { ...flags(defaults.fx, p?.fx), intensity: p?.fx?.intensity === 'low' ? 'low' : 'high' },
    notifications: flags(defaults.notifications, p?.notifications),
    templates: Array.isArray(p?.templates)
      ? p.templates
          .filter(
            (t) =>
              typeof t?.name === 'string' && typeof t.text === 'string' && t.name.trim() && t.text.trim(),
          )
          .slice(0, 30)
          .map((t) => ({ name: t.name.slice(0, 60), text: t.text.slice(0, 16000) }))
      : [],
    size: size(p?.size, 12, 22, 15),
    accent: ['sea', 'coral'].includes(p?.accent) ? p.accent : 'iris',
    enter: p?.enter === 'ctrl' ? 'ctrl' : 'enter',
    model: typeof p?.model === 'string' ? p.model.slice(0, 200) : '',
    effort: typeof p?.effort === 'string' ? p.effort.slice(0, 50) : '',
    theme: p?.theme === 'light' ? 'light' : 'dark',
    left: size(p?.left, 200, 480, defaults.left),
    right: size(p?.right, 260, 850, defaults.right),
    panels:
      Array.isArray(p?.panels) && p.panels.length === 3 && p.panels.some(Boolean)
        ? p.panels.map(Boolean)
        : [true, true, true],
  }
}
export class Controller {
  s = initial()
  rpc?: Rpc
  changed: (kind?: 'content') => void
  create: () => Rpc
  route?: (msg: Wire) => Controller | undefined
  onFinish?: (turn: Turn) => void
  onDisconnect?: (message: string) => void
  private page?: string
  private previous?: string
  private requests = new Map<string, Wire>()
  private listVersion = 0
  private settingsVersion = 0
  private closed = false
  private catalog = { query: '', terminal: false, scope: '', cursor: '', version: 0 }
  private stopped = false
  private steering = false
  private stopTimer?: ReturnType<typeof setTimeout>
  constructor(changed: (kind?: 'content') => void, factory = () => new Rpc()) {
    this.changed = changed
    this.create = factory
  }
  get online() {
    return !!this.rpc && this.s.connection === 'online'
  }
  get busy() {
    return !!(this.s.action || this.s.active || this.steering)
  }
  setWarning(message: string, history = false) {
    this.s.warning = message
    this.s.historyWarning = history && !!message
  }
  private get client() {
    if (!this.online) throw new Error('Najpierw połącz ponownie z CLI.')
    return this.rpc!
  }
  private resetThread() {
    this.requests.clear()
    this.previous = undefined
    Object.assign(this.s, {
      thread: '',
      turns: [],
      fxStart: undefined,
      active: '',
      approvals: [],
      older: false,
      model: '',
      effort: '',
      permissions: '',
      fullAccess: false,
      retryText: '',
      warning: '',
      historyWarning: false,
    })
  }
  private resetList() {
    this.listVersion++
    this.page = undefined
    Object.assign(this.s, { sessions: [], more: false, loadingList: false })
  }
  private clearPending() {
    this.requests.clear()
    this.s.approvals = []
    this.s.active = ''
    clearTimeout(this.stopTimer)
    this.stopped = false
  }
  offline(reason: string) {
    const t = this.s.turns.find((t) => t.id === this.s.active)
    if (t) {
      this.finish(t, 'disconnected')
      this.s.retryText = t.messages.find((m) => m.who === 'user')?.text || ''
    }
    this.clearPending()
    this.s.connection = 'offline'
    this.onDisconnect?.(reason)
    this.s.problem = problem(reason)
    this.setWarning('')
    this.s.loadingList = false
    this.listVersion++
    this.changed()
  }
  async connect() {
    if (this.closed) return
    this.catalog = { query: '', terminal: false, scope: '', cursor: '', version: this.catalog.version + 1 }
    const resumeId = this.s.thread
    const old = this.rpc
    this.rpc = undefined
    this.s.connection = 'connecting'
    this.s.problem = ''
    this.setWarning('')
    this.changed()
    if (old) await old.stop()
    if (this.closed) return
    let rpc: Rpc
    try {
      rpc = this.rpc = this.create()
    } catch (e) {
      this.offline(problem(e))
      return
    }
    rpc.on('offline', (message) => {
      if (rpc === this.rpc) this.offline(message)
    })
    rpc.on('notification', (msg) => {
      if (rpc === this.rpc) (this.route ? this.route(msg) : this)?.notice(msg)
    })
    rpc.on('request', (msg) => {
      if (rpc === this.rpc) (this.route?.(msg) ?? this).request(msg)
    })
    try {
      const init = await rpc.connect()
      if (this.closed || this.rpc !== rpc) return
      this.s.version = init.userAgent?.match(/\/(\d+\.\d+\.\d+[\w.-]*)/)?.[1] || ''
      const models: Model[] = []
      const manual = rpc.manual
      const seen = new Set<string>()
      let cursor
      do {
        let answer: Wire
        try {
          answer = await rpc.call('model/list', { limit: 100, ...(cursor ? { cursor } : {}) })
        } catch (e) {
          if (!manual || this.closed || this.rpc !== rpc || rpc.disconnected) throw e
          // A manual ID can be used even if the CLI has no matching catalog.
          break
        }
        if (this.closed || this.rpc !== rpc) return
        for (const m of answer.data || [])
          if (m.model && !m.hidden)
            models.push({
              name: m.model,
              default: !!m.isDefault,
              defaultEffort:
                typeof m.defaultReasoningEffort === 'string' ? m.defaultReasoningEffort : undefined,
              images: m.inputModalities?.includes('image') ?? false,
              descriptions: Object.fromEntries(
                (m.supportedReasoningEfforts || []).map((x: Wire) => [
                  x.reasoningEffort,
                  clean(x.description, 300),
                ]),
              ),
              efforts: (m.supportedReasoningEfforts || []).map((x: Wire) => x.reasoningEffort),
            })
        cursor = answer.nextCursor
        if (!cursor || seen.has(cursor)) break
        seen.add(cursor)
      } while (seen.size < 10 && models.length < 500)
      // Codex can return its built-in catalog for a custom endpoint. Only
      // enrich the provider's own IDs, never offer unrelated built-in models.
      this.s.models = manual
        ? manual.models.map((name) => ({
            ...(models.find((m) => m.name === name) || { name, images: false, efforts: [] }),
            default: name === manual.model,
          }))
        : models
      this.s.connection = 'online'
    } catch (e) {
      if (this.closed || this.rpc !== rpc) return
      this.rpc = undefined
      this.offline(this.s.problem || problem(e))
      await rpc.stop()
      return
    }
    if (this.s.project) {
      await this.list()
      if (resumeId) {
        try {
          await this.hydrate(resumeId)
        } catch (e) {
          this.resetThread()
          this.setWarning('Nie udało się przywrócić rozmowy. ' + problem(e))
        }
      }
    }
    this.changed()
  }
  async run(label: string, fn: () => Promise<void>) {
    if (this.busy) throw new Error('Najpierw zakończ bieżące zadanie.')
    this.s.action = label
    this.changed()
    try {
      await fn()
    } finally {
      this.s.action = ''
      this.changed()
    }
  }
  async list(append = false) {
    const cwd = this.s.project
    if (!cwd || !this.online || (append && !this.page)) return
    const version = ++this.listVersion
    this.s.loadingList = true
    this.changed()
    try {
      const page = await this.client.call('thread/list', {
        cwd,
        sortKey: 'updated_at',
        sourceKinds: sources,
        limit: 40,
        ...(append ? { cursor: this.page } : {}),
      })
      if (version !== this.listVersion) return
      const list = append ? [...this.s.sessions] : []
      const seen = new Set(list.map((row) => row.id))
      const project = keyPath(cwd)
      const add = (t: Wire) => {
        if (!t.id || !t.cwd || t.ephemeral || t.parentThreadId) return
        if (keyPath(t.cwd) !== project || seen.has(t.id)) return
        seen.add(t.id)
        list.push({
          id: t.id,
          name: clean(t.name || t.preview, 140),
          at: t.updatedAt * 1000,
        })
      }
      for (const row of page.data || []) add(row)
      // Pins may fall beyond the first page. Keep their lookup independent of
      // the normal history cursor, including when the lookup fails or is stale.
      let pinError = ''
      if (!append && page.nextCursor && this.s.pinned.length) {
        const missing = new Set(this.s.pinned.filter((id) => !seen.has(id)).slice(0, 100))
        if (missing.size) {
          try {
            const pins = await this.client.call('thread/list', {
              cwd,
              sourceKinds: sources,
              sortKey: 'updated_at',
              includedThreadIds: [...missing],
              limit: missing.size,
            })
            for (const row of pins.data || []) if (missing.has(row.id)) add(row)
          } catch (e) {
            pinError = 'Historia: nie udało się pobrać przypiętych rozmów. ' + problem(e)
          }
          if (version !== this.listVersion) return
        }
      }
      this.s.sessions = list
      this.page = page.nextCursor || undefined
      this.s.more = !!this.page
      if (!this.s.warning || this.s.historyWarning) this.setWarning(pinError, true)
    } catch (e) {
      if (version === this.listVersion) this.setWarning('Historia: ' + problem(e), true)
    } finally {
      if (version === this.listVersion) this.s.loadingList = false
      this.changed()
    }
  }
  async leave() {
    const id = this.s.thread
    if (id && this.online)
      await this.client.call('thread/unsubscribe', { threadId: id }, 6000).catch(() => {})
    this.resetThread()
  }
  async open(path: string) {
    if (!folder(path)) throw new Error('Folder jest niedostępny. Wybierz istniejący katalog projektu.')
    await this.leave()
    this.resetList()
    this.s.project = path
    this.s.recent = [path, ...this.s.recent.filter((x) => keyPath(x) !== keyPath(path))].slice(0, 12)
    this.changed()
    await this.list()
  }
  async forget(index: number) {
    const path = this.s.recent[index]
    if (!path) return
    if (this.s.project === path) {
      await this.leave()
      this.resetList()
      this.s.project = ''
    }
    this.s.recent.splice(index, 1)
    this.changed()
  }
  async fresh() {
    await this.leave()
    this.changed()
    await this.list()
  }
  private settings(data: Wire) {
    this.settingsVersion++
    this.s.model = data.model || ''
    this.s.effort = data.reasoningEffort || data.effort || ''
    if (
      this.rpc?.manual &&
      !this.s.models.find((m) => m.name === this.s.model)?.efforts.includes(this.s.effort)
    )
      this.s.effort = ''
    const policy: Record<string, string> = {
      readOnly: 'Tylko odczyt',
      workspaceWrite: 'Zapis w projekcie',
      dangerFullAccess: 'Pełny dostęp',
      externalSandbox: 'Izolacja zewnętrzna',
    }
    const prompts: Record<string, string> = {
      'on-request': 'zgody na żądanie',
      'on-failure': 'zgody po błędzie',
      untrusted: 'zgody dla niezaufanych',
      never: 'bez pytań o zgodę',
    }
    this.s.fullAccess = (data.sandbox ?? data.sandboxPolicy)?.type === 'dangerFullAccess'
    this.s.permissions = [policy[(data.sandbox ?? data.sandboxPolicy)?.type], prompts[data.approvalPolicy]]
      .filter(Boolean)
      .join(' · ')
  }
  async resume(id: string) {
    if (!this.s.sessions.some((x) => x.id === id)) throw new Error('Odśwież listę rozmów.')
    await this.hydrate(id)
  }
  async history(
    raw: string,
    terminal: boolean,
    more: boolean,
    archived = false,
    projectOnly = false,
  ): Promise<HistoryPage> {
    if (
      typeof raw !== 'string' ||
      raw.length > 240 ||
      typeof terminal !== 'boolean' ||
      typeof more !== 'boolean'
    )
      throw new Error('Nieprawidłowe wyszukiwanie.')
    const query = raw.trim()
    if (
      typeof archived !== 'boolean' ||
      typeof projectOnly !== 'boolean' ||
      (projectOnly && !this.s.project)
    )
      throw Error('Najpierw wybierz projekt.')
    const scope = JSON.stringify([archived, projectOnly ? this.s.project : ''])
    const previous = this.catalog
    const cursor =
      more && previous.scope === scope && previous.query === query && previous.terminal === terminal
        ? previous.cursor
        : ''
    if (more && !cursor) return { rows: [], more: false }
    const entry = (this.catalog = { query, terminal, cursor, scope, version: previous.version + 1 })
    const rows: HistoryEntry[] = []
    // On Windows a codex-tui originator can report source "vscode". The local
    // backend rejects the originators parameter. Keep its default provider filter.
    for (let page = 0; page < 4; page++) {
      const data = await this.client.call('thread/list', {
        sourceKinds: sources,
        sortKey: 'updated_at',
        limit: 40,
        ...(archived ? { archived: true } : {}),
        ...(projectOnly ? { cwd: this.s.project } : {}),
        ...(entry.cursor ? { cursor: entry.cursor } : {}),
        ...(uuid.test(query)
          ? { includedThreadIds: [query.toLowerCase()] }
          : query
            ? { searchTerm: query }
            : {}),
      })
      if (entry !== this.catalog) return { rows: [], more: false }
      entry.cursor = data.nextCursor || ''
      for (const t of data.data || []) {
        if (!t.id || !t.cwd || !isAbsolute(t.cwd) || t.ephemeral || t.parentThreadId) continue
        if (projectOnly && keyPath(t.cwd) !== keyPath(this.s.project)) continue
        if (terminal && !['Terminal', 'Exec'].includes(sourceName(t))) continue
        rows.push({
          id: t.id,
          project: clean(t.cwd, 32768),
          name: clean(t.name || t.preview, 180),
          source: sourceName(t),
          at: t.updatedAt * 1000,
          running: t.status?.type === 'active',
        })
      }
      if (rows.length || !entry.cursor) break
    }
    return { rows, more: !!entry.cursor }
  }
  async continueChat(id: string) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Nieprawidłowy identyfikator rozmowy.')
    const client = this.client
    // Validate the ID and take the cwd exclusively from the launcher's history.
    const result = await client.call('thread/list', {
      includedThreadIds: [id],
      sourceKinds: sources,
      limit: 1,
    })
    const thread = result.data?.find((row: Wire) => row.id === id)
    if (!thread || thread.parentThreadId || thread.ephemeral)
      throw new Error('Nie znaleziono rozmowy w historii tego profilu.')
    if (thread.status?.type === 'active')
      throw new Error('To zadanie jeszcze trwa. Poczekaj na jego zakończenie.')
    if (!folder(thread.cwd))
      throw new Error('Oryginalny katalog rozmowy jest niedostępny. Przywróć folder przed wznowieniem.')
    await this.hydrate(id, thread.cwd, true)
    this.resetList()
    this.s.recent = [thread.cwd, ...this.s.recent.filter((x) => keyPath(x) !== keyPath(thread.cwd))].slice(
      0,
      12,
    )
    await this.list()
    if (!this.s.sessions.some((x) => x.id === id))
      this.s.sessions.unshift({
        id,
        name: clean(thread.name || thread.preview, 140),
        at: thread.updatedAt * 1000,
      })
    this.changed()
  }
  async hydrate(id: string, project = this.s.project, external = false) {
    const client = this.client
    if (!folder(project)) throw new Error('Folder rozmowy jest niedostępny.')
    const data = await client.call('thread/resume', { threadId: id, excludeTurns: true }, 60000)
    if (data.thread.parentThreadId || data.thread.ephemeral)
      throw new Error('Nie można wznowić rozmowy tymczasowej ani wątku agenta.')
    if (data.thread.id !== id || keyPath(data.thread.cwd) !== keyPath(project))
      throw new Error('Ta rozmowa należy do innego folderu.')
    if (external && data.thread.status?.type === 'active')
      throw new Error('Rozmowa jest aktywna. Dokończ zadanie w poprzednim oknie.')
    const page = await client.call(
      'thread/turns/list',
      {
        threadId: id,
        itemsView: 'full',
        sortDirection: 'desc',
        limit: 20,
        ...(data.turnsBackwardsCursor ? { cursor: data.turnsBackwardsCursor } : {}),
      },
      60000,
    )
    const turns: Turn[] = page.data.map((turn: Wire) => makeTurn(turn, id)).reverse()
    if (this.s.thread && this.s.thread !== id) await this.leave()
    else this.resetThread()
    this.s.project = project
    this.s.thread = id
    this.s.turns = turns
    this.settings(data)
    this.previous = page.nextCursor || undefined
    this.s.older = !!this.previous
    const last = turns.at(-1)
    if (last?.status === 'inProgress') {
      if (data.thread.status?.type === 'active') this.s.active = last.id
      else this.finish(last, 'interrupted')
    }
    if (last?.status === 'failed')
      this.s.retryText = last.messages.find((m) => m.who === 'user')?.text || ''
    this.changed()
  }
  async older() {
    if (!this.previous || !this.s.thread) return
    const page = await this.client.call(
      'thread/turns/list',
      {
        threadId: this.s.thread,
        sortDirection: 'desc',
        itemsView: 'full',
        limit: 20,
        cursor: this.previous,
      },
      60000,
    )
    const rows: Turn[] = page.data.map((turn: Wire) => makeTurn(turn, this.s.thread)).reverse()
    this.s.turns.unshift(...rows.filter((r) => !this.s.turns.some((t) => t.id === r.id)))
    this.previous = page.nextCursor || undefined
    this.s.older = !!this.previous
    this.changed()
  }
  async send(draft: Draft, extra: Wire[] = [], beforeDispatch?: () => void) {
    const cwd = this.s.project
    if (!folder(cwd)) throw new Error('Wybierz dostępny folder projektu.')
    const { text, effort } = draft
    const model =
      draft.model === '' && this.rpc?.manual ? this.s.model || this.rpc.manual.model : draft.model
    if (typeof text !== 'string' || !text.trim() || text.length > 100000)
      throw new Error('Wpisz wiadomość do 100 000 znaków.')
    const choice =
      this.s.models.find((x) => x.name === (model || this.s.model)) ||
      (!model && !this.s.model ? this.s.models.find((x) => x.default) : undefined)
    if (
      typeof model !== 'string' ||
      typeof effort !== 'string' ||
      (model && !choice) ||
      (effort && !choice?.efforts.includes(effort))
    )
      throw new Error('Wybierz ustawienia zgodne z profilem.')
    if (extra.some((x) => x.type === 'image') && !choice?.images)
      throw Error('Wybrany model nie obsługuje obrazów.')
    this.s.retryText = ''
    this.setWarning('')
    const client = this.client
    const switched = !!this.s.thread && !!model && model !== this.s.model
    if (!this.s.thread) {
      const result = await client.call('thread/start', { cwd, ...(model ? { model } : {}) }, 60000)
      if (
        !result.thread?.id ||
        this.rpc !== client ||
        !this.online ||
        this.s.project !== cwd ||
        this.s.thread
      )
        throw new Error('Nie można potwierdzić otwarcia rozmowy.')
      if (keyPath(result.thread.cwd) !== keyPath(cwd))
        throw new Error('CLI otworzył inny katalog. Wybierz folder ponownie.')
      this.s.thread = result.thread.id
      this.settings(result)
      this.changed()
    }
    const threadId = this.s.thread
    const settingsVersion = this.settingsVersion
    // The previous turn's effort persists in the same thread. Reset it only
    // when changing models and the CLI has advertised a compatible default.
    const nextEffort =
      effort ||
      (switched && choice?.defaultEffort && choice.efforts.includes(choice.defaultEffort)
        ? choice.defaultEffort
        : '')
    const params = {
      threadId,
      input: [{ type: 'text', text: text.trim(), text_elements: [] }, ...extra],
      ...(model ? { model } : {}),
      ...(nextEffort ? { effort: nextEffort } : {}),
    }
    if (this.s.active) throw Error('Zadanie jest już w toku.')
    beforeDispatch?.()
    const data = await client.call('turn/start', params, 60000)
    const ended = terminalStatuses.includes(data.turn?.status)
    if (
      !data.turn?.id ||
      (!ended && data.turn.status !== 'inProgress') ||
      this.rpc !== client ||
      this.s.thread !== threadId ||
      !this.online ||
      (this.s.active && this.s.active !== data.turn.id)
    )
      throw Error('Brak potwierdzenia rozpoczęcia zadania.')
    const t = this.begin(ended ? { ...data.turn, status: 'inProgress' } : data.turn)
    // A settings notification can arrive before the RPC reply.
    if (settingsVersion === this.settingsVersion) {
      if (nextEffort || switched) this.s.effort = nextEffort
      if (model) this.s.model = model
    }
    this.s.fxStart = { id: t.id, effort: this.s.effort, model: this.s.model, at: Date.now() }
    if (!t.messages.some((m) => m.who === 'user')) {
      t.messages.unshift({
        id: 'local',
        who: 'user',
        text: clean(text, 100000),
        attachments: draft.attachments?.map(({ name, kind }) => ({ name, kind })),
        at: Date.now(),
        live: false,
      })
      touchTurn(t)
    }
    const sessions = this.s.sessions
    this.s.sessions = [
      {
        id: threadId,
        name: sessions.find((s) => s.id === threadId)?.name || clean(text, 140),
        at: Date.now(),
      },
      ...sessions.filter((x) => x.id !== threadId),
    ]
    if (ended) this.notice({ method: 'turn/completed', params: { threadId, turn: data.turn } })
    this.changed()
  }
  async steer(expectedTurnId: string, text: string, extra: Wire[] = []) {
    const threadId = this.s.thread
    const t = this.s.turns.find((row) => row.id === expectedTurnId)
    if (
      !threadId ||
      !expectedTurnId ||
      this.s.active !== expectedTurnId ||
      t?.status !== 'inProgress' ||
      this.stopped
    ) {
      throw new Error(
        'Zadanie już się zakończyło lub zostało zatrzymane. Wskazówka pozostała w polu wiadomości.',
      )
    }
    if (this.steering || this.s.action) throw new Error('Poczekaj na potwierdzenie poprzedniej wiadomości.')
    if (typeof text !== 'string' || !text.trim() || text.length > 100000)
      throw new Error('Wpisz wskazówkę do 100 000 znaków.')
    const client = this.client
    const clientUserMessageId = randomUUID()
    const value = text.trim()
    const visible = clean(value, 100000)
    const before = t.messages.length
    this.steering = true
    try {
      const answer = await client.call(
        'turn/steer',
        {
          threadId,
          expectedTurnId,
          clientUserMessageId,
          input: [{ type: 'text', text: value, text_elements: [] }, ...extra],
        },
        15000,
      )
      if (answer.turnId !== expectedTurnId)
        throw new Error('Brak potwierdzenia dla właściwego zadania. Sprawdź rozmowę przed ponowieniem.')
      // Some app-server builds echo userMessage before the RPC reply, others after it.
      const echo = t.messages
        .slice(before)
        .find(
          (m) =>
            m.who === 'user' && (m.clientId === clientUserMessageId || (!m.clientId && m.text === visible)),
        )
      if (echo) {
        echo.steer = true
        echo.clientId = clientUserMessageId
      } else
        t.messages.push({
          id: 'steer-' + clientUserMessageId,
          who: 'user',
          text: visible,
          clientId: clientUserMessageId,
          steer: true,
          at: Date.now(),
          live: false,
        })
      touchTurn(t)
      this.changed()
    } catch (e) {
      if (t.messages.some((m) => m.clientId === clientUserMessageId)) return
      if (this.s.active !== expectedTurnId || this.stopped)
        throw new Error(
          'Brak potwierdzenia wskazówki. Sprawdź rozmowę przed ponowieniem. Szkic pozostał w polu.',
        )
      const reason = problem(e)
      if (
        /not steerable|cannot be steered|no active turn|turn mismatch|expected turn|not supported|method not found/i.test(
          reason,
        )
      ) {
        throw new Error(
          'CLI nie przyjmuje teraz wskazówek do tego zadania. Szkic pozostał w polu wiadomości.',
        )
      }
      throw new Error('CLI nie potwierdził wskazówki. ' + reason)
    } finally {
      this.steering = false
    }
  }
  private begin(turn: Wire) {
    let t = this.s.turns.find((x) => x.id === turn.id)
    if (!t) {
      t = makeTurn(turn, this.s.thread)
      this.s.turns.push(t)
    }
    if (t.status === 'inProgress') this.s.active = t.id
    return t
  }
  private finish(t: Turn, status: string) {
    t.status = status
    t.end = Date.now()
    for (const m of t.messages) m.live = false
    for (const e of t.events) if (e.status === 'inProgress') e.status = status
    touchTurn(t)
  }
  private notice({ method, params: p }: Wire) {
    if (!p || !this.s.thread || p.threadId !== this.s.thread) return
    const s = this.s
    if (method === 'turn/started') {
      if (!p.turn?.id || p.turn.status !== 'inProgress' || (s.active && s.active !== p.turn.id)) return
      this.begin(p.turn)
      this.changed()
      return
    }
    if (method === 'thread/settings/updated') {
      this.settings(p.threadSettings)
      this.changed()
      return
    }
    if (method === 'thread/name/updated') {
      const row = s.sessions.find((x) => x.id === p.threadId)
      if (row && p.threadName) row.name = clean(p.threadName, 140)
      this.changed()
      return
    }
    if (method === 'serverRequest/resolved') {
      for (const [key, m] of this.requests) if (m.id === p.requestId) this.removeRequest(key)
      this.changed()
      return
    }
    const t = s.turns.find((row) => row.id === (p.turnId || p.turn?.id || s.active))
    if (!t) return
    if (method === 'turn/completed') {
      if (
        t.id !== s.active ||
        t.status !== 'inProgress' ||
        p.turn?.id !== t.id ||
        !terminalStatuses.includes(p.turn.status)
      )
        return
      this.finish(t, p.turn.status)
      if (p.turn.error) t.error = problem(p.turn.error)
      if (t.id === s.active) {
        this.clearPending()
        if (p.turn.status === 'failed') {
          t.error ||= 'CLI zakończył zadanie błędem.'
          s.retryText = t.messages.find((m) => m.who === 'user')?.text || ''
        }
        this.setWarning('')
      }
      this.onFinish?.(t)
      void this.list()
    } else if (method === 'error') {
      const msg = problem(p.error)
      if (p.willRetry) this.setWarning('CLI ponawia próbę. ' + msg)
      else {
        t.error = msg
        touchTurn(t)
      }
    } else if (method === 'model/rerouted') {
      this.settingsVersion++
      s.model = clean(p.toModel, 200)
      if (!s.models.find((x) => x.name === s.model)?.efforts.includes(s.effort)) s.effort = ''
    } else if (method === 'warning') this.setWarning(clean(p.message, 300))
    else if (
      method.startsWith('item/') ||
      (method === 'thread/tokenUsage/updated' && p.tokenUsage) ||
      method === 'turn/plan/updated' ||
      method === 'turn/diff/updated'
    ) {
      if (!updateItem(t, method, p)) return
      touchTurn(t)
      if (method === 'item/fileChange/patchUpdated' || p.item?.type === 'fileChange') {
        for (const a of s.approvals)
          if (a.type === 'file' && a.itemId === (p.itemId || p.item?.id)) {
            a.files = t.events.find((e) => e.id === a.itemId)?.files
            a.canAllow = completeFiles(a.files) && !a.detail.includes('[ukryto]')
          }
      }
      this.changed('content')
      return
    } else return
    this.changed()
  }
  private request(msg: Wire) {
    const p = msg.params || {}
    const t = this.s.turns.find((x) => x.id === this.s.active)
    const target = p.threadId || p.conversationId
    const a =
      t && target === this.s.thread && (!p.turnId || t.id === p.turnId)
        ? prompt(msg, t, this.s.project)
        : null
    if (!a || this.stopped) {
      try {
        this.client.write({ id: msg.id, result: response(msg, false) })
      } catch {
        if (this.online)
          this.rpc?.write({ id: msg.id, error: { code: -32601, message: 'Unsupported client request' } })
      }
      if (t) this.setWarning('Pominięto żądanie, którego nie można bezpiecznie obsłużyć w tej rozmowie.')
    } else {
      this.requests.set(a.key, msg)
      this.s.approvals.push(a)
    }
    this.changed()
  }
  private removeRequest(key: string) {
    this.requests.delete(key)
    this.s.approvals = this.s.approvals.filter((x) => x.key !== key)
  }
  decide(key: string, allow: boolean, answers?: Record<string, string>) {
    const msg = this.requests.get(key)
    const a = this.s.approvals.find((x) => x.key === key)
    if (!msg || !a || typeof allow !== 'boolean' || (allow && !a.canAllow))
      throw new Error('Ta prośba nie jest już dostępna lub brakuje szczegółów.')
    this.client.write({ id: msg.id, result: response(msg, allow, answers) })
    this.removeRequest(key)
    const t = this.s.turns.find((x) => x.id === this.s.active)
    if (t) {
      event(t, {
        id: key,
        at: Date.now(),
        kind: 'decision',
        status: allow ? 'completed' : 'declined',
        title:
          (allow ? (a.type === 'question' ? 'Odpowiedziano' : 'Zezwolono') : 'Odrzucono') + ' · ' + a.title,
        detail: a.detail,
      })
      touchTurn(t)
    }
    this.changed()
  }
  async interrupt() {
    if (!this.s.active || this.stopped) return
    const id = this.s.active
    this.stopped = true
    this.s.action = 'stop'
    this.changed()
    try {
      await this.client.call('turn/interrupt', { threadId: this.s.thread, turnId: id }, 8000)
      if (this.s.active === id)
        this.stopTimer = setTimeout(() => {
          if (this.s.active === id) void this.disconnectStalled()
        }, 7000)
    } catch {
      if (this.s.active === id) await this.disconnectStalled()
    } finally {
      this.s.action = ''
      this.changed()
    }
  }
  private async disconnectStalled() {
    const rpc = this.rpc
    this.rpc = undefined
    this.offline(
      'CLI nie potwierdził zatrzymania. Zamknięto połączenie. Sprawdź stan plików po ponownym połączeniu.',
    )
    await rpc?.stop()
  }
  async close() {
    this.closed = true
    clearTimeout(this.stopTimer)
    const rpc = this.rpc
    if (!rpc) return
    this.stopped = true
    if (this.s.active)
      await rpc
        .call('turn/interrupt', { threadId: this.s.thread, turnId: this.s.active }, 1400)
        .catch(() => {})
    this.rpc = undefined
    await rpc.stop()
  }
}
