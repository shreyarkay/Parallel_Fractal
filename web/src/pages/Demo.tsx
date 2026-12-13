import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import ProfileChart from '../components/ProfileChart'
import TerrainScene, { type Heightmap, type Pin, flightMs, loadHeightmap } from '../components/TerrainScene'
import { type FlightResponse, getJSON, postFlight, type QueryIndex, useMeta } from '../lib/api'
import { HEADING_NAMES, methodColor } from '../lib/methods'
import { OURS, SIMPLE_CONDITIONS, SIMPLE_KEYS, simpleName } from '../lib/simple'
import { fmtLonLat, pxToLonLat } from '../lib/util'

const SCENARIOS = SIMPLE_CONDITIONS
const SPACING_M = 60
const PIECE = 64                              // readings the model takes at once
const MIN_KM = ((PIECE - 1) * SPACING_M) / 1000 // 3.78 km
const MAX_KM = 21
const ANSWER_MS = 1800                        // "searching" pause after the flight
// compass layout: NW N NE / W · E / SW S SE (heading indices: 0 E, 1 SE, 2 S, 3 SW, 4 W, 5 NW, 6 N, 7 NE)
const COMPASS = [5, 6, 7, 4, -1, 0, 3, 2, 1]

interface Flight { id: number; condition: string; f: FlightResponse | null; step: number; error?: string }
type Tally = Record<string, { hits: number; n: number }>

const fmtErr = (e: number) => (e < 1000 ? `${Math.round(e)} m` : `${(e / 1000).toFixed(1)} km`)
const samplesFor = (km: number) => Math.max(PIECE, Math.round((km * 1000) / SPACING_M) + 1)
const kmOf = (samples: number) => ((samples - 1) * SPACING_M) / 1000

export default function Demo() {
  const { data: meta } = useMeta()
  const [hm, setHm] = useState<Heightmap | null>(null)
  const [queries, setQueries] = useState<QueryIndex | null>(null)
  const [scenario, setScenario] = useState('combined')
  const [start, setStart] = useState<[number, number] | null>(null)
  const [rooms, setRooms] = useState<number[] | null>(null)
  const [heading, setHeading] = useState(0)
  const [km, setKm] = useState(MIN_KM)
  const [flight, setFlight] = useState<Flight | null>(null)
  const [tally, setTally] = useState<Tally>({})
  const [overview, setOverview] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const timers = useRef<number[]>([])
  const seq = useRef(0)

  useEffect(() => { if (meta) loadHeightmap(meta).then(setHm) }, [meta])
  useEffect(() => { getJSON<QueryIndex>('/api/queries?split=test').then(setQueries).catch(() => setQueries(null)) }, [])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const reset = () => { timers.current.forEach(clearTimeout); seq.current++; setFlight(null); setOverview(false) }

  // choose a start point; ask the server how far a flight can go from there on each heading
  const place = useCallback(async (p: [number, number], prefer?: number) => {
    reset(); setHint(null)
    const id = seq.current
    const r = await getJSON<{ rooms: number[] }>(`/api/room?row=${p[0].toFixed(2)}&col=${p[1].toFixed(2)}`).catch(() => null)
    if (id !== seq.current || !r) return
    const best = r.rooms.indexOf(Math.max(...r.rooms))
    if (r.rooms[best] < MIN_KM) { setHint('That spot is outside the blue test areas, or too close to their edge. Click inside a blue square.'); return }
    setStart(p); setRooms(r.rooms)
    setHeading((h) => { const want = prefer ?? h; return r.rooms[want] >= MIN_KM ? want : best })
  }, [])

  const pickRandom = useCallback(() => {
    if (!queries) return
    const i = Math.floor(Math.random() * queries.xy.length)
    place([queries.xy[i][0] / 30, queries.xy[i][1] / 30], queries.heading[i])
  }, [queries, place])

  const room = rooms ? Math.min(MAX_KM, rooms[heading]) : MIN_KM
  useEffect(() => { setKm((k) => Math.min(Math.max(k, MIN_KM), room)) }, [room])

  const samples = samplesFor(km)
  const fly = useCallback(async () => {
    if (!start) return
    timers.current.forEach(clearTimeout)
    timers.current = []
    const id = ++seq.current
    const condition = scenario
    setOverview(false)
    setFlight({ id, condition, f: null, step: 0 })
    const t0 = performance.now()
    try {
      const f = await postFlight({ row: start[0], col: start[1], heading, length_km: kmOf(samples), condition,
        seed: Math.floor(Math.random() * 1e6), methods: SIMPLE_KEYS })
      if (id !== seq.current) return
      setFlight({ id, condition, f, step: 0 })
      // the plane is already flying; reveal the reading once it lands, then the answer
      const landed = Math.max(0, flightMs(samples) + 150 - (performance.now() - t0))
      timers.current.push(window.setTimeout(() => id === seq.current && setFlight((x) => x && { ...x, step: 1 }), landed))
      timers.current.push(window.setTimeout(() => {
        if (id !== seq.current) return
        setFlight((x) => x && { ...x, step: 2 })
        setTally((t) => {
          const n = { ...t }
          for (const [k, r] of Object.entries(f.results)) {
            const cur = n[k] ?? { hits: 0, n: 0 }
            n[k] = { hits: cur.hits + (r.hit ? 1 : 0), n: cur.n + 1 }
          }
          return n
        })
      }, landed + ANSWER_MS))
    } catch (e) {
      if (id === seq.current) setFlight({ id, condition, f: null, step: 0, error: e instanceof Error ? e.message : 'request failed' })
    }
  }, [start, heading, samples, scenario])

  const onPick = useCallback((p: { row: number; col: number }) => place([p.row, p.col]), [place])

  const f = flight?.f
  const order = f ? Object.entries(f.results).filter(([k]) => SIMPLE_KEYS.includes(k)).sort((a, b) => a[1].error_m - b[1].error_m) : []
  const done = !!f && flight!.step >= 2
  const busy = !!flight && !flight.error && !done
  const pieces = f ? f.pieces.length : Math.ceil((samples - 1) / (PIECE - 1))
  // while a flight is shown, draw its own length; otherwise draw what the slider says
  const drawSamples = f ? f.samples : samples
  const selected = useMemo(() => (start ? { start, heading, samples: drawSamples } : null), [start, heading, drawSamples])
  const pins: Pin[] = useMemo(() => done
    ? [{ key: 'truth', row: f!.true_xy[0] / 30, col: f!.true_xy[1] / 30, color: '#16212b', size: 1.25 },
      ...order.map(([k, r]) => ({ key: k, row: r.xy[0] / 30, col: r.xy[1] / 30, color: methodColor(k) }))]
    : [], [done, f]) // eslint-disable-line react-hooks/exhaustive-deps
  // camera: the middle of the flight line, then every pin once the answer is in
  const frame = useMemo(() => {
    if (overview || !start) return { focus: null as [number, number] | null, zoom: 1 }
    const th = (heading * Math.PI) / 4, half = ((drawSamples - 1) / 2) * (SPACING_M / 30)
    const mid: [number, number] = [start[0] + half * Math.sin(th), start[1] + half * Math.cos(th)]
    const lineKm = kmOf(drawSamples)
    if (pins.length === 0) return { focus: mid, zoom: Math.max(1, lineKm / 6) }
    const rs = [...pins.map((p) => p.row), mid[0]], cs = [...pins.map((p) => p.col), mid[1]]
    const [r0, r1, c0, c1] = [Math.min(...rs), Math.max(...rs), Math.min(...cs), Math.max(...cs)]
    const spanKm = Math.max((Math.max(r1 - r0, c1 - c0) * 30) / 1000, lineKm * 0.8)
    return { focus: [(r0 + r1) / 2, (c0 + c1) / 2] as [number, number], zoom: Math.min(3.6, Math.max(0.65, spanKm / 9)) }
  }, [overview, start, heading, drawSamples, pins])

  const planeProp = useMemo(() => (flight && start && flight.step < 2 && !flight.error ? { start, heading, samples, key: String(flight.id) } : null), [flight?.id, flight?.step, flight?.error]) // eslint-disable-line react-hooks/exhaustive-deps
  const flights = Math.max(0, ...Object.values(tally).map((t) => t.n))
  const scen = SCENARIOS.find((s) => s.key === scenario)!
  const stage = !flight || flight.error ? -1 : !f ? 0 : flight.step
  const found = order.filter(([, r]) => r.hit).length
  const flownKm = f ? f.length_km : kmOf(samples)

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
          <div style={{ flex: 1 }}>
            <div className="dhead">Pick where it starts</div>
            <div className="dtext">Click inside a <span className="blue">blue square</span> on the map, or</div>
            <button className="btn ghost small" disabled={!queries} onClick={pickRandom}>Pick a random spot</button>
            {start && meta && <div className="dchosen">Starts at {fmtLonLat(pxToLonLat(meta, start[0], start[1]))}</div>}
            {hint && <div className="dwarn">{hint}</div>}
          </div>
        </div>

        {start && rooms && (
          <div className="dstep">
            <div className="dnum">2</div>
            <div style={{ flex: 1 }}>
              <div className="dhead">Direction and distance</div>
              <div className="droute">
                <div className="compass" role="group" aria-label="Flight direction">
                  {COMPASS.map((h, i) => h < 0
                    ? <span key={i} className="c">✈</span>
                    : <button key={i} aria-pressed={heading === h} disabled={busy || rooms[h] < MIN_KM}
                        title={rooms[h] < MIN_KM ? 'Not enough room this way' : `Up to ${Math.min(MAX_KM, rooms[h]).toFixed(1)} km`}
                        onClick={() => { reset(); setHeading(h) }}>{HEADING_NAMES[h]}</button>)}
                </div>
                <div className="dlen">
                  <div className="dlen-v"><b>{kmOf(samples).toFixed(1)} km</b> <span>· {samples} readings</span></div>
                  <input type="range" min={MIN_KM} max={room} step={0.06} value={km} disabled={busy || room <= MIN_KM + 0.01}
                    onChange={(e) => { if (flight) reset(); setKm(Number(e.target.value)) }} aria-label="Flight length" />
                  <div className="dlen-r"><span>3.8 km</span><span>{room.toFixed(1)} km max this way</span></div>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="dstep">
          <div className="dnum">{start ? 3 : 2}</div>
          <div style={{ flex: 1 }}>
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
          <div className="dnum">{start ? 4 : 3}</div>
          <div style={{ flex: 1 }}>
            <button className="btn accent dfly" disabled={!start || !hm || busy} onClick={fly}>
              {busy ? 'Flying…' : flight ? '▶ Fly again' : '▶ Fly and find it'}
            </button>
            {!start && <div className="dtext" style={{ marginTop: 6 }}>Pick a start point first.</div>}
            {!queries && <div className="dwarn">Waiting for the matching server…</div>}
          </div>
        </div>

        {flight && !flight.error && (
          <ol className="dprogress">
            <li className={stage > 0 ? 'ok' : stage === 0 ? 'now' : ''}>The aircraft flies {flownKm.toFixed(1)} km {HEADING_NAMES[heading]} and reads the ground {f ? f.samples : samples} times</li>
            <li className={stage > 1 ? 'ok' : stage === 1 ? 'now' : ''}>The readings get damaged: {SCENARIOS.find((s) => s.key === flight.condition)?.label.toLowerCase()}</li>
            <li className={stage > 1 ? 'ok' : stage === 1 ? 'now' : ''}>{pieces > 1
              ? `The reading is cut into ${pieces} pieces of 3.8 km; each method searches all 295,704 places for every piece, and the pieces must agree on one spot`
              : 'Each method searches all 295,704 places on the map'}</li>
            <li className={done ? 'ok' : ''}>{done ? `${found} of ${order.length} methods found it` : 'Answer'}</li>
          </ol>
        )}
        {flight?.error && <div className="dwarn">Flight failed: {flight.error}</div>}
        {start && <button className="btn ghost small" style={{ marginTop: 10 }} onClick={() => setOverview(true)}>See the whole map</button>}
        <div className="dnote dwhy">Why at least 3.8 km? The model reads the ground in fixed pieces of 64 readings, 60 m apart,
          which is 3.8 km. A longer flight is cut into 3.8 km pieces that must agree on one spot. A shorter one would need a retrained model.</div>
      </aside>

      {flight && f && flight.step >= 1 && (
        <div className="profile-dock demo-dock fade-in">
          <div className="t">What the aircraft measured · {f.length_km.toFixed(1)} km</div>
          <div className="legend" style={{ margin: '4px 0 0' }}>
            <span className="key"><span className="swatch" style={{ background: '#9aa0a6' }} />Real ground</span>
            <span className="key"><span className="swatch" style={{ background: '#c4622d' }} />Sensor reading (damaged)</span>
          </div>
          <ProfileChart height={120} compact animateKey={`d-${flight.id}`} series={[
            { key: 'c', label: 'Real ground', values: f.clean, color: '#16212b', width: 1.2, opacity: 0.45 },
            { key: 'q', label: 'Sensor reading', values: f.measured, color: '#c4622d', width: 1.7 },
          ]} />
          {done ? (
            <>
              <div className="t" style={{ marginTop: 12 }}>Where each method thinks it started</div>
              <div className="dlegend"><span className="pin black" /> real start <span className="pin col" /> a method's guess (pin colour)</div>
              <div className="demo-results">
                {order.map(([k, r], i) => (
                  <div key={k} className={`demo-row ${k === OURS ? 'ours' : ''}`} style={{ animationDelay: `${i * 120}ms` }}>
                    <span className="dot" style={{ background: methodColor(k) }} />
                    <span className="name">{simpleName(k)}{k === OURS ? ' (ours)' : ''}</span>
                    <span className={r.hit ? 'hit' : 'miss'}>{r.hit ? '✓ found' : '✗ missed'}</span>
                    <span className="mono err">{fmtErr(r.error_m)} off</span>
                    {pieces > 1 && <span className="mono first" title="Using only the first 3.8 km of this flight">first 3.8 km alone: {fmtErr(r.first_error_m)}</span>}
                  </div>
                ))}
              </div>
              <div className="dnote">Found = guess within 150 m of the real start. Why not 0 m? The map stores one reference profile every 120 m,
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
