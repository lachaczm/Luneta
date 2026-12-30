import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { check, releaseText, validateTarget, verifyAssets } from '../scripts/release.mjs'
import history from '../changelog.json' with { type: 'json' }
import { version } from '../src/shared.ts'

const sha = 'a'.repeat(40)
const tag = 'v' + version
const name = 'Luneta-' + version + '-Setup.exe'
const file = {
  name,
  state: 'uploaded',
  digest: 'sha256:' + 'b'.repeat(64),
  size: 123,
  browser_download_url: 'https://github.com/lachaczm/Luneta/releases/download/' + tag + '/' + name,
}
const candidate = { tag_name: tag, draft: false, prerelease: false, assets: [file] }
const target = {
  branch: { object: { sha } },
  latest: { ...candidate, tag_name: 'v' + history[1].version },
  refs: [],
  releases: [],
}

test('Version, guide, changelog and Polish release body agree', () => {
  check()
  const text = releaseText(history[0])
  assert(text.includes(name))
  for (const note of [...history[0].added, ...history[0].fixed, ...history[0].removed])
    assert(text.includes(note))
  assert.equal(text.includes('<details>'), !!history[0].removed.length)
  assert(!releaseText(history.at(-1)!).includes('Usunięto'))
})
test('Do not replace existing tags, drafts or a later release, or publish a different commit', () => {
  validateTarget(target, sha)
  for (const changed of [
    { refs: [{ ref: 'refs/tags/' + tag }] },
    { releases: [{ tag_name: tag, draft: true }] },
    { latest: candidate },
    { latest: { ...candidate, tag_name: 'v65535.0.0' } },
    { branch: { object: { sha: 'c'.repeat(40) } } },
  ])
    assert.throws(() => validateTarget({ ...target, ...changed }, sha))
})
test('Server must confirm every uploaded asset and the exact hashes before publication', () => {
  const draft = { ...candidate, draft: true }
  verifyAssets(draft, candidate, true)
  verifyAssets(candidate, candidate, false)
  for (const changed of [
    { draft: false },
    { assets: [] },
    { assets: [file, file] },
    { prerelease: true },
    { tag_name: 'v1.0.0' },
    ...[
      { digest: 'sha256:' + '0'.repeat(64) },
      { name: 'other.exe' },
      { size: 30 },
      { state: 'starter' },
    ].map((change) => ({ assets: [{ ...file, ...change }] })),
  ])
    assert.throws(() => verifyAssets({ ...draft, ...changed }, candidate, true))
  assert.throws(() =>
    verifyAssets(
      { ...candidate, assets: [{ ...file, browser_download_url: 'https://example.org/file' }] },
      candidate,
      false,
    ),
  )
})
test('Only deliberate dispatch can publish, with separate release and Pages permissions', () => {
  const flow = readFileSync('.github/workflows/luneta.yml', 'utf8')
  assert.match(flow, /on:\s*workflow_dispatch:/)
  assert.doesNotMatch(flow, /^  (push|pull_request|release|schedule):/m)
  assert.match(flow, /default: proba/)
  assert.equal(flow.match(/contents: write/g)?.length, 1)
  assert.equal(flow.match(/pages: write/g)?.length, 1)
  assert.match(
    flow,
    /publish:\s+needs: \[windows, android\]\s+if: inputs.tryb == 'wydanie' && github.ref == 'refs\/heads\/main'/,
  )
  assert.match(flow, /ANDROID_GOOGLE_SERVICES_JSON/)
  assert.match(flow, /:app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug/)
  assert.match(flow, /LUNETA_ANDROID_MATERIAL_QA=1 node qa\/android-host\.mts/)
  assert.match(flow, /node qa\/android-journeys\.mjs/)
  assert.match(flow, /windows:\s+needs: validate\s+if: inputs.tryb != 'strona' && inputs.tryb != 'android'/)
  assert.match(flow, /:app:assembleRelease/)
  assert.equal(flow.match(/node scripts\/release\.mjs attach-android/g)?.length, 2)
})
