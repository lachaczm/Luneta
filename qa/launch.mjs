import { version } from '../src/shared.ts'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import { resolve, join } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { spawn, execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
export const qa = resolve('qa-results')
mkdirSync(qa, { recursive: true })
export const settings = () => mkdtempSync(join(qa, 'dane-'))
export const fixture = () => mkdtempSync(join(qa, 'Próba łąka Żółć '))
export const exe = resolve(process.argv[2] || 'release/Luneta-win32-x64/Luneta.exe')
const id = '602a22d5-f648-4483-94ae-0888d25aaf3d'
export const dataDir = (user) => join(user, 'profiles', id)
export function preselect(user, project) {
  mkdirSync(dataDir(user), { recursive: true })
  writeFileSync(join(dataDir(user), 'luneta.json'), JSON.stringify({ recent: [project], project }))
}
export function family(pid) {
  const script =
    '$list = Get-CimInstance Win32_Process -Property Name,ProcessId,ParentProcessId; $found = @(' +
    pid +
    '); do { $subs = @($list | Where-Object { $_.ParentProcessId -in $found -and $_.ProcessId -notin $found -and $_.ProcessId -ne $PID }); $found += @($subs.ProcessId) } while ($subs.Count -gt 0); ConvertTo-Json -Compress -InputObject @($list | Where-Object { $_.ProcessId -in $found } | Select-Object Name,ProcessId,ParentProcessId)'
  const data = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15000,
  })
  return JSON.parse(data)
}
export function testEnvironment(
  user,
  {
    languageScreen = false,
    language = 'pl',
    wizard = false,
    missing = false,
    outage = false,
    steer = false,
    menus = false,
    studio = false,
  } = {},
) {
  if (!languageScreen && !existsSync(join(user, 'language.json')))
    writeFileSync(join(user, 'language.json'), JSON.stringify({ language }))
  const prefs = join(user, 'updates.json')
  if (!existsSync(prefs)) writeFileSync(prefs, JSON.stringify({ auto: false, lastSeen: version }))
  const env = { ...process.env }
  // Match Explorer: do not advertise the test parent as the originator.
  delete env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE
  for (const key of Object.keys(env))
    if (/^(?:CODEX|OPENAI|LUNETA|XINGCHI|ANTHROPIC)_|(?:API_?KEY|TOKEN|SECRET|PASSWORD)$/i.test(key))
      delete env[key]
  env.HOME = user
  env.APPDATA = user
  env.CODEX_HOME = join(user, '.codex')
  env.HTTP_PROXY = env.HTTPS_PROXY = env.ALL_PROXY = 'http://127.0.0.1:1'
  env.NO_PROXY = '127.0.0.1,localhost'
  {
    env.USERPROFILE = user
    env.LOCALAPPDATA = user
    for (const name of Object.keys(env))
      if (name.toLowerCase() === 'path') env[name] = join(process.env.SystemRoot, 'System32')
  }
  if (outage || steer || menus || studio) {
    // The test uses an isolated USERPROFILE and no path to a real CLI.
    const bin = join(user, '.local', 'bin')
    mkdirSync(bin, { recursive: true })
    env.LUNETA_QA_NODE = process.execPath
    env.LUNETA_QA_PEER = resolve(
      studio
        ? 'tests/studio.mjs'
        : menus
          ? 'tests/menus.mjs'
          : steer
            ? 'tests/workflow.mjs'
            : 'tests/outage.mjs',
    )
    if (studio) {
      env.LUNETA_QA_FOLDER = join(user, 'Obserwatorium')
      env.LUNETA_QA_LOG = join(user, 'studio-log.jsonl')
    }
    if (steer) {
      env.LUNETA_QA_FOLDER = join(user, 'Biblioteka Łódź')
      mkdirSync(env.LUNETA_QA_FOLDER, { recursive: true })
    }
    const config = join(user, 'Codex-Xingchi')
    mkdirSync(config, { recursive: true })
    writeFileSync(join(config, 'config.toml'), '# local simulator')
    const file = join(bin, 'codex-xingchi.cmd')
    const source =
      '@echo off\r\nif not "%~1"=="app-server" exit /b 92\r\n"%LUNETA_QA_NODE%" "%LUNETA_QA_PEER%"\r\n'
    if (studio && existsSync(file)) assert.equal(readFileSync(file, 'utf8'), source)
    else writeFileSync(file, source, { flag: 'wx' })
  }
  if (!wizard && !existsSync(join(user, 'profiles.bin'))) {
    const profile =
      missing || outage || steer || menus || studio
        ? {
            id,
            kind: 'local',
            localId: 'xingchi',
            name: 'Symulator',
            baseUrl: '',
            model: '',
            models: [],
            key: '',
          }
        : {
            id,
            kind: 'manual',
            name: 'Test CLI',
            baseUrl: 'http://127.0.0.1:18991/v1',
            model: 'qa-model',
            models: ['qa-model'],
            key: 'dummy-qa-token',
          }
    execFileSync(
      createRequire(import.meta.url)('electron'),
      ['--user-data-dir=' + user, resolve('qa/seed.cjs')],
      { env: { ...env, LUNETA_QA_PROFILE: JSON.stringify(profile) }, timeout: 20000, windowsHide: true },
    )
  }
  return env
}
export async function launch(user, options = {}) {
  const env = testEnvironment(user, options)
  if (options.studio && options.performance) {
    env.LUNETA_QA_STREAM_MS = String(options.streamMs ?? 5000)
    if (options.holdStream) env.LUNETA_QA_GATE = join(user, 'start-stream')
  }
  if (options.localTestKey) env.TEST_LOCAL_CLI_KEY = options.localTestKey
  const activePort = join(user, 'DevToolsActivePort')
  const previousPort = existsSync(activePort) ? readFileSync(activePort, 'utf8') : ''
  const child = spawn(
    options.exe || exe,
    ['--user-data-dir=' + user, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'],
    { cwd: user, env, windowsHide: false, stdio: ['ignore', 'ignore', 'pipe'] },
  )
  const started = Date.now()
  const closed = new Promise((r) => child.once('exit', (code) => r(code)))
  let endpoint = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (s) => {
    endpoint =
      s.match(/DevTools listening on (ws:\/\/127.0.0.1:\d+\/devtools\/browser\/[\w-]+)/)?.[1] || endpoint
  })
  let browser, page
  try {
    while (!endpoint && child.exitCode === null && Date.now() - started < 18000) {
      await delay(150)
      if (!endpoint && existsSync(join(user, 'DevToolsActivePort'))) {
        const currentPort = readFileSync(activePort, 'utf8')
        if (currentPort === previousPort) continue
        const [p, suffix] = currentPort.trim().split(/\r?\n/)
        if (/^\d+$/.test(p) && /^\/devtools\/browser\/[\w-]+$/.test(suffix))
          endpoint = 'ws://127.0.0.1:' + p + suffix
      }
    }
    assert(endpoint, 'No test connection. Process exit code ' + child.exitCode)
    browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 })
    const context = browser.contexts()[0]
    page = context.pages()[0] || (await context.waitForEvent('page', { timeout: 15000 }))
    page.setDefaultTimeout(11000)
    page.on('pageerror', (err) => console.log('Page error', err.message.slice(0, 160)))
    await page.waitForSelector('#app', { timeout: 18000 })
    if (!options.wizard && !options.languageScreen)
      await page.locator('.connection .online,.connection .offline').waitFor({ timeout: 45000 })
    console.log(
      'ready',
      Math.round((Date.now() - started) / 100) / 10 + ' s',
      options.wizard || options.languageScreen ? 'wizard' : await page.locator('.connection').innerText(),
    )
  } catch (e) {
    if (child.exitCode === null) child.kill()
    throw e
  }
  const read = () => page.evaluate(() => window.luneta.read())
  const shot = async (name) => {
    await delay(350)
    await page.screenshot({ path: join(qa, name + '.png'), scale: 'css' })
  }
  const stop = async () => {
    if (!page.isClosed()) {
      await page
        .evaluate(async () => {
          const state = await window.luneta.read()
          if (state.queue.length) await window.luneta.control('pause')
          if (state.runningTab) await window.luneta.stop(state.runningTab)
        })
        .catch(() => {})
      await until(page, (s) => !s.runningTab && !s.action, 10000).catch(() => {})
      const title = Buffer.from(await page.title(), 'utf16le').toString('base64')
      const request = JSON.parse(
        execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `
          # An IME indicator can be MainWindowHandle on an isolated desktop.
          # Match the app title as Chromium popups can use the same window class.
          Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Runtime.InteropServices;
public class TestWindow {
  delegate bool Visitor(IntPtr window,IntPtr unused);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visitor,IntPtr unused);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,StringBuilder name,int length);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window,StringBuilder name,int length);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window,uint msg,IntPtr w,IntPtr l);
  public static string[] ObservedWindows;
  public static long ElapsedMs;
  public static bool Close(uint target,string expectedTitle,int timeoutMs) {
    var clock=Stopwatch.StartNew();
    do {
      bool sent=false;
      var observed=new List<string>();
      EnumWindows((window,unused)=>{
        uint pid;GetWindowThreadProcessId(window,out pid);
        if(pid!=target) return true;
        bool visible=IsWindowVisible(window);
        var name=new StringBuilder(128);GetClassName(window,name,128);
        var title=new StringBuilder(1024);GetWindowText(window,title,1024);
        observed.Add(window.ToString()+" visible="+visible+" class="+name+" title="+title);
        if(visible && name.ToString()=="Chrome_WidgetWin_1" && title.ToString()==expectedTitle)
          sent=PostMessage(window,0x10,IntPtr.Zero,IntPtr.Zero);
        return !sent;
      },IntPtr.Zero);
      ObservedWindows=observed.ToArray();
      ElapsedMs=clock.ElapsedMilliseconds;
      if(sent) return true;
      // DOM readiness can precede BrowserWindow's ready-to-show and native title update.
      Thread.Sleep(50);
    } while(clock.ElapsedMilliseconds<timeoutMs);
    return false;
  }
}
'@
          $sent=[TestWindow]::Close(${child.pid},[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String("${title}")),5000)
          [pscustomobject]@{ sent=$sent; elapsedMs=[TestWindow]::ElapsedMs; windows=[TestWindow]::ObservedWindows } | ConvertTo-Json -Compress`,
          ],
          { windowsHide: true, encoding: 'utf8', timeout: 15000 },
        ).trim(),
      )
      console.log('CloseMainWindow', request.sent, request.elapsedMs + ' ms')
      assert.equal(
        request.sent,
        true,
        'Close the visible test app window by PID and title: ' + JSON.stringify(request.windows),
      )
    }
    const timeout = AbortSignal.timeout(12000)
    while (child.exitCode === null && !timeout.aborted) await delay(80)
    if (child.exitCode === null) {
      console.log('closing', page.isClosed(), family(child.pid))
      child.kill()
      throw new Error('Zamknięcie okna przekroczyło 12 s')
    }
    await browser.close().catch(() => {})
    const result = await closed
    assert.equal(result, 0, 'Process exit')
  }
  return { page, read, shot, stop, child, user }
}
export async function until(page, check, ms = 120000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const state = await page.evaluate(() => window.luneta.read())
    if (check(state)) return state
    await delay(120)
  }
  throw new Error('Warunek testowy nie został spełniony w wymaganym czasie.')
}
export async function waitIdle(page) {
  await until(page, (s) => !s.active && !s.action && !s.loadingList)
  await delay(150)
}
