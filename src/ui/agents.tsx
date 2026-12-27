import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Orbit, Sparkles } from 'lucide-react'
import type { Agent, Prefs, Turn } from '../shared.ts'
import { CopyButton, Modal, time } from './format.tsx'
import './agents.css'

const names: Record<Agent['status'], string> = {
  pendingInit: 'Uruchamianie',
  running: 'Pracuje',
  interrupted: 'Przerwano',
  completed: 'Gotowe',
  errored: 'Błąd',
  shutdown: 'Zamknięto',
  notFound: 'Nie znaleziono',
  unknown: 'Brak danych',
}
const pageSize = 8
const active = (a: Agent) => a.status === 'running' || a.status === 'pendingInit'
const displayName = (a: Agent, index: number) =>
  a.path?.split('/').filter(Boolean).at(-1) || 'Agent ' + (index + 1)
const status = (agent: Agent, live: boolean) =>
  !live && active(agent) ? 'Brak potwierdzenia' : names[agent.status]
const color = (agent: Agent, live: boolean) =>
  active(agent) && live
    ? agent.status === 'pendingInit'
      ? 'starting'
      : 'running'
    : agent.status === 'completed'
      ? 'ready'
      : agent.status === 'errored'
        ? 'failed'
        : agent.status === 'interrupted'
          ? 'stopped'
          : 'inactive'

function Duration({ agent, live }: { agent: Agent; live: boolean }) {
  const [now, tick] = useState(Date.now)
  const counting = live && active(agent) && agent.start != null && agent.end == null
  useEffect(() => {
    if (!counting) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [counting])
  const end = agent.end ?? (counting ? now : undefined)
  if (agent.start == null || end == null || agent.start > end) return null
  const seconds = Math.floor((end - agent.start) / 1000)
  return (
    <span title={time(agent.start) + (agent.end == null ? '' : ' – ' + time(agent.end))}>
      {seconds >= 60 && Math.floor(seconds / 60) + ' min '}
      {seconds % 60} s
    </span>
  )
}

function Report({ agent, live }: { agent: Agent; live: boolean }) {
  const model = [agent.model, agent.effort].filter(Boolean).join(' · ')
  return (
    <div className="agent-report">
      {model && <div className="agent-model">{model}</div>}
      {!live && active(agent) && (
        <p>
          Luneta nie otrzymała końcowego stanu agenta. Ostatni stan w CLI —{' '}
          {names[agent.status].toLowerCase()}.
        </p>
      )}
      {agent.assignment && (
        <>
          <b>Zadanie</b>
          <p>{agent.assignment}</p>
        </>
      )}
      {agent.result && (
        <>
          <div className="agent-result">
            <b>{agent.status === 'errored' ? 'Szczegóły błędu' : 'Wynik'}</b>
            <CopyButton label="Kopiuj wynik agenta" text={agent.result} />
          </div>
          <p>{agent.result}</p>
        </>
      )}
      {!agent.assignment && !agent.result && <p>CLI nie przesłał treści zadania ani wyniku.</p>}
    </div>
  )
}

export function AgentsView({
  t,
  fx,
  waiting,
  model,
}: {
  t?: Turn
  fx: Prefs['fx']
  waiting: boolean
  model?: string
}) {
  const assistant = /astra/i.test(model || '') ? 'Astra' : 'Codex'
  const [chosen, select] = useState('')
  const [large, zoom] = useState(false)
  useEffect(() => {
    if (waiting) zoom(false)
  }, [waiting])
  const agents = t?.agents ?? []
  const live = t?.status === 'inProgress'
  const running = live ? agents.filter(active).length : 0
  const completed = agents.filter((a) => a.status === 'completed').length
  const selected = Math.max(
    0,
    agents.findIndex((a) => a.id === chosen),
  )
  const offset = Math.floor(selected / pageSize) * pageSize
  const page = agents.slice(offset, offset + pageSize)
  function reveal(node: HTMLElement, id: string) {
    const panel = node.closest('.agent-panel')
    select(id)
    requestAnimationFrame(() =>
      panel?.querySelector('.agent-id[aria-expanded="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  const nodes = page.map((agent, j) => {
    const angle = (2 * Math.PI * j) / page.length - (page.length === 2 ? 0 : Math.PI / 2)
    return { agent, index: offset + j, x: 160 + 120 * Math.cos(angle), y: 112 + 80 * Math.sin(angle) }
  })
  if (!agents.length)
    return (
      <div className="empty-side">
        <span>
          <Orbit size={31} />
        </span>
        <b>Brak dodatkowych agentów</b>
        <p>
          Gdy {assistant} podzieli zadanie, zobaczysz tu pracę poszczególnych agentów. Delegowanie zależy od
          modelu i konfiguracji CLI.
        </p>
      </div>
    )
  const panel = (expanded: boolean) => (
    <div className={'agent-panel' + (expanded ? ' enlarged' : '')}>
      <div className="agent-orbit">
        <div className="agent-summary">
          <b>Agenci · {agents.length}</b>
          <span aria-live="polite">
            {live && 'W toku ' + running + ' · '}Gotowe {completed}
          </span>
          {!expanded && (
            <button
              className="icon"
              title="Powiększ mapę agentów"
              aria-label="Powiększ mapę agentów"
              disabled={waiting}
              onClick={() => zoom(true)}
            >
              <Maximize2 size={15} />
            </button>
          )}
        </div>
        <div
          className={'agent-map' + (running && fx.map ? ' animated' : '') + (fx.eco ? ' eco' : '')}
          role="group"
          aria-label="Mapa agentów"
        >
          <svg aria-hidden="true" viewBox="0 0 320 224">
            <ellipse cx="160" cy="112" rx="120" ry="80" />
            <ellipse cx="160" cy="112" rx="94" ry="60" strokeDasharray="2 5" />
            {nodes.map(({ agent, index, x, y }) => (
              <line
                key={agent.id}
                className={color(agent, live) + (index === selected ? ' chosen' : '')}
                x1="160"
                y1="112"
                x2={x}
                y2={y}
              />
            ))}
          </svg>
          <div className="agent-core">
            <Sparkles size={17} />
            <b>{assistant}</b>
          </div>
          {nodes.map(({ agent, index, x, y }) => {
            const label = displayName(agent, index) + ' · ' + status(agent, live)
            return (
              <button
                key={agent.id}
                className={'orbit-node ' + color(agent, live)}
                style={{ left: (x / 320) * 100 + '%', top: (y / 224) * 100 + '%' }}
                aria-label={label}
                title={label}
                aria-pressed={index === selected}
                onClick={(event) => reveal(event.currentTarget, agent.id)}
              >
                {index + 1}
              </button>
            )
          })}
        </div>
        {agents.length > pageSize && (
          <div className="agent-pages">
            <button
              className="icon"
              aria-label="Poprzednia grupa agentów"
              disabled={!offset}
              onClick={() => select(agents[offset - pageSize].id)}
            >
              <ChevronLeft size={15} />
            </button>
            {offset + 1}–{offset + page.length} z {agents.length}
            <button
              className="icon"
              aria-label="Następna grupa agentów"
              disabled={offset + pageSize >= agents.length}
              onClick={() => select(agents[offset + pageSize].id)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
      <div className="agent-list">
        {nodes.map(({ agent, index }) => (
          <article key={agent.id} className={'agent-item ' + color(agent, live)}>
            <button
              className="agent-id"
              aria-expanded={index === selected}
              onClick={(event) => reveal(event.currentTarget, agent.id)}
            >
              <span>{index + 1}</span>
              <span>
                <b title={agent.path}>{displayName(agent, index)}</b>
                <small>{status(agent, live)}</small>
              </span>
              <Duration agent={agent} live={live} />
            </button>
            {index === selected && <Report agent={agent} live={live} />}
          </article>
        ))}
      </div>
    </div>
  )
  return (
    <>
      {panel(false)}
      {large && !waiting && (
        <Modal title="Mapa agentów" large onClose={() => zoom(false)}>
          {panel(true)}
        </Modal>
      )}
    </>
  )
}
