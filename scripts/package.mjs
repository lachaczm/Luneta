import { renderGuide } from './site.mjs'
import { packager } from '@electron/packager'
import { flipFuses, FuseVersion, FuseV1Options as F } from '@electron/fuses'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { bundleCli, inventory } from './runtime.mjs'

const { name, version, productName, main, devDependencies } = JSON.parse(
  readFileSync('package.json', 'utf8'),
)
mkdirSync('release', { recursive: true })
const stage = mkdtempSync(resolve('release', 'stage-'))
const dir = join(stage, 'app')
try {
  mkdirSync(join(dir, 'dist'), { recursive: true })
  const css = readFileSync('dist/ui.css', 'utf8')
  const fonts = new Set(
    css.match(/(?:inter|jetbrains-mono)-(?:latin(?:-ext)?|cyrillic)-(?:wght|400)-normal-[A-Z0-9]+\.woff2/g),
  )
  if (fonts.size !== 6) throw new Error('Sprawdź listę fontów w dist/ui.css.')
  for (const f of [
    'main.cjs',
    'preload.cjs',
    'ota-worker.cjs',
    'ui.js',
    'ui.css',
    'index.html',
    'icon.png',
    ...fonts,
  ]) {
    copyFileSync(join('dist', f), join(dir, 'dist', f))
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, productName, main }))
  const [target] = await packager({
    dir,
    name: 'Luneta',
    out: resolve('release'),
    tmpdir: stage,
    platform: 'win32',
    arch: 'x64',
    asar: true,
    prune: false,
    overwrite: true,
    appVersion: version,
    buildVersion: version,
    icon: resolve('dist/icon.ico'),
    electronVersion: devDependencies.electron,
    win32metadata: {
      CompanyName: 'Luneta',
      FileDescription: 'Luneta Universal – pulpit Codex CLI',
      ProductName: productName,
    },
    appCopyright: 'Luneta · 2026',
    windowsSign: undefined,
  })
  await flipFuses(join(target, 'Luneta.exe'), {
    version: FuseVersion.V1,
    [F.RunAsNode]: false,
    [F.EnableNodeOptionsEnvironmentVariable]: false,
    [F.EnableNodeCliInspectArguments]: false,
    [F.OnlyLoadAppFromAsar]: true,
    [F.EnableEmbeddedAsarIntegrityValidation]: true,
    [F.GrantFileProtocolExtraPrivileges]: false,
  })
  copyFileSync('dist/NOTICES.txt', join(target, 'NOTICES.txt'))
  writeFileSync(join(target, 'Instrukcja.html'), renderGuide(version))
  copyFileSync('README.md', join(target, 'README.md'))
  mkdirSync(join(target, 'android'), { recursive: true })
  copyFileSync(join('android', 'README.md'), join(target, 'android', 'README.md'))
  mkdirSync(join(target, 'docs'), { recursive: true })
  for (const lang of ['en', 'ru'])
    copyFileSync(join('docs', 'README.' + lang + '.md'), join(target, 'docs', 'README.' + lang + '.md'))
  for (const lang of ['pl', 'en', 'ru']) {
    const assets = join('docs', 'assets', lang)
    mkdirSync(join(target, assets), { recursive: true })
    copyFileSync(join(assets, 'agents.png'), join(target, assets, 'agents.png'))
  }
  await bundleCli(join(target, 'resources', 'cli'))
  writeFileSync(
    'release/payload.json',
    JSON.stringify({ version, files: await inventory(target) }, null, 2),
  )
  console.log('Gotowe:', join(target, 'Luneta.exe'))
} finally {
  rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
}
