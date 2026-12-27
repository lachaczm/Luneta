import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')
const options = (...levels) => levels.map((reasoningEffort) => ({ reasoningEffort }))
const models = [
  {
    model: 'Model A',
    isDefault: true,
    supportedReasoningEfforts: options('low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'),
  },
  { model: 'Model B', supportedReasoningEfforts: options('low', 'high') },
  { model: 'Model ukryty', hidden: true, supportedReasoningEfforts: options('low') },
  ...Array.from({ length: 18 }, (_, i) => ({
    model: 'Model testowy ' + (i + 1),
    supportedReasoningEfforts: options('low'),
  })),
]
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  const reply = (result) => send({ id, result })
  if (method === 'initialize') reply({ userAgent: 'Test/0.0.0', codexHome: process.env.CODEX_HOME })
  else if (method === 'modelProvider/list')
    send({ id: id, error: { code: -32601, message: 'Legacy simulator' } })
  else if (method === 'model/list') reply({ data: models })
  else if (method === 'thread/list') reply({ data: [] })
  else if (method === 'thread/start') {
    assert.equal(params.model, 'Model B')
    reply({ thread: { id: 'qa-menu', cwd: params.cwd }, model: 'Model B' })
  } else if (method === 'turn/start') {
    assert.equal(params.model, 'Model B')
    assert.equal(params.effort, 'high')
    const turn = { id: 'verify', status: 'inProgress', items: [] }
    reply({ turn })
    send({ method: 'turn/started', params: { threadId: 'qa-menu', turn } })
    send({
      method: 'turn/completed',
      params: { threadId: 'qa-menu', turn: { ...turn, status: 'completed' } },
    })
  } else if (id != null) reply({})
}
