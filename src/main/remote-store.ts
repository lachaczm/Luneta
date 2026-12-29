import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
export type RemoteDevice = {
  id: string
  name: string
  token: string
  secret: string
  profileId: string
  approved: boolean
  expiresAt: number
  createdAt: number
}
export type LedgerItem = { digest: string; at: number; state: 'dispatching' | 'done'; response?: unknown }
export type RemoteSaved = {
  enabled: boolean
  hostId: string
  hostToken: string
  projects: Record<string, string[]>
  devices: RemoteDevice[]
  ledger: Record<string, LedgerItem>
  notifications: Record<string, { tabId: string; at: number }>
}
export type SecretStorage = {
  isEncryptionAvailable(): boolean
  encryptString(text: string): Buffer
  decryptString(bytes: Buffer): string
}
export const secretToken = () => randomBytes(32).toString('base64url')
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export class RemoteStore {
  data: RemoteSaved = {
    enabled: false,
    hostId: randomUUID(),
    hostToken: secretToken(),
    projects: {},
    devices: [],
    ledger: {},
    notifications: {},
  }
  error = ''
  private path: string
  private secrets: SecretStorage
  constructor(path: string, secrets: SecretStorage) {
    this.path = path
    this.secrets = secrets
    if (!existsSync(path)) return
    try {
      const data = JSON.parse(secrets.decryptString(readFileSync(path)))
      if (
        data?.format !== 1 ||
        !data.data ||
        typeof data.data.enabled !== 'boolean' ||
        !Array.isArray(data.data.devices) ||
        !data.data.projects ||
        !data.data.ledger ||
        !/^[a-f0-9-]{36}$/i.test(data.data.hostId) ||
        !/^[A-Za-z0-9_-]{43}$/.test(data.data.hostToken)
      )
        throw Error('Invalid remote store')
      for (const d of data.data.devices)
        if (
          !/^[a-f0-9-]{36}$/i.test(d.id) ||
          !/^[A-Za-z0-9_-]{43}$/.test(d.secret) ||
          !/^[A-Za-z0-9_-]{43}$/.test(d.token) ||
          typeof d.profileId !== 'string' ||
          typeof d.approved !== 'boolean' ||
          !Number.isSafeInteger(d.expiresAt)
        )
          throw Error('Invalid device')
      this.data = data.data
      this.data.notifications ||= {}
      // Never restore an unconfirmed QR across application launches.
      this.data.devices = this.data.devices.filter((d) => d.approved)
    } catch {
      this.error = 'Zachowano nieczytelne ustawienia dostępu zdalnego. Zapis jest wstrzymany.'
    }
  }
  save() {
    if (this.error) throw Error(this.error)
    if (!this.secrets.isEncryptionAvailable()) throw Error('Szyfrowanie Windows jest niedostępne.')
    const keep = Object.entries(this.data.ledger)
      .filter(([, v]) => v.at > Date.now() - 7 * 86400000)
      .sort((a, b) => a[1].at - b[1].at)
      .slice(-5000)
    this.data.ledger = Object.fromEntries(keep)
    this.data.notifications = Object.fromEntries(
      Object.entries(this.data.notifications)
        .filter(([, v]) => v.at > Date.now() - 7 * 86400000)
        .slice(-512),
    )
    mkdirSync(dirname(this.path), { recursive: true })
    const temp = this.path + '.tmp'
    writeFileSync(temp, this.secrets.encryptString(JSON.stringify({ format: 1, data: this.data })), {
      mode: 0o600,
    })
    renameSync(temp, this.path)
  }
  begin(deviceId: string, requestId: string, body: string): LedgerItem | undefined {
    const key = deviceId + ':' + requestId,
      prior = this.data.ledger[key],
      hash = digest(body)
    if (prior) {
      if (prior.digest !== hash) throw Error('STALE')
      return prior
    }
    this.data.ledger[key] = { at: Date.now(), digest: hash, state: 'dispatching' }
    this.save()
    return undefined
  }
  finish(deviceId: string, requestId: string, response: unknown) {
    const record = this.data.ledger[deviceId + ':' + requestId]
    if (!record) throw Error('Unknown request')
    record.state = 'done'
    record.response = response
    this.save()
  }
}
