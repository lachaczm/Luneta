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
import { lstat, open, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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
async function* chunks(request: typeof fetch, signal: AbortSignal, file?: ReleaseAsset) {
  signal.throwIfAborted()
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), file ? 45000 : 15000)
  const options: RequestInit = {
    signal: AbortSignal.any([signal, deadline.signal]),
    redirect: 'manual',
    credentials: 'omit',
    cache: 'no-store',
    headers: {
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
    if (response.status !== 200 || !response.body)
      throw new UpdateError(
        'GitHub nie udostępnił pliku (HTTP ' + response.status + '). Spróbuj ponownie później.',
      )
    const length = response.headers.get('content-length')
    if (file && length !== null && Number(length) !== file.size) throw new UpdateError(invalidFile)
    const reader = response.body.getReader()
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (file) timer.refresh()
      total += value.byteLength
      if (total > (file?.size ?? limit)) throw new UpdateError(invalidFile)
      yield value
    }
    if (file && total !== file.size) throw new UpdateError(invalidFile)
  } finally {
    clearTimeout(timer)
    deadline.abort()
  }
}

async function json(request: typeof fetch, signal: AbortSignal, file?: ReleaseAsset) {
  if (file && file.size > limit) throw new UpdateError('Historia zmian jest za duża.')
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

export class Updater {
  private options: Options
  private settings: string
  private directory: string
  private current: UpdateState
  private selected?: ReleaseAsset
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
      installed: installation(options.exe) !== 'portable',
      status: 'idle',
      history,
    }
    try {
      const saved = existsSync(this.settings) ? JSON.parse(readFileSync(this.settings, 'utf8')) : {}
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

  private save(auto: boolean, lastSeen: string) {
    const temp = this.settings + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify({ auto, lastSeen }), { flag: 'wx', flush: true })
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
      void this.action('check')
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
      (action && typeof action === 'object' && typeof action.auto === 'boolean')
    ) {
      const auto = action === 'dismiss' ? this.current.auto : action.auto
      const welcomeFrom = action === 'dismiss' ? undefined : this.current.welcomeFrom
      try {
        this.save(auto, welcomeFrom ?? version)
        if (auto !== this.current.auto) {
          this.update({ auto, welcomeFrom, error: undefined })
          this.schedule(4000)
        } else this.update({ welcomeFrom })
      } catch {
        this.update({ error: settingsError })
      }
    } else if (action === 'cancel' && this.current.status === 'downloading') {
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
      if (path && !this.stopped) return path
    }
    throw new UpdateError(this.current.error ?? 'Najpierw pobierz aktualizację.')
  }

  private begin(kind: 'check' | 'download' | 'verify') {
    const operation = (this.operation = new AbortController())
    this.pending = this.run(kind, operation.signal)
      .catch((error) => {
        if (operation.signal.aborted) this.update({ status: 'available', received: 0, speed: 0 })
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
      this.update({
        status: 'checking',
        latest: undefined,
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
      const file = (this.selected = this.current.installed ? setup : portable)
      this.update({ latest, checkedAt, size: file.size, history: [...newer, ...history] })
    }
    const file = this.selected!
    mkdirSync(this.directory, { recursive: true })
    if (!lstatSync(this.directory).isDirectory())
      throw new UpdateError('Nieprawidłowy folder aktualizacji.')
    const path = join(this.directory, file.name)
    if (kind === 'check' && !existsSync(path)) {
      this.update({ status: 'available' })
      return
    }
    if (kind === 'download') {
      const temp = join(this.directory, randomUUID() + '.part')
      this.update({ status: 'downloading', received: 0, speed: 0, error: undefined })
      const handle = await open(temp, 'wx', 0o600)
      try {
        try {
          const start = performance.now()
          let last = start,
            received = 0
          for await (const chunk of chunks(request, signal, file)) {
            await handle.writeFile(chunk)
            received += chunk.byteLength
            const now = performance.now()
            if (now - last > 200 || received === file.size) {
              last = now
              this.update({ received, speed: Math.round((1000 * received) / Math.max(1, now - start)) })
            }
          }
          await handle.sync()
        } finally {
          await handle.close()
        }
        signal.throwIfAborted()
        this.update({ status: 'verifying', speed: 0 })
        await verify(temp, file, signal)
        await rename(temp, path)
      } finally {
        await rm(temp, { force: true, maxRetries: 3 })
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
    this.update({ status: 'ready', received: file.size })
    return path
  }
}
