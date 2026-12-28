import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { transformSync } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Node strips TypeScript but needs the same JSX transform as the UI build.
const view = new URL('../src/ui/format.tsx', import.meta.url)
const hooks = registerHooks({
  load(url, context, next) {
    if (url !== view.href) return next(url, context)
    const { code } = transformSync(readFileSync(view, 'utf8'), { loader: 'tsx', jsx: 'automatic' })
    return { source: code, format: 'module', shortCircuit: true }
  },
})
const { Prose, Patch, time, ago } = await import(view.href)
hooks.deregister()

const prose = (text: string, live = true) => renderToStaticMarkup(createElement(Prose, { text, live }))
const keyword = /class="hljs-keyword"/
test('streamed code stays plain until the Markdown parser consumes a matching fence', () => {
  for (const fence of ['```', '~~~~']) {
    const start = fence + 'js\nconst x = 1'
    const other = fence[0] === '~' ? '````' : '~~~~'
    for (const tail of [
      '',
      '\n',
      '\n  ',
      '\n' + other,
      '\n' + fence.slice(1),
      '\n    ' + fence,
      '\n' + fence + 'x',
    ]) {
      const html = prose(start + tail)
      assert.doesNotMatch(html, keyword)
      assert.match(html, /<code>const x = 1/)
      assert.match(html, /aria-label="Kopiuj kod"/)
    }
    assert.match(prose(start + '\n' + fence), keyword)
    assert.match(prose(start + '\n  ' + fence + fence[0] + ' \t\nDalej'), keyword)
    assert.match(prose(start, false), keyword)
  }
})

test('quoted and consecutive fences use their own positions and preserve the highlight limit', () => {
  const text = '> ~~~js\r\n> const x = 1\r\n> ~~~\r\n\r\n```js\r\nconst y = 2'
  const html = prose(text)
  assert.match(html, keyword)
  assert.match(html, /<code>const y = 2<\/code>/)
  assert.doesNotMatch(prose('   ~~~js\n   const x = 1\n   '), keyword)
  assert.match(prose('~~~js\n~~~'), /<code><\/code>/)
  const code = 'const x = 1'.padEnd(40000, ' ')
  assert.match(prose('~~~js\n' + code + '\n~~~'), keyword)
  assert.doesNotMatch(prose('~~~js\n' + code + ' \n~~~', false), keyword)
})

test('collapsed patches retain counts, expanded patches keep hunk offsets and raw file lines', () => {
  const patch = (kind: string, diff: string, expanded: boolean) =>
    renderToStaticMarkup(createElement(Patch, { file: { kind, diff, path: 'demo.txt' }, expanded }))
  const diff = '--- a/demo.txt\r\n+++ b/demo.txt\r\n@@ -9,1 +5,2 @@\r\n-old\r\n+new\r\n+more\r\n'
  const collapsed = patch('update', diff, false)
  assert.match(collapsed, /<span>\+2<\/span> <span>−1<\/span>/)
  assert.doesNotMatch(collapsed, /<code>/)
  const expanded = patch('update', diff, true)
  assert.match(expanded, /<small>9<\/small><small><\/small><code>-old/)
  assert.match(expanded, /<small><\/small><small>6<\/small><code>\+more/)
  assert.match(patch('add', 'abc\ndef\n', true), /<code>\+def/)
  assert.match(patch('delete', 'abc\ndef\n', false), /<span>−2<\/span>/)
  assert.match(patch('update', '', true), /Brak tekstowej różnicy/)
})

test('shared Polish formatters keep time, date, previous year and invalid date labels', () => {
  const now = new Date()
  const sameYear = new Date(now.getFullYear(), (now.getMonth() + 1) % 12, 5)
  const previous = new Date(now.getFullYear() - 1, 0, 5)
  const options = { day: 'numeric', month: 'short' } as const
  assert.equal(time(+now), now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }))
  assert.equal(ago(+now), time(+now))
  assert.equal(ago(+sameYear), sameYear.toLocaleDateString('pl-PL', options))
  assert.equal(ago(+previous), previous.toLocaleDateString('pl-PL', { ...options, year: 'numeric' }))
  assert.equal(ago(NaN), new Date(NaN).toLocaleDateString('pl-PL'))
})
