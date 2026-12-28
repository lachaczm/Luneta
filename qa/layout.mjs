import { dataDir } from './launch.mjs'
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { qa, fixture, settings, until, waitIdle, testEnvironment } from './launch.mjs'
const user = settings(),
  project = fixture()
const require = createRequire(import.meta.url)
const env = testEnvironment(user, { outage: true })
const start = async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    env,
    args: ['--user-data-dir=' + user, '.'],
    timeout: 70000,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(13000)
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), user)
  await page.locator('.connection .online').waitFor({ timeout: 45000 })
  await waitIdle(page)
  return { app, page }
}
const { app, page } = await start()
const resize = (width, height) =>
  app.evaluate(
    ({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setSize(...bounds),
    [width, height],
  )
const read = () => page.evaluate(() => window.luneta.read())
const shot = async (label) => {
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(qa, label + '.png'), scale: 'css' })
}
try {
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  assert.equal((await read()).turns.length, 0)
  await page.locator('.welcome .start').waitFor()
  await page.locator('.chat[data-still]').waitFor({ state: 'attached' })
  await shot('welcome')
  await page.getByRole('button', { name: 'Wznów z CLI' }).click()
  await page.getByRole('dialog', { name: 'Rozmowy z CLI' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => typeof window.process), 'undefined')
  assert(
    !(await page.evaluate(() =>
      Object.keys(window.luneta).some((k) =>
        ['write', 'execute', 'spawn', 'call', 'invoke', 'readFile'].includes(k),
      ),
    )),
  )
  // This is a contract test for the native picker. It supplies test paths
  // to the production handler without driving the Windows file dialog.
  const second = fixture()
  await app.evaluate(
    ({ dialog, BrowserWindow }, paths) => {
      globalThis.selectionCalls = []
      dialog.showOpenDialog = async (parent, options) => {
        globalThis.selectionCalls.push({
          ownsDialog: parent === BrowserWindow.getAllWindows()[0],
          options,
        })
        const cwd = paths.shift()
        return { canceled: !cwd, filePaths: cwd ? [cwd] : [] }
      }
    },
    [null, project, second, null],
  )
  const input = page.getByRole('textbox', { name: 'Wiadomość' })
  await input.fill('Szkic Łódź •%$&|')
  await page.getByRole('button', { name: 'Wybierz folder', exact: true }).click()
  const firstCall = await app.evaluate(() => globalThis.selectionCalls[0])
  assert(firstCall.ownsDialog)
  assert(firstCall.options.properties.includes('openDirectory'))
  assert(!firstCall.options.properties.includes('openFile'))
  assert.equal(firstCall.options.buttonLabel, 'Otwórz projekt')
  assert.equal((await read()).project, '')
  assert.deepEqual((await read()).recent, [])
  assert.equal(await input.inputValue(), 'Szkic Łódź •%$&|')
  await page.locator('.start').click()
  await until(page, (s) => s.project === project && !s.action)
  await page.waitForTimeout(180)
  assert.equal(await input.inputValue(), 'Szkic Łódź •%$&|')
  await page.locator('.suggestions button').first().click()
  assert((await input.inputValue()).includes('Przejrzyj'))
  await input.press('Shift+Enter')
  assert((await input.inputValue()).endsWith('\n'))
  assert.equal((await read()).turns.length, 0)
  await input.fill('')
  await page.getByRole('button', { name: 'Szablony', exact: true }).click()
  const templates = page.getByRole('textbox', { name: 'Szukaj szablonów' })
  await templates.fill('Dodaj testy')
  await templates.press('Enter')
  assert((await input.inputValue()).includes('Sprawdź'))
  assert.equal((await read()).draft.text, await input.inputValue())
  await page.keyboard.press('Control+f')
  const find = page.getByRole('textbox', { name: 'Szukaj w rozmowie' })
  await find.fill('testy')
  assert.equal(await page.locator('.chat-find [role=status]').innerText(), 'Brak wyników')
  await find.press('Escape')
  await find.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Wiadomość')
  await input.fill('')
  assert.equal((await read()).draft.text, '')
  await shot('welcome-project')
  await page.keyboard.press('Control+o')
  await until(page, (s) => !s.action && s.project === second)
  await page.locator('.row.folder').nth(1).waitFor()
  assert.deepEqual((await read()).recent, [second, project])
  await page
    .locator('.folder button')
    .filter({ hasText: project.split('\\').at(-1) })
    .first()
    .click()
  await until(page, (s) => !s.action && s.project === project, 8000)
  await page
    .locator('.project-name')
    .filter({ hasText: project.split('\\').at(-1) })
    .waitFor()
  assert.deepEqual((await read()).recent, [project, second])
  await page.getByRole('button', { name: /^Otwórz folder/ }).click()
  await waitIdle(page)
  assert.equal(await app.evaluate(() => globalThis.selectionCalls.length), 4)
  assert.equal((await read()).project, project)
  console.log('PASS folder picker contract, cancel twice, Ctrl+O and recent projects')
  const size = (q) => page.locator(q).evaluate((x) => x.getBoundingClientRect().width)
  const drag = async (n, amount) => {
    const b = await page.getByRole('separator').nth(n).boundingBox()
    await page.mouse.move(b.x + 4, b.y + 100)
    await page.mouse.down()
    await page.mouse.move(b.x + 4 + amount, b.y + 100, { steps: 10 })
    await page.mouse.up()
  }
  await resize(1360, 820)
  await page.waitForTimeout(300)
  if (!(await page.locator('.inspect').isVisible())) {
    await page.getByRole('button', { name: 'Przebieg i zmiany', exact: true }).click()
    await page.locator('.inspect').waitFor()
  }
  const left = await size('.sidebar'),
    right = await size('.inspect')
  await drag(0, 40)
  await drag(1, -50)
  assert(Math.abs((await size('.sidebar')) - left - 40) < 3)
  assert(Math.abs((await size('.inspect')) - right - 50) < 3)
  await page.getByRole('separator').first().press('ArrowLeft')
  assert(Math.abs((await size('.sidebar')) - left - 24) < 3)
  for (const [label, selector] of [
    ['Czat', '.chat'],
    ['Projekty', '.sidebar'],
    ['Przebieg i zmiany', '.inspect'],
  ]) {
    const btn = page.getByRole('button', { name: label, exact: true })
    await btn.click()
    assert(await page.locator(selector).isHidden())
    await btn.click()
    assert(await page.locator(selector).isVisible())
  }
  await page.getByRole('button', { name: 'Zmień motyw' }).click()
  await page.locator('.light').waitFor()
  await shot('light')
  for (const [width, height] of [
    [1060, 620],
    [820, 520],
    [1440, 880],
  ]) {
    await resize(width, height)
    await shot('size-' + width)
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.composer,.compose-controls,.sidebar,.chat,.chat-head,.tabs,.inspect,.layout,.titlebar,.welcome',
        ),
      ]
        .filter((e) => e.scrollWidth - e.clientWidth > 2)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(overflow, [])
  }
  console.log('PASS isolated IPC, draft, Shift+Enter, splitters, panels, theme, widths 820/1060/1440')
} finally {
  await app.close()
}
const next = await start()
try {
  const s = await next.page.evaluate(() => window.luneta.read())
  assert.equal(s.project, project)
  assert.equal(s.prefs.theme, 'light')
  assert(Math.abs(s.prefs.left - 274) < 3)
  assert(Math.abs(s.prefs.right - 388) < 3)
  assert.deepEqual(
    Object.keys(JSON.parse(readFileSync(join(dataDir(user), 'luneta.json'), 'utf8'))).sort(),
    ['favorite', 'pinned', 'prefs', 'project', 'recent'],
  )
  assert.equal(await next.page.locator('textarea').inputValue(), '')
  console.log('PASS restart preferences, project metadata and empty draft')
} finally {
  await next.app.close()
}
