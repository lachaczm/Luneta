import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSite, renderGuide, renderIndex } from '../scripts/site.mjs'
import type { ReleaseNotes } from '../src/updates.ts'
import history from '../changelog.json' with { type: 'json' }
import pkg from '../package.json' with { type: 'json' }
import mobile from '../android/version.json' with { type: 'json' }

function fixture(version: string, short = false) {
  const prefix = 'Luneta-' + (short ? version.split('.').slice(0, 2).join('.') : version) + '-'
  const filenames = [
    prefix + 'Setup.exe',
    prefix + 'Portable.zip',
    short ? prefix + 'SHA256.txt' : 'SHA256SUMS.txt',
  ]
  return {
    tag_name: 'v' + version,
    draft: false,
    prerelease: false,
    assets: filenames.map((name, i) => ({
      name,
      size: [380_101_234, 381_876_543, 650][i],
      digest: 'sha256:' + 'e'.repeat(64),
      state: 'uploaded',
      browser_download_url: `https://github.com/lachaczm/Luneta/releases/download/v${version}/${name}`,
    })),
  }
}

const legacy = history.filter((entry) => entry.version === '2.1.0')
const future: ReleaseNotes = {
  version: '2.10.0',
  date: '2027-03-07',
  name: 'Test <b>html</b> $&',
  added: [],
  fixed: ['Pliki & foldery'],
  removed: ['<img src=x>'],
}

test('published site and offline guide reflect the same app version and history', (t) => {
  const output = mkdtempSync(join(tmpdir(), 'Luneta strona Ł '))
  t.after(() => rmSync(output, { recursive: true, force: true, maxRetries: 3 }))
  const release = fixture(pkg.version)
  buildSite(release, history, output)
  const index = readFileSync(join(output, 'index.html'), 'utf8')
  const guide = readFileSync(join(output, 'instrukcja.html'), 'utf8')
  assert.equal(guide, renderGuide(pkg.version))
  assert.ok(guide.includes(`<title>Luneta ${pkg.version} ·`))
  assert.ok(guide.includes('%APPDATA%\\Luneta-2.1'))
  assert.ok(guide.includes('Uruchom ponownie i zaktualizuj'))
  assert.doesNotMatch(guide, /<script/)
  for (const file of release.assets) assert.equal(index.split(file.browser_download_url).length - 1, 2)
  assert.equal(index.split(`data-release="version">${pkg.version}</span>`).length - 1, 2)
  assert.equal(index.match(/<details class="release" open>/g)?.length, 1)
  assert.equal(index.match(/<details class="release"/g)?.length, history.length)
  for (const entry of history) {
    const change = index.indexOf(`<strong>v${entry.version}</strong>`)
    assert.ok(change > 0)
    for (const item of [...entry.added, ...entry.fixed, ...entry.removed]) {
      const escaped = item.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      assert.ok(index.includes(`<li>${escaped}</li>`, change))
    }
  }
  for (const file of ['.nojekyll', 'assets/night.webp', 'site.js', 'style.css', 'pierwszy-start.png'])
    assert.ok(existsSync(join(output, file)))
  assert.throws(() => buildSite(release, history, output), /pusty katalog/)
})

test('new release HTML works without JS and escapes changelog text, keeping removals collapsed', () => {
  const index = renderIndex(fixture(future.version), [future, ...legacy])
  assert.equal(index.match(/380 MB/g)?.length, 2)
  assert.match(index, /382 MB/)
  assert.match(index, /data-unsigned>Instalator nie ma podpisu cyfrowego/)
  assert.match(index, /releases\/tag\/v2\.10\.0/)
  assert.match(index, /releases\/latest/)
  assert.doesNotMatch(index, /api\.github\.com|releases\.js|\/download\/v2\.1\.0\/|359 MB|360 MB/)
  const [latest, older] = index.split('<details class="release"').slice(1)
  assert.match(latest, /^ open>/)
  assert.match(latest, /Test &lt;b&gt;html&lt;\/b&gt; \$&amp;/)
  assert.match(latest, /7 marca 2027/)
  assert.match(latest, /Poprawki.*Pliki &amp; foldery/)
  assert.match(latest, /<details class="removed"><summary>Usunięto<\/summary><ul><li>&lt;img src=x&gt;/)
  assert.doesNotMatch(latest, /Nowości/)
  assert.match(older, /^>/)
  assert.match(older, /Nowości/)
  assert.doesNotMatch(older, /Poprawki|Usunięto/)
  assert.match(renderGuide(future.version), /Luneta-2\.10\.0-Setup\.exe/)
})

test('2.1.0 alone accepts historical short filenames and omits updater controls from the guide', () => {
  const index = renderIndex(fixture('2.1.0', true), legacy)
  assert.match(index, /\/v2\.1\.0\/Luneta-2\.1-SHA256\.txt/)
  assert.match(index, /\/v2\.1\.0\/Luneta-2\.1-Portable\.zip/)
  assert.doesNotMatch(renderGuide('2.1.0'), /Uruchom ponownie i zaktualizuj/)
  assert.throws(() => renderIndex(fixture(future.version, true), [future]))
})

test('Android download is rendered in every language only with a valid published APK', () => {
  const release = fixture(pkg.version)
  const name = `Luneta-Android-${mobile.version}.apk`
  const apk = {
    ...release.assets[0],
    name,
    size: 32_000_000,
    browser_download_url: `https://github.com/lachaczm/Luneta/releases/download/v${pkg.version}/${name}`,
  }
  for (const language of ['pl', 'en', 'ru']) {
    assert.doesNotMatch(renderIndex(release, history, language), /href="#android"|data-mobile="apk"|\.apk"/)
    const html = renderIndex({ ...release, assets: [...release.assets, apk] }, history, language)
    assert(html.includes(apk.browser_download_url))
    assert(html.includes('href="#android"'))
    assert(html.includes('href="./instrukcja.html#android"'))
    assert(html.replace(/<[^>]+>/g, '').includes(`Android ${mobile.version}`))
    assert(html.includes('32 MB'))
    assert.doesNotMatch(html, /\{\{ANDROID_/)
  }
  const next = fixture(future.version)
  const url = apk.browser_download_url.replace('/v' + pkg.version + '/', '/v' + future.version + '/')
  const html = renderIndex({ ...next, assets: [...next.assets, { ...apk, browser_download_url: url }] }, [
    future,
  ])
  assert(html.includes(url))
  assert(!html.includes(apk.browser_download_url))
  for (const invalid of [
    { ...apk, size: 0 },
    { ...apk, browser_download_url: 'https://example.invalid/app.apk' },
    { ...apk, state: 'starter' },
  ])
    assert.throws(() => renderIndex({ ...release, assets: [...release.assets, invalid] }, history))
  assert.throws(() => renderIndex({ ...release, assets: [...release.assets, apk, apk] }, history))
})

test('site rejects unpublished, incomplete, conflicting or mismatched release data', () => {
  const release = fixture(future.version)
  const [setup, portable] = release.assets
  for (const invalid of [
    { draft: true },
    { prerelease: true },
    { tag_name: 'v2.10.0-rc' },
    { assets: [setup, portable] },
    { assets: [...release.assets, setup] },
    { assets: [{ ...setup, browser_download_url: 'https://example.invalid' }, ...release.assets.slice(1)] },
    { assets: [{ ...setup, size: 0 }, ...release.assets.slice(1)] },
  ])
    assert.throws(() => renderIndex({ ...release, ...invalid }, [future]))
  assert.throws(() => renderIndex(release, legacy))
  assert.throws(() => renderGuide('2.10.0<script>'))
})
