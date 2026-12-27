import assert from 'node:assert/strict'
import { join } from 'node:path'
import { launch, settings, preselect, family, until, waitIdle } from './launch.mjs'

// Use the isolated workflow simulator, whose saved history contains exactly
// one finished turn. A replay would create another running turn on reconnect.
const user = settings()
const project = join(user, 'Biblioteka Łódź')
const thread = '00000000-0000-7000-9000-000000000057'
preselect(user, project)
const app = await launch(user, { steer: true })
const { page, read } = app
function simulator() {
  const processes = family(app.child.pid)
  const launchers = processes.filter(
    (p) => p.ParentProcessId === app.child.pid && p.Name.toLowerCase() === 'cmd.exe',
  )
  assert.equal(launchers.length, 1)
  const peers = processes.filter(
    (p) => p.ParentProcessId === launchers[0].ProcessId && p.Name.toLowerCase() === 'node.exe',
  )
  assert.equal(peers.length, 1)
  return peers[0].ProcessId
}
try {
  await waitIdle(page)
  const first = await read()
  assert.equal(first.project, project)
  assert.equal(first.models[0].name, 'symulator-lokalny')
  assert.equal(await page.evaluate((id) => window.luneta.resume(id), thread), '')
  await page.locator('.transcript').waitFor()
  const input = page.getByRole('textbox', { name: 'Wiadomość' })
  await input.fill('Przerwane zadanie')
  await input.press('Enter')
  await until(page, (s) => s.active === 'running' && !s.action, 8000)
  assert.equal(
    await page.evaluate(async () => {
      const { tabId, draft } = await window.luneta.read()
      return window.luneta.enqueue(tabId, { ...draft, text: 'Zadanie w kolejce' })
    }),
    '',
  )
  await input.fill('Zachowaj ten szkic')
  const before = await until(
    page,
    (s) => s.queue.length === 1 && s.draft.text === 'Zachowaj ten szkic',
    5000,
  )
  assert.equal(before.paused, '')
  const original = simulator()
  process.kill(original)
  const lost = await until(page, (s) => s.connection === 'offline', 8000)
  assert(lost.paused)
  assert.equal(lost.runningTab, '')
  await until(page, (s) => s.connection === 'online' && !s.action && s.turns.length === 1, 20000)
  await page.waitForTimeout(550)
  assert.notEqual(simulator(), original)
  const restored = await read()
  assert.equal(restored.connection, 'online')
  assert.equal(restored.thread, thread)
  assert.equal(restored.tabId, before.tabId)
  assert.deepEqual(
    restored.turns.map((t) => t.id),
    ['old'],
  )
  assert.equal(restored.runningTab, '')
  assert.equal(restored.active, '')
  assert.deepEqual(restored.queue, before.queue)
  assert(restored.paused)
  assert.equal(restored.draft.text, 'Zachowaj ten szkic')
  assert.equal(await input.inputValue(), restored.draft.text)
  console.log(
    'PASS simulated CLI process loss, automatic reconnect, original thread, no turn replay, draft and paused queue preserved',
  )
} finally {
  await app.stop()
}
