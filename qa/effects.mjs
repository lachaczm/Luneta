// Local component exercise. No running Electron instance or user profile is required.
// Run from the source tree with node qa/effects.mjs [--record].
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const target = path.resolve('../qa-results')
const source = `
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {Telescope,Square,ArrowUp} from 'lucide-react'
import './src/ui/ui.css'
import './src/ui/inspect.css'
import './src/ui/workspace.css'
import './src/ui/selector.css'
import './src/ui/chat.css'
import {Effects,previewEffect} from './src/ui/effects.tsx'
import {Selector} from './src/ui/selector.tsx'
import {Sky} from './src/ui/sky.tsx'
import {defaults,emptyDraft,version} from './src/shared.ts'
const root=createRoot(document.getElementById('root'))
const state={
  prefs:structuredClone(defaults),tabId:'test',active:'',turns:[],effort:'medium',approvals:[],
  model:'',draft:emptyDraft(),models:[{name:'Astra',default:true,efforts:['medium','ultra','persistent']}]
}
state.prefs.fx.eco=false
window.render=(data={},fx={})=>{
 const s=Object.assign(state,data)
 Object.assign(state.prefs.fx,fx)
 const level=s.effort
 const label=level.slice(0,1).toUpperCase()+level.slice(1)
 flushSync(()=>root.render(<div id="app" className="dark"><main className="chat" data-effort={level}>
 <Effects s={s}/>
 <div className="chat-head">
   <button className="project-name"><Telescope size={19}/><b>Luneta {version}</b></button>
   <span className={'agent '+(s.active?'busy':'online')}><i/>Podgląd efektów</span>
 </div>
 <div className="chat-scroll scroll">
   <div className="welcome"><Sky/><h1>Astra {label}</h1></div>
 </div>
 <div className="composer-wrap"><div className="composer">
   {s.active && <div className="runline"><span className="running"><i/><i/><i/></span><span role="status">Astra pracuje</span><button className="stop"><Square size={10} fill="currentColor"/>Zatrzymaj</button></div>}
   <div className="compose-controls">
     <Selector kind="effort" items={[{key:level,level,label}]} label="Poziom rozumowania" value={level} change={()=>{}}/>
     <button className="send" disabled><ArrowUp size={15}/></button>
   </div>
 </div></div>
 </main><dialog>Ustawienia efektów</dialog></div>))
}
window.run=([effort,id,age=0,fx={}])=>window.render({effort,active:id,fxStart:{id,effort,at:Date.now()-age,model:'Astra'},turns:[{id,status:'inProgress',agents:[]}]},fx)
window.preview=([effort,full=false])=>{
 if(!full)window.render({effort})
 flushSync(()=>previewEffect(effort,full))
}
window.render()
`
const bundle = await build({
  stdin: { contents: source, resolveDir: process.cwd(), loader: 'jsx' },
  outdir: 'virtual',
  loader: { '.woff2': 'dataurl' },
  bundle: true,
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const browser = await chromium.launch({ channel: process.env.LUNETA_BROWSER || 'msedge', headless: true })
const page = await browser.newPage({
  viewport: { width: 820, height: 580 },
  reducedMotion: 'no-preference',
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text())
})
try {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:00:10Z'))
  await page.setContent('<!doctype html><html lang="pl"><div id="root"></div></html>')
  await page.addStyleTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await page.evaluate(() => document.fonts.ready)
  const count = (selector) => page.locator(selector).count()
  const run = (...args) => page.evaluate((args) => window.run(args), args)
  const render = (state, fx) => page.evaluate(([state, fx]) => window.render(state, fx), [state, fx])
  const preview = (mode, full = false) => page.evaluate((args) => window.preview(args), [mode, full])
  const scene = '.fx-cinema'
  await preview('ultra')
  assert.equal(await count('[data-play="select"]'), 1)
  await page.clock.runFor(501)
  assert.equal(await count('[data-play="select"]'), 0)
  await run('ultra', '1')
  assert.equal(await count(scene + '[data-mode="ultra"]'), 1)
  assert.equal(await page.locator('.fx-name').textContent(), 'ASTRA ULTRA')
  assert.equal(await count('.fx-signal'), 1)
  assert.equal(await count('.fx-satellite'), 0)
  assert.equal(
    await page.locator('.stop').evaluate((n) => {
      const b = n.getBoundingClientRect()
      return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    }),
    true,
  )
  const agents = [
    { id: 'a', status: 'running' },
    { id: 'a', status: 'running' },
    { id: 'b', status: 'pendingInit' },
    { id: 'c', status: 'completed' },
  ]
  await render({ turns: [{ id: '1', agents }] })
  assert.equal(await count('.fx-satellite'), 2)
  await render({ approvals: [{}] })
  assert.equal(await count(scene), 0)
  assert.equal(await count('.fx-signal'), 0)
  await render({ approvals: [] })
  assert.equal(await count(scene), 0)
  await run('persistent', '2')
  assert.equal(await count(scene + '[data-mode="persistent"]'), 1)
  await render({ active: '', turns: [{ id: '2', status: 'interrupted' }] })
  assert.equal(await count('.fx-signal.done'), 0)
  await run('persistent', '3')
  await render({ active: '', turns: [{ id: '3', status: 'completed' }] })
  assert.equal(await count('.fx-signal.done'), 1)
  await page.clock.runFor(1301)
  assert.equal(await count('.fx-signal.done'), 0)
  await run('ultra', '4', 5000)
  assert.equal(await count(scene), 0)
  await run('ultra', '5', 0, { cinematic: false, preview: false })
  await preview('ultra')
  assert.equal(await count('[data-play]'), 0)
  await render({ model: 'inny-model' })
  await page.evaluate(() => document.querySelector('dialog').showModal())
  await preview('persistent', true)
  assert.equal(await count('dialog .fx-cinema'), 1)
  assert.equal(await page.locator('dialog .fx-name').textContent(), 'CODEX PERSISTENT')
  await page.evaluate(() => document.querySelector('dialog').close())
  await render({ tabId: 'next', active: '', model: '', turns: [] }, { cinematic: true, preview: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForSelector('[data-still="true"]', { state: 'attached', timeout: 3000 })
  await run('persistent', '6')
  assert.equal(await count('.fx-cinema canvas'), 0)
  await page.clock.runFor(500)
  assert.equal(await count(scene), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForSelector('[data-still="false"]', { state: 'attached', timeout: 3000 })
  await run('high', '7')
  assert.equal(await count(scene), 0)
  for (const mode of ['ultra', 'persistent']) {
    await render({ active: '', effort: mode, turns: [] })
    if (process.argv.includes('--record')) await record(page, mode)
    else {
      await run(mode, 'test-' + mode)
      await page.clock.runFor(100)
      const gl = await page.locator('.fx-cinema canvas').evaluate((c) => {
        const gl = c.getContext('webgl')
        return gl ? Boolean(gl.getParameter(gl.CURRENT_PROGRAM)) : null
      })
      assert.notEqual(gl, false, 'shader compilation')
      console.log(mode, gl ? 'WebGL' : 'SVG fallback')
      await page.clock.runFor((mode === 'ultra' ? 1500 : 1700) - 101)
      assert.equal(await count(scene), 1)
      await page.clock.runFor(2)
      assert.equal(await count(scene), 0)
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS effects')
} finally {
  await browser.close()
}

// Sample the actual CSS and WebGL animation at fixed times for a smooth preview
// even on a busy build machine. Encode the collected frames in a separate tab.
async function record(page, mode) {
  await mkdir(target, { recursive: true })
  const duration = mode === 'ultra' ? 1500 : 1700
  const encoder = await browser.newPage()
  await encoder.evaluate(() => {
    window.framesToEncode = []
  })
  await page.evaluate(() => {
    window.animationStarts = new WeakMap()
  })
  const fps = 25
  let previous = 0
  for (let t = 0; t <= duration + 1080; t += 1000 / fps) {
    await page.clock.runFor(t - previous)
    previous = t
    if (t === 80) await page.evaluate((mode) => window.preview([mode]), mode)
    if (t === 640) await page.evaluate((mode) => window.run([mode, 'demo-' + mode]), mode)
    await page.evaluate((t) => {
      for (const a of document.getAnimations()) {
        if (!window.animationStarts.has(a)) window.animationStarts.set(a, t)
        a.pause()
        a.currentTime = t - window.animationStarts.get(a)
      }
    }, t)
    const png = await page.screenshot({ type: 'png' })
    if (t === 1640) {
      await writeFile(path.join(target, mode + '.png'), png)
      const centerError = await page.evaluate(() => {
        const scene = document.querySelector('.fx-cinema').getBoundingClientRect()
        const core = document
          .querySelector('.fx-stage .fx-spin,.fx-stage .fx-ribbon')
          .getBoundingClientRect()
        return Math.hypot(
          core.x + core.width / 2 - scene.x - scene.width / 2,
          core.y + core.height / 2 - scene.y - scene.height * 0.44,
        )
      })
      assert.ok(centerError < 5, 'Main visual displacement: ' + centerError)
    }
    await encoder.evaluate(async (image) => {
      const i = new Image()
      i.src = 'data:image/png;base64,' + image
      await i.decode()
      window.framesToEncode.push(i)
    }, png.toString('base64'))
  }
  const video = await encoder.evaluate(async (fps) => {
    const images = window.framesToEncode
    const canvas = document.createElement('canvas')
    canvas.width = images[0].width
    canvas.height = images[0].height
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(fps)
    const recorder = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp9',
      videoBitsPerSecond: 4000000,
    })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const stopped = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    for (const img of images) {
      ctx.drawImage(img, 0, 0)
      await new Promise((resolve) => setTimeout(resolve, 1000 / fps))
    }
    recorder.stop()
    await stopped
    const data = new Blob(chunks, { type: recorder.mimeType })
    const url = URL.createObjectURL(data)
    const player = document.createElement('video')
    player.src = url
    await new Promise((resolve, reject) => {
      player.onloadeddata = resolve
      player.onerror = reject
    })
    if (player.videoWidth !== canvas.width || player.videoHeight !== canvas.height)
      throw new Error('Video size mismatch')
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.readAsDataURL(data)
    })
  }, fps)
  await encoder.close()
  const bytes = Buffer.from(video, 'base64')
  assert.ok(bytes.length > 10000)
  await writeFile(path.join(target, mode + '.webm'), bytes)
  console.log('recorded', mode, bytes.length)
}
