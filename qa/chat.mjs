import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, preselect, settings, waitIdle } from './launch.mjs'

const profile = settings()
const project = join(profile, 'Obserwatorium')
mkdirSync(project)
preselect(profile, project)
const app = await launch(profile, { studio: true, performance: true, streamMs: 9000, holdStream: true })
const { page, read } = app
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const box = page.getByRole('textbox', { name: 'Wiadomość', exact: true })
const find = page.getByRole('textbox', { name: 'Szukaj w rozmowie' })
const older = page.locator('.chat-find .find-older')
const current = page.locator('.message[data-find=current]')
const badge = page.getByRole('button', { name: 'Nowa treść. Na koniec rozmowy' })
const scroll = page.locator('.chat-scroll')
const distance = () => scroll.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
// Follow mode can still scroll to the bottom during layout, before Chromium
// delivers the scroll event. Keep scrolling up until the UI confirms we left
// the bottom. The unread badge must then appear on its own as text arrives.
const scrollBack = (top) =>
  page.waitForFunction((target) => {
    const el = document.querySelector('.chat-scroll')
    // Fractional Windows display scaling can round a requested CSS pixel.
    if (Math.abs(el.scrollTop - target) > 1) {
      el.scrollTop = target
      return false
    }
    return document.querySelector('.composer-wrap .down') !== null
  }, top)
const position = () => current.evaluate((el) => el.getBoundingClientRect().top)
const result = async (counter, label) => {
  await page.locator('.chat-find [role=status]').filter({ hasText: counter }).waitFor()
  if (label) assert((await current.innerText()).includes(label))
}
// Let input arrive before the next application animation frame, as it can on
// a busy CI runner. Playwright's select and Delete are separate browser tasks.
const deferFrames = () =>
  page.evaluate(() => {
    const original = window.requestAnimationFrame
    const callbacks = []
    window.requestAnimationFrame = (callback) => {
      callbacks.push(callback)
      return 0
    }
    window.releaseComposerFrames = () => {
      window.requestAnimationFrame = original
      delete window.releaseComposerFrames
      for (const callback of callbacks) callback(performance.now())
    }
  })
const releaseFrames = () => page.evaluate(() => window.releaseComposerFrames?.())

try {
  await page.setViewportSize({ width: 1360, height: 820 })
  await waitIdle(page)
  // A specific old message pair formats its clock once per render. Count only
  // these invocations, independently of date labels in the task selector.
  await page.evaluate(() => {
    const proto = Intl.DateTimeFormat.prototype
    const original = Object.getOwnPropertyDescriptor(proto, 'format')
    window.clockCalls = 0
    Object.defineProperty(proto, 'format', {
      ...original,
      get() {
        const format = original.get.call(this)
        return (date) => {
          if (+date === (1700000000 + 183 * 60) * 1000 && this.resolvedOptions().hour) window.clockCalls++
          return format(date)
        }
      },
    })
    window.restoreClock = () => Object.defineProperty(proto, 'format', original)
  })
  await page.getByTitle('Kalibracja teleskopu', { exact: true }).click()
  await page.getByText('Obserwacja 181', { exact: true }).waitFor()
  await waitIdle(page)
  const beforeExport = (await read()).turns.length
  assert((await read()).older)
  await page.getByRole('button', { name: 'Eksportuj rozmowę do Markdown' }).click()
  const partial = page.getByRole('dialog', { name: 'Wczytano tylko część rozmowy' })
  await partial.getByRole('button', { name: 'Anuluj' }).click()
  await partial.waitFor({ state: 'detached' })
  assert.equal((await read()).turns.length, beforeExport)
  await page.evaluate(() => document.fonts.ready)
  const initialHeight = await box.evaluate((el) => el.clientHeight)
  console.log('Composer baseline', initialHeight)
  const initial = await page.evaluate(() => window.clockCalls)
  assert(initial >= 2)
  await box.pressSequentially('Szkic', { delay: 65 })
  await waitIdle(page)
  assert.equal(await page.evaluate(() => window.clockCalls), initial)
  const reuse = page.locator('.mine').last().getByTitle('Użyj ponownie jako szkicu')
  await deferFrames()
  await reuse.click()
  assert.equal(await box.inputValue(), 'Szkic\nObserwacja 200')
  await box.selectText()
  await releaseFrames()
  await box.press('Delete')
  await page.waitForFunction((height) => {
    const el = document.querySelector('.composer textarea')
    return el.value === '' && el.clientHeight === height
  }, initialHeight)
  await box.fill('Wiersz\n'.repeat(20))
  await page.waitForFunction(
    (height) => document.querySelector('.composer textarea').clientHeight > height,
    initialHeight,
  )
  const tall = await box.evaluate((el) => ({ height: el.clientHeight, content: el.scrollHeight }))
  assert(tall.height > initialHeight && tall.height <= 185 && tall.height < tall.content)
  await box.fill('')
  await page.waitForFunction(
    (height) => document.querySelector('.composer textarea')?.clientHeight === height,
    initialHeight,
  )
  await deferFrames()
  await reuse.click()
  await page.keyboard.press('Control+n')
  await page.getByRole('tab', { selected: true }).filter({ hasText: 'Obserwatorium' }).waitFor()
  await box.fill('Szkic drugiej karty')
  await box.press('Home')
  await releaseFrames()
  assert.equal(await box.evaluate((el) => el.selectionStart), 0)
  assert.equal(await box.inputValue(), 'Szkic drugiej karty')
  await page.keyboard.press('Control+Shift+Tab')
  await reuse.waitFor()
  assert.equal(await box.inputValue(), 'Obserwacja 200')
  await box.fill('')
  console.log('PASS immediate draft selection/delete and caret isolation across tabs')
  await page.keyboard.press('Control+f')
  await find.fill('POMIAR')
  await result('1 / 20', 'Pomiar 181')
  await page.waitForFunction(() => CSS.highlights.get('chat-search')?.size === 20)
  assert(
    await current
      .locator('.prose')
      .evaluate(
        (el) => getComputedStyle(el, '::highlight(chat-search)').backgroundColor !== 'rgba(0, 0, 0, 0)',
      ),
  )
  await find.press('Enter')
  await find.press('Enter')
  await result('3 / 20', 'Pomiar 183')
  await scroll.evaluate((el) => {
    el.scrollTop += 72
  })
  const anchor = await position()
  await older.click()
  await result('23 / 40', 'Pomiar 183')
  assert(Math.abs((await position()) - anchor) < 2, 'Scrolled away from the selected message')
  assert.equal(await find.inputValue(), 'POMIAR')
  assert(await find.evaluate((el) => el === document.activeElement))
  assert.equal(await badge.count(), 0)
  await find.press('Shift+Enter')
  await result('22 / 40', 'Pomiar 182')
  await find.fill('mira.csv')
  await result('Brak wyników')
  await page.setViewportSize({ width: 820, height: 520 })
  await older.click()
  await result('1 / 1', 'Obserwacja 141')
  assert(await find.evaluate((el) => el === document.activeElement))
  assert(await page.locator('.chat-find').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await find.press('Escape')
  await page.setViewportSize({ width: 1360, height: 820 })
  await page.locator('.older').click()
  await page.getByText('Obserwacja 121', { exact: true }).waitFor()
  assert.equal(await badge.count(), 0)
  console.log('PASS draft reuse, search history, stable match, viewport, focus and attachments')

  await box.fill('Pokaż kod')
  await box.press('Enter')
  const stop = page.getByRole('button', { name: 'Zatrzymaj', exact: true })
  await stop.waitFor()
  await page.keyboard.press('Control+f')
  assert(await older.isDisabled())
  await find.press('Escape')
  await scrollBack(250)
  assert.equal(await badge.count(), 0)
  const readingAt = await scroll.evaluate((el) => el.scrollTop)
  const before = await page.evaluate(() => window.clockCalls)
  writeFileSync(join(profile, 'start-stream'), '')
  await badge.waitFor()
  const code = page.locator('.message.theirs pre code').last()
  await code.filter({ hasText: 'const star' }).waitFor()
  assert.equal(await code.locator('.hljs-keyword').count(), 0)
  await box.pressSequentially('Wskazówka', { delay: 50 })
  assert.equal(await scroll.evaluate((el) => el.scrollTop), readingAt)
  assert.equal(await page.evaluate(() => window.clockCalls), before)
  await page.evaluate(() => window.restoreClock())
  await badge.click()
  await page.locator('.down').waitFor({ state: 'detached' })
  assert((await distance()) < 10)
  await scrollBack(200)
  const secondReadingAt = await scroll.evaluate((el) => el.scrollTop)
  await badge.waitFor()
  assert.equal(await scroll.evaluate((el) => el.scrollTop), secondReadingAt)
  await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await badge.waitFor({ state: 'hidden' })
  await stop.click()
  await waitIdle(page)
  await code.locator('.hljs-keyword').first().waitFor()
  assert.equal((await read()).turns.at(-1).status, 'interrupted')
  assert.equal(await box.inputValue(), 'Wskazówka')
  assert.deepEqual(errors, [])
  console.log('PASS no rerenders of old messages, unread indicator, follow, streamed code and stop')
} catch (error) {
  // Preserve the original assertion even if closing the failed scenario times out.
  console.error(error)
  console.error(
    'Composer at failure',
    await box
      .evaluate((el) => ({
        value: el.value,
        height: el.clientHeight,
        content: el.scrollHeight,
        font: getComputedStyle(el).font,
        minimum: getComputedStyle(el).minHeight,
        fonts: document.fonts.status,
      }))
      .catch(() => null),
  )
  throw error
} finally {
  await app.stop()
}
