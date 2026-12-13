// Builds public/data/contours.svg: real elevation contours of the study area, used as a faint page background.
//   node scripts/make-contours.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { contours } from 'd3-contour'
import { geoPath } from 'd3-geo'

const meta = JSON.parse(readFileSync('public/data/meta.json', 'utf8'))
const { width: W, height: H, max, file } = meta.heightmap
const raw = new Uint16Array(readFileSync(`public/data/${file}`).buffer.slice(0))
const S = 2 // downsample for a light file
const w = Math.floor(W / S), h = Math.floor(H / S)
const z = new Float64Array(w * h)
for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) z[r * w + c] = (raw[r * S * W + c * S] / 65535) * max

const step = 100
const levels = Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step)
const path = geoPath()
const round = (d) => d.replace(/\d+\.\d+/g, (n) => (+n).toFixed(1))
const paths = contours().size([w, h]).thresholds(levels)(Array.from(z))
  .map((g) => {
    const d = path(g)
    if (!d) return ''
    const major = g.value % (step * 4) === 0
    return `<path d="${round(d)}" stroke-width="${major ? 0.4 : 0.2}"/>`
  })
  .join('')
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="#4f6f8f" stroke-linejoin="round">${paths}</g></svg>`
writeFileSync('public/data/contours.svg', svg)
console.log(`contours.svg: ${levels.length} levels, ${(svg.length / 1024).toFixed(0)} KB`)
