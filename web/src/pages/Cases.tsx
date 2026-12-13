import * as d3 from 'd3'
import { memo, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AxisBottom, AxisLeft, ChartFrame, Tooltip } from '../components/chart'
import { type Predictions, type QueryIndex, useJSON } from '../lib/api'
import { CONDITIONS, METHODS, conditionLabel, methodColor, methodLabel } from '../lib/methods'
import { metres } from '../lib/util'

const TOL = 150

/**
 * The 3,000-dot scatter, drawn once per data/size change. Hover and click are handled by one listener on the
 * group (reading data-i), so moving the mouse never re-renders the dots.
 */
const Dots = memo(function Dots({ w, h, A, B, ca, cb, onTip, onOpen }: {
  w: number; h: number; A: number[]; B: number[]; ca: string; cb: string
  onTip: (t: { i: number; x: number; y: number } | null) => void; onOpen: (i: number) => void
}) {
  const m = { t: 10, r: 14, b: 40, l: 54 }
  const size = Math.min(w - m.l - m.r, h - m.t - m.b)
  const x = d3.scaleLog().domain([5, 60000]).range([m.l, m.l + size]).clamp(true)
  const y = d3.scaleLog().domain([5, 60000]).range([m.t + size, m.t]).clamp(true)
  const jitter = (i: number) => 1 + (((i * 2654435761) % 1000) / 1000 - 0.5) * 0.18
  const idx = (e: React.MouseEvent) => Number((e.target as Element).getAttribute('data-i'))
  return (
    <g style={{ cursor: 'pointer' }}
      onMouseMove={(e) => { const i = idx(e); if (Number.isFinite(i) && (e.target as Element).tagName === 'circle') onTip({ i, x: e.clientX, y: e.clientY }) }}
      onMouseLeave={() => onTip(null)}
      onClick={(e) => { const i = idx(e); if (Number.isFinite(i)) onOpen(i) }}>
      {A.map((ea, i) => {
        const ha = ea <= TOL, hb = B[i] <= TOL
        return <circle key={i} data-i={i} cx={x(Math.max(5, ea) * jitter(i))} cy={y(Math.max(5, B[i]) * jitter(i + 7))} r={2.4}
          fill={ha && hb ? '#b9bdb4' : hb ? cb : ha ? ca : '#d23a2a'} opacity={0.62} />
      })}
    </g>
  )
}, (p, q) => p.w === q.w && p.h === q.h && p.A === q.A && p.B === q.B && p.ca === q.ca && p.cb === q.cb)

export default function Cases() {
  const [cond, setCond] = useState('combined')
  const [aSel, setA] = useState('mse_raw')
  const [bSel, setB] = useState('cnn_contrastive_alt')
  const [quad, setQuad] = useState<'b_only' | 'a_only' | 'both_miss' | 'both_hit'>('b_only')
  const [tip, setTip] = useState<{ i: number; x: number; y: number } | null>(null)
  const preds = useJSON<Predictions>(`/api/predictions?split=test&condition=${cond}`)
  const queries = useJSON<QueryIndex>('/api/queries?split=test')
  const navigate = useNavigate()
  const algs = METHODS.map((m) => m.key).filter((k) => preds.data?.[k])
  // fall back to available methods when a selection has no predictions for this condition
  const a = algs.includes(aSel) ? aSel : (algs[0] ?? aSel)
  const b = algs.includes(bSel) ? bSel : (algs.filter((k) => k !== a).at(-1) ?? bSel)
  const A = preds.data?.[a]
  const B = preds.data?.[b]

  const stats = useMemo(() => {
    if (!A || !B) return null
    const q = { both_hit: [] as number[], a_only: [] as number[], b_only: [] as number[], both_miss: [] as number[] }
    A.err.forEach((ea, i) => {
      const ha = ea <= TOL
      const hb = B.err[i] <= TOL
      q[ha && hb ? 'both_hit' : ha ? 'a_only' : hb ? 'b_only' : 'both_miss'].push(i)
    })
    return q
  }, [A, B])

  const terrainOf = (i: number) => {
    if (!queries.data) return ''
    const r = queries.data.roughness[i]
    const [t1, t2] = queries.data.tertiles
    return r <= t1 ? 'flat' : r <= t2 ? 'moderate' : 'rugged'
  }

  const list = useMemo(() => {
    if (!stats || !A || !B) return []
    const ids = stats[quad]
    const key = quad === 'b_only' ? A.err : quad === 'a_only' ? B.err : quad === 'both_miss' ? A.err.map((v, i) => Math.min(v, B.err[i])) : A.margin
    return [...ids].sort((x, y) => key[y] - key[x]).slice(0, 14)
  }, [stats, quad, A, B])

  const QUADS = [
    { k: 'b_only' as const, label: `${methodLabel(b)} only` },
    { k: 'a_only' as const, label: `${methodLabel(a)} only` },
    { k: 'both_miss' as const, label: 'Both miss' },
    { k: 'both_hit' as const, label: 'Both locate' },
  ]

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">Where methods <em className="serif">disagree</em></h1>
        <p className="lede">
          Every dot is one of the 3,000 test queries, placed by the localisation error of two methods. Dashed lines mark the
          150 m tolerance. Pick a dot or a case to open it in the matching lab.
        </p>
      </header>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 22 }}>
        <label className="small muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Horizontal
          <select className="select" value={a} onChange={(e) => setA(e.target.value)}>{algs.map((k) => <option key={k} value={k}>{methodLabel(k)}</option>)}</select>
        </label>
        <label className="small muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Vertical
          <select className="select" value={b} onChange={(e) => setB(e.target.value)}>{algs.map((k) => <option key={k} value={k}>{methodLabel(k)}</option>)}</select>
        </label>
        <label className="small muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Condition
          <select className="select" value={cond} onChange={(e) => setCond(e.target.value)}>
            {CONDITIONS.map((c) => <option key={c.key} value={c.key}>{conditionLabel(c.key)}</option>)}
          </select>
        </label>
      </div>

      {preds.error && <p className="notice">{preds.error}</p>}
      <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)', alignItems: 'start' }}>
        <div>
          {A && B ? (
            <ChartFrame height={560}>
              {(w, h) => {
                const m = { t: 10, r: 14, b: 40, l: 54 }
                const size = Math.min(w - m.l - m.r, h - m.t - m.b)
                const x = d3.scaleLog().domain([5, 60000]).range([m.l, m.l + size]).clamp(true)
                const y = d3.scaleLog().domain([5, 60000]).range([m.t + size, m.t]).clamp(true)
                const ticks = [10, 100, 1000, 10000]
                const fmt = (v: number) => (v >= 1000 ? `${v / 1000} km` : `${v} m`)
                const col = (i: number) => {
                  const ha = A.err[i] <= TOL
                  const hb = B.err[i] <= TOL
                  return ha && hb ? '#b9bdb4' : hb ? methodColor(b) : ha ? methodColor(a) : '#d23a2a'
                }
                const jitter = (i: number) => 1 + (((i * 2654435761) % 1000) / 1000 - 0.5) * 0.18
                return (
                  <svg width={w} height={h}>
                    <rect x={m.l} y={m.t} width={x(TOL) - m.l} height={y(TOL) - m.t} fill={methodColor(b)} opacity={0.06} />
                    <rect x={x(TOL)} y={y(TOL)} width={m.l + size - x(TOL)} height={m.t + size - y(TOL)} fill={methodColor(a)} opacity={0.06} />
                    <line x1={x(TOL)} x2={x(TOL)} y1={m.t} y2={m.t + size} stroke="var(--ink-3)" strokeDasharray="4 4" />
                    <line y1={y(TOL)} y2={y(TOL)} x1={m.l} x2={m.l + size} stroke="var(--ink-3)" strokeDasharray="4 4" />
                    <line x1={x(5)} y1={y(5)} x2={x(60000)} y2={y(60000)} stroke="var(--rule)" />
                    <AxisLeft scale={y} x={m.l} ticks={ticks} format={fmt} />
                    <AxisBottom scale={x} y={m.t + size} ticks={ticks} format={fmt} />
                    <text x={m.l + size} y={m.t + size + 34} textAnchor="end" className="axis-title">{methodLabel(a)} error</text>
                    <text x={m.l + 6} y={m.t + 12} className="axis-title">{methodLabel(b)} error ↑</text>
                    <Dots w={w} h={h} A={A.err} B={B.err} ca={methodColor(a)} cb={methodColor(b)}
                      onTip={setTip} onOpen={(i) => navigate(`/match?index=${i}&condition=${cond}`)} />
                    {tip && <circle cx={x(Math.max(5, A.err[tip.i]) * jitter(tip.i))} cy={y(Math.max(5, B.err[tip.i]) * jitter(tip.i + 7))} r={5}
                      fill={col(tip.i)} stroke="#fff" strokeWidth={1.5} pointerEvents="none" />}
                    <text x={x(TOL) - 8} y={m.t + size - 10} textAnchor="end" style={{ fill: 'var(--ink-3)', fontSize: 11 }}>both locate</text>
                    <text x={m.l + size - 6} y={m.t + 16} textAnchor="end" style={{ fill: 'var(--miss)', fontSize: 11 }}>both miss</text>
                  </svg>
                )
              }}
            </ChartFrame>
          ) : <div className="skeleton" style={{ height: 560 }} />}
          {tip && A && B && (
            <Tooltip x={tip.x} y={tip.y}>
              <div style={{ marginBottom: 3 }}>Query #{tip.i} · {terrainOf(tip.i)}</div>
              <div className="muted">{methodLabel(a)} <span className="mono">{metres(A.err[tip.i])}</span></div>
              <div className="muted">{methodLabel(b)} <span className="mono">{metres(B.err[tip.i])}</span></div>
              <div className="muted" style={{ marginTop: 3 }}>click to open in the lab</div>
            </Tooltip>
          )}
        </div>

        <div>
          {stats && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 0, borderBottom: '1px solid var(--rule)', marginBottom: 6 }}>
              {QUADS.map((q) => (
                <button key={q.k} onClick={() => setQuad(q.k)} style={{
                  border: 0, background: 'none', textAlign: 'left', cursor: 'pointer', padding: '0 0 12px',
                  borderBottom: `2px solid ${quad === q.k ? 'var(--ink)' : 'transparent'}`, marginBottom: -1,
                }}>
                  <div className="display" style={{ fontSize: 30, color: q.k === 'b_only' ? methodColor(b) : q.k === 'a_only' ? methodColor(a) : q.k === 'both_miss' ? 'var(--miss)' : 'var(--ink-3)' }}>
                    {stats[q.k].length}
                  </div>
                  <div className="small muted" style={{ lineHeight: 1.3, paddingRight: 8 }}>{q.label}</div>
                </button>
              ))}
            </div>
          )}
          <table className="data" style={{ marginTop: 8 }}>
            <thead><tr><th>Query</th><th>Terrain</th><th className="num">{METHODS.find((m) => m.key === a)?.short}</th><th className="num">{METHODS.find((m) => m.key === b)?.short}</th><th /></tr></thead>
            <tbody>
              {list.map((i) => (
                <tr key={i} style={{ cursor: 'pointer' }} onClick={() => navigate(`/match?index=${i}&condition=${cond}`)}>
                  <td className="mono">#{i}</td>
                  <td className="muted">{terrainOf(i)}</td>
                  <td className="num mono" style={{ color: A!.err[i] <= TOL ? 'var(--hit)' : 'var(--miss)' }}>{metres(A!.err[i])}</td>
                  <td className="num mono" style={{ color: B!.err[i] <= TOL ? 'var(--hit)' : 'var(--miss)' }}>{metres(B!.err[i])}</td>
                  <td className="num"><span className="link-arrow small">open →</span></td>
                </tr>
              ))}
              {stats && !list.length && <tr><td colSpan={5} className="muted">No queries in this group.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
