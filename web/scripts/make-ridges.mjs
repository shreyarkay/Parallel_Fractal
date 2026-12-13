// Builds public/data/ridges.json: real west-to-east elevation cross-sections of the study area, one per latitude,
// drawn as the silhouette along the bottom of each page header.   node scripts/make-ridges.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const meta = JSON.parse(readFileSync('public/data/meta.json', 'utf8'))
const { width: W, height: H, max, file } = meta.heightmap
const raw = new Uint16Array(readFileSync(`public/data/${file}`).buffer.slice(0))
const at = (r, c) => (raw[Math.min(H - 1, r) * W + Math.min(W - 1, c)] / 65535) * max
const N = 320 // points per section
const rows = [0.18, 0.3, 0.42, 0.5, 0.58, 0.66, 0.76, 0.86, 0.36]
const [lat0, lat1] = [13.9, 13.0] // north edge to south edge
const ridges = rows.map((f) => {
  const r = Math.round(f * (H - 1))
  // max over a 5-row band keeps peaks crisp at this scale
  const ys = Array.from({ length: N }, (_, i) => {
    const c = Math.round((i / (N - 1)) * (W - 1))
    let m = 0
    for (let d = -2; d <= 2; d++) m = Math.max(m, at(Math.max(0, r + d), c))
    return Math.round(m)
  })
  return { f, lat: +(lat0 + (lat1 - lat0) * f).toFixed(2), ys }
})
writeFileSync('public/data/ridges.json', JSON.stringify({ max: Math.round(max), lon: [74.6, 75.5], ridges }))
console.log('ridges.json', ridges.map((r) => `${r.lat}N peak ${Math.max(...r.ys)} m`).join(', '))
