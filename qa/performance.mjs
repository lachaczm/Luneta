// Windows, packaged Luneta. Run separately from GUI regression jobs on an unobstructed desktop.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { answer, chunks, code } from '../tests/performance-data.mjs'
import { exe, family, launch, preselect, qa, settings, waitIdle } from './launch.mjs'

const repetitions = 5
const typing = 'abcdefghijklmnopqrstuvwxy'
const cadenceMs = 140
const streamMs = 5000
const report = join(qa, 'performance-' + Date.now() + '.json')
const rows = []
const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * q) - 1]
function save(summary) {
  const data = { repetitions, chunks, streamMs, cadenceMs, characters: answer.length, summary, rows }
  writeFileSync(report, JSON.stringify(data, null, 2))
}

// Keep one sampler alive so that starting PowerShell never falls inside the measurement.
// Only the packaged app and its Electron children count, excluding the CLI simulator.
async function monitor(pid) {
  const ids = family(pid)
    .filter((p) => p.Name === basename(exe))
    .map((p) => p.ProcessId)
  assert(ids.includes(pid) && ids.length > 1)
  const script = `
    $ErrorActionPreference = 'Stop'
    $apps = Get-Process -Id ${ids.join(',')}
    while ($null -ne [Console]::ReadLine()) {
      $cpu = 0.0
      $bytes = 0L
      foreach ($app in $apps) {
        $app.Refresh()
        $cpu += $app.TotalProcessorTime.TotalMilliseconds
        $bytes += $app.PrivateMemorySize64
      }
      [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{cpu=$cpu;bytes=$bytes}))
    }`
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 90000,
  })
  const lines = createInterface({ input: ps.stdout })[Symbol.asyncIterator]()
  const sample = async () => {
    ps.stdin.write('sample\n')
    const line = await lines.next()
    assert(!line.done, 'Process sampler exited')
    return JSON.parse(line.value)
  }
  await sample()
  return { sample, stop: () => ps.stdin.end() }
}

function watchTyping() {
  // Browser Event Timing covers input queueing, handlers and the next presentation.
  // Chromium rounds durations to 8 ms and omits values below 16 ms.
  if (!PerformanceObserver.supportedEntryTypes.includes('event')) throw Error('Event Timing unavailable')
  const start = performance.now()
  const times = []
  const collect = (entries) => {
    for (const entry of entries)
      if (entry.name === 'keydown' && entry.startTime >= start) times.push(entry.duration)
  }
  const observer = new PerformanceObserver((list) => collect(list.getEntries()))
  observer.observe({ type: 'event', durationThreshold: 16 })
  let previous = start,
    frames = 0,
    longFrames = 0,
    longestMs = 0,
    handle
  function frame() {
    const now = performance.now()
    const dt = now - previous
    previous = now
    frames++
    longestMs = Math.max(longestMs, dt)
    if (dt > 50) longFrames++
    handle = requestAnimationFrame(frame)
  }
  handle = requestAnimationFrame(frame)
  let keys = 0
  const key = (e) => {
    if (e.isTrusted && e.target.matches('textarea[aria-label="Wiadomość"]')) keys++
  }
  document.addEventListener('keydown', key, true)
  window.finishMeasurement = () => {
    document.removeEventListener('keydown', key, true)
    cancelAnimationFrame(handle)
    collect(observer.takeRecords())
    observer.disconnect()
    return { keys, times, frames, longFrames, longestMs, elapsedMs: performance.now() - start }
  }
}

async function measure(app, sampler, mode) {
  const { page } = app
  const background = mode === 'background'
  const box = page.getByRole('textbox', { name: 'Wiadomość', exact: true })
  const stop = page.locator('button.stop')
  const indicator = background ? page.locator('.hidden-action .spin') : stop
  if (background) {
    await page.keyboard.press('Control+n')
    await page.getByRole('tab').nth(1).waitFor()
  }
  await box.fill('Wygeneruj kod do analizy obserwacji.')
  await box.press('Enter')
  await stop.waitFor()
  if (background) await page.keyboard.press('Control+Tab')
  await indicator.waitFor()
  await box.focus()
  assert.equal(await box.inputValue(), '')
  const gate = join(app.user, 'start-stream')
  const session = await page.context().newCDPSession(page)
  const before = await sampler.sample()
  await page.evaluate(watchTyping)
  writeFileSync(gate, '', { flag: 'wx' })
  const submitted = performance.now()
  // Send key down and up as a pair without a round trip. Waiting for each
  // acknowledgement would slow down typing precisely when the renderer is overloaded.
  let lastKeyMs = 0
  await Promise.all(
    [...typing].map(async (key, i) => {
      await delay(500 + i * cadenceMs)
      lastKeyMs = performance.now() - submitted
      const fields = {
        key,
        code: 'Key' + key.toUpperCase(),
        windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0),
      }
      await Promise.all([
        session.send('Input.dispatchKeyEvent', { ...fields, type: 'keyDown', text: key }),
        session.send('Input.dispatchKeyEvent', { ...fields, type: 'keyUp' }),
      ])
    }),
  )
  await indicator.waitFor({ state: 'hidden', timeout: 45000 })
  unlinkSync(gate)
  // Let the compositor present the last frame and deliver all event timings.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      ),
  )
  await delay(120)
  const { keys, times, ...frames } = await page.evaluate(() => window.finishMeasurement())
  const after = await sampler.sample()
  await session.detach()
  assert.equal(keys, typing.length)
  assert(times.length <= keys && frames.frames > 0)
  await waitIdle(page)
  assert((await box.inputValue()) === typing, 'Unexpected composer text')
  assert((await app.read()).draft.text === typing, 'Draft was lost')
  if (background) await page.getByRole('tab').nth(1).click()
  const rendered = page.locator('.message.theirs pre code').last()
  await rendered.waitFor()
  assert.equal(await rendered.textContent(), code)
  const state = await app.read()
  assert.equal(state.turns.at(-1).status, 'completed')
  assert.equal(state.turns.at(-1).messages.at(-1).text, answer)
  assert.equal(state.storageError, '')
  if (background) {
    await page.getByRole('tab').first().click()
    await page.waitForFunction((v) => document.querySelector('textarea')?.value === v, typing)
    await box.fill('')
    await waitIdle(page)
  }
  // Only censored samples are imputed, at the reporting floor rather than zero.
  const durations = times.concat(Array(keys - times.length).fill(16))
  return {
    mode,
    keys,
    lastKeyMs,
    below16ms: keys - times.length,
    durations,
    typingP95Ms: quantile(durations, 0.95),
    ...frames,
    cpuMs: after.cpu - before.cpu,
    privateMiB: after.bytes / 1024 ** 2,
  }
}

async function run(round, turns) {
  const profile = settings()
  const project = join(profile, 'Obserwatorium')
  mkdirSync(project)
  preselect(profile, project)
  const app = await launch(profile, { studio: true, performance: true, streamMs, holdStream: true })
  const { page } = app
  let sampler
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.bringToFront()
    await page.getByTitle('Kalibracja teleskopu', { exact: true }).click()
    for (let loaded = 20; loaded <= turns; loaded += 20) {
      if (loaded > 20) await page.locator('.older').click()
      await page.getByText('Obserwacja ' + String(201 - loaded).padStart(3, '0'), { exact: true }).waitFor()
    }
    assert.equal((await app.read()).turns.length, turns)
    sampler = await monitor(app.child.pid)
    for (const mode of ['background', 'foreground']) {
      const row = { round, turns, ...(await measure(app, sampler, mode)) }
      assert.deepEqual(errors, [])
      rows.push(row)
      console.log({ round, turns, mode, p95: row.typingP95Ms, elapsed: Math.round(row.elapsedMs) })
      save()
    }
  } finally {
    sampler?.stop()
    await app.stop()
  }
}

console.log(report)
for (let round = 1; round <= repetitions; round++) for (const turns of [100, 200]) await run(round, turns)
const summary = []
for (const turns of [100, 200])
  for (const mode of ['foreground', 'background']) {
    const runs = rows.filter((r) => r.turns === turns && r.mode === mode)
    const median = (key) =>
      quantile(
        runs.map((r) => r[key]),
        0.5,
      )
    summary.push({
      turns,
      mode,
      typingP95Ms: median('typingP95Ms'),
      allKeysP95Ms: quantile(
        runs.flatMap((r) => r.durations),
        0.95,
      ),
      longFrames: median('longFrames'),
      cpuMs: median('cpuMs'),
      privateMiB: median('privateMiB'),
    })
  }
console.table(summary)
save(summary)
