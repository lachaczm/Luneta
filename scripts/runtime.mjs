import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Zbuduj projekt w Windows x64.')
const system32 = join(process.env.SystemRoot, 'System32')
export const tarPath = join(system32, 'tar.exe')
const cache = resolve('..', 'build-tools')
export const cliVersion = '0.180.0'
export const cliHash = '1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2'
const openai = 'https://raw.githubusercontent.com/openai/codex/rust-v' + cliVersion + '/'
const ripgrep = 'https://raw.githubusercontent.com/BurntSushi/ripgrep/16.0.0/'
const assets = {
  'Luneta-2.4.0-Setup.exe': [
    'https://github.com/lachaczm/Luneta/releases/download/v2.4.0/Luneta-2.4.0-Setup.exe',
    '2f2e1c9320eb97e8a5bef631ff9e03ffca97d87618fe7fecd8f0c773316e381f',
  ],
  'Luneta-2.3.0-Setup.exe': [
    'https://github.com/lachaczm/Luneta/releases/download/v2.3.0/Luneta-2.3.0-Setup.exe',
    'f30de9566b6cef0b843ad2f1cf7c3beeb11f60cec283317b98041337df02a8d6',
  ],
  'Luneta-2.1-Setup.exe': [
    'https://github.com/lachaczm/Luneta/releases/download/v2.1.0/Luneta-2.1-Setup.exe',
    'c9b1b1820b4f58ab200b1ea86b053157a8224ed528459a54591a63d0637304ec',
  ],
  'codex-package.tar.gz': [
    'https://github.com/openai/codex/releases/download/rust-v' +
      cliVersion +
      '/codex-package-x86_64-pc-windows-msvc.tar.gz',
    'd2a45511115ca306fe7827d55e202af3ac25a200962a6ac4cdbb35a621dcfa8b',
  ],
  'nsis-3.13.zip': [
    'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.13/nsis-3.13.zip',
    'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8',
  ],
  'codex-LICENSE': [openai + 'LICENSE', 'd17f227e4df5da1600391338865ce0f3055211760a36688f816941d58232d8dc'],
  'codex-NOTICE': [openai + 'NOTICE', '9d71575ecfd9a843fc1677b0efb08053c6ba9fd686a0de1a6f5382fd3c220915'],
  'ratatui-LICENSE': [
    'https://raw.githubusercontent.com/ratatui/ratatui/6db589aae4b03d43382bbebc1c85b706ca4a25a6/LICENSE',
    '5b56b879750681b461d0998aeb90b375ccd3e04b282c712e70170144af98f3f7',
  ],
  'rg-LICENSE-MIT': [
    ripgrep + 'LICENSE-MIT',
    '0f96a83840e146e43c0ec96a22ec1f392e0680e6c1226e6f3ba87e0740af850f',
  ],
  'rg-COPYING': [ripgrep + 'COPYING', '01c266bced4a434da0051174d6bee16a4c82cf634e2679b6155d40d75012390f'],
  'pcre2-LICENCE': [
    'https://raw.githubusercontent.com/PCRE2Project/pcre2/pcre2-10.45/LICENCE.md',
    '9cf7ac6976099a1d856826d3ef1b093bd6b84489dc6100628ac79e740cf9885a',
  ],
}

export async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

// Both formats are assembled from exactly the files produced in the packaging step.
export async function inventory(root) {
  const files = {}
  async function visit(folder) {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const name = join(folder, entry.name)
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(entry.name))
        throw new Error('Nieoczekiwana nazwa w wydaniu ' + name)
      if (entry.isDirectory()) await visit(name)
      else if (entry.isFile()) files[name] = await sha256(join(root, name))
      else throw new Error('Niedozwolony typ pliku w wydaniu ' + name)
    }
  }
  await visit('')
  return files
}

export async function artifact(name) {
  const [url, expected] = assets[name]
  const file = join(cache, name)
  if (existsSync(file) && (await sha256(file)) === expected) return file
  mkdirSync(cache, { recursive: true })
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    console.log('Pobieram', name)
    execFileSync(
      join(system32, 'curl.exe'),
      [
        '-q',
        '--proto',
        '=https',
        '--proto-redir',
        '=https',
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        '--retry',
        '2',
        '--output',
        tmp,
        url,
      ],
      { windowsHide: true, stdio: 'inherit' },
    )
    if ((await sha256(tmp)) !== expected) throw new Error('Błędna suma SHA-256 pliku ' + name)
    renameSync(tmp, file)
    return file
  } finally {
    rmSync(tmp, { force: true })
  }
}

export function tar(...args) {
  execFileSync(tarPath, args, { windowsHide: true, stdio: 'inherit' })
}

export async function extractCompiler(stage) {
  tar('-xf', await artifact('nsis-3.13.zip'), '-C', stage)
  return join(stage, 'nsis-3.13', 'makensis.exe')
}

export const cliFiles = [
  'codex-package.json',
  'bin/codex.exe',
  'bin/codex-code-mode-host.exe',
  'bin/codex-exec-server.exe',
  'codex-path/rg.exe',
  'codex-resources/codex-command-runner.exe',
  'codex-resources/codex-windows-sandbox-setup.exe',
]

// Extract only the application runtime from the verified upstream archive. No local CLI profile is read.
export async function bundleCli(dir) {
  mkdirSync(dir)
  tar('-xzf', await artifact('codex-package.tar.gz'), '-C', dir, ...cliFiles)
  const meta = JSON.parse(readFileSync(join(dir, 'codex-package.json'), 'utf8'))
  if (
    meta.version !== cliVersion ||
    meta.target !== 'x86_64-pc-windows-msvc' ||
    meta.entrypoint !== 'bin/codex.exe' ||
    (await sha256(join(dir, 'bin/codex.exe'))) !== cliHash
  ) {
    throw new Error('Niepoprawny pakiet Codex CLI.')
  }
  for (const name of [
    'codex-LICENSE',
    'codex-NOTICE',
    'ratatui-LICENSE',
    'rg-LICENSE-MIT',
    'rg-COPYING',
    'pcre2-LICENCE',
  ]) {
    copyFileSync(await artifact(name), join(dir, name + '.txt'))
  }
  console.log('Dodano Codex CLI', cliVersion)
}
