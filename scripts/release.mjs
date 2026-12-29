import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { buildManifest, manifestBytes, manifestLimit, verifyManifest } from '../src/main/ota.ts'
import { createHash, createPrivateKey, sign } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import pkg from '../package.json' with { type: 'json' }
import { androidName, verifyAndroid } from './android-release.mjs'
import history from '../changelog.json' with { type: 'json' }
import { tr } from '../src/i18n.ts'
import {
  localizedNotes,
  releaseAsset,
  stableVersion,
  compareVersions,
  validateHistory,
} from '../src/updates.ts'
import { buildSite, renderGuide } from './site.mjs'

const repo = 'lachaczm/Luneta'
const { version } = pkg
const tag = 'v' + version
const prefix = 'Luneta-' + version + '-'
const out = resolve('release/publish')
const notesName = 'changelog.json'
const sums = 'SHA256SUMS.txt'
const binaries = [prefix + 'Setup.exe', prefix + 'Portable.zip']
const guide = prefix + 'Instrukcja.html'
const image = prefix + 'Start.png'
const changes = prefix + 'Zmiany.md'
const ota = prefix + 'OTA.json'
const files = [...binaries, guide, image, changes, notesName]
const url = (name) => 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name
const bytesHash = (data) => createHash('sha256').update(data).digest('hex')
async function hash(path) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path)) h.update(chunk)
  return h.digest('hex')
}
export function check() {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  assert(compareVersions(version, '2.1.0') > 0)
  assert.deepEqual(validateHistory(history, version), history)
  assert(Buffer.byteLength(JSON.stringify(history)) < 1024 ** 2)
  assert.equal(history.at(-1).version, '2.1.0')
  assert(history.every((entry, i) => !i || entry.date <= history[i - 1].date))
  assert(renderGuide(version).includes(binaries[0]))
}
export function releaseText(entry) {
  return ['pl', 'en', 'ru']
    .map((lang) => releaseSection(localizedNotes(entry, lang), lang))
    .join('\n---\n\n')
}
function releaseSection(entry, lang) {
  const sections = ['## Luneta ' + entry.version + ' · ' + entry.name, entry.date + ' · Windows 11 x64']
  for (const [key, heading] of [
    ['added', 'Nowości'],
    ['fixed', 'Poprawki'],
    ['removed', 'Usunięto'],
  ]) {
    const title = tr(heading, lang)
    if (!entry[key].length) continue
    const list = entry[key].map((item) => '- ' + item).join('\n')
    sections.push(
      key === 'removed'
        ? '<details><summary>' + title + '</summary>\n\n' + list + '\n\n</details>'
        : '### ' + title + '\n\n' + list,
    )
  }
  if (lang !== 'pl') {
    const setup = '**Luneta-' + entry.version + '-Setup.exe**',
      zip = '**Luneta-' + entry.version + '-Portable.zip**'
    const url = 'https://lachaczm.github.io/Luneta/' + lang + '/'
    sections.push(
      ...(lang === 'en'
        ? [
            '### Installation',
            'Close Luneta. Run ' +
              setup +
              ' or extract all of ' +
              zip +
              '. Update 2.1.0 manually. In later versions click the version number.',
            'The installer is unsigned. Verify SHA-256 against **SHA256SUMS.txt**.',
            '[Website](' + url + ') · [User guide](' + url + 'instrukcja.html)',
          ]
        : [
            '### Установка',
            'Закройте Luneta. Запустите ' +
              setup +
              ' или распакуйте ' +
              zip +
              ' целиком. Обновите 2.1.0 вручную. В следующих версиях нажмите номер версии.',
            'У установщика нет цифровой подписи. Сверьте SHA-256 с **SHA256SUMS.txt**.',
            '[Сайт](' + url + ') · [Руководство](' + url + 'instrukcja.html)',
          ]),
    )
  } else
    sections.push(
      '### Instalacja',
      'Pobierz **Luneta-' +
        entry.version +
        '-Setup.exe** albo rozpakuj całe archiwum **Luneta-' +
        entry.version +
        '-Portable.zip**. Zamknij poprzednią wersję przed instalacją. Z Lunety 2.1.0 przejdź ręcznie. W kolejnych wydaniach kliknij numer wersji w aplikacji.',
      'Instalator nie ma podpisu Authenticode. Sprawdź sumę SHA-256 pobranego pliku w **SHA256SUMS.txt**.',
      '[Strona Lunety](https://lachaczm.github.io/Luneta/) · [Instrukcja](https://lachaczm.github.io/Luneta/instrukcja.html)',
    )
  if (compareVersions(entry.version, '2.5.0') >= 0) {
    const instructions = {
      pl: 'Android 8.0 lub nowszy: pobierz **' + androidName + '** i zainstaluj APK. Na komputerze włącz dostęp zdalny, udostępnij projekty i potwierdź sparowanie telefonu. PC z Lunetą i własnym Codex CLI musi pozostać włączony. Zezwól na powiadomienia, aby odbierać informacje o zakończeniu i oczekujących zgodach.',
      en: 'Android 8.0 or later: download **' + androidName + '** and install the APK. Enable remote access on your PC, share projects and approve phone pairing. Keep the PC running Luneta and your own Codex CLI. Allow notifications for completion and pending approvals.',
      ru: 'Android 8.0 или новее: скачайте **' + androidName + '** и установите APK. Включите удалённый доступ на ПК, откройте доступ к проектам и подтвердите сопряжение телефона. ПК с Luneta и вашим Codex CLI должен оставаться включённым. Разрешите уведомления о завершении задач и ожидающих решениях.',
    }
    sections.push('### Android ' + androidName.slice('Luneta-Android-'.length, -4), instructions[lang])
  }
  return sections.join('\n\n') + '\n'
}
async function checksums(folder) {
  const lines = []
  for (const name of [...files, ...(lstatSync(join(folder, androidName), { throwIfNoEntry: false }) ? [androidName] : [])]) lines.push((await hash(join(folder, name))) + '  ' + name)
  return lines.join('\n') + '\n'
}

async function prepare() {
  check()
  const payload = JSON.parse(readFileSync('release/payload.json', 'utf8'))
  assert.equal(payload.version, version)
  mkdirSync(out, { recursive: true })
  for (const name of binaries) copyFileSync(join('release', name), join(out, name))
  copyFileSync('release/Luneta-win32-x64/Instrukcja.html', join(out, guide))
  copyFileSync(join('qa-results', image), join(out, image))
  writeFileSync(join(out, notesName), JSON.stringify(history) + '\n')
  writeFileSync(join(out, changes), releaseText(history[0]))
  writeFileSync(join(out, sums), await checksums(out))
  const candidate = await inspect()
  const site = mkdtempSync(resolve('release/preview-'))
  buildSite(candidate, history, site)
  copyFileSync(join(out, image), join(site, 'pierwszy-start.png'))
  execFileSync(process.execPath, ['qa/site.mjs', site, version], { stdio: 'inherit' })
  console.log('Wydanie próbne', tag, site, '\n' + readFileSync(join(out, sums), 'utf8'))
}
async function inspect(folder = out, signed = false) {
  const names = [...files, ...(lstatSync(join(folder, androidName), { throwIfNoEntry: false }) ? [androidName] : []), ...(signed ? [ota] : [])]
  check()
  assert.deepEqual(readdirSync(folder).sort(), [...names, sums].sort())
  for (const name of [...names, sums]) assert(lstatSync(join(folder, name)).isFile())
  const content = (name) => readFileSync(join(folder, name), 'utf8')
  assert.deepEqual(JSON.parse(content(notesName)), history)
  assert.equal(content(changes), releaseText(history[0]))
  assert.equal(content(guide).replaceAll('\r\n', '\n'), renderGuide(version).replaceAll('\r\n', '\n'))
  const checks =
    (await checksums(folder)) + (signed ? (await hash(join(folder, ota))) + '  ' + ota + '\n' : '')
  assert.equal(content(sums), checks)
  const assets = [...names, sums].map((name, i) => ({
    name,
    state: 'uploaded',
    browser_download_url: url(name),
    size: lstatSync(join(folder, name)).size,
    digest: 'sha256:' + (name === sums ? bytesHash(checks) : checks.split('\n')[i].slice(0, 64)),
  }))
  const candidate = { tag_name: tag, draft: false, prerelease: false, assets }
  for (const name of [...names, sums]) releaseAsset(candidate, version, name)
  if (signed) {
    const asset = releaseAsset(candidate, version, ota)
    assert(asset.size <= manifestLimit)
    const target = verifyManifest(
      JSON.parse(content(ota)),
      releaseAsset(candidate, version, binaries[0]),
      version,
    )
    assert.deepEqual(target, await buildManifest(join(folder, binaries[0]), version))
  }
  return candidate
}

// Only the signing step receives the environment key. Rehearsals never need it.
async function signOta() {
  const env = process.env
  assert(
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
      env.GITHUB_REPOSITORY === repo &&
      env.GITHUB_REF === 'refs/heads/main' &&
      env.LUNETA_MODE === 'wydanie',
  )
  const candidate = await inspect()
  const payload = await buildManifest(join(out, binaries[0]), version)
  const key = createPrivateKey({
    key: Buffer.from(env.LUNETA_OTA_PRIVATE_KEY.trim(), 'base64'),
    format: 'der',
    type: 'pkcs8',
  })
  assert(key.asymmetricKeyType === 'ed25519')
  const signature = sign(null, manifestBytes(payload), key).toString('base64')
  const envelope = { payload, signature }
  verifyManifest(envelope, releaseAsset(candidate, version, binaries[0]), version)
  const bytes = Buffer.from(JSON.stringify(envelope) + '\n')
  assert(bytes.length <= manifestLimit)
  writeFileSync(join(out, ota), bytes, { flag: 'wx' })
  writeFileSync(join(out, sums), (await checksums(out)) + bytesHash(bytes) + '  ' + ota + '\n')
}

// All writes go through one adapter. It is enabled only inside the dispatch publication job.
function gh(args, input) {
  return execFileSync(process.env.GH_BIN || 'gh', args, {
    encoding: 'utf8',
    input,
    timeout: 900000,
    maxBuffer: 16 * 1024 * 1024,
  })
}
function api(path, method = 'GET', payload) {
  return JSON.parse(
    gh(
      ['api', 'repos/' + repo + '/' + path, '--method', method, ...(payload ? ['--input', '-'] : [])],
      payload ? JSON.stringify(payload) : undefined,
    ),
  )
}
export function validateTarget({ branch, latest, refs, releases }, sha) {
  assert.match(sha, /^[a-f0-9]{40}$/)
  assert.equal(branch.object.sha, sha, 'main zmienił się podczas testów')
  assert(compareVersions(version, stableVersion(latest)) > 0, 'Numer wersji musi wzrosnąć')
  assert.equal(stableVersion(latest), history[1].version, 'Brak wpisu dla poprzedniej wersji')
  assert(!refs.some((r) => r.ref === 'refs/tags/' + tag), 'Tag już istnieje')
  assert(!releases.some((r) => r.tag_name === tag), 'To wydanie lub szkic już istnieje')
}
export function verifyAssets(remote, candidate, draft) {
  assert.equal(remote.tag_name, candidate.tag_name)
  assert.equal(remote.draft, draft)
  assert.equal(remote.prerelease, false)
  assert.equal(remote.assets.length, candidate.assets.length)
  for (const file of candidate.assets) {
    const matching = remote.assets.filter((a) => a.name === file.name)
    assert.equal(matching.length, 1)
    const asset = matching[0]
    assert.equal(asset.state, 'uploaded')
    assert.equal(asset.digest, file.digest, file.name)
    assert.equal(asset.size, file.size, file.name)
    if (!draft) releaseAsset(remote, version, file.name)
  }
}
function target() {
  return {
    branch: api('git/ref/heads/main'),
    latest: api('releases/latest'),
    refs: api('git/matching-refs/tags/' + tag),
    releases: api('releases?per_page=100'),
  }
}
function publish(candidate) {
  assert(candidate.assets.some(asset => asset.name === androidName), 'The coordinated release requires the Android APK')
  const env = process.env
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.equal(env.GITHUB_REPOSITORY, repo)
  assert.equal(env.GITHUB_REF, 'refs/heads/main')
  assert.equal(env.LUNETA_MODE, 'wydanie')
  const sha = env.GITHUB_SHA
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), sha)
  validateTarget(target(), sha)
  const draft = api('releases', 'POST', {
    tag_name: tag,
    target_commitish: sha,
    name: 'Luneta ' + version + ' · ' + history[0].name,
    body: releaseText(history[0]),
    draft: true,
    prerelease: false,
  })
  assert(draft.draft && Number.isSafeInteger(draft.id))
  const path = 'releases/' + draft.id
  console.log('Szkic', draft.id, tag)
  gh(['release', 'upload', tag, '--repo', repo, ...candidate.assets.map((a) => join(out, a.name))])
  const staged = api(path)
  assert.equal(staged.target_commitish, sha)
  verifyAssets(staged, candidate, true)
  validateTarget(targetWithoutDraft(draft.id), sha)
  const published = api(path, 'PATCH', { draft: false, make_latest: 'true' })
  verifyAssets(published, candidate, false)
  assert.equal(api('git/ref/tags/' + tag).object.sha, sha)
  console.log('Opublikowano', published.html_url, sha)
}
function targetWithoutDraft(id) {
  const current = target()
  current.releases = current.releases.filter((r) => r.id !== id)
  return current
}
async function download(file, max) {
  assert(file.size <= max)
  const response = await fetch(file.url, { signal: AbortSignal.timeout(45000) })
  assert.equal(response.status, 200)
  const buffer = Buffer.from(await response.arrayBuffer())
  assert.equal(buffer.length, file.size)
  assert.equal('sha256:' + bytesHash(buffer), file.digest)
  return buffer
}
async function checkPublicDownload(file) {
  const response = await fetch(file.url, {
    headers: { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' },
    signal: AbortSignal.timeout(30000),
  })
  try {
    const target = new URL(response.url)
    assert.equal(target.protocol, 'https:')
    assert(
      [
        'github.com',
        'release-assets.githubusercontent.com',
        'objects.githubusercontent.com',
        'github-releases.githubusercontent.com',
      ].includes(target.host),
    )
    if (response.status === 206)
      assert.equal(response.headers.get('content-range'), 'bytes 0-0/' + file.size)
    else {
      assert.equal(response.status, 200)
      assert.equal(Number(response.headers.get('content-length')), file.size)
    }
    console.log('Pobieranie publiczne OK', file.name)
  } finally {
    await response.body?.cancel()
  }
}
async function liveSite(output, expected) {
  const release = api('releases/latest')
  const current = stableVersion(release)
  if (expected) assert.equal(current, version)
  const base = 'Luneta-' + (current === '2.1.0' ? '2.1' : current) + '-'
  for (const suffix of ['Setup.exe', 'Portable.zip'])
    await checkPublicDownload(releaseAsset(release, current, base + suffix))
  let notes = history.filter((row) => row.version === current)
  if (current !== '2.1.0') {
    const asset = (name) => releaseAsset(release, current, name)
    if (compareVersions(current, '2.4.0') >= 0) {
      const signed = await download(asset(base + 'OTA.json'), manifestLimit)
      verifyManifest(JSON.parse(signed.toString('utf8')), asset(base + 'Setup.exe'), current)
    }
    const data = await download(asset(notesName), 1024 ** 2)
    notes = validateHistory(JSON.parse(data), current)
    const lines = (await download(asset(sums), 65536)).toString('utf8').trim().split(/\r?\n/)
    for (const file of release.assets) {
      if (file.name === sums) continue
      const { name, digest } = asset(file.name)
      assert(lines.includes(digest.slice(7) + '  ' + name), 'Brak sumy dla ' + name)
    }
    if (expected) assert.deepEqual(notes, history)
  }
  const screenshot =
    current !== '2.1.0'
      ? await download(releaseAsset(release, current, 'Luneta-' + current + '-Start.png'), 8 * 1024 ** 2)
      : undefined
  const dest = output === 'verify' ? mkdtempSync(resolve('verify-')) : output
  buildSite(release, notes, dest)
  if (screenshot) writeFileSync(join(dest, 'pierwszy-start.png'), screenshot)
  if (output === 'verify') {
    for (const page of [
      'index.html',
      'instrukcja.html',
      'pierwszy-start.png',
      'style.css',
      'site.js',
      ...['pl', 'en', 'ru'].flatMap((lang) => [
        lang + '/index.html',
        lang + '/instrukcja.html',
        ...['agents', 'history', 'queue', 'profiles'].map((file) => 'assets/' + lang + '/' + file + '.png'),
      ]),
    ]) {
      const response = await fetch('https://lachaczm.github.io/Luneta/' + page + '?v=' + Date.now(), {
        signal: AbortSignal.timeout(20000),
      })
      assert.equal(response.status, 200)
      const remote = Buffer.from(await response.arrayBuffer())
      const local = readFileSync(join(dest, page))
      const digest = (b) =>
        bytesHash(page.endsWith('.png') ? b : b.toString('utf8').replaceAll('\r\n', '\n'))
      assert.equal(digest(remote), digest(local), page)
    }
  }
  console.log('GitHub i strona', current, output)
}
if (import.meta.main) {
  const [action, mode] = process.argv.slice(2)
  if (action === 'check') check()
  else if (action === 'prepare') await prepare()
  else if (action === 'attach-android') {
    const source = resolve(mode || join('release/android', androidName))
    verifyAndroid(source)
    assert(!lstatSync(join(out, ota), { throwIfNoEntry: false }), 'Attach Android before signing OTA')
    copyFileSync(source, join(out, androidName))
    writeFileSync(join(out, sums), await checksums(out))
    await inspect()
  }
  else if (action === 'inspect') {
    const candidate = await inspect()
    buildSite(candidate, history, '_site')
    copyFileSync(join(out, image), '_site/pierwszy-start.png')
    console.log('Zweryfikowano transfer i stronę dla', tag)
  } else if (action === 'sign-ota') await signOta()
  else if (action === 'publish') publish(await inspect(out, true))
  else if (action === 'preflight') {
    check()
    validateTarget(target(), process.env.GITHUB_SHA)
  } else if (action === 'site' || action === 'verify') {
    for (let i = 0; ; i++)
      try {
        await liveSite(action === 'verify' ? 'verify' : '_site', mode === 'wydanie')
        break
      } catch (error) {
        if (i === 8) throw error
        console.warn(error.message)
        await delay(10000)
      }
  } else throw Error('Wybierz check, preflight, prepare, publish, site lub verify.')
}
