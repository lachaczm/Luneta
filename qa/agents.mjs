// Isolated inspector fixture. Run node qa/agents.mjs [--record] from the source directory.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const { outputFiles } = await build({
  bundle: true,
  write: false,
  outfile: 'tmp.js',
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  target: 'chrome130',
  loader: { '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
import { createRoot } from 'react-dom/client'
import { Inspector } from './src/ui/inspector.tsx'
import { defaults, emptyDraft } from './src/shared.ts'
import './src/ui/ui.css'
import './src/ui/inspect.css'
import './src/ui/workspace.css'
import './src/ui/selector.css'
import './src/ui/desktop.css'
const root = createRoot(document.getElementById('app'))
const turn = {
  id: 't',
  status: 'inProgress',
  start: Date.now() - 60700,
  messages: [],
  events: [
    {
      kind: 'cmd',
      status: 'completed',
      title: 'Polecenie',
      detail: 'node --test ',
      output: 'ddd',
      at: Date.now(),
      id: 'a',
    },
    {
      kind: 'file',
      id: 'b',
      status: 'completed',
      title: 'Edycja plików',
      at: Date.now(),
      files: [{ path: 'projekt/model.ts', kind: 'add', diff: 'plik' }],
    },
  ],
  steps: [
    { step: 'Skonfiguruj środowisko', status: 'completed' },
    { step: 'Zaprojektuj mapę', status: 'inProgress' },
  ],
  usage: { total: 9999, last: 1500, window: 3000 },
  agents: Array.from({ length: 12 }, (_, i) => ({
    id: 'id' + i,
    path: '/root/test' + i,
    model: 'Astra',
    effort: 'ultra',
    assignment: 'Test ' + i,
    status: i === 0 ? 'running' : 'completed',
    result: i ? 'Gotowe' + i : null,
    start: Date.now() - 62500,
  })),
}
const s = (window.state = {
  tabId: 'current',
  connection: 'online',
  permissions: 'Domyślne',
  prefs: defaults,
  model: '',
  draft: emptyDraft(),
  models: [{name: 'Astra', default: true, efforts: ['ultra', 'persistent']}],
  thread: 'parent',
  turns: [{ ...turn, id: 'previous', status: 'completed' }, turn],
  tabs: [{ id: 'current', project: 'projekt', title: 'Projekt karty w długiej nazwie' }],
  queue: ['alfa', 'beta', 'gamma'].map((id) => ({
    id,
    tabId: 'current',
    created: Date.now(),
    draft: { text: id, model: 'Astra', effort: 'ultra' },
  })),
  approvals: [],
  paused: '',
  runningTab: 'current',
})
const render = (window.redraw = (update) => {
  Object.assign(s, update)
  root.render(<Inspector s={structuredClone(s)} report={(msg) => console.error(msg)} />)
})
window.approval = {
  key: 'request',
  title: 'Zapis zmian',
  scope: 'Edycja',
  reason: 'Test',
  detail: 'Próba',
  files: [{ path: 'projekt/model.ts', kind: 'add', diff: 'plik' }],
  canAllow: true,
}
window.luneta = {
  copy: async () => '',
  decide: async () => {
    render({ approvals: [] })
    return ''
  },
  selectTab: async (id) => {
    window.opened = id
    return ''
  },
  control: async (action, id, value) => {
    window.log = [action, id, value]
    const q = s.queue
    const idx = q.findIndex((job) => job.id === id)
    if (action === 'move') q.splice(+value, 0, ...q.splice(idx, 1))
    if (action === 'pause') s.paused = 'Ręcznie'
    if (action === 'resume') s.paused = ''
    if (action === 'edit') q[idx].draft.text = value
    if (action === 'delete') q.splice(idx, 1)
    if (action === 'clear') s.queue = []
    if (action === 'retry') {
      s.paused = ''
      q[idx].uncertain = false
    }
    render()
    return ''
  },
}
render()
`,
  },
})
const browser = await chromium.launch({ headless: true, channel: process.env.LUNETA_BROWSER || 'msedge' })
try {
  const page = await browser.newPage({
    viewport: { width: 1040, height: 840 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(8000)
  const errs = []
  page.on('pageerror', (e) => {
    console.log('Failure', e)
    errs.push(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text())
  })
  await page.setContent(
    '<!doctype html><html lang="pl"><div id="app" class="dark" style="width:260px;height:440px"></div></html>',
  )
  await page.addStyleTag({ content: outputFiles.find((x) => x.path.endsWith('.css')).text })
  await page.addScriptTag({ content: outputFiles.find((x) => x.path.endsWith('.js')).text })
  const loc = (q) => page.locator(q),
    btn = (name) => page.getByRole('button', { name, exact: true })
  await loc('.inspect').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const shot = async (label, selector = '.inspect') => {
    if (!process.argv.includes('--record')) return
    const folder = '../qa-results'
    await mkdir(folder, { recursive: true })
    const path = join(folder, 'panel-' + label + '.png')
    await loc(selector).screenshot({ path })
    console.log('screenshot', path)
  }
  const resize = (width, height) =>
    page.evaluate(
      ([w, h]) =>
        Object.assign(document.querySelector('#app').style, { width: w + 'px', height: h + 'px' }),
      [width, height],
    )
  for (const w of [260, 338, 430, 510, 850]) {
    await resize(w, 440)
    for (const tab of ['Przebieg', 'Agenci', 'Zmiany', 'Kolejka']) {
      await btn(tab).click()
      const out = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.inspect,.tabs,.tabs button,.inspect-body,.queue-job,.agent-map,.agent-report',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      )
      assert.deepEqual(out, [], w + ' ' + tab + ' ' + JSON.stringify(out))
      if (w === 260) await shot(tab)
    }
  }
  await resize(338, 780)
  await btn('Agenci').click()
  assert.equal(await loc('.agent-core b').innerText(), 'Astra')
  await page.evaluate(() => window.redraw({ draft: { ...window.state.draft, model: 'inny-model' } }))
  await loc('.agent-core').getByText('Codex', { exact: true }).waitFor()
  await page.evaluate(() => window.redraw({ model: 'Astra' }))
  await loc('.agent-core').getByText('Astra', { exact: true }).waitFor()
  await shot('agents')
  assert.notEqual(
    await loc('.agent-map line.running').evaluate((n) => getComputedStyle(n).animationName),
    'none',
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(
    await loc('.agent-map line.running').evaluate((n) => getComputedStyle(n).animationName),
    'none',
  )
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.equal(await loc('.orbit-node').count(), 8)
  await loc('.orbit-node').nth(1).press('Enter')
  assert.match(await loc('.agent-report').innerText(), /Gotowe1/)
  await btn('Następna grupa agentów').click()
  assert.equal(await loc('.orbit-node').count(), 4)
  await btn('Poprzednia grupa agentów').click()
  await btn('Powiększ mapę agentów').click()
  await loc('dialog[open]').waitFor()
  await shot('large', 'dialog')
  await resize(260, 440)
  await page.evaluate(() => window.redraw({ approvals: [window.approval] }))
  await loc('dialog').waitFor({ state: 'hidden' })
  await shot('approval')
  await btn('Zezwól').click()
  await loc('.approval').waitFor({ state: 'hidden' })
  await page.evaluate(() => {
    const turn = window.state.turns.at(-1)
    window.redraw({ turns: [{ ...turn, status: 'completed' }] })
  })
  await loc('.agent-report')
    .getByText(/Luneta nie otrzymała/)
    .waitFor()
  assert.equal(await loc('.agent-map.animated').count(), 0)
  await btn('Przebieg').click()
  assert.equal(await loc('.inspect-usage progress').getAttribute('value'), '1500')
  assert.equal(await loc('.inspect-plan li').count(), 2)
  await loc('.inspection-filter input').fill('ddd')
  await loc('.entrytitle').last().waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.entrytitle').length === 1)
  await loc('.entrytitle').click()
  assert.match(await loc('.event-details').innerText(), /ddd/)
  await btn('Zmiany').click()
  await loc('.inspection-filter input').fill('nieistniejący')
  await loc('.inspect-none').waitFor()
  await loc('.inspection-filter input').fill('model.ts')
  await loc('.changes .plus').waitFor()
  await resize(338, 780)
  await page.evaluate(() => window.dispatchEvent(new Event('luneta:queue')))
  await loc('.queue-panel').waitFor()
  await loc('.queue-link').first().click()
  assert.equal(await page.evaluate(() => window.opened), 'current')
  await loc('.queue-grip').first().press('ArrowDown')
  await page.waitForFunction(() => document.querySelector('.queue-text')?.innerText === 'beta')
  await loc('.queue-grip').first().dragTo(loc('.queue-job').nth(1))
  await page.waitForFunction(() => document.querySelector('.queue-text')?.innerText === 'alfa')
  await btn('Edytuj zadanie').first().click()
  await loc('.queue-paused').waitFor()
  await loc('textarea').fill('text update')
  await loc('textarea').press('Control+Enter')
  await page.waitForFunction(() => document.querySelector('.queue-text')?.innerText === 'text update')
  await btn('Wznów').click()
  await page.evaluate(() => {
    window.state.queue[0].uncertain = true
    window.redraw({ paused: 'Brak potwierdzenia' })
  })
  await btn('Ponów').click()
  assert.deepEqual(await page.evaluate(() => window.log[0]), 'resume')
  await btn('Tak, ponów').click()
  assert.deepEqual(await page.evaluate(() => window.log.slice(0, 2)), ['retry', 'alfa'])
  await btn('Usuń z kolejki').first().click()
  await btn('Tak, usuń').click()
  await btn('Wyczyść kolejkę').click()
  assert.equal(await loc('.queue-job').count(), 2)
  await btn('Tak, wyczyść').click()
  await loc('.queue-panel .empty-side').waitFor()
  await page.evaluate(() => window.redraw({ turns: [] }))
  await btn('Agenci').click()
  await page.getByText('Brak dodatkowych agentów').waitFor()
  assert.equal(await loc('.orbit-node').count(), 0)
  assert.deepEqual(errs, [])
  console.log('PASS inspector layout, agent lifecycle UI, approvals, filters and queue interactions')
} finally {
  await browser.close()
}
