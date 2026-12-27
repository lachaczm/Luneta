import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join, normalize } from 'node:path'
import { EventEmitter } from 'node:events'
import { version } from '../shared.ts'
import { launcher } from './transport.ts'
export { locate, launcher } from './transport.ts'

export type Wire = Record<string, any>
export interface Transport {
  home?: string
  manual?: { id: string; baseUrl: string; envKey: string; model: string; models: string[] }
  redact?: (text: string, field: string) => string
  start(): ChildProcessWithoutNullStreams
}

const homeKey = (path: string) =>
  normalize(path.replace(/^\\\\\?\\/, ''))
    .replace(/[\\/]$/, '')
    .toLowerCase()
const endpointKey = (url: string) => new URL(url).href.replace(/\/$/, '')
const foreignProvider = 'CLI nie potwierdził wybranego dostawcy. Sprawdź konfigurację profilu.'
export class Rpc extends EventEmitter {
  private transport: Transport
  private child?: ChildProcessWithoutNullStreams
  private pending = new Map<
    number,
    { resolve: (r: Wire) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >()
  private serial = 0
  private provider = ''
  private closed = false
  private reason = ''
  constructor(transport: Transport = launcher) {
    super()
    this.transport = transport
  }
  get pid() {
    return this.child?.pid
  }
  get manual() {
    return this.transport.manual
  }
  get disconnected() {
    return this.closed
  }
  async connect() {
    const child = (this.child = this.transport.start())
    const { home, redact } = this.transport
    let buf = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (s: string) => {
      if (s.includes('Brak konfiguracji'))
        this.reason = 'Brak konfiguracji profilu. Sprawdź konfigurację CLI.'
      if (s.includes('Brak klucza')) this.reason = 'Brak klucza profilu. Sprawdź logowanie w CLI.'
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (s: string) => {
      if (this.closed) return
      buf += s
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        let msg: Wire
        try {
          msg = redact
            ? JSON.parse(line, (field, v) => (typeof v === 'string' ? redact(v, field) : v))
            : JSON.parse(line)
        } catch {
          continue
        }
        if (!msg || typeof msg !== 'object') continue
        if (
          this.provider &&
          msg.method === 'thread/settings/updated' &&
          msg.params?.threadSettings?.modelProvider !== this.provider
        ) {
          this.fail(foreignProvider)
          return
        }
        if (typeof msg.method === 'string') this.emit(msg.id != null ? 'request' : 'notification', msg)
        else {
          const p = this.pending.get(msg.id)
          if (!p) continue
          clearTimeout(p.timer)
          this.pending.delete(msg.id)
          if (msg.error) {
            const { message, code, data } = msg.error
            p.reject(
              Object.assign(new Error(String(message || 'Błąd protokołu')), {
                code,
                httpStatusCode: data?.httpStatusCode ?? (code >= 400 && code <= 599 ? code : undefined),
                codexErrorInfo: data?.codexErrorInfo,
              }),
            )
          } else p.resolve(msg.result ?? {})
        }
      }
      if (buf.length > 64 * 1024 * 1024) this.fail('Zbyt duży komunikat z CLI.')
    })
    child.on('error', () => this.fail('Nie udało się uruchomić Codex CLI.'))
    child.stdin.on('error', () => this.fail('Utracono połączenie z CLI.'))
    child.on('exit', (code) =>
      this.fail(this.reason || 'Proces CLI zakończył pracę (kod ' + (code ?? '—') + ').'),
    )
    const handshake = await this.call('initialize', {
      clientInfo: { name: 'luneta_desktop', title: 'Luneta', version },
      capabilities: { experimentalApi: false, requestAttestation: false },
    })
    this.write({ method: 'initialized', params: {} })
    if (home) {
      if (typeof handshake.codexHome !== 'string' || homeKey(handshake.codexHome) !== homeKey(home))
        throw Error('CLI otworzył inny profil użytkownika. Sprawdź konfigurację lokalnego CLI.')
      await this.bindProvider()
    }
    return handshake
  }
  private async bindProvider() {
    const { manual } = this
    let list: Wire
    try {
      list = await this.request('modelProvider/list', {}, 10000)
    } catch (e) {
      // An older, explicitly selected local launcher can own its own provider
      // filtering. The bundled manual profile always requires verification.
      if (!manual && (e as Wire)?.code === -32601) return
      throw e
    }
    const id = list.defaultProviderId
    const entry = list.data?.find((p: Wire) => p.id === id)
    if (typeof id !== 'string' || !id || !entry) throw Error(foreignProvider)
    if (
      manual &&
      (id !== manual.id ||
        !entry.baseUrl ||
        endpointKey(entry.baseUrl) !== endpointKey(manual.baseUrl) ||
        entry.settings?.type !== 'customGateway' ||
        entry.settings.auth?.mode !== 'environmentVariable' ||
        entry.settings.auth.envKey !== manual.envKey)
    )
      throw Error(foreignProvider)
    this.provider = id
  }
  write(msg: Wire) {
    if (this.closed || !this.child?.stdin.writable) throw new Error('Brak połączenia z CLI.')
    this.child.stdin.write(JSON.stringify(msg) + '\n')
  }
  async call(method: string, params: Wire = {}, timeout = 35000): Promise<Wire> {
    const id = this.provider
    if (!id) return this.request(method, params, timeout)
    if (method === 'thread/list') {
      const page = await this.request(method, { ...params, modelProviders: [id] }, timeout)
      return { ...page, data: (page.data || []).filter((t: Wire) => t.modelProvider === id) }
    }
    if (method === 'model/list') return this.request(method, { ...params, modelProvider: id }, timeout)
    if (method === 'thread/start' || method === 'thread/resume') {
      if (method === 'thread/resume') {
        // A resume can change providers, so validate the saved metadata first.
        const { thread } = await this.request(
          'thread/read',
          { threadId: params.threadId, includeTurns: false },
          timeout,
        )
        if (thread?.id !== params.threadId || thread.modelProvider !== id)
          throw Error('Nie znaleziono rozmowy w historii tego profilu.')
        if (this.manual)
          params = {
            ...params,
            model: this.manual.models.includes(thread.model) ? thread.model : this.manual.model,
          }
      }
      if (this.manual) {
        const model = params.model || this.manual.model
        if (!this.manual.models.includes(model)) throw Error('Wybierz model z aktywnego profilu.')
        params = { ...params, model }
      }
      const data = await this.request(method, { ...params, modelProvider: id }, timeout)
      if (data.modelProvider !== id || data.thread?.modelProvider !== id) throw Error(foreignProvider)
      if (this.manual && data.model !== params.model) throw Error('CLI nie potwierdził wybranego modelu.')
      return data
    }
    return this.request(method, params, timeout)
  }
  private request(method: string, params: Wire, timeout: number): Promise<Wire> {
    const id = ++this.serial
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('CLI nie odpowiedział na czas (' + method + ').'))
      }, timeout)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.write({ id, method, params })
      } catch (e) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(e)
      }
    })
  }
  private fail(reason: string) {
    if (this.closed) return
    this.closed = true
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error(reason))
    }
    this.pending.clear()
    this.child?.stdin.end()
    this.emit('offline', reason)
  }
  async stop() {
    const child = this.child
    this.fail('Rozłączono z CLI.')
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
    const exited = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 1800)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve(true)
      })
    })
    if (exited || child.exitCode !== null || child.signalCode !== null) return
    // EOF normally closes app-server. Reap only our own launcher tree if stuck.
    if (process.platform === 'win32') {
      const killer = spawn(
        join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, stdio: 'ignore', timeout: 3000 },
      )
      await new Promise<void>((r) => {
        killer.once('error', () => r())
        killer.once('close', () => r())
      })
    } else child.kill()
  }
}
