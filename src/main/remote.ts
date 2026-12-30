import WebSocket from 'ws'
import QRCode from 'qrcode'
import { basename, join } from 'node:path'
import { realpathSync } from 'node:fs'
import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import { createRemoteCipher } from '../remote-crypto.ts'
import { remoteRelay } from '../remote-config.ts'
import { RemoteStore, secretToken, digest, type RemoteDevice, type SecretStorage } from './remote-store.ts'
import { RemoteUploads, type UploadScope } from './remote-uploads.ts'
import { remoteAttachmentLimits } from '../remote-protocol.ts'
import type { Workspace } from './workspace.ts'
import { Controller, sources } from './controller.ts'
import { version } from '../shared.ts'
import type {
  RemoteMessage,
  RemoteRequest,
  RemoteResponse,
  RemoteView,
  RemotePairing,
  RelayHostFrame,
  RelayNotice,
} from '../remote-protocol.ts'
import type { RemoteAction, RemoteSettings } from '../remote-settings.ts'
type Cipher = Awaited<ReturnType<typeof createRemoteCipher>>
type Peer = {
  device: RemoteDevice
  verified: boolean
  cipher?: Cipher
  selected: string
  sequence: number
  fingerprint: string
  turns: Map<string, string>
  turnWindow: number
  serial: Promise<void>
  history: Map<string, Controller>
  requestTimes: number[]
  chunkTimes: number[]
}
type Options = {
  root: string
  storage: SecretStorage
  workspace: () => Workspace
  profile: () => { id: string; name: string } | undefined
  available: () => boolean
  begin: () => void
  end: () => void
  relay?: string
}
export const canonicalProject = (path: string) => {
  try {
    const value = realpathSync(path)
    return process.platform === 'win32' ? value.toLowerCase() : value
  } catch {
    return ''
  }
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const mutations = new Set(['send', 'steer', 'stop', 'decide', 'fresh', 'open'])
const text = (value: unknown, max = 100000) => {
  if (typeof value !== 'string' || value.length > max) throw Error('BAD_REQUEST')
  return value
}
export class RemoteHost {
  readonly store: RemoteStore
  readonly uploads: RemoteUploads
  private socket?: WebSocket
  private peers = new Map<string, Peer>()
  private stateTimer?: ReturnType<typeof setTimeout>
  private retryTimer?: ReturnType<typeof setTimeout>
  private heartbeat?: ReturnType<typeof setInterval>
  private expiry?: ReturnType<typeof setInterval>
  private uploadExpiry: ReturnType<typeof setInterval>
  private pump?: ReturnType<typeof setInterval>
  private output: string[] = []
  private outputBytes = 0
  private qr?: RemoteSettings['pairing']
  private status = 'Wyłączony'
  private error = ''
  private push = false
  private stopped = false
  private endpoint: string
  private alerts = new Set<string>()
  private options: Options
  constructor(options: Options) {
    this.options = options
    this.store = new RemoteStore(join(options.root, 'remote.bin'), options.storage)
    this.uploads = new RemoteUploads(join(options.root, 'remote-uploads'), options.storage)
    const expireUploads = () => {
      try {
        this.uploads.expire()
      } catch {
        this.error = 'Nie udało się usunąć wygasłych materiałów telefonu.'
      }
    }
    expireUploads()
    this.uploadExpiry = setInterval(expireUploads, 60000)
    this.uploadExpiry.unref()
    this.endpoint = options.relay ?? process.env.LUNETA_RELAY_URL ?? remoteRelay
    if (this.endpoint) {
      const u = new URL(this.endpoint)
      if (u.protocol !== 'https:' && !(process.env.LUNETA_QA === '1' && u.hostname === '127.0.0.1'))
        throw Error('Invalid relay URL')
      this.endpoint = u.origin
    }
  }
  private profile() {
    const p = this.options.profile()
    if (!p || !this.options.available()) throw Error('OFFLINE')
    return p
  }
  private allowed(device?: RemoteDevice) {
    const p = this.options.profile()
    if (!p || (device && p.id !== device.profileId)) return []
    return (this.store.data.projects[p.id] || [])
      .map((path) => ({ path, key: canonicalProject(path) }))
      .filter((x) => x.key)
      .map((x) => ({ ...x, id: digest(x.key).slice(0, 32), name: basename(x.path) || x.path }))
  }
  settings(): RemoteSettings {
    const profile = this.options.profile(),
      w = this.options.workspace(),
      shared = new Set(this.allowed().map((p) => p.key))
    const paths = [
      ...new Set([
        ...w.global.recent,
        ...w.pages.map((p) => p.ctl.s.project),
        ...(profile ? this.store.data.projects[profile.id] || [] : []),
      ]),
    ].filter(Boolean)
    if (this.qr && this.qr.expiresAt < Date.now()) this.qr = undefined
    return {
      enabled: this.store.data.enabled,
      configured: !!this.endpoint,
      status: this.status,
      error: this.store.error || this.error,
      push: this.push,
      projects: paths.map((path) => ({
        path,
        name: basename(path) || path,
        shared: shared.has(canonicalProject(path)),
      })),
      devices: this.store.data.devices
        .filter((d) => (d.approved || d.expiresAt > Date.now()) && d.profileId === profile?.id)
        .map((d) => ({
          id: d.id,
          name: d.name,
          approved: d.approved,
          online: this.peers.has(d.id),
          createdAt: d.createdAt,
        })),
      ...(this.qr ? { pairing: this.qr } : {}),
    }
  }
  async action(action: RemoteAction): Promise<RemoteSettings> {
    if (!action || typeof action !== 'object') throw Error('Nieprawidłowa operacja.')
    if (action.action === 'read') return this.settings()
    if (this.store.error) throw Error(this.store.error)
    const profile = this.profile()
    if (action.action === 'enable') {
      if (typeof action.enabled !== 'boolean') throw Error('Nieprawidłowa operacja.')
      if (action.enabled && !this.endpoint) throw Error('Przekaźnik nie jest skonfigurowany.')
      this.store.data.enabled = action.enabled
      this.store.save()
      if (action.enabled) this.start()
      else {
        this.disconnect()
        this.status = 'Wyłączony'
        this.qr = undefined
      }
    } else if (action.action === 'projects') {
      const known = new Set(this.settings().projects.map((p) => p.path))
      if (
        !Array.isArray(action.paths) ||
        action.paths.length > 40 ||
        action.paths.some((p) => typeof p !== 'string' || !known.has(p) || !canonicalProject(p))
      )
        throw Error('Wybierz dostępne projekty z listy.')
      this.store.data.projects[profile.id] = [...new Set(action.paths)]
      this.store.save()
      this.observe(true)
    } else if (action.action === 'pair') {
      if (!this.store.data.enabled || this.socket?.readyState !== WebSocket.OPEN)
        throw Error('Najpierw połącz Lunetę z przekaźnikiem.')
      if (!this.allowed().length) throw Error('Najpierw udostępnij co najmniej jeden projekt.')
      for (const d of this.store.data.devices.filter((d) => !d.approved)) this.revoke(d.id)
      if (this.store.data.devices.filter((d) => d.approved).length >= 12)
        throw Error('Usuń jedno z 12 sparowanych urządzeń.')
      const device: RemoteDevice = {
        id: randomUUID(),
        name: 'Nowe urządzenie',
        token: secretToken(),
        secret: secretToken(),
        profileId: profile.id,
        approved: false,
        expiresAt: Date.now() + 300000,
        createdAt: Date.now(),
      }
      this.store.data.devices.push(device)
      this.store.save()
      this.register(device)
      const pair: RemotePairing = {
        v: 1,
        relay: this.endpoint,
        hostId: this.store.data.hostId,
        deviceId: device.id,
        token: device.token,
        secret: device.secret,
        expiresAt: device.expiresAt,
      }
      const content = JSON.stringify(pair)
      this.qr = {
        text: content,
        qr: await QRCode.toDataURL(content, { width: 320, margin: 2, errorCorrectionLevel: 'M' }),
        expiresAt: device.expiresAt,
      }
    } else if (action.action === 'approve') {
      const d = this.store.data.devices.find((d) => d.id === action.id && d.profileId === profile.id)
      if (!d || d.approved || d.expiresAt < Date.now() || !this.peers.get(d.id)?.verified)
        throw Error('Parowanie wygasło albo urządzenie nie jest połączone.')
      d.approved = true
      this.store.save()
      this.register(d)
      this.qr = undefined
      const p = this.peers.get(d.id)!
      this.send(p, { v: 1, type: 'event', event: 'paired', data: { hostId: this.store.data.hostId } })
      this.sendView(p, true)
    } else if (action.action === 'revoke') {
      if (!this.store.data.devices.some((d) => d.id === action.id && d.profileId === profile.id))
        throw Error('Nie znaleziono urządzenia.')
      this.revoke(action.id)
    } else throw Error('Nieprawidłowa operacja.')
    return this.settings()
  }
  private revoke(id: string) {
    const peer = this.peers.get(id)
    if (peer?.cipher) this.send(peer, { v: 1, type: 'event', event: 'revoked', data: null })
    this.relay({ type: 'revoke', deviceId: id })
    peer?.cipher?.close()
    this.peers.delete(id)
    this.store.data.devices = this.store.data.devices.filter((d) => d.id !== id)
    this.store.save()
    try {
      this.uploads.revoke(id)
    } catch {
      this.error = 'Nie udało się usunąć wygasłych materiałów telefonu.'
    }
  }
  private register(d: RemoteDevice) {
    this.relay({
      type: 'register',
      deviceId: d.id,
      tokenHash: digest(d.token),
      expiresAt: d.approved ? null : d.expiresAt,
    })
  }
  private relay(frame: RelayHostFrame) {
    if (this.socket?.readyState !== WebSocket.OPEN) return
    const data = JSON.stringify(frame),
      bytes = Buffer.byteLength(data)
    if (this.output.length >= 512 || this.outputBytes + bytes > 12 * 1024 * 1024) {
      this.error = 'Połączenie jest przeciążone. Łączenie ponownie.'
      this.socket.close()
      return
    }
    this.output.push(data)
    this.outputBytes += bytes
  }
  start() {
    this.stopped = false
    if (!this.store.data.enabled || this.store.error || !this.endpoint || this.socket || this.retryTimer)
      return
    this.status = 'Łączenie'
    this.error = ''
    const url = this.endpoint.replace(/^http/, 'ws') + '/v1/hosts/' + this.store.data.hostId
    const socket = (this.socket = new WebSocket(url, {
      headers: { Authorization: 'Bearer ' + this.store.data.hostToken },
      maxPayload: 1024 * 1024,
      handshakeTimeout: 15000,
      perMessageDeflate: false,
    }))
    let serial = Promise.resolve()
    socket.on('open', () => {
      if (socket !== this.socket) return
      this.status = 'Połączony'
      this.pump = setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 2 * 1024 * 1024) return
        const next = this.output.shift()
        if (next) {
          this.outputBytes -= Buffer.byteLength(next)
          socket.send(next)
        }
      }, 20)
      this.heartbeat = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping')
      }, 25000)
      this.expiry = setInterval(() => {
        for (const d of [...this.store.data.devices])
          if (!d.approved && d.expiresAt < Date.now()) this.revoke(d.id)
      }, 10000)
      for (const d of this.store.data.devices.filter((d) => d.approved || d.expiresAt > Date.now()))
        this.register(d)
      void fetch(this.endpoint + '/health', { signal: AbortSignal.timeout(10000) })
        .then((r) => r.json())
        .then((d: any) => {
          this.push = d.push === true
        })
        .catch(() => {})
    })
    socket.on('message', (bytes) => {
      const raw = bytes.toString()
      if (raw === 'pong') return
      serial = serial
        .then(() => this.notice(JSON.parse(raw)))
        .catch(() => {
          this.error = 'Błąd protokołu przekaźnika.'
          socket.close()
        })
    })
    socket.on('error', () => {
      this.error = 'Nie można połączyć się z przekaźnikiem.'
    })
    socket.on('close', () => {
      if (socket !== this.socket) return
      this.disconnect()
      this.status = 'Komputer bez połączenia'
      if (!this.stopped && this.store.data.enabled)
        this.retryTimer = setTimeout(() => {
          this.retryTimer = undefined
          this.start()
        }, 5000)
    })
  }
  private disconnect() {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    clearInterval(this.heartbeat)
    clearInterval(this.pump)
    clearInterval(this.expiry)
    this.heartbeat = this.pump = this.expiry = undefined
    const socket = this.socket
    this.socket = undefined
    socket?.terminate()
    for (const p of this.peers.values()) p.cipher?.close()
    this.peers.clear()
    this.output = []
    this.outputBytes = 0
  }
  stop() {
    this.stopped = true
    clearInterval(this.uploadExpiry)
    clearTimeout(this.stateTimer)
    this.stateTimer = undefined
    this.disconnect()
  }
  private async notice(frame: RelayNotice) {
    if (frame.type === 'error') {
      this.error = frame.message
      return
    }
    if (frame.type === 'ready') return
    const id = frame.deviceId
    if (frame.type === 'disconnected') {
      this.peers.get(id)?.cipher?.close()
      this.peers.delete(id)
      return
    }
    if (frame.type === 'connected') {
      const d = this.store.data.devices.find((d) => d.id === id && (d.approved || d.expiresAt > Date.now()))
      if (!d) {
        this.relay({ type: 'revoke', deviceId: id })
        return
      }
      this.peers.get(id)?.cipher?.close()
      const peer: Peer = {
        device: d,
        verified: false,
        selected: '',
        sequence: 0,
        fingerprint: '',
        turns: new Map(),
        turnWindow: 20,
        serial: Promise.resolve(),
        history: new Map(),
        requestTimes: [],
        chunkTimes: [],
      }
      this.peers.set(id, peer)
      peer.cipher = await createRemoteCipher({
        role: 'host',
        hostId: this.store.data.hostId,
        deviceId: id,
        secret: d.secret,
        send: (data) => this.relay({ type: 'send', deviceId: id, data }),
        onMessage: (msg) => {
          peer.serial = peer.serial.then(() => this.request(peer, msg)).catch(() => {})
          return peer.serial
        },
        onError: () => {
          this.peers.delete(id)
          this.error = 'Urządzenie nie potwierdziło szyfrowanego połączenia.'
        },
      })
      peer.cipher.start()
      return
    }
    if (frame.type === 'message') {
      const peer = this.peers.get(id)
      if (peer?.cipher) await peer.cipher.receive(frame.data)
    }
  }
  private send(peer: Peer, message: RemoteMessage) {
    if (!peer.cipher) return
    const serialized = JSON.stringify(message)
    if (serialized.length > 8 * 1024 * 1024)
      throw Error('Widok jest zbyt duży. Otwórz krótszą część historii.')
    if (serialized.length < 120000) {
      peer.cipher.send(message)
      return
    }
    const id = randomUUID(),
      total = Math.ceil(serialized.length / 48000)
    for (let index = 0; index < total; index++)
      peer.cipher.send({
        v: 1,
        type: 'event',
        event: 'chunk',
        data: { id, index, total, text: serialized.slice(index * 48000, (index + 1) * 48000) },
      })
  }
  private view(peer: Peer, full = true): RemoteView {
    const w = this.options.workspace(),
      profile = this.options.profile(),
      allowed = this.allowed(peer.device),
      byPath = new Map(allowed.map((p) => [p.key, p]))
    const pages = peer.device.approved
      ? w.pages.filter((p) => byPath.has(canonicalProject(p.ctl.s.project)))
      : []
    const tabs = pages.map((p) => ({
      id: p.ctl.s.tabId,
      projectId: byPath.get(canonicalProject(p.ctl.s.project))!.id,
      title: p.title || p.ctl.s.sessions.find((x) => x.id === p.ctl.s.thread)?.name || 'Rozmowa',
      status: p.ctl.s.approvals.length
        ? 'waiting'
        : p.ctl.s.active
          ? 'running'
          : p.ctl.s.turns.at(-1)?.status || 'idle',
      waiting: p.ctl.s.approvals.length,
    }))
    if (!tabs.some((t) => t.id === peer.selected)) {
      peer.selected = tabs[0]?.id || ''
      peer.turns.clear()
    }
    const page = pages.find((p) => p.ctl.s.tabId === peer.selected),
      s = page?.ctl.s,
      tab = tabs.find((t) => t.id === peer.selected)
    const turns = (s?.turns.slice(-peer.turnWindow) || []).map((t) => ({
      id: t.id,
      status: t.status,
      start: t.start,
      ...(t.end ? { end: t.end } : {}),
      messages: t.messages.map(({ attachments, ...m }) => ({
        ...m,
        ...(attachments?.length
          ? {
              attachments: attachments.map(({ name, kind }) => ({
                name: basename(name.replaceAll('\\', '/')),
                kind,
              })),
            }
          : {}),
      })),
      events: t.events.map(({ files, ...e }) => ({
        ...e,
        ...(files
          ? { files: files.map(({ path, kind, diff, move }) => ({ path, kind, diff, move })) }
          : {}),
      })),
      ...(t.error ? { error: t.error } : {}),
    }))
    const chat =
      s && tab
        ? {
            tabId: tab.id,
            projectId: tab.projectId,
            thread: s.thread,
            title: tab.title,
            status: tab.status,
            model: s.model,
            effort: s.effort,
            models: w.global.models,
            turns,
            approvals: s.approvals,
            older: s.older || s.turns.length > peer.turnWindow,
            active: s.active,
            online: w.hub.online,
          }
        : null
    const result: RemoteView = {
      sequence: ++peer.sequence,
      full,
      turnIds: turns.map((t) => t.id),
      paired: peer.device.approved,
      ...(peer.device.approved ? { capabilities: { attachments: remoteAttachmentLimits } } : {}),
      host: {
        name: hostname(),
        version,
        profileId: peer.device.profileId,
        profileName: profile?.id === peer.device.profileId ? profile.name : 'Profil niedostępny',
      },
      projects: peer.device.approved ? allowed.map(({ id, name }) => ({ id, name })) : [],
      tabs,
      selectedTabId: peer.selected,
      chat,
    }
    return result
  }
  private sendView(peer: Peer, full = false) {
    if (!peer.device.approved || !peer.cipher) return
    const view = this.view(peer, full),
      fingerprint = JSON.stringify({ ...view, sequence: 0, full: false })
    if (!full && peer.fingerprint === fingerprint) return
    peer.fingerprint = fingerprint
    if (view.chat) {
      const all = view.chat.turns
      view.chat.turns = all.filter((t) => full || peer.turns.get(t.id) !== JSON.stringify(t))
      peer.turns = new Map(all.map((t) => [t.id, JSON.stringify(t)]))
    }
    this.send(peer, { v: 1, type: 'event', event: 'state', data: view })
  }
  observe(full = false) {
    if (this.stateTimer || !this.peers.size) return
    this.stateTimer = setTimeout(() => {
      this.stateTimer = undefined
      for (const peer of this.peers.values())
        try {
          this.sendView(peer, full)
        } catch {
          this.error = 'Nie można przesłać pełnego widoku rozmowy.'
        }
    }, 250)
  }
  notify(kind: 'completed' | 'approval', tabId: string) {
    const w = this.options.workspace(),
      page = w.pages.find((p) => p.ctl.s.tabId === tabId)
    if (!page) return
    const id = kind === 'approval' ? page.ctl.s.approvals.at(-1)?.key : page.ctl.s.turns.at(-1)?.id
    if (!id) return
    for (const d of this.store.data.devices.filter((d) => d.approved)) {
      if (!this.allowed(d).some((p) => p.key === canonicalProject(page.ctl.s.project))) continue
      const eventId = kind + ':' + digest(id).slice(0, 48),
        key = d.id + ':' + eventId
      if (this.alerts.has(key)) continue
      this.alerts.add(key)
      if (this.alerts.size > 2000) this.alerts.delete(this.alerts.values().next().value!)
      this.store.data.notifications[eventId] = { tabId, at: Date.now() }
      try {
        this.store.save()
      } catch {
        this.error = 'Nie udało się zapisać ustawień dostępu zdalnego.'
      }
      this.relay({ type: 'push', deviceId: d.id, eventId, kind })
    }
  }
  private async request(peer: Peer, message: RemoteMessage) {
    if (message.type !== 'request') return
    const request = message as RemoteRequest
    if (!uuid.test(request.id) || request.v !== 1 || typeof request.method !== 'string') return
    let began = false
    const response = (ok: boolean, value: unknown): RemoteResponse =>
      ok
        ? { v: 1, type: 'response', id: request.id, ok: true, result: value }
        : {
            v: 1,
            type: 'response',
            id: request.id,
            ok: false,
            error: {
              code: String(value),
              message:
                (
                  {
                    NOT_PAIRED: 'Potwierdź parowanie na komputerze.',
                    FORBIDDEN: 'Projekt nie jest udostępniony.',
                    OFFLINE: 'Komputer lub wybrany profil jest niedostępny.',
                    STALE: 'Stan rozmowy się zmienił. Odśwież widok.',
                    UNCERTAIN: 'Sprawdź rozmowę przed ponownym wysłaniem. Wynik żądania jest niepewny.',
                    BUSY: 'Inne zadanie już trwa.',
                    BAD_REQUEST: 'Nieprawidłowe żądanie.',
                    INCOMPATIBLE: 'Wybrany model nie obsługuje obrazów.',
                  } as Record<string, string>
                )[String(value)] || 'Nie można wykonać operacji. Odśwież rozmowę.',
            },
          }
    try {
      const params = request.params || {}
      if (!params || typeof params !== 'object' || Array.isArray(params)) throw Error('BAD_REQUEST')
      const times = request.method === 'attachment.chunk' ? 'chunkTimes' : 'requestTimes'
      peer[times] = peer[times].filter((t) => t > Date.now() - 60000)
      if (peer[times].length >= (times === 'chunkTimes' ? 1200 : 120)) throw Error('BUSY')
      peer[times].push(Date.now())
      if (!peer.device.approved) {
        if (peer.device.expiresAt < Date.now()) throw Error('NOT_PAIRED')
        if (request.method !== 'state') throw Error('NOT_PAIRED')
        if (params.deviceName) peer.device.name = text(params.deviceName, 100)
        peer.verified = true
        this.send(peer, response(true, this.view(peer)))
        return
      }
      peer.verified = true
      const authorize = () => {
        if (
          !this.store.data.enabled ||
          !this.store.data.devices.some((d) => d === peer.device && d.approved)
        )
          throw Error('NOT_PAIRED')
        if (this.profile().id !== peer.device.profileId || this.peers.get(peer.device.id) !== peer)
          throw Error('OFFLINE')
      }
      authorize()
      const profile = this.profile()
      if (profile.id !== peer.device.profileId) throw Error('OFFLINE')
      const w = this.options.workspace(),
        allowed = this.allowed(peer.device)
      const project = () => {
        const p = allowed.find((p) => p.id === params.projectId)
        if (!p) throw Error('FORBIDDEN')
        return p
      }
      const page = () => {
        authorize()
        const p = w.pages.find((p) => p.ctl.s.tabId === params.tabId)
        if (!p || !this.allowed(peer.device).some((a) => a.key === canonicalProject(p.ctl.s.project)))
          throw Error('FORBIDDEN')
        return p
      }
      const scope = (): UploadScope => {
        const p = page().ctl.s
        return {
          deviceId: peer.device.id,
          profileId: profile.id,
          tabId: p.tabId,
          project: canonicalProject(p.project),
          thread: p.thread,
        }
      }
      let sendInput:
        { text: string; model: string; effort: string; ids: string[]; scope: UploadScope } | undefined
      if (request.method === 'request.status') {
        const prior = this.store.data.ledger[peer.device.id + ':' + text(params.requestId, 40)]
        this.send(
          peer,
          response(
            true,
            prior
              ? { state: prior.state, ...(prior.response ? { response: prior.response } : {}) }
              : { state: 'unknown' },
          ),
        )
        return
      }
      if (mutations.has(request.method)) {
        if (['send', 'steer', 'stop', 'decide'].includes(request.method)) page()
        else project()
        const body = JSON.stringify(request),
          prior = this.store.data.ledger[peer.device.id + ':' + request.id]
        if (prior) {
          if (prior.digest !== digest(body)) throw Error('STALE')
          this.send(
            peer,
            prior.state === 'done' ? (prior.response as RemoteResponse) : response(false, 'UNCERTAIN'),
          )
          return
        }
        if (request.method === 'send') {
          if (w.running || w.global.action || (w.queue.length && !w.paused)) throw Error('BUSY')
          const s = scope(),
            value = text(params.text, 64000),
            model = text(params.model, 200),
            effort = text(params.effort, 40)
          if (!value.trim()) throw Error('BAD_REQUEST')
          const attachments = this.uploads.ready(s, params.attachmentIds)
          const selected = model || page().ctl.s.model
          const choice =
            w.global.models.find((m) => m.name === selected) ||
            (!selected ? w.global.models.find((m) => m.default) : undefined)
          if (attachments.some((a) => a.kind === 'image') && !choice?.images) throw Error('INCOMPATIBLE')
          sendInput = { text: value, model, effort, ids: attachments.map((a) => a.id), scope: s }
        }
        this.store.begin(peer.device.id, request.id, body)
        began = true
      }
      this.options.begin()
      let result: unknown = { accepted: true }
      try {
        if (request.method === 'state' || request.method === 'projects') result = this.view(peer)
        else if (request.method === 'select') {
          peer.selected = page().ctl.s.tabId
          peer.turns.clear()
          peer.turnWindow = 20
          await w.remoteReady(peer.selected)
          result = this.view(peer)
        } else if (request.method === 'history') {
          const p = project()
          let ctl = peer.history.get(p.id)
          if (!ctl) {
            ctl = new Controller(() => {})
            peer.history.set(p.id, ctl)
          }
          ctl.rpc = w.hub.rpc
          ctl.s.connection = w.global.connection
          ctl.s.project = p.path
          ctl.s.prefs = w.global.prefs
          const h = await ctl.history(
            params.query === undefined ? '' : text(params.query, 240),
            false,
            params.more === true,
            false,
            true,
          )
          result = {
            rows: h.rows
              .filter((row) => canonicalProject(row.project) === p.key)
              .map(({ id, name, at }) => ({ id, name, at })),
            more: h.more,
          }
        } else if (request.method === 'fresh' || request.method === 'open') {
          const p = project(),
            id = request.method === 'open' ? text(params.threadId, 40) : undefined
          if (id && !uuid.test(id)) throw Error('BAD_REQUEST')
          peer.selected = await w.remoteOpen(p.path, id)
          peer.turns.clear()
          peer.turnWindow = 20
          result = { tabId: peer.selected }
        } else if (request.method === 'older') {
          const p = page()
          if (p.ctl.s.turns.length <= peer.turnWindow) await p.ctl.run('older', () => p.ctl.older())
          peer.turnWindow = Math.min(peer.turnWindow + 20, 200)
          result = this.view(peer)
        } else if (request.method.startsWith('attachment.')) {
          const s = scope(),
            id = text(params.uploadId, 40)
          if (request.method === 'attachment.begin') result = { attachment: this.uploads.begin(s, params) }
          else if (request.method === 'attachment.chunk')
            result = { attachment: this.uploads.chunk(s, id, params.offset, params.data) }
          else if (request.method === 'attachment.status')
            result = { attachment: this.uploads.status(s, id) }
          else if (request.method === 'attachment.finish')
            result = { attachment: this.uploads.finish(s, id) }
          else if (request.method === 'attachment.cancel') result = this.uploads.cancel(s, id)
          else throw Error('BAD_REQUEST')
        } else if (request.method === 'send') {
          const p = page(),
            input = sendInput!
          const attachments = this.uploads.materialize(input.scope, input.ids, request.id, w.assets)
          await w.send(
            p.ctl.s.tabId,
            { text: input.text, model: input.model, effort: input.effort, attachments },
            true,
            () => {
              const current = page().ctl.s
              if (
                current.tabId !== input.scope.tabId ||
                canonicalProject(current.project) !== input.scope.project ||
                (input.scope.thread && current.thread !== input.scope.thread)
              )
                throw Error('STALE')
              this.uploads.verifySubmitted(input.scope, input.ids, request.id)
            },
          )
        } else if (request.method === 'steer') {
          const p = page()
          await w.steer(text(params.turnId, 200), text(params.text, 64000), p.ctl.s.tabId, [], true)
        } else if (request.method === 'stop') {
          const p = page()
          if (p.ctl.s.active !== params.turnId) throw Error('STALE')
          await w.stop(p.ctl.s.tabId)
        } else if (request.method === 'decide') {
          const p = page()
          if (p.ctl.s.active !== params.turnId || !p.ctl.s.approvals.some((a) => a.key === params.key))
            throw Error('STALE')
          if (typeof params.allow !== 'boolean') throw Error('BAD_REQUEST')
          let answers: Record<string, string> | undefined
          if (params.answers) {
            if (typeof params.answers !== 'object' || Array.isArray(params.answers))
              throw Error('BAD_REQUEST')
            answers = Object.fromEntries(
              Object.entries(params.answers as Record<string, unknown>).map(([k, v]) => [
                text(k, 200),
                text(v, 10000),
              ]),
            )
          }
          await p.ctl.decide(text(params.key, 400), params.allow, answers)
        } else if (request.method === 'model') {
          page()
          result = { model: text(params.model, 200), effort: text(params.effort, 40) }
        } else if (request.method === 'push.register') {
          const token = text(params.token, 4096)
          this.relay({
            type: 'push.register',
            deviceId: peer.device.id,
            token,
            language: ['pl', 'en', 'ru'].includes(String(params.language)) ? String(params.language) : 'pl',
          })
          result = { registered: true }
        } else if (request.method === 'notification.open') {
          const target = this.store.data.notifications[text(params.eventId, 128)]
          if (
            !target ||
            !w.pages.some(
              (p) =>
                p.ctl.s.tabId === target.tabId &&
                allowed.some((a) => a.key === canonicalProject(p.ctl.s.project)),
            )
          )
            throw Error('STALE')
          peer.selected = target.tabId
          peer.turns.clear()
          await w.remoteReady(target.tabId)
          result = this.view(peer)
        } else throw Error('BAD_REQUEST')
      } finally {
        this.options.end()
      }
      const reply = response(true, result)
      if (began) this.store.finish(peer.device.id, request.id, reply)
      if (sendInput) {
        try {
          this.uploads.settle(sendInput.scope, sendInput.ids)
        } catch {
          this.error = 'Zadanie przyjęto. Nie udało się usunąć tymczasowych materiałów telefonu.'
        }
      }
      this.send(peer, reply)
      if (!request.method.startsWith('attachment.')) this.sendView(peer, true)
    } catch (error) {
      const code = began
        ? 'UNCERTAIN'
        : ['BAD_REQUEST', 'FORBIDDEN', 'OFFLINE', 'NOT_PAIRED', 'STALE', 'BUSY', 'INCOMPATIBLE'].includes(
              (error as Error).message,
            )
          ? (error as Error).message
          : 'BAD_REQUEST'
      this.send(peer, response(false, code))
      if (code === 'OFFLINE' || code === 'FORBIDDEN') this.sendView(peer, true)
    }
  }
}
