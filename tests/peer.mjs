import { createInterface } from 'node:readline'
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')
const note = (method, params) => send({ method, params })
const scope = { threadId: 'conversation', turnId: 'turn' }
let stage = ''
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line),
    p = m.params
  const reply = (result) => send({ id: m.id, result })
  if (m.method === 'initialize') {
    process.stderr.write('outside protocol\n')
    process.stdout.write('launcher banner\n')
    reply({ userAgent: 'Test/0.180.0' })
  } else if (m.method === 'model/list')
    reply({
      data: [
        { model: 'unit-model', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'high' }] },
      ],
    })
  else if (m.method === 'thread/list')
    reply({ data: [{ id: 'elsewhere', cwd: 'X:\\other', preview: 'unrelated', updatedAt: 30 }] })
  else if (m.method === 'thread/start') {
    if (Object.keys(p).some((k) => !['cwd', 'model'].includes(k))) throw Error('override')
    reply({
      thread: { id: 'conversation', cwd: p.cwd },
      model: 'unit-model',
      reasoningEffort: 'high',
      sandbox: { type: 'readOnly' },
      approvalPolicy: 'on-request',
    })
  } else if (m.method === 'turn/start') {
    if (Object.keys(p).some((k) => !['threadId', 'input', 'model', 'effort'].includes(k)))
      throw Error('override')
    if (p.input[0].text === 'exit') process.exit(17)
    reply({ turn: { id: 'turn', status: 'inProgress', items: [] } })
    note('turn/started', { ...scope, turn: { id: 'turn', status: 'inProgress', items: [] } })
    note('item/started', { ...scope, item: { type: 'userMessage', id: 'u', content: p.input } })
    note('item/started', {
      ...scope,
      item: { type: 'commandExecution', id: 'c', status: 'inProgress', command: 'read example' },
    })
    send({
      method: 'item/commandExecution/requestApproval',
      id: 0,
      params: { ...scope, itemId: 'c', command: 'read example' },
    })
    send({
      method: 'item/permissions/requestApproval',
      id: 'perm',
      params: { ...scope, itemId: 'p', permissions: { fileSystem: null, network: { enabled: true } } },
    })
    stage = 'open'
  } else if (m.method === 'turn/steer') {
    if (
      p.threadId !== scope.threadId ||
      p.expectedTurnId !== scope.turnId ||
      !p.clientUserMessageId ||
      p.input.length !== 1 ||
      p.input[0].type !== 'text' ||
      Object.keys(p).length !== 4
    )
      throw Error('bad steer')
    const text = p.input[0].text
    const item = {
      type: 'userMessage',
      id: 'u-' + p.clientUserMessageId,
      clientId: p.clientUserMessageId,
      content: p.input,
    }
    if (text === 'refuse') {
      send({ id: m.id, error: { code: -32602, message: 'turn not steerable' } })
      continue
    }
    if (text === 'mismatch') {
      reply({ turnId: 'wrong' })
      continue
    }
    if (text === 'ended') {
      note('turn/completed', { ...scope, turn: { id: 'turn', status: 'completed' } })
      send({ id: m.id, error: { code: -32602, message: 'no active turn' } })
      continue
    }
    if (text === 'late') setTimeout(() => note('item/completed', { ...scope, item }), 80)
    else {
      note('item/started', { ...scope, item })
      note('item/completed', { ...scope, item })
    }
    reply({ turnId: 'turn' })
  } else if (m.method === 'turn/interrupt') {
    if (p.threadId !== scope.threadId || p.turnId !== scope.turnId) throw Error('bad interrupt')
    reply({})
    note('turn/completed', { ...scope, turn: { id: 'turn', status: 'interrupted' } })
  } else if (!m.method && m.id === 0) {
    if (m.result?.decision !== 'accept') throw Error('bad command result')
    note('serverRequest/resolved', { ...scope, requestId: m.id })
    note('item/commandExecution/outputDelta', { ...scope, itemId: 'c', delta: 'OK\n' })
    note('item/completed', {
      ...scope,
      item: {
        type: 'commandExecution',
        command: 'read example',
        id: 'c',
        exitCode: 0,
        status: 'completed',
        aggregatedOutput: null,
      },
    })
    stage = 'cmd'
  } else if (!m.method && m.id === 'perm') {
    if (stage !== 'cmd' || m.result?.scope !== 'turn' || Object.keys(m.result.permissions).length)
      throw Error('bad permission response')
    note('item/agentMessage/delta', { ...scope, threadId: 'wrong', itemId: 'bot', delta: 'unrelated' })
    const frame = Buffer.from(
      JSON.stringify({
        method: 'item/agentMessage/delta',
        params: { ...scope, itemId: 'bot', delta: 'Zażółć 🚀' },
      }) + '\n',
    )
    const pos = frame.indexOf('🚀') + 1
    process.stdout.write(frame.subarray(0, pos))
    await new Promise((r) => setTimeout(r, 10))
    process.stdout.write(frame.subarray(pos))
    note('turn/completed', { ...scope, turn: { id: 'turn', status: 'completed' } })
  }
}
