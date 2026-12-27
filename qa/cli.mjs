import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  realpathSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { Controller } from '../src/main/controller.ts'
import { Rpc } from '../src/main/rpc.ts'
import { profileTransport } from '../src/main/transport.ts'

// Run on Windows with the packaged executable or a separately staged CLI.
const executable = [
  ...(process.argv[2]
    ? [resolve(process.argv[2])]
    : [
        resolve('release/Luneta-win32-x64/resources/cli/bin/codex.exe'),
        resolve('../build-tools/cli/bin/codex.exe'),
      ]),
].find(existsSync)
assert.ok(executable, 'Podaj pełną ścieżkę do dołączonego codex.exe jako argument.')
// Hosted Windows may expose TEMP as an 8.3 alias while CLI reports the long path.
const temp = realpathSync.native(mkdtempSync(join(tmpdir(), 'Luneta CLI Łódź ')))
const home = join(temp, 'Profil ręczny')
const project = join(temp, 'Projekt testowy')
const scratch = join(temp, 'Temp')
const key = 'synthetic-' + randomUUID()
const model = 'test/custom-model'
const reply = 'Zażółć gęślą jaźń.'
const command =
  'if (Test-Path Env:LUNETA_API_KEY) { Write-Output "key-present" } else { Write-Output "key-absent" }'
const requests = []
const errors = []
const server = createServer(async (req, res) => {
  try {
    let payload = ''
    for await (const chunk of req) payload += chunk
    const input = JSON.parse(payload || '{}')
    assert.equal(req.method, 'POST')
    assert.equal(req.url, '/v1/responses')
    assert.ok(req.headers.authorization === 'Bearer ' + key, 'Niepoprawny klucz żądania.')
    assert.equal(input.model, model)
    assert.equal(input.stream, true)
    assert.ok(!payload.includes(key), 'Klucz trafił do treści żądania.')
    const first = requests.length === 0
    requests.push(input)
    const item = first
      ? {
          type: 'function_call',
          id: 'fc_1',
          call_id: 'call_1',
          name: 'exec_command',
          status: 'completed',
          arguments: JSON.stringify({ cmd: command, login: false }),
        }
      : {
          type: 'message',
          id: 'msg_1',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: reply, annotations: [] }],
        }
    const completed = {
      id: first ? 'resp_1' : 'resp_2',
      object: 'response',
      model,
      status: 'completed',
      output: [item],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
    }
    const events = [
      { type: 'response.created', response: { ...completed, status: 'in_progress', output: [] } },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: completed },
    ]
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const [sequence_number, event] of events.entries())
      res.write(
        'event: ' + event.type + '\ndata: ' + JSON.stringify({ ...event, sequence_number }) + '\n\n',
      )
    res.end()
  } catch (error) {
    errors.push(error)
    res.writeHead(400).end('{}')
  }
})
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  USERPROFILE: temp,
  HOME: temp,
  CODEX_HOME: join(temp, 'Inny profil'),
  LOCALAPPDATA: temp,
  APPDATA: temp,
  TEMP: scratch,
  TMP: scratch,
  OPENAI_API_KEY: 'synthetic-parent',
  LUNETA_API_KEY: 'synthetic-parent',
  HTTP_PROXY: 'http://127.0.0.1:1',
  HTTPS_PROXY: 'http://127.0.0.1:1',
  ALL_PROXY: 'http://127.0.0.1:1',
  NO_PROXY: '127.0.0.1,localhost',
}
let controller
try {
  mkdirSync(project)
  mkdirSync(scratch)
  await new Promise((done, reject) => server.once('error', reject).listen(0, '127.0.0.1', done))
  const options = {
    kind: 'manual',
    name: 'Łódź "Test"',
    key,
    baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
    model,
    models: [model],
    home,
    executable,
  }
  controller = new Controller(
    () => {},
    () => new Rpc(profileTransport(options, env)),
  )
  const state = controller.s
  await controller.connect()
  assert.ok(controller.online, state.problem)
  assert.equal(state.version, '0.180.0')
  assert.deepEqual(state.models, [{ name: model, images: false, default: true, efforts: [] }])
  await controller.open(project)
  await controller.send({ text: 'Test lokalny', model: '', effort: '' })
  const timeout = AbortSignal.timeout(30000)
  while (state.active && !timeout.aborted && !errors.length) {
    const approval = state.approvals[0]
    if (approval) {
      // Approve only our literal, read-only environment presence check.
      assert.equal(approval.type, 'command')
      const line = approval.detail.split('\n')[0]
      assert.match(line, /^"[^"]*\\(?:powershell|pwsh)\.exe" -NoProfile -Command /i)
      assert.equal(line.slice(line.indexOf(' -NoProfile')), " -NoProfile -Command '" + command + "'")
      controller.decide(approval.key, true)
    }
    await delay(100)
  }
  if (errors.length) throw errors[0]
  assert.equal(state.active, '', 'Przekroczony czas odpowiedzi CLI.')
  assert.equal(state.turns[0].status, 'completed')
  assert.equal(state.turns[0].messages.at(-1)?.text, reply)
  assert.equal(requests.length, 2)
  const toolResult = requests[1].input.find((item) => item.type === 'function_call_output')
  assert.match(toolResult.output, /key-absent/)
  assert.doesNotMatch(toolResult.output, /key-present/)
  await controller.list()
  assert.equal(state.sessions.length, 1, state.warning)
  const id = state.thread
  assert.equal(state.sessions[0].id, id)
  await controller.connect()
  assert.ok(controller.online, state.problem)
  assert.equal(state.thread, id, state.warning)
  assert.equal(state.model, model)
  assert.equal(state.turns[0].messages.at(-1)?.text, reply)
  await controller.close()
  controller = undefined
  for (const entry of readdirSync(home, { recursive: true })) {
    const file = join(home, entry)
    const stat = statSync(file)
    if (stat.isFile()) assert.ok(!readFileSync(file).includes(key), 'Klucz znaleziony w ' + entry)
  }
  console.log(
    'CLI 0.180.0 OK · lokalne Responses SSE · model ręczny · izolacja klucza · wznowienie rozmowy',
  )
} finally {
  await controller?.close()
  server.closeAllConnections()
  server.close()
  rmSync(temp, { force: true, recursive: true, maxRetries: 5 })
}
