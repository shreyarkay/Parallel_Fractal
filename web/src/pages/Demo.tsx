import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import ProfileChart from '../components/ProfileChart'
import TerrainScene, { type Heightmap, type Pin, loadHeightmap } from '../components/TerrainScene'
import { getJSON, type MatchResponse, postMatch, type QueryIndex, useMeta } from '../lib/api'
import { HEADING_NAMES, methodColor } from '../lib/methods'
import { OURS, SIMPLE_CONDITIONS, SIMPLE_KEYS, simpleName } from '../lib/simple'
import { fmtLonLat, pxToLonLat } from '../lib/util'

const SCENARIOS = SIMPLE_CONDITIONS
const STEP_MS = [0, 1800, 3600] // fly + measure · damaged reading + search · answer

interface Flight { id: number; index: number; condition: string; m: MatchResponse | null; step: number; error?: string }
type Tally = Record<string, { hits: number; n: number; err: number[] }>

const fmtErr = (e: number) => (e < 1000 ? `${Math.round(e)} m` : `${(e / 1000).toFixed(1)} km`)

export default function Demo() {
  const { data: meta } = useMeta()
  const [hm, setHm] = useState<Heightmap | null>(null)
  const [queries, setQueries] = useState<QueryIndex | null>(null)
  const [scenario, setScenario] = useState('combined')
  const [chosen, setChosen] = useState<number | null>(null)
  const [flight, setFlight] = useState<Flight | null>(null)
  const [tally, setTally] = useState<Tally>({})
  const [overview, setOverview] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const timers = useRef<number[]>([])
  const seq = useRef(0)

  useEffect(() => { if (meta) loadHeightmap(meta).then(setHm) }, [meta])
  useEffect(() => { getJSON<QueryIndex>('/api/queries?split=test').then(setQueries).catch(() => setQueries(null)) }, [])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const choose = useCallback((index: number) => {
    timers.current.forEach(clearTimeout)
    seq.current++
    setFlight(null); setHint(null); setOverview(false); setChosen(index)
  }, [])

  const fly = useCallback(async () => {
    if (!queries) return
    const index = chosen ?? Math.floor(Math.random() * queries.xy.length)
    if (chosen == null) setChosen(index)
    timers.current.forEach(clearTimeout)
    timers.current = []
    const id = ++seq.current
    const condition = scenario
    setOverview(false)
    setFlight({ id, index, condition, m: null, step: 0 })
    try {
      const m = await postMatch({ split: 'test', index, condition, maps: [] })
      if (id !== seq.current) return
      setFlight({ id, index, condition, m, step: 0 })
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
      if (id === seq.current) setFlight({ id, index, condition, m: null, step: 0, error: e instanceof Error ? e.message : 'request failed' })
    }
  }, [queries, chosen, scenario])

  // clicking the map chooses the real test flight that starts nearest to the click
  const onPick = useCallback((p: { row: number; col: number }) => {
    if (!queries) return
    let best = -1, bd = Infinity
    queries.xy.forEach(([r, c], i) => { const d = Math.hypot(r / 30 - p.row, c / 30 - p.col); if (d < bd) { bd = d; best = i } })
    if (best < 0 || bd * 30 > 2500) { setHint('That spot is outside the blue test areas. Click inside a blue square.'); return }
    choose(best)
  }, [queries, choose])

  const spot = chosen != null && queries ? ([queries.xy[chosen][0] / 30, queries.xy[chosen][1] / 30] as [number, number]) : null
  const heading = chosen != null && queries ? queries.heading[chosen] : 0
  const terrain = chosen != null && queries ? (() => {
    const r = queries.roughness[chosen]; const [t1, t2] = queries.tertiles
    return r <= t1 ? 'flat' : r <= t2 ? 'hilly' : 'very hilly'
  })() : ''
  const m = flight?.m
  const order = m ? Object.entries(m.results).filter(([k]) => SIMPLE_KEYS.includes(k)).sort((a, b) => a[1].error_m - b[1].error_m) : []
  const done = !!m && flight!.step >= 2
  const selected = useMemo(() => (spot ? { start: spot, heading } : null), [spot?.[0], spot?.[1], heading]) // eslint-disable-line react-hooks/exhaustive-deps
  const pins: Pin[] = useMemo(() => done
    ? [{ key: 'truth', row: m!.true_xy[0] / 30, col: m!.true_xy[1] / 30, color: '#16212b', size: 1.25 },
      ...order.map(([k, r]) => ({ key: k, row: r.top[0].xy[0] / 30, col: r.top[0].xy[1] / 30, color: methodColor(k) }))]
    : [], [done, m]) // eslint-disable-line react-hooks/exhaustive-deps
  // camera: the chosen spot, then every pin once the answer is in; "see whole map" lets go of it
  const frame = useMemo(() => {
    if (overview || !spot) return { focus: null as [number, number] | null, zoom: 1 }
    if (pins.length === 0) return { focus: [spot[0] + 30, spot[1] + 30] as [number, number], zoom: 1 }
    const rs = pins.map((p) => p.row), cs = pins.map((p) => p.col)
    const [r0, r1, c0, c1] = [Math.min(...rs), Math.max(...rs), Math.min(...cs), Math.max(...cs)]
    const spanKm = (Math.max(r1 - r0, c1 - c0) * 30) / 1000
    return { focus: [(r0 + r1) / 2, (c0 + c1) / 2] as [number, number], zoom: Math.min(3.6, Math.max(0.65, spanKm / 9)) }
  }, [overview, spot?.[0], spot?.[1], pins]) // eslint-disable-line react-hooks/exhaustive-deps

  const planeProp = useMemo(() => (flight && spot && flight.step < 2 ? { start: spot, heading, key: String(flight.id) } : null), [flight?.id, flight?.step, spot?.[0], spot?.[1], heading]) // eslint-disable-line react-hooks/exhaustive-deps
  const flights = Math.max(0, ...Object.values(tally).map((t) => t.n))
  const scen = SCENARIOS.find((s) => s.key === scenario)!
  const stage = !flight ? -1 : flight.error ? -1 : !m ? 0 : flight.step
  const found = order.filter(([, r]) => r.hit).length

  return (
    <div className="home demo-page">
      <div className="home-canvas">
        {meta && hm && (
          <Suspense fallback={null}>
            <TerrainScene meta={meta} hm={hm} mode="3d" showBlocks selected={selected}
              pins={pins} focus={frame.focus} zoom={frame.zoom} onPick={onPick} plane={planeProp} />
          </Suspense>
        )}
      </div>

      <aside className="demo-panel demo2 fade-in">
        <h1 className="demo-title">Find the aircraft</h1>
        <p className="demo-sub">The aircraft has no GPS. It only measures the ground under it. Can each method work out where it is?</p>

        <div className="dstep">
          <div className="dnum">1</div>
          <div>
            <div className="dhead">Pick where the aircraft flies</div>
            <div className="dtext">Click inside a <span className="blue">blue square</span> on the map, or</div>
            <button className="btn ghost small" disabled={!queries} onClick={() => queries && choose(Math.floor(Math.random() * queries.xy.length))}>Pick a random spot</button>
            {spot && meta && <div className="dchosen">Flight #{chosen} · {fmtLonLat(pxToLonLat(meta, spot[0], spot[1]))} · flying {HEADING_NAMES[heading]} · {terrain} ground</div>}
            {hint && <div className="dwarn">{hint}</div>}
          </div>
        </div>

        <div className="dstep">
          <div className="dnum">2</div>
          <div>
            <div className="dhead">Choose what goes wrong with the sensor</div>
            <div className="scen">
              {SCENARIOS.map((s) => (
                <button key={s.key} aria-pressed={scenario === s.key} onClick={() => setScenario(s.key)}>{s.label}</button>
              ))}
            </div>
            <div className="dtext" style={{ marginTop: 6 }}>{scen.note}</div>
          </div>
        </div>

        <div className="dstep">
          <div className="dnum">3</div>
          <div style={{ flex: 1 }}>
            <button className="btn accent dfly" disabled={!queries || !hm || stage === 0 || stage === 1} onClick={fly}>
              {stage === 0 || stage === 1 ? 'Flying…' : flight ? '▶ Fly again' : '▶ Fly and find it'}
            </button>
            {!queries && <div className="dwarn">Waiting for the matching server…</div>}
          </div>
        </div>

        {flight && !flight.error && (
          <ol className="dprogress">
            <li className={stage > 0 ? 'ok' : stage === 0 ? 'now' : ''}>The aircraft flies 3.8 km and reads the ground 64 times</li>
            <li className={stage > 1 ? 'ok' : stage === 1 ? 'now' : ''}>The readings get damaged: {SCENARIOS.find((s) => s.key === flight.condition)?.label.toLowerCase()}</li>
            <li className={stage > 1 ? 'ok' : stage === 1 ? 'now' : ''}>Each method searches all 295,704 places on the map</li>
            <li className={done ? 'ok' : ''}>{done ? `${found} of ${order.length} methods found it` : 'Answer'}</li>
          </ol>
        )}
        {flight?.error && <div className="dwarn">Matching failed: {flight.error}</div>}
        {spot && <button className="btn ghost small" style={{ marginTop: 10 }} onClick={() => setOverview(true)}>See the whole map</button>}
      </aside>

      {flight && m && flight.step >= 1 && (
        <div className="profile-dock demo-dock fade-in">
          <div className="t">What the aircraft measured</div>
          <div className="legend" style={{ margin: '4px 0 0' }}>
            <span className="key"><span className="swatch" style={{ background: '#9aa0a6' }} />Real ground</span>
            <span className="key"><span className="swatch" style={{ background: '#c4622d' }} />Sensor reading (damaged)</span>
          </div>
          <ProfileChart height={120} compact animateKey={`d-${flight.index}-${flight.condition}`} series={[
            { key: 'c', label: 'Real ground', values: m.clean, color: '#16212b', width: 1.2, opacity: 0.45 },
            { key: 'q', label: 'Sensor reading', values: m.query, color: '#c4622d', width: 1.7 },
          ]} />
          {done ? (
            <>
              <div className="t" style={{ marginTop: 12 }}>Where each method thinks it is</div>
              <div className="dlegend"><span className="pin black" /> real position <span className="pin col" /> a method's guess (pin colour)</div>
              <div className="demo-results">
                {order.map(([k, r], i) => (
                  <div key={k} className={`demo-row ${k === OURS ? 'ours' : ''}`} style={{ animationDelay: `${i * 120}ms` }}>
                    <span className="dot" style={{ background: methodColor(k) }} />
                    <span className="name">{simpleName(k)}{k === OURS ? ' (ours)' : ''}</span>
                    <span className={r.hit ? 'hit' : 'miss'}>{r.hit ? '✓ found' : '✗ missed'}</span>
                    <span className="mono err">{fmtErr(r.error_m)} off</span>
                  </div>
                ))}
              </div>
              <div className="dnote">Found = guess within 150 m of the real position. Why not 0 m? The map stores one reference profile every 120 m,
                so even a perfect match can be up to 85 m away.</div>
              <Link className="dlink" to={`/results?cond=${flight.condition}`}>How does this do over all 3,000 test flights? See the results →</Link>
              {flights > 1 && (
                <div className="dscore">
                  <b>After {flights} flights:</b>{' '}
                  {SIMPLE_KEYS.filter((k) => tally[k]).map((k) => `${simpleName(k)} ${tally[k].hits}/${tally[k].n}`).join(' · ')}
                </div>
              )}
            </>
          ) : <div className="dwait">Searching the map…</div>}
        </div>
      )}
      {!hm && <div className="hint">Loading terrain…</div>}
    </div>
  )
}
