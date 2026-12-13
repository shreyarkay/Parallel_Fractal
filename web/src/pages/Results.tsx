import * as d3 from 'd3'
import SheetMark from '../fx/SheetMark'
import { useMemo, useState } from 'react'
import { AxisBottom, AxisLeft, ChartFrame, GridX, Tooltip } from '../components/chart'
import LineChart, { type Series } from '../components/LineChart'
import MethodLegend from '../components/MethodLegend'
import { type Predictions, type ResultRow, type Split, useJSON, useResults } from '../lib/api'
import { CONDITIONS, conditionLabel, methodColor, methodLabel, methodShort } from '../lib/methods'
import { availableAlgorithms, featured, pick } from '../lib/summary'
import { metres, num, pct } from '../lib/util'

type Metric = 'top1_accuracy' | 'top5_accuracy' | 'median_localization_error_m'
const METRICS: { key: Metric; label: string }[] = [
  { key: 'top1_accuracy', label: 'Top-1 within 150 m' },
  { key: 'top5_accuracy', label: 'Top-5 within 150 m' },
  { key: 'median_localization_error_m', label: 'Median error' },
]
const MATRIX_CONDS = ['clean', 'sigma1', 'sigma2', 'sigma5', 'sigma10', 'sigma20', 'keep75', 'keep50', 'keep25', 'bias5', 'bias20', 'drift5', 'drift20', 'combined']

function Matrix({ rows, algs, split, metric }: { rows: ResultRow[]; algs: string[]; split: Split; metric: Metric }) {
  const [tip, setTip] = useState<{ r: ResultRow; x: number; y: number } | null>(null)
  const isErr = metric === 'median_localization_error_m'
  const color = isErr
    ? d3.scaleSequentialLog([30, 20000], (t) => d3.interpolateRgb('#1f5c42', '#eef3f8')(t))
    : (v: number) => d3.interpolateRgbBasis(['#fafafa', '#e8f1ec', '#cfdcc4', '#7fa98a', '#2f6b4f'])(Math.pow(Math.max(0, Math.min(1, (v - 0.3) / 0.7)), 2.5))
  const groups = MATRIX_CONDS.map((k) => CONDITIONS.find((c) => c.key === k)!)
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="matrix">
        <thead>
          <tr>
            <th className="row-h" />
            {groups.map((c, i) => (
              <th key={c.key}>
                <span className="grp" style={{ visibility: i === 0 || groups[i - 1].group !== c.group ? 'visible' : 'hidden' }}>
                  {c.group === 'Samples kept' ? 'Kept' : c.group === 'Gaussian noise' ? 'Noise σ' : c.group.replace('Altitude ', '').replace('Linear ', '')}
                </span>
                {c.group === 'Gaussian noise' ? c.label.replace('σ ', '') : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {algs.map((a) => (
            <tr key={a}>
              <td className="row-h"><span className="dot" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: methodColor(a), marginRight: 9 }} />{methodLabel(a)}</td>
              {MATRIX_CONDS.map((c) => {
                const r = pick(rows, split, c, a)
                if (!r) return <td key={c}><div className="cell" style={{ color: 'var(--ink-4)' }}>—</div></td>
                const vals = algs.map((x) => pick(rows, split, c, x)?.[metric]).filter((v): v is number => v != null)
                const best = isErr ? Math.min(...vals) : Math.max(...vals)
                const v = r[metric] as number
                const bg = color(isErr ? Math.max(30, v) : v)
                const dark = d3.hsl(bg).l < 0.55
                return (
                  <td key={c}>
                    <div className={`cell ${v === best ? 'best' : ''}`} style={{ background: bg, color: dark ? '#ffffff' : 'var(--ink)' }}
                      onMouseMove={(e) => setTip({ r, x: e.clientX, y: e.clientY })} onMouseLeave={() => setTip(null)}>
                      {isErr ? (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v)) : (v * 100).toFixed(1)}
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {tip && (
        <Tooltip x={tip.x} y={tip.y}>
          <div style={{ marginBottom: 4 }}><strong style={{ fontWeight: 500 }}>{methodLabel(tip.r.algorithm)}</strong> · {conditionLabel(tip.r.condition)}</div>
          <div className="muted">Top-1 <span className="mono">{pct(tip.r.top1_accuracy)}</span> · Top-5 <span className="mono">{pct(tip.r.top5_accuracy)}</span></div>
          <div className="muted">Median <span className="mono">{metres(tip.r.median_localization_error_m)}</span> · P90 <span className="mono">{metres(tip.r.p90_localization_error_m)}</span></div>
          <div className="muted">Flat / moderate / rugged <span className="mono">{pct(tip.r.top1_flat, 0)} / {pct(tip.r.top1_moderate, 0)} / {pct(tip.r.top1_rugged, 0)}</span></div>
        </Tooltip>
      )}
    </div>
  )
}

function Dumbbell({ rows, algs, split, condition }: { rows: ResultRow[]; algs: string[]; split: Split; condition: string }) {
  const keys = [['top1_flat', 'Flat'], ['top1_moderate', 'Moderate'], ['top1_rugged', 'Rugged']] as const
  const shapes = { top1_flat: 'circle', top1_moderate: 'square', top1_rugged: 'diamond' }
  return (
    <ChartFrame height={algs.length * 30 + 44}>
      {(w, h) => {
        const m = { t: 8, r: 16, b: 30, l: 170 }
        const x = d3.scaleLinear().domain([0, 1]).range([m.l, w - m.r])
        const y = d3.scalePoint<string>().domain(algs).range([m.t + 12, h - m.b - 8])
        const xt = [0, 0.25, 0.5, 0.75, 1]
        return (
          <svg width={w} height={h}>
            <GridX scale={x} ticks={xt} y1={m.t} y2={h - m.b} />
            <AxisBottom scale={x} y={h - m.b} ticks={xt} format={(v) => `${v * 100}%`} />
            {algs.map((a) => {
              const r = pick(rows, split, condition, a)
              if (!r) return null
              const vs = keys.map(([k]) => r[k] as number)
              const yy = y(a)!
              return (
                <g key={a}>
                  <text x={m.l - 14} y={yy} dy="0.32em" textAnchor="end" style={{ fill: 'var(--ink-2)', fontSize: 12 }}>{methodLabel(a)}</text>
                  <line x1={x(Math.min(...vs))} x2={x(Math.max(...vs))} y1={yy} y2={yy} stroke={methodColor(a)} strokeOpacity={0.35} strokeWidth={6} strokeLinecap="round" />
                  {keys.map(([k], i) => {
                    const cx = x(vs[i])
                    const s = shapes[k]
                    return s === 'circle' ? <circle key={k} cx={cx} cy={yy} r={4.5} fill="var(--surface)" stroke={methodColor(a)} strokeWidth={1.8} />
                      : s === 'square' ? <rect key={k} x={cx - 4} y={yy - 4} width={8} height={8} fill={methodColor(a)} opacity={0.6} />
                      : <path key={k} d={`M${cx},${yy - 5.5} L${cx + 5.5},${yy} L${cx},${yy + 5.5} L${cx - 5.5},${yy} Z`} fill={methodColor(a)} />
                  })}
                </g>
              )
            })}
          </svg>
        )
      }}
    </ChartFrame>
  )
}

function CostScatter({ rows, algs }: { rows: ResultRow[]; algs: string[] }) {
  const [tip, setTip] = useState<{ r: ResultRow; c: ResultRow; x: number; y: number } | null>(null)
  const pts = algs.map((a) => ({ a, r: pick(rows, 'test', 'combined', a), c: pick(rows, 'test', 'clean', a) })).filter((p) => p.r && p.c) as { a: string; r: ResultRow; c: ResultRow }[]
  return (
    <ChartFrame height={300}>
      {(w, h) => {
        const m = { t: 16, r: 20, b: 40, l: 48 }
        const ms = pts.map((p) => p.c.avg_query_runtime_ms)
        const x = d3.scaleLog().domain([Math.min(...ms) * 0.6, Math.max(...ms) * 1.6]).range([m.l, w - m.r])
        const y = d3.scaleLinear().domain([Math.max(0, Math.min(...pts.map((p) => p.r.top1_accuracy)) - 0.08), 1]).range([h - m.b, m.t]).nice(4)
        const xt = x.ticks(4).filter((v) => [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30].some((k) => Math.abs(v - k) < 1e-9))
        return (
          <>
            <svg width={w} height={h}>
              <GridX scale={x} ticks={xt} y1={m.t} y2={h - m.b} />
              <AxisLeft scale={y} x={m.l} ticks={y.ticks(4)} format={(v) => `${Math.round(v * 100)}%`} />
              <AxisBottom scale={x} y={h - m.b} ticks={xt} format={(v) => `${v}`} title="CPU ms per query (log)" width={w - m.r} />
              {(() => {
                // place labels, nudging down any that would overlap an already placed one
                const placed: { x: number; y: number }[] = []
                return [...pts].sort((p, q) => q.r.top1_accuracy - p.r.top1_accuracy).map((p) => {
                  const px = x(p.c.avg_query_runtime_ms)
                  const py = y(p.r.top1_accuracy)
                  let ly = py
                  while (placed.some((o) => Math.abs(o.x - px) < 70 && Math.abs(o.y - ly) < 14)) ly += 14
                  placed.push({ x: px, y: ly })
                  return (
                    <g key={p.a} onMouseMove={(e) => setTip({ r: p.r, c: p.c, x: e.clientX, y: e.clientY })} onMouseLeave={() => setTip(null)}>
                      <circle cx={px} cy={py} r={7} fill={methodColor(p.a)} stroke="var(--surface)" strokeWidth={2} />
                      <text x={px + 11} y={ly} dy="0.32em" style={{ fill: 'var(--ink-2)', fontSize: 11.5 }}>{methodShort(p.a)}</text>
                    </g>
                  )
                })
              })()}
            </svg>
            {tip && (
              <Tooltip x={tip.x} y={tip.y}>
                <div style={{ marginBottom: 4 }}>{methodLabel(tip.r.algorithm)}</div>
                <div className="muted">Top-1 (combined) <span className="mono">{pct(tip.r.top1_accuracy)}</span></div>
                <div className="muted">Query time <span className="mono">{tip.c.avg_query_runtime_ms.toFixed(3)} ms</span> (batched, CPU)</div>
                {tip.c.single_query_latency_ms != null && <div className="muted">Single query <span className="mono">{tip.c.single_query_latency_ms.toFixed(2)} ms</span></div>}
                <div className="muted">Database preparation <span className="mono">{tip.c.db_prep_time_s.toFixed(2)} s</span></div>
                {tip.c.n_params != null && <div className="muted">Parameters <span className="mono">{num(tip.c.n_params)}</span> · {tip.c.checkpoint_mb?.toFixed(2)} MB</div>}
              </Tooltip>
            )}
          </>
        )
      }}
    </ChartFrame>
  )
}

function riskCoverage(p: { err: number[]; margin: number[] }) {
  const idx = p.err.map((_, i) => i).sort((a, b) => p.margin[b] - p.margin[a])
  const out: [number, number][] = []
  let hits = 0
  idx.forEach((i, k) => {
    if (p.err[i] <= 150) hits++
    const cov = (k + 1) / idx.length
    if ((k + 1) % 30 === 0 || k === idx.length - 1) out.push([cov, hits / (k + 1)])
  })
  return out
}

const ABLATION_TEXT: Record<string, string> = {
  contrastive: 'Main model: local hard-negative batches, false-negative mask, full augmentation, dual input, τ 0.1, 64-D',
  abl_random_batch: 'Random in-batch negatives instead of local groups',
  abl_no_false_neg_mask: 'No false-negative mask',
  abl_aug_noise_only: 'Augmentation: Gaussian noise only',
  abl_aug_none: 'No augmentation (clean ↔ shifted clean)',
  abl_feat_amp: 'Input: amplitude channel only',
  abl_feat_shape: 'Input: shape (standardised) channel only',
  abl_tau_005: 'Temperature τ = 0.05',
  abl_tau_02: 'Temperature τ = 0.2',
  abl_emb32: '32-D embedding',
  abl_emb128: '128-D embedding',
  supervised: 'Supervised: cross-entropy over 500 m cells × 8 headings',
  abl_sup_cell250: 'Supervised with 250 m cells',
}

export default function Results() {
  const { data, error } = useResults()
  const [split, setSplit] = useState<Split>('test')
  const [metric, setMetric] = useState<Metric>('top1_accuracy')
  const [focus, setFocus] = useState<string | null>(null)
  const [cond, setCond] = useState('combined')
  const preds = useJSON<Predictions>(`/api/predictions?split=test&condition=${cond}`)
  const rows = data?.rows ?? []
  const algs = useMemo(() => availableAlgorithms(rows), [rows])

  const curves = useMemo(() => {
    const mk = (keys: [string, number][]): Series[] => algs.map((a) => ({
      key: a, label: methodLabel(a), color: methodColor(a), emphasis: a === featured(algs),
      points: keys.map(([c, v]) => [v, pick(rows, split, c, a)?.top1_accuracy] as [number, number | undefined]).filter((p): p is [number, number] => p[1] != null),
    }))
    return {
      sigma: mk([['sigma0', 0], ['sigma1', 1], ['sigma2', 2], ['sigma5', 5], ['sigma10', 10], ['sigma20', 20]]),
      keep: mk([['keep100', 100], ['keep75', 75], ['keep50', 50], ['keep25', 25]]),
      bias: mk([['bias0', 0], ['bias5', 5], ['bias20', 20]]),
      drift: mk([['drift0', 0], ['drift5', 5], ['drift20', 20]]),
    }
  }, [rows, algs, split])

  const rc = useMemo<Series[]>(() => preds.data ? Object.entries(preds.data).filter(([k]) => algs.includes(k)).map(([k, v]) => ({
    key: k, label: methodLabel(k), color: methodColor(k), points: riskCoverage(v), emphasis: k === featured(algs),
  })) : [], [preds.data, algs])

  const ablations = useMemo(() => {
    const all = [...rows, ...(data?.ablations ?? [])]
    const names = Array.from(new Set(all.filter((r) => r.algorithm.startsWith('cnn_') && !r.algorithm.endsWith('+rerank')).map((r) => r.algorithm.slice(4))))
    const score = (n: string, s: Split) => {
      const vs = ['clean', 'sigma10', 'keep25', 'combined'].map((c) => pick(all, s, c, `cnn_${n}`)?.top1_accuracy)
      return vs.every((v) => v != null) ? (vs as number[]).reduce((a, b) => a + b, 0) / 4 : null
    }
    const base = score('contrastive', 'val')
    return names.map((n) => ({ n, val: score(n, 'val'), test: pick(all, 'test', 'combined', `cnn_${n}`)?.top1_accuracy ?? null, base }))
      .sort((a, b) => (b.val ?? 0) - (a.val ?? 0))
  }, [rows, data])

  if (error) return <div className="page"><p className="notice">Results unavailable: {error}</p></div>

  return (
    <div className="page">
      <header className="page-head"><SheetMark />
        <h1 className="page-title">How the methods compare</h1>
        <p className="lede">
          Every method localises the same 3,000 held-out queries against the same 295,704-profile database, under fourteen
          measurement conditions. A fix is correct when it lands within 150 m of the true start.
        </p>
      </header>

      <div className="section-head" style={{ marginTop: 0 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div className="seg">{METRICS.map((m) => <button key={m.key} aria-pressed={metric === m.key} onClick={() => setMetric(m.key)}>{m.label}</button>)}</div>
          <div className="seg">{(['test', 'val'] as Split[]).map((s) => <button key={s} aria-pressed={split === s} onClick={() => setSplit(s)}>{s === 'test' ? 'Test split' : 'Validation split'}</button>)}</div>
        </div>
        <p>Underlined: best method in each column. Hover a cell for detail.</p>
      </div>
      {data ? <Matrix rows={rows} algs={algs} split={split} metric={metric} /> : <div className="skeleton" style={{ height: 280 }} />}

      <div className="section">
        <div className="section-head">
          <h2 className="section-title">Robustness to each disturbance</h2>
          <MethodLegend keys={algs} onFocus={setFocus} short />
        </div>
        <div className="grid-4">
          <div><div className="chart-title">Gaussian noise</div><div className="chart-sub">σ in metres</div><LineChart series={curves.sigma} focus={focus} xType="point" xFormat={(v) => `${v}`} height={210} /></div>
          <div><div className="chart-title">Sparse sampling</div><div className="chart-sub">share of samples kept</div><LineChart series={curves.keep} focus={focus} xType="point" reverseX xFormat={(v) => `${v}%`} height={210} /></div>
          <div><div className="chart-title">Altitude bias</div><div className="chart-sub">std in metres, with σ 2 m</div><LineChart series={curves.bias} focus={focus} xType="point" xFormat={(v) => `${v}`} height={210} /></div>
          <div><div className="chart-title">Linear drift</div><div className="chart-sub">std in metres, with σ 2 m</div><LineChart series={curves.drift} focus={focus} xType="point" xFormat={(v) => `${v}`} height={210} /></div>
        </div>
      </div>

      <div className="section grid-2">
        <div>
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 className="section-title">Terrain difficulty</h2>
            <select className="select" value={cond} onChange={(e) => setCond(e.target.value)}>
              {MATRIX_CONDS.map((c) => <option key={c} value={c}>{conditionLabel(c)}</option>)}
            </select>
          </div>
          <p className="chart-sub">Top-1 accuracy by query roughness tertile (detrended relief std).
            <span style={{ marginLeft: 10 }}>○ flat ▪ moderate ◆ rugged</span></p>
          {data && <Dumbbell rows={rows} algs={algs} split={split} condition={cond} />}
        </div>
        <div>
          <div className="section-head" style={{ marginBottom: 8 }}><h2 className="section-title">Accuracy against cost</h2></div>
          <p className="chart-sub">Top-1 under combined degradation vs. CPU time per query (test split, all cores).</p>
          {data && <CostScatter rows={rows} algs={algs} />}
        </div>
      </div>

      <div className="section grid-2">
        <div>
          <div className="section-head" style={{ marginBottom: 8 }}><h2 className="section-title">Knowing when to trust a fix</h2></div>
          <p className="chart-sub">
            Queries ranked by ambiguity margin (best match vs. best rival &gt; 300 m away). Accuracy among the most confident
            fraction of queries — {conditionLabel(cond).toLowerCase()} condition.
          </p>
          {rc.length ? <LineChart series={rc} focus={focus} height={280} dots={false} xFormat={(v) => `${Math.round(v * 100)}%`} xTicks={[0.2, 0.4, 0.6, 0.8, 1]} xTitle="coverage (share of queries answered)" />
            : <div className="skeleton" style={{ height: 280 }} />}
        </div>
        <div>
          <div className="section-head" style={{ marginBottom: 8 }}><h2 className="section-title">Ablations</h2></div>
          <p className="chart-sub">Each row changes one factor of the learned model. Validation score is the mean top-1 over clean, σ 10 m, 25 % kept and combined (used for model selection); test column is combined only.</p>
          <table className="data">
            <thead><tr><th>Variant</th><th className="num">Val mean</th><th className="num">Δ</th><th className="num">Test comb.</th></tr></thead>
            <tbody>
              {ablations.map((a) => (
                <tr key={a.n} style={{ fontWeight: a.n === 'contrastive' ? 500 : 400 }}>
                  <td style={{ color: a.n === 'contrastive' ? 'var(--ink)' : 'var(--ink-2)' }}>{ABLATION_TEXT[a.n] ?? a.n}</td>
                  <td className="num mono">{pct(a.val)}</td>
                  <td className="num mono" style={{ color: a.val != null && a.base != null ? (a.val - a.base >= 0 ? 'var(--hit)' : 'var(--miss)') : undefined }}>
                    {a.n === 'contrastive' || a.val == null || a.base == null ? '' : `${a.val - a.base >= 0 ? '+' : ''}${((a.val - a.base) * 100).toFixed(1)}`}
                  </td>
                  <td className="num mono">{pct(a.test)}</td>
                </tr>
              ))}
              {!ablations.length && <tr><td colSpan={4} className="muted">No learned runs evaluated yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
