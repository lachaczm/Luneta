import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type {
  LocalCLI,
  Profile,
  ProfileInput,
  ProfileResult,
  ProfileState,
  ProfileAction,
} from '../profiles.ts'

export type Cipher = {
  isAsyncEncryptionAvailable(): Promise<boolean>
  encryptStringAsync(value: string): Promise<Buffer>
  decryptStringAsync(value: Buffer): Promise<{ result: string }>
}
type Stored = Profile & { key: string }
type Registry = { version: 1; active: string; list: Stored[] }
const empty = (): Registry => ({ version: 1, active: '', list: [] })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export class ProfileError extends Error {}
function invalid(message: string): never {
  throw new ProfileError(message)
}
function field(value: unknown, max: number, message: string) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    invalid(message)
  return value.trim()
}
export function endpoint(value: unknown) {
  const msg =
    'Podaj adres bazowy HTTPS bez danych logowania, parametrów i fragmentu. HTTP działa tylko lokalnie.'
  const raw = field(value, 2048, msg)
  if (!/^https?:\/\/[^/]/i.test(raw) || /[\\?#\s]/.test(raw) || raw.split('/')[2].includes('@'))
    invalid(msg)
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    invalid(msg)
  }
  if (
    u.username ||
    u.password ||
    !u.hostname ||
    u.href.length > 2048 ||
    (u.protocol !== 'https:' &&
      !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)))
  )
    invalid(msg)
  if (/\/(responses|chat\/completions|models)\/*$/i.test(u.pathname))
    invalid('Wpisz adres bazowy, bez końcówki /responses, /chat/completions ani /models.')
  return u.href.replace(/\/+$/, '')
}
const validModel = (x: unknown): x is string =>
  typeof x === 'string' && x.length > 0 && x.length <= 200 && !/[\s\x00-\x1f\x7f]/.test(x)
const containsKey = (value: string, secret: string) =>
  value === secret || (secret.length >= 8 && value.includes(secret))
function modelList(xs: unknown, secret: string) {
  if (!Array.isArray(xs)) return []
  return [...new Set(xs.filter(validModel).filter((x) => !containsKey(x, secret)))].slice(0, 200)
}
function stored(
  input: ProfileInput,
  previous?: Stored,
  operation: 'save' | 'models' | 'test' = 'save',
): Stored {
  const name = operation === 'save' ? field(input.name, 64, 'Podaj nazwę dostawcy do 64 znaków.') : 'Test'
  const id = previous?.id ?? randomUUID()
  if (input.kind === 'local') {
    if (operation !== 'save' || !['codex', 'xingchi'].includes(input.localId ?? ''))
      invalid('Wybierz dostępny profil CLI.')
    return {
      id: previous && previous.localId !== input.localId ? randomUUID() : id,
      kind: 'local',
      localId: input.localId,
      name,
      baseUrl: '',
      model: '',
      models: [],
      key: '',
    }
  }
  if (input.kind !== 'manual') invalid('Nieznany typ profilu.')
  const baseUrl = endpoint(input.baseUrl)
  const same = previous?.kind === 'manual' && baseUrl === previous.baseUrl
  const key = field(input.key || (same ? previous.key : ''), 8192, 'Wpisz klucz API dla tego adresu.')
  if (!/^[\x21-\x7e]+$/.test(key)) invalid('Klucz zawiera niedozwolone znaki lub spacje.')
  const model = operation === 'models' ? '' : field(input.model, 200, 'Wpisz nazwę modelu do 200 znaków.')
  if (operation !== 'models' && !validModel(model))
    invalid('Identyfikator modelu nie może zawierać spacji.')
  if (
    [...(operation === 'save' ? [name] : []), baseUrl, model].some((x) => containsKey(x, key)) ||
    new URL(baseUrl).pathname.split('/').includes(key)
  )
    invalid('Klucz API wpisz wyłącznie w przeznaczonym dla niego polu.')
  const models = modelList([model, ...(Array.isArray(input.models) ? input.models : [])], key)
  return { id: previous && !same ? randomUUID() : id, kind: 'manual', name, baseUrl, key, model, models }
}
function parse(raw: string): Registry {
  const parsed = JSON.parse(raw)
  if (parsed?.version !== 1 || !Array.isArray(parsed.list) || parsed.list.length > 50) throw Error()
  const ids = new Set<string>()
  const list = parsed.list.map((row: Stored) => {
    if (typeof row?.id !== 'string' || !uuid.test(row.id) || ids.has(row.id)) throw Error()
    ids.add(row.id)
    const validated = stored(row)
    return { ...validated, id: row.id }
  })
  if (list.length ? !ids.has(parsed.active) : parsed.active !== '') throw Error()
  return { version: 1, active: parsed.active, list }
}
async function probe(p: Stored, action: 'models' | 'test'): Promise<ProfileResult> {
  const catalog = action === 'models'
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 15000)
  try {
    const response = await fetch(p.baseUrl + (catalog ? '/models' : '/responses'), {
      method: catalog ? 'GET' : 'POST',
      redirect: 'error',
      signal: abort.signal,
      headers: {
        Authorization: 'Bearer ' + p.key,
        Accept: 'application/json',
        ...(catalog ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(catalog
        ? {}
        : {
            body: JSON.stringify({
              model: p.model,
              input: 'Reply OK',
              max_output_tokens: 16,
              store: false,
            }),
          }),
    })
    if (!response.ok) {
      const code = response.status
      invalid(
        'HTTP ' +
          code +
          ' — ' +
          ([401, 403].includes(code)
            ? 'sprawdź klucz i uprawnienia.'
            : code === 429
              ? 'sprawdź limity dostawcy.'
              : catalog
                ? 'nie udało się pobrać modeli. Możesz wpisać model ręcznie.'
                : 'sprawdź adres, model i obsługę Responses API.'),
      )
    }
    const reader = response.body?.getReader()
    if (!reader) invalid('Dostawca zwrócił pustą odpowiedź.')
    const chunks: Uint8Array[] = []
    let bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > 2 * 1024 * 1024) invalid('Odpowiedź przekracza 2 MiB.')
      chunks.push(value)
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (catalog) {
      const models = modelList(Array.isArray(body?.data) ? body.data.map((x: any) => x?.id) : [], p.key)
      if (!models.length) invalid('Brak dostępnych modeli na liście. Wpisz model ręcznie.')
      return { models, message: 'Pobrano modele (' + models.length + ').' }
    }
    if (body?.error || !Array.isArray(body?.output) || !['completed', 'incomplete'].includes(body.status))
      invalid('Nie otrzymano prawidłowej odpowiedzi Responses API.')
    return { message: 'Dostawca przyjął test Responses API.' }
  } catch (e) {
    if (e instanceof ProfileError) throw e
    invalid(
      abort.signal.aborted
        ? 'Upłynął czas oczekiwania na dostawcę.'
        : 'Brak poprawnej odpowiedzi. Sprawdź adres, połączenie i format API. Przekierowania są wyłączone.',
    )
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}

export class Profiles {
  private file: string
  private vault: Cipher
  private entries = empty()
  private discovery: () => LocalCLI[]
  private local: LocalCLI[] = []
  private error = ''
  constructor(root: string, cipher: Cipher, discovery: () => LocalCLI[]) {
    mkdirSync(root, { recursive: true })
    this.file = join(root, 'profiles.bin')
    this.vault = cipher
    this.discovery = discovery
  }
  scan() {
    this.local = this.discovery()
  }
  async load() {
    if (!existsSync(this.file)) return
    try {
      if (!(await this.vault.isAsyncEncryptionAvailable())) throw Error()
      const { result } = await this.vault.decryptStringAsync(readFileSync(this.file))
      this.entries = parse(result)
      this.error = ''
    } catch {
      this.entries = empty()
      this.error =
        'Nie można odczytać profili. Zachowano plik profiles.bin. Sprawdź konto Windows i dostęp do folderu Luneta-2.1.'
    }
  }
  get state(): ProfileState {
    const { active, list } = this.entries
    return {
      active,
      list: list.map(({ key, ...info }) => ({ ...info, models: [...info.models] })),
      local: this.local.map((x) => ({ ...x })),
      error: this.error,
    }
  }
  get current() {
    return this.entries.list.find((x) => x.id === this.entries.active)
  }
  private find(id: string) {
    return this.entries.list.find((x) => x.id === id) ?? invalid('Ten profil nie istnieje.')
  }
  private prepare(input: ProfileInput, action: 'save' | 'models' | 'test') {
    if (!input) invalid('Uzupełnij dane profilu.')
    const p = stored(input, input.id ? this.find(input.id) : undefined, action)
    if (p.kind === 'local' && !this.discovery().some((x) => x.id === p.localId))
      invalid('Profil CLI jest niedostępny. Odśwież listę.')
    return p
  }
  async probe(input: ProfileInput, action: 'models' | 'test') {
    return probe(this.prepare(input, action), action)
  }
  async update(request: ProfileAction) {
    if (this.error) invalid(this.error)
    let { active, list } = this.entries
    switch (request.action) {
      case 'save': {
        const p = this.prepare(request.input, 'save')
        list = [...list.filter((x) => x.id !== p.id), p]
        if (list.length > 50) invalid('Można zapisać do 50 profili.')
        active = p.id
        break
      }
      case 'switch':
        active = this.find(request.id).id
        break
      case 'delete': {
        const { id } = this.find(request.id)
        list = list.filter((p) => p.id !== id)
        if (active === id) active = list[0]?.id ?? ''
        break
      }
      default:
        invalid('Nieznana operacja na profilach.')
    }
    const next: Registry = { version: 1, active, list }
    try {
      if (!(await this.vault.isAsyncEncryptionAvailable())) throw Error()
      const data = await this.vault.encryptStringAsync(JSON.stringify(next))
      writeFileSync(this.file + '.tmp', data, { flush: true })
      renameSync(this.file + '.tmp', this.file)
    } catch {
      invalid('Nie udało się zaszyfrować lub zapisać profili. Poprzednie ustawienia zachowano.')
    }
    this.entries = next
  }
}
