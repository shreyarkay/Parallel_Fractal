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

/** Header furniture for a page: sheet number, extent, and a real terrain cross-section as the band's lower edge. */
export default function SheetMark() {
  const { pathname } = useLocation()
  const { data: meta } = useMeta()
  const ridges = useRidges()
  const i = Math.max(0, SHEETS.findIndex(([p]) => p === pathname))
  const r = ridges?.ridges[i % ridges.ridges.length]
  const lat = r && meta ? pxToLonLat(meta, r.f * meta.height, meta.width / 2)[1] : r?.lat
  const p = r ? ridgePath(r.ys, 1000, 120) : null
  return (
    <>
      <div className="sheet-top">
        <span className="sheet-no">Sheet {String(i + 1).padStart(2, '0')} / {String(SHEETS.length).padStart(2, '0')}</span>
        <span className="sheet-extent">13.00–13.90° N · 74.60–75.50° E</span>
      </div>
      {p && (
        <figure className="sheet-ridge" aria-hidden>
          <svg viewBox="0 0 1000 120" preserveAspectRatio="none">
            <path className="sr-area" d={p.area} />
            <path className="sr-line" d={p.line} pathLength={1} />
          </svg>
          <figcaption>
            <span>West · Arabian Sea coast</span>
            <span>Real cross-section at {lat?.toFixed(2)}° N · 98 km · highest point {p.peak.toLocaleString('en-IN')} m</span>
            <span>East · inland plateau</span>
          </figcaption>
        </figure>
      )}
    </>
  )
}
