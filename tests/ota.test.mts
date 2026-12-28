import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  buildManifest,
  manifestBytes,
  planDelta,
  verifyManifest,
  type OtaManifest,
} from '../src/main/ota.ts'
import { Updater } from '../src/main/updates.ts'
import { version } from '../src/shared.ts'
import history from '../changelog.json' with { type: 'json' }

const next = '99.1.7'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
function signed(payload: OtaManifest) {
  return { payload, signature: sign(null, manifestBytes(payload), privateKey).toString('base64') }
}
const sum = (b: Buffer) => 'sha256:' + createHash('sha256').update(b).digest('hex')
async function fixture(t: TestContext, extra = 0) {
  const root = mkdtempSync(join(tmpdir(), 'Luneta OTA Ł ')),
    cache = join(root, '.ota'),
    base = join(cache, 'base.bin')
  const user = join(root, 'profile'),
    updates = join(user, 'updates')
  mkdirSync(cache)
  mkdirSync(user)
  writeFileSync(join(root, '.luneta-universal'), 'Luneta Universal installed')
  const block = (i: number) => Buffer.alloc(128 * 1024, i)
  const old = Buffer.concat([0, 1, 2, 3, 4].map(block))
  const target = Buffer.concat([...[0, 9, 8, 2, 1, 4, 7, 1].map(block), Buffer.alloc(extra, 22)])
  writeFileSync(base, old)
  writeFileSync(join(root, 'next.bin'), target)
  const payload = await buildManifest(join(root, 'next.bin'), next)
  const name = payload.name,
    map = 'Luneta-' + next + '-OTA.json'
  const bodies: Record<string, Buffer> = {
    [name]: target,
    [map]: Buffer.from(JSON.stringify(signed(payload))),
    ['Luneta-' + next + '-Portable.zip']: Buffer.from('zip'),
    'changelog.json': Buffer.from(JSON.stringify([{ ...history[0], version: next }, ...history])),
    'SHA256SUMS.txt': Buffer.from('manifest'),
  }
  const controls = { failure: '', onRange: () => {} }
  const requests: string[] = []
  const request: typeof fetch = async (input, opts) => {
    const url = String(input),
      part = url.split('/').at(-1)!
    if (part === 'latest')
      return Response.json({
        tag_name: 'v' + next,
        draft: false,
        prerelease: false,
        assets: Object.entries(bodies).map(([name, b]) => ({
          name,
          size: b.length,
          digest: sum(b),
          state: 'uploaded',
          browser_download_url:
            'https://github.com/lachaczm/Luneta/releases/download/v' + next + '/' + name,
        })),
      })
    if (part !== name && part !== 'cdn') return new Response(bodies[part])
    const header = new Headers(opts?.headers).get('Range')
    if (!header) {
      requests.push('full')
      return new Response(target)
    }
    if (part === name) return Response.redirect('https://release-assets.githubusercontent.com/cdn', 302)
    requests.push(header)
    controls.onRange()
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(header)!.map(Number)
    if (controls.failure === 'ignore') return new Response(target)
    if (controls.failure === 'interrupt') throw Error('offline')
    if (controls.failure === 'wait')
      return new Promise((_, reject) =>
        opts!.signal!.addEventListener('abort', () => reject(Error('cancelled'))),
      )
    const bytes = Buffer.from(target.subarray(a, b + 1))
    if (controls.failure === 'corrupt') bytes[0] ^= 1
    return new Response(bytes, {
      status: 206,
      headers: {
        'content-range':
          'bytes ' + a + '-' + b + '/' + (target.length + Number(controls.failure === 'range')),
      },
    })
  }
  const apps: Updater[] = []
  function open(notify: ConstructorParameters<typeof Updater>[0]['notify'] = () => {}) {
    const app = new Updater({
      root: user,
      exe: join(root, 'Luneta.exe'),
      hasProfiles: true,
      request,
      publicKey: key,
      notify,
    })
    apps.push(app)
    return app
  }
  t.after(async () => {
    await Promise.all(apps.map((a) => a.stop()))
    rmSync(root, { recursive: true, force: true, maxRetries: 4 })
  })
  return { base, user, updates, payload, bodies, map, target, requests, controls, open }
}

test('OTA binds signature to the target, platform, block lengths and release identity', async (t) => {
  const { payload: p, base } = await fixture(t)
  const file = { ...p, url: '' },
    envelope = signed(p)
  assert.deepEqual(verifyManifest(envelope, file, next, key), p)
  assert.throws(() => verifyManifest(envelope, file, next))
  assert.throws(() =>
    verifyManifest({ ...envelope, payload: { ...p, blocks: p.blocks.toReversed() } }, file, next, key),
  )
  for (const bad of [
    { format: 2 },
    { size: 2 },
    { digest: 'bad' },
    { version },
    { platform: 'linux' },
    { name: '../update' },
    { blocks: p.blocks.slice(1) },
    { blocks: [[1, '-']] },
  ])
    assert.throws(() => verifyManifest(signed({ ...p, ...bad } as OtaManifest), file, next, key))
  const plan = await planDelta(base, p)
  assert.deepEqual(plan.ranges, [
    [131072, 393216],
    [786432, 917504],
  ])
  assert.equal(plan.size, 393216)
})
test('Only missing ranges transfer, including across skipped releases, repeated and moved blocks', async (t) => {
  const f = await fixture(t),
    app = f.open()
  const state = await app.action('check')
  assert.equal(state.method, 'delta')
  assert.equal(state.size, 393216 + f.bodies[f.map].length)
  assert.deepEqual(f.requests, [])
  assert.equal((await app.action('download')).status, 'ready')
  assert.deepEqual(f.requests, ['bytes=131072-393215', 'bytes=786432-917503'])
  assert.deepEqual(readFileSync(await app.verifiedPath()), f.target)
  assert.deepEqual(readdirSync(f.updates), [f.payload.name])
})
test('Missing, substituted or unsigned manifest cannot enable even a full Setup download', async (t) => {
  const f = await fixture(t),
    app = f.open()
  for (const data of ['{}', JSON.stringify({ ...signed(f.payload), signature: null }), null]) {
    if (data) f.bodies[f.map] = Buffer.from(data)
    else delete f.bodies[f.map]
    assert.match((await app.action('check')).error!, /podpisu OTA/)
    await app.action('download')
    await assert.rejects(app.verifiedPath())
    assert.deepEqual(f.requests, [])
  }
})
test('Failure never downloads a full installer without another click, or leaves a partial file', async (t) => {
  for (const fault of ['ignore', 'interrupt', 'corrupt', 'range', 'changed cache']) {
    const f = await fixture(t),
      app = f.open()
    f.controls.failure = fault
    await app.action('check')
    if (fault === 'changed cache') writeFileSync(f.base, 'changed')
    const state = await app.action('download')
    assert.equal(state.status, 'error')
    assert.equal(state.method, 'full')
    assert(!f.requests.includes('full'))
    assert.deepEqual(readdirSync(f.updates), [])
    assert.equal((await app.action('download')).status, 'ready')
    assert.equal(f.requests.at(-1), 'full')
  }
})
test('Cancellation of an in-flight delta cleans the patch and suppresses automatic retries', async (t) => {
  const f = await fixture(t),
    app = f.open(),
    entered = Promise.withResolvers<void>()
  await app.action('check')
  f.controls.failure = 'wait'
  f.controls.onRange = entered.resolve
  const transfer = app.action('download')
  await entered.promise
  await app.action('cancel')
  await transfer
  assert.equal(app.state().status, 'available')
  assert.deepEqual(readdirSync(f.updates), [])
  assert.equal(JSON.parse(readFileSync(join(f.user, 'updates.json'), 'utf8')).skipped, next)
})
test(
  'Automatic check downloads only small deltas when enabled, never full installers',
  { timeout: 30000 },
  async (t) => {
    await Promise.all(
      ['small', 'large', 'off', 'full'].map(async (kind) => {
        const f = await fixture(t, kind === 'large' ? 20_000_000 : 0)
        if (kind === 'full') rmSync(f.base)
        if (kind === 'off') await f.open().action({ autoDownload: false })
        const done = Promise.withResolvers<string>()
        const app = f.open((s) => {
          if (['ready', 'error', 'available'].includes(s.status)) done.resolve(s.status)
        })
        app.start()
        assert.equal(await done.promise, kind === 'small' ? 'ready' : 'available')
        assert.equal(f.requests.length, kind === 'small' ? 2 : 0)
        if (kind === 'large') assert(app.state().size! > 20_000_000)
      }),
    )
  },
)
