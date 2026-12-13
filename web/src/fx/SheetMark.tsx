import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useMeta } from '../lib/api'
import { pxToLonLat } from '../lib/util'

export interface Ridge { f: number; lat: number; ys: number[] }
interface Ridges { max: number; ridges: Ridge[] }

export const SHEETS: [string, string][] = [
  ['/', 'Terrain'], ['/demo', 'Live demo'], ['/how', 'How it works'], ['/measurement', 'Measurement'],
  ['/model', 'The model'], ['/results', 'Results'], ['/detailed', 'Detailed results'], ['/idea', 'The idea'],
]

let cache: Ridges | null = null
let pending: Promise<Ridges> | null = null
/** Real west-to-east elevation cross-sections (public/data/ridges.json, built by scripts/make-ridges.mjs). */
export function useRidges() {
  const [data, setData] = useState<Ridges | null>(cache)
  useEffect(() => {
    if (cache) return
    pending ??= fetch('/data/ridges.json').then((r) => r.json()).then((d) => (cache = d))
    pending.then(setData)
  }, [])
  return data
}

/** SVG path of a cross-section in a W x H box; the area under the line is closed so it can be filled. */
export function ridgePath(ys: number[], W: number, H: number, top = 0.12) {
  const peak = Math.max(...ys, 1)
  const pts = ys.map((v, i) => `${((i / (ys.length - 1)) * W).toFixed(1)},${(H - (v / peak) * H * (1 - top)).toFixed(1)}`)
  return { line: `M${pts.join('L')}`, area: `M0,${H}L${pts.join('L')}L${W},${H}Z`, peak }
}

/**
 * Header furniture for a page: sheet number, extent, and three real terrain cross-sections layered like
 * mountain ranges fading into haze (farther ones lighter and taller), the nearest one drawn with a fine line.
 */
export default function SheetMark() {
  const { pathname } = useLocation()
  const { data: meta } = useMeta()
  const ridges = useRidges()
  const i = Math.max(0, SHEETS.findIndex(([p]) => p === pathname))
  const n = ridges?.ridges.length ?? 1
  const pick = (k: number) => ridges?.ridges[(i + k * 3) % n]
  const front = pick(0)
  const lat = front && meta ? pxToLonLat(meta, front.f * meta.height, meta.width / 2)[1] : front?.lat
  const H = 170
  const layers = ridges
    ? [
        { r: pick(2)!, h: H, cls: 'sr-far' },
        { r: pick(1)!, h: H * 0.78, cls: 'sr-mid' },
        { r: front!, h: H * 0.56, cls: 'sr-near' },
      ]
    : []
  const near = front ? ridgePath(front.ys, 1000, H * 0.56, 0.08) : null
  return (
    <>
      <div className="sheet-top">
        <span className="sheet-no">Sheet {String(i + 1).padStart(2, '0')} / {String(SHEETS.length).padStart(2, '0')}</span>
        <span className="sheet-extent">13.00–13.90° N · 74.60–75.50° E</span>
      </div>
      {near && (
        <figure className="sheet-ridge" aria-hidden>
          <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none">
            {layers.map(({ r, h, cls }) => (
              <path key={cls} className={cls} d={ridgePath(r.ys, 1000, h, 0.08).area} transform={`translate(0 ${H - h})`} />
            ))}
            <path className="sr-line" d={near.line} transform={`translate(0 ${H - H * 0.56})`} pathLength={1} />
          </svg>
          <figcaption>
            <span>West · coast</span>
            <span>Real cross-sections of the study area · nearest at {lat?.toFixed(2)}° N · highest point {near.peak.toLocaleString('en-IN')} m</span>
            <span>East · plateau</span>
          </figcaption>
        </figure>
      )}
    </>
  )
}
