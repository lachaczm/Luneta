import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import WebSocket from 'ws'
import { RemoteHost } from '../src/main/remote.ts'
import { Workspace } from '../src/main/workspace.ts'
import { createRemoteCipher } from '../src/remote-crypto.ts'
import type { RemoteMessage, RemoteRequest, RemotePairing, RemoteView } from '../src/remote-protocol.ts'
import { remoteAttachmentLimits as limits } from '../src/remote-protocol.ts'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(fn: () => T | undefined | false, ms = 10000): Promise<T> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const result = fn()
    if (result) return result as T
    await sleep(25)
  }
  throw Error('Timed out')
}
const root = mkdtempSync(join(tmpdir(), 'luneta-host-')),
  project = join(root, 'shared'),
  privateProject = join(root, 'private')
mkdirSync(project)
mkdirSync(privateProject)
const w = new Workspace(() => {}),
  page = w.selected
page.ctl.s.project = project
w.global.recent = [project, privateProject]
w.global.models = [
  { name: 'test-model', default: true, efforts: ['high'], images: true },
  { name: 'text-model', default: false, efforts: ['high'], images: false },
]
w.global.connection = 'connected'
;(w.hub as any).rpc = { call: async () => ({ data: [] }) }
let sent = 0
let completed = 0
let ready = true
let activeProfile = 'profile-a'
let dispatched = false
const oldSend = w.send.bind(w)
let lastInput: any[] = []
;(w as any).send = async (id: string, draft: any, preserve: boolean, guard: () => void) => {
  assert.equal(preserve, true)
  assert.equal(id, page.ctl.s.tabId)
  guard()
  lastInput = w.assets.input(id, project, draft)
  sent++
  page.ctl.s.turns = [
    {
      id: 'turn',
      status: 'completed',
      start: Date.now(),
      messages: [
        {
          id: 'm',
          who: 'user',
          text: draft.text,
          at: Date.now(),
          live: false,
          attachments: draft.attachments?.map(({ name, kind }: any) => ({ name, kind })),
        },
      ],
      events: [],
    },
  ]
  if (dispatched) throw Error('Unknown result')
}
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from(s),
  decryptString: (b: Buffer) => b.toString(),
}
process.env.LUNETA_QA = '1'
const options = {
  root,
  storage,
  workspace: () => w,
  profile: () => ({ id: activeProfile, name: 'Test profile' }),
  available: () => ready,
  begin: () => {
    completed++
  },
  end: () => {
    completed--
  },
  relay: process.env.LUNETA_RELAY_TEST_URL || 'http://127.0.0.1:8787',
}
let host = new RemoteHost(options)
let phone: WebSocket | undefined, cipher: Awaited<ReturnType<typeof createRemoteCipher>> | undefined
try {
  await host.action({ action: 'projects', paths: [project] })
  await host.action({ action: 'enable', enabled: true })
  await until(() => host.settings().status === 'Połączony')
  await sleep(150)
  const settings = await host.action({ action: 'pair' }),
    pair = JSON.parse(settings.pairing!.text) as RemotePairing
  await sleep(150)
  const received: RemoteMessage[] = []
  async function connect(pair: RemotePairing) {
    phone?.terminate()
    cipher?.close()
    await sleep(100)
    received.splice(0)
    let serial = Promise.resolve()
    const socket = new WebSocket(
      pair.relay.replace(/^http/, 'ws') + '/v1/hosts/' + pair.hostId + '/devices/' + pair.deviceId,
      { headers: { Authorization: 'Bearer ' + pair.token } },
    )
    phone = socket
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve())
      socket.once('error', reject)
    })
    const session = await createRemoteCipher({
      role: 'device',
      hostId: pair.hostId,
      deviceId: pair.deviceId,
      secret: pair.secret,
      send: (raw) => socket.send(raw),
      onMessage: (msg) => {
        received.push(msg)
      },
      onError: (e) => {
        throw e
      },
    })
    cipher = session
    socket.on('message', (data) => {
      serial = serial.then(() => session.receive(data.toString()))
    })
    session.start()
  }
  await connect(pair)
  async function call(
    method: RemoteRequest['method'],
    params: Record<string, unknown> = {},
    id = randomUUID(),
  ) {
    for (let i = received.length - 1; i >= 0; i--)
      if (received[i].type === 'response' && (received[i] as any).id === id) received.splice(i, 1)
    cipher!.send({ v: 1, type: 'request', method, params, id })
    return await until(() => received.find((m) => m.type === 'response' && m.id === id) as any)
  }
  const pending = await call('state', { deviceName: 'QA Android' })
  assert.equal(pending.ok, true)
  assert.equal(pending.result.paired, false)
  assert.deepEqual(pending.result.projects, [])
  assert.equal(pending.result.capabilities, undefined)
  assert.equal(
    (await call('attachment.begin', { tabId: page.ctl.s.tabId, uploadId: randomUUID() })).error.code,
    'NOT_PAIRED',
  )
  const forbidden = await call('send', { tabId: page.ctl.s.tabId, text: 'should not send' })
  assert.equal(forbidden.error.code, 'NOT_PAIRED')
  assert.equal(sent, 0)
  await host.action({ action: 'approve', id: pair.deviceId })
  await until(() => received.find((m) => m.type === 'event' && m.event === 'paired'))
  const view = (await call('state')).result as RemoteView
  assert.equal(view.projects.length, 1)
  assert.equal(view.tabs.length, 1)
  assert.equal(view.tabs[0].projectId, view.projects[0].id)
  assert.deepEqual(view.capabilities?.attachments, limits)
  const desktopSelection = w.selected
  const id = randomUUID(),
    params = { tabId: page.ctl.s.tabId, text: 'remote hello', model: 'test-model', effort: 'high' }
  assert.equal((await call('send', params, id)).ok, true)
  assert.equal(sent, 1)
  assert.equal((await call('send', params, id)).ok, true)
  assert.equal(sent, 1)
  assert.equal(w.selected, desktopSelection)
  page.ctl.s.active = 'busy'
  assert.equal((await call('send', params, id)).ok, true)
  assert.equal((await call('send', params)).error.code, 'BUSY')
  page.ctl.s.active = ''
  const conflict = await call('send', { ...params, text: 'different' }, id)
  assert.equal(conflict.error.code, 'STALE')
  assert.equal(sent, 1)
  const fileBytes = Buffer.alloc(1024 * 1024 + 40000, 45),
    fileId = randomUUID(),
    tabId = page.ctl.s.tabId
  const begin = async (bytes: Buffer, name: string, mime: string, uploadId = randomUUID()) => {
    const result = await call('attachment.begin', {
      tabId,
      uploadId,
      name,
      mime,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
    assert.equal(result.ok, true, JSON.stringify(result))
    return result.result.attachment.id as string
  }
  const finish = async (uploadId: string, bytes: Buffer, start = 0) => {
    for (let offset = start; offset < bytes.length; offset += limits.chunkBytes) {
      const result = await call('attachment.chunk', {
        tabId,
        uploadId,
        offset,
        data: bytes.subarray(offset, offset + limits.chunkBytes).toString('base64'),
      })
      assert.equal(result.ok, true, JSON.stringify(result))
      assert.equal(result.result.attachment.received, Math.min(offset + limits.chunkBytes, bytes.length))
    }
    const result = await call('attachment.finish', { tabId, uploadId })
    assert.equal(result.result.attachment.state, 'ready')
  }
  await begin(fileBytes, 'dokument-Файл.txt', 'text/plain', fileId)
  const first = fileBytes.subarray(0, limits.chunkBytes).toString('base64')
  assert.equal(
    (await call('attachment.chunk', { tabId, uploadId: fileId, offset: 0, data: first })).ok,
    true,
  )
  await connect(pair)
  assert.equal(
    (await call('attachment.status', { tabId, uploadId: fileId })).result.attachment.received,
    limits.chunkBytes,
  )
  host.stop()
  host = new RemoteHost(options)
  host.start()
  await until(() => host.settings().status === 'Połączony')
  await sleep(150)
  await connect(pair)
  assert.equal(
    (await call('attachment.status', { tabId, uploadId: fileId })).result.attachment.received,
    limits.chunkBytes,
  )
  assert.equal(
    (await call('attachment.chunk', { tabId, uploadId: fileId, offset: 0, data: first })).result.attachment
      .received,
    limits.chunkBytes,
  )
  assert.equal(
    (
      await call('attachment.chunk', {
        tabId,
        uploadId: fileId,
        offset: 0,
        data: Buffer.alloc(limits.chunkBytes, 46).toString('base64'),
      })
    ).error.code,
    'STALE',
  )
  await finish(fileId, fileBytes, limits.chunkBytes)
  const image = Buffer.from('89504e470d0a1a0a', 'hex'),
    imageId = await begin(image, 'Zdjęcie.png', 'image/png')
  await finish(imageId, image)
  const withMaterials = { ...params, attachmentIds: [fileId, imageId] }
  assert.equal((await call('send', { ...withMaterials, model: 'text-model' })).error.code, 'INCOMPATIBLE')
  assert.equal(
    (await call('attachment.status', { tabId, uploadId: imageId })).result.attachment.state,
    'ready',
  )
  const materialRequest = randomUUID()
  assert.equal((await call('send', withMaterials, materialRequest)).ok, true)
  assert.equal(sent, 2)
  assert.equal(lastInput[0].type, 'mention')
  assert.equal(lastInput[0].name, 'dokument-Файл.txt')
  assert.deepEqual(readFileSync(lastInput[0].path), fileBytes)
  assert.equal(lastInput[1].type, 'image')
  const materialView = (await call('state')).result as RemoteView
  assert.deepEqual(materialView.chat!.turns[0].messages[0].attachments, [
    { name: 'dokument-Файл.txt', kind: 'file' },
    { name: 'Zdjęcie.png', kind: 'image' },
  ])
  assert.equal(JSON.stringify(materialView).includes(root), false)
  assert.equal(JSON.stringify(materialView).includes('iVBORw0KGgo='), false)
  assert.equal(
    (await call('attachment.status', { tabId, uploadId: fileId })).result.attachment.requestId,
    materialRequest,
  )
  assert.equal((await call('send', withMaterials, materialRequest)).ok, true)
  assert.equal((await call('send', withMaterials)).error.code, 'STALE')
  assert.equal(sent, 2)
  const rateBytes = Buffer.alloc(125, 65),
    rateId = await begin(rateBytes, 'rate.txt', 'text/plain')
  for (let offset = 0; offset < rateBytes.length; offset++)
    assert.equal(
      (await call('attachment.chunk', { tabId, uploadId: rateId, offset, data: 'QQ==' })).ok,
      true,
    )
  assert.equal(
    (await call('attachment.status', { tabId, uploadId: rateId })).result.attachment.received,
    125,
  )
  assert.equal((await call('attachment.cancel', { tabId, uploadId: rateId })).ok, true)
  const uncertainFile = await begin(Buffer.from('uncertain'), 'niepewny.txt', 'text/plain')
  await finish(uncertainFile, Buffer.from('uncertain'))
  dispatched = true
  const uncertainId = randomUUID()
  const uncertainParams = { ...params, attachmentIds: [uncertainFile] }
  assert.equal((await call('send', uncertainParams, uncertainId)).error.code, 'UNCERTAIN')
  assert.equal(sent, 3)
  received.splice(0)
  assert.equal((await call('send', uncertainParams, uncertainId)).error.code, 'UNCERTAIN')
  assert.equal((await call('send', uncertainParams)).error.code, 'STALE')
  assert.equal(sent, 3)
  const status = await call('request.status', { requestId: uncertainId })
  assert.equal(status.result.state, 'dispatching')
  activeProfile = 'profile-b'
  const blocked = await call('state')
  assert.equal(blocked.error.code, 'OFFLINE')
  activeProfile = 'profile-a'
  await host.action({ action: 'projects', paths: [] })
  assert.equal((await call('send', params)).error.code, 'FORBIDDEN')
  assert.equal(
    (await call('attachment.status', { tabId, uploadId: uncertainFile })).error.code,
    'FORBIDDEN',
  )
  assert.equal(sent, 3)
  await host.action({ action: 'projects', paths: [project] })
  await host.action({ action: 'revoke', id: pair.deviceId })
  assert.equal(existsSync(join(root, 'remote-uploads', uncertainFile)), false)
  assert.equal(completed, 0)
  console.log(
    'PASS protocol 1 pairing, legacy text, encrypted chunked attachments, restart/resume, quotas, metadata previews, model compatibility, deduplication, uncertain dispatch, scope and revocation',
  )
} finally {
  phone?.terminate()
  cipher?.close()
  host.stop()
  w.send = oldSend
  await sleep(100)
  rmSync(root, { recursive: true, force: true })
}
