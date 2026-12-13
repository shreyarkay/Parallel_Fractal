import * as d3 from 'd3'
import { useState } from 'react'
import { AxisBottom, AxisLeft, ChartFrame, GridY, Tooltip } from './chart'

export interface Series {
  key: string
  label: string
  color: string
  points: [number, number][]
  width?: number
  dash?: string
  emphasis?: boolean
}

interface Props {
  series: Series[]
  height?: number
  xType?: 'linear' | 'log' | 'point'
  xTicks?: number[]
  xFormat?: (v: number) => string
  yFormat?: (v: number) => string
  yDomain?: [number, number]
  xTitle?: string
  yTitle?: string
  tooltipFormat?: (v: number) => string
  xLabel?: (v: number) => string
  dots?: boolean
  reverseX?: boolean
  focus?: string | null
}

export default function LineChart({
  series, height = 220, xType = 'linear', xTicks, xFormat = String, yFormat = (v) => `${Math.round(v * 100)}%`,
  yDomain, xTitle, yTitle, tooltipFormat, xLabel, dots = true, reverseX = false, focus = null,
}: Props) {
  const [hover, setHover] = useState<{ x: number; cx: number; cy: number } | null>(null)
  const xs = Array.from(new Set(series.flatMap((s) => s.points.map((p) => p[0])))).sort((a, b) => a - b)
  return (
    <ChartFrame height={height}>
      {(w, h) => {
        const m = { t: 14, r: 14, b: xTitle ? 38 : 26, l: 44 }
        let x: ((v: number) => number) & { invert?: (v: number) => number }
        const range: [number, number] = reverseX ? [w - m.r, m.l] : [m.l, w - m.r]
        if (xType === 'point') {
          const p = d3.scalePoint<number>().domain(xs).range(range).padding(0.25)
          x = ((v: number) => p(v) ?? 0) as typeof x
        } else if (xType === 'log') {
          const [a, b] = d3.extent(xs) as [number, number]
          x = d3.scaleLog().domain([a * 0.8, b * 1.25]).range(range) as unknown as typeof x
        } else {
          x = d3.scaleLinear().domain(d3.extent(xs) as [number, number]).range(range) as unknown as typeof x
        }
        const ys = series.flatMap((s) => s.points.map((p) => p[1]))
        const yd = yDomain ?? [Math.max(0, (d3.min(ys) ?? 0) - 0.05), Math.min(1, (d3.max(ys) ?? 1) + 0.03)]
        const y = d3.scaleLinear().domain(yd).range([h - m.b, m.t]).nice(4)
        const yt = y.ticks(4)
        const ticks = xTicks ?? (xType === 'point' ? xs : (d3.scaleLinear().domain(d3.extent(xs) as [number, number]).ticks(5)))
        const line = d3.line<[number, number]>().x((p) => x(p[0])).y((p) => y(p[1])).curve(xType === 'point' ? d3.curveMonotoneX : d3.curveMonotoneX)
        const onMove = (e: React.PointerEvent<SVGRectElement>) => {
          const r = e.currentTarget.getBoundingClientRect()
          const px = e.clientX - r.left + m.l
          let best = xs[0]
          let bd = Infinity
          xs.forEach((v) => { const d = Math.abs(x(v) - px); if (d < bd) { bd = d; best = v } })
          setHover({ x: best, cx: e.clientX, cy: e.clientY })
        }
        const ordered = [...series].sort((a, b) => Number(!!a.emphasis) - Number(!!b.emphasis))
        return (
          <>
            <svg width={w} height={h}>
              <GridY scale={y} ticks={yt} x1={m.l} x2={w - m.r} />
              <AxisLeft scale={y} x={m.l} ticks={yt} format={yFormat} title={yTitle} />
              <AxisBottom scale={x} y={h - m.b} ticks={ticks} format={xLabel ?? xFormat} title={xTitle} width={w - m.r} />
              {hover && <line x1={x(hover.x)} x2={x(hover.x)} y1={m.t} y2={h - m.b} stroke="var(--ink)" strokeOpacity={0.18} />}
              {ordered.map((s) => {
                const dim = focus && focus !== s.key
                return (
                  <g key={s.key} opacity={dim ? 0.15 : 1} style={{ transition: 'opacity .2s' }}>
                    <path className={s.dash ? undefined : 'lc-line'} d={line(s.points) ?? ''} fill="none" stroke={s.color} strokeWidth={s.width ?? (s.emphasis ? 2.4 : 1.6)} strokeDasharray={s.dash} strokeLinejoin="round" />
                    {dots && s.points.map(([px, py]) => (
                      <circle key={px} cx={x(px)} cy={y(py)} r={hover?.x === px ? 3.8 : s.emphasis ? 2.8 : 2.2} fill={hover?.x === px ? 'var(--surface)' : s.color} stroke={s.color} strokeWidth={1.4} />
                    ))}
                  </g>
                )
              })}
              <rect x={m.l} y={m.t} width={Math.max(0, w - m.l - m.r)} height={Math.max(0, h - m.t - m.b)} fill="transparent"
                onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
            </svg>
            {hover && (
              <Tooltip x={hover.cx} y={hover.cy}>
                <div className="muted" style={{ marginBottom: 4 }}>{xLabel ? xLabel(hover.x) : xFormat(hover.x)}</div>
                {[...series]
                  .map((s) => ({ s, v: s.points.find((p) => p[0] === hover.x)?.[1] }))
                  .filter((d) => d.v != null)
                  .sort((a, b) => (b.v as number) - (a.v as number))
                  .map(({ s, v }) => (
                    <div key={s.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                      <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: s.color, marginRight: 6 }} />{s.label}</span>
                      <span className="mono">{(tooltipFormat ?? yFormat)(v as number)}</span>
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
