import { execFileSync } from 'node:child_process'
import { check } from './release.mjs'

// Identical local and CI rehearsal. No GitHub write token or publication command here.
check()
const npm = process.env.npm_execpath
if (!npm) throw Error('Uruchom npm run release:rehearse.')
for (const task of [
  'test',
  'package',
  'installer',
  'test:cli',
  'test:profiles',
  'test:gui',
  'test:installer',
  'test:upgrade',
  'release:prepare',
]) {
  console.log('>>>', task)
  execFileSync(process.execPath, [npm, 'run', task], { stdio: 'inherit', windowsHide: true })
}
console.log('Próba zakończona. Pliki do publikacji znajdują się w release/publish.')
