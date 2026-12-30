// A real next patch build lives only inside this temporary QA directory.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { artifact, sha256 } from '../scripts/runtime.mjs'
import { buildManifest, manifestBytes } from '../src/main/ota.ts'
import { Updater } from '../src/main/updates.ts'
import { launch, settings } from './launch.mjs'
import pkg from '../package.json' with { type: 'json' }
import history from '../changelog.json' with { type: 'json' }

const stage = mkdtempSync(resolve('release/ota-'))
const target = join(stage, 'Luneta test Łódź'),
  exe = join(target, 'Luneta.exe')
const cache = join(target, '.ota', 'base.bin')
const root = settings()
const next = pkg.version
  .split('.')
  .map((v, i) => Number(v) + Number(i === 2))
  .join('.')
const changes = [{ ...history[0], version: next }, ...history]
const prefix = 'Luneta-' + next + '-'
const setup = resolve('release/Luneta-' + pkg.version + '-Setup.exe')
function install(file, flags = []) {
  const result = spawnSync(file, ['/S', '/ISOLATED', '/LANG=pl', ...flags, '/D=' + target], {
    cwd: stage,
    windowsVerbatimArguments: true,
    argv0: '"' + file + '"',
    windowsHide: true,
    timeout: 300000,
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, 'Isolated install ' + flags.join(' '))
  assert.equal(readFileSync(join(target, '.luneta-universal'), 'utf8'), 'Luneta Universal isolated')
}
async function nextBuild() {
  const cwd = join(stage, 'candidate'),
    tools = join(stage, 'build-tools')
  mkdirSync(cwd)
  mkdirSync(tools)
  mkdirSync(join(cwd, 'android'))
  for (const name of ['version.json', 'README.md'])
    copyFileSync(join('android', name), join(cwd, 'android', name))
  for (const name of ['src', 'scripts', 'Instrukcja.html', 'README.md', 'docs'])
    cpSync(resolve(name), join(cwd, name), { recursive: true })
  for (const name of [
    'codex-package.tar.gz',
    'nsis-3.13.zip',
    'codex-LICENSE',
    'codex-NOTICE',
    'ratatui-LICENSE',
    'rg-LICENSE-MIT',
    'rg-COPYING',
    'pcre2-LICENCE',
  ])
    copyFileSync(await artifact(name), join(tools, name))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ ...pkg, version: next }))
  writeFileSync(join(cwd, 'changelog.json'), JSON.stringify(changes))
  for (const step of ['build', 'package', 'installer']) {
    execFileSync(process.execPath, ['scripts/' + step + '.mjs'], {
      cwd,
      stdio: 'inherit',
      windowsHide: true,
    })
    // esbuild resolves packages through the parent of this isolated source tree.
    if (step === 'build') copyFileSync('dist/NOTICES.txt', join(cwd, 'dist', 'NOTICES.txt'))
  }
  return join(cwd, 'release', prefix + 'Setup.exe')
}
async function checkStart(expected) {
  const app = await launch(root, { exe, wizard: true })
  try {
    const state = await app.page.evaluate(() => window.luneta.update('read'))
    assert.equal(state.installed, true)
    assert.equal(state.history[0].version, expected)
    await app.page.locator('.update-badge').click()
    await app.page.getByRole('switch', { name: 'Pobieraj OTA w tle' }).waitFor()
  } finally {
    await app.stop()
  }
}
let updater
try {
  const previous = await artifact('Luneta-2.3.0-Setup.exe')
  install(previous)
  install(setup, ['/UPDATE'])
  assert.equal(await sha256(cache), await sha256(setup))
  await checkStart(pkg.version)
  console.log('PASS 2.3.0 → ' + pkg.version + ', cached installer and restart')
  const candidate = await nextBuild()
  const payload = await buildManifest(candidate, next)
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const bodies = {
    [prefix + 'OTA.json']:
      JSON.stringify({
        payload,
        signature: sign(null, manifestBytes(payload), privateKey).toString('base64'),
      }) + '\n',
    [prefix + 'Portable.zip']: 'unused',
    'SHA256SUMS.txt': 'unused',
    'changelog.json': JSON.stringify(changes),
  }
  const url = 'https://github.com/lachaczm/Luneta/releases/download/v' + next + '/'
  const assets = [
    ...Object.entries(bodies).map(([name, b]) => ({
      name,
      size: Buffer.byteLength(b),
      digest: 'sha256:' + createHash('sha256').update(b).digest('hex'),
    })),
    { name: payload.name, size: payload.size, digest: payload.digest },
  ].map((item) => ({ ...item, state: 'uploaded', browser_download_url: url + item.name }))
  let received = 0,
    ranges = 0
  const request = async (input, opts) => {
    if (input === 'https://api.github.com/repos/lachaczm/Luneta/releases/latest')
      return Response.json({ tag_name: 'v' + next, assets, draft: false, prerelease: false })
    assert(input.startsWith(url))
    const name = input.slice(url.length)
    if (name !== payload.name) return new Response(bodies[name])
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(opts.headers).get('range')).map(Number)
    received += end - start + 1
    ranges++
    return new Response(Readable.toWeb(createReadStream(candidate, { start, end })), {
      status: 206,
      headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + payload.size },
    })
  }
  updater = new Updater({
    root,
    exe,
    hasProfiles: false,
    request,
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    notify: () => {},
  })
  const state = await updater.action('check')
  assert.equal(state.method, 'delta', state.error)
  const ready = await updater.action('download')
  assert.equal(ready.status, 'ready', ready.error)
  assert.equal(received + Buffer.byteLength(bodies[prefix + 'OTA.json']), state.size)
  assert(state.size < 20_000_000 && ranges > 0)
  const path = await updater.verifiedPath()
  assert.equal(await sha256(path), payload.digest.slice(7))
  install(path, ['/UPDATE', '/OTA'])
  assert.equal(await sha256(cache), payload.digest.slice(7))
  await checkStart(next)
  console.log(
    'PASS OTA ' +
      pkg.version +
      ' → ' +
      next +
      ' (QA), ' +
      ranges +
      ' ranges, ' +
      state.size +
      ' bytes including manifest, full size ' +
      payload.size +
      ', SHA-256 OK',
  )
} finally {
  await updater?.stop()
  // Chromium and Windows can release profile handles after the main process exits.
  // Keep cleanup asynchronous and allow those handles to settle before failing QA.
  try {
    await rm(stage, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
  }
}
