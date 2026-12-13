import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import BlockMap, { type MapMarker } from '../components/BlockMap'
import ProfileChart from '../components/ProfileChart'
import { getJSON, type MatchResponse, type Noise, postMatch, type QueryIndex, type Status, useMeta } from '../lib/api'
import { CONDITIONS, HEADING_NAMES, METHODS, conditionLabel, methodColor, methodLabel } from '../lib/methods'
import { featured } from '../lib/summary'
import { fmtLonLat, metres, pxToLonLat } from '../lib/util'

type Terrain = 'any' | 'flat' | 'moderate' | 'rugged'
const GROUPS = ['Reference', 'Gaussian noise', 'Samples kept', 'Altitude bias', 'Linear drift', 'Combined']

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  const fill = ((value - min) / (max - min)) * 100
  return (
    <label className="field">
      <span className="field-row"><span className="small">{label}</span><span className="num">{value}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export default function Match() {
  const { data: meta } = useMeta()
  const [params, setParams] = useSearchParams()
  const [queries, setQueries] = useState<QueryIndex | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [index, setIndex] = useState(() => { const v = Number(params.get('index')); return Number.isInteger(v) && v >= 0 && v < 3000 && params.get('index') !== null ? v : 1412 })
  const [condition, setCondition] = useState(() => { const c = params.get('condition'); return c && CONDITIONS.some((x) => x.key === c) ? c : 'combined' })
  const [mode, setMode] = useState<'evaluated' | 'custom'>('evaluated')
  const [noise, setNoise] = useState<Noise>({ sigma: 10, bias: 0, drift: 5, keep: 0.5, seed: 1 })
  const [terrain, setTerrain] = useState<Terrain>('any')
  const [data, setData] = useState<MatchResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState('cnn_contrastive_alt')
  const [demean, setDemean] = useState(false)
  const reqId = useRef(0)

  useEffect(() => {
    getJSON<QueryIndex>('/api/queries?split=test').then(setQueries).catch((e) => setError(String(e.message ?? e)))
    getJSON<Status>('/api/status').then(setStatus).catch(() => {})
  }, [])

  // run the match whenever the query or the disturbance changes (custom sliders are debounced)
  useEffect(() => {
    const id = ++reqId.current
    const t = setTimeout(() => {
      setBusy(true)
      postMatch({ split: 'test', index, condition: mode === 'evaluated' ? condition : null, noise: mode === 'custom' ? noise : null })
        .then((r) => {
          if (id !== reqId.current) return
          setData(r)
          setError(null)
          if (!r.results[selected]) setSelected(featured(Object.keys(r.results)))
        })
        .catch((e) => id === reqId.current && setError(e.message))
        .finally(() => id === reqId.current && setBusy(false))
    }, mode === 'custom' ? 260 : 0)
    setParams({ index: String(index), ...(mode === 'evaluated' ? { condition } : {}) }, { replace: true })
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, condition, mode, noise])

  const shuffle = () => {
    if (!queries) return
    const [t1, t2] = queries.tertiles
    const pool = queries.roughness.map((r, i) => ({ r, i })).filter(({ r }) =>
      terrain === 'any' ? true : terrain === 'flat' ? r <= t1 : terrain === 'moderate' ? r > t1 && r <= t2 : r > t2)
    setIndex(pool[Math.floor(Math.random() * pool.length)].i)
  }

  const block = useMemo(() => meta && data ? meta.blocks.find((b) => b.id === data.true_block) ?? null : null, [meta, data])
  const order = METHODS.map((m) => m.key).filter((k) => data?.results[k])
  const sel = data?.results[selected]

  const markers = useMemo<MapMarker[]>(() => {
    if (!data) return []
    const ms: MapMarker[] = []
    if (sel) sel.top.slice(1).forEach((c, i) => ms.push({ key: `c${i}`, xy: c.xy, color: methodColor(selected), kind: 'candidate' }))
    order.filter((k) => k !== selected).forEach((k) => {
      const t = data.results[k].top[0]
      ms.push({ key: k, xy: t.xy, heading: t.heading, color: methodColor(k), kind: 'prediction' })
    })
    if (sel) ms.push({ key: selected, xy: sel.top[0].xy, heading: sel.top[0].heading, color: methodColor(selected), kind: 'prediction' })
    ms.push({ key: 'truth', xy: data.true_xy, heading: data.true_heading, color: '#16212b', kind: 'truth' })
    return ms
  }, [data, sel, selected, order])

  const ll = meta && data ? pxToLonLat(meta, data.true_xy[0] / 30, data.true_xy[1] / 30) : null
  const outside = sel && block && (sel.top[0].block !== block.id)
  const missingModels = status && status.models.length < 2

  return (
    <div className="page" style={{ paddingTop: 'calc(var(--nav-h) + 26px)' }}>
      <div className="lab">
        {/* ------------------------------------------------ controls */}
        <aside className="lab-side">
          <div>
            <h1 className="page-title" style={{ fontSize: 32 }}>Matching lab</h1>
            <p className="small muted" style={{ margin: '8px 0 0' }}>
              One measured profile, scored against all 295,704 reference profiles of the test split by every method.
            </p>
          </div>

          <div className="group" style={{ display: 'grid', gap: 12 }}>
            <div className="label">Query</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="display" style={{ fontSize: 26 }}>#{index}</span>
              <span style={{ display: 'flex', gap: 6 }}>
                <button className="btn ghost small" aria-label="Previous query" onClick={() => setIndex((i) => Math.max(0, i - 1))}>←</button>
                <button className="btn ghost small" aria-label="Next query" onClick={() => setIndex((i) => Math.min(2999, i + 1))}>→</button>
                <button className="btn small" onClick={shuffle}>Shuffle</button>
              </span>
            </div>
            <div className="seg" style={{ width: '100%' }}>
              {(['any', 'flat', 'moderate', 'rugged'] as Terrain[]).map((t) => (
                <button key={t} style={{ flex: 1 }} aria-pressed={terrain === t} onClick={() => setTerrain(t)}>{t === 'any' ? 'Any' : t[0].toUpperCase() + t.slice(1)}</button>
              ))}
            </div>
            {data && (
              <dl className="query-meta">
                <dt>Terrain</dt><dd>{data.terrain} · {data.roughness.toFixed(1)} m</dd>
                <dt>Heading</dt><dd>{HEADING_NAMES[data.true_heading]}</dd>
                <dt>Block</dt><dd>{data.true_block.replace('region2_', '')}</dd>
                <dt>Position</dt><dd>{ll && fmtLonLat(ll)}</dd>
              </dl>
            )}
          </div>

          <div className="group" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="label">Disturbance</span>
              <div className="seg">
                <button aria-pressed={mode === 'evaluated'} onClick={() => setMode('evaluated')}>Evaluated</button>
                <button aria-pressed={mode === 'custom'} onClick={() => setMode('custom')}>Custom</button>
              </div>
            </div>
            {mode === 'evaluated' ? (
              <div className="cond-groups">
                {GROUPS.map((g) => (
                  <div className="cond-group" key={g}>
                    <span className="g">{g === 'Samples kept' ? 'Kept' : g}</span>
                    <div className="chips">
                      {CONDITIONS.filter((c) => c.group === g).map((c) => (
                        <button key={c.key} className="chip" aria-pressed={condition === c.key} onClick={() => setCondition(c.key)}>{c.label}</button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                <Slider label="Gaussian noise σ" value={noise.sigma} min={0} max={40} step={1} unit=" m" onChange={(v) => setNoise({ ...noise, sigma: v })} />
                <Slider label="Altitude bias (std)" value={noise.bias} min={0} max={60} step={1} unit=" m" onChange={(v) => setNoise({ ...noise, bias: v })} />
                <Slider label="Linear drift (std)" value={noise.drift} min={0} max={60} step={1} unit=" m" onChange={(v) => setNoise({ ...noise, drift: v })} />
                <Slider label="Samples kept" value={Math.round(noise.keep * 100)} min={10} max={100} step={5} unit=" %" onChange={(v) => setNoise({ ...noise, keep: v / 100 })} />
                <button className="btn ghost small" style={{ justifySelf: 'start' }} onClick={() => setNoise({ ...noise, seed: noise.seed + 1 })}>New noise draw</button>
              </div>
            )}
          </div>
        </aside>

        {/* ------------------------------------------------ map + profile */}
        <section style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12, gap: 16 }}>
            <div>
              <div className="label" style={{ marginBottom: 4 }}>Similarity surface · {mode === 'evaluated' ? conditionLabel(condition) : 'custom disturbance'}</div>
              <h2 className="section-title" style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
                <span style={{ color: methodColor(selected) }}>{methodLabel(selected)}</span>
                {sel && <span className={`verdict ${sel.hit ? 'hit' : 'miss'}`}>{sel.hit ? 'located' : 'missed'}</span>}
              </h2>
            </div>
            {sel && <div className="num" style={{ fontSize: 13, color: 'var(--ink-2)' }}>error {metres(sel.error_m)}</div>}
          </div>

          {error && <p className="notice">{error}</p>}
          {block ? (
            <div style={{ position: 'relative' }}>
              <BlockMap block={block} map={sel?.map} markers={markers} revealKey={`${index}-${condition}-${selected}-${JSON.stringify(mode === 'custom' ? noise : '')}`} />
              <AnimatePresence>
                {busy && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    style={{ position: 'absolute', right: 12, top: 12, fontSize: 11, fontFamily: 'var(--mono)', background: 'rgba(251,250,246,.9)', padding: '4px 8px', borderRadius: 4 }}>
                    scoring 295,704 references…
                  </motion.div>
                )}
              </AnimatePresence>
              {outside && sel && (
                <div style={{ position: 'absolute', left: 12, bottom: 12, fontSize: 12, background: 'rgba(251,250,246,.92)', padding: '6px 10px', borderRadius: 5 }}>
                  Top match lies in another test block ({sel.top[0].block.replace('region2_', '')}), {metres(sel.error_m)} away.
                </div>
              )}
            </div>
          ) : <div className="skeleton" style={{ aspectRatio: '1 / 1' }} />}

          <div className="legend" style={{ marginTop: 12, justifyContent: 'space-between' }}>
            <span style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <span className="key"><span className="dot" style={{ background: '#ffffff', border: '2px solid #16212b' }} />True start &amp; track</span>
              <span className="key"><span className="dot" style={{ border: '1.5px dashed #16212b', width: 12, height: 12 }} />150 m tolerance</span>
              <span className="key"><span className="dot" style={{ background: methodColor(selected) }} />Top-1 · rings: top-2…5</span>
            </span>
            <span className="key">
              <span className="muted">similarity percentile</span>
              <span style={{ width: 90, height: 6, borderRadius: 3, background: 'linear-gradient(90deg, rgba(63,127,128,.15), #3a6b9f 55%, #c4622d 90%, #e0a07a)' }} />
              <span className="mono muted" style={{ fontSize: 10.5 }}>86 → 100</span>
            </span>
          </div>

          {data && sel && (
            <div style={{ marginTop: 28 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <div className="legend">
                  <span className="key"><span className="swatch" style={{ background: '#c4622d', height: 2 }} />Measured query</span>
                  <span className="key"><span className="swatch" style={{ background: methodColor(selected) }} />Top-1 reference</span>
                  <span className="key"><span className="swatch" style={{ background: 'repeating-linear-gradient(90deg,#16212b 0 4px,transparent 4px 7px)' }} />True terrain</span>
                </div>
                <div className="seg">
                  <button aria-pressed={!demean} onClick={() => setDemean(false)}>Absolute</button>
                  <button aria-pressed={demean} onClick={() => setDemean(true)}>Demeaned</button>
                </div>
              </div>
              <ProfileChart
                height={230}
                demean={demean}
                animateKey={`${index}-${condition}-${selected}`}
                series={[
                  { key: 'clean', label: 'True terrain', values: data.clean, color: '#16212b', dash: '4 3', width: 1.2, opacity: 0.7 },
                  { key: 'ref', label: `${methodLabel(selected)} top-1`, values: sel.top[0].profile, color: methodColor(selected), width: 2 },
                  { key: 'q', label: 'Measured query', values: data.query, color: '#c4622d', width: 1.6 },
                ]}
              />
            </div>
          )}
        </section>

        {/* ------------------------------------------------ methods */}
        <aside className="lab-side">
          <div>
            <div className="label" style={{ marginBottom: 6 }}>Methods · top-1 error</div>
            <div className="method-list">
              {order.map((k) => {
                const r = data!.results[k]
                return (
                  <button key={k} className="method-row" aria-pressed={selected === k} onClick={() => setSelected(k)}>
                    <span className="dot" style={{ background: methodColor(k) }} />
                    <span className="name">{methodLabel(k)}</span>
                    <span className="err">{metres(r.error_m)}</span>
                    <span className="sub">
                      <span className={`verdict ${r.hit ? 'hit' : 'miss'}`}>{r.hit ? 'located' : 'missed'}</span>
                      <span title="Ambiguity margin: how clearly the best match beats the best rival more than 300 m away">margin {r.margin.toFixed(3)}</span>
                    </span>
                  </button>
                )
              })}
              {!data && Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 44, margin: '6px 0' }} />)}
            </div>
            {missingModels && <p className="notice" style={{ marginTop: 10 }}>Learned methods appear once their checkpoints exist (src/train.py).</p>}
          </div>
          {data && block && (
            <div>
              <div className="label">All similarity surfaces</div>
              <div className="minimaps" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
                {order.map((k) => {
                  const r = data.results[k]
                  return (
                    <button key={k} className="minimap" aria-pressed={selected === k} onClick={() => setSelected(k)}>
                      <BlockMap block={block} map={r.map} compact showProfileLines={false} revealKey={`${index}-${condition}`}
                        markers={[{ key: 't', xy: data.true_xy, color: '#16212b', kind: 'truth' }, { key: 'p', xy: r.top[0].xy, color: methodColor(k), kind: 'prediction' }]} />
                      <span className="cap"><span>{METHODS.find((m) => m.key === k)?.short}</span><span className={`verdict ${r.hit ? 'hit' : 'miss'}`}>{r.hit ? '✓' : '×'}</span></span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
