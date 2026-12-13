import { Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getJSON, type Meta, type QueryIndex, useMeta, useResults } from '../lib/api'
import { HEADING_NAMES, methodLabel } from '../lib/methods'
import { CLASSIC, availableAlgorithms, bestOf, featured, pick } from '../lib/summary'
import { fmtLonLat, pct, pxToLonLat } from '../lib/util'
import ProfileChart from '../components/ProfileChart'
import TerrainScene, { type Heightmap, loadHeightmap } from '../components/TerrainScene'
import CountUp from '../bits/CountUp'
import DecryptedText from '../bits/DecryptedText'
import Magnet from '../bits/Magnet'
import ShinyText from '../bits/ShinyText'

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
  const [heading, setHeading] = useState(0)
  const [queries, setQueries] = useState<QueryIndex | null>(null)
  const navigate = useNavigate()

  useEffect(() => { if (meta) loadHeightmap(meta).then(setHm) }, [meta])
  useEffect(() => { getJSON<QueryIndex>('/api/queries?split=test').then(setQueries).catch(() => {}) }, [])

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

  const nearestTest = useMemo(() => {
    if (!picked || !queries || !meta) return null
    const b = blockAt(meta, picked.start[0], picked.start[1])
    if (!b || b.split !== 'test') return null
    let best = -1
    let bd = Infinity
    queries.xy.forEach(([r, c], i) => {
      const d = Math.hypot(r / 30 - picked.start[0], c / 30 - picked.start[1])
      if (d < bd) { bd = d; best = i }
    })
    return best >= 0 ? { index: best, dist: bd * 30 } : null
  }, [picked, queries, meta])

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
              selected={picked ? { start: picked.start, heading: picked.heading } : null}
              onHover={setHover}
              onPick={(p) => extract([p.row, p.col], heading)}
            />
          </Suspense>
        )}
      </div>
      <div className="home-scrim" />

      <section className="home-copy fade-in">
        <div className="coords">
          {c ? <DecryptedText text={`${c.sw[1].toFixed(2)}–${c.nw[1].toFixed(2)}° N · ${c.nw[0].toFixed(2)}–${c.ne[0].toFixed(2)}° E`} animateOn="view" sequential speed={28} characters="0123456789.–°NE" /> : ' '}
        </div>
        <h1>Navigation by the <em>shape</em> of the land</h1>
        <p className="lede">
          TerrainMatch locates an aircraft without GPS by matching a 3.8 km strip of measured ground elevation against a
          30 m terrain model of coastal Karnataka and the Western Ghats.
        </p>
        <div className="facts">
          <div className="fact"><div className="v"><CountUp to={98} duration={1.6} delay={0.5} /> × <CountUp to={100} duration={1.6} delay={0.5} /> km</div><div className="k">Copernicus GLO-30 terrain</div></div>
          <div className="fact"><div className="v"><CountUp to={295704} separator="," duration={2.2} delay={0.6} /></div><div className="k">reference profiles per split</div></div>
          <div className="fact"><div className="v"><CountUp to={3000} separator="," duration={1.8} delay={0.7} /></div><div className="k">held-out test queries</div></div>
          <div className="fact"><div className="v">{results ? <CountUp to={availableAlgorithms(results.rows).length} duration={1.2} delay={0.8} /> : '–'}</div><div className="k">matching methods compared</div></div>
        </div>
        {headline && (
          <p className="headline-result">
            Under combined noise, sparse sampling, bias and drift, the <strong>{methodLabel(headline.cnn.algorithm).replace(/^C/, 'c').replace(' CNN', ' CNN')}</strong> places{' '}
            <strong>{pct(headline.cnn.top1_accuracy)}</strong> of test queries within 150 m;
            the best classical method ({methodLabel(headline.classic.algorithm)}) places{' '}
            <strong>{pct(headline.classic.top1_accuracy)}</strong>.
          </p>
        )}
        <div className="home-actions">
          <Magnet padding={60} magnetStrength={3}><Link to="/demo" className="btn accent">▶ <ShinyText text="Live demo" color="#ffffff" shineColor="#ffd2bf" speed={2.6} /></Link></Magnet>
          <Magnet padding={50} magnetStrength={4}><Link to="/match" className="btn ghost">Open the matching lab</Link></Magnet>
          <Magnet padding={50} magnetStrength={4}><Link to="/findings" className="btn ghost">Read the findings</Link></Magnet>
        </div>
      </section>

      {picked ? (
        <div className="profile-dock fade-in">
          <div className="head">
            <div>
              <div className="t">Extracted profile · heading {HEADING_NAMES[picked.heading]}</div>
              <div className="s">{meta && fmtLonLat(pxToLonLat(meta, picked.start[0], picked.start[1]))} · 64 samples · 60 m spacing</div>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <Compass value={picked.heading} onChange={(h) => { setHeading(h); extract(picked.start, h) }} />
            </div>
          </div>
          {picked.valid ? (
            <ProfileChart height={150} animateKey={`${picked.start}-${picked.heading}`} series={[{ key: 'p', label: 'Elevation', values: picked.profile, color: '#f0612e', fill: true, width: 1.8 }]} />
          ) : (
            <p className="notice" style={{ margin: '14px 0 16px' }}>This strip leaves the land area (sea or raster edge). Pick a point further inland.</p>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0 8px', fontSize: 12 }}>
            <span className="muted">
              {nearestTest ? `Nearest test query is ${Math.round(nearestTest.dist)} m away.` : 'Matching is evaluated inside the three test blocks (teal).'}
            </span>
            {nearestTest && (
              <button className="btn small" onClick={() => navigate(`/match?index=${nearestTest.index}`)}>Match it</button>
            )}
          </div>
        </div>
      ) : (
        hm && <div className="hint">Drag to orbit · scroll to zoom · click the terrain to extract a profile</div>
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
