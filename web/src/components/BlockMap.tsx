import { useEffect, useRef } from 'react'
import type { Block, SimMap } from '../lib/api'

const PX = 30

/** Colour ramp for percentile-ranked similarity: transparent below ~85th percentile, then teal -> gold. */
function ramp(v: number): [number, number, number, number] {
  if (v < 0.86) return [0, 0, 0, 0]
  const t = (v - 0.86) / 0.14
  const a = Math.pow(t, 1.8)
  const stops: [number, [number, number, number]][] = [[0, [120, 140, 230]], [0.6, [42, 69, 201]], [0.93, [240, 97, 46]], [1, [242, 181, 68]]]
  let c = stops[stops.length - 1][1]
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const u = (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0])
      c = stops[i - 1][1].map((x, k) => x + (stops[i][1][k] - x) * u) as [number, number, number]
      break
    }
  }
  return [c[0], c[1], c[2], Math.min(1, 0.08 + a * 0.92)]
}

export interface MapMarker {
  key: string
  xy: [number, number] // metres from raster origin (row_m, col_m)
  heading?: number
  color: string
  kind: 'truth' | 'prediction' | 'candidate'
  label?: string
}

interface Props {
  block: Block
  map?: SimMap | null
  markers?: MapMarker[]
  tolerance?: number
  revealKey?: string | number
  showProfileLines?: boolean
  dim?: boolean
  compact?: boolean
  caption?: string
}

const SP = 2 // profile sample spacing in pixels
const N = 64

export default function BlockMap({ block, map, markers = [], tolerance = 150, revealKey, showProfileLines = true, dim = true, compact = false, caption }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const ctx = cv.getContext('2d')!
    const size = block.size
    cv.width = size
    cv.height = size
    ctx.clearRect(0, 0, size, size)
    if (!map) return
    const n = map.n
    const img = ctx.createImageData(n, n)
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = map.grid[i]?.[j]
      const o = (i * n + j) * 4
      if (v == null) continue
      const [r, g, b, a] = ramp(v)
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = Math.round(a * 255)
    }
    const tmp = document.createElement('canvas')
    tmp.width = n
    tmp.height = n
    tmp.getContext('2d')!.putImageData(img, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    const [r0, c0] = map.origin_px
    ctx.drawImage(tmp, c0 - map.stride_px / 2, r0 - map.stride_px / 2, n * map.stride_px, n * map.stride_px)
    // reveal sweep
    cv.style.transition = 'none'
    cv.style.clipPath = 'inset(0 100% 0 0)'
    requestAnimationFrame(() => requestAnimationFrame(() => {
      cv.style.transition = 'clip-path 0.75s cubic-bezier(0.22,0.8,0.24,1)'
      cv.style.clipPath = 'inset(0 0 0 0)'
    }))
  }, [map, block, revealKey])

  const local = (xy: [number, number]) => [xy[0] / PX - block.row, xy[1] / PX - block.col] as [number, number]
  const inside = ([r, c]: [number, number]) => r >= 0 && c >= 0 && r < block.size && c < block.size
  const tolPx = tolerance / PX
  const line = (r: number, c: number, h: number) => {
    const th = (h * Math.PI) / 4
    return `M${c},${r} L${c + (N - 1) * SP * Math.cos(th)},${r + (N - 1) * SP * Math.sin(th)}`
  }
  const kmBar = compact ? 0 : 5000 / PX

  return (
    <div ref={wrap} className="map-wrap" style={{ aspectRatio: '1 / 1' }}>
      <img src={`/data/blocks/${block.id}.png`} alt={`Shaded relief of ${block.id}`}
        style={{ filter: dim ? 'saturate(0.55) brightness(1.04)' : undefined, transition: 'filter .4s' }} />
      <canvas ref={canvas} style={{ mixBlendMode: 'multiply' }} />
      <svg className="overlay" viewBox={`0 0 ${block.size} ${block.size}`} preserveAspectRatio="none">
        {markers.filter((m) => m.kind === 'candidate').map((m) => {
          const p = local(m.xy)
          return inside(p) ? <circle key={m.key} cx={p[1]} cy={p[0]} r={compact ? 6 : 4.5} fill="none" stroke={m.color} strokeWidth={compact ? 2.4 : 1.4} opacity={0.75} /> : null
        })}
        {markers.filter((m) => m.kind === 'prediction').map((m) => {
          const p = local(m.xy)
          if (!inside(p)) return null
          return (
            <g key={m.key}>
              {showProfileLines && m.heading != null && <path d={line(p[0], p[1], m.heading)} stroke={m.color} strokeWidth={compact ? 4 : 2.2} strokeLinecap="round" opacity={0.9} />}
              <circle cx={p[1]} cy={p[0]} r={compact ? 9 : 6} fill={m.color} stroke="#ffffff" strokeWidth={compact ? 3 : 2} />
            </g>
          )
        })}
        {markers.filter((m) => m.kind === 'truth').map((m) => {
          const p = local(m.xy)
          if (!inside(p)) return null
          return (
            <g key={m.key}>
              <circle cx={p[1]} cy={p[0]} r={tolPx} fill="none" stroke="#121417" strokeWidth={compact ? 3 : 1.4} strokeDasharray={compact ? '6 6' : '4 4'} opacity={0.85} />
              {showProfileLines && m.heading != null && <path d={line(p[0], p[1], m.heading)} stroke="#121417" strokeWidth={compact ? 5 : 2.6} strokeLinecap="round" strokeDasharray={compact ? '0' : '0'} />}
              <circle cx={p[1]} cy={p[0]} r={compact ? 8 : 5} fill="#ffffff" stroke="#121417" strokeWidth={compact ? 3.5 : 2} />
            </g>
          )
        })}
      </svg>
      {caption && <div className="map-caption">{caption}</div>}
      {!compact && (
        <div className="scalebar" style={{ width: `${(kmBar / block.size) * 100}%` }}>
          <div />
          5 km
        </div>
      )}
    </div>
  )
}
