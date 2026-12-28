import assert from 'node:assert/strict'
import { initial } from '../src/main/controller.ts'
import { makeTurn, updateItem } from '../src/main/items.ts'
import { fullView, touchTurn, ViewPublisher } from '../src/main/view.ts'
import { answer, chunks, historyPage } from '../tests/performance-data.mjs'

// Keep the 2.2.0 publication algorithm here for an isolated comparison before IPC.
function baseline() {
  let last = new Map()
  return (state) => {
    const s = fullView(state)
    const next = new Map()
    const turns = s.turns.filter((t) => {
      const value = JSON.stringify(t)
      next.set(t.id, value)
      return last.get(t.id) !== value
    })
    last = next
    return { state: { ...s, turns }, ids: s.turns.map((t) => t.id) }
  }
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
function trial(count) {
  const state = initial()
  state.turns = historyPage({ limit: count })
    .data.reverse()
    .map((item) => makeTurn(item, 'thread'))
  const active = makeTurn({ id: 'active', status: 'inProgress' }, 'thread')
  state.turns.push(active)
  const old = baseline()
  const publisher = new ViewPublisher()
  const oldTimes = [],
    newTimes = []
  old(state)
  publisher.packet(state)
  const delta = (i) =>
    answer.slice(Math.floor((i * answer.length) / chunks), Math.floor(((i + 1) * answer.length) / chunks))
  for (let i = 0; i < chunks; i++) {
    updateItem(active, 'item/agentMessage/delta', { itemId: 'answer', delta: delta(i) })
    const t0 = performance.now()
    const before = old(state)
    const t1 = performance.now()
    touchTurn(active)
    const after = publisher.packet(state)
    const t2 = performance.now()
    if (i >= 10) {
      oldTimes.push(t1 - t0)
      newTimes.push(t2 - t1)
    }
    assert.deepEqual(after.ids, before.ids)
    assert.deepEqual(after.state, before.state)
    assert.equal(after.state.turns.length, 1)
  }
  assert.equal(active.messages[0].text, answer)
  return { before: median(oldTimes), after: median(newTimes) }
}

for (const turns of [100, 200]) {
  const rows = Array.from({ length: 5 }, () => trial(turns))
  const beforeMs = median(rows.map((row) => row.before))
  const afterMs = median(rows.map((row) => row.after))
  console.log({ turns, beforeMs, afterMs, reductionPercent: 100 * (1 - afterMs / beforeMs) })
}
