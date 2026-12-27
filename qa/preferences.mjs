import { dataDir } from './launch.mjs'
// Runs only against the studio fixture in an isolated Electron profile.
import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { settings, qa, preselect, testEnvironment, until, waitIdle } from './launch.mjs'
const user = settings(),
  folder = join(user, 'Obserwatorium')
mkdirSync(folder)
preselect(user, folder)
const config = join(dataDir(user), 'luneta.json')
writeFileSync(
  config,
  JSON.stringify({
    ...JSON.parse(readFileSync(config, 'utf8')),
    prefs: { model: 'Wycofany', effort: 'legacy' },
  }),
)
const env = testEnvironment(user, { studio: true })
const target = join(folder, 'próba.md')
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  env,
  args: ['--user-data-dir=' + user, '.'],
  timeout: 50000,
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  await page.locator('.connection .online').waitFor({ timeout: 20000 })
  await waitIdle(page)
  const state = () => page.evaluate(() => window.luneta.read())
  const button = (name) => page.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    await page.waitForTimeout(240)
    await page.screenshot({ path: join(qa, name + '.png'), scale: 'css' })
  }
  const resize = (w, h) =>
    app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [w, h])
  const escape = () => page.keyboard.press('Escape')
  const box = page.getByLabel('Wiadomość', { exact: true })
  assert.equal((await state()).models[0].name, 'Astra · symulator')
  await box.fill('Zachowany szkic')
  await page.getByText('Model szkicu jest niedostępny. Wybierz inny model.').waitFor()
  assert(await button('Wyślij').isDisabled())
  await page.getByRole('combobox', { name: 'Model', exact: true }).click()
  await page.getByRole('option', { name: 'Astra · symulator', exact: true }).click()
  await until(page, (s) => s.draft.model === '' && s.draft.effort === '', 3500)
  assert.equal(await box.inputValue(), 'Zachowany szkic')
  assert(await button('Wyślij').isEnabled())
  await box.fill('')
  console.log('PASS recovered a draft with an unavailable model and effort')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.keyboard.press('Control+,')
  const modal = page.getByRole('dialog')
  await modal.waitFor()
  await page.getByTitle('Morski').click()
  await modal.getByRole('combobox', { name: 'Motyw' }).selectOption('light')
  await modal.getByRole('switch', { name: 'Widok kompaktowy' }).check()
  await modal.getByRole('slider').press('ArrowRight')
  await page.locator('#app.light.compact[data-accent=sea]').waitFor()
  assert.equal((await state()).prefs.size, 16)
  await shot('personalizacja')
  await button('Praca z Astrą').click()
  await modal.getByRole('combobox', { name: 'Model nowych rozmów' }).selectOption('Astra · symulator')
  await modal.getByRole('combobox', { name: 'Poziom rozumowania' }).selectOption('ultra')
  await modal.getByRole('combobox', { name: 'Wyślij wiadomość' }).selectOption('ctrl')
  await resize(820, 520)
  for (const name of ['Prywatność', 'Wygląd', 'Szablony', 'Praca z Astrą', 'Animacje']) {
    await modal.getByRole('button', { name, exact: true }).click()
    await modal.getByRole('heading', { name, exact: true }).waitFor()
    const overflow = await modal.evaluate((el) =>
      [el, ...el.querySelectorAll('.settings,nav,.pref-page,.pref-row')]
        .filter((n) => n.scrollWidth > n.clientWidth + 2)
        .map((n) => n.className),
    )
    assert.deepEqual(overflow, [])
  }
  await shot('settings-small')
  await resize(1380, 860)
  await shot('settings-effects')
  await button('Persistent').click()
  await page.locator('.fx-cinema[data-mode=persistent]').waitFor()
  await page.locator('.fx-cinema').waitFor({ state: 'hidden' })
  assert.equal((await state()).turns.length, 0)
  assert.equal((await state()).draft.effort, 'ultra')
  console.log(
    'PASS themes, compact mode, accent, size, narrow settings, defaults, Persistent preview without sending',
  )
  const mime = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 40
    canvas.height = 32
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#1859b4'
    ctx.fillRect(0, 0, 40, 32)
    const results = []
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      const blob = await new Promise((ok) => canvas.toBlob(ok, type))
      try {
        const a = await window.luneta.pasteImage(
          (await window.luneta.read()).tabId,
          new Uint8Array(await blob.arrayBuffer()),
        )
        results.push([type, a.kind])
      } catch (e) {
        results.push([type, e.message])
      }
    }
    for (const ev of ['paste', 'drop']) {
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'))
      const data = new DataTransfer()
      data.items.add(new File([blob], 'test.png', { type: 'image/png' }))
      const event =
        ev === 'paste'
          ? new ClipboardEvent(ev, { clipboardData: data, bubbles: true, cancelable: true })
          : new DragEvent(ev, { dataTransfer: data, bubbles: true, cancelable: true })
      document.querySelector('.composer textarea').dispatchEvent(event)
      for (
        let i = 0;
        i < 70 && document.querySelectorAll('.draft-files img').length < (ev === 'paste' ? 1 : 2);
        i++
      )
        await new Promise((r) => setTimeout(r, 40))
    }
    return results
  })
  console.log('Image formats', mime)
  assert.equal((await state()).draft.attachments.length, 2)
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, resolve('dist/icon.png'))
  await button('Dodaj obraz').click()
  await page.locator('.draft-files img').nth(2).waitFor()
  assert.equal((await state()).draft.attachments[2].name, 'icon.png')
  await box.fill('Zbadaj załączone obrazy.')
  await box.press('Enter')
  assert((await box.inputValue()).endsWith('\n'))
  assert.equal((await state()).turns.length, 0)
  await box.press('Control+Enter')
  await until(page, (s) => !!s.active && s.turns[0]?.steps?.length > 0, 8000)
  await button('Zatrzymaj').click()
  await waitIdle(page)
  await box.fill('Prywatny szkic pominięty w eksporcie')
  await app.evaluate(({ dialog, BrowserWindow }, path) => {
    let n = 0
    dialog.showSaveDialog = async (parent, options) => {
      if (parent !== BrowserWindow.getAllWindows()[0] || !options.defaultPath.endsWith('.md'))
        throw Error('Nieprawidłowe okno zapisu')
      n++
      return n === 1 ? { canceled: true } : { canceled: false, filePath: n === 2 ? path + '.txt' : path }
    }
  }, target)
  const save = button('Eksportuj rozmowę do Markdown')
  await save.click()
  assert(!existsSync(target))
  await save.click()
  await page.getByText('Wybierz nazwę z rozszerzeniem .md').waitFor()
  assert(!existsSync(target + '.txt'))
  await save.click()
  await page.waitForTimeout(300)
  const doc = readFileSync(target, 'utf8')
  for (const phrase of [
    '## Ty',
    '## Asystent',
    'Zbadaj załączone obrazy.',
    'Załączniki',
    'Porównuję wpisy',
    '### Plan',
  ])
    assert(doc.includes(phrase), phrase)
  assert(!doc.includes('Prywatny szkic') && !doc.includes('base64,'))
  await page.keyboard.press('Control+n')
  await until(page, (s) => s.tabs.length === 2, 3500)
  await page.getByRole('tab').nth(1).waitFor()
  await page.keyboard.press('Control+Shift+Tab')
  await until(page, (s) => s.draft.text.includes('Prywatny szkic'), 3500)
  await page.locator('.chat-tab:first-child.current').waitFor()
  await page.waitForFunction(() =>
    document.querySelector('.composer textarea').value.includes('Prywatny szkic'),
  )
  await page.keyboard.press('Control+w')
  await page.getByRole('dialog', { name: 'Odrzucić niewysłany szkic?' }).waitFor()
  await escape()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal((await state()).tabs.length, 2)
  await page.keyboard.press('Control+Tab')
  await until(page, (s) => s.draft.text === '', 3500)
  await page.locator('.chat-tab:nth-child(2).current').waitFor()
  await page.keyboard.press('Control+w')
  await until(page, (s) => s.tabs.length === 1, 3500)
  assert((await state()).draft.text.includes('Prywatny szkic'))
  console.log('PASS synthetic paste, drop, image picker, Ctrl+Enter, Markdown export and tab shortcuts')
  assert(mime.every(([, kind]) => kind === 'image'))
} finally {
  await app.close()
}
