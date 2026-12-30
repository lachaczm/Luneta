import { LanguageGate, LanguageContext } from './language.tsx'
import { useContext } from 'react'
import { tr, diagnostic, shortcut, locale } from '../i18n.ts'
import { useEffect, useState, useRef, type PointerEvent, type KeyboardEvent as KeyInput } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Settings2,
  LayoutDashboard,
  ListOrdered,
  Ellipsis,
  Star,
  Pin,
  LoaderCircle,
  PencilLine,
  Bell,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  History,
  MessageSquare,
  Moon,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCcw,
  Search,
  Sun,
  Unplug,
  X,
  SquareTerminal,
  ChevronUp,
} from 'lucide-react'
import type { State, Prefs } from '../shared.ts'
import { observeView } from './view.ts'
import { nameOf, ago, CopyButton, Modal } from './format.tsx'
import { HistoryDialog } from './history.tsx'
import { WorkCenter } from './work-center.tsx'
import { Chat } from './chat.tsx'
import { Inspector } from './inspector.tsx'
import './ui.css'
import './inspect.css'
import './workspace.css'
import './selector.css'
import { Settings } from './settings.tsx'
import './desktop.css'
import { ProfileSetup, providerName } from './profiles.tsx'
import './profiles.css'
import { UpdateBadge, UpdateNotices, Updates } from './updates.tsx'
import './updates.css'

const api = window.luneta
const names = () => [tr('Projekty'), tr('Czat'), tr('Przebieg i zmiany')]
function Sidebar({
  s,
  welcome,
  fresh,
  pick,
  browse,
  profiles,
  run,
}: {
  s: State
  welcome: boolean
  fresh: () => void
  pick: () => void
  browse: (project?: boolean) => void
  profiles: () => void
  run: (task: Promise<string>) => void
}) {
  const provider = providerName(s)
  const [extended, extend] = useState(false)
  const busy = s.connection === 'connecting'
  const [options, menu] = useState<{ id: string; name: string }>()
  const [name, rename] = useState('')
  const [archive, confirm] = useState(false)
  const projects = [...s.recent].sort(
    (a, b) => Number(s.favorite.includes(b)) - Number(s.favorite.includes(a)),
  )
  const sessions = [...s.sessions].sort(
    (a, b) => Number(s.pinned.includes(b.id)) - Number(s.pinned.includes(a.id)),
  )
  return (
    <aside className="sidebar">
      <div className="actions">
        <button className="primary" onClick={fresh} disabled={busy} title={tr('Rozpocznij nową rozmowę')}>
          <Plus size={18} />
          <span>{tr('Nowa rozmowa')}</span>
          <kbd>Ctrl N</kbd>
        </button>
        {!welcome && (
          <button className="open" onClick={pick} disabled={busy} title={tr('Otwórz folder (Ctrl+O)')}>
            <FolderOpen size={17} />
            <span>{tr('Otwórz folder')}</span>
            <kbd>Ctrl O</kbd>
          </button>
        )}
      </div>
      <div className="recent">
        <div className="section-title">
          <h3>{tr('Ostatnie projekty')}</h3>
        </div>
        {!s.recent.length ? (
          <p className="empty-left">{tr('Nie otwarto jeszcze folderu.')}</p>
        ) : (
          <div className="recent-list scroll">
            {projects.slice(0, extended ? 40 : 3).map((path) => (
              <div className={'row folder ' + (s.project === path ? 'selected' : '')} key={path}>
                <button
                  title={path}
                  disabled={busy}
                  onClick={() => run(api.open(s.recent.indexOf(path), path))}
                >
                  {s.project === path ? <FolderOpen size={16} /> : <Folder size={16} />}
                  <span>{nameOf(path)}</span>
                </button>
                <button
                  className="icon fav"
                  aria-pressed={s.favorite.includes(path)}
                  title={s.favorite.includes(path) ? tr('Usuń z ulubionych') : tr('Dodaj do ulubionych')}
                  onClick={() => run(api.organize('favorite', path))}
                >
                  <Star size={13} fill={s.favorite.includes(path) ? 'currentColor' : 'none'} />
                </button>
                <button
                  className="icon forget"
                  disabled={busy}
                  title={tr('Usuń z ostatnich (zachowaj pliki)')}
                  onClick={() => run(api.forget(s.recent.indexOf(path), path))}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            {s.recent.length > 3 && (
              <button className="expand" onClick={() => extend(!extended)}>
                {extended ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                {extended ? tr('Zwiń listę') : tr('Więcej projektów')}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="history">
        <div className="section-title">
          <h3>{tr('Historia')}</h3>
          {s.project && (
            <button
              className="icon"
              title={tr('Szukaj w historii tego projektu')}
              disabled={!s.project}
              onClick={() => {
                browse(true)
              }}
            >
              <Search size={15} />
            </button>
          )}
          <button
            className="icon"
            title={tr('Odśwież historię')}
            disabled={s.loadingList || !s.project || s.connection !== 'online'}
            onClick={() => run(api.refresh())}
          >
            <RefreshCcw className={s.loadingList ? 'spin' : ''} size={14} />
          </button>
        </div>

        <div className="history-list scroll">
          {sessions.map((t, i) => (
            <div key={t.id}>
              {(!i || new Date(sessions[i - 1].at).toDateString() !== new Date(t.at).toDateString()) && (
                <div className="day">
                  {new Date(t.at).toDateString() === new Date().toDateString()
                    ? tr('Dzisiaj')
                    : new Date(t.at).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}
                </div>
              )}
              <div
                key={t.id}
                onContextMenu={(e) => {
                  e.preventDefault()
                  menu(t)
                  rename(t.name)
                  confirm(false)
                }}
                className={'row conversation ' + (s.thread === t.id ? 'selected' : '')}
              >
                <button
                  title={t.name || tr('Nowa rozmowa')}
                  disabled={busy || s.connection !== 'online'}
                  onClick={() => run(api.resume(t.id))}
                >
                  {s.pinned.includes(t.id) ? <Pin size={15} /> : <MessageSquare size={15} />}
                  <span>{t.name || tr('Nowa rozmowa')}</span>
                  <time>{ago(t.at)}</time>
                </button>
                <button
                  className="icon opts"
                  title={tr('Opcje rozmowy')}
                  onClick={() => {
                    menu(t)
                    rename(t.name)
                    confirm(false)
                  }}
                >
                  <Ellipsis size={16} />
                </button>
              </div>
            </div>
          ))}
          {!sessions.length && (
            <p className="empty-left">
              {s.loadingList
                ? tr('Pobieranie rozmów…')
                : s.project
                  ? tr('Brak rozmów w tym projekcie.')
                  : tr('Otwórz folder lub wznów rozmowę z CLI.')}
            </p>
          )}
          {s.more && (
            <button className="expand" disabled={s.loadingList || busy} onClick={() => run(api.more())}>
              <History size={14} />
              {tr('Wczytaj więcej')}
            </button>
          )}
        </div>
      </div>
      {options && (
        <Modal title={tr('Opcje rozmowy')} onClose={() => menu(undefined)}>
          <div className="manage">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                run(api.organize('rename', options.id, name))
                menu(undefined)
              }}
            >
              <input
                autoFocus
                maxLength={140}
                aria-label={tr('Nazwa rozmowy')}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button className="primary" disabled={!name.trim()}>
                {tr('Zmień nazwę')}
              </button>
            </form>
            <button
              className="secondary"
              onClick={() => {
                run(api.organize('pin', options.id))
                menu(undefined)
              }}
            >
              <Pin size={14} />
              {s.pinned.includes(options.id) ? tr('Odepnij') : tr('Przypnij')}
            </button>
            <button
              className="secondary"
              onClick={() => {
                if (!archive) return confirm(true)
                run(api.organize('archive', options.id))
                menu(undefined)
              }}
            >
              {archive ? tr('Potwierdź archiwizację') : tr('Przenieś do archiwum')}
            </button>
          </div>
        </Modal>
      )}
      <footer className="connection">
        <span className="cli-icon">
          <SquareTerminal size={18} />
        </span>
        <div>
          {s.profiles ? (
            <button
              className="provider-name"
              title={provider + ' ' + tr('· Zarządzaj profilami')}
              aria-label={tr('Zarządzaj profilami')}
              onClick={profiles}
            >
              <b>{provider}</b>
              <ChevronDown size={12} />
            </button>
          ) : (
            <b>{provider}</b>
          )}{' '}
          <span>{s.version}</span>
          <p className={s.connection} title={s.version ? 'CLI ' + s.version : undefined}>
            <i />
            {s.connection === 'online'
              ? tr('Połączono')
              : s.connection === 'connecting'
                ? tr('Łączenie…')
                : tr('Rozłączono')}
          </p>
        </div>
        <button
          className="icon"
          title={tr('Połącz ponownie z CLI')}
          aria-label={tr('Połącz ponownie z CLI')}
          onClick={() => run(api.reconnect())}
          disabled={busy || !!s.runningTab}
        >
          <RefreshCcw size={15} />
        </button>
      </footer>
    </aside>
  )
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
function Workbench({ s }: { s: State }) {
  const [width, resize] = useState(innerWidth)
  const [prefs, setPrefs] = useState<Prefs>(s.prefs)
  const [error, warn] = useState('')
  const [drag, dragging] = useState(false)
  const [ignored, ignore] = useState('')
  const [library, browse] = useState(false)
  const [workCenter, showWorkCenter] = useState(false)
  const [focused, focus] = useState(false)
  const [settings, configure] = useState<boolean | 'profiles' | 'updates'>(false),
    [scope, projectOnly] = useState(false),
    [force, forceInspector] = useState(false),
    [discard, closing] = useState('')
  const [sysDark, system] = useState(matchMedia('(prefers-color-scheme:dark)').matches)
  const dark = prefs.system ? sysDark : prefs.theme === 'dark'
  const panels = focused ? [false, true, !!s.approvals.length] : [...prefs.panels]
  if (!s.thread && !s.turns.length && !s.queue.length && !force && panels[1]) panels[2] = false
  if (s.approvals.length) panels[2] = true
  const background = s.tabs.find((t) => t.id !== s.tabId && t.id === s.runningTab)
  const closeTab = (id: string) => {
    if (s.tabs.find((t) => t.id === id)?.hasDraft) closing(id)
    else void run(api.closeTab(id))
  }
  const showQueue = () => {
    focus(false)
    forceInspector(true)
    save({ ...prefs, panels: [prefs.panels[0], prefs.panels[1], true] })
    setTimeout(() => window.dispatchEvent(new Event('luneta:queue')), 80)
  }
  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme:dark)')
    const f = () => system(q.matches)
    q.addEventListener('change', f)
    return () => q.removeEventListener('change', f)
  }, [])
  useEffect(() => {
    document.querySelector('.chat-tab.current')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [s.tabId])
  const toggleFocus = () => {
    focus(!focused)
    setTimeout(() => box.current?.focus(), 50)
  }
  const showHistory = (project = false) => {
    if (s.connection === 'online') {
      projectOnly(project)
      browse(true)
    }
  }
  const box = useRef<HTMLTextAreaElement>(null)
  const current = useRef(prefs)
  const save = (value: Prefs) => {
    current.current = value
    setPrefs(value)
    void run(api.prefs(value))
  }
  const toggle = (index: number) => {
    const next = panels.map((v, i) => (i === index ? !v : v))
    if (!next.some(Boolean)) next[(index + 1) % 3] = true
    if (index === 2) forceInspector(next[2])
    else if (!s.thread && !s.queue.length && !force && next[1]) next[2] = prefs.panels[2]
    focus(false)
    save({ ...prefs, panels: next })
  }
  const show = (index: number) => {
    if (!panels[index]) toggle(index)
  }
  const run = async (task: Promise<string>) => {
    warn('')
    const err = await task.catch(() => tr('Nie udało się wykonać operacji.'))
    if (err) warn(err)
  }
  const fresh = () => {
    show(1)
    void run(api.fresh())
    setTimeout(() => box.current?.focus(), 50)
  }
  const pick = () => {
    show(1)
    void run(api.pick())
  }
  useEffect(() => {
    function resized() {
      resize(innerWidth)
    }
    window.addEventListener('resize', resized)
    return () => window.removeEventListener('resize', resized)
  }, [])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if (e.defaultPrevented || !e.ctrlKey || e.altKey) return
      if (e.key === 'Tab') {
        e.preventDefault()
        const i = s.tabs.findIndex((t) => t.id === s.tabId)
        void run(api.selectTab(s.tabs[(i + (e.shiftKey ? -1 : 1) + s.tabs.length) % s.tabs.length].id))
        return
      }
      const k = shortcut(e)
      if (k === 'k') {
        e.preventDefault()
        if (e.shiftKey) showWorkCenter(true)
        else showHistory()
      }
      if (e.shiftKey) return
      if (k === ',') {
        e.preventDefault()
        configure(true)
      }
      if (k === 'w') {
        e.preventDefault()
        closeTab(s.tabId)
      }
      if (k === 'q') {
        e.preventDefault()
        showQueue()
      }
      if (k === '.') {
        e.preventDefault()
        toggleFocus()
      }
      if (k === 'n' || k === 'o') {
        e.preventDefault()
        if (!s.action) k === 'n' ? fresh() : pick()
      }
      if (k === 'b' || k === 'j') {
        e.preventDefault()
        toggle(k === 'b' ? 0 : 2)
      }
      if (k === 'l') {
        e.preventDefault()
        show(1)
        box.current?.focus()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  useEffect(() => {
    if (s.approvals.length) show(2)
  }, [s.approvals[0]?.key])
  useEffect(() => {
    if (s.thread || s.action === 'resume') show(1)
  }, [s.thread])
  useEffect(() => {
    if (!s.warning) ignore('')
  }, [s.warning])
  const [left, center, right] = panels
  const welcome = center && !s.project && !s.turns.length
  const context = nameOf(s.project) || providerName(s)
  const n = panels.filter(Boolean).length
  const middleMin = width < 960 ? 350 : 420
  let l = left ? clamp(prefs.left, 200, width - (center ? middleMin : 0) - (right ? 260 : 0)) : 0
  let r = right ? clamp(prefs.right, 260, width - (center ? middleMin : 0) - l) : 0
  if (left && right && !center) {
    l = clamp(prefs.left, 200, width - 260)
    r = width - l
  }
  const sizes =
    n === 1 ? '1fr' : (left ? l + 'px ' : '') + (center ? 'minmax(0,1fr) ' : '') + (right ? r + 'px' : '')
  const grip = (first: boolean, e: PointerEvent<HTMLDivElement>) => {
    const initial = e.clientX
    const base = first ? l : r
    dragging(true)
    const move = (event: globalThis.PointerEvent) => {
      const raw = base + (event.clientX - initial) * (first ? 1 : -1)
      const next = first
        ? {
            ...prefs,
            left: clamp(raw, 200, Math.min(480, width - (center ? middleMin : 0) - (right ? 260 : 0))),
          }
        : { ...prefs, right: clamp(raw, 260, Math.min(850, width - (center ? middleMin : 0) - l)) }
      current.current = next
      setPrefs(next)
    }
    const end = () => {
      dragging(false)
      save(current.current)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const keyResize = (first: boolean, e: KeyInput<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const step = (e.key === 'ArrowRight' ? 1 : -1) * 16
    if (first)
      save({
        ...prefs,
        left: clamp(l + step, 200, Math.min(480, width - (center ? middleMin : 0) - (right ? 260 : 0))),
      })
    else
      save({ ...prefs, right: clamp(r - step, 260, Math.min(850, width - (center ? middleMin : 0) - l)) })
  }
  const warning =
    s.problem || error || (ignored !== (s.storageError || s.warning) ? s.storageError || s.warning : '')
  const title = s.sessions.find((x) => x.id === s.thread)?.name
  return (
    <div
      id="app"
      data-accent={prefs.accent}
      style={{ '--chat-size': prefs.size + 'px' } as React.CSSProperties}
      className={(dark ? 'dark' : 'light') + (drag ? ' dragging' : '') + (prefs.compact ? ' compact' : '')}
    >
      <header className="titlebar">
        <div className="brand">
          <img alt="" src="./icon.png" />
          Luneta
          <UpdateBadge open={() => configure('updates')} />
        </div>
        <div className="title-context">
          <span title={context}>{context}</span>
          {s.project && (
            <>
              <ChevronRight size={13} />
              <span title={title}>{title || tr('Nowa rozmowa')}</span>
              {s.thread && <CopyButton text={s.thread} label={tr('Kopiuj ID rozmowy')} />}
            </>
          )}
        </div>
        <div className="tools">
          {!welcome && (
            <button
              className="history-shortcut"
              aria-label={tr('Wyszukaj w historii CLI')}
              title={tr('Szukaj we wszystkich projektach (Ctrl+K)')}
              onClick={() => showHistory()}
              disabled={s.connection !== 'online'}
            >
              <Search size={14} />
              <span>{tr('Rozmowy z CLI')}</span>
              <kbd>Ctrl K</kbd>
            </button>
          )}
          {background && (
            <button
              className="hidden-action"
              onClick={() => {
                show(1)
                void run(api.selectTab(background.id))
              }}
            >
              {background.waiting ? <Bell size={15} /> : <LoaderCircle className="spin" size={15} />}
              {background.waiting ? tr('Decyzja') : tr('W toku')}
            </button>
          )}
          <button
            className="icon"
            aria-label={tr('Centrum pracy')}
            aria-keyshortcuts="Control+Shift+K"
            aria-haspopup="dialog"
            title={tr('Centrum pracy') + ' (Ctrl+Shift+K)'}
            onClick={() => showWorkCenter(true)}
          >
            <LayoutDashboard size={17} />
          </button>
          <button
            className={'queue-command ' + (s.paused ? 'paused' : '')}
            title={tr('Otwórz kolejkę (Ctrl+Q)')}
            aria-label={tr('Otwórz kolejkę')}
            onClick={showQueue}
          >
            <ListOrdered size={17} />
            {!!s.queue.length && <b>{s.queue.length}</b>}
          </button>
          <button
            className="icon"
            aria-label={tr('Ustawienia')}
            title={tr('Ustawienia (Ctrl+,)')}
            onClick={() => configure(true)}
          >
            <Settings2 size={17} />
          </button>
          {s.active && !center && (
            <button className="hidden-action" onClick={() => show(1)}>
              {tr('Wróć do zadania')}
            </button>
          )}
          {s.approvals.length > 0 && !right && (
            <button className="hidden-action" onClick={() => show(2)}>
              {tr('Decyzja')}
            </button>
          )}
          <button
            className="icon"
            aria-label={tr('Zmień motyw')}
            title={dark ? tr('Jasny motyw') : tr('Ciemny motyw')}
            onClick={() => save({ ...prefs, system: false, theme: dark ? 'light' : 'dark' })}
          >
            {dark ? <Sun size={17} /> : <Moon size={16} />}
          </button>
          <span className="divider" />
          {[PanelLeft, MessageSquare, PanelRight].map((Icon, i) => (
            <button
              key={i}
              className={'icon ' + (panels[i] ? 'visible' : '')}
              aria-pressed={panels[i]}
              title={(panels[i] ? tr('Zwiń ·') + ' ' : tr('Pokaż ·') + ' ') + names()[i]}
              aria-label={names()[i]}
              onClick={() => toggle(i)}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
      </header>
      <UpdateNotices open={() => configure('updates')} />
      {warning && (
        <div className="banner" role="alert">
          {s.problem ? <Unplug size={17} /> : <AlertCircle size={16} />}
          <span>{diagnostic(warning)}</span>
          {s.problem ? (
            <button disabled={!!s.action} onClick={() => run(api.reconnect())}>
              <RefreshCcw size={14} />
              {tr('Połącz ponownie')}
            </button>
          ) : (
            <>
              {s.historyWarning && warning === s.warning && (
                <button onClick={() => run(api.refresh())}>{tr('Ponów')}</button>
              )}
              <button
                aria-label={tr('Zamknij komunikat')}
                onClick={() => {
                  ignore(s.storageError || s.warning)
                  warn('')
                }}
              >
                <X size={15} />
              </button>
            </>
          )}
        </div>
      )}
      <div className="layout" style={{ gridTemplateColumns: sizes }}>
        {left && (
          <Sidebar
            s={s}
            welcome={welcome}
            fresh={fresh}
            pick={pick}
            browse={showHistory}
            profiles={() => configure('profiles')}
            run={run}
          />
        )}
        <div className="central" hidden={!center}>
          {s.tabs.length > 1 && (
            <nav className="chat-tabs" aria-label={tr('Karty rozmów')}>
              <div className="tab-strip scroll" role="tablist">
                {s.tabs.map((t) => (
                  <div key={t.id} className={'chat-tab ' + (t.id === s.tabId ? 'current' : '')}>
                    <button
                      role="tab"
                      aria-selected={t.id === s.tabId}
                      title={[t.project, t.title, t.hasDraft ? tr('Niewysłany szkic') : '']
                        .filter(Boolean)
                        .join('\n')}
                      onClick={() => void run(api.selectTab(t.id))}
                    >
                      {t.waiting ? (
                        <Bell size={13} />
                      ) : t.status === 'running' ? (
                        <LoaderCircle size={14} className="spin" />
                      ) : t.hasDraft ? (
                        <PencilLine size={13} />
                      ) : (
                        <i data-status={t.status} />
                      )}
                      <span>{t.title || nameOf(t.project) || tr('Nowa rozmowa')}</span>
                    </button>
                    <button
                      title={tr('Zamknij kartę (Ctrl+W)')}
                      aria-label={
                        tr('Zamknij kartę') + ' ' + (t.title || nameOf(t.project) || tr('Nowa rozmowa'))
                      }
                      onClick={() => closeTab(t.id)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <button title={tr('Nowa karta')} className="icon" onClick={fresh}>
                <Plus size={16} />
              </button>
            </nav>
          )}
          <Chat
            key={s.tabId}
            sidebar={left}
            s={s}
            pick={pick}
            report={warn}
            box={box}
            focused={focused}
            onFocusMode={toggleFocus}
            browse={showHistory}
          />
        </div>
        {right && <Inspector s={s} report={warn} />}
        {left && n > 1 && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={tr('Szerokość projektów')}
            aria-valuenow={l}
            aria-valuemin={200}
            aria-valuemax={480}
            tabIndex={0}
            className="grip"
            style={{ left: l }}
            onDoubleClick={() => save({ ...prefs, left: 250 })}
            onPointerDown={(e) => grip(true, e)}
            onKeyDown={(e) => keyResize(true, e)}
          />
        )}
        {right && center && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={tr('Szerokość przebiegu')}
            aria-valuenow={r}
            aria-valuemin={260}
            aria-valuemax={850}
            tabIndex={0}
            className="grip"
            style={{ left: width - r }}
            onDoubleClick={() => save({ ...prefs, right: 338 })}
            onPointerDown={(e) => grip(false, e)}
            onKeyDown={(e) => keyResize(false, e)}
          />
        )}
      </div>
      {discard && (
        <Modal title={tr('Odrzucić niewysłany szkic?')} onClose={() => closing('')}>
          <div className="manage">
            <p>{tr('Zamknięcie tej karty usunie jej szkic wraz z załącznikami.')}</p>
            <button className="secondary" onClick={() => closing('')}>
              {tr('Wróć')}
            </button>
            <button
              className="primary"
              onClick={() => {
                void run(api.closeTab(discard, true))
                closing('')
              }}
            >
              {tr('Odrzuć i zamknij')}
            </button>
          </div>
        </Modal>
      )}
      {settings && (
        <Settings
          s={s}
          initial={settings}
          prefs={prefs}
          save={save}
          close={() => configure(false)}
          preview={() => show(1)}
          report={warn}
        />
      )}
      {workCenter && (
        <WorkCenter
          s={s}
          close={() => showWorkCenter(false)}
          open={(id) => {
            showWorkCenter(false)
            show(1)
            if (id !== s.tabId) void run(api.selectTab(id))
          }}
          queue={() => {
            showWorkCenter(false)
            showQueue()
          }}
        />
      )}
      {library && (
        <HistoryDialog
          current={s.thread}
          project={s.project}
          initialProject={scope}
          close={() => {
            browse(false)
            show(1)
            setTimeout(() => box.current?.focus(), 60)
          }}
        />
      )}
    </div>
  )
}
function App() {
  useContext(LanguageContext)
  const [s, set] = useState<State>()
  useEffect(() => observeView(api, set), [])
  if (!s) return null
  return (
    <Updates>
      {s.profiles && !s.profiles.active ? (
        <ProfileSetup s={s} profiles={s.profiles} />
      ) : (
        <Workbench key={s.profiles?.active} s={s} />
      )}
    </Updates>
  )
}
createRoot(document.getElementById('root')!).render(
  <LanguageGate>
    <App />
  </LanguageGate>,
)
