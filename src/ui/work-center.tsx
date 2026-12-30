import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  ChevronRight,
  Folder,
  ListOrdered,
  LoaderCircle,
  MessageSquare,
  PencilLine,
  Search,
} from 'lucide-react'
import { locale, tr } from '../i18n.ts'
import type { State } from '../shared.ts'
import { Modal, nameOf } from './format.tsx'

const filters = ['Wszystkie', 'W toku', 'Decyzje', 'Błędy', 'Szkice', 'Kolejka'] as const
type Filter = (typeof filters)[number]

function statusText(status: string) {
  switch (status) {
    case 'waiting':
      return tr('Decyzje')
    case 'running':
      return tr('W toku')
    case 'completed':
      return tr('Gotowe')
    case 'failed':
      return tr('Błąd')
    case 'disconnected':
      return tr('Rozłączono')
    case 'interrupted':
      return tr('Przerwano')
    case 'idle':
      return tr('Brak aktywnego zadania')
    default:
      return tr('Nieznany stan')
  }
}

export function WorkCenter({
  s,
  open,
  queue,
  close,
}: {
  s: State
  open: (id: string) => void
  queue: () => void
  close: () => void
}) {
  const [query, search] = useState('')
  const [filter, choose] = useState<Filter>('Wszystkie')
  const [selected, select] = useState(s.tabId)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const needle = query.trim().toLocaleLowerCase(locale())
  const tabs = s.tabs
    .map((tab) => {
      const jobs = s.queue.filter((job) => job.tabId === tab.id)
      const title = tab.title || tr('Nowa rozmowa')
      const project = tab.project || tr('Bez projektu')
      const match = {
        Wszystkie: true,
        'W toku': tab.status === 'running',
        Decyzje: tab.waiting > 0,
        Błędy: tab.status === 'failed' || tab.status === 'disconnected',
        Szkice: tab.hasDraft,
        Kolejka: jobs.length > 0,
      }
      return { ...tab, title, project, jobs, match }
    })
    .filter(
      ({ title, project, thread }) =>
        !needle ||
        [title, project, thread].some((value) => value.toLocaleLowerCase(locale()).includes(needle)),
    )
  const rows = tabs.filter(({ match }) => match[filter])
  const index = Math.max(
    0,
    rows.findIndex((row) => row.id === selected),
  )
  const active = rows[index]?.id
  useEffect(() => {
    input.current?.focus()
  }, [])
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index, active, query, filter])

  return (
    <Modal title={tr('Centrum pracy')} onClose={close}>
      <div className="archive work-center">
        <div className="lookup">
          <Search size={17} />
          <input
            ref={input}
            role="combobox"
            aria-label={tr('Wyszukaj rozmowę')}
            aria-controls="work-tabs"
            aria-expanded="true"
            aria-activedescendant={active ? 'work-tab-' + active : undefined}
            placeholder={tr('Szukaj po tytule, projekcie lub ID rozmowy…')}
            maxLength={240}
            value={query}
            onChange={(e) => {
              search(e.target.value)
              select('')
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !active) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const next = index + (e.key === 'ArrowDown' ? 1 : -1)
                select(rows[(next + rows.length) % rows.length].id)
              } else if (e.key === 'Enter' && !e.repeat) {
                e.preventDefault()
                open(active)
              }
            }}
          />
        </div>
        <div className="sources" role="group" aria-label={tr('Karty rozmów')}>
          {filters.map((key) => {
            const count = tabs.filter(({ match }) => match[key]).length
            return (
              <button
                key={key}
                title={tr('Karty rozmów') + ': ' + count}
                aria-pressed={filter === key}
                onClick={() => {
                  choose(key)
                  select('')
                  input.current?.focus()
                }}
              >
                {tr(key)} <b>{count}</b>
              </button>
            )
          })}
        </div>
        <div
          className="results scroll"
          id="work-tabs"
          ref={list}
          role="listbox"
          aria-label={tr('Karty rozmów')}
        >
          {rows.map((row) => (
            <button
              key={row.id}
              role="option"
              tabIndex={-1}
              id={'work-tab-' + row.id}
              aria-selected={row.id === active}
              aria-current={row.id === s.tabId || undefined}
              className="work-tab"
              data-status={row.status}
              title={[row.title, row.project, row.thread].filter(Boolean).join('\n')}
              onClick={() => open(row.id)}
            >
              <span className="result-icon">
                {row.waiting ? (
                  <Bell size={17} />
                ) : row.match['W toku'] ? (
                  <LoaderCircle size={17} className="spin" />
                ) : (
                  <MessageSquare size={17} />
                )}
              </span>
              <span className="result-text">
                <b>{row.title}</b>
                <small>
                  <Folder size={12} />
                  <span>{nameOf(row.project)}</span>
                  {row.thread && ' · ' + row.thread.slice(-6)}
                  {row.id === s.tabId && <strong>· {tr('Bieżąca karta')}</strong>}
                </small>
              </span>
              <span className="work-details">
                <span className="work-status">
                  {statusText(row.status)}
                  {row.waiting > 0 && ': ' + row.waiting}
                </span>
                {row.hasDraft && (
                  <span className="work-chip">
                    <PencilLine size={12} /> {tr('Szkic')}
                  </span>
                )}
                {!!row.jobs.length && (
                  <span className="work-chip">
                    <ListOrdered size={13} /> {tr('Kolejka')}: {row.jobs.length}
                    {row.jobs.some((job) => job.uncertain) && <strong>{tr('Brak potwierdzenia')}</strong>}
                  </span>
                )}
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {!rows.length && (
            <p className="no-hits" role="status">
              {tr('Brak wyników')}
            </p>
          )}
        </div>
        <div className="footnote">
          <span>
            ↑ ↓ {tr('Wybierz')} · Enter {tr('Przejdź do karty')}
          </span>
          {s.paused && <strong>{tr('Wstrzymano kolejkę')}</strong>}
          <button onClick={queue}>
            <ListOrdered size={14} /> {tr('Otwórz kolejkę')} ({s.queue.length})
          </button>
        </div>
      </div>
    </Modal>
  )
}
