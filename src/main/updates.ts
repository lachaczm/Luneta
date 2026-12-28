import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { lstat, open, rename, rm, statfs } from 'node:fs/promises'
import { Worker } from 'node:worker_threads'
import { verifyManifest, manifestLimit, type OtaManifest, type DeltaPlan } from './ota.ts'
import { dirname, join, resolve } from 'node:path'
import changelog from '../../changelog.json' with { type: 'json' }
import { version } from '../shared.ts'
import {
  compareVersions,
  releaseAsset,
  stableVersion,
  validateHistory,
  type ReleaseAsset,
  type UpdateAction,
  type UpdateState,
} from '../updates.ts'

const history = validateHistory(changelog, version)
const latestRelease = 'https://api.github.com/repos/lachaczm/Luneta/releases/latest'
const githubHosts = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
])
const limit = 1024 * 1024
const day = 24 * 60 * 60 * 1000
const invalidFile = 'Rozmiar lub suma SHA-256 pliku nie zgadza się z wydaniem na GitHubie.'
const settingsError = 'Nie udało się zapisać ustawień aktualizacji.'
class UpdateError extends Error {}

type Options = {
  root: string
  exe: string
  hasProfiles: boolean
  notify: (state: UpdateState) => void
  request?: typeof fetch
  publicKey?: string
}

export function installation(exe: string) {
  try {
    const marker = readFileSync(join(dirname(exe), '.luneta-universal'), 'utf8')
    if (marker === 'Luneta Universal installed') return 'installed'
    if (marker === 'Luneta Universal isolated') return 'isolated'
  } catch {
    /* The portable ZIP has no marker. */
  }
  return 'portable'
}

// Only the canonical API URL and releaseAsset() results can reach this function.
async function* chunks(
  request: typeof fetch,
  signal: AbortSignal,
  file?: ReleaseAsset,
  range?: [number, number],
) {
  signal.throwIfAborted()
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), file ? 45000 : 15000)
  const options: RequestInit = {
    signal: AbortSignal.any([signal, deadline.signal]),
    redirect: 'manual',
    credentials: 'omit',
    cache: 'no-store',
    headers: {
      ...(range ? { Range: 'bytes=' + range[0] + '-' + (range[1] - 1) } : {}),
      'User-Agent': 'Luneta',
      'Accept-Encoding': 'identity',
      Accept: file ? 'application/octet-stream' : 'application/vnd.github+json',
    },
  }
  try {
    let response = await request(file?.url ?? latestRelease, options)
    if (file && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      const target = new URL(response.headers.get('location') ?? '')
      if (
        target.protocol !== 'https:' ||
        target.port ||
        target.username ||
        target.password ||
        target.hash ||
        !githubHosts.has(target.hostname)
      )
        throw new UpdateError('GitHub przekierował pobieranie poza dozwolony serwer.')
      response = await request(target.href, options)
    }
    const expected = range ? range[1] - range[0] : file?.size
    if (
      range &&
      (response.status !== 206 ||
        response.headers.get('content-range') !==
          'bytes ' + range[0] + '-' + (range[1] - 1) + '/' + file!.size ||
        ![null, 'identity'].includes(response.headers.get('content-encoding')))
    ) {
      await response.body?.cancel()
      throw new UpdateError(invalidFile)
    }
    if (response.status !== (range ? 206 : 200) || !response.body)
      throw new UpdateError(
        'GitHub nie udostępnił pliku (HTTP ' + response.status + '). Spróbuj ponownie później.',
      )
    const length = response.headers.get('content-length')
    if (file && length !== null && Number(length) !== expected) throw new UpdateError(invalidFile)
    const reader = response.body.getReader()
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (file) timer.refresh()
      total += value.byteLength
      if (total > (expected ?? limit)) throw new UpdateError(invalidFile)
      yield value
    }
    if (file && total !== expected) throw new UpdateError(invalidFile)
  } finally {
    clearTimeout(timer)
    deadline.abort()
  }
}

async function json(request: typeof fetch, signal: AbortSignal, file?: ReleaseAsset, max = limit) {
  if (file && file.size > max) throw new UpdateError('Historia zmian jest za duża.')
  const data = []
  for await (const chunk of chunks(request, signal, file)) data.push(chunk)
  const bytes = Buffer.concat(data)
  if (file && 'sha256:' + createHash('sha256').update(bytes).digest('hex') !== file.digest)
    throw new UpdateError(invalidFile)
  return JSON.parse(bytes.toString('utf8')) as unknown
}

async function verify(path: string, file: ReleaseAsset, signal: AbortSignal) {
  const info = await lstat(path)
  if (!info.isFile() || info.size !== file.size) throw new UpdateError(invalidFile)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk)
  if ('sha256:' + hash.digest('hex') !== file.digest) throw new UpdateError(invalidFile)
}

const signatureError = 'Nie można potwierdzić podpisu OTA. Aktualizacja została zablokowana.'
const rangeError = 'Nie udało się odtworzyć aktualizacji. Możesz pobrać pełny instalator.'
const spaceError = 'Za mało miejsca na dysku. Zwolnij miejsce i spróbuj ponownie.'
const autoLimit = 20_000_000

type Delta = { base: string; target: OtaManifest; plan: DeltaPlan; metadata: number }
function otaJob<T>(
  signal: AbortSignal,
  data: { base: string; target: OtaManifest; plan?: DeltaPlan; patch?: string; temp?: string },
): Promise<T> {
  signal.throwIfAborted()
  // The worker is bundled with the main process inside the integrity-checked ASAR.
  const worker =
    typeof __dirname === 'string'
      ? new Worker(readFileSync(join(__dirname, 'ota-worker.cjs'), 'utf8'), {
          eval: true,
          workerData: data,
        })
      : new Worker(resolve('src/main/ota-worker.ts'), { workerData: data })
  return new Promise<T>((finish, fail) => {
    const abort = () => {
      void worker.terminate()
    }
    signal.addEventListener('abort', abort, { once: true })
    let completed = false,
      value: T
    worker.once('message', (result) => {
      completed = true
      value = result
    })
    worker.once('error', () => {
      completed = false
    })
    worker.once('exit', (code) => {
      signal.removeEventListener('abort', abort)
      if (code === 0 && completed && !signal.aborted) finish(value)
      else fail(Error('OTA worker failed'))
    })
  })
}
async function ensureSpace(folder: string, bytes: number) {
  const disk = await statfs(folder)
  if (disk.bavail * disk.bsize < bytes + 32 * 1024 * 1024) throw new UpdateError(spaceError)
}

export class Updater {
  private options: Options
  private settings: string
  private directory: string
  private current: UpdateState
  private selected?: ReleaseAsset
  private delta?: Delta
  private skipped?: string
  private background = false
  private timer?: NodeJS.Timeout
  private operation?: AbortController
  private pending?: Promise<string | undefined>
  private stopped = false

  constructor(options: Options) {
    this.options = options
    this.settings = join(options.root, 'updates.json')
    this.directory = join(options.root, 'updates')
    this.current = {
      auto: true,
      autoDownload: true,
      installed: installation(options.exe) !== 'portable',
      status: 'idle',
      history,
    }
    try {
      const saved = existsSync(this.settings) ? JSON.parse(readFileSync(this.settings, 'utf8')) : {}
      if (typeof saved.autoDownload === 'boolean') this.current.autoDownload = saved.autoDownload
      if (typeof saved.skipped === 'string') this.skipped = saved.skipped
      if (typeof saved.auto === 'boolean') this.current.auto = saved.auto
      // 2.1.0 was the first Universal release, before the lastSeen setting existed.
      const from = saved.lastSeen ?? '2.1.0'
      const upgraded = compareVersions(from, version) < 0
      if (options.hasProfiles && upgraded) this.current.welcomeFrom = from
      else if (!saved.lastSeen || upgraded) this.save(this.current.auto, version)
    } catch {
      this.current.auto = false
      this.current.error = settingsError
    }
  }

  private save(auto: boolean, lastSeen: string, autoDownload = this.current.autoDownload) {
    const temp = this.settings + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify({ auto, lastSeen, autoDownload, skipped: this.skipped }), {
        flag: 'wx',
        flush: true,
      })
      renameSync(temp, this.settings)
    } finally {
      rmSync(temp, { force: true })
    }
  }

  state() {
    return { ...this.current }
  }

  private update(change: Partial<UpdateState>) {
    this.current = { ...this.current, ...change }
    if (!this.stopped) this.options.notify(this.state())
  }

  private schedule(delay: number) {
    clearTimeout(this.timer)
    if (!this.current.auto || this.stopped) return
    this.timer = setTimeout(() => {
      this.schedule(day)
      if (!this.operation && this.current.status !== 'ready') void this.begin('check', true)
    }, delay)
  }

  start() {
    try {
      if (lstatSync(this.directory).isDirectory()) {
        for (const entry of readdirSync(this.directory, { withFileTypes: true })) {
          if (!entry.isFile()) continue
          const old = /^Luneta-(\d+\.\d+\.\d+)-Setup\.exe$/.exec(entry.name)
          if (/^[\da-f-]{36}\.part$/.test(entry.name) || (old && compareVersions(old[1], version) <= 0))
            rmSync(join(this.directory, entry.name))
        }
      }
    } catch {
      /* No cache on first launch. A locked installer can wait until next launch. */
    }
    this.schedule(4000)
  }

  async stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.operation?.abort()
    await this.pending
  }

  async action(action: UpdateAction) {
    if (this.stopped) return this.state()
    if (
      action === 'dismiss' ||
      (action &&
        typeof action === 'object' &&
        (('auto' in action && typeof action.auto === 'boolean') ||
          ('autoDownload' in action && typeof action.autoDownload === 'boolean')))
    ) {
      const auto = action !== 'dismiss' && 'auto' in action ? action.auto : this.current.auto
      const autoDownload =
        action !== 'dismiss' && 'autoDownload' in action ? action.autoDownload : this.current.autoDownload
      const welcomeFrom = action === 'dismiss' ? undefined : this.current.welcomeFrom
      try {
        this.save(auto, welcomeFrom ?? version, autoDownload)
        if (this.background && (!auto || !autoDownload) && this.delta) this.operation?.abort()
        if (autoDownload !== this.current.autoDownload) this.update({ autoDownload, error: undefined })
        if (auto !== this.current.auto) {
          this.update({ auto, welcomeFrom, error: undefined })
          this.schedule(4000)
        } else this.update({ welcomeFrom })
      } catch {
        this.update({ error: settingsError })
      }
    } else if (action === 'cancel' && ['downloading', 'preparing'].includes(this.current.status)) {
      this.skipped = this.current.latest
      try {
        this.save(this.current.auto, this.current.welcomeFrom ?? version)
      } catch {
        this.update({ error: settingsError })
      }
      this.operation?.abort()
      await this.pending
    } else if (
      !this.operation &&
      (action === 'check' ||
        (action === 'download' && this.selected && ['available', 'error'].includes(this.current.status)))
    ) {
      await this.begin(action)
    }
    return this.state()
  }

  async verifiedPath(): Promise<string> {
    if (!this.stopped && !this.operation && this.current.status === 'ready' && this.selected) {
      const path = await this.begin('verify')
      if (path && this.current.installed)
        await ensureSpace(dirname(this.options.exe), this.selected.size * 4)
      if (path && !this.stopped) return path
    }
    throw new UpdateError(this.current.error ?? 'Najpierw pobierz aktualizację.')
  }

  private begin(kind: 'check' | 'download' | 'verify', background = false) {
    this.background = background
    const operation = (this.operation = new AbortController())
    this.pending = this.run(kind, operation.signal)
      .catch((error) => {
        if (operation.signal.aborted)
          this.update({ status: this.selected ? 'available' : 'idle', received: 0, speed: 0 })
        else
          this.update({
            status: 'error',
            received: 0,
            speed: 0,
            error:
              error instanceof UpdateError
                ? error.message
                : kind === 'check'
                  ? 'Nie udało się sprawdzić wydania. Sprawdź połączenie z GitHubem i spróbuj ponownie.'
                  : 'Nie udało się pobrać lub odczytać pliku. Sprawdź połączenie i miejsce na dysku.',
          })
        return undefined
      })
      .finally(() => {
        this.operation = undefined
        this.pending = undefined
      })
    return this.pending
  }

  private async run(kind: 'check' | 'download' | 'verify', signal: AbortSignal) {
    const request = this.options.request ?? fetch
    if (kind === 'check') {
      this.selected = undefined
      this.delta = undefined
      this.update({
        status: 'checking',
        latest: undefined,
        method: undefined,
        fullSize: undefined,
        size: undefined,
        error: undefined,
        received: 0,
        speed: 0,
      })
      const release = await json(request, signal)
      const latest = stableVersion(release)
      const checkedAt = Date.now()
      if (compareVersions(latest, version) <= 0) {
        this.update({ status: 'current', checkedAt, history })
        return
      }
      const name = 'Luneta-' + latest + '-'
      const setup = releaseAsset(release, latest, name + 'Setup.exe')
      const portable = releaseAsset(release, latest, name + 'Portable.zip')
      releaseAsset(release, latest, 'SHA256SUMS.txt')
      const notes = await json(request, signal, releaseAsset(release, latest, 'changelog.json'))
      const newer = validateHistory(notes, latest).filter(
        (entry) => compareVersions(entry.version, version) > 0,
      )
      const file = this.current.installed ? setup : portable
      if (this.current.installed) {
        let target: OtaManifest, metadata: number
        try {
          const map = releaseAsset(release, latest, name + 'OTA.json')
          metadata = map.size
          const envelope = await json(request, signal, map, manifestLimit)
          target = verifyManifest(envelope, setup, latest, this.options.publicKey)
        } catch {
          throw new UpdateError(signatureError)
        }
        const base = join(dirname(this.options.exe), '.ota', 'base.bin')
        if (existsSync(base)) {
          this.update({ status: 'preparing', latest })
          try {
            const plan = await otaJob<DeltaPlan>(signal, { base, target })
            if (plan.size + metadata < file.size && plan.ranges.length <= 96)
              this.delta = { base, target, plan, metadata }
          } catch {
            signal.throwIfAborted()
          } // Missing or unreadable cache can use a signed full update.
        }
      }
      this.selected = file
      this.update({
        latest,
        checkedAt,
        size: this.delta ? this.delta.metadata + this.delta.plan.size : file.size,
        fullSize: file.size,
        method: this.delta ? 'delta' : this.current.installed ? 'full' : 'portable',
        history: [...newer, ...history],
      })
    }
    const file = this.selected!
    mkdirSync(this.directory, { recursive: true })
    if (!lstatSync(this.directory).isDirectory())
      throw new UpdateError('Nieprawidłowy folder aktualizacji.')
    const path = join(this.directory, file.name)
    const delta = this.delta
    if (kind === 'check' && !existsSync(path)) {
      if (
        !this.background ||
        !this.current.auto ||
        !this.current.autoDownload ||
        this.skipped === this.current.latest ||
        !delta ||
        this.current.size! > autoLimit
      ) {
        this.update({ status: 'available' })
        return
      }
      kind = 'download'
    }
    if (kind === 'download') {
      const temp = join(this.directory, randomUUID() + '.part')
      const patch = delta ? join(this.directory, randomUUID() + '.part') : temp
      await ensureSpace(this.directory, file.size + (delta?.plan.size ?? 0))
      signal.throwIfAborted()
      this.update({ status: 'downloading', received: delta?.metadata ?? 0, speed: 0, error: undefined })
      const handle = await open(patch, 'wx', 0o600)
      try {
        try {
          const start = performance.now()
          let last = start,
            received = 0
          for (const range of delta?.plan.ranges ?? [undefined]) {
            for await (const chunk of chunks(request, signal, file, range)) {
              await handle.writeFile(chunk)
              received += chunk.byteLength
              const now = performance.now()
              if (now - last > 200 || received === (delta?.plan.size ?? file.size)) {
                last = now
                this.update({
                  received: received + (delta?.metadata ?? 0),
                  speed: Math.round((1000 * received) / Math.max(1, now - start)),
                })
              }
            }
          }
          await handle.sync()
        } finally {
          await handle.close()
        }
        signal.throwIfAborted()
        if (delta) {
          this.update({ status: 'preparing', speed: 0 })
          await otaJob(signal, { ...delta, patch, temp })
        }
        signal.throwIfAborted()
        this.update({ status: 'verifying', speed: 0 })
        await verify(temp, file, signal)
        signal.throwIfAborted()
        await rename(temp, path)
      } catch (error) {
        if (!delta || signal.aborted) throw error
        // No automatic retry as a full download, including when Range was ignored.
        this.delta = undefined
        this.update({ size: file.size, method: 'full' })
        throw new UpdateError(rangeError)
      } finally {
        await rm(temp, { force: true, maxRetries: 3 })
        if (delta) await rm(patch, { force: true, maxRetries: 3 })
      }
    } else {
      this.update({ status: 'verifying', error: undefined })
      try {
        await verify(path, file, signal)
      } catch (error) {
        if (!signal.aborted) await rm(path, { force: true })
        throw error
      }
    }
    this.update({ status: 'ready', received: this.current.size })
    return path
  }
}
