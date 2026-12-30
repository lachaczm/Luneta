import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { join } from 'node:path'
import { Workspace, type Saved } from '../src/main/workspace.ts'
import { fullView, ViewPublisher } from '../src/main/view.ts'
import { mergeView } from '../src/ui/view.ts'
import { Rpc, type Wire } from '../src/main/rpc.ts'
import { defaults, type Draft, type State } from '../src/shared.ts'

const project = process.cwd()
const draft = (text: string): Draft => ({ text, model: 'Astra', effort: 'ultra' })
// No process, user profile, filesystem changes or real model calls. Deferred responses
// deliberately separate sending an RPC from its confirmation by the server.
class MemoryRpc extends Rpc {
  calls: { method: string; params: Wire }[] = []
  replies: Wire[] = []
  threads = new Map<string, Wire>()
  onStart?: (params: Wire) => Promise<void>
  onSteer?: () => Promise<void>
  onThreadStart?: () => Promise<void>
  startStatus = 'inProgress'
  onResume?: () => Promise<void>
  async connect() {
    return { userAgent: 'mock/1.0.0' }
  }
  async stop() {}
  write(msg: Wire) {
    this.replies.push(msg)
  }
  args(method: string) {
    return this.calls.filter((c) => c.method === method).map((c) => c.params)
  }
  notice(method: string, params: Wire) {
    this.emit('notification', { method, params })
  }
  complete(threadId: string, id: string, status = 'completed') {
    this.notice('turn/completed', { threadId, turn: { id, status } })
  }
  request(id: number, threadId: string, turnId: string) {
    this.emit('request', {
      id,
      method: 'item/commandExecution/requestApproval',
      params: { threadId, turnId, itemId: 'mock-item', command: 'mock operation' },
    })
  }
  async call(method: string, p: Wire = {}): Promise<Wire> {
    this.calls.push({ method, params: p })
    switch (method) {
      case 'model/list':
        return {
          data: [
            {
              model: 'Astra',
              isDefault: true,
              defaultReasoningEffort: 'persistent',
              inputModalities: ['text', 'image'],
              supportedReasoningEfforts: [
                { reasoningEffort: 'ultra', description: 'Ultra' },
                { reasoningEffort: 'persistent' },
              ],
            },
          ],
        }
      case 'thread/list':
        return {
          data: Array.from(this.threads.values()).filter(
            (row) =>
              (!p.cwd || p.cwd === row.cwd) &&
              (!p.includedThreadIds || p.includedThreadIds.includes(row.id)),
          ),
        }
      case 'thread/start': {
        await this.onThreadStart?.()
        const thread = { id: 'thread-' + (this.threads.size + 1), cwd: p.cwd, updatedAt: 10 }
        this.threads.set(thread.id, thread)
        return { thread, model: p.model }
      }
      case 'thread/resume': {
        await this.onResume?.()
        const thread = this.threads.get(p.threadId)
        if (!thread) throw Error('missing thread')
        return { thread, model: 'Astra', effort: 'persistent' }
      }
      case 'thread/turns/list':
        return { data: [] }
      case 'thread/unsubscribe':
        return {}
      case 'turn/start': {
        const id = 'turn-' + this.args(method).length
        await this.onStart?.(p)
        return { turn: { id, status: this.startStatus, items: [] } }
      }
      case 'turn/steer':
        await this.onSteer?.()
        return { turnId: p.expectedTurnId }
      case 'turn/interrupt':
        this.complete(p.threadId, p.turnId, 'interrupted')
        return {}
      case 'fuzzyFileSearch':
        return { files: [{ path: 'package.json' }, { path: 'src', match_type: 'directory' }] }
      default:
        throw Error('Unexpected mock call ' + method)
    }
  }
}
function gate() {
  let release!: () => void
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  return { ready, release }
}
async function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const rpc = new MemoryRpc()
  const w = new Workspace(
    () => {},
    () => rpc,
  )
  t.after(() => w.close())
  await w.connect()
  assert.equal(w.snapshot.connection, 'online')
  await w.open(project)
  const advance = async () => {
    t.mock.timers.tick(150)
    await flush()
  }
  return { w, rpc, advance, first: w.snapshot.tabId }
}

test('remote authorization is rechecked after thread creation before turn dispatch', async (t) => {
  const { w, rpc, first } = await setup(t)
  let allowed = true
  rpc.onThreadStart = async () => {
    allowed = false
  }
  w.setDraft(first, draft('local draft'))
  await assert.rejects(
    w.send(first, draft('phone draft'), true, () => {
      if (!allowed) throw Error('FORBIDDEN')
    }),
    /FORBIDDEN/,
  )
  assert.equal(rpc.args('thread/start').length, 1)
  assert.equal(rpc.args('turn/start').length, 0)
  assert.equal(w.current.s.draft.text, 'local draft')
})
test('tabs keep independent drafts, avoid accidental replacement and protect unfinished work', async (t) => {
  const { w, first } = await setup(t)
  w.setDraft(first, draft('pierwsza'))
  await w.fresh()
  const second = w.snapshot.tabId
  assert.notEqual(first, second)
  assert.equal(w.snapshot.draft.text, '')
  w.setDraft(second, draft('druga'))
  await w.select(first)
  assert.equal(w.snapshot.draft.text, 'pierwsza')
  await assert.rejects(w.closeTab(second), /szkic/i)
  await w.closeTab(second, true)
  assert.throws(() => w.setDraft(second, draft('spóźniona')), /zamknięta/)
  assert.equal(w.snapshot.draft.text, 'pierwsza')
  const revision = w.snapshot.draftRevision
  w.clearDrafts()
  assert.equal(w.snapshot.draftRevision, revision + 1)
  assert.equal(w.snapshot.draft.text, '')
  await w.closeTab(first)
  assert.equal(w.snapshot.tabs.length, 1)
  assert.notEqual(w.snapshot.tabId, first)
})

test('remote send and steering preserve the desktop draft, revision and selected tab', async (t) => {
  const { w, rpc, first } = await setup(t)
  w.setDraft(first, draft('szkic na komputerze'))
  const revision = w.snapshot.draftRevision
  await w.send(first, draft('wiadomość z telefonu'), true)
  const { thread, active } = w.current.s
  assert.equal(rpc.args('turn/start').length, 1)
  assert.equal(w.snapshot.draft.text, 'szkic na komputerze')
  assert.equal(w.snapshot.draftRevision, revision)
  await w.steer(active, 'wskazówka z telefonu', first, [], true)
  assert.equal(rpc.args('turn/steer').length, 1)
  assert.equal(w.snapshot.draft.text, 'szkic na komputerze')
  assert.equal(w.snapshot.draftRevision, revision)
  rpc.complete(thread, active)
  await w.fresh()
  const selected = w.snapshot.tabId
  await w.send(first, draft('drugie zadanie z telefonu'), true)
  assert.equal(w.snapshot.tabId, selected)
  assert.equal(w.page(first).ctl.s.draft.text, 'szkic na komputerze')
})

test('background tab receives only its agent activity, messages, approvals and completion', async (t) => {
  const { w, rpc, first } = await setup(t)
  const alerts: string[][] = []
  w.alert = (event, id) => alerts.push([event, id])
  await w.send(first, draft('pierwsza'))
  const parent = w.current.s
  const { thread: threadId, active: turnId } = parent
  assert.equal(parent.fxStart?.effort, 'ultra')
  assert.equal(parent.turns[0].agents?.length ?? 0, 0)
  await w.fresh()
  const second = w.snapshot.tabId
  assert.equal(w.snapshot.runningTab, first)
  assert.equal(w.snapshot.active, '')
  let publishes = 0
  w.changed = () => publishes++
  rpc.notice('item/completed', {
    threadId,
    turnId,
    item: {
      type: 'subAgentActivity',
      id: 'activity',
      kind: 'started',
      agentThreadId: 'child',
      agentPath: '/root/review',
    },
  })
  rpc.notice('item/agentMessage/delta', { threadId: 'child', turnId, itemId: 'unrelated', delta: 'other' })
  rpc.notice('item/agentMessage/delta', { threadId, turnId, itemId: 'answer', delta: 'wynik' })
  rpc.complete('child', turnId)
  assert.equal(parent.active, turnId)
  assert.equal(parent.turns[0].agents?.[0].path, '/root/review')
  assert.deepEqual(
    parent.turns[0].messages.map((m) => m.text),
    ['pierwsza', 'wynik'],
  )
  assert.deepEqual(w.snapshot.turns, [])
  assert.equal(publishes, 0, 'background content should not publish the selected tab')
  rpc.request(1, threadId, turnId)
  assert.equal(publishes, 1, 'the approval badge must update in the background')
  rpc.request(2, threadId, 'obsolete')
  rpc.request(3, 'unrelated', turnId)
  assert.equal(w.snapshot.approvals.length, 0)
  assert.equal(w.snapshot.tabs.find((tab) => tab.id === first)?.waiting, 1)
  assert.deepEqual(rpc.replies, [
    { id: 2, result: { decision: 'decline' } },
    { id: 3, result: { decision: 'decline' } },
  ])
  const key = parent.approvals[0].key
  assert.throws(() => w.current.decide(key, true))
  await w.stop(second)
  assert.equal(rpc.args('turn/interrupt').length, 0)
  await w.select(first)
  assert.equal(w.snapshot.turns[0].messages.at(-1)?.text, 'wynik')
  w.current.decide(key, true)
  assert.throws(() => w.current.decide(key, true))
  assert.deepEqual(rpc.replies.at(-1), { id: 1, result: { decision: 'accept' } })
  rpc.complete(threadId, turnId)
  rpc.complete(threadId, turnId, 'failed')
  assert.equal(parent.turns[0].status, 'completed')
  assert.deepEqual(alerts, [
    ['decisions', first],
    ['done', first],
  ])
})

test('view revisions include RPC races, instructions, decisions and late changes to old turns', async (t) => {
  const { w, rpc, first } = await setup(t)
  const publisher = new ViewPublisher()
  let view: State | undefined
  function check(...changed: string[]) {
    const packet = structuredClone(publisher.packet(w.snapshot))
    assert.deepEqual(
      packet.state.turns.map((turn) => turn.id),
      changed,
    )
    view = mergeView(view, packet)
    assert.deepEqual(view, fullView(w.snapshot))
  }
  rpc.onStart = async ({ threadId }) => {
    rpc.notice('turn/started', { threadId, turn: { id: 'turn-1', status: 'inProgress' } })
    check('turn-1')
  }
  await w.send(first, draft('send'))
  rpc.onStart = undefined
  const { thread: threadId, active: turnId } = w.snapshot
  check(turnId) // fallback user message inserted after the turn/started notice
  w.setDraft(first, draft('draft'))
  check()
  await w.steer(turnId, 'instruction', first)
  check(turnId)
  rpc.request(1, threadId, turnId)
  check()
  w.current.decide(w.snapshot.approvals[0].key, false)
  check(turnId)
  const scope = { threadId, turnId, itemId: 'answer' }
  rpc.notice('item/agentMessage/delta', { ...scope, delta: 'part' })
  rpc.notice('item/agentMessage/delta', { ...scope, delta: 'ial' })
  check(turnId)
  rpc.notice('turn/plan/updated', { ...scope, plan: [{ step: 'check', status: 'pending' }] })
  check(turnId)
  rpc.notice('turn/diff/updated', { ...scope, diff: 'new diff' })
  check(turnId)
  rpc.notice('thread/tokenUsage/updated', {
    ...scope,
    tokenUsage: { total: { totalTokens: 50 }, last: { totalTokens: 10 } },
  })
  check(turnId)
  rpc.complete(threadId, turnId)
  check(turnId)
  await w.send(first, draft('next'))
  const next = w.snapshot.active
  check(next)
  rpc.notice('item/completed', { ...scope, item: { type: 'agentMessage', id: 'answer', text: 'final' } })
  check(turnId)
  rpc.notice('item/agentMessage/delta', { ...scope, delta: 'ignored' })
  check()
  rpc.notice('error', { ...scope, error: { message: 'late error' } })
  check(turnId)
  rpc.emit('offline', 'offline')
  check(next)
})

test('queue stays serial across tabs, handles edits and gives steering a separate path', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  await w.send(first, draft('A'))
  const firstTurn = w.snapshot.active,
    thread = w.snapshot.thread
  await w.steer(firstTurn, 'uwaga', first)
  assert.equal(rpc.args('turn/steer')[0].expectedTurnId, firstTurn)
  await w.fresh()
  const second = w.snapshot.tabId
  await assert.rejects(w.send(second, draft('busy')))
  w.enqueue(second, draft('B'))
  w.enqueue(first, draft('C'))
  w.enqueue(second, draft('D'))
  const [b, c, d] = w.snapshot.queue
  w.control('edit', c.id, 'C2')
  w.control('move', c.id, '0')
  w.control('delete', d.id)
  assert.deepEqual(
    w.snapshot.queue.map((q) => q.id),
    [c.id, b.id],
  )
  await assert.rejects(w.closeTab(second, true))
  await advance()
  assert.equal(rpc.args('turn/start').length, 1)
  rpc.complete(thread, firstTurn)
  await advance()
  assert.equal(w.snapshot.tabId, second)
  assert.equal(w.snapshot.runningTab, first)
  assert.equal(w.snapshot.queue.length, 1)
  await assert.rejects(w.steer(firstTurn, 'old', first))
  rpc.complete(thread, w.page(first).ctl.s.active)
  await advance()
  assert.equal(w.snapshot.runningTab, second)
  assert.equal(w.snapshot.queue.length, 0)
  assert.deepEqual(
    rpc.args('turn/start').map((p) => [p.threadId, p.input[0].text]),
    [
      [thread, 'A'],
      [thread, 'C2'],
      [w.snapshot.thread, 'B'],
    ],
  )
  assert.equal(rpc.args('turn/steer').length, 1)
})

for (const outcome of ['failed', 'interrupted', 'disconnected']) {
  test('queue pauses on ' + outcome + ' without silently starting another job', async (t) => {
    const { w, rpc, first, advance } = await setup(t)
    await w.send(first, draft('A'))
    w.enqueue(first, draft('B'))
    rpc.request(1, w.snapshot.thread, w.snapshot.active)
    if (outcome === 'interrupted') await w.stop(first)
    else if (outcome === 'disconnected') rpc.emit('offline', 'mock disconnected')
    else rpc.complete(w.snapshot.thread, w.snapshot.active, outcome)
    await advance()
    assert.equal(w.snapshot.turns[0].status, outcome)
    assert.equal(w.snapshot.runningTab, '')
    assert.equal(w.snapshot.approvals.length, 0)
    assert.equal(w.snapshot.queue[0].draft.text, 'B')
    assert(w.snapshot.paused)
    assert.equal(rpc.args('turn/start').length, 1)
    if (outcome === 'disconnected') assert.throws(() => w.control('resume'))
    else {
      w.control('resume')
      await advance()
      assert.equal(rpc.args('turn/start').length, 2)
      assert.equal(w.snapshot.queue.length, 0)
    }
  })
}

test('delivery checkpoint locks the queue and honours a pause before transmission', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  const checkpoint = gate()
  let saved: Saved | undefined
  w.checkpoint = async () => {
    saved = structuredClone(w.backup())
    await checkpoint.ready
  }
  w.enqueue(first, draft('A'))
  w.control('resume')
  await advance()
  assert(saved?.queue[0].uncertain)
  assert.equal(w.snapshot.runningTab, first)
  assert.throws(() => w.control('clear'))
  assert.throws(() => w.control('delete', w.snapshot.queue[0].id))
  assert.throws(() => w.control('edit', w.snapshot.queue[0].id, 'B'))
  w.control('pause')
  checkpoint.release()
  await flush()
  assert.equal(w.snapshot.runningTab, '')
  assert.equal(rpc.args('turn/start').length, 0)
  assert.equal(w.snapshot.queue[0].uncertain, false)
  w.control('resume')
  await advance()
  assert.equal(w.snapshot.queue.length, 0)
  assert.equal(rpc.args('turn/start').length, 1)
})

test('a failed checkpoint pauses a job without flagging it as sent or losing it', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  w.checkpoint = async () => {
    throw Error('storage unavailable')
  }
  w.enqueue(first, draft('A'))
  w.control('resume')
  await advance()
  assert.match(w.snapshot.paused, /storage unavailable/)
  assert.equal(w.snapshot.runningTab, '')
  assert.equal(w.backup().queue[0].uncertain, false)
  assert.equal(rpc.args('turn/start').length, 0)
  w.checkpoint = async () => {}
  w.control('resume')
  await advance()
  assert.equal(rpc.args('turn/start').length, 1)
  assert.equal(w.snapshot.queue.length, 0)
})

test('closing prevents dispatch from pending timers and from thread/start replies', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  const blocked = gate()
  rpc.onThreadStart = () => blocked.ready
  w.enqueue(first, draft('A'))
  w.enqueue(first, draft('B'))
  w.control('resume')
  await advance()
  assert.equal(rpc.args('thread/start').length, 1)
  await w.close()
  blocked.release()
  await advance()
  assert.equal(rpc.args('turn/start').length, 0)
  assert.equal(w.snapshot.queue.length, 2)
  assert.equal(w.snapshot.queue[0].uncertain, false)
})

test('a pause while opening a thread leaves the queued job ready for manual resume', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  const blocked = gate()
  rpc.onThreadStart = () => blocked.ready
  w.enqueue(first, draft('A'))
  w.control('resume')
  await advance()
  w.control('pause')
  blocked.release()
  await flush()
  assert.equal(w.snapshot.queue[0].uncertain, false)
  assert.equal(rpc.args('turn/start').length, 0)
  w.control('resume')
  await advance()
  assert.equal(rpc.args('thread/start').length, 1)
  assert.equal(rpc.args('turn/start').length, 1)
})

test('a conflicting turn/started cannot replace the active turn or release the queue', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  await w.send(first, draft('A'))
  const { thread: threadId, active } = w.snapshot
  w.enqueue(first, draft('B'))
  rpc.request(1, threadId, active)
  rpc.notice('turn/started', { threadId, turn: { id: 'unrelated', status: 'inProgress' } })
  rpc.complete(threadId, 'unrelated')
  await advance()
  assert.equal(w.snapshot.active, active)
  assert.equal(w.snapshot.turns.length, 1)
  assert.equal(w.snapshot.approvals.length, 1)
  assert.equal(rpc.args('turn/start').length, 1)
  rpc.complete(threadId, active)
  await advance()
  assert.equal(rpc.args('turn/start').length, 2)
})

test('an immediate completion before the RPC response schedules the next job exactly once', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  const blocked = gate()
  rpc.onStart = async ({ threadId }) => {
    rpc.notice('turn/started', { threadId, turn: { id: 'turn-1', status: 'inProgress' } })
    rpc.complete(threadId, 'turn-1')
    await blocked.ready
  }
  w.enqueue(first, draft('A'))
  w.enqueue(first, draft('B'))
  w.control('resume')
  w.control('resume')
  await advance()
  await advance()
  assert.equal(rpc.args('turn/start').length, 1)
  assert.equal(w.snapshot.queue.length, 2)
  rpc.onStart = undefined
  blocked.release()
  await flush()
  assert.equal(w.snapshot.active, '')
  assert.equal(w.snapshot.turns[0].status, 'completed')
  await advance()
  await advance()
  assert.deepEqual(
    rpc.args('turn/start').map((p) => p.input[0].text),
    ['A', 'B'],
  )
  assert.equal(w.snapshot.queue.length, 0)
})

test('a failed turn/start result pauses the queue even without a later completion event', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  rpc.startStatus = 'failed'
  w.enqueue(first, draft('A'))
  w.enqueue(first, draft('B'))
  w.control('resume')
  await advance()
  await advance()
  assert.equal(w.snapshot.active, '')
  assert.equal(w.snapshot.turns[0].status, 'failed')
  assert.equal(w.snapshot.retryText, 'A')
  assert(w.snapshot.paused)
  assert.equal(rpc.args('turn/start').length, 1)
  assert.equal(w.snapshot.queue[0].draft.text, 'B')
})

test('project history excludes hidden child threads and active hydration rejects them too', async (t) => {
  const { w, rpc } = await setup(t)
  rpc.threads.set('agent', { id: 'agent', cwd: project, parentThreadId: 'parent' })
  rpc.threads.set('temporary', { id: 'temporary', cwd: project, ephemeral: true })
  rpc.threads.set('parent', { id: 'parent', cwd: project, updatedAt: 1 })
  await w.current.list()
  assert.deepEqual(
    w.snapshot.sessions.map((x) => x.id),
    ['parent'],
  )
  await assert.rejects(w.current.hydrate('agent'), /agenta/)
  await assert.rejects(w.current.hydrate('temporary'), /tymczasowej/)
  assert.equal(w.snapshot.thread, '')
})

test('closing during a reconnect cannot launch a replacement RPC', async () => {
  const blocked = gate()
  let created = 0
  const w = new Workspace(
    () => {},
    () => {
      created++
      return new MemoryRpc()
    },
  )
  await w.connect()
  w.hub.rpc!.stop = () => blocked.ready
  const connecting = w.connect()
  await w.close()
  blocked.release()
  await connecting
  assert.equal(created, 1)
  assert.equal(w.hub.rpc, undefined)
  assert.equal(w.current.rpc, undefined)
  await w.connect()
  assert.equal(created, 1)
})

test('switching models resets inherited effort and respects settings sent before the CLI reply', async (t) => {
  const { w, rpc, first } = await setup(t)
  w.current.s.models.push({ name: 'Model B', default: false, efforts: ['high'] })
  await w.send(first, draft('A'))
  rpc.complete(w.snapshot.thread, w.snapshot.active)
  await w.send(first, { text: 'B', model: 'Model B', effort: '' })
  assert.equal(w.snapshot.model, 'Model B')
  assert.equal(w.snapshot.effort, '')
  assert.equal(w.snapshot.fxStart?.effort, '')
  assert.equal(rpc.args('turn/start')[1].effort, undefined)
  rpc.complete(w.snapshot.thread, w.snapshot.active)
  await w.send(first, { text: 'A2', model: 'Astra', effort: '' })
  assert.equal(w.snapshot.model, 'Astra')
  assert.equal(w.snapshot.effort, 'persistent')
  assert.equal(rpc.args('turn/start')[2].effort, 'persistent')
  rpc.complete(w.snapshot.thread, w.snapshot.active)
  rpc.onStart = async ({ threadId }) => {
    rpc.notice('thread/settings/updated', {
      threadId,
      threadSettings: { model: 'Astra', effort: 'persistent' },
    })
  }
  await w.send(first, draft('A3'))
  assert.equal(rpc.args('turn/start')[3].effort, 'ultra')
  assert.equal(w.snapshot.effort, 'persistent')
  assert.equal(w.snapshot.fxStart?.effort, 'persistent')
})

test('unconfirmed delivery survives restart and requires an explicit retry', async (t) => {
  const { w, rpc, first, advance } = await setup(t)
  rpc.onStart = async () => {
    throw Error('mock timeout')
  }
  w.enqueue(first, draft('A'))
  w.control('resume')
  await advance()
  assert.equal(rpc.args('turn/start').length, 1)
  assert.equal(w.snapshot.queue[0].uncertain, true)
  const saved = structuredClone(w.backup())
  await w.close()
  const replacement = new MemoryRpc()
  replacement.threads = rpc.threads
  const restored = new Workspace(
    () => {},
    () => replacement,
  )
  t.after(() => restored.close())
  restored.restore({ prefs: defaults }, saved)
  await restored.connect()
  await advance()
  assert(restored.snapshot.paused)
  assert.throws(() => restored.control('resume'))
  assert.equal(replacement.args('turn/start').length, 0)
  restored.control('retry', saved.queue[0].id)
  await advance()
  assert.equal(replacement.args('turn/start').length, 1)
  assert.equal(restored.snapshot.queue.length, 0)
})

test('an in-flight send cannot clear later edits, create a second turn or hijack selection', async (t) => {
  const { w, rpc, first } = await setup(t)
  const gateStart = gate()
  rpc.onStart = () => gateStart.ready
  const original = draft('first')
  w.setDraft(first, original)
  const pending = w.send(first, original)
  await flush()
  assert.equal(w.snapshot.runningTab, first)
  await assert.rejects(w.closeTab(first, true))
  await assert.rejects(w.connect())
  await w.fresh()
  const second = w.snapshot.tabId
  await assert.rejects(w.send(second, draft('concurrent')))
  w.setDraft(first, draft('edited while waiting'))
  w.setDraft(second, draft('own draft'))
  gateStart.release()
  await pending
  assert.equal(w.snapshot.tabId, second)
  assert.equal(w.snapshot.draft.text, 'own draft')
  assert.equal(w.page(first).ctl.s.draft.text, 'edited while waiting')
  assert.equal(rpc.args('turn/start').length, 1)
})

test('returning to the sending tab reflects the receipt of both a task and a hint', async (t) => {
  const { w, rpc, first } = await setup(t)
  for (const type of ['task', 'hint']) {
    const delay = gate()
    const d = draft(type)
    w.setDraft(first, d)
    const original = w.snapshot.draftRevision
    rpc.onStart = rpc.onSteer = () => delay.ready
    const sent = type === 'task' ? w.send(first, d) : w.steer(w.snapshot.active, d.text, first)
    await flush()
    await w.fresh()
    assert.equal(w.snapshot.draftPending, false)
    await w.select(first)
    assert.equal(w.snapshot.draftPending, true)
    assert.equal(w.snapshot.draft.text, type)
    delay.release()
    await sent
    assert.equal(w.snapshot.draftPending, false)
    assert.equal(w.snapshot.draft.text, '')
    assert.equal(w.snapshot.draftRevision, original + 1)
  }
  assert.equal(rpc.args('turn/start').length, 1)
  assert.equal(rpc.args('turn/steer').length, 1)
})

test('delayed history resume preserves a newer selection and reuses the existing thread', async (t) => {
  const { w, rpc, first } = await setup(t)
  rpc.threads.set('history', { id: 'history', cwd: project, updatedAt: 10, name: 'Test' })
  await w.current.list()
  w.setDraft(first, draft('retain'))
  const blocked = gate()
  rpc.onResume = () => blocked.ready
  const pending = w.resume('history')
  await flush()
  const loading = w.snapshot.tabs.at(-1)!.id
  await w.select(loading)
  assert.equal(w.snapshot.draftPending, true)
  await w.select(first)
  await assert.rejects(w.resume('history'))
  await w.fresh()
  const newest = w.snapshot.tabId
  blocked.release()
  await pending
  assert.equal(w.snapshot.tabId, newest)
  assert.equal(w.page(first).ctl.s.draft.text, 'retain')
  await w.resume('history')
  assert.equal(w.snapshot.thread, 'history')
  assert.equal(w.snapshot.draftPending, false)
  assert.equal(w.snapshot.draft.effort, 'persistent')
  assert.equal(rpc.args('thread/resume').length, 1)
  assert.equal(w.snapshot.tabs.filter((tab) => tab.thread === 'history').length, 1)
})

test('backup includes referenced files and queued images, restores the selected tab and honours opt-out', async (t) => {
  const { w, first } = await setup(t)
  const [file] = await w.files(first, 'package')
  assert.equal(file.name, 'package.json')
  assert.equal(file.kind, 'file')
  w.setDraft(first, { ...draft('sprawdź'), attachments: [file] })
  await w.fresh()
  const second = w.snapshot.tabId
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7TcAAAAASUVORK5CYII=',
    'base64',
  )
  const image = w.assets.image(second, 'test.png', png, 'data:image/png;base64,' + png.toString('base64'))
  w.assets.image(second, 'unused.png', png, 'preview')
  w.enqueue(second, { ...draft('obraz'), attachments: [image] })
  const saved = JSON.parse(JSON.stringify(w.backup())) as Saved
  assert.equal(saved.assets.length, 2)
  assert.deepEqual(saved.assets.map((a) => a.meta.name).sort(), ['package.json', 'test.png'])
  assert.equal(saved.current, second)
  const copy = new Workspace(
    () => {},
    () => new MemoryRpc(),
  )
  copy.restore({ prefs: defaults }, saved)
  assert.equal(copy.snapshot.tabId, second)
  assert.equal(copy.snapshot.tabs.length, 2)
  assert(copy.snapshot.paused)
  assert.deepEqual(copy.assets.input(first, project, copy.page(first).ctl.s.draft), [
    { type: 'mention', name: 'package.json', path: join(project, 'package.json') },
  ])
  assert.equal(copy.assets.input(second, project, copy.snapshot.queue[0].draft)[0].url, image.preview)
  const clean = new Workspace(
    () => {},
    () => new MemoryRpc(),
  )
  clean.restore({ prefs: { ...defaults, storeDrafts: false } }, saved)
  assert.equal(clean.snapshot.tabs.length, 1)
  assert.equal(clean.snapshot.draft.text, '')
  assert.equal(clean.snapshot.queue.length, 0)
  assert.equal(clean.backup().assets.length, 0)
})

test('invalid drafts, unavailable models and attachment references from other tabs are rejected', async (t) => {
  const { w, rpc, first } = await setup(t)
  const [file] = await w.files(first, 'package')
  assert.throws(() => w.setDraft(first, draft('x'.repeat(100001))))
  assert.throws(() => w.setDraft(first, { ...draft('large'), attachments: Array(7).fill(file) }))
  assert.throws(() => w.enqueue(first, draft('  ')))
  await assert.rejects(w.send(first, { ...draft('unknown'), model: 'absent' }))
  await assert.rejects(w.send(first, { ...draft('unknown'), effort: 'absent' }))
  await w.fresh()
  const second = w.snapshot.tabId
  const other = { ...draft('wrong tab'), attachments: [file] }
  assert.throws(() => w.setDraft(second, other))
  assert.throws(() => w.enqueue(second, other))
  await assert.rejects(w.send(second, other))
  assert.equal(rpc.args('thread/start').length, 0)
  assert.equal(rpc.args('turn/start').length, 0)
  assert.equal(w.snapshot.queue.length, 0)
  await w.send(first, { ...draft('ok'), attachments: [file] })
  assert.deepEqual(rpc.args('turn/start')[0].input[1], {
    type: 'mention',
    name: 'package.json',
    path: join(project, 'package.json'),
  })
})
