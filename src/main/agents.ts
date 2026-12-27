import type { Turn } from '../shared.ts'
import type { Wire } from './rpc.ts'

const known = [
  'pendingInit',
  'running',
  'interrupted',
  'completed',
  'errored',
  'shutdown',
  'notFound',
] as const
type Status = (typeof known)[number] | 'unknown'
export type Agent = {
  id: string
  status: Status
  path?: string
  model?: string
  effort?: string
  assignment?: string
  result?: string
  start?: number
  end?: number
}

const actions = new Map([
  ['spawnAgent', 'Uruchomienie agenta'],
  ['resumeAgent', 'Wznowienie pracy agenta'],
  ['followupTask', 'Nowe zadanie agenta'],
  ['sendMessage', 'Wiadomość do agenta'],
  ['sendInput', 'Wskazówka dla agenta'],
  ['wait', 'Oczekiwanie na agentów'],
  ['closeAgent', 'Zamknięcie agenta'],
  ['interruptAgent', 'Zatrzymanie agenta'],
  ['listAgents', 'Lista agentów'],
  ['started', 'Agent rozpoczął pracę'],
  ['interacted', 'Kontakt z agentem'],
  ['interrupted', 'Przerwano pracę agenta'],
  ['completed', 'Agent zakończył pracę'],
])
const terminal = (s: Status) => s !== 'running' && s !== 'pendingInit' && s !== 'unknown'
// Keep ordering metadata in the main process only. A successful wait/list call
// describes the tool, not its recipients. Only recipient statuses change the map.
type Observations = {
  at?: number
  assignmentAt?: number
  resolvedModel?: boolean
  resolvedEffort?: boolean
  resumedBy?: string
}
const observations = new WeakMap<Agent, Observations>()

export function trackAgents(t: Turn, item: Wire, clean: (text: unknown, limit: number) => string) {
  const lifecycle = item.type === 'subAgentActivity'
  const action = lifecycle ? item.kind : item.tool
  const states =
    item.agentsStates && typeof item.agentsStates === 'object' && !Array.isArray(item.agentsStates)
      ? item.agentsStates
      : {}
  const ids = lifecycle
    ? [item.agentThreadId]
    : [...(Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : []), ...Object.keys(states)]
  const at: number | undefined = item.completedAtMs ?? item.startedAtMs ?? undefined
  const started = action === 'started' || action === 'spawnAgent'
  const resume = action === 'followupTask' || action === 'resumeAgent' || action === 'sendInput'
  const names: string[] = []
  for (const id of new Set(ids)) {
    if (typeof id !== 'string' || !id.trim() || id === t.threadId || id === item.senderThreadId) continue
    const agents = (t.agents ??= [])
    let agent = agents.find((row) => row.id === id)
    if (!agent) {
      agent = { id, status: 'unknown' }
      agents.push(agent)
    }
    const seen: Observations = observations.get(agent) ?? {}
    observations.set(agent, seen)
    // A lifecycle event has resolved model settings. A spawn call only has the request.
    if (item.agentPath) agent.path = clean(item.agentPath, 180)
    if (started) {
      if (item.model && (lifecycle || !seen.resolvedModel)) {
        agent.model = clean(item.model, 100)
        seen.resolvedModel = lifecycle
      }
      if (item.reasoningEffort && (lifecycle || !seen.resolvedEffort)) {
        agent.effort = clean(item.reasoningEffort, 45)
        seen.resolvedEffort = lifecycle
      }
      const start = item.startedAtMs ?? at
      if (!seen.resumedBy && start !== undefined && (agent.start == null || start < agent.start))
        agent.start = start
    }
    if (
      item.prompt &&
      (started || resume) &&
      !['failed', 'interrupted'].includes(item.status) &&
      (seen.assignmentAt == null || (at != null && at >= seen.assignmentAt))
    ) {
      agent.assignment = clean(item.prompt, 3000)
      seen.assignmentAt = at
    }
    names.push(agent.path || 'Agent ' + (agents.indexOf(agent) + 1))
    const state = Object.hasOwn(states, id) ? states[id] : undefined
    const status: Status = lifecycle
      ? action === 'started'
        ? 'running'
        : action === 'completed' || action === 'interrupted'
          ? action
          : 'unknown'
      : known.includes(state?.status)
        ? state.status
        : 'unknown'
    if (status === 'unknown' || (at != null && seen.at != null && at < seen.at)) continue
    if (terminal(agent.status) && !terminal(status)) {
      if (!resume || seen.resumedBy === item.id || ['failed', 'interrupted'].includes(item.status)) continue
      agent.start = item.startedAtMs ?? at
      delete agent.end
      delete agent.result
    }
    if (resume && !terminal(status)) seen.resumedBy = item.id
    if (status === 'pendingInit' && agent.status === 'running') continue
    if (terminal(status)) {
      if (agent.end == null || (at != null && at < agent.end)) agent.end = at
      // A later tool shutdown or generic lifecycle completion should not hide a failure.
      if (terminal(agent.status) && (lifecycle || status === 'shutdown' || status === 'notFound')) continue
    }
    if (state?.message && typeof state.message === 'string') agent.result = clean(state.message, 12000)
    agent.status = status
    seen.at = at ?? seen.at
  }
  return { title: actions.get(action) ?? 'Współpraca agentów', detail: names.join(' · ') }
}
