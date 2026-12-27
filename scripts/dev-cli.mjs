import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { bundleCli, cliFiles, cliHash, sha256 } from './runtime.mjs'

// The development build resolves its CLI relative to the source directory.
const cache = resolve('..', 'build-tools')
const cli = join(cache, 'cli')
if (!existsSync(cli)) {
  mkdirSync(cache, { recursive: true })
  const stage = mkdtempSync(join(cache, 'dev-'))
  try {
    const payload = join(stage, 'cli')
    await bundleCli(payload)
    renameSync(payload, cli)
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
  }
}
if (
  !cliFiles.every((p) => existsSync(join(cli, p))) ||
  (await sha256(join(cli, 'bin/codex.exe'))) !== cliHash
)
  throw Error('Przenieś folder ' + cli + ' w inne miejsce i ponów próbę, aby pobrać właściwe CLI.')
