import { useId } from 'react'

/** A code-native illustration: stays crisp and follows reduced-motion settings. */
export function FocusStar({ progress, resting = false, small = false, compact = false }: { progress: number; resting?: boolean; small?: boolean; compact?: boolean }) {
  const id = useId().replace(/:/g, '')
  const p = Math.max(0, Math.min(1, progress))
  return <svg viewBox="0 0 280 250" role="img" aria-label={resting ? 'Your little star is resting' : 'Your little star is growing'} className={small ? 'h-24 w-28 shrink-0' : compact ? 'mx-auto h-40 w-full max-w-56' : 'mx-auto h-56 w-full max-w-72'}>
    <defs>
      <radialGradient id={`${id}-halo`}><stop stopColor="#f7ca77" stopOpacity=".25" /><stop offset="1" stopColor="#f7ca77" stopOpacity="0" /></radialGradient>
      <linearGradient id={`${id}-star`} x2=".7" y2="1"><stop stopColor="#fff2b8" /><stop offset=".5" stopColor="#ffd977" /><stop offset="1" stopColor="#efa85b" /></linearGradient>
    </defs>
    <circle cx="140" cy="125" r="110" fill={`url(#${id}-halo)`} opacity={.5 + p * .5} />
    <ellipse cx="140" cy="210" rx={30 + p * 17} ry="5" fill="#f8c773" opacity=".12" />
    {!small && <>
      <circle cx="140" cy="125" r="97" fill="none" stroke="#ffffff" strokeOpacity=".09" strokeDasharray="2 9" />
      <circle cx="140" cy="125" r="97" fill="none" stroke="#f8d895" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${p * 610} 610`} transform="rotate(-90 140 125)" className="transition-all duration-1000" />
    </>}
    {[{ x: 48, y: 73 }, { x: 225, y: 89 }, { x: 65, y: 184 }, { x: 215, y: 178 }].map(({ x, y }, i) =>
      <path key={i} d={`M${x} ${y - 5} Q${x} ${y} ${x + 5} ${y} Q${x} ${y} ${x} ${y + 5} Q${x} ${y} ${x - 5} ${y} Q${x} ${y} ${x} ${y - 5}`} fill="#ffe8b3" opacity={.35 + p * .55} className={resting ? '' : 'focus-twinkle'} style={{ animationDelay: `${i * .8}s` }} />)}
    <g style={{ transformOrigin: '140px 125px', transform: `scale(${.64 + p * .36})`, transition: 'transform 1.5s ease' }}>
      <g className={resting ? '' : 'focus-float'}>
        <path d="M130 55 Q140 36 150 55 L167 91 L206 96 Q228 98 211 115 L182 143 L189 184 Q192 204 174 194 L140 175 L106 194 Q88 204 91 184 L98 143 L69 115 Q52 98 74 96 L113 91Z" fill={`url(#${id}-star)`} stroke="#fff0bd" strokeWidth="2" />
        <path d="M120 88 L135 58" stroke="#fff9dc" strokeWidth="5" strokeLinecap="round" opacity=".6" />
        {resting ? <g stroke="#704d45" strokeWidth="3" fill="none" strokeLinecap="round"><path d="M117 125q5 5 10 0" /><path d="M153 125q5 5 10 0" /></g> : <g fill="#704d45"><ellipse cx="122" cy="126" rx="3" ry="4.5" /><ellipse cx="158" cy="126" rx="3" ry="4.5" /></g>}
        <ellipse cx="112" cy="137" rx="8" ry="4" fill="#ef9994" opacity=".55" /><ellipse cx="168" cy="137" rx="8" ry="4" fill="#ef9994" opacity=".55" />
        <path d="M134 139 Q140 145 146 139" fill="none" stroke="#986654" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </g>
  </svg>
}
