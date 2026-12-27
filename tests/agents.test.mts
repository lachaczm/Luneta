import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeTurn, updateItem } from '../src/main/items.ts'
import { summarizeChanges } from '../src/ui/agents-diff.ts'

const turn = (items: object[] = []) => makeTurn({ id: 't', status: 'inProgress', items }, 'parent')
const spawn = {
  type: 'collabAgentToolCall',
  id: 'call',
  senderThreadId: 'parent',
  tool: 'spawnAgent',
  status: 'completed',
  receiverThreadIds: ['a'],
  prompt: 'Zbadaj nagłówki',
  model: 'requested',
  reasoningEffort: 'medium',
  agentsStates: { a: { status: 'pendingInit' } },
}
const started = {
  type: 'subAgentActivity',
  id: 'start',
  agentThreadId: 'a',
  agentPath: '/root/parser',
  kind: 'started',
  model: 'resolved',
  reasoningEffort: 'high',
}
const wait = (status: string, message?: string) => ({
  type: 'collabAgentToolCall',
  tool: 'wait',
  id: 'wait',
  status: 'completed',
  agentsStates: { a: { status, message } },
})

test('only reported children are shown, never sender, parent or inferred Ultra workers', () => {
  const t = turn([
    {
      ...spawn,
      receiverThreadIds: ['parent', 'sender', '', ' '],
      senderThreadId: 'sender',
      agentsStates: {},
    },
    { ...started, agentThreadId: 'parent' },
    { ...spawn, id: 'none', receiverThreadIds: [], agentsStates: {}, status: 'failed' },
  ])
  assert.equal(t.agents, undefined)
  updateItem(t, 'item/completed', {
    item: {
      ...spawn,
      receiverThreadIds: ['a', 'a', 'b'],
      agentsStates: { a: { status: 'running' }, b: { status: 'completed' }, c: { status: 'future' } },
    },
  })
  assert.deepEqual(
    t.agents?.map((a) => [a.id, a.status]),
    [
      ['a', 'running'],
      ['b', 'completed'],
      ['c', 'unknown'],
    ],
  )
})

test('live starts merge with completed tools, lifecycle settings and results', () => {
  const t = turn()
  updateItem(t, 'item/started', { item: { ...spawn, status: 'inProgress' }, startedAtMs: 100 })
  updateItem(t, 'item/completed', { item: started, completedAtMs: 120 })
  updateItem(t, 'item/completed', { item: spawn, completedAtMs: 150 })
  updateItem(t, 'item/completed', { item: { ...wait('running'), agentsStates: {} }, completedAtMs: 160 })
  assert.equal(t.agents?.[0].status, 'running')
  assert.equal(t.events[0].at, 100)
  assert.equal(t.events[0].title, 'Uruchomienie agenta')
  assert.equal(t.events.length, 3)
  updateItem(t, 'item/completed', { item: wait('completed', 'Gotowe'), completedAtMs: 180 })
  assert.deepEqual(t.agents, [
    {
      id: 'a',
      path: '/root/parser',
      status: 'completed',
      start: 100,
      end: 180,
      model: 'resolved',
      effort: 'high',
      assignment: spawn.prompt,
      result: 'Gotowe',
    },
  ])
})

test('history keeps failures after generic completion, shutdown and stale events', () => {
  const t = turn([
    started,
    spawn,
    { ...wait('errored', 'Błąd pliku'), completedAtMs: 300 },
    { ...started, id: 'later', kind: 'completed', completedAtMs: 400 },
    { ...wait('shutdown', 'Zamknięcie'), id: 'close', completedAtMs: 425 },
    { ...wait('completed', 'Stare'), id: 'prev', completedAtMs: 200 },
    { ...wait('running'), id: 'list', tool: 'listAgents' },
  ])
  assert.equal(t.agents?.[0].status, 'errored')
  assert.equal(t.agents?.[0].result, 'Błąd pliku')
  assert.equal(t.agents?.[0].model, 'resolved')
  assert.equal(t.agents?.[0].end, 300)
  assert.equal(t.agents?.[0].start, undefined)
})

test('only a fresh successful follow-up resets the previous result and start time', () => {
  const follow = { ...wait('running'), id: 'follow', tool: 'followupTask', prompt: 'Testy' }
  const t = turn([
    { ...spawn, startedAtMs: 20 },
    { ...wait('completed', 'ok'), completedAtMs: 140 },
    { ...follow, status: 'failed', completedAtMs: 150 },
  ])
  assert.equal(t.agents?.[0].result, 'ok')
  assert.equal(t.agents?.[0].assignment, spawn.prompt)
  updateItem(t, 'item/completed', { item: follow, completedAtMs: 180 })
  assert.equal(t.agents?.[0].status, 'running')
  assert.equal(t.agents?.[0].result, undefined)
  assert.equal(t.agents?.[0].end, undefined)
  updateItem(t, 'item/completed', { item: wait('completed', 'Zaliczone'), completedAtMs: 220 })
  updateItem(t, 'item/completed', { item: follow, completedAtMs: 240 })
  updateItem(t, 'item/completed', { item: spawn, completedAtMs: 30 })
  assert.equal(t.agents?.[0].result, 'Zaliczone')
  assert.equal(t.agents?.[0].assignment, 'Testy')
  assert.equal(t.agents?.[0].start, 180)
  assert.equal(t.agents?.[0].end, 220)
})

test('agent messages, plan steps and metadata are bounded and redacted', () => {
  const sample = 'api_key=redactionSample'
  const t = turn([
    { ...spawn, prompt: sample },
    { ...started, agentPath: sample, model: sample },
    wait('completed', sample + ' '.repeat(13000)),
  ])
  updateItem(t, 'turn/plan/updated', {
    explanation: sample,
    plan: [{ status: 'inProgress', step: sample }],
  })
  updateItem(t, 'item/agentMessage/delta', { itemId: 'm', delta: 'api_' })
  updateItem(t, 'item/agentMessage/delta', { itemId: 'm', delta: 'key=redactionSample' })
  assert.match(t.messages[0].text, /ukryto/)
  assert.doesNotMatch(JSON.stringify(t), /redactionSample/)
  assert.match(t.agents![0].result!, /skrócono podgląd/)
  updateItem(t, 'turn/plan/updated', { plan: [{ step: 'Zrobione', status: 'completed' }] })
  assert.deepEqual(t.steps, [{ step: 'Zrobione', status: 'completed' }])
  assert.equal(t.explanation, '')
})

test('usage distinguishes total, recent and context size, rejects malformed values', () => {
  const t = turn()
  const report = (total: number, size: number | null) =>
    updateItem(t, 'thread/tokenUsage/updated', {
      tokenUsage: { total: { totalTokens: total }, last: { totalTokens: 14 }, modelContextWindow: size },
    })
  report(100, 40)
  report(-1, 0)
  assert.deepEqual(t.usage, { total: 100, last: 14, window: 40 })
  report(150, null)
  assert.deepEqual(t.usage, { total: 150, last: 14, window: null })
})

test('attachments keep user echo matching and omit local directories and remote data', () => {
  const t = turn()
  t.messages.push({ id: 'local', who: 'user', at: 100, text: 'treść', live: false })
  const item = {
    id: 'user',
    type: 'userMessage',
    content: [
      { type: 'text', text: 'treść' },
      { type: 'image', url: 'data:image/png;base64,omitted' },
      { type: 'localImage', path: 'C:\\omitted\\rysunek.png' },
      { type: 'mention', path: '/omitted/src/main.ts', name: 'src/main.ts' },
      { type: 'audio', url: 'https://omitted.invalid' },
    ],
  }
  updateItem(t, 'item/completed', { item, completedAtMs: 110 })
  assert.equal(t.messages.length, 1)
  assert.equal(t.messages[0].id, 'user')
  assert.equal(t.messages[0].at, 100)
  assert.deepEqual(
    t.messages[0].attachments?.map((a) => a.name),
    ['Obraz', 'rysunek.png', 'main.ts', 'Nagranie'],
  )
  assert.doesNotMatch(JSON.stringify(t), /omitted/)
  updateItem(t, 'item/started', { item: { type: 'agentMessage', id: 'message', phase: 'commentary' } })
  updateItem(t, 'item/completed', { item: { type: 'agentMessage', id: 'message', text: 'Aktualizacja' } })
  assert.equal(t.messages[1].phase, 'commentary')
  assert.equal(t.messages[1].live, false)
})

test('net changes take precedence over patches, excluding proposals and declined edits', () => {
  const patch = (id: string, status: string, kind: string, diff: string) => ({
    id,
    type: 'fileChange',
    status,
    changes: [{ path: id, kind: { type: kind }, diff }],
  })
  const t = turn([
    patch('file1', 'completed', 'add', 'a\nb\n'),
    patch('file2', 'completed', 'delete', 'c\n'),
    patch('declined', 'declined', 'add', 'd'),
    patch('draft', 'inProgress', 'delete', 'e'),
  ])
  assert.deepEqual(summarizeChanges(t), { files: 2, plus: 2, minus: 1, truncated: false })
  t.diff = 'diff --git a/file1 b/file1\n--- a/file1\n+++ b/file1\n@@ -1,1 +1,1 @@\n-a\n+b\n'
  assert.deepEqual(summarizeChanges(t), { files: 1, plus: 1, minus: 1, truncated: false })
  t.diff = ''
  assert.deepEqual(summarizeChanges(t), { files: 0, plus: 0, minus: 0, truncated: false })
})
