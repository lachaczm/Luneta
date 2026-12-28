import { tr } from '../i18n.ts'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  BrainCircuit,
  Cpu,
  Clock3,
  Check,
  ChevronDown,
  Infinity as Infinite,
  SlidersHorizontal,
} from 'lucide-react'

type Choice = { key: string; label: string; level?: string; description?: string }
type Kind = 'model' | 'effort' | 'turn'
interface Props {
  label: string
  kind: Kind
  items: Choice[]
  value: string
  change: (key: string) => void
  disabled?: boolean
}
const levels: Record<string, number> = {
  none: 0,
  minimal: 1,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 5,
  ultra: 6,
}
function Meter({ level }: { level: string }) {
  if (level === 'persistent') return <Infinite size={18} />
  if (!Object.hasOwn(levels, level)) return <SlidersHorizontal size={16} />
  return (
    <svg viewBox="0 0 22 18" width="21" height="18" fill="currentColor">
      {[4, 6, 8, 10, 12, 15].map((h, i) => (
        <rect
          key={h}
          x={0.6 + i * 3.65}
          y={16.5 - h}
          width="2.45"
          height={h}
          rx="1.2"
          opacity={i < levels[level] ? 1 : 0.21}
        />
      ))}
    </svg>
  )
}
function fold(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/ł/g, 'l')
}
export function Selector({ kind, items, label, value, change, disabled = false }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const typeahead = useRef({ prefix: '', at: 0 })
  const id = useId()
  const selected = Math.max(
    0,
    items.findIndex((i) => i.key === value),
  )
  const current = items[selected]?.label || label
  const [shown, show] = useState(false)
  const [cursor, move] = useState(0)
  const index = Math.max(0, Math.min(cursor, items.length - 1))
  const [keyboard, usingKeys] = useState(false)
  const locked = disabled || items.length < 2
  const open = shown && !locked
  const Icon = kind === 'model' ? Cpu : kind === 'turn' ? Clock3 : BrainCircuit
  const display = (i: number, keys: boolean) => {
    usingKeys(keys)
    typeahead.current = { at: 0, prefix: '' }
    move(i)
    show(true)
  }
  const choose = (i: number) => {
    if (!items[i] || locked) return
    show(false)
    if (items[i].key !== value || kind === 'effort') change(items[i].key)
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (locked) show(false)
  }, [locked])
  useLayoutEffect(() => {
    if (!open) return
    const node = trigger.current!,
      panel = menu.current!
    const position = () => {
      const r = node.getBoundingClientRect()
      if (!r.width || !r.height) {
        show(false)
        return
      }
      const pad = 12,
        gap = 8
      const above = r.top - pad - gap - 48,
        below = innerHeight - r.bottom - gap - pad
      const up = kind === 'turn' ? above > below && below < 290 : above >= 170 || above >= below
      const width = Math.min(
        innerWidth - 2 * pad,
        kind === 'turn'
          ? Math.max(r.width, 316)
          : kind === 'effort'
            ? 270
            : Math.max(260, Math.min(380, r.width + 80)),
      )
      const x = kind === 'turn' ? r.right - width : r.left
      const left = Math.round(Math.max(pad, Math.min(innerWidth - width - pad, x)))
      panel.dataset.side = up ? 'above' : 'below'
      Object.assign(panel.style, {
        width: width + 'px',
        left: left + 'px',
        maxHeight: Math.max(105, Math.min(422, up ? above : below)) + 'px',
        top: up ? 'auto' : Math.round(r.bottom + gap) + 'px',
        bottom: up ? Math.round(innerHeight - r.top + gap) + 'px' : 'auto',
      })
    }
    const outside = (e: PointerEvent) => {
      if (!node.contains(e.target as Node) && !panel.contains(e.target as Node)) show(false)
    }
    const dismiss = () => show(false)
    position()
    const observer = new ResizeObserver(position)
    observer.observe(node)
    const parent = node.closest('.chat, .inspect')
    if (parent) observer.observe(parent)
    window.addEventListener('resize', position)
    window.addEventListener('blur', dismiss)
    document.addEventListener('pointerdown', outside, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', dismiss)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [open, kind])
  useLayoutEffect(() => {
    if (open) options.current?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [index, open])
  function key(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
    const k = e.key
    if (k === 'Tab') {
      show(false)
      return
    }
    if (k === 'Escape' && !open) return
    if (['Enter', ' ', 'Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(k)) {
      e.stopPropagation()
      e.preventDefault()
      if (k === 'Escape') {
        show(false)
        return
      }
      if (k === 'Enter' || k === ' ') {
        if (!e.repeat) open ? choose(index) : display(selected, true)
        return
      }
      const start = open ? index : selected
      const n =
        k === 'Home'
          ? 0
          : k === 'End'
            ? items.length - 1
            : !open
              ? selected
              : start + (k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : k === 'PageDown' ? 6 : -6)
      display(Math.max(0, Math.min(n, items.length - 1)), true)
    } else if (k.length === 1 && !e.altKey) {
      e.preventDefault()
      const time = Date.now(),
        prev = typeahead.current
      const prefix = (open && time - prev.at < 750 ? prev.prefix : '') + fold(k)
      const match = items.findIndex((i) => fold(i.label).startsWith(prefix))
      if (match >= 0) {
        display(match, true)
        typeahead.current = { prefix, at: time }
      }
    }
  }
  if (locked)
    return (
      <span
        className={'selector constant ' + kind + (disabled ? ' inactive' : '')}
        data-level={items[selected]?.level}
        aria-label={label + ' · ' + current}
        title={
          kind === 'model' && !disabled
            ? current + ' ' + tr('· Jedyny model w profilu')
            : label + ' · ' + current
        }
      >
        {kind === 'effort' ? <Meter level={items[selected]?.level || ''} /> : <Icon size={15} />}
        <span>{current}</span>
      </span>
    )
  return (
    <>
      <button
        type="button"
        className={'selector pick-choice ' + kind}
        data-level={items[selected]?.level}
        title={items[selected]?.description || current}
        ref={trigger}
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + '-' + index : undefined}
        onKeyDown={key}
        onBlur={() => show(false)}
        onClick={() => (open ? show(false) : display(selected, false))}
      >
        {kind === 'effort' ? <Meter level={items[selected]?.level || ''} /> : <Icon size={15} />}
        <span>{current}</span>
        <ChevronDown className="caret-icon" size={14} />
      </button>
      {open &&
        createPortal(
          <div ref={menu} className={'choice-pop ' + kind} onMouseDown={(e) => e.preventDefault()}>
            <div className="choice-heading">
              <Icon size={15} />
              {label}
            </div>
            <div className="choice-list" id={id} role="listbox" aria-label={label} ref={options}>
              {items.map((item, i) => (
                <div
                  id={id + '-' + i}
                  key={item.key}
                  title={item.description || item.label}
                  data-level={item.level}
                  role="option"
                  aria-selected={i === selected}
                  className={
                    'choice-row' +
                    (keyboard && index === i ? ' navigating' : '') +
                    (kind === 'effort' && !item.key && !item.level ? ' profile' : '')
                  }
                  onPointerMove={() => {
                    usingKeys(false)
                    move(i)
                  }}
                  onClick={() => choose(i)}
                >
                  <span className="choice-symbol" aria-hidden="true">
                    {kind === 'effort' ? <Meter level={item.level ?? item.key} /> : <Icon size={16} />}
                  </span>
                  <span className="choice-text">{item.label}</span>
                  {i === selected && <Check className="choice-check" size={16} aria-hidden="true" />}
                </div>
              ))}
            </div>
            {kind === 'effort' && items[index]?.description && (
              <div className="choice-description" aria-live="polite">
                {items[index].description}
              </div>
            )}
          </div>,
          document.getElementById('app')!,
        )}
    </>
  )
}
