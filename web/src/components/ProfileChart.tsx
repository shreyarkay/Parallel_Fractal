import * as d3 from 'd3'
import { useMemo, useState } from 'react'
import { AxisBottom, AxisLeft, ChartFrame, GridY, Tooltip } from './chart'

export interface ProfileSeries {
  key: string
  label: string
  values: (number | null)[]
  color: string
  width?: number
  dash?: string
  fill?: boolean
  mask?: boolean[]
  opacity?: number
}

/** Elevation profile chart: along-track distance (km) vs elevation (m) with a synchronised crosshair. */
export default function ProfileChart({ series, height = 220, spacing = 60, animateKey, yPad = 0.12, demean = false, compact = false }: {
  series: ProfileSeries[]
  height?: number
  spacing?: number
  animateKey?: string | number
  yPad?: number
  demean?: boolean
  compact?: boolean
}) {
  const [hover, setHover] = useState<{ i: number; cx: number; cy: number } | null>(null)
  const data = useMemo(() => series.map((s) => {
    if (!demean) return s
    const v = s.values.filter((x): x is number => x != null)
    const m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)
    return { ...s, values: s.values.map((x) => (x == null ? null : x - m)) }
  }), [series, demean])
  const n = Math.max(...data.map((s) => s.values.length), 2)

  return (
    <ChartFrame height={height}>
      {(w, h) => {
        const m = compact ? { t: 10, r: 8, b: 22, l: 38 } : { t: 18, r: 12, b: 30, l: 46 }
        const all = data.flatMap((s) => s.values.filter((v): v is number => v != null))
        let [lo, hi] = d3.extent(all) as [number, number]
        if (lo === undefined) { lo = 0; hi = 1 }
        const pad = Math.max((hi - lo) * yPad, 2)
        const x = d3.scaleLinear().domain([0, ((n - 1) * spacing) / 1000]).range([m.l, w - m.r])
        const y = d3.scaleLinear().domain([lo - pad, hi + pad]).range([h - m.b, m.t]).nice(5)
        const yt = y.ticks(compact ? 3 : 5)
        const xt = x.ticks(compact ? 4 : 8)
        const line = d3.line<number | null>().defined((v) => v != null).x((_, i) => x((i * spacing) / 1000)).y((v) => y(v as number)).curve(d3.curveMonotoneX)
        const area = d3.area<number | null>().defined((v) => v != null).x((_, i) => x((i * spacing) / 1000)).y0(h - m.b).y1((v) => y(v as number)).curve(d3.curveMonotoneX)
        const onMove = (e: React.PointerEvent<SVGRectElement>) => {
          const r = (e.currentTarget as SVGRectElement).getBoundingClientRect()
          const km = x.invert(e.clientX - r.left + m.l)
          const i = Math.max(0, Math.min(n - 1, Math.round((km * 1000) / spacing)))
          setHover({ i, cx: e.clientX, cy: e.clientY })
        }
        return (
          <>
            <svg width={w} height={h}>
              <defs>
                {data.filter((s) => s.fill).map((s) => (
                  <linearGradient key={s.key} id={`pf-${s.key}`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
                    <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
                  </linearGradient>
                ))}
              </defs>
              <GridY scale={y} ticks={yt} x1={m.l} x2={w - m.r} />
              <AxisLeft scale={y} x={m.l} ticks={yt} format={(v) => `${v}`} title={compact ? undefined : demean ? 'Δ elevation (m)' : 'Elevation (m)'} />
              <AxisBottom scale={x} y={h - m.b} ticks={xt} format={(v) => `${v}`} title={compact ? undefined : 'km along track'} width={w - m.r} />
              {data.map((s) => s.fill && (
                <path key={`a-${s.key}-${animateKey}`} d={area(s.values) ?? ''} fill={`url(#pf-${s.key})`} className="fade-in" />
              ))}
              {data.map((s) => (
                <path
                  key={`l-${s.key}-${animateKey}`}
                  d={line(s.values) ?? ''}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.width ?? 1.6}
                  strokeDasharray={s.dash}
                  strokeOpacity={s.opacity ?? 1}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  style={s.dash ? undefined : { animation: 'reveal 0.9s var(--ease) both' }}
                />
              ))}
              {data.map((s) => s.mask && s.values.map((v, i) => s.mask![i] && v != null ? (
                <circle key={`m-${s.key}-${i}`} cx={x((i * spacing) / 1000)} cy={y(v)} r={2.1} fill={s.color} />
              ) : null))}
              {hover && (
                <g pointerEvents="none">
                  <line x1={x((hover.i * spacing) / 1000)} x2={x((hover.i * spacing) / 1000)} y1={m.t} y2={h - m.b} stroke="var(--ink)" strokeOpacity={0.25} />
                  {data.map((s) => s.values[hover.i] != null && (
                    <circle key={s.key} cx={x((hover.i * spacing) / 1000)} cy={y(s.values[hover.i] as number)} r={3.2} fill="var(--surface)" stroke={s.color} strokeWidth={1.5} />
                  ))}
                </g>
              )}
              <rect x={m.l} y={m.t} width={Math.max(0, w - m.l - m.r)} height={Math.max(0, h - m.t - m.b)} fill="transparent"
                onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
            </svg>
            {hover && (
              <Tooltip x={hover.cx} y={hover.cy}>
                <div className="muted" style={{ marginBottom: 4 }}>{((hover.i * spacing) / 1000).toFixed(2)} km · sample {hover.i + 1}</div>
                {data.map((s) => s.values[hover.i] != null && (
                  <div key={s.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 14 }}>
                    <span><span style={{ display: 'inline-block', width: 8, height: 2, background: s.color, marginRight: 6, verticalAlign: 'middle' }} />{s.label}</span>
                    <span className="mono">{(s.values[hover.i] as number).toFixed(1)} m</span>
                  </div>
                ))}
              </Tooltip>
            )}
          </>
        )
      }}
    </ChartFrame>
  )
}
