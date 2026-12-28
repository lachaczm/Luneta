import { compareVersions } from '../src/updates.ts'
import { execFile } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { cliHash, extractCompiler, inventory, sha256, tarPath } from './runtime.mjs'

const release = resolve('release')
const payload = 'Luneta-win32-x64'
const source = join(release, payload)
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const manifest = JSON.parse(readFileSync(join(release, 'payload.json'), 'utf8'))
const files = await inventory(source)
if (
  compareVersions(version, '2.1.0') <= 0 ||
  version !== manifest.version ||
  !isDeepStrictEqual(files, manifest.files) ||
  !files['Luneta.exe'] ||
  !files['resources\\app.asar'] ||
  files['resources\\cli\\bin\\codex.exe'] !== cliHash
) {
  throw new Error(
    'Wydanie jest niekompletne lub zmieniło się po pakowaniu. Uruchom ponownie npm run package.',
  )
}

const setup = 'Luneta-' + version + '-Setup.exe'
const zip = 'Luneta-' + version + '-Portable.zip'
const names = Object.keys(files).sort()
const sizeKB = names.reduce((sum, name) => sum + Math.ceil(statSync(join(source, name)).size / 1024), 0)
const tools = resolve('..', 'build-tools')
mkdirSync(tools, { recursive: true })
const stage = mkdtempSync(join(tools, 'packing-'))
try {
  const compiler = await extractCompiler(stage)
  copyFileSync('dist/icon.ico', join(stage, 'icon.ico'))
  copyFileSync('scripts/installer.nsi', join(stage, 'installer.nsi'))
  const install = []
  const remove = []
  const commit = []
  const rollback = []
  const folders = new Set()
  let last
  for (const name of names) {
    const folder = dirname(name)
    if (last !== folder) {
      install.push('SetOutPath "$Stage\\new' + (folder === '.' ? '' : '\\' + folder) + '"')
      install.push('IfErrors staging_failed')
      last = folder
    }
    for (let dir = folder; dir !== '.'; dir = dirname(dir)) folders.add(dir)
    install.push('File "' + join(source, name).replaceAll('$', () => '$$') + '"')
    install.push('IfErrors staging_failed')
    remove.push('Delete "$INSTDIR\\' + name + '"')
  }
  for (const folder of [...folders, '.ota']) {
    commit.push('CreateDirectory "$Stage\\old\\' + folder + '"', 'IfErrors staging_failed')
    commit.push('CreateDirectory "$INSTDIR\\' + folder + '"', 'IfErrors staging_failed')
  }
  // Replace the executable last so it cannot reopen with a mismatched ASAR.
  for (const name of [
    'Luneta.exe',
    ...names.filter((n) => n !== 'Luneta.exe'),
    'Uninstall.exe',
    '.ota\\base.bin',
    '.luneta-universal',
  ]) {
    commit.push('!insertmacro Backup "' + name + '"')
    rollback.unshift('!insertmacro Restore "' + name + '"')
  }
  for (const name of [
    ...names.filter((n) => n !== 'Luneta.exe'),
    'Uninstall.exe',
    '.ota\\base.bin',
    '.luneta-universal',
    'Luneta.exe',
  ])
    commit.push('!insertmacro Promote "' + name + '"')
  const cleanup = [...folders]
    .sort()
    .reverse()
    .map((dir) => 'RMDir "$INSTDIR\\' + dir + '"')
  for (const [file, lines] of Object.entries({ install, remove, cleanup, commit, rollback })) {
    writeFileSync(join(stage, file + '.nsh'), '\ufeff' + lines.join('\r\n') + '\r\n')
  }
  console.log('Kompiluję instalator i tworzę archiwum ZIP', version)
  const compile = [
    '/NOCONFIG',
    '/INPUTCHARSET',
    'UTF8',
    '/WX',
    '/V2',
    '/DVERSION=' + version,
    '/DSIZE_KB=' + sizeKB,
    '/DSETUP=' + setup,
    'installer.nsi',
  ]
  const archive = [
    '-acf',
    join(stage, zip),
    '-C',
    release,
    ...names.map((name) => join(payload, name).replaceAll('\\', '/')),
  ]
  const run = promisify(execFile)
  const options = { cwd: stage, windowsHide: true }
  const results = await Promise.allSettled([
    run(compiler, compile, options),
    run(tarPath, archive, options),
  ])
  for (const result of results) if (result.status === 'rejected') throw result.reason
  for (const name of [setup, zip]) {
    const result = join(release, name)
    renameSync(join(stage, name), result)
    console.log(result, await sha256(result))
  }
} finally {
  rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
}
