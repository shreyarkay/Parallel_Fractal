import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import ProfileChart from '../components/ProfileChart'
import TerrainScene, { type Heightmap, type Pin, loadHeightmap } from '../components/TerrainScene'
import { getJSON, type MatchResponse, postMatch, type QueryIndex, useMeta } from '../lib/api'
import { HEADING_NAMES, methodColor } from '../lib/methods'
import { OURS, SIMPLE_CONDITIONS, SIMPLE_KEYS, simpleName } from '../lib/simple'
import { fmtLonLat, pxToLonLat } from '../lib/util'

const SCENARIOS = SIMPLE_CONDITIONS
const STEP_MS = [0, 1700, 3400]       // fly + draw track · show measurement · reveal guesses
const TOUR_MS = 8500

interface Flight { index: number; condition: string; m: MatchResponse | null; step: number; error?: string }
type Tally = Record<string, { hits: number; n: number; err: number[] }>

const fmtErr = (e: number) => (e < 1000 ? `${Math.round(e)} m` : `${(e / 1000).toFixed(1)} km`)

export default function Demo() {
  const { data: meta } = useMeta()
  const [hm, setHm] = useState<Heightmap | null>(null)
  const [queries, setQueries] = useState<QueryIndex | null>(null)
  const [scenario, setScenario] = useState('combined')
  const [flight, setFlight] = useState<Flight | null>(null)
  const [tally, setTally] = useState<Tally>({})
  const [tour, setTour] = useState(false)
  const timers = useRef<number[]>([])
  const seq = useRef(0)

  useEffect(() => { if (meta) loadHeightmap(meta).then(setHm) }, [meta])
  useEffect(() => { getJSON<QueryIndex>('/api/queries?split=test').then(setQueries).catch(() => setQueries(null)) }, [])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const fly = useCallback(async (condition: string, chosen?: number) => {
    if (!queries) return
    timers.current.forEach(clearTimeout)
    timers.current = []
    const id = ++seq.current
    const index = chosen ?? Math.floor(Math.random() * queries.xy.length)
    setFlight({ index, condition, m: null, step: 0 })
    try {
      const m = await postMatch({ split: 'test', index, condition, maps: [] })
      if (id !== seq.current) return            // a newer flight replaced this one
      setFlight({ index, condition, m, step: 0 })
      timers.current.push(window.setTimeout(() => id === seq.current && setFlight((f) => f && { ...f, step: 1 }), STEP_MS[1]))
      timers.current.push(window.setTimeout(() => {
        if (id !== seq.current) return
        setFlight((f) => f && { ...f, step: 2 })
        setTally((t) => {
          const n = { ...t }
          for (const [k, r] of Object.entries(m.results).filter(([k]) => SIMPLE_KEYS.includes(k))) {
            const cur = n[k] ?? { hits: 0, n: 0, err: [] }
            n[k] = { hits: cur.hits + (r.hit ? 1 : 0), n: cur.n + 1, err: [...cur.err, r.error_m] }
          }
          return n
        })
      }, STEP_MS[2]))
    } catch (e) {
      if (id === seq.current) setFlight({ index, condition, m: null, step: 0, error: e instanceof Error ? e.message : 'request failed' })
    }
  }, [queries])

  // hands-free tour: a new flight every TOUR_MS while enabled
  useEffect(() => {
    if (!tour) return
    fly(scenario)
    const t = window.setInterval(() => fly(scenario), TOUR_MS)
    return () => clearInterval(t)
  }, [tour, scenario, fly])

  const m = flight?.m
  const start = flight && queries ? ([queries.xy[flight.index][0] / 30, queries.xy[flight.index][1] / 30] as [number, number]) : null
  const order = m ? Object.entries(m.results).filter(([k]) => SIMPLE_KEYS.includes(k)).sort((a, b) => a[1].error_m - b[1].error_m) : []
  const pins: Pin[] = m && flight!.step >= 2
    ? [{ key: 'truth', row: m.true_xy[0] / 30, col: m.true_xy[1] / 30, color: '#121417', size: 1.25 },
      ...order.map(([k, r]) => ({ key: k, row: r.top[0].xy[0] / 30, col: r.top[0].xy[1] / 30, color: methodColor(k) }))]
    : []
  // once the guesses are shown, frame every pin: centre on their bounding box and pull back with the spread
  const frame = (() => {
    if (!start) return { focus: null as [number, number] | null, zoom: 1 }
    if (pins.length === 0) return { focus: [start[0] + 30, start[1] + 30] as [number, number], zoom: 1 }
    const rs = pins.map((p) => p.row), cs = pins.map((p) => p.col)
    const [r0, r1, c0, c1] = [Math.min(...rs), Math.max(...rs), Math.min(...cs), Math.max(...cs)]
    const spanKm = (Math.max(r1 - r0, c1 - c0) * 30) / 1000
    return { focus: [(r0 + r1) / 2, (c0 + c1) / 2] as [number, number], zoom: Math.min(3.6, Math.max(1, spanKm / 9)) }
  })()
  const flights = Math.max(0, ...Object.values(tally).map((t) => t.n))
  const board = SIMPLE_KEYS.filter((k) => tally[k]).sort((a, b) => tally[b].hits / tally[b].n - tally[a].hits / tally[a].n)
  const star = OURS
  const [hint, setHint] = useState<string | null>(null)
  // the teacher clicks a spot: fly the real test flight that starts closest to it
  const onPick = (p: { row: number; col: number }) => {
    if (!queries) return
    let best = -1, bd = Infinity
    queries.xy.forEach(([r, c], i) => { const d = Math.hypot(r / 30 - p.row, c / 30 - p.col); if (d < bd) { bd = d; best = i } })
    if (best < 0 || bd * 30 > 2500) { setHint('Click inside one of the blue test areas: those are the places the model never saw during training.'); return }
    setHint(null); setTour(false); fly(scenario, best)
  }
  const scen = SCENARIOS.find((s) => s.key === scenario)!

  return (
    <div className="home demo-page">
      <div className="home-canvas">
        {meta && hm && (
          <Suspense fallback={null}>
            <TerrainScene meta={meta} hm={hm} mode="3d" showBlocks
              selected={start && queries ? { start, heading: queries.heading[flight!.index] } : null}
              pins={pins} focus={frame.focus} zoom={frame.zoom} onPick={onPick} />
          </Suspense>
        )}
      </div>

      <aside className="demo-panel fade-in">
        <div className="label">Live demonstration</div>
        <h1 className="demo-title">Find the aircraft</h1>
        <p className="small muted" style={{ margin: '6px 0 16px' }}>
          <b>Click anywhere inside a blue test area</b> to send a flight there (or press Fly for a random one). Choose what goes
          wrong with its sensor; every method then searches the whole map. Coloured pins are the guesses, black is the truth.
        </p>
        <div className="label" style={{ marginBottom: 8 }}>Sensor</div>
        <div className="scen">
          {SCENARIOS.map((s) => (
            <button key={s.key} aria-pressed={scenario === s.key} onClick={() => setScenario(s.key)}>{s.label}</button>
          ))}
        </div>
        <p className="small muted" style={{ margin: '8px 0 16px' }}>{scen.note}</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={!queries || !hm} onClick={() => { setTour(false); fly(scenario) }}>
            {flight ? 'Fly another' : '▶ Fly'}
          </button>
          <button className={`btn ${tour ? '' : 'ghost'}`} disabled={!queries || !hm} onClick={() => setTour((t) => !t)}>
            {tour ? '❚❚ Stop tour' : 'Auto-tour'}
          </button>
        </div>
        {!queries && <p className="notice" style={{ marginTop: 12 }}>Waiting for the matching server…</p>}
        {hint && <p className="notice" style={{ marginTop: 12 }}>{hint}</p>}

        {flights > 0 && (
          <div className="board">
            <div className="board-head">
              <span className="label">Scoreboard</span>
              <span className="small muted">{flights} flight{flights === 1 ? '' : 's'} this session</span>
            </div>
            {board.map((k) => {
              const t = tally[k]
              const med = [...t.err].sort((a, b) => a - b)[Math.floor(t.err.length / 2)]
              return (
                <div key={k} className={`board-row ${k === star ? 'star' : ''}`}>
                  <span className="name"><i style={{ background: methodColor(k) }} />{simpleName(k)}</span>
                  <span className="bar"><span style={{ width: `${(t.hits / t.n) * 100}%`, background: methodColor(k) }} /></span>
                  <span className="mono">{t.hits}/{t.n}</span>
                  <span className="mono muted">{fmtErr(med)}</span>
                </div>
              )
            })}
            <button className="btn ghost small" style={{ marginTop: 8 }} onClick={() => setTally({})}>Reset scoreboard</button>
          </div>
        )}
      </aside>

      {flight && (
        <div className="profile-dock demo-dock fade-in">
          <div className="head">
            <div>
              <div className="t">Flight #{flight.index} · {SCENARIOS.find((s) => s.key === flight.condition)?.label}</div>
              <div className="s">
                {flight.error ? `Matching failed: ${flight.error}` : !m ? 'Contacting the matching server…'
                  : flight.step === 0 ? `Flying to ${meta ? fmtLonLat(pxToLonLat(meta, start![0], start![1])) : ''}, heading ${HEADING_NAMES[m.true_heading]} — ${m.terrain} terrain.`
                  : flight.step === 1 ? 'What the sensor measured (orange) versus the real ground (grey).'
                  : `${order.filter(([, r]) => r.hit).length} of ${order.length} methods found it (within 150 m).`}
              </div>
            </div>
          </div>
          {m && flight.step >= 1 && (
            <ProfileChart height={110} compact animateKey={`d-${flight.index}-${flight.condition}`} series={[
              { key: 'c', label: 'True ground', values: m.clean, color: '#121417', width: 1.2, opacity: 0.5 },
              { key: 'q', label: 'Measured', values: m.query, color: '#f0612e', width: 1.7 },
            ]} />
          )}
          {m && flight.step >= 2 && (
            <div className="demo-results">
              {order.map(([k, r], i) => (
                <div key={k} className="demo-row" style={{ animationDelay: `${i * 140}ms` }}>
                  <span className="dot" style={{ background: methodColor(k) }} />
                  <span className="name">{simpleName(k)}</span>
                  <span className={`mono ${r.hit ? 'hit' : 'miss'}`}>{r.hit ? 'located' : 'missed'}</span>
                  <span className="mono err">{fmtErr(r.error_m)}</span>
                </div>
              ))}
            </div>
          )}
          {!m && !flight.error && <div className="skeleton" style={{ height: 110, margin: '10px 0' }} />}
        </div>
      )}
      {!hm && <div className="hint">Loading terrain…</div>}
    </div>
  )
}
