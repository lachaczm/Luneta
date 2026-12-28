import { version } from '../src/shared.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { cliHash, inventory, sha256, tar } from './runtime.mjs'

const setup = resolve('release/Luneta-' + version + '-Setup.exe')
const zip = resolve('release/Luneta-' + version + '-Portable.zip')
const { files } = JSON.parse(readFileSync('release/payload.json', 'utf8'))
assert.equal(files['resources\\cli\\bin\\codex.exe'], cliHash)
const tools = resolve('..', 'build-tools')
mkdirSync(tools, { recursive: true })
const stage = mkdtempSync(join(tools, 'test-'))
const target = join(stage, 'Luneta próbna łąka')
const uninstaller = join(stage, 'TestUninstall.exe')
const menu = join(target, 'test-menu.lnk')
const desktop = join(target, 'test-desktop.lnk')
const extra = join(target, 'plik-uzytkownika.txt')

function run(exe, lastArgument, lang = 'pl', ota = false) {
  // NSIS reads the entire remainder of the raw command line for /D= and _?=.
  const result = spawnSync(
    exe,
    ['/S', '/ISOLATED', ...(ota ? ['/UPDATE', '/OTA'] : []), '/LANG=' + lang, lastArgument + target],
    {
      argv0: '"' + exe + '"',
      windowsVerbatimArguments: true,
      windowsHide: true,
      cwd: stage,
      timeout: 300000,
    },
  )
  if (result.error) throw result.error
  return result.status
}

try {
  assert.equal(run(setup, '/D=', 'en'), 0, 'Pierwsza instalacja')
  assert.equal(readFileSync(join(target, '.luneta-universal'), 'ascii'), 'Luneta Universal isolated')
  for (const [name, digest] of Object.entries(files))
    assert.equal(await sha256(join(target, name)), digest, name)
  for (const link of [desktop, menu]) {
    assert.ok(
      readFileSync(link).includes(Buffer.from('Luneta.exe', 'utf16le')),
      'Niepoprawny skrót ' + link,
    )
  }
  console.log('Instalacja i porównanie SHA-256 wszystkich plików aplikacji – OK')
  const appTest = spawnSync(process.execPath, ['qa/profiles.mjs', join(target, 'Luneta.exe')], {
    timeout: 220000,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (appTest.error) throw appTest.error
  assert.equal(appTest.status, 0, 'Test kreatora i dwóch dostawców w zainstalowanym programie')
  const cache = join(target, '.ota', 'base.bin')
  assert.equal(await sha256(cache), await sha256(setup))
  // Lock a late file that is not part of the preflight. Earlier moves must roll back.
  const holder = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$f=[IO.File]::Open('resources/app.asar','Open','Read','Read'); if(!$f){exit 2}; [Console]::WriteLine('ready'); [Console]::ReadLine() | Out-Null; $f.Dispose()",
    ],
    { cwd: target, windowsHide: true, timeout: 360000 },
  )
  try {
    const [response] = await Promise.race([once(holder.stdout, 'data'), once(holder, 'exit')])
    assert.equal(String(response).trim(), 'ready')
    assert.equal(run(setup, '/D=', 'en', true), 2, 'A locked ASAR must abort the OTA commit')
    for (const [name, digest] of Object.entries(files))
      assert.equal(await sha256(join(target, name)), digest, name)
    assert.equal(await sha256(cache), await sha256(setup))
  } finally {
    holder.stdin.end('stop' + String.fromCharCode(10))
    if (holder.exitCode === null) await once(holder, 'exit')
  }
  console.log('PASS OTA rollback after a locked ASAR, complete payload and cache preserved')
  writeFileSync(extra, 'próba')
  writeFileSync(menu, 'inny skrót')
  writeFileSync(join(target, 'Instrukcja.html'), 'próba')
  assert.equal(run(setup, '/D=', 'ru'), 0, 'Ponowna instalacja')
  assert.equal(await sha256(join(target, 'Instrukcja.html')), files['Instrukcja.html'])
  assert.equal(readFileSync(menu, 'utf8'), 'inny skrót')
  assert.equal(readFileSync(extra, 'utf8'), 'próba')
  assert.ok(existsSync(desktop))
  console.log('Ponowna instalacja, naprawa pliku i zachowanie cudzych plików – OK')
  // Run a copy like the NSIS bootstrapper does so the original can be deleted synchronously.
  copyFileSync(join(target, 'Uninstall.exe'), uninstaller)
  assert.equal(run(uninstaller, '_?='), 0, 'Deinstalacja')
  assert.deepEqual(readdirSync(target).sort(), ['plik-uzytkownika.txt', 'test-menu.lnk'])
  assert.equal(readFileSync(menu, 'utf8'), 'inny skrót')
  assert.equal(readFileSync(extra, 'utf8'), 'próba')
  assert.notEqual(run(setup, '/D='), 0, 'Ochrona zajętego folderu')
  assert.deepEqual(readdirSync(target).sort(), ['plik-uzytkownika.txt', 'test-menu.lnk'])
  console.log('Odinstalowanie i ochrona obcych folderów – OK')
  const portable = join(stage, 'portable')
  mkdirSync(portable)
  tar('-xf', zip, '-C', portable)
  assert.deepEqual(readdirSync(portable), ['Luneta-win32-x64'])
  assert.deepEqual(await inventory(join(portable, 'Luneta-win32-x64')), files)
  console.log('ZIP i porównanie SHA-256 wszystkich plików – OK')
} finally {
  rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
}
