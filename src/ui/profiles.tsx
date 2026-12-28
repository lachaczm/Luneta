import { LanguageButton } from './language.tsx'
import { tr, diagnostic, label } from '../i18n.ts'
import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCcw,
  SquareTerminal,
  Trash2,
} from 'lucide-react'
import type { Profile, ProfileAction, ProfileInput, ProfileResult, ProfileState } from '../profiles.ts'
import type { State } from '../shared.ts'
import { Sky } from './sky.tsx'
import { Modal } from './format.tsx'
import { UpdateBadge, UpdateCenter, UpdateNotices, useInstallBlock, useInstalling } from './updates.tsx'

export function providerName(s: State) {
  return s.profiles?.list.find((p) => p.id === s.profiles?.active)?.name || 'Codex CLI'
}

export function ProfileSetup({ s, profiles }: { s: State; profiles: ProfileState }) {
  const [updates, showUpdates] = useState(false)
  const installing = useInstalling()
  const dark = s.prefs.system ? matchMedia('(prefers-color-scheme:dark)').matches : s.prefs.theme === 'dark'
  return (
    <div id="app" className={dark ? 'dark' : 'light'} data-accent={s.prefs.accent}>
      <header className="titlebar">
        <div className="brand">
          <img alt="" src="./icon.png" />
          Luneta
          <UpdateBadge open={() => showUpdates(true)} />
        </div>
        <LanguageButton disabled={installing} />
      </header>
      <UpdateNotices open={() => showUpdates(true)} wizard />
      {updates && (
        <Modal title={tr('Aktualizacje i zmiany')} locked={installing} onClose={() => showUpdates(false)}>
          <div className="pref-page scroll setup-updates">
            <UpdateCenter s={s} />
          </div>
        </Modal>
      )}
      <main className="setup scroll">
        <div className="setup-layout">
          <div className="setup-intro">
            <Sky />
            <h1>{tr('Witaj w Lunecie')}</h1>
            <p>{tr('Połącz się ze swoim dostawcą AI. Kolejne profile dodasz w ustawieniach.')}</p>
          </div>
          <section className="setup-card" aria-labelledby="setup-title">
            <h2 id="setup-title">
              {profiles.list.length ? tr('Wybierz profil') : tr('Skonfiguruj połączenie')}
            </h2>
            <Profiles profiles={profiles} running={false} />
          </section>
        </div>
      </main>
    </div>
  )
}

function fresh(kind: Profile['kind'] = 'manual'): ProfileInput {
  return { kind, name: '', baseUrl: '', model: '', models: [] }
}

type Props = { profiles: ProfileState; running: boolean }
export function Profiles({ profiles, running }: Props) {
  const [draft, edit] = useState<ProfileInput | null>(() => (profiles.list.length ? null : fresh()))
  const [pending, wait] = useState<ProfileAction['action']>()
  const [result, show] = useState<ProfileResult>({})
  const [confirmDelete, ask] = useState('')
  const notice = useRef<HTMLDivElement>(null)
  const busy = !!pending || running || !!profiles.error
  const error = result.error || profiles.error
  const message = error || result.message
  const editing =
    draft && (draft.id || draft.name || draft.key || draft.model || draft.baseUrl || draft.localId)
  useInstallBlock(
    pending
      ? tr('Poczekaj na zakończenie operacji na profilu.')
      : editing
        ? tr('Dokończ konfigurację profilu lub anuluj zmiany.')
        : '',
  )
  useEffect(() => {
    if (message) notice.current?.scrollIntoView({ block: 'nearest' })
  }, [result, message])
  function change(next: ProfileInput | null) {
    show({})
    ask('')
    edit(next)
  }
  async function request(action: ProfileAction) {
    if (busy) return
    wait(action.action)
    show({})
    try {
      const response = await window.luneta.profile(action)
      if (!response.error) {
        if (action.action === 'models' && response.models && draft) {
          const models = response.models
          edit({ ...draft, models, model: draft.model || models[0] || '' })
        }
        if (action.action === 'save' || action.action === 'delete' || action.action === 'switch') {
          change(action.action === 'delete' && profiles.list.length === 1 ? fresh() : null)
        }
      }
      show(response)
    } catch {
      show({ error: tr('Nie udało się wykonać operacji. Spróbuj ponownie.') })
    } finally {
      wait(undefined)
    }
  }
  return (
    <div className="profiles" aria-busy={!!pending}>
      {running && <p className="profile-notice">{tr('Profile można zmieniać po zakończeniu zadania.')}</p>}
      {draft ? (
        <ProfileEditor
          draft={draft}
          profiles={profiles}
          busy={busy}
          pending={pending}
          change={change}
          request={request}
        />
      ) : (
        <>
          {profiles.list.map((p) => {
            const current = p.id === profiles.active
            const local = p.kind === 'local'
            const source = profiles.local.find((cli) => cli.id === p.localId)
            return (
              <section className="profile-entry" key={p.id} aria-label={p.name}>
                <div className="profile-entry-title">
                  {local ? <SquareTerminal size={17} /> : <KeyRound size={17} />}
                  <b>{p.name}</b>
                  {current && (
                    <span>
                      <Check size={13} />
                      {tr('Aktywny')}
                    </span>
                  )}
                </div>
                <p>
                  {local
                    ? tr('Profil CLI ·') + ' ' + (label(source?.name || '') || tr('niedostępny'))
                    : p.model}
                </p>
                <p className="profile-address">{local ? label(source?.detail || '') : p.baseUrl}</p>
                {confirmDelete === p.id ? (
                  <div className="profile-confirm">
                    <strong>
                      {tr('Usunąć profil „')}
                      {p.name}
                      {tr('”')}?
                    </strong>
                    <p>
                      {local
                        ? tr('Ustawienia i historia w CLI pozostaną bez zmian.')
                        : tr('Stracisz dostęp do tego profilu i jego historii w Lunecie.')}{' '}
                      {tr('Dane sesji pozostaną na dysku.')}
                    </p>
                    <div className="profile-actions">
                      <button className="secondary" disabled={!!pending} onClick={() => ask('')}>
                        {tr('Anuluj')}
                      </button>
                      <button
                        className="secondary profile-danger"
                        disabled={busy}
                        onClick={() => request({ action: 'delete', id: p.id })}
                      >
                        {tr('Usuń profil')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="profile-actions">
                    <button className="secondary" disabled={busy} onClick={() => change({ ...p })}>
                      <Pencil size={14} />
                      {tr('Edytuj')}
                    </button>
                    <button
                      className="secondary profile-danger"
                      disabled={busy}
                      onClick={() => {
                        show({})
                        ask(p.id)
                      }}
                    >
                      <Trash2 size={14} />
                      {tr('Usuń')}
                    </button>
                    {!current && (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => request({ action: 'switch', id: p.id })}
                      >
                        {tr('Przełącz')} <ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                )}
              </section>
            )
          })}
          <button className="secondary" disabled={busy} onClick={() => change(fresh())}>
            <Plus size={15} />
            {tr('Dodaj profil')}
          </button>
        </>
      )}
      {message && (
        <div className="profile-notice" ref={notice} role={error ? 'alert' : 'status'}>
          {error ? <AlertCircle size={16} /> : <Check size={16} />}
          {diagnostic(message)}
        </div>
      )}
    </div>
  )
}
function ProfileEditor({
  profiles,
  draft,
  change,
  busy,
  pending,
  request,
}: {
  profiles: ProfileState
  draft: ProfileInput
  change: (next: ProfileInput | null) => void
  busy: boolean
  pending?: ProfileAction['action']
  request: (action: ProfileAction) => void
}) {
  const [visible, reveal] = useState(false)
  const [testing, confirm] = useState(false)
  const confirmBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (testing) confirmBox.current?.scrollIntoView({ block: 'nearest' })
  }, [testing])
  const local = draft.kind === 'local'
  const original = profiles.list.find((p) => p.id === draft.id)
  const source = profiles.local.find((cli) => cli.id === draft.localId)
  const moved =
    !!original && !local && URL.parse(draft.baseUrl)?.href.replace(/\/+$/, '') !== original.baseUrl
  const hasKey = !!original && !moved
  const credentials = !!draft.baseUrl.trim() && (!!draft.key?.trim() || hasKey)
  const ready = !!draft.name.trim() && (local ? !!source : credentials && !!draft.model.trim())
  function update(next: Partial<ProfileInput>) {
    confirm(false)
    change({ ...draft, ...next })
  }
  function submit(action: 'save' | 'models' | 'test') {
    reveal(false)
    confirm(false)
    request({ action, input: draft })
  }
  const provider = (
    <label className="profile-field">
      {tr('Nazwa dostawcy')}{' '}
      <input
        aria-label={tr('Nazwa dostawcy')}
        placeholder={tr('Np. Moje AI')}
        maxLength={64}
        value={draft.name}
        required
        onChange={(e) => update({ name: e.target.value })}
      />
    </label>
  )
  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready && !testing) submit('save')
      }}
    >
      <fieldset disabled={busy}>
        {!original ? (
          <div className="profile-modes" role="group" aria-label={tr('Źródło połączenia')}>
            {(['manual', 'local'] as const).map((kind) => (
              <button
                type="button"
                key={kind}
                aria-pressed={draft.kind === kind}
                onClick={() => {
                  if (draft.kind === kind) return
                  reveal(false)
                  confirm(false)
                  change(fresh(kind))
                }}
              >
                {kind === 'manual' ? (
                  <>
                    <KeyRound size={16} />
                    {tr('Własne API')}
                  </>
                ) : (
                  <>
                    <SquareTerminal size={16} />
                    {tr('Profil CLI')}
                  </>
                )}
              </button>
            ))}
          </div>
        ) : (
          <b>
            {tr('Edytuj profil „')}
            {original.name}
            {tr('”')}
          </b>
        )}
        {local ? (
          <>
            <p>{tr('Wybierz konfigurację CLI na tym komputerze. Logowanie i klucze pozostają w CLI.')}</p>
            <label className="profile-field">
              {tr('Wykryty profil CLI')}{' '}
              <select
                aria-label={tr('Wykryty profil CLI')}
                required
                value={source?.id || ''}
                disabled={!profiles.local.length}
                onChange={(e) => {
                  const cli = profiles.local.find((p) => p.id === e.target.value)
                  update({ localId: cli?.id, name: label(cli?.name || '').slice(0, 64) })
                }}
              >
                <option value="">
                  {profiles.local.length && !original
                    ? tr('Wybierz profil…')
                    : tr('Nie znaleziono profilu')}
                </option>
                {profiles.local.map((cli) => (
                  <option key={cli.id} value={cli.id}>
                    {label(cli.name)}
                  </option>
                ))}
              </select>
            </label>
            {source ? (
              <p className="profile-address">{label(source.detail)}</p>
            ) : (
              (!profiles.local.length || original) && (
                <p>{tr('Sprawdź konfigurację CLI i odśwież listę. Możesz też dodać własne API.')}</p>
              )
            )}
            <button
              type="button"
              className="secondary profile-refresh"
              onClick={() => request({ action: 'scan' })}
            >
              <RefreshCcw size={14} className={pending === 'scan' ? 'spin' : ''} />
              {tr('Odśwież listę')}
            </button>
            {source && provider}
            {original && source && original.localId !== source.id && (
              <p className="profile-warning">{tr('Zmiana konfiguracji CLI utworzy osobny profil.')}</p>
            )}
          </>
        ) : (
          <>
            {provider}
            <label className="profile-field">
              {tr('Adres bazowy API')}{' '}
              <input
                aria-label={tr('Adres bazowy API')}
                type="url"
                spellCheck={false}
                required
                maxLength={2048}
                value={draft.baseUrl}
                placeholder="https://api.example.com/v1"
                onChange={(e) => {
                  reveal(false)
                  update({ baseUrl: e.target.value, key: '', models: [] })
                }}
              />
              <small>{tr('Wymagane Responses API i HTTPS. Lokalnie możesz użyć HTTP.')}</small>
            </label>
            {moved && (
              <p className="profile-warning">
                {tr('Zmiana adresu utworzy osobny profil. Wpisz klucz dla nowego adresu.')}
              </p>
            )}
            <div className="profile-field">
              <label htmlFor="provider-key">{tr('Klucz API')}</label>
              <div className="profile-control">
                <input
                  id="provider-key"
                  aria-label={tr('Klucz API')}
                  type={visible ? 'text' : 'password'}
                  autoComplete="new-password"
                  spellCheck={false}
                  maxLength={8192}
                  required={!hasKey}
                  value={draft.key || ''}
                  placeholder={
                    hasKey ? tr('Zostaw puste, aby zachować zapisany klucz') : tr('Wklej swój klucz API')
                  }
                  onChange={(e) => {
                    if (!e.target.value) reveal(false)
                    update({ key: e.target.value })
                  }}
                />
                <button
                  className="icon"
                  type="button"
                  disabled={!draft.key}
                  onClick={() => reveal(!visible)}
                  aria-label={visible ? tr('Ukryj klucz') : tr('Pokaż klucz')}
                >
                  {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div className="profile-field">
              <label htmlFor="provider-model">{tr('Model')}</label>
              <div className="profile-model">
                <div className="profile-control">
                  <input
                    id="provider-model"
                    aria-label={tr('Model')}
                    spellCheck={false}
                    required
                    maxLength={200}
                    value={draft.model}
                    placeholder={tr('Wpisz identyfikator')}
                    onChange={(e) => update({ model: e.target.value })}
                  />
                  {!!draft.models.length && (
                    <div className="profile-picker">
                      <ChevronDown size={16} />
                      <select
                        aria-label={tr('Dostępne modele')}
                        title={tr('Wybierz model z listy')}
                        value={draft.models.includes(draft.model) ? draft.model : ''}
                        onChange={(e) => update({ model: e.target.value })}
                      >
                        <option value="" disabled>
                          {tr('Wybierz model…')}
                        </option>
                        {draft.models.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="secondary"
                  disabled={!credentials}
                  onClick={() => submit('models')}
                >
                  <RefreshCcw size={14} className={pending === 'models' ? 'spin' : ''} />
                  {tr('Pobierz modele')}
                </button>
              </div>
            </div>
            <p className="profile-security">
              <LockKeyhole size={14} />
              {tr('Klucz zostanie zaszyfrowany na Twoim koncie Windows.')}
            </p>
            {testing && (
              <div className="profile-confirm" ref={confirmBox}>
                <strong>{tr('Dostawca może naliczyć opłatę.')}</strong>
                <p>
                  {tr('Wysłać krótką wiadomość testową do modelu „')}
                  {draft.model}
                  {tr('” pod adresem')} {draft.baseUrl}?
                </p>
                <div className="profile-actions">
                  <button type="button" className="secondary" onClick={() => confirm(false)}>
                    {tr('Anuluj test')}
                  </button>
                  <button type="button" className="primary" onClick={() => submit('test')}>
                    {tr('Wyślij test')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        <div className="profile-actions">
          {!!profiles.list.length && (
            <button type="button" className="secondary" onClick={() => change(null)}>
              {tr('Anuluj')}
            </button>
          )}
          {!local && (
            <button
              type="button"
              className="secondary"
              disabled={!ready || testing}
              onClick={() => {
                reveal(false)
                confirm(true)
              }}
            >
              {pending === 'test' && <LoaderCircle className="spin" size={14} />}
              {tr('Testuj połączenie')}
            </button>
          )}
          <button type="submit" className="primary" disabled={!ready || testing}>
            {tr('Zapisz i użyj')}{' '}
            {pending === 'save' ? <LoaderCircle size={15} className="spin" /> : <ArrowRight size={15} />}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
