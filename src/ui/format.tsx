import React, { useState, useEffect, useRef, memo, type ReactNode } from 'react'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import gfm from 'remark-gfm'
import { Check, Copy, X, FileCode2, Maximize2, ChevronDown, ChevronRight, WrapText } from 'lucide-react'
import hljs from 'highlight.js/lib/core'
import js from 'highlight.js/lib/languages/javascript'
import ts from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import html from 'highlight.js/lib/languages/xml'
import powershell from 'highlight.js/lib/languages/powershell'
import bash from 'highlight.js/lib/languages/bash'
import lua from 'highlight.js/lib/languages/lua'
import type { Change } from '../shared.ts'
for (const [name, lang] of Object.entries({
  javascript: js,
  typescript: ts,
  python,
  json,
  css,
  xml: html,
  powershell,
  bash,
  lua,
}))
  hljs.registerLanguage(name, lang)
hljs.registerAliases('luau', { languageName: 'lua' })
export const nameOf = (x: string) => x.split(/[/\\]/).filter(Boolean).at(-1) || x
const clock = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short' })
const fullDay = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' })
function formatDate(date: Date, formatter: Intl.DateTimeFormat) {
  return Number.isNaN(date.getTime()) ? date.toString() : formatter.format(date)
}
export const time = (ts: number) => formatDate(new Date(ts), clock)
export const ago = (ts: number) => {
  const now = new Date(),
    date = new Date(ts)
  if (now.toDateString() === date.toDateString()) return formatDate(date, clock)
  return formatDate(date, date.getFullYear() === now.getFullYear() ? day : fullDay)
}
export function CopyButton({ text, label = 'Kopiuj' }: { text: string; label?: string }) {
  const [ok, set] = useState(false)
  useEffect(() => {
    if (ok) {
      const timer = setTimeout(() => set(false), 1600)
      return () => clearTimeout(timer)
    }
  }, [ok])
  return (
    <button
      className="copy icon"
      title={ok ? 'Skopiowano' : label}
      aria-label={label}
      onClick={async () => {
        if (!(await window.luneta.copy(text))) set(true)
      }}
    >
      {ok ? <Check size={15} /> : <Copy size={14} />}
    </button>
  )
}
const LiveSource = React.createContext('')
function closedFence(source: string, node: ExtraProps['node'], lines: number) {
  // Markdown excludes the closing fence from the code. A trailing newline or stripped
  // indentation can also give an open block an extra source line, so check its last marker.
  const position = node?.position
  if (!position || position.end.line - position.start.line <= lines) return false
  let end = position.end.offset
  if (end === undefined || position.start.offset === undefined) return false
  while (source[end - 1] === ' ' || source[end - 1] === '\t') end--
  return source[end - 1] === source[position.start.offset]
}
function CodeBlock({ children, node }: ExtraProps & { children?: ReactNode }) {
  const child = React.Children.toArray(children)[0] as React.ReactElement<{
    children: ReactNode
    className?: string
  }>
  const value = String(child?.props?.children ?? '').replace(/\n$/, '')
  const lang = child?.props?.className?.match(/language-([\w+#.-]+)/)?.[1]?.toLowerCase() || 'tekst'
  const source = React.useContext(LiveSource)
  const lines = React.useMemo(() => value.split(/\r\n?|\n/).length, [value])
  const ready = !source || closedFence(source, node, lines)
  const [wrap, setWrap] = useState(false)
  const [expanded, enlarge] = useState(false)
  const code = React.useMemo(() => {
    if (!ready || !value || value.length > 40000 || !hljs.getLanguage(lang)) return value
    // highlight.js escapes all text before adding its own span elements.
    const escaped = hljs.highlight(value, { language: lang, ignoreIllegals: true }).value
    return <span dangerouslySetInnerHTML={{ __html: escaped }} />
  }, [lang, value, ready])
  const controls = (
    <>
      <span className="code-caption">
        {lang} · {lines}{' '}
        {lines === 1
          ? 'wiersz'
          : lines % 10 >= 2 && lines % 10 <= 4 && (lines % 100 < 12 || lines % 100 > 14)
            ? 'wiersze'
            : 'wierszy'}
      </span>
      <button
        className="icon wrap"
        title="Zawijaj wiersze kodu"
        aria-label="Zawijaj wiersze kodu"
        aria-pressed={wrap}
        onClick={() => setWrap(!wrap)}
      >
        <WrapText size={14} />
      </button>
      <CopyButton text={value} label="Kopiuj kod" />
    </>
  )
  const body = (
    <pre tabIndex={0} className={wrap ? 'wrap-code' : ''}>
      <code>{code}</code>
    </pre>
  )
  return (
    <div className="codeblock">
      <div>
        {controls}
        <button
          className="icon"
          title="Powiększ kod"
          aria-label="Powiększ kod"
          onClick={() => enlarge(true)}
        >
          <Maximize2 size={14} />
        </button>
      </div>
      {body}
      {expanded && (
        <Modal title="Podgląd kodu" onClose={() => enlarge(false)} large>
          <div className="modal-path">{controls}</div>
          {body}
        </Modal>
      )}
    </div>
  )
}
const components: Components = {
  pre: CodeBlock,
  a: ({ children, href }) => (
    <span className="link" title={href}>
      {children}
      {href && <CopyButton text={href} label="Kopiuj link" />}
    </span>
  ),
  img: ({ alt }) => <span>[Obraz{alt ? ' · ' + alt : ''}]</span>,
  table: ({ children }) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
}
export const Prose = memo(function Prose({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <div className="prose">
      <LiveSource.Provider value={live ? text : ''}>
        <Markdown remarkPlugins={[gfm]} skipHtml components={components}>
          {text}
        </Markdown>
      </LiveSource.Provider>
    </div>
  )
})
export function Modal({
  title,
  children,
  onClose,
  large = false,
  locked = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  large?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={large ? 'large' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) onClose()
      }}
      onClick={(e) => {
        if (!locked && e.target === ref.current) onClose()
      }}
    >
      <section>
        <header>
          <b>{title}</b>
          <button title="Zamknij" aria-label="Zamknij" disabled={locked} className="icon" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  )
}
function makeLines(diff: string, change: string, visible: boolean) {
  const raw = diff.split(/\r?\n/)
  if (!raw.at(-1)) raw.pop()
  let a = 1,
    b = 1,
    plus = 0,
    minus = 0
  const rows: React.ReactElement[] = []
  const plain = ['add', 'delete'].includes(change) && !raw.some((line) => line.startsWith('@@'))
  for (const line of raw) {
    const l = plain ? (change === 'add' ? '+' : '-') + line : line
    const added = l.startsWith('+') && !l.startsWith('+++ ')
    const removed = l.startsWith('-') && !l.startsWith('--- ')
    if (added) plus++
    if (removed) minus++
    if (!visible) continue
    const h = l.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (h) {
      a = Number(h[1])
      b = Number(h[2])
    }
    const kind = added
      ? 'plus'
      : removed
        ? 'minus'
        : h || /^(diff --git |index |--- |\+\+\+ |new file |deleted file |\\ No newline)/.test(l)
          ? 'meta'
          : 'same'
    const from = kind === 'same' || kind === 'minus' ? a++ : ''
    const to = kind === 'same' || kind === 'plus' ? b++ : ''
    rows.push(
      <div key={rows.length} className={kind}>
        <small>{from}</small>
        <small>{to}</small>
        <code>{l || ' '}</code>
      </div>,
    )
  }
  return { rows, plus, minus }
}
export function Patch({ file, expanded = true }: { file: Change; expanded?: boolean }) {
  const [wrap, wrapLines] = useState(true)
  const wrapControl = (
    <button
      className="icon wrap"
      title={wrap ? 'Wyłącz zawijanie wierszy' : 'Zawijaj długie wiersze'}
      aria-label="Zawijaj wiersze"
      aria-pressed={wrap}
      onClick={() => wrapLines(!wrap)}
    >
      <WrapText size={14} />
    </button>
  )
  const [show, set] = useState(expanded),
    [modal, enlarge] = useState(false)
  const visible = show || modal
  const { rows, plus, minus } = React.useMemo(
    () => makeLines(file.diff, file.kind, visible),
    [file.diff, file.kind, visible],
  )
  const counts = (
    <span className="counts">
      <span>+{plus}</span> <span>−{minus}</span>
    </span>
  )
  const table = visible && (
    <div className={'diff' + (wrap ? ' wrap-lines' : '')} tabIndex={0}>
      {rows.length ? <div>{rows}</div> : <p>Brak tekstowej różnicy.</p>}
    </div>
  )
  const label: Record<string, string> = { add: 'Nowy plik', delete: 'Usunięcie', update: 'Edycja' }
  return (
    <div className="patch">
      <header>
        <button title={file.path} aria-expanded={show} onClick={() => set(!show)}>
          {show ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <FileCode2 size={15} />
          <b>{nameOf(file.path)}</b>
          {counts}
        </button>
        {show && wrapControl}
        <button
          className="icon"
          title="Powiększ różnicę"
          aria-label="Powiększ różnicę"
          onClick={() => enlarge(true)}
        >
          <Maximize2 size={14} />
        </button>
      </header>
      {show && (
        <>
          <div className="filepath">
            {label[file.kind] || 'Różnica'} · {file.path}
            {file.move ? ' → ' + file.move : ''}
          </div>
          {table}
        </>
      )}
      {modal && (
        <Modal title={nameOf(file.path)} onClose={() => enlarge(false)} large>
          <div className="modal-path">
            <span>
              {file.path}
              {file.move ? ' → ' + file.move : ''}
            </span>
            {counts}
            {wrapControl}
            <CopyButton text={file.diff} label="Kopiuj różnicę" />
          </div>
          {table}
        </Modal>
      )}
    </div>
  )
}
