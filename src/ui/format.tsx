import { useLocale } from './locale.ts'
import { tr, locale, lineUnit } from '../i18n.ts'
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
const dates = new Map<string, Intl.DateTimeFormat>()
function dateFormat(kind: 'clock' | 'day' | 'year') {
  const key = locale() + kind
  if (!dates.has(key))
    dates.set(
      key,
      new Intl.DateTimeFormat(
        locale(),
        kind === 'clock'
          ? { hour: '2-digit', minute: '2-digit' }
          : { day: 'numeric', month: 'short', year: kind === 'year' ? 'numeric' : undefined },
      ),
    )
  return dates.get(key)!
}
function formatDate(date: Date, formatter: Intl.DateTimeFormat) {
  return Number.isNaN(date.getTime()) ? date.toString() : formatter.format(date)
}
export const time = (ts: number) => formatDate(new Date(ts), dateFormat('clock'))
export const ago = (ts: number) => {
  const now = new Date(),
    date = new Date(ts)
  if (now.toDateString() === date.toDateString()) return formatDate(date, dateFormat('clock'))
  return formatDate(date, date.getFullYear() === now.getFullYear() ? dateFormat('day') : dateFormat('year'))
}
export function CopyButton({ text, label = tr('Kopiuj') }: { text: string; label?: string }) {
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
      title={ok ? tr('Skopiowano') : label}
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
  const lang = child?.props?.className?.match(/language-([\w+#.-]+)/)?.[1]?.toLowerCase() || tr('tekst')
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
        {lang} · {lines.toLocaleString(locale())} {lineUnit(lines)}
      </span>
      <button
        className="icon wrap"
        title={tr('Zawijaj wiersze kodu')}
        aria-label={tr('Zawijaj wiersze kodu')}
        aria-pressed={wrap}
        onClick={() => setWrap(!wrap)}
      >
        <WrapText size={14} />
      </button>
      <CopyButton text={value} label={tr('Kopiuj kod')} />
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
          title={tr('Powiększ kod')}
          aria-label={tr('Powiększ kod')}
          onClick={() => enlarge(true)}
        >
          <Maximize2 size={14} />
        </button>
      </div>
      {body}
      {expanded && (
        <Modal title={tr('Podgląd kodu')} onClose={() => enlarge(false)} large>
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
      {href && <CopyButton text={href} label={tr('Kopiuj link')} />}
    </span>
  ),
  img: ({ alt }) => (
    <span>
      {tr('[Obraz')}
      {alt ? ' · ' + alt : ''}]
    </span>
  ),
  table: ({ children }) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
}
export const Prose = memo(function Prose({ text, live = false }: { text: string; live?: boolean }) {
  useLocale()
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
          <button
            title={tr('Zamknij')}
            aria-label={tr('Zamknij')}
            disabled={locked}
            className="icon"
            onClick={onClose}
          >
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
      title={wrap ? tr('Wyłącz zawijanie wierszy') : tr('Zawijaj długie wiersze')}
      aria-label={tr('Zawijaj wiersze')}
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
      {rows.length ? <div>{rows}</div> : <p>{tr('Brak tekstowej różnicy.')}</p>}
    </div>
  )
  const label: Record<string, string> = {
    add: tr('Nowy plik'),
    delete: tr('Usunięcie'),
    update: tr('Edycja'),
  }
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
          title={tr('Powiększ różnicę')}
          aria-label={tr('Powiększ różnicę')}
          onClick={() => enlarge(true)}
        >
          <Maximize2 size={14} />
        </button>
      </header>
      {show && (
        <>
          <div className="filepath">
            {label[file.kind] || tr('Różnica')} · {file.path}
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
            <CopyButton text={file.diff} label={tr('Kopiuj różnicę')} />
          </div>
          {table}
        </Modal>
      )}
    </div>
  )
}
