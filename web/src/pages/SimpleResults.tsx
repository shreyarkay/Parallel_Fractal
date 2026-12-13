import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChartFrame } from '../components/chart'
import { type ResultRow, useResults } from '../lib/api'
import { methodColor } from '../lib/methods'
import { OURS, SIMPLE_CONDITIONS, SIMPLE_METHODS } from '../lib/simple'
import { CLASSIC, bestOf, pick } from '../lib/summary'

const pc = (v?: number) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`)

/** Grouped bars: one group per sensor condition, one bar per method. Hover a group to read the numbers. */
function Bars({ rows }: { rows: ResultRow[] }) {
  const [hover, setHover] = useState<string | null>(null)
  return (
    <ChartFrame height={360}>
      {(w, h) => {
        const m = { t: 22, r: 8, b: 54, l: 44 }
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
                        <text x={x0 + i * bw + bw / 2} y={y(v) - 5} textAnchor="middle" className={`bar-v${mm.key === OURS ? ' ours' : ''}${on ? ' on' : ''}`}>{Math.round(v * 100)}</text>
                      </g>
                    )
                  })}
                  <text x={gx + gw / 2} y={h - m.b + 20} textAnchor="middle" className="axis-c">{c.label}</text>
                  <text x={gx + gw / 2} y={h - m.b + 36} textAnchor="middle" className="axis-n">{c.note}</text>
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
          <p>Each bar is the % of the 3,000 test flights that method found. Higher is better.</p>
        </div>
        <div className="legend" style={{ marginBottom: 10 }}>
          {SIMPLE_METHODS.map((m) => (
            <span key={m.key} className="key"><span className="swatch" style={{ background: methodColor(m.key) }} />{m.name}
              <span className="muted" style={{ marginLeft: 4 }}>({m.kind})</span></span>
          ))}
        </div>
        {rows.length ? <Bars rows={rows} /> : <div className="skeleton" style={{ height: 360 }} />}
        {comb && combC && (
          <p className="read-note"><b>How to read it:</b> under <b>Everything at once</b>, the purple bar (our model) is{' '}
            {Math.round(comb.top1_accuracy * 100)}, so it found about {Math.round(comb.top1_accuracy * 3000).toLocaleString()} of the 3,000
            flights. The best classical bar is {Math.round(combC.top1_accuracy * 100)}, about {Math.round(combC.top1_accuracy * 3000).toLocaleString()} flights.
            That is {Math.round((comb.top1_accuracy - combC.top1_accuracy) * 3000)} more aircraft found.</p>
        )}
      </section>

      {rows.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">The same numbers as a table</h2>
            <p>Flights found out of 3,000 (and %). Bold is the best in each column.</p>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data simple-table">
              <thead>
                <tr><th>Method</th>{SIMPLE_CONDITIONS.map((c) => <th key={c.key} className="num">{c.label}</th>)}<th className="num">Typical error*</th></tr>
              </thead>
              <tbody>
                {SIMPLE_METHODS.map((mm) => (
                  <tr key={mm.key} className={mm.key === OURS ? 'ours' : ''}>
                    <td><span className="dot" style={{ background: methodColor(mm.key) }} />{mm.name} <span className="muted">· {mm.kind}</span></td>
                    {SIMPLE_CONDITIONS.map((c) => {
                      const v = pick(rows, 'test', c.key, mm.key)?.top1_accuracy
                      const best = Math.max(...SIMPLE_METHODS.map((x) => pick(rows, 'test', c.key, x.key)?.top1_accuracy ?? 0))
                      return (
                        <td key={c.key} className="num" style={{ fontWeight: v === best ? 700 : 400 }}>
                          {v == null ? '–' : <>{Math.round(v * 3000).toLocaleString()} <span className="muted">({pc(v)})</span></>}
                        </td>
                      )
                    })}
                    <td className="num">{(() => {
                      const e = pick(rows, 'test', 'combined', mm.key)?.median_localization_error_m
                      return e == null ? '–' : e < 1000 ? `${Math.round(e)} m` : `${(e / 1000).toFixed(1)} km`
                    })()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>
            * With everything going wrong at once: the median distance between the guess and the real position. Half of the flights are closer than this.
          </p>
        </section>
      )}

      <section className="section">
        <h2 className="section-title" style={{ marginBottom: 6 }}>Why you can trust these numbers</h2>
        <p className="small muted" style={{ marginBottom: 18 }}>The test is set up so no method can cheat.</p>
        <div className="findings proof">
          <div className="finding"><div className="n">Unseen ground</div><h3>Tested on new areas</h3>
            <p>The map is cut into 12 areas: 6 for training, 3 for tuning, 3 for testing. The test areas are never seen during
              training, and the final test was run once.</p></div>
          <div className="finding"><div className="n">Hard search</div><h3>The whole map, not a shortlist</h3>
            <p>Every guess is picked from all <b>295,704</b> possible places in the test areas. There is no hint about where the
              aircraft might be.</p></div>
          <div className="finding"><div className="n">Fair comparison</div><h3>Same flights for everyone</h3>
            <p>All methods get exactly the same 3,000 flights with the same sensor damage, so the comparison is like for like.</p></div>
        </div>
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
                {pc(ours('keep25')!.top1_accuracy)}. Flat ground is also harder, because it has fewer shapes: with every problem at once, our model finds {pc(ours('combined')!.top1_flat)} of flights over flat ground and {pc(ours('combined')!.top1_rugged)} over hills.</p>
            </div>
          </div>
        </section>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 36 }}>
        <Link to="/demo" className="btn accent">▶ Watch it live</Link>
        <Link to="/how" className="btn ghost">The idea</Link>
      </div>
    </div>
  )
}
