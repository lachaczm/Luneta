// Synthetic CLI state, real desktop host, relay and Android native transport.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { Workspace } from '../src/main/workspace.ts'
import { RemoteHost } from '../src/main/remote.ts'
import type { RemotePairing } from '../src/remote-protocol.ts'

const root = mkdtempSync(join(tmpdir(), 'luneta-android-host-'))
const shared = join(root, 'Projekt QA Łódź'),
  hidden = join(root, 'Prywatny projekt')
mkdirSync(shared)
mkdirSync(hidden)
let host: RemoteHost | undefined
const w = new Workspace(() => host?.observe())
const desktop = w.selected
desktop.ctl.s.project = shared
desktop.ctl.s.draft.text = 'Szkic na komputerze — zachowaj'
w.global.recent = [shared, hidden]
w.global.connection = 'online'
desktop.ctl.s.connection = 'online'
w.global.models = [{ name: 'qa-model', default: true, efforts: ['high', 'low'], images: true }]
const materialQA = process.env.LUNETA_ANDROID_MATERIAL_QA === '1'
const sentMaterials: unknown[] = []
const sendAttempts: unknown[] = []
const chunkOffsets: number[] = []
let legacy = false, chunkDelay = 0, dropSendReply = false, dropSendRequest = false
let requests = 0,
  steers = 0,
  stops = 0,
  decisions = 0,
  uncertain = false
const historyId = randomUUID()
;(w.hub as any).rpc = {
  call: async (method: string) => {
    if (method === 'thread/list')
      return {
        data: [
          {
            id: historyId,
            name: 'Historia QA',
            preview: 'Historia QA',
            cwd: shared,
            createdAt: Date.now() / 1000,
            updatedAt: Date.now() / 1000,
          },
        ],
        nextCursor: null,
      }
    return { data: [] }
  },
}
;(w as any).send = async (id: string, draft: any, preserve: boolean, guard?: () => void) => {
  assert.equal(preserve, true)
  guard?.()
  requests++
  if (materialQA) sentMaterials.push({
    tabId: id, text: draft.text,
    attachments: (draft.attachments || []).map((a: any, index: number) => {
      const input = w.assets.input(id, shared, draft)[index] as any
      const bytes = input.type === 'image' ? Buffer.from(input.url.split(',')[1], 'base64') : readFileSync(input.path)
      return { name: a.name, kind: a.kind, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    }),
  })
  const p = w.pages.find((p) => p.ctl.s.tabId === id)!
  p.ctl.s.active = 'qa-turn-' + requests
  p.ctl.s.turns = [
    {
      id: p.ctl.s.active,
      status: 'running',
      start: Date.now(),
      messages: [
        { id: 'q', who: 'user', text: draft.text, at: Date.now(), live: false },
        { id: 'a', who: 'assistant', text: 'Odpowiedź częściowa', at: Date.now(), live: true },
      ],
      events: [],
    },
  ]
  if (uncertain) throw Error('Synthetic response lost after dispatch')
}
;(w as any).steer = async (
  _turn: string,
  value: string,
  _id: string,
  _files: unknown[],
  preserve: boolean,
) => {
  assert(preserve)
  assert.equal(value, 'Wskazówka QA')
  steers++
}
;(w as any).stop = async (id: string) => {
  stops++
  const s = w.pages.find((p) => p.ctl.s.tabId === id)!.ctl.s
  s.active = ''
  s.turns.at(-1)!.status = 'interrupted'
}
desktop.ctl.decide = async () => {
  decisions++
  desktop.ctl.s.approvals = []
}
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from(s),
  decryptString: (b: Buffer) => b.toString(),
}
process.env.LUNETA_QA = '1'
host = new RemoteHost({
  root,
  storage,
  workspace: () => w,
  profile: () => ({ id: 'qa', name: 'QA profile' }),
  available: () => true,
  begin: () => {},
  end: () => {},
  relay: process.env.LUNETA_RELAY_TEST_URL || 'http://127.0.0.1:8787',
})
if (materialQA) {
  const realView = (host as any).view.bind(host)
  ;(host as any).view = (...args: unknown[]) => {
    const view = realView(...args)
    view.host.name = 'Komputer QA'
    if (legacy) delete view.capabilities
    return view
  }
  const realRequest = (host as any).request.bind(host)
  ;(host as any).request = async (peer: any, message: any) => {
    if (message.method === 'send') {
      sendAttempts.push({ id: message.id, params: message.params })
      if (dropSendRequest) { dropSendRequest = false; return }
    }
    if (message.method === 'attachment.chunk') {
      chunkOffsets.push(message.params.offset)
      if (chunkDelay) await new Promise(r => setTimeout(r, chunkDelay))
    }
    return realRequest(peer, message)
  }
  const realSend = (host as any).send.bind(host)
  ;(host as any).send = (peer: any, message: any) => {
    if (dropSendReply && message.type === 'response' && sendAttempts.some((a: any) => a.id === message.id)) {
      dropSendReply = false
      return
    }
    return realSend(peer, message)
  }
}
await host.action({ action: 'projects', paths: [shared] })
await host.action({ action: 'enable', enabled: true })
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(fn: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return
    await delay(50)
  }
  throw Error('Host timed out')
}
await until(() => host!.settings().status === 'Połączony')
let pair: RemotePairing | undefined
const server = createServer(async (req, res) => {
  try {
    let result: unknown = { ok: true }
    const route = req.url
    if (route === '/reset') {
      for (const d of host!.settings().devices) await host!.action({ action: 'revoke', id: d.id })
      requests = 0
      steers = 0
      stops = 0
      decisions = 0
      uncertain = false
      sentMaterials.length = 0
      sendAttempts.length = 0
      chunkOffsets.length = 0
      legacy = false
      chunkDelay = 0
      dropSendReply = false
      dropSendRequest = false
      desktop.title = ''
      desktop.ctl.s.active = ''
      desktop.ctl.s.approvals = []
      desktop.ctl.s.turns = []
    } else if (route === '/pair') {
      const settings = await host!.action({ action: 'pair' })
      pair = JSON.parse(settings.pairing!.text)
      await delay(200)
      result = pair
    } else if (route === '/approve') {
      await until(() => host!.settings().devices.some((d) => d.id === pair?.deviceId && d.online))
      await delay(200)
      await host!.action({ action: 'approve', id: pair!.deviceId })
    } else if (route === '/push-completed' || route === '/push-approval') {
      const id = randomUUID()
      const kind = route === '/push-approval' ? 'approval' : 'completed'
      const s = desktop.ctl.s
      if (kind === 'approval') {
        s.active = id
        s.approvals = [
          {
            key: id,
            title: 'Zgoda QA',
            type: 'command',
            scope: 'session',
            reason: 'QA',
            detail: 'echo QA',
            cwd: shared,
            itemId: id,
            canAllow: true,
          },
        ]
      } else {
        s.active = ''
        s.approvals = []
        s.turns = [
          {
            id,
            status: 'completed',
            start: Date.now(),
            end: Date.now(),
            messages: [
              { id: 'push-result', who: 'assistant', text: 'Push QA', at: Date.now(), live: false },
            ],
            events: [],
          },
        ]
      }
      host!.observe(true)
      host!.notify(kind, s.tabId)
      result = {
        eventId: kind + ':' + createHash('sha256').update(id).digest('hex').slice(0, 48),
        tabId: s.tabId,
      }
    } else if (route === '/chat') {
      const s = desktop.ctl.s
      desktop.title = 'Plan obserwacji'
      const topics = [
        'Jak przygotować się na wieczór?', 'Co zabrać ze sobą?', 'Wybierz punkt obserwacji.',
        'Zaznacz na mapie gwiazdozbiór Oriona.', 'Zaplanuj drogę powrotną.', 'Jak ustawić statyw?',
        'Dodaj listę potrzebnych akcesoriów.', 'Przygotuj szkic nieba.', 'Sprawdź ustawienie ostrości.',
        'Uwzględnij przerwę na herbatę.', 'Ile czasu zostało?', 'Zapisz plan na jutro.',
      ]
      s.turns = topics.map((text, i) => {
        const at = Date.now() - (topics.length - i) * 60_000
        return {
          id: 'sky-' + i, start: at, status: 'completed', end: at + 1000, events: [],
          messages: [
            { id: 'q', who: 'user', text, at, live: false },
            { id: 'a', who: 'assistant', at: at + 1000, live: false,
              text: i === 8 ? 'Odszukaj jasną gwiazdę w pasie Oriona.' : 'Punkt **' + (i + 1) + '** zapisany w planie.' },
          ],
        }
      })
      host!.observe(true)
    } else if (route === '/chat-update') {
      const at = Date.now()
      desktop.ctl.s.turns.push({
        id: 'sky-summary', start: at, status: 'completed', end: at, events: [],
        messages: [{ id: 'a', who: 'assistant', at, live: false, text: 'Podsumowanie obserwacji jest gotowe.' }],
      })
      host!.observe()
    } else if (route === '/complete') {
      for (const p of w.pages) {
        p.ctl.s.active = ''
        for (const t of p.ctl.s.turns) {
          t.status = 'completed'
          for (const m of t.messages)
            if (m.who === 'assistant') {
              m.text = 'Gotowe — zażółć gęślą jaźń. Русский текст. **Markdown**'
              m.live = false
            }
        }
      }
      host!.observe()
    } else if (route === '/large') {
      const s = w.pages.find((p) => p.ctl.s.active)?.ctl.s || desktop.ctl.s
      s.turns.at(-1)!.messages.push({
        id: 'large',
        who: 'assistant',
        text: 'Duża odpowiedź QA '.repeat(40000),
        at: Date.now(),
        live: false,
      })
      host!.observe(true)
    } else if (route === '/approval') {
      desktop.ctl.s.active = 'qa-approval'
      desktop.ctl.s.approvals = [
        {
          key: 'qa-approval',
          title: 'Zgoda QA',
          type: 'command',
          scope: 'session',
          reason: 'QA',
          detail: 'echo QA',
          cwd: shared,
          itemId: 'qa',
          canAllow: true,
        },
      ]
      host!.observe(true)
    } else if (materialQA && route === '/materials/slow') chunkDelay = 200
    else if (materialQA && route === '/materials/normal') chunkDelay = 0
    else if (materialQA && route === '/materials/drop-reply') dropSendReply = true
    else if (materialQA && route === '/materials/drop-request') dropSendRequest = true
    else if (materialQA && route === '/materials/legacy') { legacy = true; host!.observe(true) }
    else if (materialQA && route === '/materials/modern') { legacy = false; host!.observe(true) }
    else if (materialQA && route === '/materials/summary') result = { sentMaterials, sendAttempts, chunkOffsets, requests }
    else if (route === '/uncertain') uncertain = true
    else if (route === '/summary')
      result = {
        requests,
        steers,
        stops,
        decisions,
        desktopSelected: w.selected === desktop,
        desktopDraft: desktop.ctl.s.draft.text,
      }
    else if (route === '/revoke') await host!.action({ action: 'revoke', id: pair!.deviceId })
    else if (route !== '/health') throw Error('Unknown QA route')
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(result))
  } catch (error) {
    res.writeHead(500)
    res.end(JSON.stringify({ error: String(error) }))
  }
})
server.listen(Number(process.env.LUNETA_ANDROID_QA_PORT || 8788), '127.0.0.1', () =>
  console.log('Android QA host ready on loopback'),
)
function cleanup() {
  server.close()
  host?.stop()
  setTimeout(() => {
    rmSync(root, { recursive: true, force: true })
    process.exit(0)
  }, 100)
}
process.on('SIGINT', cleanup)
process.on('SIGTERM', cleanup)
