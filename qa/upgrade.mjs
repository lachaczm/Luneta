// Run the actual, hash-pinned 2.1.0 installer and the candidate on an isolated Windows profile.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { version } from '../src/shared.ts'
import { artifact, sha256 } from '../scripts/runtime.mjs'
import { dataDir, launch, preselect, qa, settings, until, waitIdle } from './launch.mjs'

const oldName = 'Luneta-2.1-Setup.exe'
const local = resolve('..', 'outputs', oldName)
const oldSetup = existsSync(local) ? local : await artifact(oldName)
assert.equal(await sha256(oldSetup), 'c9b1b1820b4f58ab200b1ea86b053157a8224ed528459a54591a63d0637304ec')
const setup = resolve('release', 'Luneta-' + version + '-Setup.exe')
const manifest = JSON.parse(readFileSync('release/payload.json', 'utf8'))
assert.equal(manifest.version, version)
assert.ok(existsSync(setup))
const tools = resolve('..', 'build-tools')
mkdirSync(tools, { recursive: true })
const stage = mkdtempSync(join(tools, 'upgrade-'))
const target = join(stage, 'Luneta próbna Łódź')
const exe = join(target, 'Luneta.exe')
const user = settings()
const prefs = join(user, 'updates.json')
const vault = join(user, 'profiles.bin')
const workspace = join(dataDir(user), 'workspace.bin')
const project = join(user, 'Projekt Łódź')
const queued = 'Zadanie po ręcznym wznowieniu'
const draft = 'Prywatny szkic przed aktualizacją'
const errors = []

// NSIS consumes the final /D= path verbatim, including spaces.
function install(file, update = false) {
  const args = ['/S', '/ISOLATED', ...(update ? ['/UPDATE'] : []), '/D=' + target]
  const child = spawn(file, args, {
    argv0: '"' + file + '"',
    windowsVerbatimArguments: true,
    windowsHide: true,
    cwd: stage,
    timeout: 300000,
    stdio: 'ignore',
  })
  const completed = new Promise((resolve) => {
    child.once('error', resolve)
    child.once('exit', resolve)
  })
  return { child, completed }
}

function checkInstall() {
  assert.equal(readFileSync(join(target, '.luneta-universal'), 'ascii'), 'Luneta Universal isolated')
  for (const name of ['test-desktop.lnk', 'test-menu.lnk']) {
    assert.ok(readFileSync(join(target, name)).includes(Buffer.from('Luneta.exe', 'utf16le')))
  }
}

function encrypted(path, values) {
  const data = readFileSync(path)
  assert.ok(data.length)
  for (const value of values) {
    for (const encoding of ['utf8', 'utf16le']) assert.ok(!data.includes(Buffer.from(value, encoding)))
  }
  return data
}

let app, update, original
async function start() {
  app = await launch(user, { exe })
  app.page.on('pageerror', (error) => errors.push(error.message))
  await waitIdle(app.page)
  const state = await app.read()
  assert.equal(state.connection, 'online', state.problem)
  assert.equal(state.storageError, '')
  assert.equal(state.project, project)
  assert.equal(state.profiles.list[0].name, 'Test CLI')
  return state
}
async function stop() {
  const running = app
  app = undefined
  await running.stop()
}

try {
  assert.equal(await install(oldSetup).completed, 0, 'Instalacja 2.1.0')
  checkInstall()
  mkdirSync(project)
  preselect(user, project)
  // Disable online checks in the candidate without supplying a previous-version marker.
  writeFileSync(prefs, JSON.stringify({ auto: false }))
  await start()
  assert.equal(
    await app.page.evaluate(async (text) => {
      const { tabId, draft } = await window.luneta.read()
      return window.luneta.enqueue(tabId, { ...draft, text })
    }, queued),
    '',
  )
  await until(app.page, (s) => s.queue.length === 1 && s.paused, 8000)
  await app.page.getByRole('textbox', { name: 'Wiadomość', exact: true }).fill(draft)
  original = await until(app.page, (s) => s.draft.text === draft, 8000)
  const profile = encrypted(vault, ['dummy-qa-token', 'Test CLI'])
  const started = Date.now()
  assert.equal(
    await install(setup).completed,
    2,
    'Instalator bez /UPDATE powinien odmówić przy otwartej aplikacji',
  )
  // Keep the EXE locked beyond a normal failed attempt. /UPDATE must wait for safe shutdown.
  const wait = Math.min(6000, Math.max(1500, 2 * (Date.now() - started)))
  update = install(setup, true)
  await delay(wait)
  assert.equal(update.child.exitCode, null, 'Instalator nie zaczekał na zamknięcie Lunety')
  assert.equal(app.child.exitCode, null)
  await stop()
  const saved = encrypted(workspace, [draft, queued])
  assert.equal(await update.completed, 0, 'Aktualizacja z 2.1.0')
  checkInstall()
  assert.equal(await sha256(join(target, 'resources', 'app.asar')), manifest.files['resources\\app.asar'])
  assert.deepEqual(readFileSync(vault), profile)
  assert.deepEqual(readFileSync(workspace), saved)
  console.log(
    'PASS 2.1.0 → ' +
      version +
      ', installer lock refusal and /UPDATE wait, shortcuts and encrypted files preserved',
  )

  for (const first of [true, false]) {
    const state = await start()
    const { page } = app
    const updates = await page.evaluate(() => window.luneta.update('read'))
    assert.equal(updates.installed, true)
    assert.equal(updates.auto, false)
    assert.equal(updates.history[0].version, version)
    assert.equal(updates.welcomeFrom, first ? '2.1.0' : undefined)
    const welcome = page.locator('.update-welcome')
    if (first) {
      await welcome.waitFor()
      assert.equal(await welcome.locator('.update-versions span').innerText(), '2.1.0')
      assert.equal(await welcome.locator('.update-versions strong').innerText(), 'Luneta ' + version)
      await app.shot('Luneta-' + version + '-Powitanie')
      await welcome.getByRole('button', { name: 'Zaczynamy', exact: true }).click()
      await page.waitForFunction(async () => !(await window.luneta.update('read')).welcomeFrom)
    }
    await welcome.waitFor({ state: 'detached' })
    assert.equal(state.profiles.active, original.profiles.active)
    assert.equal(state.tabId, original.tabId)
    assert.equal(state.draft.text, draft)
    assert.deepEqual(state.queue, original.queue)
    assert.ok(state.paused)
    assert.equal(state.runningTab, '')
    await stop()
    assert.equal(JSON.parse(readFileSync(prefs, 'utf8')).lastSeen, version)
    assert.deepEqual(readFileSync(vault), profile)
    encrypted(workspace, [draft, queued])
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS one-time welcome and two launches with the same encrypted profile, draft and paused queue',
  )
} finally {
  try {
    if (app) await stop()
  } finally {
    await update?.completed
    assert.equal(dirname(stage), tools)
    assert.equal(dirname(user), qa)
    for (const path of [stage, user]) rmSync(path, { recursive: true, force: true, maxRetries: 5 })
  }
}
