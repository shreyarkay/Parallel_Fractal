import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChartFrame } from '../components/chart'
import LineChart from '../components/LineChart'
import { useResults } from '../lib/api'
import { methodColor } from '../lib/methods'
import { OURS, SIMPLE_CONDITIONS, SIMPLE_METHODS } from '../lib/simple'
import { CLASSIC, bestOf, pick } from '../lib/summary'

const pc = (v?: number) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`)

/** Grouped bars: one group per sensor condition, one bar per method. Hover a group to read the numbers. */
function Bars({ groups, get, height = 360 }: { groups: { key: string; label: string; note?: string }[]; get: (g: string, method: string) => number | undefined; height?: number }) {
  const [hover, setHover] = useState<string | null>(null)
  return (
    <ChartFrame height={height}>
      {(w, h) => {
        const m = { t: 22, r: 8, b: 54, l: 44 }
        const iw = w - m.l - m.r, ih = h - m.t - m.b
        const gw = iw / groups.length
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
            {groups.map((c, gi) => {
              const gx = m.l + gi * gw
              const x0 = gx + (gw - bw * SIMPLE_METHODS.length) / 2
              const on = hover === c.key
              return (
                <g key={c.key} onMouseEnter={() => setHover(c.key)}>
                  <rect x={gx} y={m.t} width={gw} height={ih} fill={on ? 'rgba(18,20,23,0.04)' : 'transparent'} />
                  {SIMPLE_METHODS.map((mm, i) => {
                    const v = get(c.key, mm.key) ?? 0
                    return (
                      <g key={mm.key}>
                        <rect x={x0 + i * bw + 1} y={y(v)} width={bw - 2} height={Math.max(0, y(0) - y(v))} rx={2} fill={methodColor(mm.key)} />
                        <text x={x0 + i * bw + bw / 2} y={y(v) - 5} textAnchor="middle" className={`bar-v${mm.key === OURS ? ' ours' : ''}${on ? ' on' : ''}`}>{Math.round(v * 100)}</text>
                      </g>
                    )
                  })}
                  <text x={gx + gw / 2} y={h - m.b + 20} textAnchor="middle" className="axis-c">{c.label}</text>
                  <text x={gx + gw / 2} y={h - m.b + 36} textAnchor="middle" className="axis-n">{c.note ?? ''}</text>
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
        {rows.length ? <Bars groups={SIMPLE_CONDITIONS} get={(c, k) => pick(rows, 'test', c, k)?.top1_accuracy} /> : <div className="skeleton" style={{ height: 360 }} />}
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

      {rows.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">What happens as the sensor gets worse</h2>
            <p>Each line is one method. Moving right, the sensor gets worse. A line that stays high copes well.</p>
          </div>
          <div className="legend" style={{ marginBottom: 12 }}>
            {SIMPLE_METHODS.map((m) => <span key={m.key} className="key"><span className="swatch" style={{ background: methodColor(m.key) }} />{m.name}</span>)}
          </div>
          <div className="grid-3c">
            {[
              { t: 'More noise', sub: 'noise on each reading', xs: [[0, 'clean'], [1, 'sigma1'], [2, 'sigma2'], [5, 'sigma5'], [10, 'sigma10'], [20, 'sigma20']] as [number, string][], f: (v: number) => `${v} m` },
              { t: 'More readings missing', sub: 'share of readings that arrive', xs: [[100, 'clean'], [75, 'keep75'], [50, 'keep50'], [25, 'keep25']] as [number, string][], f: (v: number) => `${v}%`, rev: true },
              { t: 'Bigger drift', sub: 'drift by the end of the line', xs: [[0, 'clean'], [5, 'drift5'], [20, 'drift20']] as [number, string][], f: (v: number) => `${v} m` },
            ].map((p) => (
              <div key={p.t}>
                <div className="chart-title">{p.t}</div>
                <div className="small muted" style={{ marginBottom: 4 }}>x-axis: {p.sub}</div>
                <LineChart height={230} xType="point" reverseX={p.rev} xFormat={p.f} yDomain={[0, 1]} xTicks={p.xs.map(([x]) => x)}
                  series={SIMPLE_METHODS.map((mm) => ({
                    key: mm.key, label: mm.name, color: methodColor(mm.key), emphasis: mm.key === OURS,
                    points: p.xs.map(([x, c]) => [x, pick(rows, 'test', c, mm.key)?.top1_accuracy ?? 0] as [number, number]),
                  }))} />
              </div>
            ))}
          </div>
        </section>
      )}

      {rows.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">Flat ground versus hills</h2>
            <p>With every problem at once, split by how hilly the ground under the flight is (about 1,000 flights in each group).</p>
          </div>
          <Bars height={300} groups={[
            { key: 'top1_flat', label: 'Flat ground', note: 'few shapes to recognise' },
            { key: 'top1_moderate', label: 'Some hills' },
            { key: 'top1_rugged', label: 'Very hilly', note: 'many distinct shapes' },
          ]} get={(g, k) => pick(rows, 'test', 'combined', k)?.[g as 'top1_flat'] as number | undefined} />
          {ours('combined') && (
            <p className="read-note">Hilly ground is easy for every method. The difference shows on flat ground, where our model finds{' '}
              {pc(ours('combined')!.top1_flat)} of flights against {pc(classic('combined')?.top1_flat)} for the best classical method.</p>
          )}
        </section>
      )}
      <div style={{ display: 'flex', gap: 10, marginTop: 36 }}>
        <Link to="/demo" className="btn accent">▶ Watch it live</Link>
        <Link to="/how" className="btn ghost">The idea</Link>
      </div>
    </div>
  )
}
