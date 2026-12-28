import type { State, Turn, ViewPacket } from '../shared.ts'
import { clean } from './items.ts'

// A turn can be edited in place or replaced by a fresh history row with the
// same ID. Assign a distinct revision in either case, outside the wire data.
const revisions = new WeakMap<Turn, number>()
let revision = 0
export function touchTurn(turn: Turn) {
  revisions.set(turn, ++revision)
  return revision
}

function visibleTurn(turn: Turn): Turn {
  return {
    ...turn,
    messages: turn.messages.map((m) => (m.live ? { ...m, text: clean(m.text, 500000) } : m)),
  }
}

export function fullView(state: State): State {
  return { ...state, turns: state.turns.map(visibleTurn) }
}

export class ViewPublisher {
  private last = new Map<string, number>()
  private profile?: string
  private tab?: string
  private thread?: string
  private sequence = 0

  reset() {
    this.tab = undefined
    this.last.clear()
  }

  packet(state: State): ViewPacket {
    const profile = state.profiles?.active
    const full = this.tab !== state.tabId || this.thread !== state.thread || this.profile !== profile
    const next = new Map<string, number>()
    const turns: Turn[] = []
    const ids: string[] = []
    for (const turn of state.turns) {
      const current = revisions.get(turn) ?? touchTurn(turn)
      ids.push(turn.id)
      next.set(turn.id, current)
      if (full || this.last.get(turn.id) !== current) turns.push(visibleTurn(turn))
    }
    this.last = next
    this.profile = profile
    this.tab = state.tabId
    this.thread = state.thread
    return { state: { ...state, turns }, ids, full, sequence: ++this.sequence }
  }
}
