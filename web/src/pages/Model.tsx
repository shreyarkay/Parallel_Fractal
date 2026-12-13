import * as d3 from 'd3'
import SheetMark from '../fx/SheetMark'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChartFrame, Tooltip } from '../components/chart'
import LineChart, { type Series } from '../components/LineChart'
import ProfileChart from '../components/ProfileChart'
import { getJSON, type Projection, type Run, useJSON, useResults } from '../lib/api'
import { HEADING_NAMES, methodColor, methodLabel } from '../lib/methods'
import { pick } from '../lib/summary'
import { degradeProfile, num, pct } from '../lib/util'

/** Encoder architecture, drawn to scale in channels (height) and length (width). */
function Architecture({ params }: { params?: number }) {
  const layers = [
    { name: 'Input', sub: '2 × 64', c: 2, l: 64, note: 'demeaned amplitude\n+ relief shape' },
    { name: 'Stem', sub: '32 × 64', c: 32, l: 64, note: 'conv k7' },
    { name: 'Stage 1', sub: '64 × 32', c: 64, l: 32, note: 'stride-2 conv\n+ residual' },
    { name: 'Stage 2', sub: '128 × 16', c: 128, l: 16, note: 'stride-2 conv\n+ residual' },
    { name: 'Stage 3', sub: '128 × 8', c: 128, l: 8, note: 'stride-2 conv\n+ residual' },
    { name: 'Head', sub: '1024 → 256', c: 256, l: 1, note: 'flatten\n+ MLP' },
    { name: 'Embedding', sub: '64-D, ‖z‖ = 1', c: 64, l: 1, note: 'cosine\nsimilarity' },
  ]
  return (
    <ChartFrame height={230}>
      {(w, h) => {
        const gap = w / layers.length
        const hs = d3.scaleSqrt().domain([1, 256]).range([14, 120])
        const ws = d3.scaleSqrt().domain([1, 64]).range([10, Math.min(78, gap * 0.62)])
        const cy = 96
        return (
          <svg width={w} height={h}>
            {layers.map((L, i) => {
              const cx = gap * i + gap / 2
              const bw = ws(L.l)
              const bh = hs(L.c)
              const last = i === layers.length - 1
              return (
                <g key={L.name}>
                  {i > 0 && <path d={`M${cx - gap + ws(layers[i - 1].l) / 2 + 8},${cy} L${cx - bw / 2 - 8},${cy}`} stroke="var(--ink-4)" markerEnd="url(#arr)" />}
                  <rect x={cx - bw / 2 + 5} y={cy - bh / 2 - 5} width={bw} height={bh} rx={2} fill="none" stroke="var(--rule)" />
                  <rect x={cx - bw / 2} y={cy - bh / 2} width={bw} height={bh} rx={2}
                    fill={last ? 'var(--teal)' : i === 0 ? '#c4622d' : 'var(--surface)'} fillOpacity={last || i === 0 ? 0.9 : 1}
                    stroke={last ? 'var(--teal)' : i === 0 ? '#c4622d' : 'var(--ink-3)'} />
                  <text x={cx} y={cy + 76} textAnchor="middle" style={{ fill: 'var(--ink)', fontSize: 12.5, fontWeight: 500 }}>{L.name}</text>
                  <text x={cx} y={cy + 92} textAnchor="middle" style={{ fill: 'var(--ink-3)', fontSize: 11, fontFamily: 'var(--mono)' }}>{L.sub}</text>
                  {L.note.split('\n').map((t, k) => (
                    <text key={k} x={cx} y={cy + 110 + k * 13} textAnchor="middle" style={{ fill: 'var(--ink-3)', fontSize: 10.5 }}>{t}</text>
                  ))}
                </g>
              )
            })}
            <defs><marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8" fill="none" stroke="var(--ink-4)" /></marker></defs>
            {params && <text x={w} y={14} textAnchor="end" style={{ fill: 'var(--ink-3)', fontSize: 11, fontFamily: 'var(--mono)' }}>{num(params)} parameters</text>}
          </svg>
        )
      }}
    </ChartFrame>
  )
}

function EmbeddingMap({ proj }: { proj: Projection }) {
  const [colorBy, setColorBy] = useState<'roughness' | 'elev' | 'block'>('roughness')
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const blocks = useMemo(() => Array.from(new Set(proj.points.map((p) => p.block))).sort(), [proj])
  const color = useMemo(() => {
    if (colorBy === 'block') {
      const pal = ['#1f5c42', '#c4622d', '#c4622d']
      return (p: Projection['points'][number]) => pal[blocks.indexOf(p.block) % pal.length]
    }
    const vals = proj.points.map((p) => (colorBy === 'roughness' ? Math.log1p(p.roughness) : p.elev))
    const [a, b] = [d3.quantile(vals, 0.02)!, d3.quantile(vals, 0.98)!]
    const s = d3.scaleSequential([a, b], d3.interpolateRgbBasis(['#eef3f8', '#c9d6bf', '#4f8a6b', '#1f5c42', '#17321f']))
    return (p: Projection['points'][number]) => s(colorBy === 'roughness' ? Math.log1p(p.roughness) : p.elev)
  }, [colorBy, proj, blocks])

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div className="seg">
          <button aria-pressed={colorBy === 'roughness'} onClick={() => setColorBy('roughness')}>Relief roughness</button>
          <button aria-pressed={colorBy === 'elev'} onClick={() => setColorBy('elev')}>Mean elevation</button>
          <button aria-pressed={colorBy === 'block'} onClick={() => setColorBy('block')}>Block</button>
        </div>
        <span className="small muted">{num(proj.points.length)} test-database profiles · UMAP (cosine)</span>
      </div>
      <ChartFrame height={460}>
        {(w, h) => {
          const xs = d3.extent(proj.points, (p) => p.x) as [number, number]
          const ys = d3.extent(proj.points, (p) => p.y) as [number, number]
          const sx = d3.scaleLinear().domain(xs).range([12, w - 12])
          const sy = d3.scaleLinear().domain(ys).range([h - 12, 12])
          return (
            <CanvasScatter w={w} h={h} canvasRef={canvas} draw={(ctx) => {
              ctx.clearRect(0, 0, w, h)
              proj.points.forEach((p) => {
                ctx.fillStyle = color(p)
                ctx.globalAlpha = 0.72
                ctx.beginPath()
                ctx.arc(sx(p.x), sy(p.y), 2.1, 0, Math.PI * 2)
                ctx.fill()
              })
              if (hover) {
                const p = proj.points[hover.i]
                ctx.globalAlpha = 1
                ctx.strokeStyle = '#16212b'
                ctx.lineWidth = 1.5
                ctx.beginPath()
                ctx.arc(sx(p.x), sy(p.y), 6, 0, Math.PI * 2)
                ctx.stroke()
              }
            }} onMove={(mx, my, cx, cy) => {
              let best = -1
              let bd = 64
              proj.points.forEach((p, i) => { const d = (sx(p.x) - mx) ** 2 + (sy(p.y) - my) ** 2; if (d < bd) { bd = d; best = i } })
              setHover(best >= 0 ? { i: best, x: cx, y: cy } : null)
            }} onLeave={() => setHover(null)} deps={[color, hover?.i]} />
          )
        }}
      </ChartFrame>
      {hover && (() => {
        const p = proj.points[hover.i]
        return (
          <Tooltip x={hover.x} y={hover.y}>
            <div style={{ width: 210 }}>
              <div className="muted" style={{ marginBottom: 4 }}>{p.block.replace('region2_', 'block ')} · heading {HEADING_NAMES[p.heading]}</div>
              <svg width={210} height={50}>
                {(() => {
                  const x = d3.scaleLinear().domain([0, p.profile.length - 1]).range([2, 208])
                  const y = d3.scaleLinear().domain(d3.extent(p.profile) as [number, number]).range([46, 4])
                  return <path d={d3.line<number>().x((_, i) => x(i)).y((v) => y(v))(p.profile) ?? ''} fill="none" stroke="#e0a07a" strokeWidth={1.6} />
                })()}
              </svg>
              <div className="muted">roughness <span className="mono">{p.roughness.toFixed(1)} m</span> · mean <span className="mono">{Math.round(p.elev)} m</span></div>
            </div>
          </Tooltip>
        )
      })()}
    </div>
  )
}

function CanvasScatter({ w, h, draw, onMove, onLeave, deps, canvasRef }: {
  w: number; h: number; draw: (c: CanvasRenderingContext2D) => void; onMove: (x: number, y: number, cx: number, cy: number) => void
  onLeave: () => void; deps: unknown[]; canvasRef: React.RefObject<HTMLCanvasElement | null>
}) {
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = w * dpr
    c.height = h * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    draw(ctx)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h, ...deps])
  return <canvas ref={canvasRef} style={{ width: w, height: h, display: 'block' }}
    onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMove(e.clientX - r.left, e.clientY - r.top, e.clientX, e.clientY) }}
    onMouseLeave={onLeave} />
}

export default function Model() {
  const { data: runs } = useJSON<Record<string, Run>>('/api/training')
  const { data: results } = useResults()
  const proj = useJSON<Projection>('/api/embedding')
  const [example, setExample] = useState<number[] | null>(null)
  useEffect(() => {
    getJSON<{ profile: number[]; valid: boolean }>('/api/profile?row=1450&col=2380&heading=0').then((r) => r.valid && setExample(r.profile)).catch(() => {})
  }, [])

  const main = runs ? ['supervised', 'contrastive', 'supervised_alt', 'contrastive_alt'].filter((k) => runs[k]) : []
  const curve = (metric: keyof Run['history'][number]): Series[] => main.map((k) => ({
    key: k, label: methodLabel(`cnn_${k}`), color: methodColor(`cnn_${k}`), emphasis: k === 'contrastive_alt',
    points: runs![k].history.map((r) => [r.step, r[metric] as number] as [number, number]),
  }))
  const card = (k: string) => results ? pick(results.rows, 'test', 'clean', `cnn_${k}`) : undefined
  const view = useMemo(() => example ? {
    shifted: example.map((_, i) => example[Math.min(63, i + 1)]),
  } : null, [example])
  const measured = useMemo(() => view ? degradeProfile(view.shifted, { sigma: 8, bias: 15, drift: 10, keep: 0.5, seed: 4 }).y : null, [view])

  return (
    <div className="page">
      <header className="page-head"><SheetMark />
        <h1 className="page-title">Learning a terrain <em className="serif">fingerprint</em></h1>
        <p className="lede">
          A small 1D convolutional network maps each 64-sample profile to a 64-dimensional unit vector. Matching becomes a
          cosine-similarity search: profiles of the same place should land close together however badly they were measured.
        </p>
      </header>

      <Architecture params={card('contrastive')?.n_params ?? runs?.contrastive?.summary.n_params} />

      <div className="section grid-2">
        <div>
          <h2 className="section-title" style={{ marginBottom: 10 }}>Contrastive objective</h2>
          <p className="lede" style={{ fontSize: 14 }}>
            Each training pair is a clean reference profile and a second view of the same place, shifted by up to 60 m and
            corrupted with random noise, bias, drift and sparsification. Symmetric InfoNCE (τ = 0.1) pulls the pair together and
            pushes apart the other 1,023 profiles in the batch. Batches are built from groups of eight nearby tracks, so
            negatives are hard; pairs closer than 150 m on the same heading are masked out rather than pushed apart.
          </p>
          {example && measured && (
            <div style={{ marginTop: 14 }}>
              <div className="legend" style={{ marginBottom: 2 }}>
                <span className="key"><span className="swatch" style={{ background: '#1f5c42' }} />reference view</span>
                <span className="key"><span className="swatch" style={{ background: '#c4622d' }} />measured view (positive)</span>
              </div>
              <ProfileChart height={170} compact series={[
                { key: 'a', label: 'Reference', values: example, color: '#1f5c42', width: 1.8 },
                { key: 'b', label: 'Measured', values: measured, color: '#c4622d', width: 1.4 },
              ]} />
            </div>
          )}
        </div>
        <div>
          <h2 className="section-title" style={{ marginBottom: 10 }}>Supervised objective</h2>
          <p className="lede" style={{ fontSize: 14 }}>
            The comparison model shares the encoder and the augmentations but learns by classification: every training
            location is labelled with its 500 m grid cell and heading (34,992 classes across the six training blocks), trained
            with a cosine-softmax cross-entropy. At test time its classifier is discarded and the same embedding search is used.
          </p>
          <dl className="query-meta" style={{ marginTop: 18, maxWidth: 420, fontSize: 13 }}>
            <dt>Training data</dt><dd>profiles sampled on the fly, 6 blocks</dd>
            <dt>Steps × batch</dt><dd>{(() => { const r = runs?.contrastive ?? runs?.supervised; return r ? `${num(r.config.steps)} × ${num(r.config.batch_size)}` : '—' })()}</dd>
            <dt>Optimiser</dt><dd>AdamW · cosine schedule</dd>
            <dt>Model selection</dt><dd>validation split only</dd>
            <dt>Test split</dt><dd>used once, for the final numbers</dd>
          </dl>
        </div>
      </div>

      <div className="section">
        <div className="section-head">
          <h2 className="section-title">Training</h2>
          <p>Validation top-1 (first 1,000 validation queries) measured every 1,000 steps; the best checkpoint is kept.</p>
        </div>
        {main.length ? (
          <div className="grid-4">
            <div><div className="chart-title">Clean</div><LineChart series={curve('val_top1_clean')} dots={false} height={190} xFormat={(v) => `${v / 1000}k`} /></div>
            <div><div className="chart-title">Noise σ 10 m</div><LineChart series={curve('val_top1_sigma10')} dots={false} height={190} xFormat={(v) => `${v / 1000}k`} /></div>
            <div><div className="chart-title">25 % of samples kept</div><LineChart series={curve('val_top1_keep25')} dots={false} height={190} xFormat={(v) => `${v / 1000}k`} /></div>
            <div><div className="chart-title">Combined</div><LineChart series={curve('val_top1_combined')} dots={false} height={190} xFormat={(v) => `${v / 1000}k`} /></div>
          </div>
        ) : <p className="notice">No training history found in results/runs/.</p>}
      </div>

      <div className="section grid-2" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' }}>
        <div>
          <h2 className="section-title" style={{ marginBottom: 12 }}>The embedding space</h2>
          {proj.data ? <EmbeddingMap proj={proj.data} /> : proj.error ? <p className="notice">{proj.error}</p> : <div className="skeleton" style={{ height: 460 }} />}
        </div>
        <div>
          <h2 className="section-title" style={{ marginBottom: 12 }}>Model card</h2>
          <table className="data">
            <thead><tr><th /><th className="num">Superv.</th><th className="num">Contr.</th><th className="num">Superv. + alt</th><th className="num">Contr. + alt</th></tr></thead>
            <tbody>
              {([
                ['Parameters', (k: string) => num(card(k)?.n_params)],
                ['Checkpoint size', (k: string) => card(k)?.checkpoint_mb != null ? `${card(k)!.checkpoint_mb!.toFixed(2)} MB` : '—'],
                ['Embedding index (295,704)', (k: string) => card(k)?.db_index_mb != null ? `${card(k)!.db_index_mb!.toFixed(1)} MB` : '—'],
                ['Indexing time, CPU', (k: string) => card(k) ? `${card(k)!.db_prep_time_s.toFixed(1)} s` : '—'],
                ['Embed, per query', (k: string) => card(k)?.embed_ms_per_query != null ? `${card(k)!.embed_ms_per_query!.toFixed(3)} ms` : '—'],
                ['Search, per query', (k: string) => card(k)?.search_ms_per_query != null ? `${card(k)!.search_ms_per_query!.toFixed(3)} ms` : '—'],
                ['Single-query latency', (k: string) => card(k)?.single_query_latency_ms != null ? `${card(k)!.single_query_latency_ms!.toFixed(2)} ms` : '—'],
                ['Training time (GPU)', (k: string) => runs?.[k]?.summary.train_time_s ? `${(runs[k].summary.train_time_s! / 60).toFixed(1)} min` : '—'],
                ['Best checkpoint', (k: string) => runs?.[k]?.summary.best_step ? `step ${num(runs[k].summary.best_step)}` : '—'],
                ['Test top-1, clean', (k: string) => pct(card(k)?.top1_accuracy)],
              ] as [string, (k: string) => string][]).map(([label, f]) => (
                <tr key={label}><td>{label}</td>{['supervised', 'contrastive', 'supervised_alt', 'contrastive_alt'].map((k) => <td key={k} className="num mono">{f(k)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <p className="small muted" style={{ marginTop: 10 }}>CPU timings on all logical cores of the evaluation machine, batched over 3,000 queries unless noted.</p>
        </div>
      </div>
    </div>
  )
}
