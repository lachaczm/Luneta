type Env = { HOSTS: DurableObjectNamespace; FCM_SERVICE_ACCOUNT_JSON?: string }
type Device = { hash: string; expiresAt: number | null; push?: string; language?: string }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const limit = 1024 * 1024
const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
async function hash(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
function send(socket: WebSocket, value: unknown) {
  if (socket.readyState === WebSocket.OPEN)
    socket.send(typeof value === 'string' ? value : JSON.stringify(value))
}
let access: { token: string; expires: number; project: string } | undefined
const b64 = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
async function fcm(
  env: Env,
  token: string,
  event: { hostId: string; deviceId: string; eventId: string; kind: string },
  language = 'pl',
) {
  if (!env.FCM_SERVICE_ACCOUNT_JSON) throw Error('Powiadomienia nie są skonfigurowane.')
  const credentials = JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON)
  if (!access || access.expires < Date.now() + 60000 || access.project !== credentials.project_id) {
    const now = Math.floor(Date.now() / 1000),
      enc = new TextEncoder()
    const header = b64(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
    const claims = b64(
      enc.encode(
        JSON.stringify({
          iss: credentials.client_email,
          scope: 'https://www.googleapis.com/auth/firebase.messaging',
          aud: 'https://oauth2.googleapis.com/token',
          iat: now,
          exp: now + 3600,
        }),
      ),
    )
    const keyBytes = Uint8Array.from(
      atob(credentials.private_key.replace(/-----[^-]+-----|\s/g, '')),
      (c) => c.charCodeAt(0),
    )
    const key = await crypto.subtle.importKey(
      'pkcs8',
      keyBytes,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const assertion =
      header +
      '.' +
      claims +
      '.' +
      b64(
        new Uint8Array(
          await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(header + '.' + claims)),
        ),
      )
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    })
    if (!response.ok) throw Error('Nie można autoryzować powiadomień.')
    const result: any = await response.json()
    access = {
      token: result.access_token,
      project: credentials.project_id,
      expires: Date.now() + Number(result.expires_in) * 1000,
    }
  }
  const copy =
    language === 'en'
      ? ['A decision is waiting.', 'Your task is complete.']
      : language === 'ru'
        ? ['Ожидается ваше решение.', 'Задача завершена.']
        : ['Oczekuje prośba o decyzję.', 'Zadanie zostało zakończone.']
  const response = await fetch(
    'https://fcm.googleapis.com/v1/projects/' +
      encodeURIComponent(credentials.project_id) +
      '/messages:send',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + access.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: 'Luneta', body: copy[event.kind === 'approval' ? 0 : 1] },
          data: event,
          android: {
            priority: 'high',
            ttl: '3600s',
            notification: { channel_id: 'luneta_tasks', tag: event.eventId },
          },
        },
      }),
    },
  )
  if (!response.ok) throw Error('Nie można dostarczyć powiadomienia.')
}
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    if (request.method === 'GET' && url.pathname === '/health')
      return json({ service: 'Luneta Remote', protocol: 1, push: !!env.FCM_SERVICE_ACCOUNT_JSON })
    const push = request.method === 'POST' && url.pathname.endsWith('/push')
    const match = /^\/v1\/hosts\/([^/]+)(?:\/devices\/([^/]+))?$/.exec(
      push ? url.pathname.slice(0, -5) : url.pathname,
    )
    if (
      !match ||
      !uuid.test(match[1]) ||
      (match[2] && !uuid.test(match[2])) ||
      (request.method !== 'GET' && !push) ||
      (push && !match[2])
    )
      return json({ error: 'Not found' }, 404)
    if (push) return env.HOSTS.get(env.HOSTS.idFromName(match[1])).fetch(request)
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ error: 'WebSocket required' }, 426)
    return env.HOSTS.get(env.HOSTS.idFromName(match[1])).fetch(request)
  },
}
export class HostRoom {
  private hostHash = ''
  private devices: Record<string, Device> = {}
  private pushes: Record<string, number> = {}
  private rates = new Map<string, { n: number; at: number }>()
  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    ctx.blockConcurrencyWhile(async () => {
      this.hostHash = (await ctx.storage.get('host')) || ''
      this.devices = (await ctx.storage.get('devices')) || {}
      this.pushes = (await ctx.storage.get('pushes')) || {}
    })
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }
  private sockets(role: string) {
    return this.ctx.getWebSockets(role).filter((s) => s.readyState === WebSocket.OPEN)
  }
  private device(id: string) {
    return this.sockets('device').find((s) => s.deserializeAttachment()?.deviceId === id)
  }
  private live(id: string) {
    const d = this.devices[id]
    return !!d && (d.expiresAt === null || d.expiresAt > Date.now())
  }
  async fetch(request: Request) {
    const url = new URL(request.url),
      push = request.method === 'POST' && url.pathname.endsWith('/push'),
      match = /^\/v1\/hosts\/([^/]+)(?:\/devices\/([^/]+))?$/.exec(
        push ? url.pathname.slice(0, -5) : url.pathname,
      )!
    const hostId = match[1],
      deviceId = match[2],
      token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') || '')?.[1]
    if (!token || !tokenPattern.test(token)) return json({ error: 'Unauthorized' }, 401)
    const ip = request.headers.get('CF-Connecting-IP') || 'local',
      prior = this.rates.get(ip),
      rate = prior && prior.at > Date.now() - 60000 ? prior : { n: 0, at: Date.now() }
    if (++rate.n > 30) return json({ error: 'Too many requests' }, 429)
    if (this.rates.size > 1000) this.rates.clear()
    this.rates.set(ip, rate)
    const digest = await hash(token)
    if (push) {
      if (
        !deviceId ||
        !this.live(deviceId) ||
        this.devices[deviceId].expiresAt !== null ||
        !same(this.devices[deviceId].hash, digest)
      )
        return json({ error: 'Unauthorized' }, 401)
      if (Number(request.headers.get('Content-Length')) > 8192) return json({ error: 'Too large' }, 413)
      const body = await request.text()
      if (body.length > 8192) return json({ error: 'Too large' }, 413)
      let data: any
      try {
        data = JSON.parse(body)
      } catch {
        return json({ error: 'Invalid request' }, 400)
      }
      if (typeof data.token !== 'string' || !/^[A-Za-z0-9_:.,=+-]{20,4096}$/.test(data.token))
        return json({ error: 'Invalid token' }, 400)
      this.devices[deviceId].push = data.token
      this.devices[deviceId].language = ['pl', 'en', 'ru'].includes(data.language) ? data.language : 'pl'
      await this.ctx.storage.put('devices', this.devices)
      return json({ registered: true })
    }
    if (!deviceId) {
      if (!this.hostHash) {
        this.hostHash = digest
        await this.ctx.storage.put('host', digest)
      }
      if (!same(this.hostHash, digest)) return json({ error: 'Unauthorized' }, 401)
    } else {
      if (!this.live(deviceId) || !same(this.devices[deviceId].hash, digest))
        return json({ error: 'Unauthorized' }, 401)
      if (!this.sockets('host').length) return json({ error: 'Host offline' }, 503)
      if (this.sockets('device').length >= 8 && !this.device(deviceId))
        return json({ error: 'Connection limit' }, 429)
    }
    const pair = new WebSocketPair(),
      client = pair[0],
      server = pair[1],
      role = deviceId ? 'device' : 'host'
    for (const old of deviceId ? [this.device(deviceId)].filter(Boolean) : this.sockets('host'))
      old!.close(1000, 'Reconnected')
    this.ctx.acceptWebSocket(server, [role])
    server.serializeAttachment({ role, hostId, deviceId, frames: 0, window: Date.now() })
    if (deviceId) for (const h of this.sockets('host')) send(h, { type: 'connected', deviceId })
    else send(server, { type: 'ready' })
    return new Response(null, { status: 101, webSocket: client })
  }
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const meta = socket.deserializeAttachment()
    try {
      if (typeof message !== 'string' || new TextEncoder().encode(message).length > limit)
        throw Error('Invalid frame')
      if (meta.window < Date.now() - 1000) {
        meta.window = Date.now()
        meta.frames = 0
      }
      if (++meta.frames > 120) throw Error('Message limit')
      socket.serializeAttachment(meta)
      if (meta.role === 'device') {
        if (!this.live(meta.deviceId) || this.device(meta.deviceId) !== socket)
          throw Error('Device unavailable')
        const host = this.sockets('host')[0]
        if (!host) throw Error('Host offline')
        send(host, { type: 'message', deviceId: meta.deviceId, data: message })
        return
      }
      if (this.sockets('host')[0] !== socket) throw Error('Host unavailable')
      const frame = JSON.parse(message),
        id = frame.deviceId
      if (!uuid.test(id)) throw Error('Invalid device')
      if (frame.type === 'register') {
        if (
          !/^[a-f0-9]{64}$/.test(frame.tokenHash) ||
          (frame.expiresAt !== null &&
            (!Number.isSafeInteger(frame.expiresAt) ||
              frame.expiresAt < Date.now() ||
              frame.expiresAt > Date.now() + 301000))
        )
          throw Error('Invalid registration')
        for (const [key, d] of Object.entries(this.devices))
          if (d.expiresAt !== null && d.expiresAt < Date.now()) delete this.devices[key]
        if (!this.devices[id] && Object.keys(this.devices).length >= 16) throw Error('Device limit')
        this.devices[id] = { ...this.devices[id], hash: frame.tokenHash, expiresAt: frame.expiresAt }
        await this.ctx.storage.put('devices', this.devices)
      } else if (frame.type === 'revoke') {
        delete this.devices[id]
        this.device(id)?.close(1008, 'Revoked')
        await this.ctx.storage.put('devices', this.devices)
      } else if (frame.type === 'send') {
        if (!this.live(id) || typeof frame.data !== 'string' || frame.data.length > limit)
          throw Error('Invalid frame')
        const d = this.device(id)
        if (d) send(d, frame.data)
      } else if (frame.type === 'push.register') {
        if (
          !this.live(id) ||
          this.devices[id].expiresAt !== null ||
          typeof frame.token !== 'string' ||
          !/^[A-Za-z0-9_:.,=+-]{20,4096}$/.test(frame.token)
        )
          throw Error('Invalid push registration')
        this.devices[id].push = frame.token
        this.devices[id].language = ['pl', 'en', 'ru'].includes(frame.language) ? frame.language : 'pl'
        await this.ctx.storage.put('devices', this.devices)
      } else if (frame.type === 'push') {
        const device = this.devices[id]
        if (
          !device ||
          device.expiresAt !== null ||
          !device.push ||
          !['completed', 'approval'].includes(frame.kind) ||
          typeof frame.eventId !== 'string' ||
          !/^[A-Za-z0-9_:-]{1,128}$/.test(frame.eventId)
        )
          return
        const key = id + ':' + frame.eventId
        if (this.pushes[key]) return
        await fcm(
          this.env,
          device.push,
          { hostId: meta.hostId, deviceId: id, eventId: frame.eventId, kind: frame.kind },
          device.language,
        )
        this.pushes[key] = Date.now()
        this.pushes = Object.fromEntries(
          Object.entries(this.pushes)
            .filter(([, t]) => t > Date.now() - 86400000)
            .slice(-256),
        )
        await this.ctx.storage.put('pushes', this.pushes)
      } else throw Error('Unknown frame')
    } catch {
      send(socket, { type: 'error', message: 'Nie można wykonać operacji przekaźnika.' })
    }
  }
  async webSocketClose(socket: WebSocket, code: number) {
    const meta = socket.deserializeAttachment()
    try {
      socket.close(code === 1006 ? 1001 : code, 'Closed')
    } catch {}
    if (meta.role === 'host' && !this.sockets('host').length)
      for (const d of this.sockets('device')) d.close(1013, 'Host offline')
    else if (meta.role === 'device' && !this.device(meta.deviceId))
      for (const h of this.sockets('host')) send(h, { type: 'disconnected', deviceId: meta.deviceId })
  }
  async webSocketError(socket: WebSocket) {
    await this.webSocketClose(socket, 1011)
  }
}
