import { useLocale } from './locale.ts'
import { tr, locale, shortcut as shortcutKey, diagnostic } from '../i18n.ts'
import { memo, useCallback, useEffect, useRef, useState, useLayoutEffect, type RefObject } from 'react'
import {
  ArrowDown,
  AtSign,
  BookOpenText,
  ChevronUp,
  Download,
  FileText,
  ImagePlus,
  ListPlus,
  Search,
  X,
  ArrowUp,
  ArrowUpRight,
  CornerDownLeft,
  MessageSquarePlus,
  MessagesSquare,
  Maximize2,
  Minimize2,
  ChevronDown,
  Clock3,
  FileSearch,
  FolderOpen,
  History,
  LoaderCircle,
  ScanSearch,
  Square,
  TestTubeDiagonal,
} from 'lucide-react'
import type { State, Draft, Attachment } from '../shared.ts'
import { Modal, nameOf } from './format.tsx'
import { Transcript, markText, useMatches, type Match } from './transcript.tsx'
import { Sky } from './sky.tsx'
import { useInstallBlock } from './updates.tsx'
import { Selector } from './selector.tsx'
import { ChatSurface, previewEffect } from './effects.tsx'
import './chat.css'

const suggestions = () => [
  {
    icon: FileSearch,
    label: tr('Poznaj projekt'),
    hint: tr('Struktura i uruchomienie'),
    text: tr(
      'Przejrzyj strukturę projektu i krótko wyjaśnij, jak działa. Wskaż główne pliki i sposób uruchomienia. Na razie niczego nie zmieniaj.',
    ),
  },
  {
    icon: ScanSearch,
    label: tr('Znajdź błędy'),
    hint: tr('Przegląd kodu'),
    text: tr(
      'Przejrzyj ten projekt pod kątem błędów. Wskaż konkretne pliki, przykłady i propozycje poprawek. Zacznij od najważniejszych problemów.',
    ),
  },
  {
    icon: TestTubeDiagonal,
    label: tr('Dodaj testy'),
    hint: tr('Brakujące przypadki'),
    text: tr(
      'Sprawdź, jak w tym projekcie działają testy. Zaproponuj brakujący przypadek, dodaj dla niego test i uruchom odpowiedni zestaw.',
    ),
  },
]
function Welcome({
  project,
  pick,
  browse,
  canBrowse,
  template,
  disabled,
}: {
  project: string
  pick: () => void
  browse: () => void
  canBrowse: boolean
  template: (s: string) => void
  disabled: boolean
}) {
  return (
    <div className="welcome">
      <Sky />
      <h1>{project ? tr('Nad czym dziś pracujemy?') : tr('Otwórz projekt w Lunecie')}</h1>
      <p>
        {project
          ? tr('Wpisz zadanie poniżej lub zacznij od jednej z propozycji.')
          : tr('Wybierz folder lub wróć do rozmowy zapisanej w CLI.')}
      </p>
      {!project ? (
        <div className="start-actions">
          <button className="primary start" onClick={pick} disabled={disabled}>
            <FolderOpen size={17} /> {tr('Wybierz folder')}
          </button>
          <button
            className="secondary jump"
            title={tr('Rozmowy z CLI (Ctrl+K)')}
            onClick={browse}
            disabled={!canBrowse || disabled}
          >
            <MessagesSquare size={17} /> {tr('Wznów z CLI')}
          </button>
        </div>
      ) : (
        <div className="suggestions">
          {suggestions().map(({ label, hint, icon: Icon, text }) => (
            <button key={label} aria-label={label} onClick={() => template(text)} title={text}>
              <i>
                <Icon size={18} />
              </i>
              <ArrowUpRight size={15} />
              <b>{label}</b>
              <small>{hint}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
const Elapsed = memo(function Elapsed({ start }: { start: number }) {
  useLocale()
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className="elapsed">
      <Clock3 size={13} /> {Math.max(0, Math.floor((now - start) / 1000))} {tr('s')}
    </span>
  )
})
const effortLabel = (): Record<string, string> => ({
  none: tr('Brak'),
  minimal: tr('Minimalne'),
  low: tr('Niskie'),
  medium: tr('Średnie'),
  high: tr('Wysokie'),
  xhigh: tr('Bardzo wysokie'),
  max: tr('Maksymalne'),
  ultra: 'Ultra',
  persistent: 'Persistent',
})
type Menu = { kind: 'file' | 'template'; query: string; start?: number; end?: number }
const maxFiles = 6
const maxText = 100000
const api = window.luneta

export function Chat({
  s,
  sidebar,
  pick,
  onFocusMode,
  focused,
  browse,
  report,
  box,
}: {
  s: State
  sidebar: boolean
  pick: () => void
  onFocusMode: () => void
  focused: boolean
  browse: () => void
  report: (message: string) => void
  box: RefObject<HTMLTextAreaElement | null>
}) {
  const { tabId } = s
  const [draft, setDraft] = useState(s.draft)
  const latest = useRef(draft)
  const pendingCaret = useRef<{ draft: Draft; position: number } | null>(null)
  const revision = useRef(s.draftRevision)
  const { text, model, effort, attachments = [] } = draft
  const [submittedRevision, submit] = useState<number | null>(null)
  const submitting = !!s.draftPending || submittedRevision === s.draftRevision
  const [importing, setImporting] = useState(false)
  const unsaved =
    text !== s.draft.text ||
    model !== s.draft.model ||
    effort !== s.draft.effort ||
    attachments.length !== (s.draft.attachments?.length || 0) ||
    attachments.some((item, i) => item.id !== s.draft.attachments?.[i].id)
  useInstallBlock(
    importing || submitting
      ? tr('Poczekaj na zakończenie operacji w czacie.')
      : unsaved
        ? tr('Szkic nie został jeszcze zapisany. Sprawdź pole wiadomości.')
        : '',
  )
  const [dragging, setDragging] = useState(false)
  const mounted = useRef(true)
  const adding = useRef(false)
  const [find, setFind] = useState(false)
  const [query, setQuery] = useState('')
  const [position, seek] = useState<Match>()
  const searchBox = useRef<HTMLInputElement>(null)
  const [menu, showMenu] = useState<Menu | null>(null)
  const menuPanel = useRef<HTMLDivElement>(null)
  const [cursor, move] = useState(0)
  const [files, setFiles] = useState<Attachment[] | null>(null)
  const [lookupError, setLookupError] = useState('')
  const [pinned, pin] = useState(true)
  const [unread, setUnread] = useState(false)
  const previousLast = useRef(s.turns.at(-1))
  const ref = useRef<HTMLDivElement>(null)
  const posting = useRef(false)
  const [receipt, acknowledge] = useState('')
  const loadingPrevious = useRef<{ height: number; first: string } | null>(null)
  const [fetching, setFetching] = useState(false)
  const busy = !!(s.active || s.action || submitting)
  const blocked = submitting || importing || !!s.action || s.connection !== 'online'
  const other = !!s.runningTab && s.runningTab !== tabId
  const queueOnly = other || (!s.active && !!s.queue.length)
  const stale = !!text.trim() && (draft.target || '') !== s.active
  const active = s.turns.find((t) => t.id === s.active)
  const failed = s.turns.at(-1)?.status === 'failed' && !busy
  const status =
    s.connection === 'offline'
      ? tr('Rozłączono')
      : s.connection === 'connecting'
        ? tr('Łączenie…')
        : s.approvals.length
          ? tr('Czeka na Ciebie')
          : (
              {
                resume: tr('Wznawianie rozmowy'),
                stop: tr('Zatrzymywanie'),
                send: tr('Wysyłanie'),
                connect: tr('Łączenie'),
                older: tr('Pobieranie historii'),
              } as Record<string, string>
            )[s.action] ||
            (active
              ? tr('Pracuje')
              : failed
                ? tr('Błąd zadania')
                : other
                  ? tr('Inna karta pracuje')
                  : tr('Gotowy'))
  const mode =
    s.connection !== 'online'
      ? s.connection
      : s.approvals.length || failed
        ? 'attention'
        : busy
          ? 'busy'
          : 'online'
  const selected =
    s.models.find((x) => x.name === (model || s.model)) || s.models.find((x) => x.default) || s.models[0]
  const defaultModel = s.model || s.models.find((x) => x.default)?.name || tr('Model z profilu')
  const available = (name: string) => s.models.some((m) => m.name === name)
  const unknownModel = !!(model || s.model) && !available(model || s.model)
  const missingEffort = !!effort && !selected?.efforts.includes(effort)
  const invalidChoice = !s.active && s.connection === 'online' && (unknownModel || missingEffort)
  const assistant = /astra/i.test(s.model || selected?.name || '') ? 'Astra' : 'Codex'
  const descriptions: Record<string, string> = /astra/i.test(selected?.name || '')
    ? {
        ultra: tr(
          'Astra może automatycznie podzielić zadanie między agentów. Ich pracę zobaczysz w panelu Agenci.',
        ),
        persistent: tr('Astra kontynuuje pracę nad długimi zadaniami.'),
      }
    : {}
  const modelChoices = [
    {
      key: '',
      label: s.model && !available(s.model) ? defaultModel + ' ' + tr('· niedostępny') : defaultModel,
    },
    ...s.models.filter((x) => x.name !== defaultModel).map((x) => ({ key: x.name, label: x.name })),
    ...(model && model !== defaultModel && !available(model)
      ? [{ key: model, label: model + ' ' + tr('· niedostępny') }]
      : []),
  ]
  const inherited =
    (!model || defaultModel === model) && selected?.efforts.includes(s.effort) ? s.effort : ''
  const effectiveEffort = s.active ? s.fxStart?.effort || s.effort : effort || inherited
  const effortChoices = (selected?.efforts || []).map((level) => ({
    key: level === inherited ? '' : level,
    level,
    label: effortLabel()[level] || level,
    description: descriptions[level] || selected?.descriptions?.[level],
  }))
  if (!effortChoices.some((x) => x.key === ''))
    effortChoices.unshift({
      key: '',
      level: inherited,
      label: inherited ? effortLabel()[inherited] || inherited : tr('Z profilu'),
      description: descriptions[inherited] || selected?.descriptions?.[inherited],
    })
  if (missingEffort)
    effortChoices.push({
      key: effort,
      level: effort,
      label: (effortLabel()[effort] || effort) + ' ' + tr('· niedostępny'),
      description: tr('Wybierz inny poziom rozumowania.'),
    })
  const cannotImage = selected?.images === false
  const incompatible = cannotImage && attachments.some((a) => a.kind === 'image')
  const sendLabel = queueOnly ? tr('Dodaj do kolejki') : s.active ? tr('Dodaj wskazówkę') : tr('Wyślij')
  const shortcut = s.prefs.enter === 'ctrl' ? 'Ctrl + Enter' : 'Enter'
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pendingCaret.current = null
    }
  }, [])
  useLayoutEffect(() => {
    // A queue edit or explicit reset replaces the draft. Typing echoes never move the caret.
    if (s.draftRevision === revision.current) return
    revision.current = s.draftRevision
    pendingCaret.current = null
    latest.current = s.draft
    setDraft(s.draft)
    showMenu(null)
  }, [s.draftRevision, s.draft])
  useLayoutEffect(() => {
    // Apply a requested caret with its committed value, before the next input
    // event. A later animation frame could collapse the user's new selection.
    const caret = pendingCaret.current
    pendingCaret.current = null
    if (!caret || caret.draft !== draft || box.current?.value !== draft.text) return
    box.current.focus()
    box.current.setSelectionRange(caret.position, caret.position)
  }, [draft, box])
  function update(patch: Partial<Draft>, caret?: number) {
    if (submitting || posting.current || !mounted.current) return
    const prev = latest.current
    const next = { ...prev, ...patch }
    if (!next.text.trim()) next.target = ''
    else if (!prev.text.trim()) next.target = s.active
    latest.current = next
    pendingCaret.current = caret === undefined ? null : { draft: next, position: caret }
    setDraft(next)
    // Dispatch synchronously, including the last keystroke before switching tabs.
    void api
      .draft(tabId, next)
      .then((err) => {
        if (mounted.current && latest.current === next && err) report(err)
      })
      .catch(() => {
        if (mounted.current && latest.current === next)
          report(tr('Nie udało się zapisać szkicu. Skopiuj tekst przed zamknięciem karty.'))
      })
  }
  // Keep the transcript independent of edits while always inserting into the latest draft.
  const insert = useRef(template)
  useLayoutEffect(() => {
    insert.current = template
  })
  const reuse = useCallback((value: string) => insert.current(value), [])
  function template(value: string) {
    const { text } = latest.current
    const merged = text.trim() ? text + '\n' + value : value
    if (merged.length > maxText) return report(tr('Treść przekracza limit 100 000 znaków.'))
    update({ text: merged }, merged.length)
    showMenu(null)
  }
  function addAttachments(items: Attachment[], replace?: Menu) {
    if (!mounted.current || !items.length) return
    const next = [...(latest.current.attachments || [])]
    for (const item of items) {
      if (
        next.some(
          (a) => a.id === item.id || (a.kind === 'file' && item.kind === 'file' && a.name === item.name),
        )
      )
        continue
      if (next.length >= maxFiles) {
        report(tr('Maksymalnie 6 załączników w jednej wiadomości.'))
        break
      }
      next.push(item)
    }
    const { start, end } = replace || {}
    const value = latest.current.text
    const inline =
      start !== undefined && end !== undefined && value.slice(start, end) === '@' + replace?.query
    update(
      { attachments: next, text: inline ? value.slice(0, start) + value.slice(end) : value },
      inline ? start : undefined,
    )
    showMenu(null)
    if (!inline) box.current?.focus()
  }
  async function importImages(images?: File[]) {
    if (submitting || posting.current || adding.current) return
    if (!s.project) return report(tr('Najpierw otwórz projekt, aby dodać obraz.'))
    if (cannotImage) return report(tr('Wybrany model nie obsługuje obrazów.'))
    const slots = maxFiles - attachments.length
    if (slots <= 0 || (images && images.length > slots))
      return report(tr('Maksymalnie 6 załączników w jednej wiadomości.'))
    if (images?.some((file) => !file.type.startsWith('image/')))
      return report(tr('Przeciągnij obraz lub wybierz plik z projektu za pomocą @.'))
    if (images?.some((file) => file.size > 10 * 1024 * 1024))
      return report(tr('Każdy obraz może mieć do 10 MiB.'))
    const token = revision.current
    adding.current = true
    setImporting(true)
    showMenu(null)
    try {
      if (images) {
        for (const image of images) {
          const bytes = new Uint8Array(await image.arrayBuffer())
          if (!mounted.current || revision.current !== token) break
          const item = await api.pasteImage(tabId, bytes)
          if (!mounted.current || revision.current !== token) break
          addAttachments([item])
        }
      } else {
        const items = await api.pickImages(tabId)
        if (revision.current === token) addAttachments(items)
      }
    } catch (e) {
      if (mounted.current)
        report(
          e instanceof Error
            ? diagnostic(e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
            : tr('Nie udało się dodać obrazu.'),
        )
    } finally {
      adding.current = false
      if (mounted.current) setImporting(false)
    }
  }
  function displayMenu(next: Menu | null) {
    setFiles(null)
    setLookupError('')
    move(0)
    showMenu(next)
  }
  useEffect(() => {
    if (menu?.kind !== 'file') return
    let alive = true
    const timer = setTimeout(() => {
      void api
        .files(tabId, menu.query)
        .then((items) => {
          if (alive) setFiles(items)
        })
        .catch(() => {
          if (alive) setLookupError(tr('Nie udało się odczytać plików projektu.'))
        })
    }, 130)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [menu, tabId])
  const templates = [
    ...s.prefs.templates,
    ...suggestions().map(({ label, text }) => ({ name: label, text })),
  ].filter((t) =>
    t.name.toLocaleLowerCase(locale()).includes(menu?.query.toLocaleLowerCase(locale()) || ''),
  )
  const menuItems = menu?.kind === 'template' ? templates : files || []
  const choose = (index: number) => {
    const item = menuItems[index]
    if (!item || !menu) return
    if ('text' in item) template(item.text)
    else addAttachments([item], menu)
  }
  useLayoutEffect(() => {
    menuPanel.current?.querySelectorAll('[role=option]')[cursor]?.scrollIntoView({ block: 'nearest' })
  }, [cursor, menuItems.length])
  useEffect(() => {
    if (!menu) return
    const outside = (e: Event) => {
      const target = e.target as HTMLElement
      if (
        !menuPanel.current?.contains(target) &&
        !target.closest('[data-composer-menu]') &&
        !(menu.start !== undefined && target === box.current)
      )
        showMenu(null)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [menu])
  const { matches, hits } = useMatches(s.turns, find ? query : '')
  const index = position
    ? Math.max(
        0,
        matches.findIndex((m) => m.turn === position.turn && m.message === position.message),
      )
    : 0
  const match = matches[index]
  useEffect(() => {
    if (ref.current && matches.length)
      return markText(ref.current, query.trim().toLocaleLowerCase(locale()))
  }, [matches, query])
  function nextMatch(delta: number) {
    if (matches.length) seek(matches[(index + delta + matches.length) % matches.length])
  }
  async function loadOlder() {
    if (!ref.current || busy || fetching || !s.older || !s.turns.length) return
    if (find) {
      seek(match)
      searchBox.current?.focus({ preventScroll: true })
    }
    loadingPrevious.current = { height: ref.current.scrollHeight, first: s.turns[0].id }
    setFetching(true)
    const err = await api.older().catch(() => tr('Nie udało się wczytać starszych wiadomości.'))
    if (!mounted.current) return
    setFetching(false)
    if (err) {
      loadingPrevious.current = null
      report(err)
    }
  }
  function openFind() {
    showMenu(null)
    setFind(true)
    searchBox.current?.select()
  }
  function closeFind() {
    setFind(false)
    setQuery('')
    seek(undefined)
    box.current?.focus()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || !ref.current?.clientWidth) return
      if (e.ctrlKey && !e.altKey && shortcutKey(e) === 'f') {
        e.preventDefault()
        e.stopPropagation()
        openFind()
      } else if (e.key === 'Escape' && (menu || find) && !document.querySelector('.choice-pop')) {
        e.preventDefault()
        e.stopPropagation()
        if (menu) {
          showMenu(null)
          box.current?.focus()
        } else closeFind()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [find, menu])
  useEffect(() => {
    if (!receipt) return
    const timer = setTimeout(() => acknowledge(''), 3500)
    return () => clearTimeout(timer)
  }, [receipt])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !pinned || find || !s.prefs.follow) return
    const observer = new ResizeObserver(() => {
      if (el.clientHeight) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [pinned, find, s.prefs.follow])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const last = s.turns.at(-1)
    const before = previousLast.current
    previousLast.current = last
    const older = loadingPrevious.current
    if (older && (!s.older || older.first !== s.turns[0]?.id)) {
      loadingPrevious.current = null
      el.scrollTop += el.scrollHeight - older.height
      return
    }
    if (pinned && s.prefs.follow && !find) {
      el.scrollTop = el.scrollHeight
      return
    }
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) return
    if (pinned) pin(false)
    if (last && before && last !== before) {
      const next = last.messages.findLast((m) => m.who === 'agent' && m.text)
      const previous = before.messages.findLast((m) => m.who === 'agent' && m.text)
      if (next && (last.id !== before.id || next.id !== previous?.id || next.text !== previous.text))
        setUnread(true)
    }
  }, [s.turns, s.older, pinned, find, s.prefs.follow])
  const bottom = () => {
    pin(true)
    setUnread(false)
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (match) ref.current?.querySelector('[data-find="current"]')?.scrollIntoView({ block: 'center' })
  }, [query, match?.turn, match?.message])
  const send = async (explicit = false, queue = queueOnly) => {
    if (posting.current || adding.current || blocked || !text.trim() || incompatible || invalidChoice)
      return
    if (stale && !explicit) {
      report(
        s.active
          ? tr('Zadanie uległo zmianie. Wybierz wskazówkę lub dodaj wiadomość do kolejki.')
          : tr('Poprzednie zadanie już się zakończyło. Użyj przycisku „') +
              sendLabel +
              tr('”, aby rozpocząć nowe zadanie.'),
      )
      return
    }
    if (!s.project) {
      pick()
      return
    }
    posting.current = true
    submit(revision.current)
    showMenu(null)
    acknowledge('')
    report('')
    if (!queue) {
      setFind(false)
      bottom()
    }
    try {
      const err = queue
        ? await api.enqueue(tabId, { ...draft, target: '' })
        : s.active
          ? await api.steer(s.active, text, tabId, attachments)
          : await api.send({ ...draft, target: '' }, tabId)
      if (!mounted.current) return
      if (err) {
        submit(null)
        report(err)
      } else {
        // The main process clears the confirmed draft and advances its revision.
        // This also updates a composer remounted while the RPC was in flight.
        if (queue || s.active) acknowledge(queue ? tr('Dodano do kolejki') : tr('CLI przyjął wskazówkę'))
      }
    } catch {
      if (mounted.current) submit(null)
      if (mounted.current)
        report(tr('Nie udało się potwierdzić wysyłki. Sprawdź rozmowę przed ponowieniem.'))
    } finally {
      posting.current = false
      if (mounted.current) {
        box.current?.focus()
      }
    }
  }
  const [partial, confirmExport] = useState(false)
  async function exportChat() {
    confirmExport(false)
    try {
      const err = await api.exportChat(tabId)
      if (mounted.current && err) report(err)
    } catch {
      if (mounted.current) report(tr('Nie udało się zapisać rozmowy.'))
    }
  }
  return (
    <ChatSurface
      s={s}
      data-effort={effectiveEffort}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        setDragging(false)
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          void importImages(Array.from(e.dataTransfer.files))
        }
      }}
    >
      {dragging && (
        <div className="chat-drop">
          <ImagePlus size={32} /> {tr('Upuść obrazy, aby dodać je do szkicu')}
        </div>
      )}
      {partial && (
        <Modal title={tr('Wczytano tylko część rozmowy')} onClose={() => confirmExport(false)}>
          <div className="manage">
            <p>
              {tr('Starsze wiadomości nie trafią do pliku. Możesz wczytać kolejną część przed eksportem.')}
            </p>
            <button
              className="primary"
              disabled={busy || fetching}
              onClick={() => {
                confirmExport(false)
                void loadOlder()
              }}
            >
              {tr('Wczytaj starsze')}
            </button>
            <button className="secondary" onClick={exportChat}>
              {tr('Eksportuj wczytane')}
            </button>
            <button className="secondary" onClick={() => confirmExport(false)}>
              {tr('Anuluj')}
            </button>
          </div>
        </Modal>
      )}
      <div className="chat-head">
        {s.project &&
          (sidebar ? (
            <span className="project-name current-label" title={s.project}>
              <FolderOpen size={17} />
              <b>{nameOf(s.project)}</b>
            </span>
          ) : (
            <button
              className="project-name"
              title={s.project || tr('Wybierz folder')}
              disabled={s.connection === 'connecting'}
              onClick={pick}
            >
              <FolderOpen size={17} />
              <b>{nameOf(s.project) || tr('Wybierz folder')}</b>
              <ChevronDown size={14} />
            </button>
          ))}
        <span className={'agent ' + mode + (active && !s.approvals.length ? ' no-status' : '')}>
          <i />
          {status}
        </span>
        {!!s.turns.length && (
          <>
            <button
              className="icon"
              aria-label={tr('Szukaj w rozmowie')}
              title={tr('Szukaj w rozmowie (Ctrl + F)')}
              aria-pressed={find}
              onClick={find ? closeFind : openFind}
            >
              <Search size={16} />
            </button>
            <button
              className="icon"
              aria-label={tr('Eksportuj rozmowę do Markdown')}
              title={tr('Eksportuj wczytaną część rozmowy do Markdown')}
              onClick={() => (s.older ? confirmExport(true) : void exportChat())}
            >
              <Download size={16} />
            </button>
          </>
        )}
        <button
          className="icon focus-button"
          aria-pressed={focused}
          title={focused ? tr('Przywróć panele (Ctrl + .)') : tr('Tryb skupienia (Ctrl + .)')}
          aria-label={tr('Tryb skupienia')}
          onClick={onFocusMode}
        >
          {focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
      {find && (
        <div
          className="chat-find"
          role="search"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target === searchBox.current) {
              e.preventDefault()
              nextMatch(e.shiftKey ? -1 : 1)
            }
          }}
        >
          <Search size={15} />
          <input
            ref={searchBox}
            autoFocus
            aria-label={tr('Szukaj w rozmowie')}
            placeholder={tr('Szukaj we wczytanych wiadomościach…')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              seek(undefined)
            }}
          />
          {s.older && (
            <button
              className="find-older"
              title={tr('Wczytaj starsze wiadomości')}
              aria-label={tr('Wczytaj starsze wiadomości')}
              disabled={busy || fetching}
              onClick={loadOlder}
            >
              {fetching ? <LoaderCircle className="spin" size={15} /> : <History size={15} />}
              <span>{tr('Wczytaj starsze')}</span>
            </button>
          )}
          <span role="status">
            {matches.length ? index + 1 + ' / ' + matches.length : query.trim() ? tr('Brak wyników') : ''}
          </span>
          <button
            className="icon"
            title={tr('Poprzednia wiadomość (Shift + Enter)')}
            disabled={!matches.length}
            onClick={() => nextMatch(-1)}
          >
            <ChevronUp size={15} />
          </button>
          <button
            className="icon"
            title={tr('Następna wiadomość (Enter)')}
            disabled={!matches.length}
            onClick={() => nextMatch(1)}
          >
            <ChevronDown size={15} />
          </button>
          <button className="icon" title={tr('Zamknij wyszukiwanie (Esc)')} onClick={closeFind}>
            <X size={15} />
          </button>
        </div>
      )}
      <div
        className="chat-scroll scroll"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget
          const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 60
          pin(atEnd)
          if (atEnd) setUnread(false)
        }}
      >
        {s.turns.length === 0 ? (
          <Welcome
            project={s.project}
            pick={pick}
            template={template}
            disabled={busy}
            browse={browse}
            canBrowse={s.connection === 'online'}
          />
        ) : (
          <div className="transcript">
            {s.older && (
              <button className="secondary older" disabled={busy || fetching} onClick={loadOlder}>
                {tr('Wczytaj starsze wiadomości')}
              </button>
            )}
            <Transcript
              turns={s.turns}
              assistant={assistant}
              reuse={reuse}
              retryText={s.retryText}
              hits={hits}
              match={match}
            />
          </div>
        )}
      </div>
      <div
        className="composer-wrap"
        onKeyDown={(e) => {
          if (!menu || e.nativeEvent.isComposing || e.shiftKey || e.ctrlKey || e.metaKey) return
          if (
            ['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key) &&
            (e.target === box.current || e.target instanceof HTMLInputElement)
          ) {
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Enter') {
              if (!e.repeat) choose(cursor)
            } else if (menuItems.length)
              move((cursor + (e.key === 'ArrowUp' ? -1 : 1) + menuItems.length) % menuItems.length)
          }
        }}
      >
        {!pinned && s.turns.length > 0 && (
          <button
            className={unread ? 'down unread' : 'down icon'}
            title={tr('Na koniec rozmowy')}
            aria-label={unread ? tr('Nowa treść. Na koniec rozmowy') : tr('Na koniec rozmowy')}
            onClick={bottom}
          >
            <ArrowDown size={18} />
            {unread && tr('Nowa treść')}
          </button>
        )}
        {stale && (
          <div className="stale-note">
            {s.active
              ? tr('Zadanie się zmieniło. Kliknij przycisk wskazówki lub kolejki.')
              : tr('Zadanie zakończone. Kliknij „') + sendLabel + tr('”, aby rozpocząć nowe.')}
          </div>
        )}
        {invalidChoice ? (
          <div className="stale-note">
            {unknownModel
              ? tr('Model szkicu jest niedostępny. Wybierz inny model.')
              : tr('Wybierz poziom rozumowania dostępny w tym modelu.')}
          </div>
        ) : (
          incompatible && (
            <div className="stale-note">
              {tr('Wybrany model nie obsługuje obrazów. Usuń obraz lub zmień model.')}
            </div>
          )
        )}
        {receipt && !active && (
          <div className="queue-receipt" role="status">
            {receipt}
          </div>
        )}
        {menu && (
          <div className="composer-menu" ref={menuPanel}>
            <div className="composer-menu-head">
              {menu.kind === 'template' ? <BookOpenText size={16} /> : <AtSign size={16} />}
              {menu.start === undefined ? (
                <input
                  autoFocus
                  aria-label={
                    menu.kind === 'template' ? tr('Szukaj szablonów') : tr('Szukaj plików projektu')
                  }
                  value={menu.query}
                  placeholder={
                    menu.kind === 'template' ? tr('Szukaj szablonów…') : tr('Szukaj plików projektu…')
                  }
                  onChange={(e) => displayMenu({ ...menu, query: e.target.value })}
                />
              ) : (
                <span>{tr('Pliki projektu')}</span>
              )}
              <button
                className="icon"
                title={tr('Zamknij (Esc)')}
                onClick={() => {
                  showMenu(null)
                  box.current?.focus()
                }}
              >
                <X size={15} />
              </button>
            </div>
            <div
              className="composer-items scroll"
              role="listbox"
              aria-label={menu.kind === 'template' ? tr('Szablony') : tr('Pliki projektu')}
            >
              {menuItems.map((item, i) => (
                <button
                  role="option"
                  aria-selected={i === cursor}
                  key={i}
                  title={'text' in item ? item.text : item.name}
                  onPointerMove={() => move(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                >
                  {'text' in item ? <BookOpenText size={14} /> : <FileText size={14} />}
                  <span>{item.name}</span>
                  {i === cursor && <CornerDownLeft size={13} />}
                </button>
              ))}
            </div>
            {!menuItems.length && (
              <p role="status">
                {lookupError ||
                  (menu.kind === 'file' && !files ? tr('Szukam plików…') : tr('Brak wyników'))}
              </p>
            )}
          </div>
        )}
        <div className={'composer' + (active ? ' live' : '')}>
          {active && (
            <div className="runline">
              <span className="running">
                <i />
                <i />
                <i />
              </span>
              <span role="status">
                {receipt || (s.approvals.length ? tr('Czeka na decyzję') : assistant + ' ' + tr('pracuje'))}
              </span>
              <Elapsed key={active.id} start={active.start} />
              <button
                className="stop"
                aria-label={tr('Zatrzymaj')}
                title={tr('Zatrzymaj zadanie')}
                disabled={s.action === 'stop'}
                onClick={async () =>
                  report(await api.stop(tabId).catch(() => tr('Nie udało się zatrzymać zadania.')))
                }
              >
                <Square size={10} fill="currentColor" />
                <span>{tr('Zatrzymaj')}</span>
              </button>
            </div>
          )}
          {!!attachments.length && (
            <div className="draft-files scroll" aria-label={tr('Załączniki')}>
              {attachments.map((a) => (
                <span key={a.id} title={a.name}>
                  {a.kind === 'file' ? (
                    <FileText size={15} />
                  ) : a.preview ? (
                    <img src={a.preview} alt="" />
                  ) : (
                    <ImagePlus size={15} />
                  )}
                  <span>{a.name}</span>
                  <button
                    className="icon"
                    title={tr('Usuń załącznik') + ' ' + a.name}
                    disabled={submitting}
                    onClick={() => update({ attachments: attachments.filter((f) => f.id !== a.id) })}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={box}
            rows={2}
            placeholder={
              queueOnly
                ? tr('Opisz kolejne zadanie…')
                : active
                  ? tr('Dopisz wskazówkę do trwającego zadania…')
                  : s.project
                    ? assistant === 'Astra'
                      ? tr('Opisz zadanie dla Astry…')
                      : tr('Opisz zadanie…')
                    : tr('Co chcesz zrobić w projekcie?')
            }
            aria-label={tr('Wiadomość')}
            maxLength={maxText}
            value={text}
            readOnly={submitting}
            onPaste={(e) => {
              const images = Array.from(e.clipboardData.files).filter((file) =>
                file.type.startsWith('image/'),
              )
              if (!images.length) return
              e.preventDefault()
              void importImages(images)
            }}
            onClick={() => showMenu(null)}
            onChange={(e) => {
              const v = e.target.value
              update({ text: v })
              const end = e.target.selectionStart
              const mention = v.slice(0, end).match(/(?:^|\s)@([^@\s]*)$/u)
              if (mention && s.project && attachments.length < maxFiles)
                displayMenu({ kind: 'file', query: mention[1], start: end - 1 - mention[1].length, end })
              else showMenu(null)
            }}
            onKeyDown={(e) => {
              if (menu && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(e.key)) showMenu(null)
              if (menu || e.nativeEvent.isComposing) return
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.altKey &&
                (s.prefs.enter === 'enter' || e.ctrlKey || e.metaKey)
              ) {
                e.preventDefault()
                if (!e.repeat) void send()
              }
            }}
          />
          <div className="compose-controls">
            <button
              data-composer-menu
              className="icon"
              aria-label={tr('Szablony')}
              title={tr('Szablony wiadomości')}
              disabled={submitting}
              aria-expanded={menu?.kind === 'template'}
              onClick={() =>
                displayMenu(menu?.kind === 'template' ? null : { kind: 'template', query: '' })
              }
            >
              <BookOpenText size={16} />
            </button>
            <button
              data-composer-menu
              className="icon"
              aria-label={tr('Dodaj plik z projektu')}
              title={s.project ? tr('Dodaj plik z projektu (@)') : tr('Najpierw wybierz folder')}
              disabled={!s.project || submitting || importing || attachments.length >= maxFiles}
              aria-expanded={menu?.kind === 'file'}
              onClick={() => displayMenu(menu?.kind === 'file' ? null : { kind: 'file', query: '' })}
            >
              <AtSign size={16} />
            </button>
            <button
              className="icon"
              aria-label={tr('Dodaj obraz')}
              title={
                cannotImage
                  ? tr('Model nie obsługuje obrazów')
                  : !s.project
                    ? tr('Najpierw wybierz folder')
                    : tr('Dodaj obraz, wklej lub przeciągnij (do 10 MiB)')
              }
              disabled={
                !s.project || cannotImage || submitting || importing || attachments.length >= maxFiles
              }
              onClick={() => void importImages()}
            >
              {importing ? <LoaderCircle size={16} className="spin" /> : <ImagePlus size={17} />}
            </button>
            <Selector
              label={tr('Model')}
              kind="model"
              items={modelChoices}
              value={model === defaultModel ? '' : model}
              change={(v) => update({ model: v, effort: '' })}
              disabled={busy || !s.models.length}
            />
            <Selector
              label={tr('Poziom rozumowania')}
              kind="effort"
              items={effortChoices}
              value={effort === inherited ? '' : effort}
              change={(v) => {
                update({ effort: v })
                const level = v || inherited
                if (s.prefs.fx.preview && ['ultra', 'persistent'].includes(level)) previewEffect(level)
              }}
              disabled={busy || (!selected?.efforts.length && !missingEffort)}
            />
            {s.active && (
              <button
                className="enqueue"
                title={tr('Dodaj jako osobne zadanie do kolejki')}
                aria-label={tr('Dodaj do kolejki')}
                disabled={!text.trim() || blocked || incompatible}
                onClick={() => void send(true, true)}
              >
                <ListPlus size={17} />
                <span>{tr('Do kolejki')}</span>
              </button>
            )}
            <button
              className="send"
              title={!s.project ? tr('Najpierw wybierz folder') : sendLabel + ' (' + shortcut + ')'}
              aria-label={sendLabel}
              onClick={() => void send(true)}
              disabled={!text.trim() || blocked || incompatible || invalidChoice}
            >
              <span>{sendLabel}</span>
              {submitting ? (
                <LoaderCircle className="spin" size={17} />
              ) : queueOnly ? (
                <ListPlus size={18} />
              ) : s.active ? (
                <MessageSquarePlus size={17} />
              ) : (
                <ArrowUp size={18} />
              )}
            </button>
          </div>
        </div>
        <div className="hints">
          <span>
            <kbd>
              <CornerDownLeft size={11} /> {shortcut}
            </kbd>{' '}
            {sendLabel.toLocaleLowerCase(locale())}
          </span>
          <span>
            <kbd>{s.prefs.enter === 'ctrl' ? 'Enter' : 'Shift + Enter'}</kbd> {tr('nowy wiersz')}
          </span>
        </div>
      </div>
    </ChatSurface>
  )
}
