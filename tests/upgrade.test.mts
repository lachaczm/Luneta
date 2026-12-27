import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { Workspace, type Saved } from '../src/main/workspace.ts'
import { Rpc } from '../src/main/rpc.ts'
import { makeTurn } from '../src/main/items.ts'
import { ensureIdle, prepareUpgrade } from '../src/main/upgrade.ts'
import type { Agent, Approval, Draft } from '../src/shared.ts'

const draft = (text: string): Draft => ({ text, model: 'Astra', effort: 'ultra' })
const approval: Approval = {
  key: '1',
  title: 'Test',
  type: 'command',
  scope: '',
  reason: '',
  detail: '',
  cwd: '',
  itemId: 'a',
  canAllow: true,
}
const agentTurn = (id: string, status: Agent['status']) => ({
  ...makeTurn({ id, status: 'completed' }),
  agents: [{ id: 'worker', status }],
})

async function workspace(t: TestContext) {
  // Mark the hub online only after both tabs exist. No RPC is connected to a process.
  const w = new Workspace(() => {})
  w.current.s.project = process.cwd()
  const other = w.current.s
  await w.fresh()
  w.hub.rpc = new Rpc()
  w.global.connection = 'online'
  t.after(() => w.close())
  return { w, other, check: () => ensureIdle(w, false, false) }
}

test('upgrade guard covers pending IPC, locked drafts, actions and approvals in background tabs', async (t) => {
  const { w, other, check } = await workspace(t)
  assert.doesNotThrow(check)
  assert.throws(() => ensureIdle(w, true, false))
  assert.throws(() => ensureIdle(w, false, true))
  for (const state of [other, w.current.s, w.global]) {
    for (const change of [{ active: 'turn' }, { action: 'Łączenie' }, { approvals: [approval] }]) {
      const before = { ...state }
      Object.assign(state, change)
      assert.throws(check)
      Object.assign(state, before)
    }
  }
  other.draftPending = true
  assert.throws(check)
  other.draftPending = false
  other.loadingList = true
  assert.throws(check)
  other.loadingList = false
  w.pages[0].loading = Promise.resolve()
  assert.throws(check)
  w.pages[0].loading = undefined
  assert.doesNotThrow(check)
})

test('unfinished agents block an upgrade even after their parent turn ends until a terminal update arrives', async (t) => {
  const { other, check } = await workspace(t)
  for (const status of ['pendingInit', 'running'] as const) {
    other.turns = [agentTurn('a', status), agentTurn('b', 'unknown')]
    assert.throws(check, /agenci/)
    other.turns.push(agentTurn('c', 'completed'))
    assert.doesNotThrow(check)
    other.turns.push(agentTurn('d', 'running'))
    assert.throws(check, /agenci/)
  }
})

test('privacy mode guards text, attachment-only drafts and queued work when storage is disabled', async (t) => {
  const { w, other, check } = await workspace(t)
  w.prefs({ ...w.global.prefs, storeDrafts: false })
  assert.doesNotThrow(check)
  w.setDraft(other.tabId, draft('szkic'))
  assert.throws(check)
  const attachment = w.assets.file(other.tabId, other.project, 'package.json')
  w.setDraft(other.tabId, { ...draft(''), attachments: [attachment] })
  assert.throws(check)
  w.enqueue(other.tabId, draft('w kolejce'))
  assert.equal(w.snapshot.tabs[0].hasDraft, false)
  assert.throws(check)
  w.prefs({ ...w.global.prefs, storeDrafts: true })
  assert.doesNotThrow(check)
})

test('pause beats an already scheduled dispatch, saves drafts and attachments, then verifies and launches exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { w, other, check } = await workspace(t)
  let dispatched = 0
  w.checkpoint = async () => {
    dispatched++
  }
  w.enqueue(other.tabId, draft('pierwsze'))
  w.enqueue(w.current.s.tabId, draft('drugie'))
  const file = w.assets.file(other.tabId, other.project, 'package.json')
  w.setDraft(other.tabId, { ...draft('szkic'), attachments: [file] })
  w.control('resume')
  assert.equal(w.paused, '')
  const saved = Promise.withResolvers<void>()
  let backup: Saved
  const calls: string[] = []
  const result = prepareUpgrade(
    w,
    check,
    async () => {
      calls.push('save')
      assert.ok(w.paused)
      await saved.promise
      backup = structuredClone(w.backup())
    },
    async () => {
      calls.push('verify')
      return 'verified.exe'
    },
    async (file) => {
      calls.push(file)
    },
  )
  t.mock.timers.tick(150)
  await flush()
  assert.deepEqual(calls, ['save'])
  assert.equal(dispatched, 0)
  saved.resolve()
  await result
  assert.deepEqual(calls, ['save', 'verify', 'verified.exe'])
  const restored = new Workspace(() => {})
  restored.restore({ prefs: w.global.prefs }, backup!)
  assert.ok(restored.paused)
  assert.deepEqual(
    restored.queue.map((row) => row.draft.text),
    ['pierwsze', 'drugie'],
  )
  assert.equal(restored.current.s.tabId, w.current.s.tabId)
  assert.deepEqual(restored.page(other.tabId).ctl.s.draft, other.draft)
  assert.deepEqual(restored.assets.entries.get(file.id)?.meta, file)
  await restored.close()
})

test('a queue dispatch awaiting its own checkpoint cannot be mistaken for an idle tab', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { w, other, check } = await workspace(t)
  const pending = Promise.withResolvers<void>()
  w.checkpoint = () => pending.promise
  w.enqueue(other.tabId, draft('zadanie'))
  w.control('resume')
  t.mock.timers.tick(150)
  await flush()
  assert.equal(w.running, other.tabId)
  assert.throws(check)
  w.control('pause')
  pending.resolve()
  await flush()
  assert.equal(w.running, '')
  assert.equal(w.queue.length, 1)
})

test('failed save, integrity failure and late work prevent launching, failed launch propagates with queue intact', async (t) => {
  for (const issue of ['active', 'save', 'approval', 'integrity', 'agent', 'launch']) {
    const { w, other, check } = await workspace(t)
    w.enqueue(other.tabId, draft('zachowaj'))
    const calls: string[] = []
    if (issue === 'active') other.active = 'late'
    await assert.rejects(
      prepareUpgrade(
        w,
        check,
        async () => {
          calls.push('save')
          if (issue === 'save') throw Error('disk')
          if (issue === 'approval') other.approvals = [approval]
        },
        async () => {
          calls.push('verify')
          if (issue === 'integrity') throw Error('SHA-256')
          if (issue === 'agent') other.turns.push(agentTurn('late', 'running'))
          return 'verified.exe'
        },
        async () => {
          calls.push('launch')
          throw Error('start')
        },
      ),
    )
    const expected =
      issue === 'active'
        ? []
        : issue === 'launch'
          ? ['save', 'verify', 'launch']
          : ['save', 'approval'].includes(issue)
            ? ['save']
            : ['save', 'verify']
    assert.deepEqual(calls, expected, issue)
    assert.ok(w.paused)
    assert.equal(w.queue[0].draft.text, 'zachowaj')
  }
})
