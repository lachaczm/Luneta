import { memo, useId } from 'react'
/** A small observatory on a ridge, drawn in layers. Uses the current theme's horizon. */
export const Sky = memo(function Sky() {
  const id = useId()
  const wave = (n: number) => {
    const x = Math.sin(432.83 * n + 71.19) * 13971.23
    return x - Math.floor(x)
  }
  const grove = (start: number, end: number, base: number, n: number, scale: number) =>
    Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1),
        x = start + (end - start) * t
      const h = (0.46 + wave(i + start) * 0.74) * scale * (0.6 + 0.4 * Math.sin(Math.PI * t))
      return (
        <use
          key={i}
          href={'#' + id + '-spruce'}
          transform={'translate(' + x + ' ' + (base + Math.sin(t * 8) * 5) + ') scale(' + h + ')'}
        />
      )
    })
  return (
    <svg viewBox="0 0 760 280" className="sky" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={id + '-halo'}>
          <stop stopColor="#7274ff" stopOpacity=".46" />
          <stop offset="1" stopColor="#6664fb" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + '-atmos'} x1="0" x2="0.2" y1="0" y2="1">
          <stop stopColor="var(--zenith)" />
          <stop offset=".5" stopColor="var(--dusk)" />
          <stop offset=".84" stopColor="#f198a7" />
          <stop offset="1" stopColor="#ffd7a4" />
        </linearGradient>
        <linearGradient id={id + '-lake'} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#df9fce" />
          <stop offset=".3" stopColor="#927af1" />
          <stop offset="1" stopColor="#4746a0" />
        </linearGradient>
        <linearGradient id={id + '-light'}>
          <stop stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id={id + '-dome'}>
          <stop stopColor="#f9daed" />
          <stop offset=".22" stopColor="#aea9ff" />
          <stop offset=".5" stopColor="#807bed" />
          <stop offset="1" stopColor="#312a7e" />
        </linearGradient>
        <linearGradient id={id + '-fog'}>
          <stop stopColor="#ab93ed" />
          <stop offset=".53" stopColor="#f69da1" />
          <stop offset="1" stopColor="#ac79df" />
        </linearGradient>
        <path
          id={id + '-spruce'}
          d="M0 -47 L-6 -30 -3 -32 -11 -19 -6 -21 -16 -6 -6 -9 -18 1 -2 0 -2 6 2 6 2 0 16 1 7 -8 16 -6 6 -21 11 -19 3 -32 6 -30Z"
        />
        <path id={id + '-star'} d="M0 -7 Q.5 -.8 5 0 Q.5 .6 0 7 Q-.6 .8 -5 0 Q-.6 -.8 0 -7Z" />
        <clipPath id={id + '-vault'}>
          <path d="M82 220Q112 181 164 160Q192 105 264 95A146 146 0 0 1 505 91Q594 111 624 163Q656 166 698 228L380 257Z" />
        </clipPath>
      </defs>
      <ellipse cx="372" cy="147" rx="331" ry="134" fill={'url(#' + id + '-halo)'} opacity=".65" />
      <g clipPath={'url(#' + id + '-vault)'}>
        <path fill={'url(#' + id + '-atmos)'} d="M50 0H712V260H50z" />
        <circle cx="335" cy="98" r="79" fill="#d0cbff" opacity=".085" />
        <circle cx="335" cy="98" r="57" fill="#e1edff" opacity=".12" />
        <path d="M346 56A42 42 0 1 0 374 117A42 42 0 0 1 346 56" fill="#fffae7" />
        <path
          d="M0 150 Q82 122 131 137 Q163 108 191 123 Q205 139 260 137 Q228 146 209 146 H19 M407 141Q439 143 451 133Q474 117 510 133Q539 142 628 132L630 149Z"
          fill="#ffc2be"
          opacity=".5"
        />
        {Array.from({ length: 86 }, (_, i) => (
          <circle
            key={i}
            className={i % 5 ? undefined : 'sky-twinkle'}
            style={i % 5 ? undefined : { animationDelay: -wave(i + 300) * 4 + 's' }}
            cx={100 + 560 * wave(i)}
            cy={24 + 119 * wave(i + 200)}
            r={0.5 + wave(i + 100) * 1.1}
            fill="#eefaff"
            opacity={0.28 + wave(i) * 0.67}
          />
        ))}
        <g fill="#fff" className="sky-twinkle">
          <use href={'#' + id + '-star'} x="400" y="61" />
          <use href={'#' + id + '-star'} x="281" y="111" />
          <use href={'#' + id + '-star'} x="357" y="92" />
          <use href={'#' + id + '-star'} x="475" y="94" />
        </g>
        <path
          fill={'url(#' + id + '-fog)'}
          d="M75 186L205 141L252 167L297 151L322 174L356 150L377 167L392 160L454 184L575 151L656 201L120 240Z"
        />
        <path
          d="M123 186L190 158L219 165L266 133L294 156L319 164L356 191L408 149L424 136L473 173L523 128L609 183L677 191V238H92Z"
          fill="#7666ca"
        />
        <path
          d="M238 152L266 133L293 155L270 146L276 158L258 148L250 152L253 145ZM387 166L424 136L443 151L425 147L431 157L417 146Z"
          fill="#fac5db"
        />
        <path
          d="M158 165L195 132L211 144L250 163L284 179L316 174L348 189L372 191L423 170L451 161L483 179L571 140L695 208V254H80Z"
          fill="#544eae"
        />
        <path
          d="M68 168L180 158L231 182L298 190L328 201L387 197L440 183L550 185L623 164L656 191L718 232H77Z"
          fill="#383487"
        />
        <path fill={'url(#' + id + '-lake)'} d="M182 201H555V257H182Z" />
        <g stroke="#ffdcba" strokeLinecap="round" opacity=".78">
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d={'M' + (302 + wave(i) * 32) + ' ' + (204 + i * 3) + 'h' + (5 + wave(i + 2) * 46)}
            />
          ))}
        </g>
      </g>
      <path d="M96 165 Q274 4 619 62" className="orbit" strokeDasharray="2 7" strokeLinecap="round" />
      <path d="M80 130Q180 56 304 56M408 35Q519 11 620 77" className="orbit" opacity=".35" />
      <g fill="var(--sky)">
        <use href={'#' + id + '-star'} x="225" y="59" />
        <use href={'#' + id + '-star'} x="547" y="73" />
        <use href={'#' + id + '-star'} x="632" y="120" />
        <use href={'#' + id + '-star'} x="127" y="143" />
        <circle cx="164" cy="89" r="2.7" />
        <circle cx="586" cy="57" r="3.5" />
        <circle cx="513" cy="21" r="1.7" />
      </g>
      <g stroke={'url(#' + id + '-light)'} strokeWidth="2" strokeLinecap="round">
        <path className="sky-shoot" d="M268 27L186 78" />
        <path className="sky-shoot second" d="M519 12L419 72" />
      </g>
      <g fill="#302977">
        {grove(125, 263, 211, 27, 0.73)}
        {grove(505, 642, 196, 27, 0.8)}
      </g>
      <path
        d="M78 219 Q139 175 219 202L324 219Q178 237 78 219ZM373 221Q453 160 560 182L621 217Z"
        fill="#272568"
      />
      <g transform="translate(437 83)">
        <path d="M-25 98V79L-14 65H26V105" fill="#39358d" />
        <path d="M-30 79L-13 62H22V67H-11L-22 79Z" fill="#191b4b" />
        <path d="M0 114V49A44 44 0 0 1 88 49V117Z" fill={'url(#' + id + '-dome)'} />
        <path d="M43 5Q15 20 18 49H31Q30 19 47 5" fill="#14183f" />
        <g className="sky-lens">
          <path d="M27 37L-30 10" stroke="#1b205b" strokeWidth="14" />
          <path d="M29 33L-27 6" stroke="#b3c2ff" strokeWidth="5" />
          <path d="M-27 0L-36 19M-16 8L-23 23" stroke="#272764" strokeWidth="5" />
        </g>
        <path d="M-5 47H93V53H-5Z" fill="#151948" />
        <path d="M-5 53H93V55H-5Z" fill="#f3b4cf" />
        <path d="M0 55H88V101H0Z" fill="#393182" />
        <path d="M0 55H36V110H0Z" fill="#9184ed" />
        <g fill="#ffdc94">
          {[-17, -7, 7, 18, 40, 52, 64, 76].map((x, i) => (
            <rect key={x} x={x} y={i < 2 ? 84 : 65} width="6" height="10" rx="1" />
          ))}
        </g>
        <path d="M0 84H88V89H0Z" fill="#272460" />
        <path d="M15 90H24V108H15Z" fill="#ffb57d" />
      </g>
      <path d="M344 233Q426 157 555 183L675 225Z" fill="#201e5c" />
      <g fill="#171943">
        {grove(84, 224, 220, 19, 1.08)}
        {grove(546, 682, 220, 26, 1.14)}
      </g>
      <path
        d="M27 228Q96 198 180 215T324 244Q419 239 471 209Q511 191 576 205L738 229Q361 298 27 228Z"
        fill="var(--foreground)"
      />
      <g fill="var(--foreground)">
        {grove(73, 222, 230, 14, 0.91)}
        {grove(540, 677, 227, 11, 0.88)}
        <use href={'#' + id + '-spruce'} transform="translate(133 228) scale(1.7)" />
        <use href={'#' + id + '-spruce'} transform="translate(604 221) scale(1.54)" />
      </g>
      <path
        d="M455 181Q395 199 448 202T416 222Q402 228 421 232Q477 241 376 263H317Q465 239 397 236T434 213Q473 206 440 205T455 181Z"
        fill="#7876e7"
      />
      <path d="M455 181Q395 199 448 202T416 222" stroke="#ffb790" strokeWidth="2" />
    </svg>
  )
})
