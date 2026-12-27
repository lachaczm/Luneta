import { useLayoutEffect, useRef, useState } from 'react'
import {
  Palette,
  Sparkles,
  Keyboard,
  NotebookPen,
  ShieldCheck,
  Trash2,
  Play,
  Plus,
  Cable,
  CloudDownload,
} from 'lucide-react'
import { version, type State, type Prefs } from '../shared.ts'
import { Modal } from './format.tsx'
import { previewEffect } from './effects.tsx'
import { Profiles } from './profiles.tsx'
import { UpdateCenter, useInstallBlock, useInstalling } from './updates.tsx'
const levels: Record<string, string> = {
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
export function Settings({
  s,
  initial,
  prefs: p,
  save,
  close,
  preview,
  report,
}: {
  s: State
  initial: true | 'profiles' | 'updates'
  prefs: Prefs
  save: (p: Prefs) => void
  close: () => void
  preview: () => void
  report: (s: string) => void
}) {
  const updatesIndex = s.profiles ? 6 : 5
  const [tab, pick] = useState(initial === 'profiles' ? 5 : initial === 'updates' ? updatesIndex : 0),
    [ask, confirm] = useState(''),
    [name, label] = useState(''),
    [text, write] = useState(''),
    [edit, index] = useState(-1)
  const installing = useInstalling()
  useInstallBlock(name || text || edit >= 0 ? 'Zapisz lub anuluj edycję szablonu.' : '')
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0)
  }, [tab])
  const change = (v: Partial<Prefs>) => save({ ...p, ...v })
  const model = s.models.find((m) => m.name === p.model) || s.models.find((m) => m.default) || s.models[0]
  const sections = [
    'Wygląd',
    /astra/i.test(model?.name || '') ? 'Praca z Astrą' : 'Praca z AI',
    'Animacje',
    'Szablony',
    'Prywatność',
  ]
  const icons = [Palette, Keyboard, Sparkles, NotebookPen, ShieldCheck]
  if (s.profiles) {
    sections.push('Dostawcy i profile')
    icons.push(Cable)
  }
  sections.push('Aktualizacje i zmiany')
  icons.push(CloudDownload)
  const fx = p.fx
  const toggle = (title: string, value: boolean, set: (v: boolean) => void, detail = '') => (
    <label className="pref-row">
      <span>
        {title}
        {detail && <small>{detail}</small>}
      </span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => set(e.target.checked)} />
    </label>
  )
  const select = (title: string, value: string, opts: Record<string, string>, set: (val: any) => void) => (
    <label className="pref-row">
      <span>{title}</span>
      <select aria-label={title} value={value} onChange={(e) => set(e.target.value)}>
        {Object.entries(opts).map(([key, v]) => (
          <option key={key} value={key}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
  const reset = () => {
    index(-1)
    label('')
    write('')
  }
  const template = () => {
    const templates = p.templates.slice()
    templates[edit < 0 ? templates.length : edit] = { name: name.trim(), text }
    change({ templates })
    reset()
  }
  return (
    <Modal title="Ustawienia Lunety" onClose={close} locked={installing}>
      <div className="settings">
        <nav>
          {sections.map((name, i) => {
            const Icon = icons[i]
            return (
              <button
                key={name}
                disabled={installing}
                aria-pressed={tab === i}
                onClick={() => {
                  pick(i)
                  confirm('')
                }}
              >
                <Icon size={16} />
                {name}
              </button>
            )
          })}
          <small>Luneta {version}</small>
        </nav>
        <div className="pref-page scroll" ref={page}>
          <h2>{sections[tab]}</h2>
          {tab === 0 && (
            <>
              {select(
                'Motyw',
                p.system ? 'system' : p.theme,
                { dark: 'Ciemny', light: 'Jasny', system: 'Systemowy' },
                (v) => change(v === 'system' ? { system: true } : { theme: v, system: false }),
              )}
              <div className="pref-row">
                Akcent
                <div className="swatches">
                  {(['iris', 'sea', 'coral'] as const).map((accent, i) => (
                    <button
                      key={accent}
                      title={['Irys', 'Morski', 'Koralowy'][i]}
                      aria-pressed={p.accent === accent}
                      style={{ background: ['#8c7df7', '#32b5ae', '#f07f79'][i] }}
                      onClick={() => change({ accent })}
                    />
                  ))}
                </div>
              </div>
              <label className="pref-row">
                <span>Tekst rozmowy · {p.size} px</span>
                <input
                  type="range"
                  min="12"
                  max="22"
                  value={p.size}
                  onChange={(e) => change({ size: +e.target.value })}
                />
              </label>
              {toggle('Widok kompaktowy', p.compact, (compact) => change({ compact }))}
              <div className="sample" style={{ fontSize: p.size }}>
                Jak działa ten projekt?
              </div>
              <button
                className="secondary"
                onClick={() => change({ left: 250, right: 338, panels: [true, true, true] })}
              >
                Przywróć układ paneli
              </button>
            </>
          )}
          {tab === 1 && (
            <>
              {select(
                'Model nowych rozmów',
                p.model,
                { '': 'Z profilu', ...Object.fromEntries(s.models.map((m) => [m.name, m.name])) },
                (model) => change({ model, effort: '' }),
              )}
              {select(
                'Poziom rozumowania',
                p.effort,
                {
                  '': 'Z profilu',
                  ...Object.fromEntries((model?.efforts || []).map((x) => [x, levels[x] || x])),
                },
                (effort) => change({ effort }),
              )}
              <p>
                O podziale zadania między agentów decyduje model i konfiguracja CLI.
                {model?.efforts.includes('ultra') && ' Sam wybór Ultra tego nie gwarantuje.'}
              </p>
              {select('Wyślij wiadomość', p.enter, { enter: 'Enter', ctrl: 'Ctrl + Enter' }, (enter) =>
                change({ enter }),
              )}
              {toggle('Przewijaj do nowych wiadomości', p.follow, (follow) => change({ follow }))}
              <h3>Skróty klawiszowe</h3>
              {[
                ['Nowa karta', 'Ctrl + N'],
                ['Następna karta', 'Ctrl + Tab'],
                ['Zamknij kartę', 'Ctrl + W'],
                ['Znajdź rozmowę', 'Ctrl + K'],
                ['Szukaj w rozmowie', 'Ctrl + F'],
                ['Kolejka', 'Ctrl + Q'],
                ['Tryb skupienia', 'Ctrl + .'],
                ['Ustawienia', 'Ctrl + ,'],
              ].map(([title, key]) => (
                <div key={key} className="hotkey">
                  {title}
                  <kbd>{key}</kbd>
                </div>
              ))}
            </>
          )}
          {tab === 2 && (
            <>
              <div className="previews">
                {['ultra', 'persistent'].map((level) => (
                  <button
                    key={level}
                    disabled={!!s.approvals.length}
                    onClick={() => {
                      preview()
                      close()
                      setTimeout(() => previewEffect(level, true), 75)
                    }}
                  >
                    <Play size={15} />
                    {levels[level]}
                  </button>
                ))}
              </div>
              <p>Podgląd działa lokalnie, bez wysyłania zadania.</p>
              {select('Intensywność', fx.intensity, { low: 'Subtelna', high: 'Pełna' }, (intensity) =>
                change({ fx: { ...fx, intensity } }),
              )}
              {(
                [
                  ['preview', 'Efekt wyboru trybu'],
                  ['cinematic', 'Animacja przy rozpoczęciu zadania'],
                  ['border', 'Świetlna ramka'],
                  ['particles', 'Cząsteczki'],
                  ['map', 'Mapa agentów'],
                  ['sound', 'Dźwięk uruchomienia'],
                  ['eco', 'Oszczędzaj energię na baterii'],
                ] as const
              ).map(([key, title]) => (
                <div key={key}>{toggle(title, fx[key], (v) => change({ fx: { ...fx, [key]: v } }))}</div>
              ))}
            </>
          )}
          {tab === 3 && (
            <>
              <p>
                Wstawiaj gotowe polecenia z menu w polu wiadomości. Szablony są częścią lokalnych ustawień.
                Nie umieszczaj w nich danych poufnych.
              </p>
              {p.templates.map((t, i) => (
                <div key={i} className="pref-row">
                  <button
                    onClick={() => {
                      label(t.name)
                      write(t.text)
                      index(i)
                    }}
                  >
                    {t.name}
                  </button>
                  <button
                    className="icon"
                    title="Usuń szablon"
                    onClick={() => {
                      change({ templates: p.templates.filter((_, j) => j !== i) })
                      reset()
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <input
                className="pref-field"
                placeholder="Nazwa szablonu"
                aria-label="Nazwa szablonu"
                maxLength={60}
                value={name}
                onChange={(e) => label(e.target.value)}
              />
              <textarea
                className="pref-field scroll"
                placeholder="Treść polecenia"
                aria-label="Treść szablonu"
                value={text}
                maxLength={16000}
                rows={5}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="primary"
                disabled={!name.trim() || !text.trim() || (edit < 0 && p.templates.length >= 30)}
                onClick={template}
              >
                <Plus size={15} />
                {edit < 0 ? 'Dodaj szablon' : 'Zapisz zmiany'}
              </button>{' '}
              {(edit >= 0 || name || text) && (
                <button className="secondary" onClick={reset}>
                  Anuluj
                </button>
              )}
            </>
          )}
          {tab === 4 && (
            <>
              {toggle(
                'Zapisuj szkice i kolejkę',
                p.storeDrafts,
                (v) => {
                  if (v) change({ storeDrafts: true })
                  else confirm('off')
                },
                'Szyfrowanie w profilu Windows obejmuje otwarte karty, szkice, załączniki i kolejkę. Historia rozmów pozostaje w CLI.',
              )}
              {ask ? (
                <div className="sample">
                  <p>
                    {ask === 'off'
                      ? 'Usunąć zapis kart, szkiców i kolejki z dysku? Pozostaną dostępne do zamknięcia aplikacji.'
                      : 'Usunąć szkice ze wszystkich kart? Zadania w kolejce pozostaną bez zmian.'}
                  </p>
                  <button className="secondary" onClick={() => confirm('')}>
                    Anuluj
                  </button>{' '}
                  <button
                    className="primary"
                    onClick={() => {
                      if (ask === 'off') change({ storeDrafts: false })
                      else void window.luneta.clearDrafts().then(report)
                      confirm('')
                    }}
                  >
                    Potwierdź
                  </button>
                </div>
              ) : (
                <button className="secondary" onClick={() => confirm('clear')}>
                  Wyczyść szkice
                </button>
              )}
              <h3>Powiadomienia poza oknem</h3>
              {(
                [
                  ['done', 'Zakończenie pracy'],
                  ['errors', 'Błąd lub przerwanie'],
                  ['decisions', 'Potrzebna decyzja'],
                ] as const
              ).map(([key, title]) => (
                <div key={key}>
                  {toggle(title, p.notifications[key], (v) =>
                    change({ notifications: { ...p.notifications, [key]: v } }),
                  )}
                </div>
              ))}
              <p>Powiadomienia nie zawierają treści rozmowy ani nazw plików.</p>
            </>
          )}
          {s.profiles && (
            <div hidden={tab !== 5}>
              <Profiles profiles={s.profiles} running={!!s.runningTab || !!s.active} />
            </div>
          )}
          {tab === updatesIndex && <UpdateCenter s={s} />}
        </div>
      </div>
    </Modal>
  )
}
