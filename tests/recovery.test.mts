import { test, type TestContext } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Recovery } from '../src/main/recovery.ts'
import { Workspace } from '../src/main/workspace.ts'
import { Rpc, type Wire } from '../src/main/rpc.ts'

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const calls: string[] = []
  let failures = 0
  let missingHistory = false
  class MockRpc extends Rpc {
    async connect() {
      calls.push('initialize')
      if (failures > 0) {
        failures--
        throw Error('simulated failure')
      }
      return { userAgent: 'Test/1.0.0' }
    }
    async stop() {}
    async call(method: string, p: Wire = {}): Promise<Wire> {
      calls.push(method)
      switch (method) {
        case 'thread/start':
          return { thread: { id: 'main', cwd: p.cwd } }
        case 'turn/start':
          return { turn: { id: 'one', status: 'inProgress', items: [] } }
        case 'thread/resume':
          if (missingHistory) throw Error('simulated missing history')
          return { thread: { id: p.threadId, cwd: process.cwd(), status: { type: 'idle' } } }
        case 'thread/turns/list':
          return { data: [{ id: 'one', status: 'interrupted', items: [] }] }
        case 'model/list':
          return { data: [{ model: 'Test', isDefault: true }] }
        case 'thread/list':
          return { data: [] }
        default:
          throw Error('Unexpected call ' + method)
      }
    }
  }
  let recovery: Recovery
  const workspace = new Workspace(
    () => recovery.observe(),
    () => new MockRpc(),
  )
  recovery = new Recovery(workspace)
  t.after(async () => {
    recovery.close()
    await workspace.close()
  })
  return {
    recovery,
    workspace,
    fail(n: number) {
      failures = n
    },
    hideHistory() {
      missingHistory = true
    },
    disconnect() {
      workspace.hub.rpc!.emit('offline', 'test')
    },
    count(method = 'initialize') {
      return calls.filter((c) => c === method).length
    },
    async advance(ms: number) {
      t.mock.timers.tick(ms)
      await flush()
    },
  }
}

test('recovery only starts after an earlier successful connection', async (t) => {
  const { workspace, advance, count, fail } = setup(t)
  fail(1)
  await workspace.connect()
  assert.equal(workspace.global.connection, 'offline')
  await advance(60000)
  assert.equal(count(), 1)
})

test('recovery waits 2, 5 and 15 seconds without duplicating timers and stops after three failures', async (t) => {
  const { workspace, advance, count, fail, disconnect, recovery } = setup(t)
  await workspace.connect()
  fail(10)
  disconnect()
  for (const [index, delay] of [2000, 5000, 15000].entries()) {
    await advance(delay - 1)
    recovery.observe()
    assert.equal(count(), index + 1)
    await advance(1)
    assert.equal(count(), index + 2)
  }
  recovery.observe()
  await advance(60000)
  assert.equal(count(), 4)
})

test('manual retry and shutdown cancel outstanding automatic reconnects', async (t) => {
  const { workspace, advance, count, fail, disconnect, recovery } = setup(t)
  await workspace.connect()
  disconnect()
  await advance(1500)
  fail(1)
  await workspace.connect()
  await advance(60000)
  assert.equal(count(), 2)
  await workspace.connect()
  disconnect()
  recovery.close()
  await advance(60000)
  assert.equal(count(), 3)
})

test('a flapping CLI cannot reset the recovery budget until it has stayed connected', async (t) => {
  const { workspace, advance, count, disconnect } = setup(t)
  await workspace.connect()
  disconnect()
  await advance(2000)
  await advance(30000)
  for (const delay of [2000, 5000, 15000]) {
    disconnect()
    await advance(delay)
    assert.equal(workspace.global.connection, 'online')
  }
  disconnect()
  await advance(60000)
  assert.equal(workspace.global.connection, 'offline')
  assert.equal(count(), 5)
})

test('restoring the current thread preserves the draft and pauses the queue without replaying a message', async (t) => {
  const { workspace, advance, count, disconnect } = setup(t)
  await workspace.connect()
  await workspace.open(process.cwd())
  const id = workspace.snapshot.tabId
  const draft = (text: string) => ({ model: 'Test', text, effort: '' })
  await workspace.send(id, draft('first'))
  workspace.enqueue(id, draft('second'))
  workspace.setDraft(id, draft('new'))
  disconnect()
  assert.equal(workspace.global.connection, 'offline')
  await advance(2000)
  await advance(60000)
  const s = workspace.snapshot
  assert.equal(s.connection, 'online')
  assert.equal(s.thread, 'main')
  assert.equal(s.turns[0].status, 'interrupted')
  assert.equal(s.draft.text, 'new')
  assert.equal(s.queue[0].draft.text, 'second')
  assert(s.paused)
  assert.equal(count('thread/resume'), 1)
  assert.equal(count('thread/start'), 1)
  assert.equal(count('turn/start'), 1)
  assert.equal(count('turn/steer'), 0)
})

test('missing history after reconnect leaves the transport online and the draft untouched', async (t) => {
  const { workspace, advance, count, disconnect, hideHistory } = setup(t)
  await workspace.connect()
  await workspace.open(process.cwd())
  const { tabId, draft } = workspace.snapshot
  await workspace.send(tabId, { ...draft, text: 'first' })
  workspace.setDraft(tabId, { ...draft, text: 'second' })
  hideHistory()
  disconnect()
  await advance(2000)
  await advance(60000)
  const restored = workspace.snapshot
  assert.equal(restored.connection, 'online')
  assert.match(restored.warning, /przywrócić karty/)
  assert.equal(restored.draft.text, 'second')
  assert.equal(count(), 2)
  assert.equal(count('thread/resume'), 1)
  assert.equal(count('turn/start'), 1)
})
