import { LanguageButton } from './language.tsx'
import { tr } from '../i18n.ts'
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
  Smartphone,
} from 'lucide-react'
import { version, type State, type Prefs } from '../shared.ts'
import { Modal } from './format.tsx'
import { previewEffect } from './effects.tsx'
import { Profiles } from './profiles.tsx'
import { UpdateCenter, useInstallBlock, useInstalling } from './updates.tsx'
import { RemoteCenter } from './remote.tsx'
const levels = (): Record<string, string> => ({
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
  useInstallBlock(name || text || edit >= 0 ? tr('Zapisz lub anuluj edycję szablonu.') : '')
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0)
  }, [tab])
  const change = (v: Partial<Prefs>) => save({ ...p, ...v })
  const model = s.models.find((m) => m.name === p.model) || s.models.find((m) => m.default) || s.models[0]
  const sections = [
    tr('Wygląd'),
    /astra/i.test(model?.name || '') ? tr('Praca z Astrą') : tr('Praca z AI'),
    tr('Animacje'),
    tr('Szablony'),
    tr('Prywatność'),
  ]
  const icons = [Palette, Keyboard, Sparkles, NotebookPen, ShieldCheck]
  if (s.profiles) {
    sections.push(tr('Dostawcy i profile'))
    icons.push(Cable)
  }
  sections.push(tr('Aktualizacje i zmiany'))
  icons.push(CloudDownload)
  sections.push(tr('Dostęp zdalny'))
  icons.push(Smartphone)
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
    <Modal title={tr('Ustawienia Lunety')} onClose={close} locked={installing}>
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
              <div className="pref-row">
                <span>{tr('Język')}</span>
                <LanguageButton disabled={installing} />
              </div>
              {select(
                tr('Motyw'),
                p.system ? 'system' : p.theme,
                { dark: tr('Ciemny'), light: tr('Jasny'), system: tr('Systemowy') },
                (v) => change(v === 'system' ? { system: true } : { theme: v, system: false }),
              )}
              <div className="pref-row">
                {tr('Akcent')}{' '}
                <div className="swatches">
                  {(['iris', 'sea', 'coral'] as const).map((accent, i) => (
                    <button
                      key={accent}
                      title={[tr('Irys'), tr('Morski'), tr('Koralowy')][i]}
                      aria-pressed={p.accent === accent}
                      style={{ background: ['#8c7df7', '#32b5ae', '#f07f79'][i] }}
                      onClick={() => change({ accent })}
                    />
                  ))}
                </div>
              </div>
              <label className="pref-row">
                <span>
                  {tr('Tekst rozmowy ·')} {p.size} px
                </span>
                <input
                  type="range"
                  min="12"
                  max="22"
                  value={p.size}
                  onChange={(e) => change({ size: +e.target.value })}
                />
              </label>
              {toggle(tr('Widok kompaktowy'), p.compact, (compact) => change({ compact }))}
              <div className="sample" style={{ fontSize: p.size }}>
                {tr('Jak działa ten projekt?')}
              </div>
              <button
                className="secondary"
                onClick={() => change({ left: 250, right: 338, panels: [true, true, true] })}
              >
                {tr('Przywróć układ paneli')}
              </button>
            </>
          )}
          {tab === 1 && (
            <>
              {select(
                tr('Model nowych rozmów'),
                p.model,
                { '': tr('Z profilu'), ...Object.fromEntries(s.models.map((m) => [m.name, m.name])) },
                (model) => change({ model, effort: '' }),
              )}
              {select(
                tr('Poziom rozumowania'),
                p.effort,
                {
                  '': tr('Z profilu'),
                  ...Object.fromEntries((model?.efforts || []).map((x) => [x, levels()[x] || x])),
                },
                (effort) => change({ effort }),
              )}
              <p>
                {tr('O podziale zadania między agentów decyduje model i konfiguracja CLI.')}{' '}
                {model?.efforts.includes('ultra') && ' ' + tr('Sam wybór Ultra tego nie gwarantuje.')}
              </p>
              {select(tr('Wyślij wiadomość'), p.enter, { enter: 'Enter', ctrl: 'Ctrl + Enter' }, (enter) =>
                change({ enter }),
              )}
              {toggle(tr('Przewijaj do nowych wiadomości'), p.follow, (follow) => change({ follow }))}
              <h3>{tr('Skróty klawiszowe')}</h3>
              {[
                [tr('Nowa karta'), 'Ctrl + N'],
                [tr('Następna karta'), 'Ctrl + Tab'],
                [tr('Zamknij kartę'), 'Ctrl + W'],
                [tr('Centrum pracy'), 'Ctrl + Shift + K'],
                [tr('Znajdź rozmowę'), 'Ctrl + K'],
                [tr('Szukaj w rozmowie'), 'Ctrl + F'],
                [tr('Kolejka'), 'Ctrl + Q'],
                [tr('Tryb skupienia'), 'Ctrl + .'],
                [tr('Ustawienia'), 'Ctrl + ,'],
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
                    {levels()[level]}
                  </button>
                ))}
              </div>
              <p>{tr('Podgląd działa lokalnie, bez wysyłania zadania.')}</p>
              {select(
                tr('Intensywność'),
                fx.intensity,
                { low: tr('Subtelna'), high: tr('Pełna') },
                (intensity) => change({ fx: { ...fx, intensity } }),
              )}
              {(
                [
                  ['preview', tr('Efekt wyboru trybu')],
                  ['cinematic', tr('Animacja przy rozpoczęciu zadania')],
                  ['border', tr('Świetlna ramka')],
                  ['particles', tr('Cząsteczki')],
                  ['map', tr('Mapa agentów')],
                  ['sound', tr('Dźwięk uruchomienia')],
                  ['eco', tr('Oszczędzaj energię na baterii')],
                ] as const
              ).map(([key, title]) => (
                <div key={key}>{toggle(title, fx[key], (v) => change({ fx: { ...fx, [key]: v } }))}</div>
              ))}
            </>
          )}
          {tab === 3 && (
            <>
              <p>
                {tr(
                  'Wstawiaj gotowe polecenia z menu w polu wiadomości. Szablony są częścią lokalnych ustawień. Nie umieszczaj w nich danych poufnych.',
                )}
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
                    title={tr('Usuń szablon')}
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
                placeholder={tr('Nazwa szablonu')}
                aria-label={tr('Nazwa szablonu')}
                maxLength={60}
                value={name}
                onChange={(e) => label(e.target.value)}
              />
              <textarea
                className="pref-field scroll"
                placeholder={tr('Treść polecenia')}
                aria-label={tr('Treść szablonu')}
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
                {edit < 0 ? tr('Dodaj szablon') : tr('Zapisz zmiany')}
              </button>{' '}
              {(edit >= 0 || name || text) && (
                <button className="secondary" onClick={reset}>
                  {tr('Anuluj')}
                </button>
              )}
            </>
          )}
          {tab === 4 && (
            <>
              {toggle(
                tr('Zapisuj szkice i kolejkę'),
                p.storeDrafts,
                (v) => {
                  if (v) change({ storeDrafts: true })
                  else confirm('off')
                },
                tr(
                  'Szyfrowanie w profilu Windows obejmuje otwarte karty, szkice, załączniki i kolejkę. Historia rozmów pozostaje w CLI.',
                ),
              )}
              {ask ? (
                <div className="sample">
                  <p>
                    {ask === 'off'
                      ? tr(
                          'Usunąć zapis kart, szkiców i kolejki z dysku? Pozostaną dostępne do zamknięcia aplikacji.',
                        )
                      : tr('Usunąć szkice ze wszystkich kart? Zadania w kolejce pozostaną bez zmian.')}
                  </p>
                  <button className="secondary" onClick={() => confirm('')}>
                    {tr('Anuluj')}
                  </button>{' '}
                  <button
                    className="primary"
                    onClick={() => {
                      if (ask === 'off') change({ storeDrafts: false })
                      else void window.luneta.clearDrafts().then(report)
                      confirm('')
                    }}
                  >
                    {tr('Potwierdź')}
                  </button>
                </div>
              ) : (
                <button className="secondary" onClick={() => confirm('clear')}>
                  {tr('Wyczyść szkice')}
                </button>
              )}
              <h3>{tr('Powiadomienia poza oknem')}</h3>
              {(
                [
                  ['done', tr('Zakończenie pracy')],
                  ['errors', tr('Błąd lub przerwanie')],
                  ['decisions', tr('Potrzebna decyzja')],
                ] as const
              ).map(([key, title]) => (
                <div key={key}>
                  {toggle(title, p.notifications[key], (v) =>
                    change({ notifications: { ...p.notifications, [key]: v } }),
                  )}
                </div>
              ))}
              <p>{tr('Powiadomienia nie zawierają treści rozmowy ani nazw plików.')}</p>
            </>
          )}
          {s.profiles && (
            <div hidden={tab !== 5}>
              <Profiles profiles={s.profiles} running={!!s.runningTab || !!s.active} />
            </div>
          )}
          {tab === updatesIndex && <UpdateCenter s={s} close={close} report={report} />}
          {tab === updatesIndex + 1 && <RemoteCenter report={report} />}
        </div>
      </div>
    </Modal>
  )
}
