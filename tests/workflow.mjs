import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { join } from 'node:path'
const send = (x) => process.stdout.write(JSON.stringify(x) + '\n')
const note = (method, params) => send({ method, params })
const cwd = process.env.LUNETA_QA_FOLDER
const id = '00000000-0000-7000-9000-000000000057'
const now = Math.floor(Date.now() / 1000)
const row = {
  id,
  cwd,
  source: 'vscode',
  originator: 'codex-tui',
  name: 'Podsumowanie wypożyczeń',
  updatedAt: now - 80,
  modelProvider: 'xingchi',
  status: { type: 'notLoaded' },
}
const other = {
  ...row,
  id: id.slice(0, -1) + '8',
  source: 'vscode',
  originator: 'luneta_desktop',
  name: 'Widok ostatnich książek',
  updatedAt: now - 860,
}
const model = 'symulator-lokalny'
const scope = { threadId: id, turnId: 'running' }
const emitItem = (item) => note('item/completed', { ...scope, item })
const history = {
  id: 'old',
  status: 'completed',
  startedAt: now - 900,
  completedAt: now - 876,
  items: [
    {
      type: 'userMessage',
      id: 'u0',
      content: [{ type: 'text', text: 'Jak w tym projekcie obliczamy liczbę wypożyczeń?' }],
    },
    {
      type: 'agentMessage',
      id: 'a0',
      text:
        'Funkcja ' +
        String.fromCharCode(96) +
        'podsumowanie()' +
        String.fromCharCode(96) +
        ' w pliku **raport.ts** sumuje wypożyczenia z każdego dnia.',
    },
  ],
}
let resumed = false,
  started = false,
  edits = 0
const file = {
  type: 'fileChange',
  id: 'patch',
  status: 'inProgress',
  changes: [
    {
      path: join(cwd, 'raport.ts'),
      kind: { type: 'update' },
      diff: '@@ -1,3 +1,4 @@\n const dni = [4, 6, 8]\n-const wynik = 18\n+const suma = (a, b) => a + b\n+const wynik = dni.reduce(suma, 0)\n raport(wynik)\n',
    },
  ],
}
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line),
    p = m.params
  const reply = (result) => send({ id: m.id, result })
  if (m.method === 'initialize') reply({ userAgent: 'Test/0.0.0', codexHome: process.env.CODEX_HOME })
  else if (m.method === 'modelProvider/list')
    send({ id: m.id, error: { code: -32601, message: 'Legacy simulator' } })
  else if (m.method === 'model/list')
    reply({ data: [{ model, isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }] })
  else if (m.method === 'thread/list') {
    assert(!('modelProviders' in p))
    if (p.includedThreadIds) assert.deepEqual(p.includedThreadIds, [id])
    const data = [row, other].filter(
      (r) =>
        (!p.cwd || p.cwd === r.cwd) &&
        (!p.includedThreadIds || p.includedThreadIds.includes(r.id)) &&
        (!p.searchTerm || r.name.toLowerCase().includes(p.searchTerm.toLowerCase())),
    )
    reply({ data })
  } else if (m.method === 'thread/resume') {
    assert.deepEqual(p, { threadId: id, excludeTurns: true })
    resumed = true
    reply({
      thread: { ...row, status: { type: 'idle' } },
      model,
      reasoningEffort: 'high',
      sandbox: { type: 'readOnly' },
      approvalPolicy: 'on-request',
    })
  } else if (m.method === 'thread/turns/list') {
    assert(resumed && p.threadId === id)
    reply({ data: [history] })
  } else if (m.method === 'thread/start') throw Error('forbidden new thread')
  else if (m.method === 'turn/start') {
    assert(resumed && !started && p.threadId === id)
    started = true
    const turn = {
      id: 'running',
      status: 'inProgress',
      items: [],
      startedAt: Math.floor(Date.now() / 1000),
    }
    reply({ turn })
    note('turn/started', { ...scope, turn })
    emitItem({ id: 'u1', type: 'userMessage', content: p.input })
    emitItem({
      id: 'a1',
      type: 'agentMessage',
      text: 'Sprawdzam, gdzie powstaje raport. Przygotuję zmianę w funkcji sumującej.',
    })
    emitItem({
      id: 'cmd',
      type: 'commandExecution',
      command: 'Get-Content raport.ts',
      aggregatedOutput: 'const dni = [4, 6, 8]\nconst wynik = 18\nraport(wynik)',
      status: 'completed',
      exitCode: 0,
      durationMs: 148,
    })
  } else if (m.method === 'turn/steer') {
    assert(started && p.threadId === id && p.expectedTurnId === 'running' && p.clientUserMessageId)
    assert.deepEqual(Object.keys(p).sort(), ['clientUserMessageId', 'expectedTurnId', 'input', 'threadId'])
    if (p.input[0].text === 'Odrzuć próbę') {
      send({ id: m.id, error: { code: -32602, message: 'not steerable' } })
      continue
    }
    edits++
    const item = {
      type: 'userMessage',
      id: 'note' + edits,
      content: p.input,
      clientId: p.clientUserMessageId,
    }
    if (edits === 1) emitItem(item)
    reply({ turnId: scope.turnId })
    if (edits === 1) {
      emitItem({
        id: 'a2',
        type: 'agentMessage',
        text: 'Użyję wartości początkowej **0**, żeby pusta lista również zwracała poprawny wynik.',
      })
      note('item/started', { ...scope, item: file })
      send({
        id: 'approve',
        method: 'item/fileChange/requestApproval',
        params: { ...scope, itemId: file.id, reason: 'Zastąpienie stałej wynikiem sumowania.' },
      })
    } else if (edits === 2) {
      setTimeout(() => emitItem(item), 120)
    } else throw Error('duplicate steering')
  } else if (!m.method && m.id === 'approve') {
    assert.equal(m.result.decision, 'accept')
    assert.equal(edits, 2)
    emitItem({ ...file, status: 'completed' })
    emitItem({
      id: 'a3',
      type: 'agentMessage',
      text: 'Zmiana jest gotowa. Dla listy **[4, 6, 8]** suma wynosi **18**, a dla pustej listy wynosi **0**.',
    })
    note('turn/completed', { ...scope, turn: { id: 'running', status: 'completed' } })
  } else if (m.method === 'turn/interrupt') {
    reply({})
    note('turn/completed', { ...scope, turn: { id: 'running', status: 'interrupted' } })
  } else if (m.id != null) reply({})
}
