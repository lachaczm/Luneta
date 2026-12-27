import { useEffect, useMemo, useRef, useState, useLayoutEffect, Fragment, type RefObject } from 'react'
import {
  ArrowDown,
  AtSign,
  BookOpenText,
  ChevronUp,
  Download,
  FileText,
  ImagePlus,
  ListPlus,
  PencilLine,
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
  CircleAlert,
  Clock3,
  FileSearch,
  FolderOpen,
  LoaderCircle,
  RefreshCcw,
  ScanSearch,
  Square,
  TestTubeDiagonal,
  UserRound,
} from 'lucide-react'
import type { State, Msg, Draft, Attachment } from '../shared.ts'
import { Prose, CopyButton, nameOf, time } from './format.tsx'
import { Sky } from './sky.tsx'
import { useInstallBlock } from './updates.tsx'
import { Selector } from './selector.tsx'
import { Effects, previewEffect } from './effects.tsx'
import './chat.css'

const suggestions = [
  {
    icon: FileSearch,
    label: 'Poznaj projekt',
    hint: 'Struktura i uruchomienie',
    text: 'Przejrzyj strukturę projektu i krótko wyjaśnij, jak działa. Wskaż główne pliki i sposób uruchomienia. Na razie niczego nie zmieniaj.',
  },
  {
    icon: ScanSearch,
    label: 'Znajdź błędy',
    hint: 'Przegląd kodu',
    text: 'Przejrzyj ten projekt pod kątem błędów. Wskaż konkretne pliki, przykłady i propozycje poprawek. Zacznij od najważniejszych problemów.',
  },
  {
    icon: TestTubeDiagonal,
    label: 'Dodaj testy',
    hint: 'Brakujące przypadki',
    text: 'Sprawdź, jak w tym projekcie działają testy. Zaproponuj brakujący przypadek, dodaj dla niego test i uruchom odpowiedni zestaw.',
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
      <h1>{project ? 'Nad czym dziś pracujemy?' : 'Otwórz projekt w Lunecie'}</h1>
      <p>
        {project
          ? 'Wpisz zadanie poniżej lub zacznij od jednej z propozycji.'
          : 'Wybierz folder lub wróć do rozmowy zapisanej w CLI.'}
      </p>
      {!project ? (
        <div className="start-actions">
          <button className="primary start" onClick={pick} disabled={disabled}>
            <FolderOpen size={17} /> Wybierz folder
          </button>
          <button
            className="secondary jump"
            title="Rozmowy z CLI (Ctrl+K)"
            onClick={browse}
            disabled={!canBrowse || disabled}
          >
            <MessagesSquare size={17} /> Wznów z CLI
          </button>
        </div>
      ) : (
        <div className="suggestions">
          {suggestions.map(({ label, hint, icon: Icon, text }) => (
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
function Message({
  msg,
  assistant,
  reuse,
  hit,
}: {
  msg: Msg
  assistant: string
  reuse: (text: string) => void
  hit?: 'current' | 'match'
}) {
  const user = msg.who === 'user'
  return (
    <article
      data-find={hit}
      className={'message ' + (user ? 'mine' : 'theirs') + (msg.steer ? ' guidance' : '')}
    >
      <header>
        {user ? (
          <span className="avatar">
            <UserRound size={14} />
          </span>
        ) : (
          <img src="./icon.png" alt="" />
        )}
        <b>{user ? 'Ty' : assistant}</b>
        {msg.steer && (
          <span className="sent-note" title="CLI przyjął dodatkową informację w tym zadaniu">
            <MessageSquarePlus size={13} /> Wskazówka
          </span>
        )}
        {!user && msg.phase && (
          <span className={'phase ' + msg.phase}>
            {msg.phase === 'commentary'
              ? 'Postęp'
              : msg.phase === 'partial_answer'
                ? 'Częściowa odpowiedź'
                : msg.phase === 'final_answer'
                  ? 'Odpowiedź'
                  : ''}
          </span>
        )}
        <time>{time(msg.at)}</time>
        {user && !!msg.text.trim() && (
          <button
            className="icon"
            title="Użyj ponownie jako szkicu"
            aria-label="Użyj ponownie jako szkicu"
            onClick={() => reuse(msg.text)}
          >
            <PencilLine size={14} />
          </button>
        )}
        {!msg.live && <CopyButton text={msg.text} label="Kopiuj wiadomość" />}
      </header>
      {user ? (
        <>
          {!!msg.text.trim() && <div className="user-text">{msg.text}</div>}
          {!!msg.attachments?.length && (
            <div className="message-files">
              {msg.attachments.map((file, i) => (
                <span title={file.name} key={i}>
                  {file.kind === 'image' ? <ImagePlus size={13} /> : <FileText size={13} />}
                  <span>{file.name}</span>
                </span>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <Prose text={msg.text} />
          {msg.live && <span className="caret" />}
        </>
      )}
    </article>
  )
}
const effortLabel: Record<string, string> = {
  none: 'Brak',
  minimal: 'Minimalne',
  low: 'Niskie',
  medium: 'Średnie',
  high: 'Wysokie',
  xhigh: 'Bardzo wysokie',
  max: 'Maksymalne',
  ultra: 'Ultra',
  persistent: 'Persistent',
}
type Menu = { kind: 'file' | 'template'; query: string; start?: number; end?: number }
const maxFiles = 6
const maxText = 100000
const api = window.luneta
// Highlight rendered text without rewriting Markdown or syntax spans.
function markText(root: HTMLElement, query: string) {
  if (!query || !CSS.highlights) return
  const ranges = new Highlight()
  for (const body of root.querySelectorAll('[data-find] :is(.user-text,.prose,.message-files)')) {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node && ranges.size < 1000; node = walker.nextNode()) {
      const source = node.textContent || ''
      const lowered = source.toLocaleLowerCase('pl')
      if (source.length !== lowered.length) continue
      for (
        let at = lowered.indexOf(query);
        at >= 0 && ranges.size < 1000;
        at = lowered.indexOf(query, at + query.length)
      ) {
        const range = new Range()
        range.setStart(node, at)
        range.setEnd(node, at + query.length)
        ranges.add(range)
      }
    }
  }
  CSS.highlights.set('chat-search', ranges)
  return () => {
    CSS.highlights.delete('chat-search')
  }
}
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
      ? 'Poczekaj na zakończenie operacji w czacie.'
      : unsaved
        ? 'Szkic nie został jeszcze zapisany. Sprawdź pole wiadomości.'
        : '',
  )
  const [dragging, setDragging] = useState(false)
  const mounted = useRef(true)
  const adding = useRef(false)
  const [find, setFind] = useState(false)
  const [query, setQuery] = useState('')
  const [position, seek] = useState(0)
  const searchBox = useRef<HTMLInputElement>(null)
  const [menu, showMenu] = useState<Menu | null>(null)
  const menuPanel = useRef<HTMLDivElement>(null)
  const [cursor, move] = useState(0)
  const [files, setFiles] = useState<Attachment[] | null>(null)
  const [lookupError, setLookupError] = useState('')
  const [pinned, pin] = useState(true)
  const [now, tick] = useState(Date.now())
  const ref = useRef<HTMLDivElement>(null)
  const posting = useRef(false)
  const [receipt, acknowledge] = useState('')
  const loadingPrevious = useRef(0)
  const busy = !!(s.active || s.action || submitting)
  const blocked = submitting || importing || !!s.action || s.connection !== 'online'
  const other = !!s.runningTab && s.runningTab !== tabId
  const queueOnly = other || (!s.active && !!s.queue.length)
  const stale = !!text.trim() && (draft.target || '') !== s.active
  const active = s.turns.find((t) => t.id === s.active)
  const failed = s.turns.at(-1)?.status === 'failed' && !busy
  const status =
    s.connection === 'offline'
      ? 'Rozłączono'
      : s.connection === 'connecting'
        ? 'Łączenie…'
        : s.approvals.length
          ? 'Czeka na Ciebie'
          : s.action ||
            (active ? 'Pracuje' : failed ? 'Błąd zadania' : other ? 'Inna karta pracuje' : 'Gotowy')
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
  const defaultModel = s.model || s.models.find((x) => x.default)?.name || 'Model z profilu'
  const available = (name: string) => s.models.some((m) => m.name === name)
  const unknownModel = !!(model || s.model) && !available(model || s.model)
  const missingEffort = !!effort && !selected?.efforts.includes(effort)
  const invalidChoice = !s.active && s.connection === 'online' && (unknownModel || missingEffort)
  const assistant = /astra/i.test(s.model || selected?.name || '') ? 'Astra' : 'Codex'
  const descriptions: Record<string, string> = /astra/i.test(selected?.name || '')
    ? {
        ultra:
          'Astra może automatycznie podzielić zadanie między agentów. Ich pracę zobaczysz w panelu Agenci.',
        persistent: 'Astra kontynuuje pracę nad długimi zadaniami.',
      }
    : {}
  const modelChoices = [
    { key: '', label: s.model && !available(s.model) ? defaultModel + ' · niedostępny' : defaultModel },
    ...s.models.filter((x) => x.name !== defaultModel).map((x) => ({ key: x.name, label: x.name })),
    ...(model && model !== defaultModel && !available(model)
      ? [{ key: model, label: model + ' · niedostępny' }]
      : []),
  ]
  const inherited =
    (!model || defaultModel === model) && selected?.efforts.includes(s.effort) ? s.effort : ''
  const effectiveEffort = s.active ? s.fxStart?.effort || s.effort : effort || inherited
  const effortChoices = (selected?.efforts || []).map((level) => ({
    key: level === inherited ? '' : level,
    level,
    label: effortLabel[level] || level,
    description: descriptions[level] || selected?.descriptions?.[level],
  }))
  if (!effortChoices.some((x) => x.key === ''))
    effortChoices.unshift({
      key: '',
      level: inherited,
      label: inherited ? effortLabel[inherited] || inherited : 'Z profilu',
      description: descriptions[inherited] || selected?.descriptions?.[inherited],
    })
  if (missingEffort)
    effortChoices.push({
      key: effort,
      level: effort,
      label: (effortLabel[effort] || effort) + ' · niedostępny',
      description: 'Wybierz inny poziom rozumowania.',
    })
  const cannotImage = selected?.images === false
  const incompatible = cannotImage && attachments.some((a) => a.kind === 'image')
  const sendLabel = queueOnly ? 'Dodaj do kolejki' : s.active ? 'Dodaj wskazówkę' : 'Wyślij'
  const shortcut = s.prefs.enter === 'ctrl' ? 'Ctrl + Enter' : 'Enter'
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useLayoutEffect(() => {
    // A queue edit or explicit reset replaces the draft. Typing echoes never move the caret.
    if (s.draftRevision === revision.current) return
    revision.current = s.draftRevision
    latest.current = s.draft
    setDraft(s.draft)
    showMenu(null)
  }, [s.draftRevision, s.draft])
  function update(patch: Partial<Draft>) {
    if (submitting || posting.current || !mounted.current) return
    const prev = latest.current
    const next = { ...prev, ...patch }
    if (!next.text.trim()) next.target = ''
    else if (!prev.text.trim()) next.target = s.active
    latest.current = next
    setDraft(next)
    // Dispatch synchronously, including the last keystroke before switching tabs.
    void api
      .draft(tabId, next)
      .then((err) => {
        if (mounted.current && latest.current === next && err) report(err)
      })
      .catch(() => {
        if (mounted.current && latest.current === next)
          report('Nie udało się zapisać szkicu. Skopiuj tekst przed zamknięciem karty.')
      })
  }
  function template(value: string) {
    const merged = text.trim() ? text + '\n' + value : value
    if (merged.length > maxText) return report('Treść przekracza limit 100 000 znaków.')
    update({ text: merged })
    showMenu(null)
    box.current?.focus()
    requestAnimationFrame(() => {
      if (mounted.current) box.current?.setSelectionRange(merged.length, merged.length)
    })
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
        report('Maksymalnie 6 załączników w jednej wiadomości.')
        break
      }
      next.push(item)
    }
    const { start, end } = replace || {}
    const value = latest.current.text
    const inline =
      start !== undefined && end !== undefined && value.slice(start, end) === '@' + replace?.query
    update({ attachments: next, text: inline ? value.slice(0, start) + value.slice(end) : value })
    showMenu(null)
    box.current?.focus()
    if (inline)
      requestAnimationFrame(() => {
        if (mounted.current) box.current?.setSelectionRange(start, start)
      })
  }
  async function importImages(images?: File[]) {
    if (submitting || posting.current || adding.current) return
    if (!s.project) return report('Najpierw otwórz projekt, aby dodać obraz.')
    if (cannotImage) return report('Wybrany model nie obsługuje obrazów.')
    const slots = maxFiles - attachments.length
    if (slots <= 0 || (images && images.length > slots))
      return report('Maksymalnie 6 załączników w jednej wiadomości.')
    if (images?.some((file) => !file.type.startsWith('image/')))
      return report('Przeciągnij obraz lub wybierz plik z projektu za pomocą @.')
    if (images?.some((file) => file.size > 10 * 1024 * 1024))
      return report('Każdy obraz może mieć do 10 MiB.')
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
      if (mounted.current) report(e instanceof Error ? e.message : 'Nie udało się dodać obrazu.')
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
          if (alive) setLookupError('Nie udało się odczytać plików projektu.')
        })
    }, 130)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [menu, tabId])
  const templates = [
    ...s.prefs.templates,
    ...suggestions.map(({ label, text }) => ({ name: label, text })),
  ].filter((t) => t.name.toLocaleLowerCase('pl').includes(menu?.query.toLocaleLowerCase('pl') || ''))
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
  const matches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('pl')
    if (!find || !term) return []
    return s.turns.flatMap((t) =>
      t.messages.filter(
        (m) =>
          m.text.toLocaleLowerCase('pl').includes(term) ||
          m.attachments?.some((a) => a.name.toLocaleLowerCase('pl').includes(term)),
      ),
    )
  }, [find, query, s.turns])
  const index = Math.min(position, Math.max(matches.length - 1, 0))
  const match = matches[index]
  const hits = new Set(matches)
  useEffect(() => {
    if (ref.current && matches.length) return markText(ref.current, query.trim().toLocaleLowerCase('pl'))
  }, [matches, query])
  function nextMatch(delta: number) {
    if (matches.length) seek((index + delta + matches.length) % matches.length)
  }
  function openFind() {
    showMenu(null)
    setFind(true)
    searchBox.current?.select()
  }
  function closeFind() {
    setFind(false)
    setQuery('')
    seek(0)
    box.current?.focus()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || !ref.current?.clientWidth) return
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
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
  useEffect(() => {
    if (!s.active) return
    tick(Date.now())
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [s.active])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => {
      if (!el.clientWidth) return
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, Math.min(window.innerHeight * 0.23, 185)) + 'px'
    }
    fit()
    // Measure again on pane and window resize, without observing the textarea's own height.
    const observer = new ResizeObserver(fit)
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement)
    return () => observer.disconnect()
  }, [text])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !pinned || find || !s.prefs.follow) return
    const observer = new ResizeObserver(() => {
      if (!loadingPrevious.current && el.clientHeight) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [pinned, find, s.prefs.follow])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (loadingPrevious.current) {
      if (s.action) return
      el.scrollTop += el.scrollHeight - loadingPrevious.current
      loadingPrevious.current = 0
    } else if (pinned && s.prefs.follow && !find) el.scrollTop = el.scrollHeight
    else if (!s.prefs.follow && el.scrollHeight - el.scrollTop - el.clientHeight > 60) pin(false)
  }, [s.turns, s.action, pinned, find, s.prefs.follow])
  const bottom = () => {
    pin(true)
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (match) ref.current?.querySelector('[data-find="current"]')?.scrollIntoView({ block: 'center' })
  }, [query, match?.id, index])
  const send = async (explicit = false, queue = queueOnly) => {
    if (posting.current || adding.current || blocked || !text.trim() || incompatible || invalidChoice)
      return
    if (stale && !explicit) {
      report(
        s.active
          ? 'Zadanie uległo zmianie. Wybierz wskazówkę lub dodaj wiadomość do kolejki.'
          : 'Poprzednie zadanie już się zakończyło. Użyj przycisku „' +
              sendLabel +
              '”, aby rozpocząć nowe zadanie.',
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
        if (queue || s.active) acknowledge(queue ? 'Dodano do kolejki' : 'CLI przyjął wskazówkę')
      }
    } catch {
      if (mounted.current) submit(null)
      if (mounted.current) report('Nie udało się potwierdzić wysyłki. Sprawdź rozmowę przed ponowieniem.')
    } finally {
      posting.current = false
      if (mounted.current) {
        box.current?.focus()
      }
    }
  }
  async function exportChat() {
    try {
      const err = await api.exportChat(tabId)
      if (mounted.current && err) report(err)
    } catch {
      if (mounted.current) report('Nie udało się zapisać rozmowy.')
    }
  }
  return (
    <main
      className="chat"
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
      <Effects s={s} />
      {dragging && (
        <div className="chat-drop">
          <ImagePlus size={32} /> Upuść obrazy, aby dodać je do szkicu
        </div>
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
              title={s.project || 'Wybierz folder'}
              disabled={s.connection === 'connecting'}
              onClick={pick}
            >
              <FolderOpen size={17} />
              <b>{nameOf(s.project) || 'Wybierz folder'}</b>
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
              aria-label="Szukaj w rozmowie"
              title="Szukaj w rozmowie (Ctrl + F)"
              aria-pressed={find}
              onClick={find ? closeFind : openFind}
            >
              <Search size={16} />
            </button>
            <button
              className="icon"
              aria-label="Eksportuj rozmowę do Markdown"
              title="Eksportuj wczytaną część rozmowy do Markdown"
              onClick={exportChat}
            >
              <Download size={16} />
            </button>
          </>
        )}
        <button
          className="icon focus-button"
          aria-pressed={focused}
          title={focused ? 'Przywróć panele (Ctrl + .)' : 'Tryb skupienia (Ctrl + .)'}
          aria-label="Tryb skupienia"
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
            aria-label="Szukaj w rozmowie"
            placeholder="Szukaj we wczytanych wiadomościach…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              seek(0)
            }}
          />
          <span role="status">
            {matches.length ? index + 1 + ' / ' + matches.length : query.trim() ? 'Brak wyników' : ''}
          </span>
          <button
            className="icon"
            title="Poprzednia wiadomość (Shift + Enter)"
            disabled={!matches.length}
            onClick={() => nextMatch(-1)}
          >
            <ChevronUp size={15} />
          </button>
          <button
            className="icon"
            title="Następna wiadomość (Enter)"
            disabled={!matches.length}
            onClick={() => nextMatch(1)}
          >
            <ChevronDown size={15} />
          </button>
          <button className="icon" title="Zamknij wyszukiwanie (Esc)" onClick={closeFind}>
            <X size={15} />
          </button>
        </div>
      )}
      <div
        className="chat-scroll scroll"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget
          pin(el.scrollHeight - el.scrollTop - el.clientHeight < 60)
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
              <button
                className="secondary older"
                disabled={busy}
                onClick={async () => {
                  loadingPrevious.current = ref.current?.scrollHeight || 0
                  const err = await api.older().catch(() => 'Nie udało się wczytać starszych wiadomości.')
                  if (!mounted.current) return
                  if (err) {
                    loadingPrevious.current = 0
                    report(err)
                  }
                }}
              >
                Wczytaj starsze wiadomości
              </button>
            )}
            {s.turns.map((t, index) => (
              <Fragment key={t.id}>
                {index > 0 && <div className="turn-sep" />}
                {t.messages
                  .filter((m) => m.text.trim() || m.attachments?.length)
                  .map((m) => (
                    <Message
                      key={m.id}
                      msg={m}
                      assistant={assistant}
                      reuse={template}
                      hit={m === match ? 'current' : hits.has(m) ? 'match' : undefined}
                    />
                  ))}

                {t.status === 'interrupted' && (
                  <div className="working">
                    <Square size={12} />
                    Zadanie zatrzymane
                  </div>
                )}
                {t.status === 'disconnected' && (
                  <div className="working">
                    <CircleAlert size={14} />
                    Utracono połączenie w trakcie zadania
                  </div>
                )}
                {t.error && (
                  <div className="turn-error">
                    <CircleAlert size={16} />
                    <span>{t.error}</span>
                  </div>
                )}
                {['failed', 'disconnected'].includes(t.status) &&
                  index === s.turns.length - 1 &&
                  s.retryText && (
                    <button className="secondary retry" onClick={() => template(s.retryText)}>
                      <RefreshCcw size={14} />
                      Przywróć treść do ponowienia
                    </button>
                  )}
              </Fragment>
            ))}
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
          <button className="down icon" title="Na koniec rozmowy" onClick={bottom}>
            <ArrowDown size={18} />
          </button>
        )}
        {stale && (
          <div className="stale-note">
            {s.active
              ? 'Zadanie się zmieniło. Kliknij przycisk wskazówki lub kolejki.'
              : 'Zadanie zakończone. Kliknij „' + sendLabel + '”, aby rozpocząć nowe.'}
          </div>
        )}
        {invalidChoice ? (
          <div className="stale-note">
            {unknownModel
              ? 'Model szkicu jest niedostępny. Wybierz inny model.'
              : 'Wybierz poziom rozumowania dostępny w tym modelu.'}
          </div>
        ) : (
          incompatible && (
            <div className="stale-note">
              Wybrany model nie obsługuje obrazów. Usuń obraz lub zmień model.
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
                  aria-label={menu.kind === 'template' ? 'Szukaj szablonów' : 'Szukaj plików projektu'}
                  value={menu.query}
                  placeholder={menu.kind === 'template' ? 'Szukaj szablonów…' : 'Szukaj plików projektu…'}
                  onChange={(e) => displayMenu({ ...menu, query: e.target.value })}
                />
              ) : (
                <span>Pliki projektu</span>
              )}
              <button
                className="icon"
                title="Zamknij (Esc)"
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
              aria-label={menu.kind === 'template' ? 'Szablony' : 'Pliki projektu'}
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
                {lookupError || (menu.kind === 'file' && !files ? 'Szukam plików…' : 'Brak wyników')}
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
                {receipt || (s.approvals.length ? 'Czeka na decyzję' : assistant + ' pracuje')}
              </span>
              <span className="elapsed">
                <Clock3 size={13} /> {Math.max(0, Math.floor((now - active.start) / 1000))} s
              </span>
              <button
                className="stop"
                aria-label="Zatrzymaj"
                title="Zatrzymaj zadanie"
                disabled={s.action === 'Zatrzymywanie'}
                onClick={async () =>
                  report(await api.stop(tabId).catch(() => 'Nie udało się zatrzymać zadania.'))
                }
              >
                <Square size={10} fill="currentColor" />
                <span>Zatrzymaj</span>
              </button>
            </div>
          )}
          {!!attachments.length && (
            <div className="draft-files scroll" aria-label="Załączniki">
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
                    title={'Usuń załącznik ' + a.name}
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
                ? 'Opisz kolejne zadanie…'
                : active
                  ? 'Dopisz wskazówkę do trwającego zadania…'
                  : s.project
                    ? assistant === 'Astra'
                      ? 'Opisz zadanie dla Astry…'
                      : 'Opisz zadanie…'
                    : 'Co chcesz zrobić w projekcie?'
            }
            aria-label="Wiadomość"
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
              aria-label="Szablony"
              title="Szablony wiadomości"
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
              aria-label="Dodaj plik z projektu"
              title={s.project ? 'Dodaj plik z projektu (@)' : 'Najpierw wybierz folder'}
              disabled={!s.project || submitting || importing || attachments.length >= maxFiles}
              aria-expanded={menu?.kind === 'file'}
              onClick={() => displayMenu(menu?.kind === 'file' ? null : { kind: 'file', query: '' })}
            >
              <AtSign size={16} />
            </button>
            <button
              className="icon"
              aria-label="Dodaj obraz"
              title={
                cannotImage
                  ? 'Model nie obsługuje obrazów'
                  : !s.project
                    ? 'Najpierw wybierz folder'
                    : 'Dodaj obraz, wklej lub przeciągnij (do 10 MiB)'
              }
              disabled={
                !s.project || cannotImage || submitting || importing || attachments.length >= maxFiles
              }
              onClick={() => void importImages()}
            >
              {importing ? <LoaderCircle size={16} className="spin" /> : <ImagePlus size={17} />}
            </button>
            <Selector
              label="Model"
              kind="model"
              items={modelChoices}
              value={model === defaultModel ? '' : model}
              change={(v) => update({ model: v, effort: '' })}
              disabled={busy || !s.models.length}
            />
            <Selector
              label="Poziom rozumowania"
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
                title="Dodaj jako osobne zadanie do kolejki"
                aria-label="Dodaj do kolejki"
                disabled={!text.trim() || blocked || incompatible}
                onClick={() => void send(true, true)}
              >
                <ListPlus size={17} />
                <span>Do kolejki</span>
              </button>
            )}
            <button
              className="send"
              title={!s.project ? 'Najpierw wybierz folder' : sendLabel + ' (' + shortcut + ')'}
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
            {sendLabel.toLocaleLowerCase('pl')}
          </span>
          <span>
            <kbd>{s.prefs.enter === 'ctrl' ? 'Enter' : 'Shift + Enter'}</kbd> nowy wiersz
          </span>
        </div>
      </div>
    </main>
  )
}
