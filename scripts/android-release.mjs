import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import mobile from '../android/version.json' with { type: 'json' }

export const androidName = 'Luneta-Android-' + mobile.version + '.apk'
export function verifyAndroid(file) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
  assert(sdk, 'ANDROID_HOME is required to verify the APK')
  const tools = join(sdk, 'build-tools/36.0.0')
  const java = process.env.JAVA_HOME
    ? join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
    : 'java'
  const signer = execFileSync(
    java,
    ['-jar', join(tools, 'lib/apksigner.jar'), 'verify', '--verbose', '--print-certs', resolve(file)],
    { encoding: 'utf8', windowsHide: true },
  )
  const digest = /Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/i.exec(signer)?.[1].toLowerCase()
  assert.equal(digest, mobile.signerSha256, 'Unexpected Android signing certificate')
  assert(/Verified using v2 scheme.*true/.test(signer), 'APK v2 signature is required')
  const badging = execFileSync(
    join(tools, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2'),
    ['dump', 'badging', resolve(file)],
    { encoding: 'utf8', windowsHide: true },
  )
  assert(
    badging.includes(
      "package: name='" +
        mobile.applicationId +
        "' versionCode='" +
        mobile.versionCode +
        "' versionName='" +
        mobile.version +
        "'",
    ),
    'Android package/version mismatch',
  )
  assert(!badging.includes('application-debuggable'), 'Debug APK cannot be published')
  const resources = execFileSync(
    join(tools, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2'),
    ['dump', 'resources', resolve(file)],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
  )
  assert(
    resources.includes('string/google_app_id') && resources.includes('string/gcm_defaultSenderId'),
    'Firebase resources are missing',
  )
  assert(lstatSync(file).isFile() && lstatSync(file).size > 1_000_000)
  console.log('Verified Android ' + mobile.version + ', package, release signature and Firebase resources')
}
if (import.meta.main) {
  const file = process.argv[2] || 'android/app/build/outputs/apk/release/app-release.apk'
  verifyAndroid(file)
  const out = resolve(process.argv[3] || 'release/android')
  mkdirSync(out, { recursive: true })
  copyFileSync(file, join(out, androidName))
  console.log('Collected ' + androidName)
}
