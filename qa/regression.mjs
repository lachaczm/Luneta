import { spawnSync } from 'node:child_process'
const failures = []
for (const name of process.argv.length > 2
  ? process.argv.slice(2)
  : [
      'smoke',
      'languages',
      'lookup',
      'outage',
      'menus',
      'steer',
      'chat',
      'recovery',
      'layout',
      'studio',
      'preferences',
      'agents',
      'effects',
      'updates',
    ]) {
  console.log('>>>', name)
  const result = spawnSync(process.execPath, ['qa/' + name + '.mjs'], { stdio: 'inherit', timeout: 210000 })
  if (result.status !== 0) failures.push(name)
}
if (failures.length) {
  console.error('FAIL', failures)
  process.exitCode = 1
} else console.log('GUI PASS')
