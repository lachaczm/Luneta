import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  closeSync,
  writeSync,
  fsyncSync,
  readFileSync,
  renameSync,
  readdirSync,
  rmSync,
  realpathSync,
} from 'node:fs'
import { join, relative, isAbsolute } from 'node:path'
import { remoteAttachmentLimits as limits, type RemoteAttachment } from '../remote-protocol.ts'
import type { SecretStorage } from './remote-store.ts'
import type { Attachments } from './attachments.ts'
import type { Attachment } from '../shared.ts'

export type UploadScope = {
  deviceId: string
  profileId: string
  tabId: string
  project: string
  thread: string
}
type Upload = RemoteAttachment &
  UploadScope & { format: 1; sha256: string; chunks: number[]; released?: boolean }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const publicUpload = ({
  id,
  name,
  mime,
  kind,
  size,
  received,
  state,
  expiresAt,
  requestId,
}: Upload): RemoteAttachment => ({
  id,
  name,
  mime,
  kind,
  size,
  received,
  state,
  expiresAt,
  ...(requestId ? { requestId } : {}),
})
const matches = (u: Upload, s: UploadScope) =>
  u.deviceId === s.deviceId &&
  u.profileId === s.profileId &&
  u.tabId === s.tabId &&
  u.project === s.project &&
  u.thread === s.thread
export function uploadName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.length ||
    value.length > 160 ||
    /[\x00-\x1f\x7f-\x9f<>:"/\\|?*]/.test(value) ||
    /[. ]$/.test(value) ||
    /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(?:[.]|$)/i.test(value) ||
    value === '.' ||
    value === '..'
  )
    throw Error('BAD_REQUEST')
  return value
}
const imageMime = (b: Buffer) => {
  const tag = b.subarray(0, 12).toString('hex')
  return tag.startsWith('89504e470d0a1a0a')
    ? 'image/png'
    : tag.startsWith('ffd8ff')
      ? 'image/jpeg'
      : /^52494646.{8}57454250/.test(tag)
        ? 'image/webp'
        : ''
}

/** Private staging only. Project files are created solely by materialize at send time. */
export class RemoteUploads {
  private root: string
  private storage: SecretStorage
  private now: () => number
  constructor(root: string, storage: SecretStorage, now = () => Date.now()) {
    this.root = root
    this.storage = storage
    this.now = now
  }
  private directory(id: string) {
    if (!uuid.test(id)) throw Error('BAD_REQUEST')
    return join(this.root, id.toLowerCase())
  }
  private checkDirectory(path: string) {
    if (lstatSync(path).isSymbolicLink() || !lstatSync(path).isDirectory()) throw Error('STALE')
  }
  private load(id: string): Upload | undefined {
    if (!this.storage.isEncryptionAvailable()) throw Error('OFFLINE')
    const dir = this.directory(id)
    if (!existsSync(dir)) return
    this.checkDirectory(this.root)
    this.checkDirectory(dir)
    const file = join(dir, 'meta.bin')
    if (!existsSync(file)) {
      // A begin that crashed before committing metadata was never acknowledged.
      // Discard only its empty directory or known atomic metadata temporaries;
      // unexplained files remain preserved and fail closed.
      if (
        readdirSync(dir).some(
          (name) =>
            !name.startsWith('meta.bin.') || !name.endsWith('.tmp') || !uuid.test(name.slice(9, -4)),
        )
      )
        throw Error('STALE')
      this.remove(id)
      return
    }
    if (lstatSync(file).isSymbolicLink()) throw Error('STALE')
    const u = JSON.parse(this.storage.decryptString(readFileSync(file))) as Upload
    if (
      !u ||
      u.format !== 1 ||
      u.id !== id.toLowerCase() ||
      !Array.isArray(u.chunks) ||
      u.chunks.length > limits.maxChunks ||
      !['uploading', 'ready', 'submitted'].includes(u.state) ||
      typeof u.deviceId !== 'string' ||
      typeof u.profileId !== 'string' ||
      typeof u.tabId !== 'string' ||
      typeof u.thread !== 'string' ||
      typeof u.project !== 'string' ||
      typeof u.mime !== 'string' ||
      u.mime.length > 120 ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(u.mime) ||
      u.kind !== (u.mime.startsWith('image/') ? 'image' : 'file') ||
      (u.kind === 'image' &&
        (!(limits.imageMimeTypes as readonly string[]).includes(u.mime) ||
          u.size > limits.maxImageBytes)) ||
      !Number.isSafeInteger(u.size) ||
      u.size < 1 ||
      u.size > limits.maxFileBytes ||
      !Number.isSafeInteger(u.received) ||
      u.received < 0 ||
      u.received > u.size ||
      (u.state !== 'uploading' && u.received !== u.size) ||
      (u.state === 'submitted' && (typeof u.requestId !== 'string' || !uuid.test(u.requestId))) ||
      (u.released !== undefined &&
        (typeof u.released !== 'boolean' || (u.released && u.state !== 'submitted'))) ||
      !Number.isSafeInteger(u.expiresAt) ||
      !/^[a-f0-9]{64}$/.test(u.sha256) ||
      u.chunks.some((n) => !Number.isSafeInteger(n) || n < 1 || n > limits.chunkBytes) ||
      (!u.released && u.chunks.reduce((a, b) => a + b, 0) !== u.received)
    )
      throw Error('STALE')
    uploadName(u.name)
    return u
  }
  private atomic(file: string, bytes: Buffer) {
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      const fd = openSync(temp, 'wx', 0o600)
      try {
        let offset = 0
        while (offset < bytes.length) {
          const n = writeSync(fd, bytes, offset, bytes.length - offset)
          if (!n) throw Error('OFFLINE')
          offset += n
        }
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      for (let attempt = 0; ; attempt++) {
        try {
          renameSync(temp, file)
          break
        } catch (error) {
          // Windows scanners can briefly hold the destination after a read. Keep
          // the last committed metadata intact while retrying the atomic rename.
          if (
            process.platform !== 'win32' ||
            attempt >= 4 ||
            !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code || '')
          )
            throw error
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (attempt + 1))
        }
      }
    } finally {
      rmSync(temp, { force: true })
    }
  }
  private save(u: Upload) {
    if (!this.storage.isEncryptionAvailable()) throw Error('OFFLINE')
    const dir = this.directory(u.id)
    mkdirSync(this.root, { recursive: true })
    this.checkDirectory(this.root)
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
    this.checkDirectory(dir)
    this.atomic(join(dir, 'meta.bin'), this.storage.encryptString(JSON.stringify(u)))
  }
  private all(strict = true): Upload[] {
    if (!existsSync(this.root)) return []
    this.checkDirectory(this.root)
    return readdirSync(this.root)
      .filter((id) => uuid.test(id))
      .flatMap((id) => {
        try {
          const u = this.load(id)
          return u ? [u] : []
        } catch {
          if (strict) throw Error('BUSY')
          return []
        } // Preserve unreadable records; fail closed for quota admission.
      })
  }
  expire() {
    for (const u of this.all(false)) if (u.expiresAt <= this.now()) this.remove(u.id)
  }
  revoke(deviceId: string) {
    for (const u of this.all(false)) if (u.deviceId === deviceId) this.remove(u.id)
  }
  private remove(id: string) {
    const dir = this.directory(id)
    if (existsSync(dir)) {
      this.checkDirectory(this.root)
      this.checkDirectory(dir)
      rmSync(dir, { recursive: true, force: true })
    }
  }
  private get(s: UploadScope, id: string) {
    const u = this.load(id)
    if (!u || !matches(u, s)) throw Error('STALE')
    if (u.expiresAt <= this.now()) {
      this.remove(id)
      throw Error('STALE')
    }
    return u
  }
  status(s: UploadScope, id: string) {
    return publicUpload(this.get(s, id))
  }
  begin(s: UploadScope, p: Record<string, unknown>) {
    const id = typeof p.uploadId === 'string' ? p.uploadId.toLowerCase() : ''
    this.directory(id)
    const name = uploadName(p.name),
      mime = p.mime,
      size = p.size,
      sha256 = p.sha256
    if (
      typeof mime !== 'string' ||
      mime.length > 120 ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mime) ||
      typeof sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sha256) ||
      typeof size !== 'number' ||
      !Number.isSafeInteger(size) ||
      size < 1
    )
      throw Error('BAD_REQUEST')
    const image = mime.startsWith('image/')
    if (
      (image && !(limits.imageMimeTypes as readonly string[]).includes(mime)) ||
      size > (image ? limits.maxImageBytes : limits.maxFileBytes)
    )
      throw Error('BAD_REQUEST')
    this.expire()
    const previous = this.load(id)
    if (previous) {
      if (
        !matches(previous, s) ||
        previous.name !== name ||
        previous.mime !== mime ||
        previous.size !== size ||
        previous.sha256 !== sha256
      )
        throw Error('STALE')
      return publicUpload(previous)
    }
    const active = this.all().filter((u) => !u.released),
      device = active.filter((u) => u.deviceId === s.deviceId)
    if (
      active.length >= limits.hostUploads ||
      device.length >= limits.deviceUploads ||
      active.reduce((n, u) => n + u.size, size) > limits.hostBytes ||
      device.reduce((n, u) => n + u.size, size) > limits.deviceBytes
    )
      throw Error('BUSY')
    const u: Upload = {
      ...s,
      format: 1,
      id,
      name,
      mime,
      size,
      sha256,
      kind: image ? 'image' : 'file',
      received: 0,
      state: 'uploading',
      expiresAt: this.now() + limits.ttlMs,
      chunks: [],
    }
    this.save(u)
    return publicUpload(u)
  }
  private chunkBytes(u: Upload, offset: number) {
    const file = join(this.directory(u.id), offset + '.bin')
    if (lstatSync(file).isSymbolicLink()) throw Error('STALE')
    return Buffer.from(this.storage.decryptString(readFileSync(file)), 'base64')
  }
  chunk(s: UploadScope, id: string, offset: unknown, data: unknown) {
    const u = this.get(s, id)
    if (
      typeof offset !== 'number' ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      typeof data !== 'string' ||
      !data.length ||
      data.length > Math.ceil(limits.chunkBytes / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)
    )
      throw Error('BAD_REQUEST')
    const bytes = Buffer.from(data, 'base64')
    if (
      bytes.toString('base64') !== data ||
      !bytes.length ||
      bytes.length > limits.chunkBytes ||
      offset + bytes.length > u.size
    )
      throw Error('BAD_REQUEST')
    if (u.state === 'submitted') throw Error('STALE')
    if (offset < u.received) {
      let at = 0
      for (const length of u.chunks) {
        if (at === offset && length === bytes.length && this.chunkBytes(u, offset).equals(bytes))
          return publicUpload(u)
        at += length
      }
      throw Error('STALE')
    }
    if (u.state !== 'uploading' || offset !== u.received) throw Error('STALE')
    if (u.chunks.length >= limits.maxChunks) throw Error('BAD_REQUEST')
    const file = join(this.directory(id), offset + '.bin')
    // A crash may leave a committed chunk without committed metadata. It was never
    // acknowledged, so replace it atomically before advancing the durable offset.
    this.atomic(file, this.storage.encryptString(data))
    u.received += bytes.length
    u.chunks.push(bytes.length)
    this.save(u)
    return publicUpload(u)
  }
  private bytes(u: Upload) {
    let offset = 0
    const parts = u.chunks.map((length) => {
      const b = this.chunkBytes(u, offset)
      offset += length
      if (b.length !== length) throw Error('STALE')
      return b
    })
    const bytes = Buffer.concat(parts)
    if (
      bytes.length !== u.size ||
      hash(bytes) !== u.sha256 ||
      (u.kind === 'image' && imageMime(bytes) !== u.mime)
    )
      throw Error('BAD_REQUEST')
    return bytes
  }
  finish(s: UploadScope, id: string) {
    const u = this.get(s, id)
    if (u.state !== 'uploading') return publicUpload(u)
    if (u.received !== u.size) throw Error('STALE')
    this.bytes(u)
    u.state = 'ready'
    this.save(u)
    return publicUpload(u)
  }
  cancel(s: UploadScope, id: string) {
    const u = this.load(id)
    if (u) {
      if (!matches(u, s) || u.state === 'submitted') throw Error('STALE')
      this.remove(id)
    }
    return { cancelled: true }
  }
  ready(s: UploadScope, ids: unknown): RemoteAttachment[] {
    if (ids === undefined) return []
    if (
      !Array.isArray(ids) ||
      ids.length > limits.maxAttachments ||
      ids.some((id) => typeof id !== 'string') ||
      new Set(ids.map((id) => id.toLowerCase())).size !== ids.length
    )
      throw Error('BAD_REQUEST')
    const uploads = ids.map((id) => this.get(s, id))
    if (uploads.some((u) => u.state !== 'ready')) throw Error('STALE')
    if (uploads.reduce((n, u) => n + u.size, 0) > limits.maxMessageBytes) throw Error('BAD_REQUEST')
    return uploads.map(publicUpload)
  }
  materialize(s: UploadScope, ids: string[], requestId: string, assets: Attachments): Attachment[] {
    this.ready(s, ids)
    const uploads = ids.map((id) => this.get(s, id)),
      result: Attachment[] = []
    // Verify every file before creating any project material or marking submission.
    const files = uploads.map((u) => ({ u, bytes: this.bytes(u) }))
    for (const { u, bytes } of files) {
      let dir = realpathSync(s.project)
      for (const part of ['.luneta', 'attachments', u.id]) {
        dir = join(dir, part)
        if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
        this.checkDirectory(dir)
      }
      const file = join(dir, u.name),
        rel = relative(realpathSync(s.project), file)
      if (isAbsolute(rel) || rel.startsWith('..')) throw Error('STALE')
      if (existsSync(file)) {
        if (
          lstatSync(file).isSymbolicLink() ||
          !lstatSync(file).isFile() ||
          hash(readFileSync(file)) !== u.sha256
        )
          throw Error('STALE')
      } else {
        const fd = openSync(
          file,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0),
          0o600,
        )
        try {
          let offset = 0
          while (offset < bytes.length) {
            const n = writeSync(fd, bytes, offset, bytes.length - offset)
            if (!n) throw Error('OFFLINE')
            offset += n
          }
          fsyncSync(fd)
        } finally {
          closeSync(fd)
        }
      }
      result.push(
        u.kind === 'image'
          ? assets.image(s.tabId, u.name, bytes, 'data:' + u.mime + ';base64,' + bytes.toString('base64'))
          : assets.importedFile(s.tabId, s.project, rel, u.name),
      )
    }
    for (const u of uploads) {
      u.state = 'submitted'
      u.requestId = requestId
      this.save(u)
    }
    return result
  }
  verifySubmitted(s: UploadScope, ids: string[], requestId: string) {
    for (const id of ids) {
      const u = this.get(s, id)
      if (u.state !== 'submitted' || u.requestId !== requestId) throw Error('STALE')
      let dir = realpathSync(s.project)
      for (const part of ['.luneta', 'attachments', u.id]) {
        dir = join(dir, part)
        this.checkDirectory(dir)
      }
      const file = join(dir, u.name)
      if (
        lstatSync(file).isSymbolicLink() ||
        !lstatSync(file).isFile() ||
        hash(readFileSync(file)) !== u.sha256
      )
        throw Error('STALE')
    }
  }
  settle(s: UploadScope, ids: string[]) {
    for (const id of ids) {
      const u = this.get(s, id)
      if (u.state !== 'submitted') throw Error('STALE')
      u.released = true
      this.save(u)
      for (const file of readdirSync(this.directory(id)))
        if (file !== 'meta.bin') rmSync(join(this.directory(id), file), { force: true })
    }
  }
}
