import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'
import { RemoteHost } from '../src/main/remote.ts'
import { Workspace } from '../src/main/workspace.ts'
import { createRemoteCipher } from '../src/remote-crypto.ts'
import type { RemoteMessage, RemoteRequest, RemotePairing, RemoteView } from '../src/remote-protocol.ts'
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
w.global.models = [{ name: 'test-model', default: true, efforts: ['high'] }]
w.global.connection = 'connected'
;(w.hub as any).rpc = { call: async () => ({ data: [] }) }
let sent = 0
let completed = 0
let ready = true
let activeProfile = 'profile-a'
let dispatched = false
const oldSend = w.send.bind(w)
;(w as any).send = async (id: string, draft: any, preserve: boolean) => {
  assert.equal(preserve, true)
  sent++
  page.ctl.s.turns = [
    {
      id: 'turn',
      status: 'completed',
      start: Date.now(),
      messages: [{ id: 'm', who: 'user', text: draft.text, at: Date.now(), live: false }],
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
const host = new RemoteHost({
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
})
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
  let serial = Promise.resolve()
  phone = new WebSocket(
    pair.relay.replace(/^http/, 'ws') + '/v1/hosts/' + pair.hostId + '/devices/' + pair.deviceId,
    { headers: { Authorization: 'Bearer ' + pair.token } },
  )
  await new Promise<void>((resolve, reject) => {
    phone!.once('open', () => resolve())
    phone!.once('error', reject)
  })
  cipher = await createRemoteCipher({
    role: 'device',
    hostId: pair.hostId,
    deviceId: pair.deviceId,
    secret: pair.secret,
    send: (raw) => phone!.send(raw),
    onMessage: (msg) => {
      received.push(msg)
    },
    onError: (e) => {
      throw e
    },
  })
  phone.on('message', (data) => {
    serial = serial.then(() => cipher!.receive(data.toString()))
  })
  cipher.start()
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
  const forbidden = await call('send', { tabId: page.ctl.s.tabId, text: 'should not send' })
  assert.equal(forbidden.error.code, 'NOT_PAIRED')
  assert.equal(sent, 0)
  await host.action({ action: 'approve', id: pair.deviceId })
  await until(() => received.find((m) => m.type === 'event' && m.event === 'paired'))
  const view = (await call('state')).result as RemoteView
  assert.equal(view.projects.length, 1)
  assert.equal(view.tabs.length, 1)
  assert.equal(view.tabs[0].projectId, view.projects[0].id)
  const desktopSelection = w.selected
  const id = randomUUID(),
    params = { tabId: page.ctl.s.tabId, text: 'remote hello', model: 'test-model', effort: 'high' }
  assert.equal((await call('send', params, id)).ok, true)
  assert.equal(sent, 1)
  assert.equal((await call('send', params, id)).ok, true)
  assert.equal(sent, 1)
  assert.equal(w.selected, desktopSelection)
  const conflict = await call('send', { ...params, text: 'different' }, id)
  assert.equal(conflict.error.code, 'STALE')
  assert.equal(sent, 1)
  dispatched = true
  const uncertainId = randomUUID()
  assert.equal((await call('send', params, uncertainId)).error.code, 'UNCERTAIN')
  assert.equal(sent, 2)
  received.splice(0)
  assert.equal((await call('send', params, uncertainId)).error.code, 'UNCERTAIN')
  assert.equal(sent, 2)
  const status = await call('request.status', { requestId: uncertainId })
  assert.equal(status.result.state, 'dispatching')
  activeProfile = 'profile-b'
  const blocked = await call('state')
  assert.equal(blocked.error.code, 'OFFLINE')
  activeProfile = 'profile-a'
  await host.action({ action: 'projects', paths: [] })
  assert.equal((await call('send', params)).error.code, 'FORBIDDEN')
  assert.equal(sent, 2)
  assert.equal(completed, 0)
  console.log(
    'PASS host desktop-confirmed pairing, scope, idempotence, uncertain dispatch, profile isolation, independent selection',
  )
} finally {
  phone?.terminate()
  cipher?.close()
  host.stop()
  w.send = oldSend
  await sleep(100)
  rmSync(root, { recursive: true, force: true })
}
