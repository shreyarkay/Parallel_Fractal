import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { getJSON, type Meta, useMeta, useResults } from '../lib/api'
import { HEADING_NAMES } from '../lib/methods'
import { CLASSIC, bestOf, featured, pick } from '../lib/summary'
import { fmtLonLat, pct, pxToLonLat } from '../lib/util'
import ProfileChart from '../components/ProfileChart'
import CountUp from '../bits/CountUp'
import TerrainScene, { type Heightmap, loadHeightmap, sampleHeight } from '../components/TerrainScene'

/** A real 3.8 km strip of this terrain, redrawn every few seconds: what an aircraft flying over it would measure. */
function GroundStrip({ meta, hm }: { meta: Meta; hm: Heightmap }) {
  const [n, setN] = useState(0)
  useEffect(() => { const t = window.setInterval(() => setN((k) => k + 1), 4200); return () => clearInterval(t) }, [])
  const strip = useMemo(() => {
    // pick a random inland start (all 64 readings above sea level), heading east
    for (let attempt = 0; attempt < 40; attempt++) {
      const r = 200 + Math.random() * (meta.height - 400)
      const c = 200 + Math.random() * (meta.width - 400)
      const ys = Array.from({ length: 64 }, (_, i) => sampleHeight(meta, hm, r, c + i * 2))
      if (Math.min(...ys) > 5) return { ys, at: fmtLonLat(pxToLonLat(meta, r, c)) }
    }
    return null
  }, [n, meta, hm]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!strip) return null
  const lo = Math.min(...strip.ys), hi = Math.max(...strip.ys), span = Math.max(20, hi - lo)
  const d = strip.ys.map((v, i) => `${i ? 'L' : 'M'}${(i / 63) * 300},${54 - ((v - lo) / span) * 46}`).join(' ')
  return (
    <div className="ground-strip">
      <div className="gs-head"><span>Sample measurement</span><span className="mono">{strip.at}</span></div>
      <svg viewBox="0 0 300 60" preserveAspectRatio="none">
        <path key={n} className="gs-fill" d={`${d} L300,60 L0,60 Z`} />
        <path key={`l${n}`} className="gs-line" d={d} pathLength={1} />
      </svg>
      <div className="gs-foot"><span>64 readings · 60 m apart</span><span className="mono">{Math.round(lo)}–{Math.round(hi)} m</span></div>
    </div>
  )
}

interface Picked { start: [number, number]; heading: number; profile: (number | null)[]; valid: boolean }

function blockAt(meta: Meta, row: number, col: number) {
  return meta.blocks.find((b) => row >= b.row && row < b.row + b.size && col >= b.col && col < b.col + b.size)
}

export function Compass({ value, onChange }: { value: number; onChange: (h: number) => void }) {
  // grid positions for headings: E SE S SW W NW N NE
  const pos: Record<number, [number, number]> = { 6: [0, 1], 7: [0, 2], 0: [1, 2], 1: [2, 2], 2: [2, 1], 3: [2, 0], 4: [1, 0], 5: [0, 0] }
  const cells = Array.from({ length: 9 }, (_, i) => i)
  return (
    <div className="compass" role="group" aria-label="Heading">
      {cells.map((i) => {
        const h = Object.entries(pos).find(([, [r, c]]) => r * 3 + c === i)?.[0]
        if (h === undefined) return <span key={i} className="c">●</span>
        const k = Number(h)
        return (
          <button key={i} aria-pressed={value === k} title={`Heading ${HEADING_NAMES[k]}`} onClick={() => onChange(k)}>
            {HEADING_NAMES[k]}
          </button>
        )
      })}
    </div>
  )
}

export default function Home() {
  const { data: meta } = useMeta()
  const { data: results } = useResults()
  const [hm, setHm] = useState<Heightmap | null>(null)
  const [mode, setMode] = useState<'3d' | '2d'>('3d')
  const [hover, setHover] = useState<{ row: number; col: number; elev: number } | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null) }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [])
  const [heading, setHeading] = useState(0)

  useEffect(() => { if (meta) loadHeightmap(meta).then(setHm) }, [meta])

  const extract = async (start: [number, number], h: number) => {
    try {
      const r = await getJSON<{ profile: (number | null)[]; valid: boolean; start: [number, number] }>(
        `/api/profile?row=${start[0].toFixed(1)}&col=${start[1].toFixed(1)}&heading=${h}`)
      setPicked({ start, heading: h, profile: r.profile, valid: r.valid })
    } catch {
      setPicked(null)
    }
  }

  const headline = useMemo(() => {
    if (!results) return null
    const rows = results.rows
    const cnn = pick(rows, 'test', 'combined', featured(rows.map((r) => r.algorithm)))
    const classic = bestOf(rows, 'test', 'combined', CLASSIC)
    return cnn && classic ? { cnn, classic } : null
  }, [results])


  // stable props, so hovering the map does not re-render the 3D scene
  const selected = useMemo(() => (picked ? { start: picked.start, heading: picked.heading } : null), [picked])
  const onPick = useCallback((p: { row: number; col: number }) => { extract([p.row, p.col], heading) }, [heading]) // eslint-disable-line react-hooks/exhaustive-deps

  const hoverBlock = meta && hover ? blockAt(meta, hover.row, hover.col) : undefined
  const ll = meta && hover ? pxToLonLat(meta, hover.row, hover.col) : null
  const c = meta?.corners_lonlat

  return (
    <div className="home">
      <div className="home-canvas">
        {meta && hm && (
          <Suspense fallback={null}>
            <TerrainScene
              meta={meta}
              hm={hm}
              mode={mode}
              showBlocks
              selected={selected}
              onHover={setHover}
              onPick={onPick}
            />
          </Suspense>
        )}
      </div>
      <div className="home-scrim" />

      <section className="home-copy fade-in">
        <div className="coords">
          {c ? `${c.sw[1].toFixed(2)}–${c.nw[1].toFixed(2)}° N · ${c.nw[0].toFixed(2)}–${c.ne[0].toFixed(2)}° E` : ' '}
        </div>
        <h1>Navigation by the <em>shape</em> of the land</h1>
        <p className="lede">
          GPS can be jammed, but the ground can't. An aircraft measures the hills and valleys beneath it, and a neural
          network finds that same shape on a map of the Western Ghats and coastal Karnataka.
        </p>
        <div className="facts">
          <div className="fact"><div className="v">98 × 100 km</div><div className="k">of real satellite terrain</div></div>
          <div className="fact"><div className="v"><CountUp to={3.8} decimals={1} suffix=" km" duration={1.4} /></div><div className="k">of ground measured per flight</div></div>
          <div className="fact"><div className="v"><CountUp to={3000} separator="," duration={1.6} /></div><div className="k">test flights never seen in training</div></div>
          <div className="fact"><div className="v">5</div><div className="k">matching methods compared</div></div>
        </div>
        {headline && (
          <p className="headline-result">
            With a messy sensor (noise, missing readings, offset and drift at once), our <strong>contrastive CNN</strong> finds{' '}
            <strong>{pct(headline.cnn.top1_accuracy)}</strong> of flights within 150 m. The best classical method finds{' '}
            <strong>{pct(headline.classic.top1_accuracy)}</strong>.
          </p>
        )}
        {meta && hm && <GroundStrip meta={meta} hm={hm} />}
      </section>

      {picked ? (
        <div className="profile-dock fade-in">
          <div className="head">
            <div>
              <div className="t">What the aircraft would measure here</div>
              <div className="s">{meta && fmtLonLat(pxToLonLat(meta, picked.start[0], picked.start[1]))} · flying {HEADING_NAMES[picked.heading]} · 64 readings, 60 m apart</div>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <Compass value={picked.heading} onChange={(h) => { setHeading(h); extract(picked.start, h) }} />
              <button className="dock-close" aria-label="Close" title="Close (Esc)" onClick={() => setPicked(null)}>×</button>
            </div>
          </div>
          {picked.valid ? (
            <ProfileChart height={150} animateKey={`${picked.start}-${picked.heading}`} series={[{ key: 'p', label: 'Ground height', values: picked.profile, color: '#c4622d', fill: true, width: 1.8 }]} />
          ) : (
            <p className="notice" style={{ margin: '14px 0 16px' }}>This line runs into the sea or off the map. Click a point further inland.</p>
          )}
          <div style={{ padding: '4px 0 8px', fontSize: 12 }} className="muted">
            This ground profile is the only thing the system gets. Change the direction with the arrows.
          </div>
        </div>      ) : (
        hm && <div className="hint">Drag to turn the map · scroll to zoom · click anywhere to see what the aircraft would measure</div>
      )}

      <div className="hud">
        <div className="hud-readout">
          {hover && ll ? (
            <>
              <div className="elev">{Math.round(hover.elev)} m</div>
              <div>{fmtLonLat(ll)}</div>
              <div>{hoverBlock ? `${hoverBlock.id.replace('region2_', 'block ')} · ${hoverBlock.split}` : ' '}</div>
            </>
          ) : <div className="muted">{meta ? `${meta.source} · ${meta.crs}` : ''}</div>}
        </div>
        <div className="hud-row">
          <div className="split-legend">
            <span><i style={{ borderColor: 'var(--split-train)' }} />Train</span>
            <span><i style={{ borderColor: 'var(--split-val)' }} />Validation</span>
            <span><i style={{ borderColor: 'var(--split-test)' }} />Test</span>
          </div>
          <div className="seg">
            <button aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>Relief</button>
            <button aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>Map</button>
          </div>
        </div>
      </div>
      {!hm && <div className="hint">Loading terrain…</div>}
    </div>
  )
}
