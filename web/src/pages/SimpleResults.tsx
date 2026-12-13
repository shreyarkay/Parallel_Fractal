import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChartFrame } from '../components/chart'
import { type ResultRow, useResults } from '../lib/api'
import { methodColor } from '../lib/methods'
import { OURS, SIMPLE_CONDITIONS, SIMPLE_METHODS } from '../lib/simple'
import { CLASSIC, bestOf, pick } from '../lib/summary'

const pc = (v?: number) => (v == null ? 'â€“' : `${(v * 100).toFixed(1)}%`)

/** Grouped bars: one group per sensor condition, one bar per method. Hover a group to read the numbers. */
function Bars({ rows }: { rows: ResultRow[] }) {
  const [hover, setHover] = useState<string | null>(null)
  return (
    <ChartFrame height={360}>
      {(w, h) => {
        const m = { t: 16, r: 8, b: 54, l: 44 }
        const iw = w - m.l - m.r, ih = h - m.t - m.b
        const gw = iw / SIMPLE_CONDITIONS.length
        const bw = Math.min(26, (gw * 0.78) / SIMPLE_METHODS.length)
        const y = (v: number) => m.t + ih * (1 - v)
        return (
          <svg width={w} height={h} onMouseLeave={() => setHover(null)}>
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <g key={t}>
                <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke="var(--rule)" />
                <text x={m.l - 8} y={y(t) + 4} textAnchor="end" className="axis-t">{t * 100}%</text>
              </g>
            ))}
            {SIMPLE_CONDITIONS.map((c, gi) => {
              const gx = m.l + gi * gw
              const x0 = gx + (gw - bw * SIMPLE_METHODS.length) / 2
              const on = hover === c.key
              return (
                <g key={c.key} onMouseEnter={() => setHover(c.key)}>
                  <rect x={gx} y={m.t} width={gw} height={ih} fill={on ? 'rgba(18,20,23,0.04)' : 'transparent'} />
                  {SIMPLE_METHODS.map((mm, i) => {
                    const v = pick(rows, 'test', c.key, mm.key)?.top1_accuracy ?? 0
                    return (
                      <g key={mm.key}>
                        <rect x={x0 + i * bw + 1} y={y(v)} width={bw - 2} height={Math.max(0, y(0) - y(v))} rx={2} fill={methodColor(mm.key)} />
                        {on && <text x={x0 + i * bw + bw / 2} y={y(v) - 5} textAnchor="middle" className="bar-v">{Math.round(v * 100)}</text>}
                      </g>
                    )
                  })}
                  <text x={gx + gw / 2} y={h - m.b + 20} textAnchor="middle" className="axis-c">{c.label}</text>
                </g>
              )
            })}
          </svg>
        )
      }}
    </ChartFrame>
  )
}

export default function SimpleResults() {
  const { data: results } = useResults()
  const rows = results?.rows ?? []
  const ours = (c: string) => pick(rows, 'test', c, OURS)
  const classic = (c: string) => bestOf(rows, 'test', c, CLASSIC)
  const cnn = (c: string) => pick(rows, 'test', c, 'cnn_supervised')
  const comb = ours('combined'), combC = classic('combined')

  return (
    <div className="page results-simple">
      <header className="page-head">
        <h1 className="page-title">Does it <em className="serif">work?</em></h1>
        <p className="lede">
          Every method was tested on <b>3,000 flights</b> over terrain it had never seen. A flight counts as found when the guess
          is within <b>150 m</b> of the real position.
        </p>
      </header>

      {comb && combC && (
        <div className="big-stats">
          <div className="big-stat ours">
            <div className="v">{pc(comb.top1_accuracy)}</div>
            <div className="k">found by our contrastive CNN with a messy sensor</div>
          </div>
          <div className="big-stat">
            <div className="v">{pc(combC.top1_accuracy)}</div>
            <div className="k">found by the best classical method, same flights</div>
          </div>
          <div className="big-stat">
            <div className="v">{Math.round(comb.median_localization_error_m)} m</div>
            <div className="k">typical error of our model (median), messy sensor</div>
          </div>
        </div>
      )}

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Flights found, for each kind of sensor problem</h2>
          <p>Higher is better. Hover a group to see the numbers.</p>
        </div>
        <div className="legend" style={{ marginBottom: 10 }}>
          {SIMPLE_METHODS.map((m) => (
            <span key={m.key} className="key"><span className="swatch" style={{ background: methodColor(m.key) }} />{m.name}
              <span className="muted" style={{ marginLeft: 4 }}>({m.kind})</span></span>
          ))}
        </div>
        {rows.length ? <Bars rows={rows} /> : <div className="skeleton" style={{ height: 360 }} />}
      </section>

      {comb && combC && ours('clean') && classic('clean') && ours('keep25') && classic('keep25') && cnn('combined') && (
        <section className="section">
          <h2 className="section-title" style={{ marginBottom: 18 }}>What we learned</h2>
          <div className="findings">
            <div className="finding">
              <div className="n">1</div>
              <h3>With a perfect sensor, everyone does well</h3>
              <p>Clean readings: classical {pc(classic('clean')!.top1_accuracy)}, our model {pc(ours('clean')!.top1_accuracy)}.
                Simple height matching is already very good when nothing goes wrong.</p>
            </div>
            <div className="finding">
              <div className="n">2</div>
              <h3>When the sensor gets messy, our CNN wins</h3>
              <p>With every problem at once, our model finds {pc(comb.top1_accuracy)} of flights against {pc(combC.top1_accuracy)} for
                the best classical method. The standard 1D CNN reaches {pc(cnn('combined')!.top1_accuracy)}.</p>
            </div>
            <div className="finding">
              <div className="n">3</div>
              <h3>Missing readings are the hardest case</h3>
              <p>With only a quarter of the readings left, all methods drop: classical {pc(classic('keep25')!.top1_accuracy)}, ours{' '}
                {pc(ours('keep25')!.top1_accuracy)}. Flat ground is harder too, because it has fewer shapes to recognise.</p>
            </div>
          </div>
        </section>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 36 }}>
        <Link to="/demo" className="btn accent">â–¶ Watch it live</Link>
        <Link to="/how" className="btn ghost">How it works</Link>
      </div>
    </div>
  )
}
