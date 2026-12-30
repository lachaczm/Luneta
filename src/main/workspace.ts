import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { Controller, folder, sources, validatePrefs } from './controller.ts'
import { Attachments, type Asset } from './attachments.ts'
import { Rpc, type Wire } from './rpc.ts'
import { type State, type Draft, type Prefs, type Queued, type Attachment } from '../shared.ts'
import { clean, problem } from './items.ts'

type Page = { ctl: Controller; title: string; pending: string; loading?: Promise<void> }
export type Saved = {
  current: string
  pages: { id: string; project: string; thread: string; title: string; draft: Draft }[]
  queue: Queued[]
  assets: Asset[]
}
const has = (d: Draft) => !!(d.text || d.attachments?.length)
const toggle = (list: string[], key: string) =>
  list.includes(key) ? list.filter((x) => x !== key) : [key, ...list].slice(0, 100)
const sameDraft = (a: Draft, b: Draft) =>
  a.text === b.text &&
  a.model === b.model &&
  a.effort === b.effort &&
  JSON.stringify(a.attachments?.map((x) => x.id) || []) ===
    JSON.stringify(b.attachments?.map((x) => x.id) || [])
export class Workspace {
  hub: Controller
  pages: Page[] = []
  selected: Page
  assets = new Attachments()
  queue: Queued[] = []
  paused = ''
  private inflight = ''
  private navigating = false
  private quitting = false
  private savingJob = ''
  private startTimer?: ReturnType<typeof setTimeout>
  changed: () => void
  dirty: () => void = () => {}
  checkpoint: () => Promise<void> = async () => {}
  alert: (type: keyof Prefs['notifications'], tab: string) => void = () => {}
  remoteChanged: () => void = () => {}
  constructor(changed: () => void, creator = () => new Rpc()) {
    this.changed = changed
    this.hub = new Controller(changed, creator)
    this.hub.route = (m) =>
      this.pages.find(
        (p) => p.ctl.s.thread && p.ctl.s.thread === (m.params?.threadId || m.params?.conversationId),
      )?.ctl
    this.hub.onDisconnect = (msg) => {
      if (this.queue.length) this.paused = 'Utracono połączenie. Sprawdź stan zadań przed wznowieniem.'
      for (const p of this.pages) {
        p.ctl.rpc = undefined
        p.ctl.offline(msg)
        p.pending = p.ctl.s.thread || p.pending
      }
      this.dirty()
    }
    this.selected = this.add('')
  }
  get global() {
    return this.hub.s
  }
  get current() {
    return this.selected.ctl
  }
  get running() {
    return this.inflight || this.pages.find((p) => p.ctl.s.active)?.ctl.s.tabId || ''
  }
  get snapshot(): State {
    const g = this.global,
      c = this.current.s,
      running = this.running
    return {
      ...c,
      thread: c.thread || this.selected.pending,
      draftPending: !!c.draftPending || (this.inflight === c.tabId && !this.savingJob),
      models: g.models,
      problem: g.problem,
      version: g.version,
      connection: g.connection,
      recent: g.recent,
      prefs: g.prefs,
      pinned: g.pinned,
      favorite: g.favorite,
      storageError: g.storageError,
      action: c.action || g.action,
      queue: this.queue,
      paused: this.paused,
      runningTab: running,
      tabs: this.pages.map(({ ctl: { s }, pending, title }) => ({
        id: s.tabId,
        project: s.project,
        thread: s.thread || pending,
        title: s.sessions.find((x) => x.id === s.thread)?.name || title || '',
        status: s.approvals.length
          ? 'waiting'
          : running === s.tabId
            ? 'running'
            : s.turns.at(-1)?.status || 'idle',
        hasDraft: has(s.draft),
        waiting: s.approvals.length,
      })),
    }
  }
  page(id: string) {
    const p = this.pages.find((p) => p.ctl.s.tabId === id)
    if (!p) throw Error('Ta karta jest już zamknięta.')
    return p
  }
  private def(): Draft {
    return { text: '', model: this.global.prefs.model, effort: this.global.prefs.effort }
  }
  private add(project: string) {
    if (this.pages.length >= 40) throw Error('Zamknij jedną z 40 otwartych kart.')
    let waiting = 0
    const ctl = new Controller((kind) => {
      this.remoteChanged()
      const n = ctl.s.approvals.length
      if (n > waiting) this.alert('decisions', ctl.s.tabId)
      waiting = n
      // Background content is already in the controller. Only the selected
      // page's transcript is visible, while tab status and alerts are global.
      if (kind !== 'content' || this.current === ctl) this.changed()
    })
    const page: Page = { ctl, title: '', pending: '' }
    ctl.rpc = this.hub.rpc
    Object.assign(ctl.s, {
      project,
      draft: this.def(),
      connection: this.global.connection,
      models: this.global.models,
      prefs: this.global.prefs,
      pinned: this.global.pinned,
    })
    ctl.onDisconnect = (message) => {
      if (this.hub.online) this.hub.offline(message)
    }
    ctl.onFinish = (t) => {
      if (t.status !== 'completed' && this.queue.length)
        this.paused = t.status === 'failed' ? 'Zadanie zakończone błędem.' : 'Poprzednie zadanie przerwano.'
      this.alert(t.status === 'completed' ? 'done' : 'errors', ctl.s.tabId)
      // A very short turn can complete before the turn/start reply. The
      // sender schedules the next job once it has removed this one.
      this.mark()
      if (t.status === 'completed' && !this.inflight) this.schedule()
    }
    this.pages.push(page)
    return page
  }
  private mark() {
    this.dirty()
    this.changed()
    this.collect()
  }
  private collect() {
    if (!this.assets.entries.size) return
    const used = new Set(
      [...this.pages.map((p) => p.ctl.s), ...this.queue].flatMap(
        (x) => x.draft.attachments?.map((a) => a.id) || [],
      ),
    )
    this.assets.prune(used)
  }
  private recent(path: string) {
    this.global.recent = [path, ...this.global.recent.filter((x) => x !== path)].slice(0, 40)
  }
  private free(p: Page) {
    const s = p.ctl.s
    return (
      !s.thread && !p.pending && !p.ctl.busy && !p.loading && !this.queue.some((q) => q.tabId === s.tabId)
    )
  }
  async connect() {
    if (this.quitting) return
    if (this.running || this.global.action || this.navigating)
      throw Error('Poczekaj na zakończenie zadania.')
    this.global.action = 'connect'
    try {
      for (const p of this.pages) {
        p.pending = p.ctl.s.thread || p.pending
        p.ctl.s.connection = 'connecting'
        p.ctl.rpc = undefined
      }
      await this.hub.connect()
      if (this.quitting) return
      for (const { ctl } of this.pages) {
        ctl.rpc = this.hub.rpc
        ctl.s.connection = this.global.connection
        ctl.s.models = this.global.models
      }
      if (this.hub.online) await this.ready(this.selected)
    } finally {
      this.global.action = ''
      this.changed()
    }
  }
  private async ready(p: Page) {
    if (p.loading) return p.loading
    if (this.quitting || !this.hub.online) return
    const ctl = p.ctl
    if (!p.pending) {
      if (ctl.s.project) await ctl.list()
      return
    }
    const id = p.pending
    p.loading = ctl
      .run('resume', async () => {
        try {
          await ctl.hydrate(id, ctl.s.project, true)
          p.pending = ''
          await ctl.list()
        } catch (e) {
          ctl.setWarning('Nie udało się przywrócić karty. ' + problem(e))
          throw e
        }
      })
      .finally(() => {
        p.loading = undefined
      })
    await p.loading
  }
  async select(id: string) {
    const p = this.page(id)
    this.selected = p
    this.mark()
    if (!p.ctl.busy) await this.ready(p)
  }
  async fresh() {
    const p = this.add(this.current.s.project)
    this.selected = p
    this.mark()
    await p.ctl.list()
  }
  async remoteReady(id: string) {
    await this.ready(this.page(id))
  }
  async remoteOpen(project: string, thread?: string) {
    if (!folder(project)) throw Error('Folder jest niedostępny.')
    if (thread) {
      const existing = this.pages.find((p) => p.ctl.s.thread === thread || p.pending === thread)
      if (existing) {
        if (existing.ctl.s.project.toLowerCase() !== project.toLowerCase()) throw Error('FORBIDDEN')
        await this.ready(existing)
        return existing.ctl.s.tabId
      }
      const result = await this.hub.rpc!.call('thread/list', {
        includedThreadIds: [thread],
        cwd: project,
        sourceKinds: sources,
        limit: 1,
      })
      const row = result.data?.find(
        (r: Wire) =>
          r.id === thread &&
          !r.parentThreadId &&
          !r.ephemeral &&
          typeof r.cwd === 'string' &&
          r.cwd.toLowerCase() === project.toLowerCase(),
      )
      if (!row) throw Error('FORBIDDEN')
    }
    const page = this.add(project)
    try {
      if (thread) {
        await page.ctl.run('resume', () => page.ctl.hydrate(thread, project, true))
        page.title = page.ctl.s.sessions.find((s) => s.id === thread)?.name || 'Rozmowa'
      } else await page.ctl.list()
      this.mark()
      return page.ctl.s.tabId
    } catch (error) {
      this.pages = this.pages.filter((p) => p !== page)
      this.mark()
      throw error
    }
  }
  async open(path: string) {
    if (!folder(path)) throw Error('Wybierz istniejący folder projektu.')
    let p = this.selected
    const existing = this.pages.find((t) => t.ctl.s.project === path && this.free(t))
    if (existing && (p.ctl.s.project || !has(p.ctl.s.draft))) p = existing
    else if (!this.free(p) || (p.ctl.s.project && has(p.ctl.s.draft))) p = this.add(path)
    this.selected = p
    this.recent(path)
    await p.ctl.open(path)
    this.mark()
  }
  forget(i: number, path: string) {
    const g = this.global
    if (g.recent[i] !== path) return
    g.recent.splice(i, 1)
    g.favorite = g.favorite.filter((x) => x !== path)
    this.mark()
  }
  async resume(id: string, external = false) {
    const existing = this.pages.find((p) => p.ctl.s.thread === id || p.pending === id)
    if (existing) return this.select(existing.ctl.s.tabId)
    if (this.navigating || this.global.action) throw Error('Poczekaj na otwarcie poprzedniej rozmowy.')
    const old = this.selected
    if (!external && !old.ctl.s.sessions.some((x) => x.id === id)) throw Error('Odśwież historię.')
    const p = this.add(old.ctl.s.project)
    p.ctl.s.draftPending = true
    this.navigating = true
    try {
      await p.ctl.run('resume', async () => {
        if (external) await p.ctl.continueChat(id)
        else {
          await p.ctl.hydrate(id, p.ctl.s.project, true)
          p.ctl.s.sessions = old.ctl.s.sessions.slice()
          await p.ctl.list()
        }
      })
      const s = p.ctl.s
      p.title =
        s.sessions.find((x) => x.id === id)?.name ||
        old.ctl.s.sessions.find((x) => x.id === id)?.name ||
        'Rozmowa'
      s.draft = { text: '', model: s.model, effort: s.effort }
      s.draftRevision++
      this.recent(s.project)
      if (this.selected === old) {
        this.selected = p
        if (
          this.free(old) &&
          !has(old.ctl.s.draft) &&
          (!old.ctl.s.project || old.ctl.s.project === s.project)
        )
          this.pages = this.pages.filter((x) => x !== old)
      }
    } catch (e) {
      this.pages = this.pages.filter((x) => x !== p)
      if (this.selected === p) this.selected = this.pages[0] || this.add('')
      throw e
    } finally {
      p.ctl.s.draftPending = false
      this.navigating = false
      this.mark()
    }
  }
  async closeTab(id: string, discard = false) {
    const p = this.page(id),
      i = this.pages.indexOf(p)
    if (p.ctl.busy || p.loading || id === this.running || this.queue.some((q) => q.tabId === id))
      throw Error('Zakończ pracę i usuń zadania tej karty z kolejki przed zamknięciem.')
    if (has(p.ctl.s.draft) && discard !== true) throw Error('Karta zawiera szkic. Potwierdź zamknięcie.')
    this.pages.splice(i, 1)
    const next = this.pages[Math.min(i, this.pages.length - 1)] || this.add(p.ctl.s.project)
    if (this.selected === p) {
      this.selected = next
      void this.ready(next).catch(() => {})
    }
    this.mark()
    await p.ctl.leave()
  }
  setDraft(id: string, d: Draft) {
    const s = this.page(id).ctl.s
    s.draft = this.assets.validate(id, d)
    this.mark()
  }
  clearDrafts() {
    for (const {
      ctl: { s },
    } of this.pages) {
      s.draft = this.def()
      s.draftRevision++
    }
    this.mark()
  }
  prefs(value: Prefs) {
    const g = this.global,
      prev = g.prefs
    g.prefs = validatePrefs(value)
    for (const p of this.pages) {
      const s = p.ctl.s
      s.prefs = g.prefs
      if (
        !has(s.draft) &&
        this.free(p) &&
        (prev.model !== g.prefs.model || prev.effort !== g.prefs.effort)
      ) {
        s.draft = this.def()
        s.draftRevision++
      }
    }
    this.mark()
  }
  private consume(s: State, d: Draft, old: Draft) {
    if (s.draft === old || sameDraft(s.draft, d)) {
      s.draft = { text: '', model: d.model, effort: d.effort }
      s.draftRevision++
    }
    this.mark()
  }
  async steer(
    expected: string,
    text: string,
    id: string,
    attachments: Attachment[] = [],
    preserveDraft = false,
  ) {
    const ctl = this.page(id).ctl,
      s = ctl.s,
      old = s.draft,
      d = { ...old, text, attachments }
    if (attachments.some((x) => x.kind === 'image') && !s.models.find((m) => m.name === s.model)?.images)
      throw Error('Model nie obsługuje obrazów.')
    if (s.draftPending) throw Error('Poczekaj na potwierdzenie poprzedniej wiadomości.')
    s.draftPending = true
    this.changed()
    try {
      await ctl.steer(expected, text, this.assets.input(id, s.project, d))
      if (!preserveDraft) this.consume(s, d, old)
    } finally {
      s.draftPending = false
      this.changed()
    }
  }
  async stop(id = this.running) {
    if (!id || id !== this.running) return
    if (this.queue.length) this.paused = 'Zatrzymano zadanie.'
    this.mark()
    await this.page(id).ctl.interrupt()
  }
  async send(id: string, raw: Draft, preserveDraft = false, beforeDispatch?: () => void) {
    if (this.running || this.global.action || (this.queue.length && !this.paused))
      throw Error('Zadanie jest już w toku. Dodaj wiadomość do kolejki.')
    const p = this.page(id),
      s = p.ctl.s,
      d = this.assets.validate(id, raw),
      old = s.draft
    await this.execute(p, d, undefined, beforeDispatch)
    if (!preserveDraft) this.consume(s, d, old)
  }
  enqueue(id: string, raw: Draft) {
    const s = this.page(id).ctl.s,
      d = this.assets.validate(id, raw)
    if (!folder(s.project) || !d.text.trim()) throw Error('Wybierz projekt i uzupełnij wiadomość.')
    if (this.queue.length >= 100) throw Error('Kolejka zawiera już 100 zadań.')
    this.queue.push({ id: randomUUID(), tabId: id, draft: d, created: Date.now() })
    this.consume(s, d, s.draft)
    if (!this.running && !this.paused) this.paused = 'Kolejka czeka na uruchomienie.'
    this.mark()
  }
  private schedule() {
    if (this.startTimer || this.quitting || this.paused || !this.queue.length) return
    this.startTimer = setTimeout(() => {
      this.startTimer = undefined
      if (this.quitting || this.paused || !this.queue.length || this.running || !this.hub.online) return
      const first = this.queue[0]
      if (first.uncertain) {
        this.paused = 'Sprawdź poprzednią próbę wysłania.'
        this.changed()
        return
      }
      void this.execute(this.page(first.tabId), first.draft, first).catch((e) => {
        this.paused = problem(e)
        this.mark()
      })
    }, 100)
  }
  private async execute(p: Page, d: Draft, job?: Queued, beforeDispatch?: () => void) {
    const ctl = p.ctl,
      s = ctl.s
    if (this.running || ctl.busy || this.quitting || !this.hub.online)
      throw Error('Nie można teraz rozpocząć zadania.')
    this.inflight = s.tabId
    this.savingJob = job?.id || ''
    this.changed()
    let dispatched = false
    const checkDispatch = () => {
      if (this.quitting) throw Error('Trwa zamykanie aplikacji.')
      if (job && this.paused) throw Error(this.paused)
      beforeDispatch?.()
    }
    try {
      if (p.pending) await this.ready(p)
      checkDispatch()
      const extra = this.assets.input(s.tabId, s.project, d)
      if (job) {
        job.uncertain = true
        this.mark()
        await this.checkpoint()
        checkDispatch()
      }
      await ctl.run('send', () =>
        ctl.send(d, extra, () => {
          // Opening a new thread can take time. Recheck after thread/start.
          checkDispatch()
          dispatched = true
        }),
      )
      p.title = s.sessions.find((t) => t.id === s.thread)?.name || clean(d.text, 100)
      if (job) this.queue = this.queue.filter((x) => x !== job)
      if (!s.active && s.turns.at(-1)?.status === 'completed') this.schedule()
    } catch (e) {
      if (this.queue.length) this.paused = problem(e)
      throw e
    } finally {
      if (job && !dispatched) job.uncertain = false
      this.inflight = ''
      this.savingJob = ''
      if (!this.queue.length) this.paused = ''
      this.mark()
    }
  }
  control(action: string, id = '', value = '') {
    const i = this.queue.findIndex((q) => q.id === id),
      job = this.queue[i]
    if (action === 'pause') this.paused = 'Wstrzymano ręcznie.'
    else if (this.savingJob) throw Error('Poczekaj na potwierdzenie wysyłki.')
    else if (action === 'clear') {
      this.queue = []
    } else if (action === 'resume' || action === 'retry') {
      if (!this.hub.online) throw Error('Połącz z CLI przed wznowieniem.')
      if (action === 'retry' && job) job.uncertain = false
      if (this.queue.some((x) => x.uncertain))
        throw Error('Sprawdź niepotwierdzone zadanie i usuń je lub potwierdź ponowienie.')
      this.paused = ''
      this.schedule()
    } else if (!job) throw Error('To zadanie nie znajduje się w kolejce.')
    else if (action === 'delete') this.queue.splice(i, 1)
    else if (action === 'move') {
      const to = Number(value)
      if (!Number.isInteger(to) || to < 0 || to >= this.queue.length) throw Error('Pozycja poza kolejką.')
      this.queue.splice(i, 1)
      this.queue.splice(to, 0, job)
    } else if (action === 'edit') {
      if (typeof value !== 'string' || !value.trim() || value.length > 100000)
        throw Error('Uzupełnij treść zadania.')
      job.draft.text = value
    } else throw Error('Nieznana operacja kolejki.')
    if (!this.queue.length) this.paused = ''
    this.mark()
  }
  async organize(action: string, id: string, name?: string) {
    const g = this.global
    if (action === 'favorite' && g.recent.includes(id)) {
      g.favorite = toggle(g.favorite, id)
      this.mark()
      return
    }
    if (
      !this.hub.online ||
      typeof id !== 'string' ||
      !id ||
      id.length > 128 ||
      !['pin', 'archive', 'unarchive', 'rename'].includes(action)
    )
      throw Error('Nieprawidłowa operacja na historii.')
    const rpc = this.hub.rpc!,
      target = this.pages.find((x) => (x.pending || x.ctl.s.thread) === id)
    const data = await rpc.call('thread/list', {
      includedThreadIds: [id],
      sourceKinds: sources,
      limit: 1,
      archived: action === 'unarchive',
    })
    const row = data.data?.find((x: Wire) => x.id === id && !x.parentThreadId && !x.ephemeral)
    if (!row) throw Error('Odśwież historię i spróbuj ponownie.')
    if (action === 'pin') {
      g.pinned = toggle(g.pinned, id)
      for (const p of this.pages) p.ctl.s.pinned = g.pinned
      this.mark()
      await this.current.list()
    } else if (action === 'rename') {
      if (typeof name !== 'string' || !name.trim() || name.length > 140)
        throw Error('Podaj nazwę do 140 znaków.')
      await rpc.call('thread/name/set', { threadId: id, name: name.trim() })
      if (target) target.title = name.trim()
      for (const p of this.pages) {
        const item = p.ctl.s.sessions.find((x) => x.id === id)
        if (item) item.name = name.trim()
      }
    } else {
      if (
        row.status?.type === 'active' ||
        (target &&
          (target.ctl.busy ||
            has(target.ctl.s.draft) ||
            this.queue.some((q) => q.tabId === target.ctl.s.tabId)))
      )
        throw Error('Najpierw zakończ pracę, zapisz szkic i opróżnij kolejkę tej karty.')
      await rpc.call('thread/' + action, { threadId: id })
      if (action === 'archive') {
        g.pinned = g.pinned.filter((x) => x !== id)
        for (const p of this.pages) p.ctl.s.pinned = g.pinned
        if (target) await this.closeTab(target.ctl.s.tabId)
      }
      await this.current.list()
    }
    this.mark()
  }
  async files(id: string, query: string) {
    const p = this.page(id),
      project = p.ctl.s.project
    if (!this.hub.online || !folder(project) || typeof query !== 'string' || query.length > 250) return []
    const result = await this.hub.rpc!.call('fuzzyFileSearch', {
      query,
      roots: [project],
      cancellationToken: null,
    })
    if (p.ctl.s.project !== project) return []
    const rows: Attachment[] = []
    for (const f of result.files || []) {
      if (f.match_type === 'directory') continue
      try {
        rows.push(this.assets.file(id, project, f.path))
      } catch {}
      if (rows.length >= 16) break
    }
    return rows
  }
  backup(): Saved {
    const pages = this.pages.map(({ ctl: { s }, title, pending }) => ({
      id: s.tabId,
      project: s.project,
      thread: pending || s.thread,
      title,
      draft: s.draft,
    }))
    const ids = new Set(
      [...pages, ...this.queue].flatMap((x) => x.draft.attachments?.map((a) => a.id) || []),
    )
    return {
      pages,
      current: this.current.s.tabId,
      queue: this.queue,
      assets: [...this.assets.entries.values()].filter((a) => ids.has(a.meta.id)),
    }
  }
  restore(config: Wire, saved?: Saved) {
    const g = this.global
    g.prefs = validatePrefs(config.prefs)
    const strings = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x && x.length < 32768).slice(0, 100) : []
    g.recent = strings(config.recent).filter(isAbsolute)
    g.pinned = strings(config.pinned)
    g.favorite = strings(config.favorite)
    this.pages = []
    this.queue = []
    this.paused = ''
    this.assets = new Attachments()
    if (saved && g.prefs.storeDrafts && saved.pages?.length) {
      for (const a of saved.assets) this.assets.entries.set(a.meta.id, a)
      for (const page of saved.pages) {
        const p = this.add(page.project)
        p.pending = page.thread
        p.title = page.title
        const s = p.ctl.s
        s.tabId = page.id
        s.draft = this.assets.validate(s.tabId, page.draft)
      }
      this.selected = this.pages.find((p) => p.ctl.s.tabId === saved.current) || this.pages[0]
      this.queue = saved.queue.map((q) => ({
        ...q,
        draft: this.assets.validate(this.page(q.tabId).ctl.s.tabId, q.draft),
      }))
      if (this.queue.length) this.paused = 'Po ponownym uruchomieniu sprawdź kolejkę i wznów ręcznie.'
    } else
      this.selected = this.add(
        g.recent.includes(config.project) && folder(config.project) ? config.project : '',
      )
  }
  async close() {
    this.quitting = true
    clearTimeout(this.startTimer)
    const active = this.pages.find((p) => p.ctl.s.active)
    if (active) await active.ctl.close()
    else await this.hub.close()
  }
}
