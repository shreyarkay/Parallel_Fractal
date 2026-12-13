import { useEffect, useMemo, useRef, useState } from 'react'
import SheetMark from '../fx/SheetMark'
import ProfileChart from '../components/ProfileChart'
import { getJSON, type Block, useMeta } from '../lib/api'
import { HEADING_NAMES, SPLIT_COLOR } from '../lib/methods'
import { degradeProfile, fmtLonLat, pxToLonLat } from '../lib/util'
import { Compass } from './Home'

const SP = 2
const N = 64

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span className="field-row"><span className="small">{label}</span><span className="num">{value}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function RegionPicker({ blocks, value, onChange, overview }: { blocks: Block[]; value: string; onChange: (id: string) => void; overview: { width: number; height: number; factor: number } }) {
  const W = overview.width * overview.factor
  const H = overview.height * overview.factor
  return (
    <div className="map-wrap" style={{ aspectRatio: `${W} / ${H}` }}>
      <img src="/data/terrain.png" alt="Region overview" />
      <svg className="overlay" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {blocks.map((b) => (
          <g key={b.id} onClick={() => onChange(b.id)} style={{ cursor: 'pointer' }}>
            <rect x={b.col} y={b.row} width={b.size} height={b.size} fill={b.id === value ? 'rgba(27,30,28,.16)' : 'rgba(255,255,255,0.001)'}
              stroke={SPLIT_COLOR[b.split]} strokeWidth={b.id === value ? 40 : 22} />
          </g>
        ))}
      </svg>
    </div>
  )
}

/** Illustration of the reference database geometry around one start: 120 m grid x 8 headings. */
function DatabaseFigure() {
  const n = 7
  const s = 46
  const c = (n - 1) / 2
  return (
    <svg viewBox={`0 0 ${n * s + 40} ${n * s + 40}`} style={{ width: '100%', maxWidth: 360 }}>
      <g transform="translate(20,20)">
        {Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (
          <circle key={`${i}-${j}`} cx={j * s + s / 2} cy={i * s + s / 2} r={2.2} fill="var(--ink-4)" />
        )))}
        {Array.from({ length: 8 }, (_, h) => {
          const th = (h * Math.PI) / 4
          const L = s * 2.6
          return <line key={h} x1={c * s + s / 2} y1={c * s + s / 2} x2={c * s + s / 2 + L * Math.cos(th)} y2={c * s + s / 2 + L * Math.sin(th)} stroke="var(--teal)" strokeWidth={1.4} strokeLinecap="round" opacity={h === 0 ? 1 : 0.55} />
        })}
        <circle cx={c * s + s / 2} cy={c * s + s / 2} r={4.5} fill="var(--surface)" stroke="var(--teal)" strokeWidth={2} />
        <g transform={`translate(${s / 2},${n * s - 6})`}>
          <line x1={0} x2={s} y1={0} y2={0} stroke="var(--ink-2)" />
          <line x1={0} x2={0} y1={-3} y2={3} stroke="var(--ink-2)" /><line x1={s} x2={s} y1={-3} y2={3} stroke="var(--ink-2)" />
          <text x={s / 2} y={14} textAnchor="middle" style={{ fontSize: 10, fill: 'var(--ink-2)', fontFamily: 'var(--mono)' }}>120 m</text>
        </g>
      </g>
    </svg>
  )
}

export default function Profiles() {
  const { data: meta } = useMeta()
  const [blockId, setBlockId] = useState('region2_b02')
  const [start, setStart] = useState<[number, number]>([300, 230])
  const [heading, setHeading] = useState(0)
  const [profile, setProfile] = useState<(number | null)[] | null>(null)
  const [p, setP] = useState({ sigma: 5, bias: 0, drift: 0, keep: 1, seed: 3 })
  const mapRef = useRef<HTMLDivElement>(null)
  const block = meta?.blocks.find((b) => b.id === blockId)

  useEffect(() => {
    if (!block) return
    getJSON<{ profile: (number | null)[]; valid: boolean }>(`/api/profile?row=${block.row + start[0]}&col=${block.col + start[1]}&heading=${heading}`)
      .then((r) => setProfile(r.valid ? r.profile : null)).catch(() => setProfile(null))
  }, [block, start, heading])

  const clean = profile?.every((v) => v != null) ? (profile as number[]) : null
  const degraded = useMemo(() => (clean ? degradeProfile(clean, p) : null), [clean, p])
  const residual = useMemo(() => (clean && degraded ? degraded.y.map((v, i) => v - clean[i]) : null), [clean, degraded])
  const examples = useMemo(() => clean ? [
    { k: 'σ 20 m noise', y: degradeProfile(clean, { sigma: 20, bias: 0, drift: 0, keep: 1, seed: 11 }).y },
    { k: '25 % of samples kept', y: degradeProfile(clean, { sigma: 0, bias: 0, drift: 0, keep: 0.25, seed: 12 }).y },
    { k: '20 m altitude bias', y: degradeProfile(clean, { sigma: 2, bias: 20, drift: 0, keep: 1, seed: 13 }).y },
    { k: '20 m linear drift', y: degradeProfile(clean, { sigma: 2, bias: 0, drift: 20, keep: 1, seed: 14 }).y },
  ] : [], [clean])

  const onMapClick = (e: React.MouseEvent) => {
    if (!block || !mapRef.current) return
    const r = mapRef.current.getBoundingClientRect()
    const row = ((e.clientY - r.top) / r.height) * block.size
    const col = ((e.clientX - r.left) / r.width) * block.size
    setStart([row, col])
  }
  const th = (heading * Math.PI) / 4
  const end = [start[0] + (N - 1) * SP * Math.sin(th), start[1] + (N - 1) * SP * Math.cos(th)]
  const m = meta?.profile.margin_px ?? 128

  return (
    <div className="page">
      <header className="page-head"><SheetMark />
        <h1 className="page-title">From terrain to a <em className="serif">measurement</em></h1>
        <p className="lede">
          A radar altimeter samples ground elevation every 60 m along the flight path. Sixty-four samples make one
          3.78 km profile — the only information the matcher receives. Click the map to place a track.
        </p>
      </header>

      <div className="bench">
        <aside className="bench-side">
          {meta && <RegionPicker blocks={meta.blocks} value={blockId} onChange={(id) => { setBlockId(id); setStart([300, 230]) }} overview={meta.overview} />}
          <div className="group">
            <div className="group-title">Heading</div>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <Compass value={heading} onChange={setHeading} />
              <div className="small muted">Eight headings, 45° apart — the same set used for the reference database.</div>
            </div>
          </div>
          <div className="group">
            <div className="group-title">Measurement error</div>
            <Slider label="Gaussian noise σ" value={p.sigma} min={0} max={30} step={1} unit=" m" onChange={(v) => setP({ ...p, sigma: v })} />
            <Slider label="Altitude bias (std)" value={p.bias} min={0} max={40} step={1} unit=" m" onChange={(v) => setP({ ...p, bias: v })} />
            <Slider label="Linear drift (std)" value={p.drift} min={0} max={40} step={1} unit=" m" onChange={(v) => setP({ ...p, drift: v })} />
            <Slider label="Samples kept" value={Math.round(p.keep * 100)} min={10} max={100} step={5} unit=" %" onChange={(v) => setP({ ...p, keep: v / 100 })} />
            <button className="btn ghost small" style={{ justifySelf: 'start' }} onClick={() => setP({ ...p, seed: p.seed + 1 })}>New draw</button>
          </div>
        </aside>

        <section style={{ minWidth: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 0.9fr) minmax(0, 1.1fr)', gap: 32, alignItems: 'start' }}>
            <div>
              {block && (
                <div ref={mapRef} onClick={onMapClick} style={{ cursor: 'crosshair' }}>
                  <div className="map-wrap" style={{ aspectRatio: '1 / 1' }}>
                    <img src={`/data/blocks/${block.id}.png`} alt="" />
                    <svg className="overlay" viewBox={`0 0 ${block.size} ${block.size}`}>
                      <rect x={m} y={m} width={block.size - 2 * m} height={block.size - 2 * m} fill="none" stroke="#ffffff" strokeOpacity={0.8} strokeDasharray="6 6" strokeWidth={1.5} />
                      <path d={`M${start[1]},${start[0]} L${end[1]},${end[0]}`} stroke="#c4622d" strokeWidth={4} strokeLinecap="round" />
                      {Array.from({ length: N }, (_, i) => (
                        <circle key={i} cx={start[1] + i * SP * Math.cos(th)} cy={start[0] + i * SP * Math.sin(th)} r={degraded?.mask[i] === false ? 1.2 : 2.1} fill="#ffffff" opacity={degraded?.mask[i] === false ? 0.5 : 1} />
                      ))}
                      <circle cx={start[1]} cy={start[0]} r={6} fill="#c4622d" stroke="#ffffff" strokeWidth={2} />
                    </svg>
                    <div className="map-caption">{block.id.replace('region2_', 'Block ')} · {block.split}</div>
                    <div className="scalebar" style={{ width: `${(5000 / 30 / block.size) * 100}%` }}><div />5 km</div>
                  </div>
                </div>
              )}
              <p className="small muted" style={{ marginTop: 8 }}>
                {meta && block && fmtLonLat(pxToLonLat(meta, block.row + start[0], block.col + start[1]))} · heading {HEADING_NAMES[heading]}.
                Dashed square: region where profile starts are sampled.
              </p>
            </div>
            <div>
              <div className="legend" style={{ marginBottom: 4 }}>
                <span className="key"><span className="swatch" style={{ background: '#16212b' }} />True terrain</span>
                <span className="key"><span className="swatch" style={{ background: '#c4622d' }} />Measured</span>
                {p.keep < 1 && <span className="key"><span className="dot" style={{ background: '#c4622d', width: 5, height: 5 }} />kept samples</span>}
              </div>
              {clean && degraded ? (
                <>
                  <ProfileChart height={300} animateKey={`${blockId}-${start}-${heading}`} series={[
                    { key: 'clean', label: 'True terrain', values: clean, color: '#16212b', width: 1.3, fill: true },
                    { key: 'deg', label: 'Measured', values: degraded.y, color: '#c4622d', width: 1.6, mask: p.keep < 1 ? degraded.mask : undefined },
                  ]} />
                  <div className="chart-title" style={{ marginTop: 18 }}>Measurement residual</div>
                  <ProfileChart height={120} compact yPad={0.3} series={[{ key: 'res', label: 'Residual', values: residual ?? [], color: '#c4622d', width: 1.3 }]} />
                </>
              ) : <p className="notice">This track crosses the sea or leaves the block. Place it elsewhere.</p>}
            </div>
          </div>

          <div className="section">
            <div className="section-head">
              <h2 className="section-title">Four ways a measurement goes wrong</h2>
              <p>Each matcher is evaluated under these disturbances at fixed strengths, with independent random draws for validation and test.</p>
            </div>
            <div className="grid-4">
              {examples.map((ex) => (
                <div key={ex.k}>
                  <div className="chart-title">{ex.k}</div>
                  <ProfileChart height={130} compact series={[
                    { key: 'c', label: 'True', values: clean!, color: '#16212b', width: 1.1, opacity: 0.6 },
                    { key: 'd', label: ex.k, values: ex.y, color: '#c4622d', width: 1.4 },
                  ]} />
                </div>
              ))}
            </div>
          </div>

          <div className="section" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 48, alignItems: 'center' }}>
            <div>
              <h2 className="section-title" style={{ marginBottom: 12 }}>The reference database</h2>
              <p className="lede" style={{ fontSize: 14.5 }}>
                For every block held out for validation or testing, a profile is extracted from the terrain model at every
                120 m grid point in each of the eight headings. A measured profile is localised by finding its most similar
                reference; the fix counts as correct when the reference start lies within 150 m of the true start.
              </p>
              <dl className="query-meta" style={{ maxWidth: 360, marginTop: 18, fontSize: 13 }}>
                <dt>Grid starts per block</dt><dd>111 × 111</dd>
                <dt>Headings</dt><dd>8</dd>
                <dt>Profiles per block</dt><dd>98,568</dd>
                <dt>Profiles per split (3 blocks)</dt><dd>295,704</dd>
                <dt>Training blocks (never searched)</dt><dd>6</dd>
              </dl>
            </div>
            <DatabaseFigure />
          </div>
        </section>
      </div>
    </div>
  )
}
