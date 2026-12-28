import { localizedNotes } from '../updates.ts'
import { tr, diagnostic, locale, language } from '../i18n.ts'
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
      warn(tr('Nie udało się połączyć z modułem aktualizacji. Spróbuj ponownie.'))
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
    tr('Aktualizacje i zmiany · Luneta') +
    ' ' +
    version +
    (state?.latest ? ' ' + tr('· Dostępna wersja') + ' ' + state.latest : '')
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
    const current = state.history.find((item) => item.version === version)
    const notes = current && localizedNotes(current, language())
    const close = () => {
      welcome(true)
      run('dismiss')
    }
    return (
      <Modal title={tr('Luneta została zaktualizowana')} onClose={close}>
        <div className="update-welcome scroll">
          <div className="update-sky">
            <Sky />
          </div>
          <div className="update-versions">
            <span>{state.welcomeFrom}</span>
            <ArrowRight size={15} />
            <strong>Luneta {version}</strong>
          </div>
          <h2>{notes?.name || tr('Poznaj nową wersję')}</h2>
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
              {tr('Wszystkie zmiany')}
            </button>
            <button className="primary" onClick={close}>
              {tr('Zaczynamy')} <ArrowRight size={16} />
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
          {ready ? tr('Pobieranie zakończone') : tr('Dostępna aktualizacja')}
        </span>
        <ArrowRight size={15} />
      </button>
      <button
        className="icon"
        aria-label={tr('Ukryj powiadomienie o aktualizacji')}
        onClick={() => dismiss(key)}
      >
        <X size={14} />
      </button>
    </div>
  )
}

const categories = () =>
  [
    ['added', tr('Nowości'), Sparkles],
    ['fixed', tr('Poprawki'), Wrench],
    ['removed', tr('Usunięto'), Minus],
  ] as const
function Release({ notes, newest }: { notes: ReleaseNotes; newest: boolean }) {
  const date = new Date(notes.date).toLocaleDateString(locale(), {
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
      {categories().map(([key, name, Icon]) => {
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
const format = () => new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 })
const size = (bytes: number) =>
  bytes && bytes < 1e6 ? format().format(bytes / 1e3) + ' KB' : format().format(bytes / 1e6) + ' MB'
function installBlock(s: State) {
  if (s.approvals.length || s.tabs.some((tab) => tab.waiting))
    return tr('Przed instalacją odpowiedz na oczekujące prośby.')
  if (s.runningTab || s.active || s.action || s.draftPending || s.connection === 'connecting')
    return tr('Instalacja będzie możliwa po zakończeniu bieżącej operacji.')
  if (!s.prefs.storeDrafts && (s.queue.length || s.tabs.some((tab) => tab.hasDraft)))
    return tr(
      'Włącz zapis szkiców i kolejki w ustawieniach prywatności lub opróżnij kolejkę i zabezpiecz szkice.',
    )
  return ''
}

export function UpdateCenter({
  s,
  close,
  report,
}: {
  s: State
  close?: () => void
  report?: (s: string) => void
}) {
  const { state, run, installing, blocked, error } = useContext(UpdateContext)!
  if (!state)
    return error ? (
      <div role="alert">
        {error}{' '}
        <button className="secondary" onClick={() => run('read')}>
          {tr('Spróbuj ponownie')}
        </button>
      </div>
    ) : (
      <p role="status">{tr('Ładowanie…')}</p>
    )
  const { installed, latest, status, size: total = 0, speed = 0, received = 0, checkedAt } = state
  const busy =
    installing || ['checking', 'preparing', 'downloading', 'verifying', 'installing'].includes(status)
  const ready = status === 'ready' && !installing
  const available = status === 'available' || (status === 'error' && latest && total > 0)
  const block = ready && installed ? blocked || installBlock(s) : ''
  const target =
    block &&
    !blocked &&
    close &&
    (s.tabs.find((tab) => tab.waiting) || s.tabs.find((tab) => tab.id === s.runningTab))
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
    idle: tr('Sprawdź dostępność nowej wersji'),
    checking: tr('Sprawdzanie wydań na GitHubie…'),
    preparing: tr('Przygotowywanie aktualizacji OTA…'),
    current: tr('Masz aktualną wersję'),
    available: tr('Dostępna wersja') + ' ' + latest,
    downloading: tr('Pobieranie wersji') + ' ' + latest,
    verifying: tr('Sprawdzanie sumy SHA-256…'),
    ready: tr('Wersja') + ' ' + latest + ' ' + tr('gotowa · SHA-256 zgodna'),
    installing: tr('Przygotowywanie instalacji…'),
    error: latest
      ? tr('Nie udało się pobrać wersji') + ' ' + latest
      : tr('Nie udało się sprawdzić aktualizacji'),
  }
  return (
    <div className="update-center">
      <div className="update-card" data-status={status}>
        <div className="update-heading">
          <Icon className={busy ? 'spin' : ''} size={22} />
          <div>
            <span>
              Luneta {version} · {installed ? tr('Wersja zainstalowana') : tr('Wersja przenośna')}
            </span>
            <strong role="status">{installing ? labels.installing : labels[status]}</strong>
          </div>
        </div>
        {status === 'downloading' && (
          <div className="update-progress">
            <progress aria-label={tr('Postęp pobierania')} max={total || 1} value={received} />
            <small>
              {size(received)} {tr('z')} {size(total)} · {size(speed)}
              {tr('/s')}
            </small>
            <b>{percent}%</b>
          </div>
        )}
        {state.method === 'delta' && state.fullSize && (
          <p className="update-savings">
            OTA · {size(total)} {tr('z')} {size(state.fullSize)} · {tr('Oszczędzasz')}{' '}
            {size(state.fullSize - total)} ({format().format((1 - total / state.fullSize) * 100)}%)
          </p>
        )}
        {(error || state.error) && <p role="alert">{diagnostic(error || state.error)}</p>}
        {state.method && (
          <p className="update-signature">
            <ShieldAlert size={15} />
            {installed
              ? tr('Mapa OTA ma podpis cyfrowy. Instalator nie ma podpisu Authenticode.')
              : tr(
                  'Pliki nie mają podpisu cyfrowego. Suma SHA-256 pozwala sprawdzić zgodność z wydaniem na GitHubie.',
                )}
          </p>
        )}
        {ready &&
          (installed ? (
            <p>
              {block ||
                tr('Luneta zapisze pracę i uruchomi się ponownie po aktualizacji.') +
                  (s.queue.length ? ' ' + tr('Po aktualizacji wznów kolejkę ręcznie.') : '')}
            </p>
          ) : (
            <p>
              {tr(
                'Rozpakuj ZIP w nowym folderze. Zamknij tę kopię Lunety przed uruchomieniem nowej wersji.',
              )}
            </p>
          ))}
        {target && (
          <button
            className="secondary"
            onClick={async () => {
              const error = await window.luneta
                .selectTab(target.id)
                .catch(() => tr('Nie udało się przejść do karty zadania.'))
              close?.()
              if (error) report?.(error)
            }}
          >
            {tr('Przejdź do karty')} · {target.title || tr('Nowa rozmowa')} <ArrowRight size={15} />
          </button>
        )}
        <div className="update-actions">
          {available && (
            <button className="primary" onClick={() => run('download')}>
              <Download size={15} />
              {state.method === 'delta'
                ? tr('Pobierz aktualizację OTA')
                : status === 'error' && !installed
                  ? tr('Ponów pobieranie')
                  : installed
                    ? tr('Pobierz instalator')
                    : tr('Pobierz ZIP')}{' '}
              · {size(total)}
            </button>
          )}
          {(status === 'downloading' || status === 'preparing') && (
            <button className="secondary" onClick={() => run('cancel')}>
              <X size={14} />
              {tr('Anuluj')}
            </button>
          )}
          {ready &&
            (installed ? (
              <button className="primary" disabled={!!block} onClick={() => run('install')}>
                <Download size={15} />
                {tr('Uruchom ponownie i zaktualizuj')}
              </button>
            ) : (
              <button className="primary" onClick={() => run('show')}>
                <FolderOpen size={15} />
                {tr('Pokaż w folderze')}
              </button>
            ))}
          {!busy && (
            <button className="secondary" onClick={() => run('check')}>
              <RefreshCcw size={14} />
              {tr('Sprawdź teraz')}
            </button>
          )}
        </div>
        {checkedAt && (
          <small>
            {tr('Ostatnio sprawdzono')}{' '}
            {new Date(checkedAt).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}
          </small>
        )}
      </div>
      <label className="pref-row">
        <span>
          {tr('Sprawdzaj automatycznie')}{' '}
          <small>
            {tr(
              'Po uruchomieniu i co 24 godziny. Luneta nie wysyła do GitHuba profili, kluczy ani rozmów.',
            )}
          </small>
        </span>
        <input
          aria-label={tr('Sprawdzaj automatycznie')}
          type="checkbox"
          role="switch"
          disabled={installing}
          checked={state.auto}
          onChange={(e) => run({ auto: e.target.checked })}
        />
      </label>
      {installed && (
        <label className="pref-row">
          <span>
            {tr('Pobieraj OTA w tle')}
            <small>
              {tr(
                'Przy automatycznym sprawdzaniu Luneta pobierze zmiany do 20 MB. Większe aktualizacje i pełny instalator pobierzesz po kliknięciu. Ty decydujesz o restarcie.',
              )}
            </small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={tr('Pobieraj OTA w tle')}
            checked={state.autoDownload && state.auto}
            disabled={installing || !state.auto}
            onChange={(e) => run({ autoDownload: e.target.checked })}
          />
        </label>
      )}
      <h3>{tr('Historia zmian')}</h3>
      {state.history.map((notes, i) => (
        <Release key={notes.version} notes={localizedNotes(notes, language())} newest={i === 0} />
      ))}
    </div>
  )
}
