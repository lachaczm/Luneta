import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RemoteUploads, uploadName, type UploadScope } from '../src/main/remote-uploads.ts'
import { Attachments } from '../src/main/attachments.ts'
import { remoteAttachmentLimits as limits } from '../src/remote-protocol.ts'

// An authenticated test storage adapter exercises encrypted persistence. Production
// supplies Electron safeStorage/Windows DPAPI; this fixture makes no DPAPI claim.
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'luneta-materials-')),
    project = join(root, 'project'),
    key = randomBytes(32)
  mkdirSync(project)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let now = 1000,
    enabled = true,
    failMetadata = false
  const storage = {
    isEncryptionAvailable: () => enabled,
    encryptString(value: string) {
      if (failMetadata && value.startsWith('{')) {
        failMetadata = false
        throw Error('disk failure')
      }
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key, iv)
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), bytes])
    },
    decryptString(bytes: Buffer) {
      const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
      cipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8')
    },
  }
  const staging = join(root, 'remote-uploads'),
    make = () => new RemoteUploads(staging, storage, () => now)
  const uploads = make(),
    scope: UploadScope = {
      deviceId: 'phone',
      profileId: 'profile',
      tabId: 'tab',
      project,
      thread: 'thread',
    }
  const metadata = (bytes: Buffer, extra: Record<string, unknown> = {}) => ({
    uploadId: randomUUID(),
    name: 'Załącznik-Файл.txt',
    mime: 'text/plain',
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    ...extra,
  })
  const fill = (bytes: Buffer, extra: Record<string, unknown> = {}, host = uploads) => {
    const p = metadata(bytes, extra)
    const id = host.begin(scope, p).id
    for (let offset = 0; offset < bytes.length; offset += limits.chunkBytes)
      host.chunk(scope, id, offset, bytes.subarray(offset, offset + limits.chunkBytes).toString('base64'))
    return host.finish(scope, id)
  }
  return {
    root,
    project,
    staging,
    uploads,
    scope,
    metadata,
    fill,
    make,
    storage,
    time: (value: number) => {
      now = value
    },
    encryption: (value: boolean) => {
      enabled = value
    },
    fail: () => {
      failMetadata = true
    },
  }
}

test('safe Unicode filenames and Windows device/path names', () => {
  assert.equal(uploadName('zdjęcie-Файл 123.txt'), 'zdjęcie-Файл 123.txt')
  for (const name of [
    '',
    '.',
    '..',
    '../secret',
    'a/b',
    'a\\b',
    'C:secret',
    'x.',
    'x ',
    'CON',
    'con.txt',
    'Con .txt',
    'CONIN$.txt',
    'CONOUT$',
    'LPT¹.txt',
    'COM9.csv',
    'a' + String.fromCharCode(0) + 'b',
    'a' + String.fromCharCode(0x85) + 'b',
    'a'.repeat(161),
  ])
    assert.throws(() => uploadName(name), /BAD_REQUEST/, name)
})

test('chunked file survives restart, repeated begin/chunk/finish and preserves encrypted bytes', (t) => {
  const f = fixture(t),
    bytes = Buffer.from('Prywatny materiał '.repeat(40000)),
    p = f.metadata(bytes),
    id = f.uploads.begin(f.scope, p).id
  const first = bytes.subarray(0, limits.chunkBytes).toString('base64')
  assert.equal(f.uploads.chunk(f.scope, id, 0, first).received, limits.chunkBytes)
  const host = f.make()
  assert.equal(host.begin(f.scope, p).received, limits.chunkBytes)
  assert.equal(host.chunk(f.scope, id, 0, first).received, limits.chunkBytes)
  for (let offset = limits.chunkBytes; offset < bytes.length; offset += limits.chunkBytes)
    host.chunk(f.scope, id, offset, bytes.subarray(offset, offset + limits.chunkBytes).toString('base64'))
  assert.equal(host.finish(f.scope, id).state, 'ready')
  assert.deepEqual(host.finish(f.scope, id), host.status(f.scope, id))
  for (const file of readdirSync(join(f.staging, id))) {
    const raw = readFileSync(join(f.staging, id, file))
    assert.equal(raw.includes(Buffer.from('Prywatny materiał')), false)
    assert.equal(raw.includes(Buffer.from(p.name)), false)
  }
})

test('transfer identity includes device, profile, tab, project and conversation', (t) => {
  const f = fixture(t),
    bytes = Buffer.from('abc'),
    p = f.metadata(bytes),
    id = f.uploads.begin(f.scope, p).id
  for (const field of ['deviceId', 'profileId', 'tabId', 'project', 'thread'] as const) {
    const other = { ...f.scope, [field]: f.scope[field] + '-other' }
    for (const op of [
      () => f.uploads.status(other, id),
      () => f.uploads.begin(other, p),
      () => f.uploads.chunk(other, id, 0, 'YWJj'),
      () => f.uploads.finish(other, id),
      () => f.uploads.cancel(other, id),
    ])
      assert.throws(op, /STALE/, field)
  }
  assert.throws(() => f.uploads.begin(f.scope, { ...p, name: 'changed.txt' }), /STALE/)
  assert.throws(() => f.uploads.begin(f.scope, { ...p, sha256: '0'.repeat(64) }), /STALE/)
})

test('reject malformed base64, gaps, conflicting replays and oversized chunks', (t) => {
  const f = fixture(t),
    p = f.metadata(Buffer.from('abcd')),
    id = f.uploads.begin(f.scope, p).id
  for (const value of ['', 'YQ', 'YQ== ', 'YR==', 'YQ-_', '!!!!'])
    assert.throws(() => f.uploads.chunk(f.scope, id, 0, value), /BAD_REQUEST/)
  assert.throws(() => f.uploads.chunk(f.scope, id, -1, 'YQ=='), /BAD_REQUEST/)
  assert.throws(() => f.uploads.chunk(f.scope, id, 1, 'YQ=='), /STALE/)
  assert.throws(
    () => f.uploads.chunk(f.scope, id, 0, Buffer.alloc(limits.chunkBytes + 1).toString('base64')),
    /BAD_REQUEST/,
  )
  f.uploads.chunk(f.scope, id, 0, 'YWI=')
  assert.throws(() => f.uploads.chunk(f.scope, id, 0, 'YWM='), /STALE/)
  assert.throws(() => f.uploads.chunk(f.scope, id, 1, 'Yg=='), /STALE/)
  assert.throws(() => f.uploads.finish(f.scope, id), /STALE/)
  assert.equal(f.uploads.status(f.scope, id).received, 2)
})

test('transfer fragmentation is bounded while confirmed chunks remain resumable', (t) => {
  const f = fixture(t),
    bytes = Buffer.alloc(limits.maxChunks + 1, 97),
    id = f.uploads.begin(f.scope, f.metadata(bytes)).id
  for (let offset = 0; offset < limits.maxChunks; offset++) f.uploads.chunk(f.scope, id, offset, 'YQ==')
  const host = f.make()
  assert.equal(host.status(f.scope, id).received, limits.maxChunks)
  assert.equal(host.chunk(f.scope, id, 0, 'YQ==').received, limits.maxChunks)
  assert.throws(() => host.chunk(f.scope, id, limits.maxChunks, 'YQ=='), /BAD_REQUEST/)
  assert.equal(host.status(f.scope, id).received, limits.maxChunks)
  host.cancel(f.scope, id)
  assert.equal(f.fill(bytes).state, 'ready')
})
test('an interrupted initial begin cannot block retries or future capacity', (t) => {
  const f = fixture(t),
    bytes = Buffer.from('abc'),
    p = f.metadata(bytes)
  f.fail()
  assert.throws(() => f.uploads.begin(f.scope, p), /disk failure/)
  const host = f.make()
  assert.equal(host.begin(f.scope, p).received, 0)
  host.cancel(f.scope, p.uploadId as string)
  const orphan = randomUUID(),
    directory = join(f.staging, orphan)
  mkdirSync(directory)
  writeFileSync(
    join(directory, 'meta.bin.' + randomUUID() + '.tmp'),
    f.storage.encryptString('uncommitted'),
  )
  assert.equal(host.begin(f.scope, { ...p, uploadId: orphan }).received, 0)
  assert.deepEqual(readdirSync(directory), ['meta.bin'])
  host.cancel(f.scope, orphan)
  assert.equal(f.fill(bytes).state, 'ready')
})
test('an unacknowledged chunk is recoverable after metadata write failure', (t) => {
  const f = fixture(t),
    p = f.metadata(Buffer.from('abc')),
    id = f.uploads.begin(f.scope, p).id
  f.fail()
  assert.throws(() => f.uploads.chunk(f.scope, id, 0, 'YWJj'), /disk failure/)
  const host = f.make()
  assert.equal(host.status(f.scope, id).received, 0)
  assert.equal(host.chunk(f.scope, id, 0, 'YWJj').received, 3)
  assert.equal(host.finish(f.scope, id).state, 'ready')
  assert.ok(readdirSync(join(f.staging, id)).every((name) => name.endsWith('.bin')))
})

test('metadata, image MIME and digest validation reject invalid transfers', (t) => {
  const f = fixture(t),
    p = f.metadata(Buffer.from('abc'))
  for (const change of [
    { uploadId: '../escape' },
    { size: 0 },
    { size: 0.5 },
    { size: limits.maxFileBytes + 1 },
    { mime: 'image/gif' },
    { mime: 'image/png', size: limits.maxImageBytes + 1 },
    { mime: 'text/plain; charset=utf8' },
    { sha256: 'A'.repeat(64) },
    { sha256: 'a' },
  ])
    assert.throws(() => f.uploads.begin(f.scope, { ...p, ...change }), /BAD_REQUEST/)
  const id = f.uploads.begin(f.scope, { ...p, sha256: '0'.repeat(64) }).id
  f.uploads.chunk(f.scope, id, 0, 'YWJj')
  assert.throws(() => f.uploads.finish(f.scope, id), /BAD_REQUEST/)
  const image = f.uploads.begin(f.scope, { ...p, uploadId: randomUUID(), mime: 'image/png' }).id
  f.uploads.chunk(f.scope, image, 0, 'YWJj')
  assert.throws(() => f.uploads.finish(f.scope, image), /BAD_REQUEST/)
  for (const [mime, hex] of [
    ['image/png', '89504e470d0a1a0a'],
    ['image/jpeg', 'ffd8ffe0'],
    ['image/webp', '524946460400000057454250'],
  ])
    assert.equal(f.fill(Buffer.from(hex, 'hex'), { mime, name: 'zdjęcie.png' }).kind, 'image')
})

test('case-insensitive UUID identity prevents duplicate references and unsafe IDs', (t) => {
  const f = fixture(t),
    u = f.fill(Buffer.from('abc'), { uploadId: randomUUID().toUpperCase() })
  assert.equal(u.id, u.id.toLowerCase())
  assert.equal(f.uploads.status(f.scope, u.id.toUpperCase()).id, u.id)
  assert.throws(() => f.uploads.ready(f.scope, [u.id, u.id.toUpperCase()]), /BAD_REQUEST/)
  assert.throws(() => f.uploads.ready(f.scope, [7]), /BAD_REQUEST/)
  assert.throws(
    () =>
      f.uploads.ready(
        f.scope,
        Array.from({ length: 7 }, () => randomUUID()),
      ),
    /BAD_REQUEST/,
  )
})

test('bounded reservation quotas and expiry/cancel/revocation release capacity', (t) => {
  const f = fixture(t),
    p = f.metadata(Buffer.from('a'), { size: limits.maxFileBytes })
  for (let i = 0; i < 6; i++) f.uploads.begin(f.scope, { ...p, uploadId: randomUUID() })
  assert.throws(() => f.uploads.begin(f.scope, { ...p, uploadId: randomUUID() }), /BUSY/)
  f.uploads.revoke(f.scope.deviceId)
  for (let i = 0; i < 24; i++) f.uploads.begin(f.scope, { ...p, uploadId: randomUUID(), size: 1 })
  assert.throws(() => f.uploads.begin(f.scope, { ...p, uploadId: randomUUID(), size: 1 }), /BUSY/)
  f.time(1000 + limits.ttlMs)
  f.uploads.expire()
  assert.equal(readdirSync(f.staging).length, 0)
  const id = f.uploads.begin(f.scope, { ...p, uploadId: randomUUID() }).id
  assert.deepEqual(f.uploads.cancel(f.scope, id), { cancelled: true })
  assert.deepEqual(f.uploads.cancel(f.scope, id), { cancelled: true })
  assert.throws(() => f.uploads.status(f.scope, id), /STALE/)
  f.encryption(false)
  assert.throws(() => f.uploads.begin(f.scope, { ...p, uploadId: randomUUID() }), /OFFLINE/)
})

test('host byte and count quotas apply across devices', (t) => {
  const f = fixture(t),
    p = f.metadata(Buffer.from('a'), { size: limits.maxFileBytes })
  for (let i = 0; i < 25; i++)
    f.uploads.begin({ ...f.scope, deviceId: 'phone-' + i }, { ...p, uploadId: randomUUID() })
  assert.throws(
    () => f.uploads.begin({ ...f.scope, deviceId: 'new' }, { ...p, uploadId: randomUUID() }),
    /BUSY/,
  )
  f.time(1000 + limits.ttlMs)
  f.uploads.expire()
  for (let i = 0; i < 96; i++)
    f.uploads.begin({ ...f.scope, deviceId: 'phone-' + i }, { ...p, size: 1, uploadId: randomUUID() })
  assert.throws(
    () => f.uploads.begin({ ...f.scope, deviceId: 'new' }, { ...p, size: 1, uploadId: randomUUID() }),
    /BUSY/,
  )
})

test('materialization preserves bytes/names and creates CLI image and project mention inputs', (t) => {
  const f = fixture(t),
    bytes = Buffer.from('Dokument проекта'),
    u = f.fill(bytes)
  const image = f.fill(Buffer.from('89504e470d0a1a0a', 'hex'), { mime: 'image/png', name: 'Zdjęcie.png' })
  const assets = new Attachments(),
    request = randomUUID(),
    ids = [u.id, image.id]
  const attachments = f.uploads.materialize(f.scope, ids, request, assets)
  const input = assets.input(f.scope.tabId, f.project, {
    text: 'Obejrzyj',
    model: 'test',
    effort: '',
    attachments,
  })
  assert.deepEqual(
    attachments.map((a) => a.name),
    [u.name, image.name],
  )
  assert.equal(input[0].type, 'mention')
  assert.equal(input[0].name, u.name)
  assert.deepEqual(readFileSync(input[0].path as string), bytes)
  assert.equal(input[1].type, 'image')
  assert.equal(input[1].url, 'data:image/png;base64,iVBORw0KGgo=')
  f.uploads.verifySubmitted(f.scope, ids, request)
  assert.throws(() => f.uploads.materialize(f.scope, ids, randomUUID(), assets), /STALE/)
  assert.throws(() => f.uploads.cancel(f.scope, u.id), /STALE/)
  assert.throws(() => f.uploads.chunk(f.scope, u.id, 0, bytes.toString('base64')), /STALE/)
  f.uploads.settle(f.scope, ids)
  assert.deepEqual(readdirSync(join(f.staging, u.id)), ['meta.bin'])
  assert.equal(f.make().status(f.scope, u.id).requestId, request)
  assert.deepEqual(readFileSync(input[0].path as string), bytes)
})

test('project junctions and conflicting material files cannot escape or be overwritten', (t) => {
  const f = fixture(t),
    u = f.fill(Buffer.from('abc')),
    outside = join(f.root, 'outside'),
    link = join(f.project, '.luneta')
  mkdirSync(outside)
  symlinkSync(outside, link, 'junction')
  assert.throws(() => f.uploads.materialize(f.scope, [u.id], randomUUID(), new Attachments()), /STALE/)
  assert.equal(readdirSync(outside).length, 0)
  rmSync(link)
  const dir = join(f.project, '.luneta', 'attachments', u.id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, u.name), 'existing')
  assert.throws(() => f.uploads.materialize(f.scope, [u.id], randomUUID(), new Attachments()), /STALE/)
  assert.equal(readFileSync(join(dir, u.name), 'utf8'), 'existing')
  assert.equal(f.uploads.status(f.scope, u.id).state, 'ready')
})

test('expired and corrupt records are inaccessible and preserved safely', (t) => {
  const f = fixture(t),
    u = f.fill(Buffer.from('abc'))
  f.time(u.expiresAt)
  assert.throws(() => f.uploads.status(f.scope, u.id), /STALE/)
  assert.equal(existsSync(join(f.staging, u.id)), false)
  const next = f.fill(Buffer.from('def'))
  writeFileSync(join(f.staging, next.id, 'meta.bin'), 'broken encrypted record')
  assert.doesNotThrow(() => f.uploads.expire())
  assert.throws(() => f.uploads.begin(f.scope, f.metadata(Buffer.from('ghi'))), /BUSY/)
  assert.equal(existsSync(join(f.staging, next.id, 'meta.bin')), true)
})

test('aggregate send limit is enforced after complete large uploads', (t) => {
  const f = fixture(t),
    bytes = Buffer.alloc(17 * 1024 * 1024, 42),
    a = f.fill(bytes),
    b = f.fill(bytes)
  assert.throws(() => f.uploads.ready(f.scope, [a.id, b.id]), /BAD_REQUEST/)
  assert.equal(f.uploads.ready(f.scope, [a.id]).length, 1)
})
