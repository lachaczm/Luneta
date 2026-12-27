import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')
const note = (method, params) => send({ method, params })
const threadId = 'test-outage'
const model = 'symulator-lokalny'
let attempts = 0
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  const reply = (result) => send({ id, result })
  if (method === 'initialize') reply({ userAgent: 'Test/0.0.0', codexHome: process.env.CODEX_HOME })
  else if (method === 'modelProvider/list')
    send({ id: id, error: { code: -32601, message: 'Legacy simulator' } })
  else if (method === 'model/list')
    reply({ data: [{ model, isDefault: true, supportedReasoningEfforts: [] }] })
  else if (method === 'thread/list') reply({ data: [] })
  else if (method === 'thread/start') reply({ thread: { id: threadId, cwd: params.cwd }, model })
  else if (method === 'turn/start') {
    attempts++
    if (attempts === 1) {
      send({ id, error: { code: -32603, message: 'unexpected status 503 Service Unavailable' } })
      continue
    }
    const turnId = 'test-' + attempts
    const scope = { threadId, turnId }
    const turn = { id: turnId, status: 'inProgress', items: [] }
    reply({ turn })
    note('turn/started', { threadId, turn })
    note('item/completed', {
      ...scope,
      item: { id: 'user-' + turnId, type: 'userMessage', content: params.input },
    })
    if (attempts === 2) {
      const error = {
        message: 'stream disconnected before completion',
        codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 503 } },
      }
      note('error', { ...scope, error, willRetry: true })
      await delay(800)
      note('error', { ...scope, error, willRetry: false })
      note('turn/completed', { threadId, turn: { ...turn, status: 'failed', error } })
    } else {
      note('item/agentMessage/delta', { ...scope, itemId: 'answer', delta: 'Próba kontrolna' })
      await delay(300)
      note('item/completed', {
        ...scope,
        item: { type: 'agentMessage', id: 'answer', text: 'Próba kontrolna zakończona.' },
      })
      note('turn/completed', { threadId, turn: { ...turn, status: 'completed' } })
    }
  } else if (id != null) reply({})
}
