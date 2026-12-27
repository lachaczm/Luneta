import type { Workspace } from './workspace.ts'

export function ensureIdle(workspace: Workspace, pending: boolean, locked: boolean) {
  const { global, pages, queue } = workspace
  if (
    pending ||
    workspace.running ||
    workspace.hub.busy ||
    global.approvals.length ||
    pages.some(
      ({ ctl, loading }) =>
        loading || ctl.busy || ctl.s.loadingList || ctl.s.draftPending || ctl.s.approvals.length,
    )
  )
    throw Error(
      'Przed instalacją zakończ zadania i poczekaj na zakończenie operacji we wszystkich kartach.',
    )
  for (const { ctl } of pages) {
    // The same agent can be reported in several turns. Use its last observed status.
    const agents = new Map<string, string>()
    for (const turn of ctl.s.turns) {
      for (const agent of turn.agents ?? [])
        if (agent.status !== 'unknown') agents.set(agent.id, agent.status)
    }
    for (const status of agents.values())
      if (status === 'running' || status === 'pendingInit')
        throw Error('Poczekaj, aż agenci zakończą pracę we wszystkich kartach.')
  }
  if (locked) throw Error('Zapis szkiców jest zablokowany. Sprawdź dane profilu przed instalacją.')
  if (!global.prefs.storeDrafts && (queue.length || workspace.snapshot.tabs.some((t) => t.hasDraft)))
    throw Error('Włącz zapis szkiców lub zabezpiecz szkice i opróżnij kolejkę przed instalacją.')
}

// The caller holds the IPC and reconnect gates until launch succeeds or the error is shown.
export async function prepareUpgrade(
  workspace: Workspace,
  check: () => void,
  persist: () => Promise<void>,
  verifiedPath: () => Promise<string>,
  launch: (path: string) => Promise<void>,
) {
  check()
  if (workspace.queue.length) workspace.control('pause')
  await persist()
  check()
  const path = await verifiedPath()
  check()
  await launch(path)
}
