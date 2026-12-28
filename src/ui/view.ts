import type { Bridge, State, Turn, ViewPacket } from '../shared.ts'

function ordered(turns: Turn[], ids: string[]) {
  return turns.length === ids.length && turns.every((turn, i) => turn.id === ids[i])
}

// Merge on the React side of contextBridge. Objects crossing the bridge are
// copied and frozen, so rebuilding the history in preload loses its identity.
export function mergeView(
  previous: State | undefined,
  { state, ids, full }: ViewPacket,
): State | undefined {
  if (
    full ||
    !previous ||
    previous.profiles?.active !== state.profiles?.active ||
    previous.tabId !== state.tabId ||
    previous.thread !== state.thread
  )
    return ordered(state.turns, ids) ? state : undefined

  if (!state.turns.length && ordered(previous.turns, ids)) return { ...state, turns: previous.turns }
  const rows = new Map<string, Turn>()
  for (const turn of previous.turns) rows.set(turn.id, turn)
  for (const turn of state.turns) rows.set(turn.id, turn)
  const turns: Turn[] = []
  for (const id of ids) {
    const turn = rows.get(id)
    if (!turn) return undefined
    turns.push(turn)
  }
  return { ...state, turns }
}

export function observeView(api: Pick<Bridge, 'subscribe' | 'read'>, show: (state: State) => void) {
  let current: State | undefined
  let sequence = 0
  let closed = false
  let reading = false
  function read() {
    if (reading) return
    reading = true
    const at = sequence
    void api.read().then((state) => {
      reading = false
      if (closed) return
      if (at === sequence) {
        current = state
        show(state)
      } else if (!current) read()
    })
  }
  const unsubscribe = api.subscribe((packet) => {
    if (closed || packet.sequence <= sequence) return
    // A missing packet may have changed any turn, even one already cached.
    if (sequence && packet.sequence !== sequence + 1) current = undefined
    sequence = packet.sequence
    current = mergeView(current, packet)
    if (current) show(current)
    else read()
  })
  read()
  return () => {
    closed = true
    unsubscribe()
  }
}
