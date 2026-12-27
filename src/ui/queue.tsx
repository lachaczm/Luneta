import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  GripVertical,
  ListOrdered,
  Pause,
  Pencil,
  Play,
  Trash2,
} from 'lucide-react'
import type { Bridge, State } from '../shared.ts'
import { ago, nameOf } from './format.tsx'
import { useInstallBlock } from './updates.tsx'
import './queue.css'

type Confirm = { action: 'delete' | 'retry' | 'clear'; id: string }
function ConfirmButtons({
  pending,
  action,
  cancel,
  confirm,
}: {
  pending: boolean
  action: Confirm['action']
  cancel: () => void
  confirm: () => void
}) {
  return (
    <div className="queue-confirm" role="group" aria-label="Potwierdzenie">
      <p>
        {action === 'clear'
          ? 'Usunąć wszystkie oczekujące zadania?'
          : action === 'delete'
            ? 'Usunąć zadanie z kolejki?'
            : 'CLI mógł już przyjąć zadanie. Sprawdź rozmowę, aby uniknąć powtórzenia. Ponowić wysyłkę i wznowić kolejkę?'}
      </p>
      <button className="secondary" onClick={cancel} disabled={pending}>
        Anuluj
      </button>
      <button className="primary" onClick={confirm} disabled={pending}>
        {action === 'retry' ? 'Tak, ponów' : action === 'delete' ? 'Tak, usuń' : 'Tak, wyczyść'}
      </button>
    </div>
  )
}

export function QueuePanel({ s, report }: { s: State; report: (message: string) => void }) {
  const [editor, edit] = useState<{ id: string; text: string }>()
  const [confirm, ask] = useState<Confirm>()
  const [moving, drag] = useState('')
  const [over, highlight] = useState('')
  const [pending, lock] = useState(false)
  useInstallBlock(
    editor ? 'Zapisz lub anuluj edycję zadania w kolejce.' : pending ? 'Poczekaj na zapis kolejki.' : '',
  )
  const [notice, announce] = useState('')
  const busy = useRef(false)
  const running = s.tabs.find((t) => t.id === s.runningTab)
  const uncertain = s.queue.some((job) => job.uncertain)
  const order = s.queue.map((job) => job.id).join('|')
  useEffect(() => {
    ask(undefined)
    drag('')
    highlight('')
  }, [order])
  useEffect(() => {
    if (editor && !s.queue.some((q) => q.id === editor.id)) edit(undefined)
  }, [s.queue, editor])
  const control = async (...params: Parameters<Bridge['control']>) => {
    if (busy.current) return false
    busy.current = true
    lock(true)
    try {
      const error = await window.luneta.control(...params)
      if (error) {
        report(error)
        return false
      }
      if (params[0] === 'move') announce('Pozycja po zmianie · ' + (Number(params[2]) + 1))
      ask(undefined)
      return true
    } catch {
      report('Nie udało się zmienić kolejki. Sprawdź stan aplikacji.')
      return false
    } finally {
      busy.current = false
      lock(false)
    }
  }
  const startEdit = async (id: string, text: string) => {
    if (!s.paused && !(await control('pause'))) return
    ask(undefined)
    edit({ id, text })
  }
  const save = async () => {
    if (editor?.text.trim() && (await control('edit', editor.id, editor.text))) edit(undefined)
  }
  const tabLink = (id: string) => {
    const tab = s.tabs.find((t) => t.id === id)
    if (!tab) return <span>Nie znaleziono karty</span>
    const label = [nameOf(tab.project), tab.title].filter(Boolean).join(' · ')
    return (
      <button
        className="queue-link"
        title={tab.project + ' · ' + tab.title}
        aria-label={'Przejdź do karty ' + label}
        onClick={async () => {
          try {
            const error = await window.luneta.selectTab(id)
            if (error) report(error)
          } catch {
            report('Nie udało się przejść do karty zadania.')
          }
        }}
      >
        <span>{label}</span>
        <ArrowUpRight size={13} />
      </button>
    )
  }
  const confirmation = confirm && (
    <ConfirmButtons
      pending={pending}
      action={confirm.action}
      cancel={() => ask(undefined)}
      confirm={() => void control(confirm.action, confirm.id)}
    />
  )
  const disabled = pending || !!editor
  return (
    <div
      className="queue-panel"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (editor || confirm)) {
          e.preventDefault()
          e.stopPropagation()
          if (!pending) {
            edit(undefined)
            ask(undefined)
          }
        }
      }}
    >
      <div className="queue-reader" role="status">
        {notice}
      </div>
      {running && (
        <div className="queue-running">
          <b>{running.waiting ? 'Czeka na decyzję' : 'Zadanie w toku'}</b>
          {tabLink(running.id)}
        </div>
      )}
      {s.queue.length === 0 ? (
        <div className="empty-side">
          <span>
            <ListOrdered size={30} />
          </span>
          <b>Kolejka jest pusta</b>
          <p>
            Podczas pracy dodaj kolejne zadania przyciskiem „Do kolejki”. Luneta wykona je po kolei, każde w
            wybranej karcie.
          </p>
        </div>
      ) : (
        <>
          <div className="queue-head">
            <b>Oczekujące · {s.queue.length}</b>
            {s.paused ? (
              <button
                className="secondary"
                disabled={disabled || uncertain || s.connection !== 'online'}
                onClick={() => void control('resume')}
                title="Wznów kolejkę"
              >
                <Play size={13} />
                Wznów
              </button>
            ) : (
              <button
                className="secondary"
                disabled={disabled}
                onClick={() => void control('pause')}
                title="Wstrzymaj kolejkę po bieżącym zadaniu"
              >
                <Pause size={13} />
                Wstrzymaj
              </button>
            )}
          </div>
          {s.paused && (
            <div className="queue-paused" role="status">
              <b>Wstrzymano kolejkę</b>
              <p>{s.paused}</p>
              {editor && <p>Zapisz zmianę lub ją anuluj, a potem wznów kolejkę.</p>}
              {uncertain && <p>Sprawdź niepotwierdzone zadanie i zdecyduj, czy je ponowić.</p>}
            </div>
          )}
          <ol className="queue-jobs">
            {s.queue.map(({ id, tabId, draft, created, uncertain }, index) => {
              const move = (to: number, source = id) => {
                if (!disabled && to >= 0 && to < s.queue.length) void control('move', source, String(to))
              }
              const editing = editor?.id === id
              return (
                <li
                  key={id}
                  className={
                    'queue-job' +
                    (over === id && moving !== id ? ' queue-target' : '') +
                    (moving === id ? ' queue-moving' : '')
                  }
                  onDragOver={(e) => {
                    if (moving) {
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      highlight(id)
                    }
                  }}
                  onDrop={(e) => {
                    if (!moving) return
                    e.preventDefault()
                    if (moving !== id) move(index, moving)
                    drag('')
                    highlight('')
                  }}
                >
                  <div className="queue-meta">
                    <button
                      className="icon queue-grip"
                      title="Przeciągnij albo użyj strzałek w górę i w dół"
                      aria-label={'Przesuń zadanie ' + (index + 1)}
                      disabled={!!editor || s.queue.length < 2}
                      aria-disabled={disabled || s.queue.length < 2}
                      draggable={!disabled && s.queue.length > 1}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('application/x-luneta-job', id)
                        drag(id)
                        ask(undefined)
                      }}
                      onDragEnd={() => {
                        drag('')
                        highlight('')
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault()
                          move(index + (e.key === 'ArrowUp' ? -1 : 1))
                        }
                      }}
                    >
                      <GripVertical size={16} />
                    </button>
                    <b>{index + 1}</b>
                    {tabLink(tabId)}
                    <time>{ago(created)}</time>
                  </div>
                  {editing ? (
                    <textarea
                      autoFocus
                      aria-label="Treść zadania"
                      rows={4}
                      maxLength={100000}
                      disabled={pending}
                      value={editor.text}
                      onChange={(e) => edit({ id, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.ctrlKey && e.key === 'Enter') {
                          e.preventDefault()
                          e.stopPropagation()
                          void save()
                        }
                      }}
                    />
                  ) : (
                    <p className="queue-text" tabIndex={0}>
                      {draft.text}
                    </p>
                  )}
                  <div className="queue-settings">
                    {[draft.model || 'Model domyślny', draft.effort].filter(Boolean).join(' · ')}
                  </div>
                  {!!draft.attachments?.length && (
                    <div className="queue-settings">
                      Załączniki · {draft.attachments.map((x) => x.name).join(', ')}
                    </div>
                  )}
                  {uncertain && (
                    <div className="queue-warning">
                      {s.paused ? 'Brak potwierdzenia wysłania' : 'Oczekiwanie na potwierdzenie'}
                    </div>
                  )}
                  {editing ? (
                    <div className="queue-controls">
                      <button className="secondary" disabled={pending} onClick={() => edit(undefined)}>
                        Anuluj
                      </button>
                      <button
                        className="primary"
                        disabled={pending || !editor.text.trim()}
                        onClick={() => void save()}
                      >
                        Zapisz
                      </button>
                    </div>
                  ) : confirm?.id === id ? (
                    confirmation
                  ) : (
                    <div className="queue-controls">
                      <button
                        className="icon"
                        disabled={disabled || index === 0}
                        onClick={() => move(index - 1)}
                        title="Przesuń w górę"
                        aria-label="Przesuń w górę"
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        className="icon"
                        disabled={disabled || index === s.queue.length - 1}
                        onClick={() => move(index + 1)}
                        title="Przesuń w dół"
                        aria-label="Przesuń w dół"
                      >
                        <ArrowDown size={15} />
                      </button>
                      <span />
                      {uncertain && !!s.paused && (
                        <button
                          className="queue-retry"
                          disabled={disabled || s.connection !== 'online'}
                          onClick={() => ask({ action: 'retry', id })}
                        >
                          Ponów
                        </button>
                      )}
                      <button
                        className="icon"
                        disabled={disabled || !!uncertain}
                        title={s.paused ? 'Edytuj zadanie' : 'Wstrzymaj kolejkę i edytuj zadanie'}
                        aria-label="Edytuj zadanie"
                        onClick={() => void startEdit(id, draft.text)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className="icon"
                        disabled={disabled}
                        title="Usuń z kolejki"
                        aria-label="Usuń z kolejki"
                        onClick={() => ask({ action: 'delete', id })}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
          {confirm?.action === 'clear' ? (
            confirmation
          ) : (
            <button
              className="queue-clear"
              disabled={disabled}
              onClick={() => ask({ action: 'clear', id: '' })}
            >
              <Trash2 size={14} />
              Wyczyść kolejkę
            </button>
          )}
        </>
      )}
    </div>
  )
}
