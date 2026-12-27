import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { endpoint, ProfileError, Profiles, type Cipher } from '../src/main/profiles.ts'
import type { LocalCLI, ProfileInput } from '../src/profiles.ts'

const key = 'synthetic-test-key-9184'
const manual: ProfileInput = {
  kind: 'manual',
  name: 'Firma Łódź',
  baseUrl: 'https://server.invalid/v1',
  model: 'vendor/model',
  models: ['vendor/model', 'model-2'],
  key,
}

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'Luneta profile Ł '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  // Simulate the vault contract with opaque references. OS encryption itself is
  // tested separately in Electron. No test needs the user's Windows key store.
  const values = new Map<string, string>()
  const cipher: Cipher = {
    isAsyncEncryptionAvailable: async () => true,
    async encryptStringAsync(value) {
      const ref = randomUUID()
      values.set(ref, value)
      return Buffer.from(ref)
    },
    async decryptStringAsync(data) {
      const result = values.get(data.toString())
      if (result === undefined) throw Error('Invalid reference')
      return { result }
    },
  }
  const local: LocalCLI[] = []
  const open = () => new Profiles(root, cipher, () => [...local])
  return { profiles: open(), open, cipher, local, file: join(root, 'profiles.bin') }
}

test('endpoint accepts normalized HTTPS and loopback HTTP base addresses only', () => {
  assert.equal(endpoint(' HTTPS://EXAMPLE.invalid:443/api/v1/// '), 'https://example.invalid/api/v1')
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const url = 'http://' + host + ':8008/v1'
    assert.equal(endpoint(url), url)
  }
  for (const value of [
    null,
    '',
    'ftp://example.invalid',
    'https:///v1',
    'http://example.invalid',
    'http://localhost.invalid',
    'https://user:pass@example.invalid',
    'https://example.invalid/?token=x',
    'https://example.invalid/#a',
    'https://example.invalid/a b',
    'https://example.invalid/\\path',
    'https://example.invalid/\npath',
    'https://example.invalid/v1/responses',
    'https://example.invalid/v1/models/',
    'https://example.invalid/v1/CHAT/COMPLETIONS///',
    'https://example.invalid/' + 'a'.repeat(2048),
  ])
    assert.throws(() => endpoint(value), ProfileError)
})

test('invalid input fails before vault writes, catalog entries are bounded and deduplicated', async (t) => {
  const { profiles, file } = setup(t)
  const invalid: Partial<ProfileInput>[] = [
    { name: ' ' },
    { name: 'a'.repeat(65) },
    { key: '' },
    { key: 'x y' },
    { key: 'abc', name: 'abc' },
    { key: 'abc', model: 'abc' },
    { key: 'abc', baseUrl: manual.baseUrl + '/abc' },
    { key: 'x'.repeat(8193) },
    { model: '' },
    { model: 'contains space' },
    { model: 'x'.repeat(201) },
    { id: 'unknown' },
    { name: 'provider-' + key },
    { baseUrl: manual.baseUrl + '/' + key },
    { model: key },
    { kind: 'local', localId: 'arbitrary' },
  ]
  for (const change of invalid)
    await assert.rejects(profiles.update({ action: 'save', input: { ...manual, ...change } }), ProfileError)
  assert.ok(!existsSync(file))
  assert.equal(profiles.state.list.length, 0)
  const model = 'm'.repeat(200)
  const models = [
    model,
    'vendor/2',
    'vendor/2',
    '',
    key,
    'test-' + key,
    'a b',
    'a'.repeat(201),
    ...Array.from({ length: 220 }, (_, i) => 'm' + i),
  ]
  await profiles.update({ action: 'save', input: { ...manual, model, models } })
  const saved = profiles.state.list[0]
  assert.equal(saved.models.length, 200)
  assert.deepEqual(saved.models.slice(0, 3), [model, 'vendor/2', 'm0'])
  assert.ok(!JSON.stringify(saved).includes(key))
})

test('local profile requires a fresh discovery match and drops stale manual fields', async (t) => {
  const { profiles, local } = setup(t)
  const input: ProfileInput = { ...manual, kind: 'local', localId: 'codex' }
  local.push({ id: 'codex', name: 'Codex CLI', detail: 'Test' })
  profiles.scan()
  const snapshot = profiles.state
  snapshot.local[0].name = 'Changed'
  assert.equal(profiles.state.local[0].name, 'Codex CLI')
  local.length = 0
  await assert.rejects(profiles.update({ action: 'save', input }), /niedostępny/)
  local.push({ id: 'codex', name: 'Codex CLI', detail: 'Test' })
  await profiles.update({ action: 'save', input })
  assert.equal(profiles.current?.key, '')
  assert.equal(profiles.current?.baseUrl, '')
  assert.equal(profiles.current?.model, '')
  assert.deepEqual(profiles.current?.models, [])
  assert.ok(!('key' in profiles.state.list[0]))
  await assert.rejects(profiles.probe(input, 'test'), ProfileError)
})

test('save, reload, switch and delete keep the vault private and public snapshots detached', async (t) => {
  const { profiles, open, file } = setup(t)
  await profiles.load()
  await profiles.update({ action: 'save', input: manual })
  const first = profiles.state.active
  const secondKey = key + '-second'
  await profiles.update({ action: 'save', input: { ...manual, name: 'Other', key: secondKey } })
  const second = profiles.state.active
  assert.notEqual(first, second)
  const snapshot = profiles.state
  assert.ok(snapshot.list.every((p) => !('key' in p)))
  assert.ok(!JSON.stringify(snapshot).includes(key))
  assert.ok(!readFileSync(file).includes(key))
  assert.ok(!existsSync(file + '.tmp'))
  snapshot.list[0].models.push('modified')
  snapshot.list[1].name = 'modified'
  const loaded = open()
  await loaded.load()
  assert.deepEqual(loaded.state, profiles.state)
  assert.equal(loaded.current?.key, secondKey)
  await loaded.update({ action: 'switch', id: first })
  assert.equal(loaded.current?.key, key)
  const restored = open()
  await restored.load()
  assert.equal(restored.state.active, first)
  await restored.update({ action: 'delete', id: first })
  assert.equal(restored.state.active, second)
  await assert.rejects(restored.update({ action: 'switch', id: first }), ProfileError)
  await restored.update({ action: 'delete', id: second })
  assert.equal(restored.state.active, '')
  assert.equal(restored.current, undefined)
  await loaded.load()
  assert.deepEqual(loaded.state.list, [])
})

test('changing an endpoint requires its own key and creates a separate profile ID', async (t) => {
  const { profiles, file } = setup(t)
  await profiles.update({ action: 'save', input: manual })
  const id = profiles.state.active
  const edit = { ...manual, id, key: '', name: 'Renamed', baseUrl: 'https://SERVER.invalid:443/v1/' }
  await profiles.update({ action: 'save', input: edit })
  assert.equal(profiles.state.active, id)
  assert.equal(profiles.current?.key, key)
  const before = readFileSync(file)
  for (const baseUrl of [
    'https://other.invalid/v1',
    manual.baseUrl + '/other',
    'https://server.invalid:444/v1',
  ]) {
    const input = { ...edit, baseUrl }
    await assert.rejects(profiles.update({ action: 'save', input }), /Wpisz klucz/)
  }
  assert.deepEqual(readFileSync(file), before)
  await profiles.update({
    action: 'save',
    input: { ...edit, key: 'independent-test-key', baseUrl: 'https://other.invalid/v1' },
  })
  assert.notEqual(profiles.state.active, id)
  assert.equal(profiles.state.list.length, 2)
  await profiles.update({ action: 'switch', id })
  assert.equal(profiles.current?.baseUrl, manual.baseUrl)
  assert.equal(profiles.current?.key, key)
})

test('unavailable or failing vault leaves the saved profile and file unchanged', async (t) => {
  const { profiles, cipher, file } = setup(t)
  await profiles.update({ action: 'save', input: manual })
  const before = profiles.state
  const data = readFileSync(file)
  cipher.encryptStringAsync = async () => {
    throw Error('synthetic failure ' + key)
  }
  for (const available of [true, false]) {
    cipher.isAsyncEncryptionAvailable = async () => available
    await assert.rejects(
      profiles.update({ action: 'delete', id: before.active }),
      (e: unknown) => e instanceof ProfileError && !e.message.includes(key),
    )
    assert.deepEqual(profiles.state, before)
    assert.deepEqual(readFileSync(file), data)
  }
})

test('corrupt or inconsistent vault data blocks overwrites and preserves the original bytes', async (t) => {
  const { open, cipher, file } = setup(t)
  const id = randomUUID()
  const row = { ...manual, id }
  const registry = { version: 1, active: id, list: [row] }
  for (const value of [
    null,
    'invalid JSON',
    { ...registry, version: 2 },
    { ...registry, active: randomUUID() },
    { ...registry, list: [row, row] },
    { ...registry, list: [{ ...row, baseUrl: 'invalid' }] },
  ]) {
    const data =
      value === null
        ? Buffer.from('damaged')
        : await cipher.encryptStringAsync(typeof value === 'string' ? value : JSON.stringify(value))
    writeFileSync(file, data)
    const profiles = open()
    await profiles.load()
    assert.equal(profiles.current, undefined)
    assert.deepEqual(profiles.state.list, [])
    assert.match(profiles.state.error, /profiles\.bin/)
    assert.ok(!JSON.stringify(profiles.state).includes(key))
    await assert.rejects(profiles.update({ action: 'save', input: manual }), ProfileError)
    assert.deepEqual(readFileSync(file), data)
  }
})

async function localApi(t: TestContext) {
  const requests: { path: string; method: string; auth?: string; body: string }[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const path = req.url || ''
    requests.push({ path, method: req.method || '', auth: req.headers.authorization, body })
    const mode = path.split('/')[1]
    res.setHeader('Content-Type', 'application/json')
    if (mode === 'redirect') return res.writeHead(307, { Location: '/redirected/responses' }).end()
    if (mode === 'denied') return res.writeHead(401).end(JSON.stringify({ message: 'echo ' + key }))
    if (mode === 'broken') return res.end('invalid JSON ' + key)
    if (mode === 'oversize') return res.end(' '.repeat(2 * 1024 * 1024 + 1))
    if (mode === 'empty') return res.writeHead(204).end()
    if (mode === 'wrong')
      return res.end(
        JSON.stringify({
          data: [null, { id: key }, { id: 'invalid model' }],
          status: 'failed',
          output: [],
        }),
      )
    if (mode === 'error')
      return res.end(JSON.stringify({ error: { message: key }, status: 'completed', output: [] }))
    if (path.endsWith('/models'))
      return res.end(JSON.stringify({ data: [{ id: 'a' }, { id: key }, { id: 'b' }, { id: 'a' }, null] }))
    res.end(JSON.stringify({ status: 'completed', output: [{ text: key }] }))
  })
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return { url: 'http://127.0.0.1:' + address.port, requests }
}

test('local probes use the correct method, body, stored key and endpoint without persisting probe results', async (t) => {
  const { url, requests } = await localApi(t)
  const { profiles, file } = setup(t)
  const baseUrl = url + '/v1'
  await profiles.update({ action: 'save', input: { ...manual, baseUrl } })
  const before = readFileSync(file)
  const input = profiles.state.list[0]
  const catalog = await profiles.probe({ ...input, model: '' }, 'models')
  assert.deepEqual(catalog.models, ['a', 'b'])
  const result = await profiles.probe(input, 'test')
  assert.match(result.message!, /Responses API/)
  assert.ok(!JSON.stringify([catalog, result, profiles.state]).includes(key))
  assert.deepEqual(
    requests.map((r) => [r.method, r.path]),
    [
      ['GET', '/v1/models'],
      ['POST', '/v1/responses'],
    ],
  )
  assert.ok(requests.every((r) => r.auth === 'Bearer ' + key))
  assert.equal(requests[0].body, '')
  const body = JSON.parse(requests[1].body)
  assert.equal(body.model, input.model)
  assert.equal(body.store, false)
  assert.ok(!requests[1].body.includes(key))
  for (const action of ['models', 'test'] as const)
    await assert.rejects(profiles.probe({ ...input, baseUrl: url + '/other' }, action), /Wpisz klucz/)
  assert.equal(requests.length, 2)
  assert.deepEqual(readFileSync(file), before)
})

test('HTTP errors, redirects, malformed and oversized responses fail without exposing response bodies', async (t) => {
  const { url, requests } = await localApi(t)
  const { profiles, file } = setup(t)
  const scenarios: [string, RegExp][] = [
    ['denied', /HTTP 401/],
    ['redirect', /Przekierowania/],
    ['broken', /Brak poprawnej/],
    ['oversize', /2 MiB/],
    ['empty', /pustą/],
    ['wrong', /modeli|Responses API/],
  ]
  for (const action of ['models', 'test'] as const) {
    const cases: [string, RegExp][] = [...scenarios]
    if (action === 'test') cases.push(['error', /Responses API/])
    for (const [mode, expected] of cases) {
      const count = requests.length
      await assert.rejects(
        profiles.probe({ ...manual, baseUrl: url + '/' + mode }, action),
        (e: unknown) => {
          assert.ok(e instanceof ProfileError)
          assert.match(e.message, expected)
          assert.ok(!e.message.includes(key))
          return true
        },
      )
      assert.equal(requests.length, count + 1)
    }
  }
  assert.ok(!requests.some((r) => r.path.startsWith('/redirected/')))
  assert.deepEqual(profiles.state.list, [])
  assert.ok(!existsSync(file))
})
