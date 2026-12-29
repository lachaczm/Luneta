import { useEffect, useState } from 'react'
import { Smartphone, Link, Unlink, ShieldCheck } from 'lucide-react'
import { tr, diagnostic } from '../i18n.ts'
import type { RemoteAction, RemoteSettings } from '../remote-settings.ts'
import { useInstallBlock, useInstalling } from './updates.tsx'
import './remote.css'
export function RemoteCenter({ report }: { report: (message: string) => void }) {
  const [state, set] = useState<RemoteSettings>(),
    [busy, lock] = useState(false),
    [error, fail] = useState('')
  const installing = useInstalling()
  useInstallBlock(busy ? tr('Poczekaj na zapis dostępu zdalnego.') : '')
  useEffect(() => {
    let alive = true
    const read = () => {
      void window.luneta
        .remote({ action: 'read' })
        .then((s) => {
          if (alive) set(s)
        })
        .catch((e) => {
          if (alive) fail(String(e.message || e))
        })
    }
    read()
    const timer = setInterval(read, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  async function run(action: RemoteAction) {
    lock(true)
    fail('')
    try {
      set(await window.luneta.remote(action))
    } catch (e) {
      fail(String((e as Error).message))
      report(String((e as Error).message))
    } finally {
      lock(false)
    }
  }
  return (
    <section className="remote-center" aria-label={tr('Dostęp zdalny')}>
      <h3>
        <Smartphone size={22} />
        {tr('Luneta na Androidzie')}
      </h3>
      <p>
        {tr(
          'Korzystaj z własnego Codex CLI przez internet. Komputer musi pozostać włączony z uruchomioną Lunetą.',
        )}
      </p>
      <label className="pref-row">
        <span>
          {tr('Dostęp zdalny')}
          <small>{tr('Włącz połączenie z przekaźnikiem i udostępnij wybrane projekty.')}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={state?.enabled || false}
          disabled={busy || installing || !state?.configured}
          onChange={(e) => void run({ action: 'enable', enabled: e.target.checked })}
        />
      </label>
      <p role="status">
        <ShieldCheck size={15} /> {state ? diagnostic(state.status) : tr('Łączenie')}{' '}
        {state?.enabled && state.push ? ' · ' + tr('Powiadomienia push gotowe') : ''}
      </p>
      {state && !state.configured && (
        <p role="alert">{tr('Ta kompilacja nie ma skonfigurowanego przekaźnika.')}</p>
      )}
      {(error || state?.error) && (
        <p className="remote-error" role="alert">
          {diagnostic(error || state?.error || '')}
        </p>
      )}
      {state?.enabled && (
        <>
          {!state.push && (
            <p>{tr('Powiadomienia push są chwilowo niedostępne. Czat działa po połączeniu.')}</p>
          )}
          <h4>{tr('Udostępnione projekty')}</h4>
          <p>{tr('Telefon korzysta z aktywnego profilu i uprawnień Codexa na komputerze.')}</p>
          {!state.projects.length && <p>{tr('Najpierw otwórz projekt w Lunecie.')}</p>}
          {state.projects.map((p) => (
            <label className="pref-row" key={p.path}>
              <span>
                {p.name}
                <small>{p.path}</small>
              </span>
              <input
                type="checkbox"
                checked={p.shared}
                disabled={busy || installing}
                onChange={(e) =>
                  void run({
                    action: 'projects',
                    paths: state.projects
                      .filter((x) => (x.path === p.path ? e.target.checked : x.shared))
                      .map((x) => x.path),
                  })
                }
              />
            </label>
          ))}
          <h4>{tr('Parowanie telefonu')}</h4>
          <p>
            {tr('Zainstaluj Lunetę Android z wydania GitHub, zeskanuj kod i potwierdź urządzenie poniżej.')}
          </p>
          <button
            className="primary"
            disabled={busy || installing || !state.projects.some((p) => p.shared)}
            onClick={() => void run({ action: 'pair' })}
          >
            <Link size={15} />
            {tr('Pokaż nowy kod QR')}
          </button>
          {state.pairing && (
            <div className="remote-pairing">
              <img src={state.pairing.qr} alt={tr('Kod parowania telefonu')} />
              <p>
                {tr(
                  'Kod jest jednorazowy i wygasa po pięciu minutach. Udostępnij go tylko swojemu urządzeniu.',
                )}
              </p>
              <button className="secondary" onClick={() => void window.luneta.copy(state.pairing!.text)}>
                {tr('Kopiuj dane parowania')}
              </button>
            </div>
          )}
          <h4>{tr('Urządzenia')}</h4>
          {!state.devices.length && <p>{tr('Brak sparowanych urządzeń.')}</p>}
          {state.devices.map((d) => (
            <div className="remote-device" key={d.id}>
              <span>
                <b>{d.name}</b>
                <small>
                  {d.approved ? tr('Sparowane') : tr('Oczekuje na potwierdzenie')} ·{' '}
                  {d.online ? tr('Połączony') : tr('Bez połączenia')}
                </small>
              </span>
              <div>
                {!d.approved && (
                  <button
                    className="primary"
                    disabled={busy || installing || !d.online}
                    onClick={() => void run({ action: 'approve', id: d.id })}
                  >
                    {tr('Potwierdź urządzenie')}
                  </button>
                )}
                <button
                  className="secondary"
                  disabled={busy || installing}
                  onClick={() => void run({ action: 'revoke', id: d.id })}
                >
                  <Unlink size={14} />
                  {tr('Cofnij dostęp')}
                </button>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  )
}
