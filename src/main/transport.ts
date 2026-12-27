import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import type { LocalCLI, Profile } from '../profiles.ts'
import type { Transport } from './rpc.ts'

type Options = Omit<Profile, 'id'> & { key: string; home: string; executable: string }
const isFile = (path: string) => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
const localPath = (path?: string): path is string =>
  !!path && isAbsolute(path) && !/^[\\/]{2}|[\r\n\0]/.test(path)

export function locate(env: NodeJS.ProcessEnv = process.env) {
  const local = join(env.USERPROFILE || '', 'AppData', 'Local')
  const hasProfile = (dir?: string) => localPath(dir) && isFile(join(dir, 'Codex-Xingchi', 'config.toml'))
  const target = !hasProfile(env.LOCALAPPDATA) && hasProfile(local) ? local : env.LOCALAPPDATA
  const dirs = [join(env.USERPROFILE || '', '.local', 'bin'), ...(env.PATH || env.Path || '').split(';')]
  const file = dirs
    .map((p) => p.trim().replace(/^"|"$/g, ''))
    .filter(localPath)
    .map((p) => join(p, 'codex-xingchi.cmd'))
    .find(isFile)
  if (!file) throw Error('Nie znaleziono codex-xingchi.cmd. Sprawdź instalację lokalnego launchera.')
  if (/["%\r\n\0]/.test(file)) throw Error('Nieobsługiwana ścieżka launchera.')
  return { file, target }
}

function localHome(env: NodeJS.ProcessEnv, id?: string) {
  if (id === 'codex') {
    const home = env.CODEX_HOME || join(env.USERPROFILE || '', '.codex')
    if (localPath(home) && (isFile(join(home, 'config.toml')) || isFile(join(home, 'auth.json'))))
      return home
  }
  if (id === 'xingchi') {
    const { target } = locate(env)
    if (localPath(target) && isFile(join(target, 'Codex-Xingchi', 'config.toml')))
      return join(target, 'Codex-Xingchi')
  }
  throw Error('Profil lokalnego CLI jest niedostępny. Odśwież listę profili lub skonfiguruj własne API.')
}

// Discovery only checks the presence of known files. Neither the launcher nor
// the CLI is invoked until the user explicitly selects that local profile.
export function discoverLocal(env: NodeJS.ProcessEnv = process.env): LocalCLI[] {
  const entries = [
    { id: 'codex', name: 'Codex CLI', detail: env.CODEX_HOME ? 'Profil z CODEX_HOME' : 'Profil w .codex' },
    { id: 'xingchi', name: 'Xingchi', detail: 'Lokalny launcher codex-xingchi.cmd' },
  ]
  return entries.filter(({ id }) => {
    try {
      localHome(env, id)
      return true
    } catch {
      return false
    }
  })
}

function localEnvironment(source: NodeJS.ProcessEnv, home?: string) {
  const env = { ...source }
  if (home) env.CODEX_HOME = home
  // Do not impersonate the parent desktop process or inherit a Luneta key.
  for (const name of Object.keys(env))
    if (/^(?:LUNETA_API_KEY|CODEX_WINDOWS_REGISTERED_CORE|CODEX_APP_RUNTIME_CLI_PATH)$/i.test(name))
      delete env[name]
  return env
}

function startLauncher(source: NodeJS.ProcessEnv, home?: string) {
  const { file, target } = locate(source)
  const env = localEnvironment(source, home)
  if (target) env.LOCALAPPDATA = target
  // Only a known local launcher and the fixed subcommand can reach cmd.exe.
  return spawn(
    join(env.SystemRoot || 'C:/Windows', 'System32', 'cmd.exe'),
    ['/d', '/v:off', '/s', '/c', '""' + file + '" app-server"'],
    { env, cwd: dirname(file), windowsHide: true, windowsVerbatimArguments: true, stdio: 'pipe' },
  )
}

export const launcher: Transport = { start: () => startLauncher(process.env) }

const envKey = 'LUNETA_API_KEY'
const inherited = [
  'SystemRoot',
  'SystemDrive',
  'COMSPEC',
  'WINDIR',
  'PATHEXT',
  'TEMP',
  'TMP',
  'OS',
  'USERNAME',
  'USERPROFILE',
  'USERDOMAIN',
  'HOME',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'ALLUSERSPROFILE',
  'PUBLIC',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
  'PSModulePath',
  'LANG',
  'LC_ALL',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'ALL_PROXY',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
]

// Use an allowlist for a manual profile. The parent process may itself be a
// Codex desktop shell with another provider, endpoint and authentication.
function isolatedEnvironment(source: NodeJS.ProcessEnv, home: string, key: string) {
  const env: NodeJS.ProcessEnv = { CODEX_HOME: home, [envKey]: key }
  for (const name of inherited) if (source[name]) env[name] = source[name]
  return env
}

function bundled(executable: string, home: string, args: string[], env: NodeJS.ProcessEnv, path: string) {
  if (!localPath(executable) || !isFile(executable))
    throw Error('Brak dołączonego Codex CLI. Zainstaluj ponownie Lunetę.')
  for (const name of Object.keys(env)) if (name.toLowerCase() === 'path') delete env[name]
  env.PATH = join(dirname(executable), '..', 'codex-path') + ';' + path
  return spawn(executable, ['app-server', ...args], { env, cwd: home, windowsHide: true, stdio: 'pipe' })
}

export function profileTransport(options: Options, env: NodeJS.ProcessEnv = process.env): Transport {
  const { kind, localId, name, baseUrl, model, models, key, home, executable } = options
  const path = env.PATH || env.Path || ''
  if (kind === 'local') {
    const selected = localHome(env, localId)
    return {
      home: selected,
      start() {
        if (localHome(env, localId) !== selected) throw Error('Profil CLI uległ zmianie. Odśwież listę.')
        return localId === 'xingchi'
          ? startLauncher(env, selected)
          : bundled(executable, selected, [], localEnvironment(env, selected), path)
      },
    }
  }
  if (kind !== 'manual' || !localPath(home) || !key || !model || model.length > 200 || !baseUrl)
    throw Error('Uzupełnij dane profilu API i wybierz model.')
  // A changed endpoint must not inherit conversations from the previous one.
  const id = 'luneta_' + createHash('sha256').update(baseUrl).digest('hex').slice(0, 24)
  const manual = { id, baseUrl, envKey, model, models: [...new Set([model, ...models])] }
  const quote = JSON.stringify
  // CLI 0.180.0 treats these public overrides as read-only and gives them
  // precedence over project settings. No key is written to TOML or argv.
  const settings = [
    'model=' + quote(model),
    'model_provider=' + quote(id),
    'model_providers.' +
      id +
      '={name=' +
      quote(name) +
      ',base_url=' +
      quote(baseUrl) +
      ',wire_api="responses",env_key=' +
      quote(envKey) +
      '}',
    'shell_environment_policy.exclude=' + quote([envKey]),
  ]
  return {
    home,
    manual,
    redact: (text, field) =>
      key.length >= 8 || /message|detail|error|warning/i.test(field)
        ? text.replaceAll(key, '[ukryto]')
        : text,
    start() {
      mkdirSync(home, { recursive: true })
      return bundled(
        executable,
        home,
        settings.flatMap((s) => ['-c', s]),
        isolatedEnvironment(env, home, key),
        path,
      )
    },
  }
}
