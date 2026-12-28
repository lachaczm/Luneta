import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const [, , directory, expectedVersion] = process.argv
if (!directory) throw Error('node qa/site.mjs <katalog> [wersja]')
const urlFor = (lang = '') => pathToFileURL(resolve(directory, lang, 'index.html')).href
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  for (const lang of ['pl', 'en', 'ru'])
    for (const javaScriptEnabled of [false, true]) {
      const page = await browser.newPage({ offline: true, javaScriptEnabled, reducedMotion: 'reduce' })
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('requestfailed', (request) => errors.push(request.url()))
      await page.goto(urlFor(lang))
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      assert.equal(await page.locator('.language-dialog[open]').count(), 0)
      assert.equal(await page.locator('link[hreflang]').count(), 3)
      if (lang !== 'pl') assert.doesNotMatch(await page.locator('body').innerText(), /[ąćłóęśżźń]/i)
      const field = (key) => page.locator(`[data-release="${key}"]`)
      const version = expectedVersion ?? (await field('version').first().textContent())
      assert.match(version, /^\d+\.\d+\.\d+$/)
      assert.deepEqual(await field('version').allTextContents(), [version, version])
      assert.equal(await page.locator('[data-unsigned]').isVisible(), true)
      const base = `https://github.com/lachaczm/Luneta/releases/download/v${version}/`
      const prefix = 'Luneta-' + (version === '2.1.0' ? '2.1' : version) + '-'
      for (const [key, name] of Object.entries({
        setup: prefix + 'Setup.exe',
        portable: prefix + 'Portable.zip',
        checksums: version === '2.1.0' ? prefix + 'SHA256.txt' : 'SHA256SUMS.txt',
      })) {
        const links = await field(key).all()
        assert.equal(links.length, 2)
        for (const link of links) {
          assert.equal(await link.getAttribute('href'), base + name)
          assert.ok(await link.isVisible())
        }
      }
      const timeline = page.locator('#zmiany')
      const current = timeline.locator('.release').first()
      assert.equal(await timeline.locator('.release[open]').count(), 1)
      assert.equal(await current.locator('> summary strong').textContent(), 'v' + version)
      assert.ok(await current.evaluate((el) => el.open))
      assert.equal(await timeline.locator('.removed[open]').count(), 0)
      for (const width of [1440, 820, 390, 320]) {
        await page.setViewportSize({ width, height: 900 })
        assert.ok(await timeline.evaluate((el) => getComputedStyle(el).display === 'grid'))
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      }
      for (const details of await timeline.locator('details').all()) {
        if (await details.evaluate((el) => el.open)) continue
        await details.locator('> summary').click()
        assert.ok(await details.evaluate((el) => el.open))
      }
      await current.locator('> summary').click()
      assert.ok(!(await current.evaluate((el) => el.open)))
      if (javaScriptEnabled) {
        await page.locator('#tab-queue').click()
        assert.ok(await page.locator('#panel-queue').isVisible())
      }
      await page.locator('a.guide[href="./instrukcja.html"]').click()
      await page.waitForURL('**/instrukcja.html')
      assert.equal(await page.locator('h1').innerText(), 'Luneta ' + version)
      assert.equal(await field('setup-name').textContent(), prefix + 'Setup.exe')
      assert.equal(await field('portable-name').textContent(), prefix + 'Portable.zip')
      assert.equal(await page.locator('script').count(), 0)
      assert.deepEqual(errors, [])
      assert.equal(await page.locator('.guide-page:visible').count(), 1)
      await page.close()
      console.log(
        `Luneta ${version} · Edge offline · JS ${javaScriptEnabled ? 'włączony' : 'wyłączony'} · OK`,
      )
    }
  for (const javaScriptEnabled of [true, false]) {
    const page = await browser.newPage({ javaScriptEnabled, offline: true })
    await page.goto(urlFor() + '#pobierz')
    if (javaScriptEnabled) {
      await page.locator('.language-dialog[open]').waitFor({ timeout: 5000 })
      await page.locator('.language-dialog label[lang=ru]').click()
      await page.locator('.language-dialog button').click()
      await page.waitForURL('**/ru/index.html#pobierz', { timeout: 5000 })
      await page.locator('.language-change').click()
      await page.locator('.language-dialog label[lang=en]').click()
      await page.locator('.language-dialog button').click()
      await page.waitForURL('**/en/index.html#pobierz', { timeout: 5000 })
    } else {
      await page.locator('.language-links [lang=ru]').click()
      await page.waitForURL('**/ru/index.html')
    }
    await page.goto(pathToFileURL(resolve(directory, 'instrukcja.html')).href)
    for (const code of ['en', 'ru', 'pl']) {
      await page.locator('.guide-lang [lang=' + code + ']').click()
      assert.equal(await page.locator('.guide-page:visible').getAttribute('lang'), code)
      await page.locator('.guide-page:visible .jump').click()
      assert.equal(await page.locator('.guide-page:visible').getAttribute('lang'), code)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
