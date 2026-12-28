import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright-core'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import history from '../changelog.json' with { type: 'json' }
import { version } from '../src/shared.ts'
import { launch, settings, testEnvironment, waitIdle, qa } from './launch.mjs'

// The shipping wizard must remain usable without a profile or a network connection.
const blank = settings()
const wizard = await launch(blank, { wizard: true })
try {
  const { page } = wizard
  await page.getByLabel('Nazwa dostawcy', { exact: true }).waitFor()
  assert.equal(await page.title(), 'Luneta ' + version)
  await page.locator('.update-badge').click()
  const state = await page.evaluate(() => window.luneta.update('read'))
  assert.equal(state.installed, false)
  assert.equal(state.welcomeFrom, undefined)
  assert.deepEqual(state.history, history)
  await page.locator('.update-center').waitFor()
  assert.equal(await page.locator('.update-release[open]').count(), 1)
  assert.equal(await page.locator('.update-release').count(), history.length)
  assert.equal(await page.locator('.update-removed[open]').count(), 0)
  const toggle = page.getByRole('switch', { name: 'Sprawdzaj automatycznie' })
  for (const enabled of [true, false]) {
    await toggle.click()
    await page.waitForFunction(
      async (value) => (await window.luneta.update('read')).auto === value,
      enabled,
    )
    await page.locator('[role=switch]' + (enabled ? ':checked' : ':not(:checked)')).waitFor()
    assert.equal(await toggle.isChecked(), enabled)
  }
  assert.equal(JSON.parse(readFileSync(join(blank, 'updates.json'), 'utf8')).auto, false)
  await page.keyboard.press('Escape')
  await page.locator('.update-center').waitFor({ state: 'detached' })
  assert(!existsSync(join(blank, 'profiles.bin')))
} finally {
  await wizard.stop()
}

// Stub only the development Electron main process's fetch. No bypass or QA URL in the application.
const user = settings()
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  env: testEnvironment(user, { outage: true }),
  args: ['--user-data-dir=' + user, '.'],
  timeout: 70000,
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  await page.locator('.connection .online').waitFor()
  await waitIdle(page)
  const next = version
    .split('.')
    .map((n, i) => Number(n) + (i === 2 ? 1 : 0))
    .join('.')
  const notes = JSON.stringify([{ ...history[0], version: next, name: 'Wydanie próbne' }, ...history])
  const zip = 'Luneta-' + next + '-Portable.zip'
  const prefix = 'https://github.com/lachaczm/Luneta/releases/download/v' + next + '/'
  const fixture = {
    [zip]: 'test zip',
    ['Luneta-' + next + '-Setup.exe']: 'test setup',
    'changelog.json': notes,
    'SHA256SUMS.txt': 'manifest',
  }
  const release = {
    tag_name: 'v' + next,
    draft: false,
    prerelease: false,
    assets: Object.entries(fixture).map(([name, body]) => ({
      name,
      state: 'uploaded',
      size: Buffer.byteLength(body),
      digest: 'sha256:' + createHash('sha256').update(body).digest('hex'),
      browser_download_url: prefix + name,
    })),
  }
  await app.evaluate(
    (_electron, { release, fixture, prefix }) => {
      globalThis.fetch = async (input) => {
        const url = String(input)
        if (url === 'https://api.github.com/repos/lachaczm/Luneta/releases/latest')
          return Response.json(release)
        const name = url.slice(prefix.length)
        if (!url.startsWith(prefix) || !Object.hasOwn(fixture, name)) throw Error('Unexpected request')
        return new Response(fixture[name])
      }
    },
    { release, fixture, prefix },
  )
  await page.locator('.update-badge').click()
  await page.getByRole('button', { name: 'Sprawdź teraz' }).click()
  await page.locator('.update-badge i').waitFor()
  await page.locator('.update-release').first().getByText('Wydanie próbne').waitFor()
  assert.deepEqual(readdirSync(join(user, 'updates')), [])
  await page.screenshot({ path: join(qa, 'aktualizacje.png') })
  await page.getByRole('button', { name: /Pobierz ZIP/ }).click()
  await page.getByRole('button', { name: 'Pokaż w folderze' }).waitFor()
  assert.equal(readFileSync(join(user, 'updates', zip), 'utf8'), fixture[zip])
  assert.equal(await page.getByRole('button', { name: 'Uruchom ponownie i zaktualizuj' }).count(), 0)
  assert.ok((await page.evaluate(() => window.luneta.update('install'))).error)
  console.log(
    'PASS aktualizacje w kreatorze i ustawieniach, historia offline, nowe wydanie, pobieranie Portable po kliknięciu',
  )
} finally {
  await app.close()
}
