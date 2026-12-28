import { tr, label, diagnostic, locale } from '../i18n.ts'
import { useState, useEffect, useRef, useLayoutEffect, useDeferredValue, type ReactNode } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CircleX,
  Clock3,
  FileDiff,
  Files,
  FolderClosed,
  GitCompareArrows,
  ListChecks,
  ListOrdered,
  LoaderCircle,
  Radio,
  Search,
  ShieldCheck,
  Orbit,
  MessageSquarePlus,
  SquareTerminal,
  Unplug,
  Wrench,
  X,
} from 'lucide-react'
import type { State, EventItem, Approval, Turn } from '../shared.ts'
import { Selector } from './selector.tsx'
import { CopyButton, Patch, Modal, ago, time } from './format.tsx'
import { AgentsView } from './agents.tsx'
import { summarizeChanges } from './agents-diff.ts'
import { QueuePanel } from './queue.tsx'

const title = (): Record<string, string> => ({
  inProgress: tr('W toku'),
  completed: tr('Zakończono'),
  declined: tr('Odrzucono'),
  failed: tr('Błąd'),
  interrupted: tr('Zatrzymano'),
  disconnected: tr('Rozłączono'),
})
function eventTitle(e: EventItem) {
  if (e.externalTitle) return e.title
  if (e.kind === 'decision') return e.title.split(' · ').map(label).join(' · ')
  return diagnostic(e.title)
}
function Details({ e, full = false }: { e: EventItem; full?: boolean }) {
  const detail =
    !full && e.kind === 'cmd'
      ? e.detail?.replace(/^"[^"]*\\(pwsh|powershell|cmd)\.exe"\s+/i, '$1 ')
      : e.detail
  return (
    <>
      {detail && <pre className="snippet">{detail}</pre>}
      {e.files?.map((f, i) => (
        <Patch key={i} file={f} expanded={false} />
      ))}
      {e.output && (
        <>
          <div className="group-line">
            {tr('Wynik')} <CopyButton text={e.output} />
          </div>
          <pre className="snippet">{e.output}</pre>
        </>
      )}
      {e.output?.includes('\uFFFD') && (
        <p className="encoding">
          {tr('CLI przekazał nieczytelne znaki w wyniku. Sprawdź kodowanie wyjścia narzędzia.')}
        </p>
      )}
      {(e.code != null || e.ms != null) && (
        <small>
          {[
            e.code != null ? tr('Kod wyjścia') + ' ' + e.code : '',
            e.ms != null ? e.ms.toLocaleString(locale()) + ' ' + tr('ms') : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      )}
    </>
  )
}
function Entry({ e, waiting }: { e: EventItem; waiting: boolean }) {
  const [expanded, toggle] = useState<boolean>()
  const open = expanded ?? (e.kind === 'plan' || e.status === 'failed' || !!e.code)
  const [large, zoom] = useState(false)
  useEffect(() => {
    if (waiting) zoom(false)
  }, [waiting])
  const preview =
    e.files?.map((f) => f.path.split(/[\\/]/).at(-1)).join(' · ') ||
    e.detail?.trim().slice(0, 200).split('\n')[0]
  const Icon = {
    cmd: SquareTerminal,
    tool: Wrench,
    file: FileDiff,
    plan: ListChecks,
    decision: ShieldCheck,
    info: Activity,
  }[e.kind]
  const info = !!(e.detail || e.output || e.files?.length || e.code != null || e.ms != null)
  return (
    <article className={'entry ' + e.status}>
      <span className="mark">
        <Icon size={15} />
      </span>
      <div>
        <button className="entrytitle" disabled={!info} onClick={() => toggle(!open)} aria-expanded={open}>
          <b>{eventTitle(e)}</b>
          {info && (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
        </button>
        <small>
          <span>{title()[e.status] || e.status}</span> · {time(e.at)}
        </small>
        {preview && !open && (
          <button className="entry-preview" title={preview} onClick={() => toggle(true)}>
            {preview}
          </button>
        )}
        {open && info && (
          <div className="event-details">
            {!e.files && (
              <button className="expand-result" disabled={waiting} onClick={() => zoom(true)}>
                {tr('Szczegóły')} <ArrowUpRight size={12} />
              </button>
            )}
            <Details e={e} />
          </div>
        )}
        {large && !waiting && (
          <Modal large title={eventTitle(e)} onClose={() => zoom(false)}>
            <div className="full-event">
              <Details e={e} full />
            </div>
          </Modal>
        )}
      </div>
    </article>
  )
}
function Filter({
  query,
  change,
  label,
  children,
}: {
  query: string
  change: (s: string) => void
  label: string
  children?: ReactNode
}) {
  return (
    <div className="inspection-filter">
      <label>
        <Search size={14} />
        <input
          type="search"
          value={query}
          placeholder={children ? tr('Szukaj…') : label}
          aria-label={label}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {children}
    </div>
  )
}
function Progress({ t }: { t: Turn }) {
  const steps = t.steps ?? []
  const done = steps.filter((row) => row.status === 'completed').length
  const usage = t.usage
  return (
    <>
      {usage && (
        <div className="inspect-usage">
          <div>
            {tr('Tokeny rozmowy')} <b>{usage.total.toLocaleString(locale())}</b>
          </div>
          <div>
            {usage.window ? tr('Kontekst') : tr('Ostatnie wywołanie')}{' '}
            <b>
              {usage.last.toLocaleString(locale())}
              {usage.window && ' / ' + usage.window.toLocaleString(locale())}
            </b>
          </div>
          {usage.window && (
            <progress value={usage.last} max={usage.window} aria-label={tr('Wykorzystanie kontekstu')} />
          )}
        </div>
      )}
      {steps.length > 0 && (
        <details className="inspect-plan" open>
          <summary>
            {tr('Plan działania ·')} {done}/{steps.length}
          </summary>
          <progress value={done} max={steps.length} aria-label={tr('Ukończone kroki')} />
          {t.explanation && <p>{t.explanation}</p>}
          <ol>
            {steps.map((row, i) => (
              <li key={i} className={row.status}>
                <span aria-label={title()[row.status] || tr('Oczekuje')}>
                  {row.status === 'completed' ? '✓' : row.status === 'inProgress' ? '→' : '○'}
                </span>
                {row.step}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  )
}
function Timeline({ t, waiting, follow }: { t: Turn; waiting: boolean; follow: boolean }) {
  const [query, change] = useState('')
  const [kind, setKind] = useState('')
  const needle = useDeferredValue(query.trim().toLocaleLowerCase(locale()))
  const events: EventItem[] = [
    ...t.events,
    ...t.messages
      .filter((m) => m.steer)
      .map((m): EventItem => ({
        kind: 'info',
        id: 's-' + m.id,
        at: m.at,
        status: 'completed',
        title: tr('Dodano wskazówkę'),
        detail: m.text,
      })),
  ]
  const visible = events
    .filter((e) => {
      if (
        kind === 'errors'
          ? !['failed', 'declined', 'interrupted'].includes(e.status) && !e.code
          : kind && e.kind !== kind
      )
        return false
      return (
        !needle ||
        [eventTitle(e), e.output, e.detail, title()[e.status], ...(e.files?.map((f) => f.path) ?? [])].some(
          (v) => v?.toLocaleLowerCase(locale()).includes(needle),
        )
      )
    })
    .sort((a, b) => a.at - b.at)
  const optIn = useRef(true)
  const view = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = view.current?.parentElement
    if (!el) return
    optIn.current = true
    const update = () => {
      optIn.current = el.scrollHeight - el.scrollTop - el.clientHeight < 38
    }
    el.addEventListener('scroll', update)
    return () => el.removeEventListener('scroll', update)
  }, [t.id])
  useLayoutEffect(() => {
    const el = view.current?.parentElement
    if (el && follow && !kind && !query && optIn.current && t.status === 'inProgress')
      el.scrollTop = el.scrollHeight
  }, [t.events, t.status, follow, kind, query])
  const Icon =
    t.status === 'completed'
      ? CircleCheck
      : t.status === 'inProgress'
        ? LoaderCircle
        : t.status === 'failed'
          ? CircleX
          : Clock3
  return (
    <div className="timeline" ref={view}>
      <Progress t={t} />
      {!!events.length && (
        <Filter query={query} change={change} label={tr('Szukaj w przebiegu')}>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr('Rodzaj zdarzeń')}>
            <option value="">{tr('Wszystkie')}</option>
            <option value="cmd">{tr('Polecenia')}</option>
            <option value="tool">{tr('Narzędzia')}</option>
            <option value="file">{tr('Pliki')}</option>
            <option value="decision">{tr('Decyzje')}</option>
            <option value="errors">{tr('Problemy')}</option>
            <option value="plan">{tr('Plany')}</option>
            <option value="info">{tr('Informacje')}</option>
          </select>
        </Filter>
      )}
      <article className="entry">
        <span className="mark">
          <Radio size={15} />
        </span>
        <div>
          <b>{tr('Wysłano zadanie')}</b>
          <small>{ago(t.start)}</small>
        </div>
      </article>
      {!visible.length && (query || kind) && (
        <p className="inspect-none">{tr('Brak pasujących zdarzeń.')}</p>
      )}
      {visible.map((e) => (
        <Entry key={e.id} e={e} waiting={waiting} />
      ))}
      <article className={'entry end ' + t.status}>
        <span className="mark">
          <Icon className={t.status === 'inProgress' ? 'spin' : ''} size={16} />
        </span>
        <div>
          <b>
            {t.status === 'inProgress'
              ? waiting
                ? tr('Czeka na decyzję')
                : tr('Agent pracuje')
              : title()[t.status] || t.status}
          </b>
          {t.end && (
            <small>
              {time(t.end)} · {Math.max(0, Math.round((t.end - t.start) / 1000))} {tr('s')}
            </small>
          )}
          {t.error && <p className="error">{diagnostic(t.error)}</p>}
        </div>
      </article>
    </div>
  )
}
function RequestCard({
  a,
  count,
  report,
}: {
  a: Approval
  count: number
  report: (message: string) => void
}) {
  const [answers, write] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const question = a.type === 'question'
  const submit = async (allow: boolean) => {
    if (pending) return
    setPending(true)
    try {
      const result = await window.luneta.decide(a.key, allow, answers)
      if (result) {
        report(result)
        setPending(false)
      }
    } catch {
      report(tr('Nie udało się przekazać decyzji. Sprawdź połączenie z CLI.'))
      setPending(false)
    }
  }
  return (
    <div className="approval" role="region" aria-label={tr('Prośba agenta')}>
      <header>
        {question ? <CircleHelp size={17} /> : <ShieldCheck size={17} />}
        <b>{question ? tr('Potrzebna odpowiedź') : tr('Potrzebna zgoda')}</b>
        {count > 1 && <span>1 / {count}</span>}
      </header>
      <div className="request-body">
        <strong>{diagnostic(a.title)}</strong>
        <p>{label(a.scope)}</p>
        {a.reason && <p className="reason">{a.reason}</p>}
        {a.cwd && (
          <div className="location">
            <FolderClosed size={13} />
            {a.cwd}
          </div>
        )}
        {a.detail && (
          <pre className="snippet">
            {a.detail
              .split('\n')
              .map((line) => line.replace(/^(Sieć:|Środowisko:|Katalog:) /, (_, k) => label(k) + ' '))
              .join('\n')}
          </pre>
        )}
        {a.files?.map((file, i) => (
          <Patch key={i} file={file} />
        ))}
        {a.canAllow &&
          a.questions?.map((q) => (
            <div key={q.id} className="question">
              <b>{q.title}</b>
              {q.options.map((o) => (
                <button
                  key={o.label}
                  title={o.description}
                  className={o.label === answers[q.id] ? 'selected' : ''}
                  onClick={() => write({ ...answers, [q.id]: o.label })}
                >
                  {o.label}
                </button>
              ))}
              <input
                aria-label={q.title}
                placeholder={tr('Twoja odpowiedź')}
                maxLength={8000}
                value={Object.hasOwn(answers, q.id) ? answers[q.id] : ''}
                onChange={(e) => write({ ...answers, [q.id]: e.target.value })}
              />
            </div>
          ))}
        {!a.canAllow && (
          <p>{tr('Brak pełnego zakresu lub nieobsługiwany formularz. Zezwolenie jest wyłączone.')}</p>
        )}
      </div>
      <footer>
        <button className="secondary" disabled={pending} onClick={() => submit(false)}>
          <X size={15} />
          {question ? tr('Pomiń') : tr('Odrzuć')}
        </button>
        <button
          className="primary"
          disabled={
            !a.canAllow ||
            pending ||
            !!a.questions?.some((q) => !Object.hasOwn(answers, q.id) || !answers[q.id]?.trim())
          }
          onClick={() => submit(true)}
        >
          <Check size={16} />
          {question ? tr('Odpowiedz') : tr('Zezwól')}
        </button>
      </footer>
    </div>
  )
}
function Empty({ icon, heading, children }: { icon: ReactNode; heading: string; children: ReactNode }) {
  return (
    <div className="empty-side">
      <span>{icon}</span>
      <b>{heading}</b>
      <p>{children}</p>
    </div>
  )
}
function FilesView({ t }: { t: Turn }) {
  const [query, change] = useState('')
  const needle = useDeferredValue(query.trim().toLocaleLowerCase(locale()))
  const edits = t.events.filter((e) => e.kind === 'file' && e.files?.length)
  const visible = edits
    .map((e) => ({
      ...e,
      files: e.files!.filter(
        (f) => !needle || (f.path + ' ' + (f.move || '')).toLocaleLowerCase(locale()).includes(needle),
      ),
    }))
    .filter((e) => e.files.length)
  const counts = summarizeChanges(t)
  if (!edits.length && !t.diff)
    return (
      <Empty icon={<Files />} heading={tr('Brak zmian')}>
        {tr('Tutaj pojawią się różnice przesłane przez CLI dla tego zadania.')}
      </Empty>
    )
  return (
    <>
      {counts && (
        <div
          className="inspect-summary"
          title={t.diff ? tr('Łączna różnica CLI') : tr('Suma zapisanych edycji')}
        >
          <b>
            {counts.files > 0 ? tr('Pliki ·') + ' ' + counts.files : tr('Zmiany')}
            {counts.truncated && ' (fragment)'}
          </b>
          <span className="counts">
            <span>+{counts.plus}</span>
            <span>−{counts.minus}</span>
          </span>
        </div>
      )}
      {edits.length > 0 && <Filter query={query} change={change} label={tr('Filtruj według ścieżki')} />}
      {needle && !visible.length && <p className="inspect-none">{tr('Brak pasujących ścieżek.')}</p>}
      {visible.map((e) => (
        <div key={e.id} className={'changes ' + e.status}>
          <h4>
            {(
              {
                completed: tr('Zapisano'),
                declined: tr('Odrzucono'),
                inProgress: tr('Proponowane'),
                failed: tr('Błąd zapisu'),
              } as Record<string, string>
            )[e.status] || title()[e.status]}
          </h4>
          {e.files.map((f, i) => (
            <Patch key={f.path + i} file={f} />
          ))}
        </div>
      ))}
      {t.diff && !needle && (
        <div className="changes">
          <h4>{tr('Podsumowanie CLI')}</h4>
          <Patch
            file={{ path: tr('Łączna różnica'), diff: t.diff, kind: 'diff' }}
            expanded={!edits.length}
          />
        </div>
      )}
    </>
  )
}
export function Inspector({ s, report }: { s: State; report: (msg: string) => void }) {
  const [tab, choose] = useState(0),
    [selected, select] = useState('')
  useEffect(() => {
    select('')
  }, [s.tabId, s.thread, s.turns.at(-1)?.id])
  useLayoutEffect(() => {
    const showQueue = () => choose(3)
    window.addEventListener('luneta:queue', showQueue)
    return () => window.removeEventListener('luneta:queue', showQueue)
  }, [])
  const t = s.turns.find((t) => t.id === selected) || s.turns.at(-1)
  const count = new Set(
    t?.events
      .filter((x) => x.kind === 'file' && x.status === 'completed')
      .flatMap((x) => x.files?.map((f) => f.path) || []),
  ).size
  const a = s.approvals[0]
  const tabs = [
    { label: tr('Przebieg'), Icon: Activity, count: 0 },
    { label: tr('Agenci'), Icon: Orbit, count: t?.agents?.length ?? 0 },
    { label: tr('Zmiany'), Icon: GitCompareArrows, count },
    { label: tr('Kolejka'), Icon: ListOrdered, count: s.queue.length },
  ]
  return (
    <aside className="inspect">
      <nav className="tabs" aria-label={tr('Szczegóły zadania')}>
        {tabs.map(({ label, Icon, count }, i) => (
          <button
            key={label}
            className={tab === i ? 'on' : ''}
            aria-pressed={tab === i}
            onClick={() => choose(i)}
            title={label + (count ? ' · ' + count : '')}
          >
            <Icon size={15} />
            {label}
            {count > 0 && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
          </button>
        ))}
      </nav>
      {a && <RequestCard key={a.key} a={a} count={s.approvals.length} report={report} />}
      {tab !== 3 && s.turns.length > 1 && (
        <div className="turns-picker">
          <Selector
            kind="turn"
            label={tr('Zadanie do podglądu')}
            value={t?.id || ''}
            change={select}
            items={[...s.turns].reverse().map((row, i) => ({
              key: row.id,
              label:
                (i === 0 ? tr('Ostatnie') : ago(row.start)) +
                ' · ' +
                (row.messages.find((m) => m.who === 'user')?.text || tr('Zadanie')).slice(0, 90),
            }))}
          />
        </div>
      )}
      <div className="inspect-body scroll" key={tab === 3 ? 'queue' : tab + '-' + s.tabId + '-' + t?.id}>
        {tab === 3 ? (
          <QueuePanel s={s} report={report} />
        ) : tab === 1 ? (
          <AgentsView
            t={t}
            fx={s.prefs.fx}
            waiting={!!a}
            model={s.model || s.draft.model || s.models.find((m) => m.default)?.name}
          />
        ) : !t ? (
          tab === 0 ? (
            <>
              <Empty icon={<Orbit size={31} />} heading={tr('Przebieg zadania')}>
                {tr('Tutaj pojawią się polecenia, wyniki narzędzi i prośby o zgodę.')}
              </Empty>
              <div className="tips">
                <b>{tr('Przydatne skróty')}</b>
                <div>
                  {tr('Znajdź rozmowę')} <kbd>Ctrl K</kbd>
                </div>
                <div>
                  {tr('Przejdź do czatu')} <kbd>Ctrl L</kbd>
                </div>
                <div>
                  {tr('Tryb skupienia')} <kbd>Ctrl .</kbd>
                </div>
                <div>
                  {tr('Otwórz kolejkę')} <kbd>Ctrl Q</kbd>
                </div>
                <p>
                  <MessageSquarePlus size={16} /> {tr('Podczas pracy agenta wpisz wskazówkę i naciśnij')}{' '}
                  {s.prefs.enter === 'ctrl' ? 'Ctrl + Enter' : 'Enter'}.
                </p>
              </div>
            </>
          ) : (
            <Empty icon={<Files size={24} />} heading={tr('Brak zmian')}>
              {tr('Po edycji pliku zobaczysz tutaj różnice.')}
            </Empty>
          )
        ) : tab === 0 ? (
          <Timeline t={t} waiting={!!a} follow={s.prefs.follow} />
        ) : (
          <FilesView t={t} />
        )}
      </div>
      <footer
        className="policy"
        title={
          s.permissions.split(' · ').map(label).join(' · ') ||
          tr('O uprawnieniach i wymaganych zgodach decyduje profil CLI.')
        }
      >
        {s.connection === 'offline' ? (
          <Unplug size={15} />
        ) : s.fullAccess ? (
          <AlertTriangle size={15} />
        ) : (
          <ShieldCheck size={16} />
        )}
        <span>{s.permissions.split(' · ').map(label).join(' · ') || tr('Uprawnienia profilu CLI')}</span>
      </footer>
    </aside>
  )
}
