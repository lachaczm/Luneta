// Isolated app-server fixture. Only metadata about requests is recorded across launches.
import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { historyPage, streamCode } from './performance-data.mjs'
const streamMs = Number(process.env.LUNETA_QA_STREAM_MS)
const cwd = process.env.LUNETA_QA_FOLDER
const log = process.env.LUNETA_QA_LOG
assert(cwd && log && existsSync(cwd))
const write = (x) => process.stdout.write(JSON.stringify(x) + '\n')
const note = (method, params) => write({ method, params })
const prior = existsSync(log)
  ? readFileSync(log, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line))
  : []
const record = (row) => appendFileSync(log, JSON.stringify(row) + '\n')
const model = 'Astra · symulator'
const rows = []
const archived = new Set()
function addThread() {
  const id = '00000000-0000-7000-9000-' + String(rows.length + 1).padStart(12, '0')
  const row = {
    id,
    cwd,
    source: 'vscode',
    originator: 'luneta_desktop',
    status: { type: 'idle' },
    name:
      ['Kalibracja teleskopu', 'Katalog obserwacji', 'Raport miesięczny'][rows.length] || 'Nowa rozmowa',
    updatedAt: Math.floor(Date.now() / 1000),
  }
  rows.push(row)
  return row
}
addThread()
for (const row of prior) if (row.method === 'thread/start') addThread()
let count = prior.filter((row) => row.method === 'turn/start').length
let active = null
const emitItem = (item) => note('item/completed', { ...active, item })
const beginAgent = (name, prompt) => {
  const child = 'agent-' + name
  emitItem({
    type: 'collabAgentToolCall',
    id: 'spawn-' + name,
    tool: 'spawnAgent',
    status: 'completed',
    senderThreadId: active.threadId,
    receiverThreadIds: [child],
    prompt,
    agentsStates: { [child]: { status: 'running' } },
    startedAtMs: Date.now(),
  })
  emitItem({
    type: 'subAgentActivity',
    id: 'start-' + name,
    kind: 'started',
    agentThreadId: child,
    agentPath: '/root/' + name,
    model,
    reasoningEffort: 'high',
    startedAtMs: Date.now(),
  })
}
function finishAgent(name) {
  const child = 'agent-' + name
  emitItem({
    type: 'subAgentActivity',
    kind: 'completed',
    id: 'finish-' + name,
    agentThreadId: child,
    completedAtMs: Date.now(),
  })
  // An unrelated child completion must not release the parent's queue, even with a matching turn id.
  note('turn/completed', { threadId: child, turn: { id: active.turnId, status: 'completed' } })
}
function finish(status) {
  const params = { threadId: active.threadId, turn: { id: active.turnId, status } }
  note('turn/completed', params)
  note('turn/completed', params)
  active = null
}
const settings = (thread) => ({
  thread,
  model,
  reasoningEffort: 'high',
  sandbox: { type: 'readOnly' },
  approvalPolicy: 'on-request',
})
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line)
  const reply = (result = {}) => write({ id, result })
  const row = rows.find((r) => r.id === p?.threadId)
  switch (method) {
    case 'initialize':
      reply({ userAgent: 'Test/0.0.0', codexHome: process.env.CODEX_HOME })
      break
    case 'initialized':
      break
    case 'modelProvider/list':
      write({ id, error: { code: -32601, message: 'Legacy simulator' } })
      break
    case 'model/list':
      reply({
        data: [
          {
            model,
            isDefault: true,
            inputModalities: ['text', 'image'],
            supportedReasoningEfforts: ['high', 'ultra', 'persistent'].map((reasoningEffort) => ({
              reasoningEffort,
            })),
          },
        ],
      })
      break
    case 'thread/list':
      reply({
        data: rows
          .filter(
            (r) =>
              !!p.archived === archived.has(r.id) &&
              (!p.cwd || p.cwd === r.cwd) &&
              (!p.includedThreadIds || p.includedThreadIds.includes(r.id)) &&
              (!p.searchTerm || r.name.includes(p.searchTerm)),
          )
          .reverse(),
      })
      break
    case 'thread/name/set':
      assert(row)
      row.name = p.name
      reply()
      break
    case 'thread/archive':
      assert(row)
      archived.add(row.id)
      reply()
      break
    case 'thread/unarchive':
      assert(row)
      assert(archived.delete(row.id))
      reply()
      break
    case 'thread/start': {
      assert.equal(p.cwd, cwd)
      const thread = addThread()
      record({ method, threadId: thread.id })
      reply(settings(thread))
      break
    }
    case 'thread/resume':
      assert(row)
      record({ method, threadId: row.id })
      reply(settings(row))
      break
    case 'thread/turns/list':
      assert(row)
      reply(streamMs && row === rows[0] ? historyPage(p) : { data: [] })
      break
    case 'thread/unsubscribe':
      reply()
      break
    case 'fuzzyFileSearch':
      assert.deepEqual(p.roots, [cwd])
      reply({
        files: [
          { path: 'gwiazdy.csv', match_type: 'file' },
          { path: 'dane', match_type: 'directory' },
          { path: 'nieistniejący.txt', match_type: 'file' },
        ],
      })
      break
    case 'turn/start': {
      assert(row)
      assert(!active, 'Overlapping turns')
      const turn = {
        id: 'studio-' + ++count,
        status: 'inProgress',
        items: [],
        startedAt: Math.floor(Date.now() / 1000),
      }
      active = { threadId: row.id, turnId: turn.id }
      assert.equal(p.input[0].type, 'text')
      for (const a of p.input.slice(1)) {
        if (a.type === 'mention') assert.equal(a.path, join(cwd, 'gwiazdy.csv'))
        else {
          assert.equal(a.type, 'image')
          assert.match(a.url, /^data:image\/png;base64,iVBOR/)
        }
      }
      record({ method, ...active, effort: p.effort, types: p.input.map((x) => x.type) })
      reply({ turn })
      note('turn/started', { threadId: row.id, turn })
      emitItem({ type: 'userMessage', id: 'request', content: p.input })
      if (streamMs) {
        const job = active
        streamCode(
          job,
          streamMs,
          note,
          () => active === job,
          () => finish('completed'),
        )
        break
      }
      emitItem({
        type: 'agentMessage',
        id: 'answer',
        phase: 'commentary',
        text: 'Porównuję wpisy w katalogu z kalendarzem obserwacji. Sprawdzę też, czy każda gwiazda ma przypisaną datę i jasność.',
      })
      note('turn/plan/updated', {
        ...active,
        plan: [
          { step: 'Wczytaj katalog', status: 'completed' },
          { step: 'Sprawdź obserwacje', status: 'inProgress' },
        ],
      })
      note('thread/tokenUsage/updated', {
        ...active,
        tokenUsage: {
          total: { totalTokens: 1234 },
          last: { totalTokens: 321 },
          modelContextWindow: 120000,
        },
      })
      if (p.effort === 'ultra') {
        beginAgent('Katalog', 'Sprawdź nazwy gwiazd i wyszukaj duplikaty w katalogu.')
        beginAgent('Terminy', 'Zweryfikuj daty obserwacji.')
        beginAgent('Fotometria', 'Sprawdź zakres jasności gwiazd.')
      }
      break
    }
    case 'turn/steer':
      assert.equal(p.threadId, active.threadId)
      assert.equal(p.expectedTurnId, active.turnId)
      reply({ turnId: active.turnId })
      if (p.input[0].text === 'Podsumuj terminy.') finishAgent('Terminy')
      else {
        finishAgent('Katalog')
        finishAgent('Fotometria')
        finish('completed')
      }
      break
    case 'turn/interrupt':
      assert.deepEqual(p, active)
      reply()
      finish('interrupted')
      break
    default:
      throw new Error('Unexpected method ' + method)
  }
}
