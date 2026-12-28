import {
  type ComponentPropsWithoutRef,
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import type { State } from '../shared.ts'
import './effects.css'

type Mode = 'ultra' | 'persistent'
const supported = (value: string): value is Mode => value === 'ultra' || value === 'persistent'
const previewEvent = 'luneta:preview-effect'
export function previewEffect(effort: string, full = false) {
  if (supported(effort)) window.dispatchEvent(new CustomEvent(previewEvent, { detail: { effort, full } }))
}

// A gated noise sweep is intentionally short and has no external audio assets.
function whoosh(mode: Mode) {
  try {
    const ctx = new AudioContext()
    const duration = mode === 'ultra' ? 0.76 : 1.04
    const sample = ctx.createBuffer(1, Math.round(ctx.sampleRate * duration), ctx.sampleRate)
    const channel = sample.getChannelData(0)
    for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1
    const sound = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      volume = ctx.createGain()
    sound.buffer = sample
    filter.type = 'bandpass'
    const now = ctx.currentTime
    filter.frequency.setValueAtTime(170, now)
    filter.frequency.exponentialRampToValueAtTime(mode === 'ultra' ? 2700 : 1400, now + duration * 0.72)
    filter.frequency.exponentialRampToValueAtTime(250, now + duration)
    volume.gain.setValueAtTime(0, now)
    volume.gain.linearRampToValueAtTime(0.075, now + duration * 0.6)
    volume.gain.linearRampToValueAtTime(0, now + duration)
    sound.connect(filter).connect(volume).connect(ctx.destination)
    sound.start()
    setTimeout(() => {
      void ctx.close().catch(() => {})
    }, 1500)
  } catch {
    /* Audio is optional. */
  }
}

// Perspective star dust. Draw a single batch of point sprites over a vector
// scene that is complete even on Windows installations without WebGL.
const vertex = `attribute vec4 seed;
uniform float t,loop,dpr;
uniform vec2 size;
varying vec4 tint;
void main(){
  float angle=seed.x*6.283185;
  float burst=smoothstep(.445,.91,t);
  float pull=smoothstep(.0,.36,t);
  float zoom=mix(1.0,.15,pull)+burst*(.9+seed.w);
  float a=angle+pull*.48+burst*seed.z*.3;
  vec2 pos=vec2(cos(a),sin(a))*zoom*sqrt(seed.y)*length(size)*.55;
  vec2 orbit=vec2(cos(a-t*5.),sin((a-t*5.)*2.)*.43);
  float travel=smoothstep(.08,.52,t)*(1.-smoothstep(.65,.98,t));
  pos=mix(pos,mix(pos*.34,orbit*min(min(size.x*.25,size.y*.35),130.*dpr)+pos*.13,travel),loop);
  pos.y+=size.y*.06;
  gl_Position=vec4(pos*2./size,0.,1.);
  gl_PointSize=(1.+5.*pow(seed.z,4.))*dpr;
  vec3 glow=mix(vec3(.15,.84,1.),vec3(1.,.64,.22),loop);
  tint=vec4(mix(glow,vec3(.64,.45,1.),seed.w),(.35+.65*seed.z)*smoothstep(0.,.13,t)*(1.-smoothstep(.61,1.,t)));
}`
const fragment = `precision mediump float;
varying vec4 tint;
void main(){
  float r=length(gl_PointCoord-.5)*2.;
  float light=1.-smoothstep(.1,1.,r);
  gl_FragColor=vec4((tint.rgb+light*light*.48)*light,light)*tint.a;
}`

const Stardust = memo(function Stardust({ mode, duration }: { mode: Mode; duration: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current!
    const gl = c.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' })
    if (!gl) return
    const context = gl.getExtension('WEBGL_lose_context')
    const program = gl.createProgram()
    const buffer = gl.createBuffer()
    if (!program || !buffer) return
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) continue
      gl.shaderSource(shader, src)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    let frame = 0
    function release() {
      cancelAnimationFrame(frame)
      gl!.deleteBuffer(buffer)
      gl!.deleteProgram(program)
      context?.loseContext()
    }
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return release
    const count = 750
    const data = Float32Array.from({ length: count * 4 }, () => Math.random())
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const seed = gl.getAttribLocation(program, 'seed')
    gl.enableVertexAttribArray(seed)
    gl.vertexAttribPointer(seed, 4, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    const dpr = Math.min(window.devicePixelRatio, 1.5)
    c.width = Math.max(1, Math.round(c.clientWidth * dpr))
    c.height = Math.max(1, Math.round(c.clientHeight * dpr))
    gl.viewport(0, 0, c.width, c.height)
    gl.uniform2f(gl.getUniformLocation(program, 'size'), c.width, c.height)
    gl.uniform1f(gl.getUniformLocation(program, 'dpr'), dpr)
    gl.uniform1f(gl.getUniformLocation(program, 'loop'), mode === 'persistent' ? 1 : 0)
    const time = gl.getUniformLocation(program, 't')
    const start = performance.now()
    const render = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform1f(time, t)
      gl.drawArrays(gl.POINTS, 0, count)
      if (t < 1) frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    return release
  }, [duration, mode])
  return <canvas ref={canvas} />
})

// Two closed lobes share a tangent. The highlights follow the actual curve.
const infinityPath =
  'M0 0 C-32 -36 -57 -66 -91 -58 C-159 -43 -143 65 -79 58 C-22 52 22 -52 79 -58 C143 -65 159 43 91 58 C57 66 32 36 0 0Z'
function InfinityMark({ mini = false }: { mini?: boolean }) {
  const id = useId()
  const ribbon = 'url(#' + id + ')'
  return (
    <g fill="none" strokeLinecap="round">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="-126" y1="51" x2="126" y2="-51">
          <stop stopColor="#ff9438" />
          <stop offset=".24" stopColor="#fff2ad" />
          <stop offset=".44" stopColor="#f09b4c" />
          <stop offset=".6" stopColor="#ffe1ac" />
          <stop offset=".8" stopColor="#dfc3ff" />
          <stop offset="1" stopColor="#9162fd" />
        </linearGradient>
      </defs>
      {!mini && (
        <g className="fx-streams" strokeWidth="2.2">
          <ellipse
            cx="-68"
            rx="74"
            ry="62"
            transform="rotate(20 -68 0)"
            pathLength="100"
            stroke="#ffca70"
          />
          <ellipse cx="68" rx="74" ry="62" transform="rotate(-20 68 0)" pathLength="100" stroke="#b396ff" />
        </g>
      )}
      <g className="fx-ribbon" stroke={ribbon}>
        <path d={infinityPath} strokeWidth={mini ? 31 : 12} />
        {!mini && (
          <>
            <path d={infinityPath} strokeWidth="23" opacity=".26" />
            <path d={infinityPath} transform="scale(1.14 1.2) rotate(4)" strokeWidth="1.2" opacity=".84" />
            <path d={infinityPath} transform="scale(.92 .81) rotate(-6)" opacity=".6" />
            <path
              d={infinityPath}
              transform="translate(0 -3)"
              stroke="#fffdd8"
              strokeWidth="2"
              opacity=".8"
            />
            <path d="M-16 17L16 -17" stroke="#451849" strokeWidth="18" opacity=".64" />
            <path d="M-26 27Q0 1 26 -27" stroke={ribbon} strokeWidth="12" />
            <path d="M-26 24Q0 -2 26 -30" stroke="#fff9e3" strokeWidth="2" />
          </>
        )}
      </g>
      <path
        className="fx-comet"
        d={infinityPath}
        pathLength="100"
        stroke="#fffde2"
        strokeDasharray=".1 99.9"
        strokeWidth={mini ? 49 : 11}
      />
    </g>
  )
}

function Nova() {
  const id = useId()
  const orbit = 'url(#' + id + 'o)'
  return (
    <g>
      <defs>
        <radialGradient id={id} cx=".46" cy=".42" r=".58">
          <stop stopColor="white" />
          <stop offset=".18" stopColor="#dcffff" />
          <stop offset=".44" stopColor="#78edff" />
          <stop offset=".67" stopColor="#437cfd" />
          <stop offset=".85" stopColor="#3d25b6" />
          <stop offset="1" stopColor="#bb99ff" />
        </radialGradient>
        <linearGradient id={id + 'o'} x1=".05" y1=".2" x2=".95" y2=".8">
          <stop stopColor="#16e5fe" />
          <stop offset=".32" stopColor="#fff" />
          <stop offset=".7" stopColor="#c0a7ff" />
          <stop offset="1" stopColor="#5946f3" />
        </linearGradient>
      </defs>
      <g className="fx-pulse" fill="none" stroke={orbit}>
        <circle r="86" strokeWidth="2" />
        <circle r="94" opacity=".46" />
      </g>
      <g className="fx-nova">
        <g fill="none" stroke={orbit} transform="rotate(-17)">
          <ellipse rx="168" ry="34" strokeWidth="1.2" opacity=".67" />
          <ellipse rx="149" ry="28" strokeWidth="3" />
          <ellipse rx="136" ry="22" />
          <circle cx="-149" r="4" fill="white" />
          <circle cx="168" r="2" fill="white" />
        </g>
        <circle r="57" fill={'url(#' + id + ')'} stroke={orbit} strokeWidth="2.5" />
        <g fill="none" stroke={orbit} transform="rotate(-17)">
          <path d="M-149 0 A149 28 0 1 0 149 0" strokeWidth="3" />
          <path d="M-136 0 A136 22 0 1 0 136 0" />
        </g>
        <g className="fx-spin" stroke={orbit} fill="none">
          <circle r="78" strokeDasharray="29 11 3 48" strokeWidth="1.6" />
          <circle r="71" strokeDasharray="1 4" opacity=".75" />
          <path
            d="M0 -91C3 -12 7 -5 105 0C7 5 3 12 0 91C-3 12 -7 5 -105 0C-7 -5 -3 -12 0 -91Z"
            fill="white"
            stroke="none"
          />
        </g>
      </g>
    </g>
  )
}
function Signal({ mode, agents, done = false }: { mode: Mode; agents: string[]; done?: boolean }) {
  return (
    <svg
      className={'fx-signal' + (done ? ' done' : '')}
      data-mode={mode}
      aria-hidden="true"
      viewBox="-160 -160 320 320"
      fill="none"
    >
      {done ? (
        <>
          <circle r="131" stroke="currentColor" strokeWidth="21" />
          <path
            d="M-63 0l42 43 86 -95"
            stroke="currentColor"
            strokeWidth="29"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength="1"
          />
        </>
      ) : mode === 'persistent' ? (
        <InfinityMark mini />
      ) : (
        <g>
          <circle r="70" fill="currentColor" opacity=".3" />
          <circle r="45" fill="currentColor" />
          <circle r="24" fill="#fff" />
          <g className="fx-orbit" stroke="currentColor">
            <circle r="118" strokeWidth="14" strokeDasharray="176 30 10 65 13 75" opacity=".78" />
            {agents.map((id, i) => (
              <g key={id} transform={'rotate(' + (i * 360) / agents.length + ')'}>
                <circle className="fx-satellite" cx="118" r="25" fill="var(--fx-second)" strokeWidth="9" />
              </g>
            ))}
          </g>
        </g>
      )}
    </svg>
  )
}

const Cinema = memo(function Cinema({
  mode,
  model,
  duration,
  particles,
  dialog,
  low,
}: {
  mode: Mode
  model?: string
  duration: number
  particles: boolean
  dialog: Element | null
  low: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (dialog) return
    const scene = ref.current!
    const chat = scene.closest('.chat')
    const scroll = chat?.querySelector<HTMLElement>('.chat-scroll')
    if (!scroll) return
    const place = () => {
      scene.style.top = scroll.offsetTop + 'px'
      scene.style.height = scroll.offsetHeight + 'px'
      const target = chat?.querySelector('.runline .running')?.getBoundingClientRect()
      if (!target) return
      const rect = scene.getBoundingClientRect()
      scene.style.setProperty('--fx-x', target.x + target.width / 2 - rect.x - rect.width / 2 + 'px')
      scene.style.setProperty('--fx-y', target.y + target.height / 2 - rect.y - rect.height * 0.44 + 'px')
    }
    place()
    const resize = new ResizeObserver(place)
    resize.observe(scroll)
    return () => resize.disconnect()
  }, [dialog])
  const scene = (
    <div ref={ref} className="fx-cinema" aria-hidden="true" data-mode={mode} data-low={low}>
      <div className="fx-cosmos">
        {particles && <Stardust mode={mode} duration={duration} />}
        <div className="fx-light" />
        <div className="fx-flare" />
      </div>
      <div className="fx-stage">
        <svg viewBox="-210 -118 420 236" fill="none">
          {mode === 'ultra' ? <Nova /> : <InfinityMark />}
        </svg>
      </div>
      <div className="fx-name">
        {/astra/i.test(model || '') ? 'ASTRA' : 'CODEX'}{' '}
        <strong>{mode === 'ultra' ? 'ULTRA' : 'PERSISTENT'}</strong>
      </div>
    </div>
  )
  return dialog ? createPortal(scene, dialog) : scene
})

function useMotion(eco: boolean) {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hidden, setHidden] = useState(document.hidden)
  const [battery, setBattery] = useState(false)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const reduce = () => setReduced(media.matches)
    const hide = () => setHidden(document.hidden)
    media.addEventListener('change', reduce)
    document.addEventListener('visibilitychange', hide)
    return () => {
      media.removeEventListener('change', reduce)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  useEffect(() => {
    if (!eco) return
    type Battery = EventTarget & { charging: boolean }
    const api = navigator as Navigator & { getBattery?: () => Promise<Battery> }
    let disposed = false,
      source: Battery | undefined
    const check = () => setBattery(source?.charging === false)
    void api
      .getBattery?.()
      .then((b) => {
        if (disposed) return
        source = b
        check()
        b.addEventListener('chargingchange', check)
      })
      .catch(() => {})
    return () => {
      disposed = true
      source?.removeEventListener('chargingchange', check)
    }
  }, [eco])
  return { hidden, reduced: reduced || (eco && battery) }
}

type Effect = {
  kind: 'start' | 'full' | 'select' | 'done'
  mode: Mode
  key: number
  duration: number
  dialog: Element | null
}
const seen = new Set<string>()
// Keep effect state on the panel so edits in the composer don't invalidate
// selectors on the entire conversation while Chromium checks ancestors.
export function ChatSurface({ s, children, ...props }: ComponentPropsWithoutRef<'main'> & { s: State }) {
  const panel = useRef<HTMLElement>(null)
  const [effect, show] = useState<Effect | null>(null)
  const [host, setHost] = useState<Element | null>(null)
  const { fx } = s.prefs
  const { hidden, reduced } = useMotion(fx.eco)
  const pending = !!s.approvals.length || hidden
  const start = s.fxStart
  const active = s.turns.find((t) => t.id === s.active)
  const mode = active && start?.id === active.id && supported(start.effort) ? start.effort : null
  const last = useRef<{ id: string; mode: Mode; tab: string } | null>(null)
  const completed =
    last.current && !s.active && s.turns.find((t) => t.id === last.current?.id)?.status === 'completed'
  useLayoutEffect(() => {
    show(null)
    last.current = null
  }, [s.tabId])
  useLayoutEffect(() => {
    if (pending) {
      show(null)
      return
    }
    if (effect?.kind === 'start' && (!mode || !fx.cinematic)) show(null)
    if (effect?.kind === 'done' && s.active) show(null)
  }, [pending, mode, s.active, fx.cinematic, effect?.kind])
  useLayoutEffect(() => {
    if (mode && start) {
      last.current = { id: start.id, mode, tab: s.tabId }
      if (seen.has(start.id)) return
      seen.add(start.id)
      if (seen.size > 100) seen.delete(seen.values().next().value!)
      if (
        Date.now() - start.at > 2400 ||
        pending ||
        !fx.cinematic ||
        document.querySelector('dialog[open]')
      )
        return
      show({
        kind: 'start',
        mode,
        key: performance.now(),
        duration: mode === 'ultra' ? 1500 : 1700,
        dialog: null,
      })
    } else if (!s.active && last.current) {
      const old = last.current
      last.current = null
      if (completed && old.tab === s.tabId && old.mode === 'persistent' && !pending && fx.border)
        show({ kind: 'done', mode: old.mode, key: performance.now(), duration: 1300, dialog: null })
    }
  }, [mode, start?.id, start?.at, s.tabId, s.active, completed, pending, fx.cinematic, fx.border])
  useLayoutEffect(() => {
    const chat = panel.current
    setHost(
      chat?.querySelector(effect?.kind === 'done' ? '.chat-head .agent' : '.runline .running') ?? null,
    )
  }, [s.tabId, s.active, mode, effect?.kind])
  useEffect(() => {
    function preview(event: Event) {
      const { effort, full } = (event as CustomEvent).detail
      if (!supported(effort) || pending || (!full && !fx.preview)) return
      show({
        kind: full ? 'full' : 'select',
        mode: effort,
        key: performance.now(),
        duration: full ? (effort === 'ultra' ? 1500 : 1700) : 500,
        dialog: full ? document.querySelector('dialog[open]') : null,
      })
    }
    window.addEventListener(previewEvent, preview)
    return () => window.removeEventListener(previewEvent, preview)
  }, [fx.preview, pending])
  useEffect(() => {
    if (!effect) return
    const timer = setTimeout(() => show(null), reduced && effect.kind === 'start' ? 420 : effect.duration)
    const close = () => show(null)
    effect.dialog?.addEventListener('close', close)
    return () => {
      clearTimeout(timer)
      effect.dialog?.removeEventListener('close', close)
    }
  }, [effect, reduced])
  const high = fx.intensity === 'high' && !reduced
  const cinema = effect && (effect.kind === 'start' || effect.kind === 'full') && !pending
  useEffect(() => {
    if (cinema && effect && fx.sound && !reduced) whoosh(effect.mode)
  }, [effect, cinema, fx.sound, reduced])
  const done = effect?.kind === 'done'
  const signal = done ? effect.mode : mode
  const agents =
    active?.agents?.filter((a) => a.status === 'running' || a.status === 'pendingInit').map((a) => a.id) ??
    []
  return (
    <main
      {...props}
      ref={panel}
      className="chat"
      data-welcome={!s.turns.length}
      data-play={effect?.kind}
      data-live={pending ? undefined : (mode ?? undefined)}
      data-border={fx.border}
      data-still={reduced || hidden}
      data-low={!high}
      data-particles={high && fx.particles}
    >
      {children}
      {cinema && (
        <Cinema
          key={effect.key}
          mode={effect.mode}
          model={
            (effect.kind === 'start' && start?.model) ||
            s.model ||
            s.draft.model ||
            s.models.find((m) => m.default)?.name
          }
          duration={effect.duration}
          particles={high && fx.particles}
          low={!high}
          dialog={effect.dialog}
        />
      )}
      {!pending &&
        signal &&
        host &&
        createPortal(
          <Signal
            mode={signal}
            done={done}
            agents={fx.map ? Array.from(new Set(agents)).slice(0, 8) : []}
          />,
          host,
        )}
    </main>
  )
}
