import { version } from '../src/shared.ts'
// Exercise first launch and switching through the shipping UI, against loopback only.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { settings, fixture, launch, until, waitIdle, family } from './launch.mjs'
const user = settings(),
  project = fixture(),
  key = 'qa-' + randomUUID(),
  other = 'qa-' + randomUUID()
const model = 'nebula-mini',
  name = 'Obserwatorium AI',
  text = 'Lokalna odpowiedź testowa.',
  calls = []
const localKey = 'qa-local-' + randomUUID()
const errors = []
const server = createServer(async (req, res) => {
  try {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw || '{}')
    calls.push(req.url)
    res.setHeader('Content-Type', 'application/json')
    if (req.headers.authorization !== 'Bearer ' + (calls.length > 4 ? localKey : key)) {
      res.writeHead(401)
      return res.end(JSON.stringify({ error: 'private ' + key }))
    }
    if (req.url === '/v1/models' && req.method === 'GET')
      return res.end(JSON.stringify({ data: [{ id: model }, { id: 'kosmos/max' }, { id: model }] }))
    assert.equal(req.url, '/v1/responses')
    assert.equal(body.model, model)
    assert.equal(req.method, 'POST')
    assert(!raw.includes(key) && !raw.includes(localKey))
    const item = {
      type: 'message',
      id: 'msg_' + calls.length,
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text, annotations: [] }],
    }
    const response = {
      id: 'resp_' + calls.length,
      object: 'response',
      model,
      status: 'completed',
      output: [item],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
    }
    if (!body.stream) {
      assert.equal(body.store, false)
      assert.equal(body.max_output_tokens, 16)
      return res.end(JSON.stringify(response))
    }
    assert(raw.includes('Test wysyłania'))
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const events = [
      { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response },
    ]
    setTimeout(() => {
      for (const [sequence_number, e] of events.entries())
        res.write('event: ' + e.type + '\ndata: ' + JSON.stringify({ ...e, sequence_number }) + '\n\n')
      res.end()
    }, 1300)
  } catch (e) {
    errors.push(e)
    res.writeHead(500).end('{}')
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const base = 'http://127.0.0.1:' + server.address().port
const file = join(user, 'profiles.bin')
let a, first, second
async function start() {
  a = await launch(user, { wizard: true, localTestKey: localKey })
  const { page } = a
  page.on('pageerror', (err) => errors.push(err))
  return {
    ...a,
    button: (name) => page.getByRole('button', { name, exact: true }),
    field: (name) => page.getByLabel(name, { exact: true }),
    entry: (name) => page.getByRole('region', { name, exact: true }),
  }
}
async function ready(label) {
  const state = await until(
    a.page,
    (s) =>
      s.profiles.list.find((x) => x.id === s.profiles.active)?.name === label &&
      s.connection !== 'connecting' &&
      !s.action,
    30000,
  )
  assert.equal(state.connection, 'online', state.problem)
  assert(!JSON.stringify(state).includes(key))
  assert(!JSON.stringify(state).includes(other))
  await a.page.locator('.connection .online').waitFor()
  await waitIdle(a.page)
  return state
}
async function stop() {
  const current = a
  a = null
  await current.stop()
}
try {
  const { page, read, shot, button, field } = await start()
  await field('Nazwa dostawcy').waitFor()
  const blank = await read()
  assert.equal(blank.profiles.active, '')
  assert.deepEqual(blank.profiles.list, [])
  assert.deepEqual(blank.profiles.local, [])
  assert(!family(a.child.pid).some((p) => p.Name.toLowerCase() === 'codex.exe'))
  assert(!existsSync(file))
  await shot('Luneta-' + version + '-Profiles')
  await button('Profil CLI').click()
  assert(await field('Wykryty profil CLI').isDisabled())
  await button('Własne API').click()
  await field('Nazwa dostawcy').fill(name)
  await field('Adres bazowy API').fill(base + '/v1/')
  await field('Klucz API').fill('qa-invalid')
  assert.equal(await field('Klucz API').getAttribute('type'), 'password')
  await button('Pobierz modele').click()
  await page.getByRole('alert').filter({ hasText: '401' }).waitFor()
  assert(!(await page.locator('body').innerText()).includes(key))
  await field('Klucz API').fill(key)
  await button('Pobierz modele').click()
  await field('Dostępne modele').waitFor()
  assert.equal(await field('Model').inputValue(), model)
  await button('Testuj połączenie').click()
  await button('Wyślij test').waitFor()
  assert.deepEqual(calls, ['/v1/models', '/v1/models'])
  await button('Wyślij test').click()
  await page.getByRole('status').filter({ hasText: 'Responses API' }).waitFor()
  await button('Zapisz i użyj').click()
  const state = await ready(name)
  first = state.profiles.active
  assert.equal(state.version, '0.180.0')
  assert.deepEqual(
    state.models.map((x) => x.name),
    [model, 'kosmos/max'],
  )
  assert.equal(calls.length, 3)
  assert(!readFileSync(file).includes(key))
  assert(!readFileSync(file).includes(name))
  await stop()
  console.log(
    'PASS fresh wizard, no automatic CLI, 401, model discovery, confirmation, encrypted Windows storage',
  )
  // Place a temporary folder in the test profile’s recent list, then open it from the shipping UI.
  const config = join(user, 'profiles', first, 'luneta.json')
  writeFileSync(config, JSON.stringify({ recent: [project] }))
  const b = await start()
  await ready(name)
  await b.page.locator('.row.folder button').first().click()
  await until(b.page, (s) => s.project === project && !s.action)
  await waitIdle(b.page)
  const box = b.field('Wiadomość')
  await box.fill('Test wysyłania')
  await b.button('Wyślij').click()
  await until(b.page, (s) => s.active, 15000)
  assert.match(
    (await b.page.evaluate((id) => window.luneta.profile({ action: 'delete', id }), first)).error,
    /zadanie/,
  )
  const completed = await until(b.page, (s) => !s.active && s.turns.length && !s.action, 30000)
  assert.equal(completed.turns.at(-1).status, 'completed', completed.turns.at(-1).error)
  assert.equal(completed.turns.at(-1).messages.at(-1).text, text)
  await box.fill('Szkic A')
  await until(b.page, (s) => s.draft.text === 'Szkic A')
  await b.button('Zarządzaj profilami').click()
  await b.button('Edytuj').click()
  assert.equal(await b.field('Klucz API').inputValue(), '')
  await b.field('Adres bazowy API').fill(base + '/v2')
  assert(await b.button('Zapisz i użyj').isDisabled())
  await b.field('Nazwa dostawcy').fill('Inny dostawca')
  await b.field('Klucz API').fill(other)
  await b.page.locator('#provider-model').fill('manualny')
  await b.button('Zapisz i użyj').click()
  const clean = await ready('Inny dostawca')
  second = clean.profiles.active
  assert.notEqual(first, second)
  assert.equal(clean.profiles.list.length, 2)
  assert.equal(clean.draft.text, '')
  assert.equal(clean.project, '')
  assert.equal(clean.turns.length, 0)
  assert.equal(clean.models[0].name, 'manualny')
  await b.button('Zarządzaj profilami').click()
  await b.entry(name).getByText('Przełącz').click()
  const previous = await ready(name)
  assert.equal(previous.draft.text, 'Szkic A')
  assert.equal(previous.thread, completed.thread)
  assert.equal(previous.turns.at(-1).messages.at(-1).text, text)
  console.log(
    'PASS production EXE + bundled CLI + SSE, blocked deletion during work, manual model, separate endpoint, draft and history restored',
  )
  await b.button('Zarządzaj profilami').click()
  await b.entry('Inny dostawca').getByText('Usuń', { exact: true }).click()
  await b.button('Usuń profil').click()
  await until(b.page, (s) => s.profiles.list.length === 1)
  await b.button('Dodaj profil').click()
  await b.button('Profil CLI').click()
  const home = join(user, '.codex')
  mkdirSync(home, { recursive: true })
  const toml = join(home, 'config.toml')
  const source =
    'model_provider="observatory"\nmodel="' +
    model +
    '"\n[model_providers.observatory]\nname="Sim"\nbase_url="' +
    base +
    '/v1"\nwire_api="responses"\nenv_key="TEST_LOCAL_CLI_KEY"\n'
  writeFileSync(toml, source)
  await b.button('Odśwież listę').click()
  await b.field('Wykryty profil CLI').selectOption('codex')
  await b.field('Nazwa dostawcy').fill('Lokalny CLI')
  await b.button('Zapisz i użyj').click()
  const local = await ready('Lokalny CLI')
  assert.equal(readFileSync(toml, 'utf8'), source)
  assert.equal(calls.length, 4)
  await stop()
  writeFileSync(
    join(user, 'profiles', local.profiles.active, 'luneta.json'),
    JSON.stringify({ recent: [project] }),
  )
  const localApp = await start()
  await ready('Lokalny CLI')
  await localApp.page.locator('.row.folder button').first().click()
  await until(localApp.page, (s) => s.project === project && !s.action)
  await waitIdle(localApp.page)
  for (let i = 1; i <= 2; i++) {
    await localApp.field('Wiadomość').fill('Test wysyłania CLI ' + i)
    await localApp.button('Wyślij').click()
    const state = await until(localApp.page, (s) => !s.active && s.turns.length === i && !s.action, 30000)
    assert.equal(state.turns.at(-1).status, 'completed', state.turns.at(-1).error)
    assert.equal(state.model, model)
    assert(!JSON.stringify(state).includes(key))
  }
  assert.equal(calls.length, 6)
  console.log('PASS local Codex profile with own authentication and two turns using a custom model')
  await localApp.button('Zarządzaj profilami').click()
  await localApp.entry(name).getByText('Usuń', { exact: true }).click()
  await localApp.button('Usuń profil').click()
  await localApp.entry(name).waitFor({ state: 'detached' })
  await localApp.entry('Lokalny CLI').getByText('Usuń', { exact: true }).click()
  await localApp.button('Usuń profil').click()
  await localApp.field('Nazwa dostawcy').waitFor()
  assert.equal((await localApp.read()).profiles.list.length, 0)
  await stop()
  assert.equal(readFileSync(toml, 'utf8'), source)
  for (const item of readdirSync(user, { recursive: true })) {
    const path = join(user, item)
    if (!statSync(path).isFile()) continue
    const buf = readFileSync(path)
    for (const secret of [key, other, localKey])
      assert(!buf.includes(secret) && !buf.includes(Buffer.from(secret, 'utf16le')), 'Plaintext in ' + item)
  }
  assert.deepEqual(errors, [])
  console.log('PASS local CLI discovery, untouched configuration, deletion, no test secret in profile tree')
  const damaged = Buffer.from('corrupt-vault')
  writeFileSync(file, damaged)
  const c = await start()
  await c.page.getByRole('alert').filter({ hasText: 'profiles.bin' }).waitFor()
  assert(await c.button('Zapisz i użyj').isDisabled())
  await stop()
  assert.deepEqual(readFileSync(file), damaged)
  console.log('PASS corrupt profile file preserved and explained')
} finally {
  if (a) await stop()
  server.closeAllConnections()
  server.close()
}
