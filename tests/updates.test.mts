import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as nextTurn } from 'node:timers/promises'
import history from '../changelog.json' with { type: 'json' }
import { version } from '../src/shared.ts'
import {
  compareVersions,
  releaseAsset,
  stableVersion,
  validateHistory,
  type UpdateState,
} from '../src/updates.ts'
import { installation, Updater } from '../src/main/updates.ts'

const next = Number(version.split('.')[0]) + 1 + '.0.0'
const api = 'https://api.github.com/repos/lachaczm/Luneta/releases/latest'
const prefix = 'https://github.com/lachaczm/Luneta/releases/download/v' + next + '/'
const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/test'
const setup = 'Luneta-' + next + '-Setup.exe'
const zip = 'Luneta-' + next + '-Portable.zip'
const changes = {
  version: next,
  name: 'Próba',
  date: '2026-12-27',
  added: ['Nowość'],
  fixed: [],
  removed: [],
}
const files = {
  [setup]: 'Synthetic setup file',
  [zip]: 'Synthetic zip',
  'SHA256SUMS.txt': 'Fixture',
  'changelog.json': JSON.stringify([changes, ...history]),
}
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const ota = 'Luneta-' + next + '-OTA.json'
const payload = {
  format: 1,
  platform: 'win32-x64',
  version: next,
  name: setup,
  size: files[setup].length,
  digest: 'sha256:' + createHash('sha256').update(files[setup]).digest('hex'),
  blocks: [[files[setup].length, createHash('sha256').update(files[setup]).digest('base64')]],
}
const manifest = JSON.stringify({
  payload,
  signature: sign(null, Buffer.from(JSON.stringify(payload)), privateKey).toString('base64'),
})
function release(installed = false) {
  return {
    tag_name: 'v' + next,
    draft: false,
    prerelease: false,
    assets: Object.entries(installed ? { ...files, [ota]: manifest } : files).map(([name, data]) => ({
      name,
      state: 'uploaded',
      browser_download_url: prefix + name,
      size: Buffer.byteLength(data),
      digest: 'sha256:' + createHash('sha256').update(data).digest('hex'),
    })),
  }
}

type Mock = (url: string, options: RequestInit) => Promise<Response> | Response | undefined
function fixture(t: TestContext, marker = '') {
  const root = mkdtempSync(join(tmpdir(), 'Luneta aktualizacje Ł '))
  const exe = join(root, 'Luneta.exe')
  const cache = join(root, 'updates')
  const settings = join(root, 'updates.json')
  if (marker) writeFileSync(join(root, '.luneta-universal'), 'Luneta Universal ' + marker)
  const calls: string[] = []
  const states: UpdateState[] = []
  const apps: Updater[] = []
  const responses: { mock?: Mock } = {}
  const request: typeof fetch = async (input, options) => {
    const url = String(input)
    calls.push(url)
    assert.equal(options?.credentials, 'omit')
    assert.equal(options?.redirect, 'manual')
    assert.equal(options?.body, undefined)
    const headers = new Headers(options?.headers)
    assert.equal(headers.has('authorization') || headers.has('cookie'), false)
    const override = responses.mock?.(url, options!)
    if (override) return override
    if (url === api) return Response.json(release(marker === 'installed'))
    if (url === prefix + ota) return new Response(manifest)
    if (url.startsWith(prefix) && Object.hasOwn(files, url.slice(prefix.length)))
      return new Response(files[url.slice(prefix.length)])
    throw Error('Unexpected URL ' + url)
  }
  const open = (hasProfiles = false) => {
    const app = new Updater({
      root,
      exe,
      hasProfiles,
      request,
      publicKey: key,
      notify: (s) => states.push(s),
    })
    apps.push(app)
    return app
  }
  t.after(async () => {
    for (const app of apps) await app.stop()
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  })
  return { root, exe, cache, settings, calls, states, responses, open }
}

test('only canonical stable Windows versions compare numerically', () => {
  assert.ok(compareVersions('2.10.0', '2.9.99') > 0)
  assert.ok(compareVersions('2.10.2', '3.0.0') < 0)
  assert.equal(compareVersions(version, version), 0)
  for (const tag of [
    'v2.1',
    'v02.1.1',
    'v2.2.0-beta',
    'v2.2.0+build',
    'v65536.0.0',
    'v2.3.0/../foo',
    '2.3.0',
  ]) {
    assert.throws(() => stableVersion({ ...release(), tag_name: tag }))
  }
  assert.throws(() => stableVersion({ ...release(), draft: true }))
  assert.throws(() => stableVersion({ ...release(), prerelease: true }))
  assert.throws(() => stableVersion({ ...release(), draft: undefined }))
})

test('history is bounded, dated, ordered and tied to the exact release', () => {
  assert.deepEqual(validateHistory(history, version), history)
  assert.throws(() => validateHistory(history, next))
  assert.throws(() => validateHistory([changes, changes], next))
  assert.throws(() => validateHistory([history[0], changes], version))
  for (const row of [
    { date: '2026-02-30' },
    { name: '' },
    { added: [] },
    { fixed: ['a\n'] },
    { added: ['x'.repeat(701)] },
    { removed: null },
    { added: [false] },
  ]) {
    assert.throws(() => validateHistory([{ ...changes, ...row }], next))
  }
})

test('metadata rejects missing, ambiguous, incomplete and untrusted assets', async (t) => {
  const r = release()
  const file = r.assets[0]
  assert.equal(releaseAsset(r, next, setup).url, prefix + setup)
  for (const row of [
    { name: 'Luneta-2.1-Setup.exe' },
    { state: 'new' },
    { size: 0 },
    { size: 1.5 },
    { size: 2 ** 31 + 1 },
    { digest: undefined },
    { digest: 'sha256:bad' },
    { browser_download_url: 'https://example.org/' },
    { browser_download_url: file.browser_download_url + '?token=a' },
  ]) {
    assert.throws(() => releaseAsset({ ...r, assets: [{ ...file, ...row }] }, next, setup))
  }
  assert.throws(() => releaseAsset({ ...r, assets: [file, file] }, next, setup))
  const { open, calls, responses } = fixture(t)
  const app = open()
  for (const excluded of r.assets) {
    responses.mock = () => Response.json({ ...r, assets: r.assets.filter((item) => item !== excluded) })
    assert.equal((await app.action('check')).status, 'error')
    await app.action('download')
  }
  assert.deepEqual(
    calls,
    r.assets.map(() => api),
  )
  await assert.rejects(app.verifiedPath())
})

test('fresh onboarding survives profile creation, legacy upgrade welcome appears once and settings are global', async (t) => {
  const { open, settings, root } = fixture(t)
  assert.equal(open().state().welcomeFrom, undefined)
  assert.equal(open(true).state().welcomeFrom, undefined)
  writeFileSync(settings, JSON.stringify({ auto: false, lastSeen: '2.1.0' }))
  assert.equal(open().state().welcomeFrom, undefined)
  assert.equal(open(true).state().welcomeFrom, undefined)
  rmSync(settings)
  const vault = join(root, 'profiles.bin')
  writeFileSync(vault, Buffer.from([1, 2, 3]))
  const old = open(true)
  assert.equal(old.state().welcomeFrom, '2.1.0')
  await old.action({ auto: false })
  const retry = open(true)
  assert.equal(retry.state().welcomeFrom, '2.1.0')
  assert.equal(retry.state().auto, false)
  await retry.action('dismiss')
  assert.equal(open(true).state().welcomeFrom, undefined)
  assert.equal(open(false).state().auto, false)
  assert.deepEqual(readFileSync(vault), Buffer.from([1, 2, 3]))
})

test('automatic checks happen after startup and every 24 h, can be disabled, manual checks still work', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { open, calls } = fixture(t)
  const app = open()
  app.start()
  const tick = async (ms: number) => {
    t.mock.timers.tick(ms)
    await nextTurn()
  }
  await tick(3999)
  assert.equal(calls.length, 0)
  await tick(1)
  assert.equal(app.state().status, 'available')
  await tick(86400000)
  assert.deepEqual(calls, [api, prefix + 'changelog.json', api, prefix + 'changelog.json'])
  await app.action({ auto: false })
  await tick(86400000)
  assert.equal(calls.length, 4)
  await app.action('check')
  assert.equal(calls.length, 6)
  await app.action({ auto: true })
  await app.stop()
  await tick(86400000)
  assert.equal(calls.length, 6)
})

test('current and previous releases need no download, offline errors preserve bundled history and suppress private details', async (t) => {
  const { open, calls, responses } = fixture(t)
  const app = open()
  for (const tag_name of ['v2.1.0', 'v' + version]) {
    responses.mock = () => Response.json({ ...release(), tag_name, assets: [] })
    assert.equal((await app.action('check')).status, 'current')
  }
  responses.mock = () => {
    throw Error('private proxy.url')
  }
  const offline = await app.action('check')
  assert.equal(offline.status, 'error')
  assert.doesNotMatch(offline.error!, /private/)
  assert.deepEqual(offline.history, history)
  assert.deepEqual(calls, [api, api, api])
  responses.mock = (url) => (url.endsWith('changelog.json') ? new Response('corrupt') : undefined)
  const corrupted = await app.action('check')
  assert.equal(corrupted.status, 'error')
  assert.deepEqual(corrupted.history, history)
})

test('installed update follows a GitHub HTTPS redirect, streams progress, verifies cache and rechecks before handoff', async (t) => {
  const { open, exe, cache, calls, responses, states } = fixture(t, 'installed')
  assert.equal(installation(exe), 'installed')
  const app = open()
  const available = await app.action('check')
  assert.equal(available.status, 'available')
  assert.equal(available.latest, next)
  assert.deepEqual(available.history, [changes, ...history])
  assert.deepEqual(calls, [api, prefix + 'changelog.json', prefix + ota])
  responses.mock = (url) => {
    if (url === prefix + setup) return Response.redirect(cdn, 302)
    if (url === cdn)
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(Buffer.from(files[setup].slice(0, 4)))
            c.enqueue(Buffer.from(files[setup].slice(4)))
            c.close()
          },
        }),
      )
  }
  assert.equal((await app.action('download')).status, 'ready')
  assert.ok(states.some((s) => s.received === available.size && s.speed! > 0))
  assert.ok(states.some((s) => s.status === 'verifying'))
  assert.deepEqual(calls, [api, prefix + 'changelog.json', prefix + ota, prefix + setup, cdn])
  const path = await app.verifiedPath()
  assert.equal(path, join(cache, setup))
  assert.equal(readFileSync(path, 'utf8'), files[setup])
  const restarted = open(true)
  assert.equal((await restarted.action('check')).status, 'ready')
  writeFileSync(path, 'x'.repeat(files[setup].length))
  await assert.rejects(restarted.verifiedPath(), /SHA-256/)
  assert.equal(existsSync(path), false)
  assert.equal(restarted.state().status, 'error')
  assert.equal((await restarted.action('download')).status, 'ready')
})

test('only exact markers enable Setup, portable receives a ZIP, renderer cannot request an arbitrary file', async (t) => {
  const { open, exe, cache, calls } = fixture(t, 'installed\n')
  assert.equal(installation(exe), 'portable')
  const app = open()
  await app.action({ url: 'https://other.invalid/', path: '..' } as never)
  await app.action('download')
  assert.deepEqual(calls, [])
  await app.action('check')
  await app.action('download')
  assert.equal(await app.verifiedPath(), join(cache, zip))
  assert.equal(calls.at(-1), prefix + zip)
  const qa = fixture(t, 'isolated')
  assert.equal(installation(qa.exe), 'isolated')
  assert.equal(qa.open().state().installed, true)
})

test('unsafe redirects, interrupted downloads, size and SHA-256 mismatches leave no runnable file', async (t) => {
  const { open, calls, cache, responses } = fixture(t)
  const app = open()
  await app.action('check')
  for (const bad of [
    cdn.replace('https:', 'http:'),
    cdn.replace('.com/', '.com.evil/'),
    cdn.replace('https://', 'https://user@'),
    cdn.replace('.com/', '.com:8123/'),
  ]) {
    responses.mock = () => Response.redirect(bad)
    assert.equal((await app.action('download')).status, 'error')
    assert.equal(calls.at(-1), prefix + zip)
  }
  for (const fail of [
    () => new Response(files[zip].slice(1)),
    () => new Response(files[zip] + 'x'),
    () => new Response('x'.repeat(files[zip].length)),
    () => new Response(files[zip], { headers: { 'Content-Length': '10' } }),
    () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.error(Error('interrupted'))
          },
        }),
      ),
  ]) {
    responses.mock = fail
    assert.equal((await app.action('download')).status, 'error')
    assert.deepEqual(readdirSync(cache), [])
    await assert.rejects(app.verifiedPath())
  }
  responses.mock = undefined
  assert.equal((await app.action('download')).status, 'ready')
})

test('cancel and shutdown abort one request, remove partial files and disallow parallel downloads', async (t) => {
  for (const quit of [false, true]) {
    const { open, cache, calls, responses } = fixture(t)
    const app = open()
    await app.action('check')
    const downloading = Promise.withResolvers<void>()
    responses.mock = (_url, opts) =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(Buffer.from('partial'))
            opts.signal!.addEventListener('abort', () => c.error(Error('cancelled')))
            downloading.resolve()
          },
        }),
      )
    const download = app.action('download')
    await downloading.promise
    await app.action('check')
    await app.action('download')
    if (quit) await app.stop()
    else await app.action('cancel')
    await download
    assert.equal(calls.length, 3)
    assert.deepEqual(readdirSync(cache), [])
    if (!quit) assert.equal(app.state().status, 'available')
  }
})

test('settings persistence failure is visible and leaves the previous preference unchanged', async (t) => {
  const { settings, open } = fixture(t)
  const app = open()
  rmSync(settings)
  mkdirSync(settings)
  const state = await app.action({ auto: false })
  assert.equal(state.auto, true)
  assert.match(state.error!, /zapisać/)
  assert.equal(open().state().auto, false)
})
