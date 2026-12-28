import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
mkdirSync('dist', { recursive: true })
const shared = { bundle: true, logLevel: 'info', legalComments: 'eof', minify: true }
await build({
  ...shared,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  entryPoints: ['src/main/main.ts', 'src/main/preload.ts', 'src/main/ota-worker.ts'],
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
})
const bundle = await build({
  ...shared,
  metafile: true,
  entryPoints: ['src/ui/ui.tsx'],
  outfile: 'dist/ui.js',
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  target: 'chrome130',
  loader: { '.woff2': 'file' },
  define: { 'process.env.NODE_ENV': '"production"' },
})
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
writeFileSync(
  'dist/index.html',
  readFileSync('src/ui/index.html', 'utf8').replaceAll('__APP_VERSION__', version),
)
const src = readFileSync('src/ui/icon.svg', 'utf8')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const frames = sizes.map((width) =>
  new Resvg(src, { fitTo: { mode: 'width', value: width } }).render().asPng(),
)
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let pos = header.length
frames.forEach((f, i) => {
  const start = 6 + i * 16
  header[start] = header[start + 1] = sizes[i] % 256
  header.writeUInt16LE(1, start + 4)
  header.writeUInt16LE(32, start + 6)
  header.writeUInt32LE(f.length, start + 8)
  header.writeUInt32LE(pos, start + 12)
  pos += f.length
})
writeFileSync('dist/icon.ico', Buffer.concat([header, ...frames]))
writeFileSync('dist/icon.png', frames.at(-1))
const roots = new Set()
for (const name of Object.keys(bundle.metafile.inputs)) {
  if (!name.startsWith('node_modules/')) continue
  const dirs = name.split('/')
  let length = dirs.lastIndexOf('node_modules') + 2
  if (dirs[length - 1].startsWith('@')) length++
  roots.add(dirs.slice(0, length).join('/'))
}
let notices = ''
for (const dir of [...roots].sort()) {
  const file = readdirSync(dir).find((f) => /^(license|licence|copying|ofl)(\..+)?$/i.test(f))
  const pack = JSON.parse(readFileSync(dir + '/package.json', 'utf8'))
  notices += '\n----- ' + pack.name + ' ' + pack.version + ' -----\n'
  notices += file ? readFileSync(dir + '/' + file, 'utf8') + '\n' : pack.license + '\n'
}
writeFileSync('dist/NOTICES.txt', notices)
