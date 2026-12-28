import { tr, label, diagnostic } from '../i18n.ts'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  Folder,
  LoaderCircle,
  Search,
  MessageSquare,
  SquareTerminal,
  RefreshCcw,
  Info,
} from 'lucide-react'
import type { HistoryEntry } from '../shared.ts'
import { Modal, ago, nameOf, CopyButton } from './format.tsx'

export function HistoryDialog({
  close,
  current,
  project,
  initialProject,
}: {
  close: () => void
  current: string
  project: string
  initialProject: boolean
}) {
  const [archived, archive] = useState(false),
    [local, here] = useState(initialProject)
  const [query, filter] = useState('')
  const [terminal, scope] = useState(false)
  const [rows, show] = useState<HistoryEntry[]>([])
  const [more, setMore] = useState(false)
  const [loading, load] = useState(true)
  const [opening, open] = useState('')
  const [error, warn] = useState('')
  const [index, select] = useState(0)
  const [revision, reload] = useState(0)
  const sequence = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const busy = !!opening
  async function search(append: boolean, version: number) {
    load(true)
    warn('')
    try {
      const data = await window.luneta.history(query, terminal, append, archived, local)
      if (sequence.current !== version) return
      if (data.error) {
        warn(data.error)
        return
      }
      show((prev) => {
        const combined = append ? [...prev, ...data.rows] : data.rows
        return [...new Map(combined.map((row) => [row.id, row])).values()]
      })
      setMore(data.more)
    } catch {
      if (sequence.current === version) warn(tr('Nie udało się odczytać rozmów z CLI.'))
    } finally {
      if (sequence.current === version) load(false)
    }
  }
  useEffect(() => {
    const version = ++sequence.current
    show([])
    setMore(false)
    select(0)
    load(true)
    warn('')
    const timer = setTimeout(() => void search(false, version), query ? 210 : 0)
    return () => {
      clearTimeout(timer)
      sequence.current++
    }
  }, [query, terminal, revision, archived, local])
  useEffect(() => {
    input.current?.focus()
  }, [])
  const resume = async (row: HistoryEntry) => {
    if (!row || busy || row.running || loading) return
    if (archived) {
      open(row.id)
      try {
        const e = await window.luneta.organize('unarchive', row.id)
        if (e) warn(e)
        else reload((r) => r + 1)
      } finally {
        open('')
      }
      return
    }
    if (row.id === current) {
      close()
      return
    }
    open(row.id)
    warn('')
    try {
      const err = await window.luneta.continueChat(row.id)
      if (err) warn(err)
      else close()
    } catch {
      warn(tr('Nie udało się wznowić rozmowy.'))
    } finally {
      open('')
    }
  }
  function move(delta: number) {
    const next = Math.max(0, Math.min(rows.length - 1, index + delta))
    select(next)
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <Modal
      title={tr('Rozmowy z CLI')}
      onClose={() => {
        if (!busy) close()
      }}
      locked={busy}
    >
      <div className="archive">
        <div className="lookup">
          <Search size={18} />
          <input
            ref={input}
            aria-label={tr('Wyszukaj rozmowę')}
            placeholder={tr('Szukaj po tytule lub wklej ID rozmowy…')}
            value={query}
            disabled={busy}
            maxLength={240}
            onChange={(e) => filter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                move(e.key === 'ArrowDown' ? 1 : -1)
              }
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat && rows[index]) {
                e.preventDefault()
                void resume(rows[index])
              }
            }}
          />
          <button
            className="icon"
            title={tr('Odśwież rozmowy')}
            disabled={loading || busy}
            onClick={() => reload((v) => v + 1)}
          >
            <RefreshCcw size={15} />
          </button>
        </div>
        <div className="sources">
          <button
            aria-pressed={!local && !terminal}
            disabled={busy}
            onClick={() => {
              scope(false)
              here(false)
            }}
          >
            {tr('Wszystkie projekty')}
          </button>
          {project && (
            <button aria-pressed={local} title={project} disabled={busy} onClick={() => here(!local)}>
              {tr('Ten projekt')}
            </button>
          )}
          <button aria-pressed={terminal} disabled={busy} onClick={() => scope(!terminal)}>
            <SquareTerminal size={14} />
            {tr('Z terminala')}
          </button>
          <button aria-pressed={archived} disabled={busy} onClick={() => archive(!archived)}>
            {tr('Archiwum')}
          </button>
          {loading && <LoaderCircle className="spin" size={16} />}
        </div>
        <div className="results scroll" ref={list}>
          {rows.map((row, i) => (
            <div
              key={row.id}
              className={'hit' + (i === index ? ' chosen' : '')}
              onMouseMove={() => select(i)}
            >
              <button
                className="resume"
                disabled={busy || row.running || loading}
                onClick={() => void resume(row)}
                title={row.name + '\n' + row.project + '\n' + row.id}
              >
                <span className="result-icon">
                  {row.source === 'Terminal' ? <SquareTerminal size={18} /> : <MessageSquare size={17} />}
                </span>
                <span className="result-text">
                  <b>{row.name || tr('Rozmowa bez tytułu')}</b>
                  <small>
                    <Folder size={12} />
                    <span title={row.project}>{nameOf(row.project)}</span> · {label(row.source)} ·{' '}
                    {row.id.slice(-6)}
                  </small>
                </span>
                <time>
                  {archived
                    ? tr('Przywróć')
                    : row.running
                      ? tr('W toku')
                      : row.id === current
                        ? tr('Otwarta')
                        : ago(row.at)}
                </time>
                {opening === row.id ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <ChevronRight size={15} />
                )}
              </button>
              <CopyButton text={row.id} label={tr('Kopiuj ID rozmowy')} />
            </div>
          ))}
          {!loading && !rows.length && !error && (
            <p className="no-hits">
              {query
                ? tr('Nie znaleziono rozmów. Sprawdź tytuł lub ID.')
                : tr('Brak zapisanych rozmów dla tego filtra.')}
            </p>
          )}
          {more && (
            <button
              className="secondary more"
              disabled={busy || loading}
              onClick={() => void search(true, ++sequence.current)}
            >
              {tr('Wczytaj więcej')}
            </button>
          )}
        </div>
        {error && (
          <div className="lookup-error" role="alert">
            {diagnostic(error)}
          </div>
        )}
        <p className="footnote">
          <Info size={15} />
          {archived
            ? tr('Wybierz rozmowę, aby przywrócić ją do historii projektu.')
            : tr('Rozmowa otworzy się w swoim folderze. Przed wznowieniem zakończ pracę w drugim oknie.')}
        </p>
      </div>
    </Modal>
  )
}
