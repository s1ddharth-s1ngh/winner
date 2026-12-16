import { useId, type CSSProperties } from 'react'
import { focusStage } from '../domain/focus'

const SPARKLES = [{ x: 48, y: 73 }, { x: 225, y: 89 }, { x: 65, y: 184 }, { x: 215, y: 178 }]
const RAY_LENGTHS = [26, 14, 20, 12, 26, 14, 20, 12, 26, 14, 20, 12]
const EYES = [{ x: 122, y: 126 }, { x: 158, y: 126 }]
const sparkle = (x: number, y: number) => `M${x} ${y - 5} Q${x} ${y} ${x + 5} ${y} Q${x} ${y} ${x} ${y + 5} Q${x} ${y} ${x - 5} ${y} Q${x} ${y} ${x} ${y - 5}`

/**
 * A code-native illustration: stays crisp and follows reduced-motion settings.
 * It grows in four stages (spark, glow, shine, bright) plus a fully grown one. Each stage adds sparkles,
 * rays and a bigger smile, and plays a one-shot bounce with a burst of sparks. `progress` drives the smooth ring and size.
 */
export function FocusStar({ progress, resting = false, idle = false, small = false, compact = false }: { progress: number; resting?: boolean; idle?: boolean; small?: boolean; compact?: boolean }) {
  const id = useId().replace(/:/g, '')
  const p = Math.max(0, Math.min(1, progress))
  const stage = focusStage(p)
  const bursts = stage === 4 ? 14 : 8
  const sparkles = Math.min(SPARKLES.length, stage + 1)
  const rays = resting || idle ? 0 : stage >= 2 ? [0, 0, .14, .22, .34][stage] : 0
  return <svg viewBox="0 0 280 250" role="img" aria-label={idle ? 'Your little star is waiting' : resting ? 'Your little star is resting' : stage === 4 ? 'Your little star is fully grown' : 'Your little star is growing'} className={small ? 'h-32 w-36 shrink-0' : compact ? 'mx-auto h-44 w-full max-w-60' : 'mx-auto h-60 w-full max-w-72'}>
    <defs>
      <radialGradient id={`${id}-halo`}><stop stopColor="#f7ca77" stopOpacity=".34" /><stop offset=".55" stopColor="#d79ad9" stopOpacity=".1" /><stop offset="1" stopColor="#f7ca77" stopOpacity="0" /></radialGradient>
      <linearGradient id={`${id}-star`} x2=".7" y2="1"><stop stopColor="#fff6c9" /><stop offset=".5" stopColor="#ffd977" /><stop offset="1" stopColor="#f0a257" /></linearGradient>
    </defs>

    <circle cx="140" cy="125" r="112" fill={`url(#${id}-halo)`} opacity={idle ? .35 : .45 + p * .55} className={resting || idle ? '' : 'focus-breathe'} />
    <g className="focus-rays" style={{ opacity: rays, transition: 'opacity 1s ease' }}>
      {RAY_LENGTHS.map((len, i) => <line key={i} x1="140" y1="53" x2="140" y2={53 - len} stroke="#ffe9b0" strokeWidth="3" strokeLinecap="round" transform={`rotate(${i * 30} 140 125)`} />)}
    </g>
    <ellipse cx="140" cy="214" rx={26 + p * 24} ry="5" fill="#f8c773" opacity={idle ? .08 : .14 + p * .08} style={{ transition: 'all 1s linear' }} />

    {/* Ring: the dashes are the full path, the bright arc is the progress and the dot is its head. */}
    <circle cx="140" cy="125" r="97" fill="none" stroke="#ffffff" strokeOpacity=".12" strokeWidth={small ? 3 : 2} strokeDasharray="2 9" strokeLinecap="round" />
    {!idle && <>
      <circle cx="140" cy="125" r="97" fill="none" stroke="#f8d895" strokeOpacity=".85" strokeWidth={small ? 6 : 3.5} strokeLinecap="round" strokeDasharray={`${p * 609.5} 610`} transform="rotate(-90 140 125)" style={{ transition: 'stroke-dasharray 1s linear' }} />
      <g style={{ transformOrigin: '140px 125px', transform: `rotate(${p * 360}deg)`, transition: 'transform 1s linear' }}>
        <circle cx="140" cy="28" r={small ? 11 : 9} fill="#ffd977" opacity=".35" />
        <circle cx="140" cy="28" r={small ? 6 : 4.5} fill="#fff6d6" />
      </g>
    </>}

    <g className={resting ? '' : 'focus-orbit'}>
      {SPARKLES.map(({ x, y }, i) =>
        <path key={i} d={sparkle(x, y)} fill="#ffe8b3" opacity={i < sparkles ? idle ? .35 : .4 + p * .55 : 0} className={resting ? '' : 'focus-twinkle'} style={{ animationDelay: `${i * .8}s`, transition: 'opacity .8s ease' }} />)}
    </g>

    <g key={`burst-${stage}-${idle}`}>
      {!idle && !resting && Array.from({ length: bursts }, (_, i) =>
        <circle key={i} cx="140" cy="125" r={i % 2 ? 2.5 : 3.5} fill={i % 3 ? '#ffe49a' : '#ffffff'} opacity="0" className="focus-burst" style={{ '--a': `${i * (360 / bursts)}deg`, animationDelay: `${(i % 3) * 60}ms` } as CSSProperties} />)}
    </g>

    <g style={{ transformOrigin: '140px 125px', transform: `scale(${idle ? .78 + p * .16 : .6 + p * .34})`, transition: 'transform 1s linear' }}>
      <g className={resting ? '' : 'focus-float'}>
        <g key={`pop-${stage}-${idle}`} className={idle ? '' : 'focus-pop'} opacity={idle ? .82 : 1}>
          <path d="M130 55 Q140 36 150 55 L167 91 L206 96 Q228 98 211 115 L182 143 L189 184 Q192 204 174 194 L140 175 L106 194 Q88 204 91 184 L98 143 L69 115 Q52 98 74 96 L113 91Z" fill={`url(#${id}-star)`} stroke="#fff0bd" strokeWidth="2" strokeLinejoin="round" />
          <path d="M120 88 L135 58" stroke="#fff9dc" strokeWidth="5" strokeLinecap="round" opacity=".6" />
          {resting
            ? <g stroke="#704d45" strokeWidth="3" fill="none" strokeLinecap="round"><path d="M117 125q5 5 10 0" /><path d="M153 125q5 5 10 0" /></g>
            : <g fill="#704d45">{EYES.map(({ x, y }) => <g key={x} className="focus-blink"><ellipse cx={x} cy={y} rx="3.2" ry="4.8" /><circle cx={x + 1.2} cy={y - 1.8} r="1.1" fill="#fff" /></g>)}</g>}
          <ellipse cx="112" cy="137" rx="8" ry="4" fill="#ef9994" opacity=".55" /><ellipse cx="168" cy="137" rx="8" ry="4" fill="#ef9994" opacity=".55" />
          {stage >= 3 && !resting
            ? <path d="M131 138 Q140 152 149 138Z" fill="#986654" stroke="#986654" strokeWidth="2" strokeLinejoin="round" />
            : <path d={stage >= 2 && !resting ? 'M132 138 Q140 148 148 138' : 'M135 139 Q140 143 145 139'} fill="none" stroke="#986654" strokeWidth="2.5" strokeLinecap="round" />}
        </g>
      </g>
    </g>

    {resting && [0, 1, 2].map((i) => <text key={i} x={186 + i * 9} y={78 - i * 12} fontSize={13 + i * 3} fontWeight="700" fill="#f7e3a7" className="focus-zzz" style={{ animationDelay: `${i * .9}s` }}>z</text>)}
  </svg>
}
