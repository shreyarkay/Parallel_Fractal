import type { Meta } from './api'

export const pct = (v: number | null | undefined, d = 1) => (v == null || Number.isNaN(v) ? '—' : `${(v * 100).toFixed(d)}%`)
export const num = (v: number | null | undefined, d = 0) =>
  v == null || Number.isNaN(v) ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
export const metres = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} km` : `${Math.round(v)} m`)

/** Raster position (row, col in pixels of the 30 m region raster) -> lon/lat by bilinear corner interpolation. */
export function pxToLonLat(meta: Meta, row: number, col: number): [number, number] {
  const u = col / meta.width
  const v = row / meta.height
  const c = meta.corners_lonlat
  const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const top = lerp(c.nw, c.ne, u)
  const bot = lerp(c.sw, c.se, u)
  return lerp(top, bot, v)
}

export const fmtLonLat = ([lon, lat]: [number, number]) =>
  `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`

export function elevationColor(meta: Meta, z: number): string {
  const r = meta.ramp
  if (z <= r[0][0]) return `rgb(${r[0][1].join(',')})`
  for (let i = 1; i < r.length; i++) {
    if (z <= r[i][0]) {
      const t = (z - r[i - 1][0]) / (r[i][0] - r[i - 1][0])
      const c = r[i - 1][1].map((v, k) => Math.round(v + (r[i][1][k] - v) * t))
      return `rgb(${c.join(',')})`
    }
  }
  return `rgb(${r[r.length - 1][1].join(',')})`
}

/** Seeded PRNG (mulberry32) + Box-Muller, for the live disturbance preview. */
export function rng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const normal = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next())
  return { next, normal }
}

/** Same measurement-error model as src/noise.py: Gaussian noise, constant bias, linear drift,
 *  random sparsification with endpoints kept and linear interpolation. */
export function degradeProfile(x: number[], p: { sigma: number; bias: number; drift: number; keep: number; seed: number }) {
  const g = rng(p.seed * 7919 + 17)
  const n = x.length
  let y = x.map((v) => v + (p.sigma > 0 ? p.sigma * g.normal() : 0))
  const b = p.bias > 0 ? p.bias * g.normal() : 0
  const d = p.drift > 0 ? p.drift * g.normal() : 0
  y = y.map((v, i) => v + b + d * (i / (n - 1)))
  const mask = new Array(n).fill(true)
  if (p.keep < 1) {
    const k = Math.max(2, Math.round(p.keep * n))
    const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
    for (let i = inner.length - 1; i > 0; i--) {
      const j = Math.floor(g.next() * (i + 1))
      ;[inner[i], inner[j]] = [inner[j], inner[i]]
    }
    const keep = new Set([0, n - 1, ...inner.slice(0, k - 2)])
    const idx = [...keep].sort((a, c) => a - c)
    const out = y.slice()
    for (let s = 0; s < idx.length - 1; s++) {
      const a = idx[s]
      const c = idx[s + 1]
      for (let i = a + 1; i < c; i++) out[i] = y[a] + ((y[c] - y[a]) * (i - a)) / (c - a)
    }
    for (let i = 0; i < n; i++) mask[i] = keep.has(i)
    y = out
  }
  return { y, mask }
}
