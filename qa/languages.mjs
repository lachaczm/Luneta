import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { launch, settings, preselect, waitIdle, until } from './launch.mjs'
import { version } from '../src/shared.ts'
import { tr } from '../src/i18n.ts'
import history from '../changelog.json' with { type: 'json' }

const user = settings()
const prefs = join(user, 'language.json')
const errors = []
async function session(options, run) {
  const app = await launch(user, { ...options, languageScreen: true })
  try {
    app.page.on('pageerror', (e) => errors.push(e.message))
    await run(app)
    assert.deepEqual(errors, [])
  } finally {
    await app.stop()
  }
}
async function choose(page, lang, remember = true) {
  const picker = page.locator('.language-picker')
  await picker.locator('label[lang=' + lang + ']').click()
  await picker.locator('[type=checkbox]').setChecked(remember)
  await picker.locator('button.primary').click()
  await picker.waitFor({ state: 'detached' })
  await page.waitForFunction((lang) => document.documentElement.lang === lang, lang)
}
await session({ wizard: true }, async ({ page, shot }) => {
  assert.equal(await page.locator('.setup,.update-welcome').count(), 0)
  assert.equal(await page.locator('.language-picker [type=checkbox]').isChecked(), true)
  await shot('Luneta-' + version + '-Start')
  await choose(page, 'en', false)
  await page.getByLabel('Provider name', { exact: true }).fill('Żółć Язык')
  await page.locator('.language-button').click()
  await choose(page, 'ru', false)
  assert.equal(await page.getByLabel('Название поставщика', { exact: true }).inputValue(), 'Żółć Язык')
  await page.locator('.update-badge').click()
  await page.getByText(history[0].translations.ru.name, { exact: true }).waitFor()
  assert(!existsSync(prefs))
})
const project = join(user, 'Obserwatorium')
mkdirSync(project)
preselect(user, project)
const text = 'Zażółć gęślą jaźń — Млечный Путь'
await session({ studio: true }, async ({ page, read, shot }) => {
  await page.locator('.language-start').waitFor()
  await choose(page, 'ru')
  await page.locator('.connection .online').waitFor()
  await waitIdle(page)
  const id = (await read()).tabId
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill(text)
  await until(page, (s) => s.draft.text === text)
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'б', code: 'Comma', ctrlKey: true })),
  )
  await page.locator('.settings').waitFor()
  await shot('settings-ru')
  await page.locator('.language-button').click()
  await choose(page, 'en')
  await page.getByRole('button', { name: 'Appearance', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await read()).tabId, id)
  assert.equal(await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue(), text)
  assert.equal(JSON.parse(readFileSync(prefs, 'utf8')).language, 'en')
})
await session({ studio: true }, async ({ page }) => {
  await page.locator('.connection .online').waitFor()
  assert.equal(await page.locator('.language-start').count(), 0)
  assert.equal(await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue(), text)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.locator('.language-button').click()
  await choose(page, 'pl', false)
  await page.getByRole('button', { name: tr('Wygląd', 'pl'), exact: true }).waitFor()
  assert(!existsSync(prefs))
})
writeFileSync(join(user, 'updates.json'), JSON.stringify({ auto: false, lastSeen: '2.1.0' }))
await session({ studio: true }, async ({ page }) => {
  assert.equal(await page.locator('.update-welcome').count(), 0)
  await choose(page, 'ru')
  await page.getByRole('dialog', { name: 'Luneta обновлена' }).waitFor()
  await page.getByRole('button', { name: 'Начать', exact: true }).click()
})
console.log(
  'PASS language choice, opt-out, wizard, Russian shortcuts, live switch, retained draft, upgrade ordering',
)
