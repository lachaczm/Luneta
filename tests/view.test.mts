import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { initial } from '../src/main/controller.ts'
import { makeTurn } from '../src/main/items.ts'
import { fullView, touchTurn, ViewPublisher } from '../src/main/view.ts'
import { mergeView, observeView } from '../src/ui/view.ts'
import type { State, ViewPacket } from '../src/shared.ts'

const row = (id: string) => makeTurn({ id, status: 'completed' })

test('a packet skips unchanged history, keeps references and masks live text like a full read', () => {
  const publisher = new ViewPublisher()
  const state = initial()
  const current = row('current')
  current.messages.push({ id: 'answer', who: 'agent', at: 0, text: 'Hello', live: true })
  state.turns = [row('old'), current]
  const first = mergeView(undefined, structuredClone(publisher.packet(state)))!
  assert.deepEqual(first, fullView(state))

  state.warning = 'notice'
  const metadata = structuredClone(publisher.packet(state))
  assert.deepEqual(metadata.state.turns, [])
  const second = mergeView(first, metadata)!
  assert.equal(second.turns, first.turns)
  assert.equal(second.warning, 'notice')

  current.messages[0].text += ' Bearer dummy-credential'
  touchTurn(current)
  const read = fullView(state)
  assert.equal(read.turns[1].messages[0].text, 'Hello [ukryto]')
  Object.defineProperty(state.turns[0], 'messages', { get: () => assert.fail('scanned old content') })
  const update = structuredClone(publisher.packet(state))
  assert.deepEqual(update.state.turns, [read.turns[1]])
  Object.freeze(update.state)
  const third = mergeView(second, update)!
  assert.deepEqual(third, read)
  assert.equal(third.turns[0], first.turns[0])
  assert.notEqual(third.turns[1], first.turns[1])
  assert.equal(first.turns[1].messages[0].text, 'Hello')
})

test('history pages, reordering, removal and reloads with identical IDs preserve the right rows', () => {
  const publisher = new ViewPublisher()
  const state = initial()
  const a = row('a'),
    b = row('b')
  let view: State | undefined
  function check(...sent: string[]) {
    const packet = structuredClone(publisher.packet(state))
    assert.deepEqual(
      packet.state.turns.map((turn) => turn.id),
      sent,
    )
    view = mergeView(view, packet)
    assert.deepEqual(view, fullView(state))
    return view.turns
  }
  state.turns = [b]
  const [previous] = check('b')
  state.turns.unshift(a)
  assert.equal(check('a')[1], previous)
  state.turns.reverse()
  assert.equal(check()[0], previous)
  state.turns.pop()
  assert.equal(check()[0], previous)
  state.turns.push(a)
  check('a')
  state.turns[0] = { ...b, status: 'interrupted' }
  assert.notEqual(check('b')[0], previous)
  state.thread = 'new thread'
  check('b', 'a')
  state.tabId = 'new tab'
  check('b', 'a')
  state.profiles = { active: 'new profile', list: [], local: [], error: '' }
  check('b', 'a')
  publisher.reset()
  check('b', 'a')
})

test('partial packets never borrow turns from another tab, thread or profile', () => {
  const publisher = new ViewPublisher()
  const state = initial()
  state.turns.push(row('same'))
  publisher.packet(state)
  const packet = publisher.packet(state)
  assert.equal(mergeView(undefined, packet), undefined)
  assert.equal(mergeView({ ...state, turns: [] }, packet), undefined)
  assert.equal(mergeView({ ...state, thread: 'other' }, packet), undefined)
  assert.equal(mergeView({ ...state, tabId: 'other' }, packet), undefined)
  const profiles = { active: 'other', list: [], local: [], error: '' }
  assert.equal(mergeView({ ...state, profiles }, packet), undefined)
})

test('sequence gaps request a full view and late reads cannot overwrite a newer view or outlive it', async () => {
  const publisher = new ViewPublisher()
  const state = initial()
  state.turns.push(row('same'))
  const shown: State[] = []
  const reads: Array<(state: State) => void> = []
  let send!: (packet: ViewPacket) => void
  let unsubscribed = false
  const close = observeView(
    {
      subscribe(fn) {
        send = fn
        return () => {
          unsubscribed = true
        }
      },
      read: () => new Promise((resolve) => reads.push(resolve)),
    },
    (view) => shown.push(view),
  )
  const initialRead = reads.shift()!
  const first = structuredClone(publisher.packet(state))
  send(first)
  initialRead(initial())
  await flush()
  assert.deepEqual(shown, [first.state])

  state.turns[0].error = 'late error'
  touchTurn(state.turns[0])
  const missed = structuredClone(publisher.packet(state))
  send(publisher.packet(state))
  send(missed)
  assert.equal(shown.length, 1)
  reads.shift()!(structuredClone(fullView(state)))
  await flush()
  assert.equal(shown[1].turns[0].error, 'late error')

  publisher.packet(state)
  send(publisher.packet(state))
  const stale = reads.shift()!
  state.tabId = 'new tab'
  send(publisher.packet(state))
  stale(initial())
  await flush()
  assert.equal(shown.length, 3)
  assert.equal(shown.at(-1)?.tabId, 'new tab')

  publisher.packet(state)
  send(publisher.packet(state))
  close()
  reads.shift()!(initial())
  await flush()
  assert(unsubscribed)
  assert.equal(shown.length, 3)
})
