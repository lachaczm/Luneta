import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The restart journey must run as two separate instrumentation processes.
// Use only the isolated QA emulator: this runner clears the test app's data.
const serial = process.env.ANDROID_SERIAL || 'emulator-5554'
assert.match(serial, /^emulator-\d+$/, 'Select the isolated QA emulator with ANDROID_SERIAL')
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
const adb = sdk ? join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb') : 'adb'
const app = 'io.github.lachaczm.luneta.android'
const runner = app + '.test/androidx.test.runner.AndroidJUnitRunner'
mkdirSync('qa-results', { recursive: true })

function run(args, timeout = 30000) {
  const result = spawnSync(adb, ['-s', serial, ...args], {
    encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024,
  })
  if (result.error || result.status !== 0) {
    throw result.error || new Error(result.stderr || result.stdout || 'adb failed')
  }
  return result.stdout
}
function test(selector, name) {
  const output = run(['shell', 'am', 'instrument', '-w', '-r', '-e', 'class', app + '.' + selector, runner], 240000)
  writeFileSync(join('qa-results', name + '.log'), output)
  assert(/OK \(1 test\)/.test(output) && !/FAILURES!!!|INSTRUMENTATION_FAILED|shortMsg=/.test(output), output)
  console.log(name + ': PASS')
}
function clear() {
  assert.match(run(['shell', 'pm', 'clear', app]), /Success/)
}

run(['install', '-r', '-t', 'android/app/build/outputs/apk/debug/app-debug.apk'], 120000)
run(['install', '-r', '-t', 'android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk'], 120000)
clear()
test('MaterialPickerUiTest', 'android-material-pickers')
clear()
test('MaterialJourneyTest#prepareAndPauseForProcessRestart', 'android-materials-before-restart')
run(['shell', 'am', 'force-stop', app])
test('MaterialJourneyTest#resumeAfterProcessRestartAndExerciseFailures', 'android-materials-after-restart')
clear()
test('RemoteJourneyTest', 'android-text-chat')
clear()
test('ChatUiTest', 'android-chat-navigation')
