// The published 2.4.0 updater consumes the current installer in an isolated install.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createReadStream, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { build } from 'esbuild'
import { artifact, sha256, tarPath } from '../scripts/runtime.mjs'
import { buildManifest, manifestBytes } from '../src/main/ota.ts'
import { launch, settings } from './launch.mjs'
import pkg from '../package.json' with { type: 'json' }
import history from '../changelog.json' with { type: 'json' }

const original = '801283c36f53f3014eef340743f0c15e163fdafc'
const stage = mkdtempSync(resolve('release/ota240-'))
const target = join(stage, 'Luneta test Łódź'),
  exe = join(target, 'Luneta.exe')
const root = settings(),
  source = join(stage, 'original'),
  compiled = join(stage, 'compiled')
const candidate = resolve('release/Luneta-' + pkg.version + '-Setup.exe')
let updater
function install(path, flags = []) {
  const result = spawnSync(path, ['/S', '/ISOLATED', '/LANG=pl', ...flags, '/D=' + target], {
    cwd: stage,
    windowsVerbatimArguments: true,
    argv0: '"' + path + '"',
    windowsHide: true,
    timeout: 300000,
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, 'isolated installer')
  assert.equal(readFileSync(join(target, '.luneta-universal'), 'utf8'), 'Luneta Universal isolated')
}
async function checkStart(version) {
  const app = await launch(root, { exe, wizard: true })
  try {
    const state = await app.page.evaluate(() => window.luneta.update('read'))
    assert.equal(state.history[0].version, version)
    assert.equal(state.installed, true)
  } finally {
    await app.stop()
  }
}
try {
  mkdirSync(source)
  mkdirSync(compiled)
  if (spawnSync('git', ['cat-file', '-e', original + '^{commit}'], { windowsHide: true }).status !== 0)
    execFileSync('git', ['fetch', '--depth=1', 'origin', original], { windowsHide: true, stdio: 'inherit' })
  const archive = execFileSync('git', ['archive', original, 'src', 'package.json', 'changelog.json'], {
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  })
  execFileSync(tarPath, ['-xf', '-', '-C', source], { input: archive, windowsHide: true })
  assert.equal(JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).version, '2.4.0')
  for (const [entry, out] of [
    ['updates.ts', 'updates.cjs'],
    ['ota-worker.ts', 'ota-worker.cjs'],
  ]) {
    await build({
      entryPoints: [join(source, 'src/main', entry)],
      outfile: join(compiled, out),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node26',
    })
  }
  const { Updater } = createRequire(import.meta.url)(join(compiled, 'updates.cjs'))
  install(await artifact('Luneta-2.4.0-Setup.exe'))
  await checkStart('2.4.0')
  const payload = await buildManifest(candidate, pkg.version)
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const prefix = 'Luneta-' + pkg.version + '-'
  const manifest =
    JSON.stringify({
      payload,
      signature: sign(null, manifestBytes(payload), privateKey).toString('base64'),
    }) + '\n'
  const bodies = {
    [prefix + 'OTA.json']: manifest,
    [prefix + 'Portable.zip']: 'unused',
    'SHA256SUMS.txt': 'unused',
    'changelog.json': JSON.stringify(history),
  }
  const url = 'https://github.com/lachaczm/Luneta/releases/download/v' + pkg.version + '/'
  const assets = [
    ...Object.entries(bodies).map(([name, value]) => ({
      name,
      size: Buffer.byteLength(value),
      digest: 'sha256:' + createHash('sha256').update(value).digest('hex'),
    })),
    { name: payload.name, size: payload.size, digest: payload.digest },
  ].map((x) => ({ ...x, state: 'uploaded', browser_download_url: url + x.name }))
  let received = 0,
    ranges = 0
  const request = async (input, options) => {
    if (input === 'https://api.github.com/repos/lachaczm/Luneta/releases/latest')
      return Response.json({ tag_name: 'v' + pkg.version, assets, draft: false, prerelease: false })
    assert(input.startsWith(url))
    const name = input.slice(url.length)
    if (name !== payload.name) return new Response(bodies[name])
    const [, start, end] = /^bytes=([0-9]+)-([0-9]+)$/
      .exec(new Headers(options.headers).get('range'))
      .map(Number)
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
  const update = await updater.action('check')
  assert.equal(update.method, 'delta', update.error)
  const ready = await updater.action('download')
  assert.equal(ready.status, 'ready', ready.error)
  assert(ranges > 0)
  assert.equal(received + Buffer.byteLength(manifest), update.size)
  assert(update.size < payload.size)
  const verified = await updater.verifiedPath()
  assert.equal(await sha256(verified), payload.digest.slice(7))
  install(verified, ['/UPDATE', '/OTA'])
  assert.equal(await sha256(join(target, '.ota/base.bin')), payload.digest.slice(7))
  await checkStart(pkg.version)
  console.log(
    'PASS published updater 2.4.0 → ' +
      pkg.version +
      ', ' +
      ranges +
      ' HTTP ranges, ' +
      update.size +
      ' bytes with manifest / ' +
      payload.size +
      ' full, SHA-256 and restart OK',
  )
} finally {
  await updater?.stop()
  try {
    await rm(stage, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
  }
}
