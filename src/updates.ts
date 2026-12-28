import type { Language } from './i18n.ts'
export type ReleaseText = {
  name: string
  added: string[]
  fixed: string[]
  removed: string[]
}
export type ReleaseNotes = ReleaseText & {
  version: string
  date: string
  translations?: Record<'en' | 'ru', ReleaseText>
}
export function localizedNotes(entry: ReleaseNotes, language: Language): ReleaseNotes {
  if (language === 'pl' || !entry.translations) return entry
  return { ...entry, ...entry.translations[language] }
}
export type UpdateState = {
  auto: boolean
  installed: boolean
  autoDownload: boolean
  method?: 'delta' | 'full' | 'portable'
  fullSize?: number
  status:
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'preparing'
    | 'downloading'
    | 'verifying'
    | 'ready'
    | 'installing'
    | 'error'
  checkedAt?: number
  latest?: string
  size?: number
  received?: number
  speed?: number
  error?: string
  history: ReleaseNotes[]
  welcomeFrom?: string
}
export type UpdateAction =
  | 'read'
  | 'check'
  | 'download'
  | 'cancel'
  | 'show'
  | 'install'
  | 'dismiss'
  | { auto: boolean }
  | { autoDownload: boolean }

// Stable Windows releases use three decimal components of the PE file version.
function parts(value: string) {
  if (typeof value !== 'string' || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value))
    throw Error('Nieprawidłowa wersja.')
  const numbers = value.split('.').map(Number)
  if (numbers.some((n) => n > 65535) || numbers.join('.') !== value) throw Error('Nieprawidłowa wersja.')
  return numbers
}

export function compareVersions(a: string, b: string) {
  const left = parts(a)
  const right = parts(b)
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

export function validateHistory(value: unknown, expectedVersion: string): ReleaseNotes[] {
  const invalid = () => {
    throw Error('Nieprawidłowa historia zmian.')
  }
  function label(input: unknown, max: number) {
    if (
      typeof input !== 'string' ||
      !input ||
      input !== input.trim() ||
      input.length > max ||
      /[\x00-\x1f\x7f]/.test(input)
    )
      return invalid()
    return input
  }
  function items(input: unknown) {
    if (!Array.isArray(input) || input.length > 64) return invalid()
    return input.map((item) => label(item, 700))
  }
  if (!Array.isArray(value) || !value.length || value[0]?.version !== expectedVersion) return invalid()
  parts(expectedVersion)
  return value.map((entry, i) => {
    const { version, date } = entry ?? {}
    if (i && compareVersions(value[i - 1].version, version) <= 0) return invalid()
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      return invalid()
    const { added, fixed, removed } = entry
    const notes: ReleaseNotes = {
      version,
      date,
      name: label(entry.name, 128),
      added: items(added),
      fixed: items(fixed),
      removed: items(removed),
    }
    if (!notes.added.length && !notes.fixed.length && !notes.removed.length) return invalid()
    if (entry.translations !== undefined) {
      const translated = (language: 'en' | 'ru') => {
        const copy = entry.translations?.[language]
        const result = {
          name: label(copy?.name, 128),
          added: items(copy?.added),
          fixed: items(copy?.fixed),
          removed: items(copy?.removed),
        }
        for (const k of ['added', 'fixed', 'removed'] as const)
          if (result[k].length !== notes[k].length) return invalid()
        return result
      }
      notes.translations = { en: translated('en'), ru: translated('ru') }
    }
    return notes
  })
}

export type ReleaseAsset = { name: string; size: number; url: string; digest: string }

export function stableVersion(release: unknown): string {
  const { tag_name, draft, prerelease, assets } = (release ?? {}) as Record<string, unknown>
  if (
    draft !== false ||
    prerelease !== false ||
    !Array.isArray(assets) ||
    typeof tag_name !== 'string' ||
    !tag_name.startsWith('v')
  )
    throw Error('Nieprawidłowe wydanie.')
  const version = tag_name.slice(1)
  parts(version)
  return version
}

export function releaseAsset(release: unknown, version: string, name: string): ReleaseAsset {
  if (stableVersion(release) !== version || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name))
    throw Error('Nieprawidłowe wydanie.')
  const matches = (release as { assets: Record<string, unknown>[] }).assets.filter(
    (file) => file?.name === name,
  )
  const { size, digest, state, browser_download_url } = matches[0] ?? {}
  const url = 'https://github.com/lachaczm/Luneta/releases/download/v' + version + '/' + name
  if (
    matches.length !== 1 ||
    state !== 'uploaded' ||
    browser_download_url !== url ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 2 ** 31 ||
    typeof digest !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/.test(digest)
  )
    throw Error('Brak prawidłowego pliku wydania ' + name)
  return { size, url, name, digest }
}
