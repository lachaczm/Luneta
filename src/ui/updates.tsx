import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  CloudDownload,
  Download,
  FolderOpen,
  LoaderCircle,
  Minus,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react'
import { version, type State } from '../shared.ts'
import type { ReleaseNotes, UpdateAction, UpdateState } from '../updates.ts'
import { Modal } from './format.tsx'
import { Sky } from './sky.tsx'

type Controller = {
  state?: UpdateState
  installing: boolean
  blocked?: string
  error?: string
  run: (action: UpdateAction) => void
}
const UpdateContext = createContext<Controller | null>(null)
const GuardContext = createContext<React.Dispatch<React.SetStateAction<string[]>> | null>(null)

// Editors hold some changes locally. Only share a reason, never their content.
export function useInstallBlock(reason: string) {
  const set = useContext(GuardContext)
  useLayoutEffect(() => {
    if (!reason || !set) return
    set((list) => [...list, reason])
    return () => set((list) => list.filter((value) => value !== reason))
  }, [set, reason])
}

export function Updates({ children }: { children: ReactNode }) {
  const [state, set] = useState<UpdateState>()
  const [error, warn] = useState('')
  const [installing, lock] = useState(false)
  const [blocks, guard] = useState<string[]>([])
  const revision = useRef(0)
  async function run(action: UpdateAction) {
    if (installing || (action === 'install' && blocks.length)) return
    if (action === 'install') lock(true)
    warn('')
    const id = ++revision.current
    try {
      const next = await window.luneta.update(action)
      // A delayed initial read must not overwrite a newer status from the subscription.
      if (id === revision.current || action !== 'read') set(next)
      if (action === 'install' && next.status !== 'installing') lock(false)
    } catch {
      if (action === 'install') lock(false)
      warn('Nie udało się połączyć z modułem aktualizacji. Spróbuj ponownie.')
    }
  }
  useEffect(() => {
    const off = window.luneta.onUpdate((next) => {
      ++revision.current
      set(next)
    })
    void run('read')
    return off
  }, [])
  return (
    <GuardContext.Provider value={guard}>
      <UpdateContext.Provider value={{ state, installing, blocked: blocks[0], error, run }}>
        {children}
      </UpdateContext.Provider>
    </GuardContext.Provider>
  )
}

export function useInstalling() {
  return useContext(UpdateContext)!.installing
}

export function UpdateBadge({ open }: { open: () => void }) {
  const { state } = useContext(UpdateContext)!
  const title =
    'Aktualizacje i zmiany · Luneta ' +
    version +
    (state?.latest ? ' · Dostępna wersja ' + state.latest : '')
  return (
    <button className="update-badge" aria-label={title} title={title} onClick={open}>
      <small>
        {version}
        {state?.latest && <i />}
      </small>
    </button>
  )
}

export function UpdateNotices({ open, wizard }: { open: () => void; wizard?: boolean }) {
  const { state, run } = useContext(UpdateContext)!
  const [seen, dismiss] = useState('')
  const [welcomed, welcome] = useState(false)
  const ready = state?.status === 'ready'
  const key = state?.latest && (ready || state.status === 'available') ? state.latest + state.status : ''
  useEffect(() => {
    if (!key || key === seen) return
    const timeout = setTimeout(() => dismiss(key), 12000)
    return () => clearTimeout(timeout)
  }, [key, seen])
  if (state?.welcomeFrom && !wizard && !welcomed) {
    const notes = state.history.find((item) => item.version === version)
    const close = () => {
      welcome(true)
      run('dismiss')
    }
    return (
      <Modal title="Luneta została zaktualizowana" onClose={close}>
        <div className="update-welcome scroll">
          <div className="update-sky">
            <Sky />
          </div>
          <div className="update-versions">
            <span>{state.welcomeFrom}</span>
            <ArrowRight size={15} />
            <strong>Luneta {version}</strong>
          </div>
          <h2>{notes?.name || 'Poznaj nową wersję'}</h2>
          {notes && (
            <ul>
              {[...notes.added, ...notes.fixed].slice(0, 3).map((text, i) => {
                const Icon = i < notes.added.length ? Sparkles : Wrench
                return (
                  <li key={i}>
                    <Icon size={16} />
                    {text}
                  </li>
                )
              })}
            </ul>
          )}
          <div className="update-actions">
            <button
              className="secondary"
              onClick={() => {
                close()
                open()
              }}
            >
              Wszystkie zmiany
            </button>
            <button className="primary" onClick={close}>
              Zaczynamy <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </Modal>
    )
  }
  if (!key || seen === key) return null
  return (
    <div className="update-toast" role="status">
      <button
        onClick={() => {
          dismiss(key)
          open()
        }}
      >
        <CloudDownload size={18} />
        <span>
          <b>Luneta {state?.latest}</b>
          {ready ? 'Pobieranie zakończone' : 'Dostępna aktualizacja'}
        </span>
        <ArrowRight size={15} />
      </button>
      <button className="icon" aria-label="Ukryj powiadomienie o aktualizacji" onClick={() => dismiss(key)}>
        <X size={14} />
      </button>
    </div>
  )
}

const categories = [
  ['added', 'Nowości', Sparkles],
  ['fixed', 'Poprawki', Wrench],
  ['removed', 'Usunięto', Minus],
] as const
function Release({ notes, newest }: { notes: ReleaseNotes; newest: boolean }) {
  const date = new Date(notes.date).toLocaleDateString('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return (
    <details className="update-release" open={newest}>
      <summary>
        <span>
          <b>{notes.version}</b>
          <time dateTime={notes.date}>{date}</time>
          <strong>{notes.name}</strong>
        </span>
        <ChevronDown size={16} />
      </summary>
      {categories.map(([key, name, Icon]) => {
        if (!notes[key].length) return null
        const title = (
          <>
            <Icon size={14} />
            {name}
          </>
        )
        const list = (
          <ul>
            {notes[key].map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        )
        return key === 'removed' ? (
          <details key={key} className="update-removed">
            <summary>
              {title}
              <ChevronDown size={14} />
            </summary>
            {list}
          </details>
        ) : (
          <div key={key} className={'update-' + key}>
            <h4>{title}</h4>
            {list}
          </div>
        )
      })}
    </details>
  )
}
const format = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })
const size = (bytes: number) =>
  bytes && bytes < 1e6 ? format.format(bytes / 1e3) + ' KB' : format.format(bytes / 1e6) + ' MB'
function installBlock(s: State) {
  if (s.approvals.length || s.tabs.some((tab) => tab.waiting))
    return 'Przed instalacją odpowiedz na oczekujące prośby.'
  if (s.runningTab || s.active || s.action || s.draftPending || s.connection === 'connecting')
    return 'Instalacja będzie możliwa po zakończeniu bieżącej operacji.'
  if (!s.prefs.storeDrafts && (s.queue.length || s.tabs.some((tab) => tab.hasDraft)))
    return 'Włącz zapis szkiców i kolejki w ustawieniach prywatności lub opróżnij kolejkę i zabezpiecz szkice.'
  return ''
}

export function UpdateCenter({ s }: { s: State }) {
  const { state, run, installing, blocked, error } = useContext(UpdateContext)!
  if (!state)
    return error ? (
      <div role="alert">
        {error}{' '}
        <button className="secondary" onClick={() => run('read')}>
          Spróbuj ponownie
        </button>
      </div>
    ) : (
      <p role="status">Ładowanie…</p>
    )
  const { installed, latest, status, size: total = 0, speed = 0, received = 0, checkedAt } = state
  const busy = installing || ['checking', 'downloading', 'verifying', 'installing'].includes(status)
  const ready = status === 'ready' && !installing
  const available = status === 'available' || (status === 'error' && latest && total > 0)
  const block = ready && installed ? blocked || installBlock(s) : ''
  const percent = total ? Math.floor((received * 100) / total) : 0
  const Icon = busy
    ? LoaderCircle
    : status === 'error'
      ? CircleAlert
      : ready
        ? ShieldCheck
        : status === 'current'
          ? Check
          : CloudDownload
  const labels = {
    idle: 'Sprawdź dostępność nowej wersji',
    checking: 'Sprawdzanie wydań na GitHubie…',
    current: 'Masz aktualną wersję',
    available: 'Dostępna wersja ' + latest,
    downloading: 'Pobieranie wersji ' + latest,
    verifying: 'Sprawdzanie sumy SHA-256…',
    ready: 'Wersja ' + latest + ' gotowa · SHA-256 zgodna',
    installing: 'Przygotowywanie instalacji…',
    error: latest ? 'Nie udało się pobrać wersji ' + latest : 'Nie udało się sprawdzić aktualizacji',
  }
  return (
    <div className="update-center">
      <div className="update-card" data-status={status}>
        <div className="update-heading">
          <Icon className={busy ? 'spin' : ''} size={22} />
          <div>
            <span>
              Luneta {version} · {installed ? 'Wersja zainstalowana' : 'Wersja przenośna'}
            </span>
            <strong role="status">{installing ? labels.installing : labels[status]}</strong>
          </div>
        </div>
        {status === 'downloading' && (
          <div className="update-progress">
            <progress aria-label="Postęp pobierania" max={total || 1} value={received} />
            <small>
              {size(received)} z {size(total)} · {size(speed)}/s
            </small>
            <b>{percent}%</b>
          </div>
        )}
        {(error || state.error) && <p role="alert">{error || state.error}</p>}
        {latest && (
          <p className="update-signature">
            <ShieldAlert size={15} />
            Pliki nie mają podpisu cyfrowego. Suma SHA-256 pozwala sprawdzić zgodność z wydaniem na
            GitHubie.
          </p>
        )}
        {ready &&
          (installed ? (
            <p>
              {block ||
                'Luneta zapisze pracę, zamknie się i otworzy instalator.' +
                  (s.queue.length ? ' Po aktualizacji wznów kolejkę ręcznie.' : '')}
            </p>
          ) : (
            <p>Rozpakuj ZIP w nowym folderze. Zamknij tę kopię Lunety przed uruchomieniem nowej wersji.</p>
          ))}
        <div className="update-actions">
          {available && (
            <button className="primary" onClick={() => run('download')}>
              <Download size={15} />
              {status === 'error'
                ? 'Ponów pobieranie'
                : installed
                  ? 'Pobierz instalator'
                  : 'Pobierz ZIP'} · {size(total)}
            </button>
          )}
          {status === 'downloading' && (
            <button className="secondary" onClick={() => run('cancel')}>
              <X size={14} />
              Anuluj
            </button>
          )}
          {ready &&
            (installed ? (
              <button className="primary" disabled={!!block} onClick={() => run('install')}>
                <Download size={15} />
                Zamknij i zainstaluj
              </button>
            ) : (
              <button className="primary" onClick={() => run('show')}>
                <FolderOpen size={15} />
                Pokaż w folderze
              </button>
            ))}
          {!busy && (
            <button className="secondary" onClick={() => run('check')}>
              <RefreshCcw size={14} />
              Sprawdź teraz
            </button>
          )}
        </div>
        {checkedAt && (
          <small>
            Ostatnio sprawdzono{' '}
            {new Date(checkedAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}
          </small>
        )}
      </div>
      <label className="pref-row">
        <span>
          Sprawdzaj automatycznie
          <small>
            Po uruchomieniu i co 24 godziny. Plik pobierzesz po kliknięciu. Luneta nie wysyła do GitHuba
            profili, kluczy ani rozmów.
          </small>
        </span>
        <input
          aria-label="Sprawdzaj automatycznie"
          type="checkbox"
          role="switch"
          disabled={installing}
          checked={state.auto}
          onChange={(e) => run({ auto: e.target.checked })}
        />
      </label>
      <h3>Historia zmian</h3>
      {state.history.map((notes, i) => (
        <Release key={notes.version} notes={notes} newest={i === 0} />
      ))}
    </div>
  )
}
