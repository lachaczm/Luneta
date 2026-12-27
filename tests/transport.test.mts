import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { Controller } from '../src/main/controller.ts'
import { Rpc, type Wire } from '../src/main/rpc.ts'
import { discoverLocal, profileTransport } from '../src/main/transport.ts'

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'Luneta Profil Ł '))
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }))
  return {
    kind: 'manual' as const,
    home,
    name: 'Firma',
    model: 'custom',
    models: ['known', 'custom'],
    key: 'fake-api-token-4372',
    baseUrl: 'https://server.invalid/v1',
    executable: process.execPath,
  }
}

test('local discovery uses file metadata only and never launches or discloses local credentials', async (t) => {
  const opts = fixture(t)
  const env = { USERPROFILE: opts.home, LOCALAPPDATA: opts.home, PATH: '' }
  assert.deepEqual(discoverLocal(env), [])
  for (const path of ['.codex', 'Codex-Xingchi', '.local/bin'])
    mkdirSync(join(opts.home, path), { recursive: true })
  writeFileSync(join(opts.home, '.codex/auth.json'), 'not JSON ' + opts.key)
  writeFileSync(join(opts.home, 'Codex-Xingchi/config.toml'), 'not TOML ' + opts.key)
  assert.deepEqual(
    discoverLocal(env).map((p) => p.id),
    ['codex'],
  )
  writeFileSync(join(opts.home, '.local/bin/codex-xingchi.cmd'), '')
  const local = discoverLocal(env)
  assert.deepEqual(
    local.map((p) => p.id),
    ['codex', 'xingchi'],
  )
  assert.ok(!JSON.stringify(local).includes(opts.key))
  const profile = { ...opts, kind: 'local' as const, localId: 'codex' }
  const selected = profileTransport(profile, env)
  assert.equal(selected.home, join(opts.home, '.codex'))
  assert.throws(() => profileTransport({ ...profile, localId: '../other' }, env), /niedostępny/)
  rmSync(join(opts.home, '.codex/auth.json'))
  assert.throws(() => selected.start(), /niedostępny/)
  const c = new Controller(
    () => {},
    () => new Rpc(profileTransport(profile, env)),
  )
  await c.connect()
  assert.equal(c.s.connection, 'offline')
  assert.match(c.s.problem, /niedostępny/)
})

// Exercise the real RPC framing, provider validation and catalog processing
// without launching a CLI, opening a network connection or reading any secrets.
function simulation(t: TestContext, fault = '') {
  const options = fixture(t)
  const transport = profileTransport(options, {})
  const id = transport.manual!.id
  const calls: Wire[] = []
  const stdin = new PassThrough(),
    stdout = new PassThrough(),
    stderr = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr })
  const rpc = new Rpc({ ...transport, start: () => child as ChildProcessWithoutNullStreams })
  const controller = new Controller(
    () => {},
    () => rpc,
  )
  t.after(() => controller.close())
  const thread = { id: 'local-thread', modelProvider: id, cwd: options.home, model: 'custom', updatedAt: 1 }
  stdin.on('data', (chunk) => {
    const request = JSON.parse(chunk.toString())
    const { method, params } = request
    calls.push(request)
    const respond = (result: Wire, error?: Wire) =>
      stdout.write(JSON.stringify({ id: request.id, result, error }) + '\n')
    switch (method) {
      case 'initialize':
        return respond({ codexHome: fault === 'home' ? join(options.home, 'other') : options.home })
      case 'initialized':
        return
      case 'modelProvider/list':
        return respond({
          defaultProviderId: id,
          data: [
            {
              id,
              baseUrl: fault === 'url' ? 'https://other.invalid/v1' : options.baseUrl,
              settings: {
                type: 'customGateway',
                auth: {
                  mode: 'environmentVariable',
                  envKey: fault === 'auth' ? 'OTHER' : 'LUNETA_API_KEY',
                },
              },
            },
          ],
        })
      case 'model/list':
        return fault === 'catalog'
          ? respond({}, { message: 'Unavailable' })
          : respond({
              data: [
                { model: 'unrelated', isDefault: true },
                {
                  model: 'known',
                  inputModalities: ['image'],
                  supportedReasoningEfforts: [{ reasoningEffort: 'high' }],
                },
              ],
            })
      case 'thread/list':
        return respond({
          data: [
            thread,
            { ...thread, id: 'other', modelProvider: 'other' },
            { id: 'missing', cwd: options.home },
          ],
        })
      case 'thread/read':
        return respond({
          thread: {
            ...thread,
            id: params.threadId,
            modelProvider: params.threadId === 'foreign' ? 'other' : id,
          },
        })
      case 'thread/start':
      case 'thread/resume':
        return respond({ thread, model: params.model, modelProvider: fault === 'thread' ? 'other' : id })
      case 'turn/start':
        return respond({ turn: { id: 'turn', status: 'completed', items: [] } })
      default:
        return respond({}, { message: 'Unexpected ' + options.key })
    }
  })
  return { options, calls, rpc, controller, id }
}

test('CLI binding rejects a different home, endpoint or authentication mode before model selection', async (t) => {
  for (const fault of ['home', 'url', 'auth']) {
    const { controller, calls } = simulation(t, fault)
    await controller.connect()
    assert.equal(controller.s.connection, 'offline')
    assert.equal(
      calls.some((c) => c.method === 'model/list'),
      false,
    )
  }
})

test('manual catalog limits models, history and thread creation to the selected profile', async (t) => {
  const { controller, rpc, options, calls, id } = simulation(t)
  await controller.connect()
  assert.ok(controller.online)
  assert.deepEqual(
    controller.s.models.map((m) => m.name),
    ['custom', 'known'],
  )
  assert.deepEqual(controller.s.models[0], { name: 'custom', default: true, images: false, efforts: [] })
  assert.ok(controller.s.models[1].images)
  assert.deepEqual(controller.s.models[1].efforts, ['high'])
  await controller.open(options.home)
  assert.deepEqual(
    controller.s.sessions.map((s) => s.id),
    ['local-thread'],
  )
  assert.deepEqual(calls.find((c) => c.method === 'thread/list')!.params.modelProviders, [id])
  await assert.rejects(rpc.call('thread/resume', { threadId: 'foreign' }), /historii/)
  assert.ok(!calls.some((c) => c.method === 'thread/resume'))
  await controller.send({ text: 'Hello', model: '', effort: '' })
  assert.deepEqual(calls.find((c) => c.method === 'thread/start')!.params, {
    cwd: options.home,
    model: 'custom',
    modelProvider: id,
  })
  assert.equal(calls.find((c) => c.method === 'turn/start')!.params.model, 'custom')
  await assert.rejects(rpc.call('unknown'), /Unexpected \[ukryto\]/)
  assert.ok(!JSON.stringify(calls).includes(options.key))
})

test('manual model survives an unavailable CLI catalog, provider mismatch prevents turn dispatch', async (t) => {
  const { controller } = simulation(t, 'catalog')
  await controller.connect()
  assert.ok(controller.online)
  assert.equal(controller.s.models[0].name, 'custom')
  const other = simulation(t, 'thread')
  await other.controller.connect()
  await other.controller.open(other.options.home)
  await assert.rejects(other.controller.send({ text: 'Hello', model: '', effort: '' }), /dostawcy/)
  assert.equal(other.controller.s.thread, '')
  assert.ok(!other.calls.some((c) => c.method === 'turn/start'))
})
