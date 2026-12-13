import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import ProfileChart from '../components/ProfileChart'
import { getJSON, useMeta } from '../lib/api'
import { HEADING_NAMES } from '../lib/methods'
import { degradeProfile } from '../lib/util'
import { Compass } from './Home'

const SP = 2 // 60 m between readings, in 30 m map pixels
const N = 64
const BLOCK = 'region2_b02'

function Slider({ label, hint, value, min, max, step, unit, onChange }: {
  label: string; hint: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void
}) {
  return (
    <label className="field">
      <span className="field-row"><span className="small"><b style={{ fontWeight: 500 }}>{label}</b> <span className="muted">· {hint}</span></span><span className="num">{value}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function Step({ n, title, children, visual }: { n: number; title: string; children: React.ReactNode; visual: React.ReactNode }) {
  return (
    <section className="step">
      <div className="step-text">
        <div className="step-n">{n}</div>
        <h2>{title}</h2>
        {children}
      </div>
      <div className="step-visual">{visual}</div>
    </section>
  )
}

/** Profile → small 1D CNN → 64-number fingerprint, drawn simply. */
function Network() {
  const cells = Array.from({ length: 64 }, (_, i) => {
    const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453
    return v - Math.floor(v)
  })
  const wave = 'M0,40 C12,34 18,10 30,14 S46,48 58,40 S74,8 86,18 S102,44 112,30 S128,12 140,22'
  return (
    <svg viewBox="0 0 640 210" style={{ width: '100%' }}>
      <g transform="translate(8,58)">
        <path d={wave} fill="none" stroke="#f0612e" strokeWidth={2.4} />
        <text x={70} y={92} textAnchor="middle" className="nt">Ground profile</text>
        <text x={70} y={110} textAnchor="middle" className="ns">64 readings</text>
      </g>
      {[0, 1, 2].map((i) => {
        const x = 200 + i * 86, h = [120, 92, 64][i]
        return (
          <g key={i}>
            <rect x={x} y={105 - h / 2} width={60} height={h} rx={10} fill="#eef1fc" stroke="#2a45c9" strokeWidth={1.4} />
            <line x1={x - 22} x2={x - 4} y1={105} y2={105} stroke="#b9c3ef" strokeWidth={2} />
          </g>
        )
      })}
      <text x={316} y={186} textAnchor="middle" className="nt">1D CNN</text>
      <text x={316} y={204} textAnchor="middle" className="ns">finds slopes, peaks and valleys</text>
      <line x1={460} x2={478} y1={105} y2={105} stroke="#b9c3ef" strokeWidth={2} />
      <g transform="translate(486,41)">
        {cells.map((u, i) => (
          <rect key={i} x={(i % 8) * 17} y={Math.floor(i / 8) * 17} width={14} height={14} rx={3}
            fill={u > 0.5 ? `rgba(42,69,201,${(0.25 + (u - 0.5) * 1.5).toFixed(2)})` : `rgba(240,97,46,${(0.25 + (0.5 - u) * 1.5).toFixed(2)})`} />
        ))}
        <text x={66} y={160} textAnchor="middle" className="nt">Fingerprint</text>
        <text x={66} y={178} textAnchor="middle" className="ns">64 numbers</text>
      </g>
    </svg>
  )
}

/** The pre-computed map database around one point: a 120 m grid, eight directions from each point. */
function DatabaseFigure() {
  const n = 7, s = 42, c = (n - 1) / 2
  return (
    <svg viewBox={`0 0 ${n * s + 40} ${n * s + 40}`} style={{ width: '100%', maxWidth: 330, display: 'block', margin: '0 auto' }}>
      <g transform="translate(20,20)">
        {Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (
          <circle key={`${i}-${j}`} cx={j * s + s / 2} cy={i * s + s / 2} r={2.4} fill="var(--ink-4)" />
        )))}
        {Array.from({ length: 8 }, (_, h) => {
          const th = (h * Math.PI) / 4, L = s * 2.6
          return <line key={h} x1={c * s + s / 2} y1={c * s + s / 2} x2={c * s + s / 2 + L * Math.cos(th)} y2={c * s + s / 2 + L * Math.sin(th)} stroke="var(--teal)" strokeWidth={1.6} strokeLinecap="round" opacity={0.7} />
        })}
        <circle cx={c * s + s / 2} cy={c * s + s / 2} r={5} fill="var(--surface)" stroke="var(--teal)" strokeWidth={2} />
      </g>
    </svg>
  )
}

export default function HowItWorks() {
  const { data: meta } = useMeta()
  const block = meta?.blocks.find((b) => b.id === BLOCK)
  const [start, setStart] = useState<[number, number]>([300, 230])
  const [heading, setHeading] = useState(0)
  const [profile, setProfile] = useState<(number | null)[] | null>(null)
  const [p, setP] = useState({ sigma: 8, bias: 0, drift: 0, keep: 1, seed: 3 })
  const [example, setExample] = useState<number[] | null>(null)
  const mapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!block) return
    getJSON<{ profile: (number | null)[]; valid: boolean }>(`/api/profile?row=${block.row + start[0]}&col=${block.col + start[1]}&heading=${heading}`)
      .then((r) => setProfile(r.valid ? r.profile : null)).catch(() => setProfile(null))
  }, [block, start, heading])
  useEffect(() => {
    getJSON<{ profile: number[]; valid: boolean }>('/api/profile?row=1450&col=2380&heading=0').then((r) => r.valid && setExample(r.profile)).catch(() => {})
  }, [])

  const clean = profile?.every((v) => v != null) ? (profile as number[]) : null
  const measured = useMemo(() => (clean ? degradeProfile(clean, p) : null), [clean, p])
  const damaged = useMemo(() => (example ? degradeProfile(example.map((_, i) => example[Math.min(63, i + 1)]), { sigma: 8, bias: 15, drift: 10, keep: 0.5, seed: 4 }).y : null), [example])

  const onMapClick = (e: React.MouseEvent) => {
    if (!block || !mapRef.current) return
    const r = mapRef.current.getBoundingClientRect()
    setStart([((e.clientY - r.top) / r.height) * block.size, ((e.clientX - r.left) / r.width) * block.size])
  }
  const th = (heading * Math.PI) / 4
  const end = [start[0] + (N - 1) * SP * Math.sin(th), start[1] + (N - 1) * SP * Math.cos(th)]

  return (
    <div className="page how">
      <header className="page-head">
        <h1 className="page-title">The <em className="serif">idea</em></h1>
        <p className="lede">Why we chose this problem, how the system works in four steps, and what is new in our approach.</p>
      </header>

      <section className="why">
        <h2 className="block-title">Why this problem?</h2>
        <div className="cards-3">
          <div className="card">
            <div className="card-k">The problem</div>
            <h3>GPS is easy to block</h3>
            <p>GPS signals from space are very weak. A cheap jammer can block them, and spoofing can fake them. Drones and aircraft
              then lose their position, and the inertial sensors they fall back on drift further off over time.</p>
          </div>
          <div className="card">
            <div className="card-k">The idea</div>
            <h3>The ground cannot be jammed</h3>
            <p>Hills and valleys do not change and cannot be faked. If an aircraft measures the shape of the ground under it and
              finds that shape on a map, it knows where it is. Classical terrain matching (TERCOM) has used this idea for decades.</p>
          </div>
          <div className="card">
            <div className="card-k">The gap</div>
            <h3>Classical matching breaks with a bad sensor</h3>
            <p>Classical methods compare heights number by number, so they need clean readings. In our tests, simple height matching
              drops from <b>99.4%</b> to <b>59.4%</b> when three out of four readings are lost. Real sensors are noisy, so we use deep
              learning to make the matching robust.</p>
          </div>
        </div>
      </section>
      <Step n={1} title="Measure the ground" visual={
        <div className="measure">
          {block && (
            <div ref={mapRef} onClick={onMapClick} className="map-wrap" style={{ aspectRatio: '1 / 1', cursor: 'crosshair' }}>
              <img src={`/data/blocks/${block.id}.png`} alt="Terrain of one test area" />
              <svg className="overlay" viewBox={`0 0 ${block.size} ${block.size}`}>
                <path d={`M${start[1]},${start[0]} L${end[1]},${end[0]}`} stroke="#f0612e" strokeWidth={5} strokeLinecap="round" />
                <circle cx={start[1]} cy={start[0]} r={7} fill="#f0612e" stroke="#fff" strokeWidth={2.5} />
              </svg>
              <div className="map-caption">Click to move the flight line</div>
            </div>
          )}
          <div>
            <div className="legend" style={{ marginBottom: 4 }}>
              <span className="key"><span className="swatch" style={{ background: '#121417' }} />Real ground</span>
              <span className="key"><span className="swatch" style={{ background: '#f0612e' }} />What the sensor measured</span>
            </div>
            {clean && measured ? (
              <ProfileChart height={210} animateKey={`${start}-${heading}`} series={[
                { key: 'clean', label: 'Real ground', values: clean, color: '#121417', width: 1.3, fill: true },
                { key: 'm', label: 'Measured', values: measured.y, color: '#f0612e', width: 1.7, mask: p.keep < 1 ? measured.mask : undefined },
              ]} />
            ) : <p className="notice">This line crosses the sea. Click somewhere else on the map.</p>}
            {clean && measured && (() => {
              const kept = measured.mask ? measured.mask.filter(Boolean).length : N
              const diffs = measured.y.map((v, i) => Math.abs(v - clean[i])).filter((_, i) => !measured.mask || measured.mask[i])
              const avg = diffs.reduce((a, b) => a + b, 0) / Math.max(1, diffs.length)
              return (
                <div className="readout">
                  <div><div className="v">{Math.round(Math.max(...clean) - Math.min(...clean))} m</div><div className="k">height change along the line</div></div>
                  <div><div className="v">{avg.toFixed(1)} m</div><div className="k">average sensor error per reading</div></div>
                  <div><div className="v">{kept} / {N}</div><div className="k">readings that arrived</div></div>
                </div>
              )
            })()}
            <div className="sliders">
              <Slider label="Noise" hint="each reading a bit off" value={p.sigma} min={0} max={30} step={1} unit=" m" onChange={(v) => setP({ ...p, sigma: v })} />
              <Slider label="Readings kept" hint="some go missing" value={Math.round(p.keep * 100)} min={10} max={100} step={5} unit=" %" onChange={(v) => setP({ ...p, keep: v / 100 })} />
              <Slider label="Offset" hint="all readings shifted" value={p.bias} min={0} max={40} step={1} unit=" m" onChange={(v) => setP({ ...p, bias: v })} />
              <Slider label="Drift" hint="error grows along the way" value={p.drift} min={0} max={40} step={1} unit=" m" onChange={(v) => setP({ ...p, drift: v })} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 14 }}>
              <Compass value={heading} onChange={setHeading} />
              <span className="small muted">Flying {HEADING_NAMES[heading]}. Pick any of the eight directions.</span>
            </div>
          </div>
        </div>
      }>
        <p>A radar altimeter under the aircraft reads the height of the ground every <b>60 m</b>. Sixty-four readings make a
          <b> 3.8 km</b> ground profile. That profile is the only thing the system gets.</p>
        <p>Real sensors are not perfect. Move the sliders to see how noise, missing readings, an offset or drift change what
          the aircraft measures.</p>
      </Step>

      <Step n={2} title="Turn it into a fingerprint" visual={<Network />}>
        <p>A small neural network, a <b>1D CNN</b>, slides tiny filters along the profile to pick out slopes, peaks and
          valleys. It then squeezes everything into <b>64 numbers</b>: the profile's fingerprint.</p>
        <p>Two profiles of the same place should get almost the same fingerprint, even if one of them was measured badly.
          The whole model is <b>2.3 MB</b>.</p>
      </Step>

      <Step n={3} title="Train it to ignore sensor mistakes" visual={
        example && damaged ? (
          <div>
            <div className="legend" style={{ marginBottom: 4 }}>
              <span className="key"><span className="swatch" style={{ background: '#2a45c9' }} />Clean profile from the map</span>
              <span className="key"><span className="swatch" style={{ background: '#f0612e' }} />Damaged copy of the same place</span>
            </div>
            <ProfileChart height={230} series={[
              { key: 'a', label: 'Clean', values: example, color: '#2a45c9', width: 2 },
              { key: 'b', label: 'Damaged copy', values: damaged, color: '#f0612e', width: 1.6 },
            ]} />
            <p className="small muted" style={{ marginTop: 6 }}>The network is taught that these two are the same place.</p>
          </div>
        ) : <div className="skeleton" style={{ height: 260 }} />
      }>
        <p>During training the network sees a clean profile next to a deliberately damaged copy of the same place. It learns
          to give the two <b>matching fingerprints</b>, while pushing fingerprints of other places away. This is called
          <b> contrastive learning</b>. We also give it the average height of the profile as an extra hint.</p>
        <p>For comparison, a standard 1D CNN was trained the usual way, by learning which part of the map each profile came
          from.</p>
      </Step>

      <Step n={4} title="Search the map" visual={<DatabaseFigure />}>
        <p>Before the flight, the map of the test area is cut into <b>295,704 profiles</b>, one every 120 m in eight
          directions, and each gets its fingerprint.</p>
        <p>In flight, the measured fingerprint is compared with all of them, and the closest one is the answer. A guess
          within <b>150 m</b> of the truth counts as found. One search takes about <b>15 ms</b> on an ordinary CPU, no GPU needed.</p>
        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <Link to="/demo" className="btn accent">▶ Try the live demo</Link>
          <Link to="/results" className="btn ghost">See the results</Link>
        </div>
      </Step>
      <section className="novel">
        <h2 className="block-title">What is new in our work</h2>
        <p className="block-sub">Each idea is measured on the same 3,000 test flights with every problem at once: noise, missing readings, offset and drift.</p>
        <div className="ladder">
          {[
            { k: 'Best classical method', v: 75.2, c: '#7d838c', note: 'compares heights number by number' },
            { k: 'Standard 1D CNN', v: 69.7, c: '#93a6f0', note: 'deep learning, trained the usual way' },
            { k: '+ contrastive training', v: 77.7, c: '#2a45c9', note: 'learns from damaged copies (idea 1)' },
            { k: '+ altitude hint', v: 84.7, c: '#7c5cd6', note: 'our final model (idea 2)' },
          ].map((r) => (
            <div key={r.k} className="rung">
              <div className="rk"><b>{r.k}</b><span>{r.note}</span></div>
              <div className="rbar"><div style={{ width: `${r.v}%`, background: r.c }} /><span>{r.v}%</span></div>
            </div>
          ))}
        </div>
        <div className="cards-4">
          <div className="card"><div className="card-k">Idea 1</div><h3>Learn from damaged copies</h3>
            <p>Instead of comparing raw heights, the network is trained to match a clean profile with a deliberately damaged copy.
              It learns which shapes stay the same when the sensor is bad. <b>+8 points</b> over the standard CNN.</p></div>
          <div className="card"><div className="card-k">Idea 2</div><h3>Shape plus height level</h3>
            <p>The network sees two things: the shape of the ground, and how high it is overall. Shape alone confuses look-alike
              hills at different heights. <b>+7 more points.</b></p></div>
          <div className="card"><div className="card-k">Real data</div><h3>Real Indian terrain</h3>
            <p>Not a toy map: 98 × 100 km of satellite elevation data over the Western Ghats and coast. The test areas are never
              used in training, so the model has to generalise to new ground.</p></div>
          <div className="card"><div className="card-k">Practical</div><h3>Small and fast</h3>
            <p>The model is <b>2.3 MB</b> with about 600,000 parameters. It runs on an ordinary CPU in about <b>15 ms</b> per position,
              so it could fit on a drone's onboard computer.</p></div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 22 }}>
          <Link to="/demo" className="btn accent">▶ See it live</Link>
          <Link to="/results" className="btn ghost">Full results</Link>
        </div>
      </section>
    </div>
  )
}