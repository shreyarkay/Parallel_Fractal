import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { type ResultRow, useResults } from '../lib/api'
import { conditionLabel, methodColor, methodLabel } from '../lib/methods'
import { CLASSIC, LEARNED, bestOf, featured, pick } from '../lib/summary'
import { pct } from '../lib/util'
import ScrollReveal from '../bits/ScrollReveal'
import SpotlightCard from '../bits/SpotlightCard'

const pp = (a: number, b: number) => `${a - b >= 0 ? '+' : '−'}${Math.abs((a - b) * 100).toFixed(1)}`

interface Bar { label: string; value: number; color: string; strong?: boolean }

/** Horizontal bars, 0–100 %, sharing one scale so findings can be compared at a glance. */
function Bars({ bars }: { bars: Bar[] }) {
  return (
    <div className="fbars">
      {bars.map((b) => (
        <div key={b.label} className="fbar">
          <span className="fl" style={{ fontWeight: b.strong ? 600 : 400 }}>{b.label}</span>
          <span className="ft"><span className="ff" style={{ width: `${b.value * 100}%`, background: b.color }} /></span>
          <span className="fv mono">{pct(b.value)}</span>
        </div>
      ))}
    </div>
  )
}

function Finding({ n, stat, statLabel, bars, title, children }: {
  n: number; stat: string; statLabel: string; bars?: Bar[]; title: string; children: ReactNode
}) {
  return (
    <section className="frow">
      <div className="fside">
        <SpotlightCard theme="light" spotlightColor="rgba(42, 69, 201, 0.16)" className="spot">
          <div className="fn">{String(n).padStart(2, '0')}</div>
          <div className="fstat">{stat}</div>
          <div className="fstat-l">{statLabel}</div>
          {bars && <Bars bars={bars} />}
        </SpotlightCard>
      </div>
      <div className="fbody">
        <h2>{title}</h2>
        <div>{children}</div>
      </div>
    </section>
  )
}

const bar = (r: ResultRow | undefined, label?: string, strong = false): Bar[] =>
  r ? [{ label: label ?? methodLabel(r.algorithm), value: r.top1_accuracy, color: methodColor(r.algorithm), strong }] : []

export default function Findings() {
  const { data } = useResults()
  const rows = data?.rows ?? []
  const learned = LEARNED.filter((a) => rows.some((r) => r.algorithm === a))
  const t = (c: string, a: string) => pick(rows, 'test', c, a)
  const feat = featured(rows.map((r) => r.algorithm))
  const conds = ['clean', 'sigma10', 'sigma20', 'keep50', 'keep25', 'bias20', 'drift20', 'combined']
  const contest = conds.map((c) => ({ c, cl: bestOf(rows, 'test', c, CLASSIC), le: bestOf(rows, 'test', c, learned) }))
  const wins = contest.filter((x) => x.cl && x.le && x.le.top1_accuracy > x.cl.top1_accuracy)
  const losses = contest.filter((x) => x.cl && x.le && x.le.top1_accuracy < x.cl.top1_accuracy)
  const comb = contest.find((x) => x.c === 'combined')
  const cTime = t('clean', feat)
  const mTime = t('clean', 'mse_raw')
  const sig20 = t('sigma20', 'mse_raw')

  if (!data) return <div className="page"><div className="skeleton" style={{ height: 400 }} /></div>

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">What we <em className="serif">found</em></h1>
        <p className="lede">Conclusions from the held-out test split: 3,000 queries the models never saw. Every number on this page is read from the experiment outputs.</p>
      </header>

      {comb?.le && comb.cl && (
        <div className="statement">
          <ScrollReveal mode="scrub" effect="rise" baseOpacity={0.12} blurStrength={6} baseRotation={0} wordAnimationEnd="bottom 38%">
            {`Under noise, gaps, bias and drift together, the ${methodLabel(comb.le.algorithm).toLowerCase().replace('cnn', 'CNN')} locates ${pct(comb.le.top1_accuracy)} of unseen flights within 150 m. The best classical method locates ${pct(comb.cl.top1_accuracy)}.`}
          </ScrollReveal>
        </div>
      )}

      <div className="findings">
        {t('clean', 'mse_raw') && t('clean', 'ncc') && (
          <Finding n={1} stat={pct(t('clean', 'mse_raw')!.top1_accuracy)} statLabel="of clean queries located by raw MSE"
            bars={[...bar(t('clean', 'mse_raw')), ...bar(t('clean', 'mse_demean')), ...bar(t('clean', 'ncc'))]}
            title="Clean profiles are easy, and absolute altitude is the strongest single cue">
            <p>With a noise-free measurement, comparing raw elevations finds almost every flight. Normalised cross-correlation,
              which throws away both the mean and the scale of the profile, does noticeably worse: in this terrain the height of
              the ground itself carries information that shape alone does not.</p>
          </Finding>
        )}
        {t('bias20', 'mse_raw') && t('bias20', 'mse_demean') && (
          <Finding n={2} stat={pct(t('bias20', 'mse_raw')!.top1_accuracy)} statLabel="raw MSE under a 20 m altitude bias"
            bars={[...bar(t('bias20', 'mse_raw')), ...bar(t('bias20', 'mse_demean')), ...bar(t('bias20', 'cnn_contrastive'))]}
            title="That cue is fragile">
            <p>A barometric altitude error of 20 m (std) breaks raw MSE, while any method that removes the profile's mean —
              demeaned MSE or the base CNN — is unaffected. Real altimeters drift, so a matcher that depends on absolute height
              needs an independent altitude reference.</p>
          </Finding>
        )}
        {sig20 && (
          <Finding n={3} stat={pct(sig20.top1_flat)} statLabel="flat-terrain queries located at σ 20 m (raw MSE)"
            bars={[{ label: 'Flat third', value: sig20.top1_flat, color: '#d6c69c' }, { label: 'Moderate', value: sig20.top1_moderate, color: '#b9b6af' },
              { label: 'Rugged third', value: sig20.top1_rugged, color: '#4b4f56' }]}
            title="Flat terrain is where terrain navigation fails">
            <p>The same method on the same noise level succeeds almost always over rugged ground and mostly fails over flat
              coastal plain, where many places look alike. Every method shows this ordering — see{' '}
              <Link to="/results">terrain difficulty</Link>.</p>
          </Finding>
        )}
        {comb?.cl && comb.le && (
          <Finding n={4} stat={`${pp(comb.le.top1_accuracy, comb.cl.top1_accuracy)} pts`} statLabel="learned vs best classic, combined degradation"
            bars={[...bar(comb.le, undefined, true), ...bar(t('combined', 'cnn_contrastive')).filter(() => comb.le!.algorithm !== 'cnn_contrastive'),
              ...bar(t('combined', 'cnn_supervised')), ...bar(comb.cl)]}
            title={comb.le.top1_accuracy > comb.cl.top1_accuracy ? 'Learned embeddings are most robust when everything goes wrong at once' : 'Learned embeddings do not beat the best classic matcher under combined degradation'}>
            <p>With noise, missing samples, bias and drift applied together, the best learned model ({methodLabel(comb.le.algorithm)})
              locates {pct(comb.le.top1_accuracy)} of flights against {pct(comb.cl.top1_accuracy)} for the best classic method
              ({methodLabel(comb.cl.algorithm)}). With the same encoder, data and augmentation, the contrastive objective
              {(t('combined', 'cnn_contrastive')?.top1_accuracy ?? 0) >= (t('combined', 'cnn_supervised')?.top1_accuracy ?? 0) ? ' beats' : ' trails'} supervised
              cell classification.</p>
          </Finding>
        )}
        {t('combined', 'cnn_contrastive_alt') && t('combined', 'cnn_contrastive') && t('bias20', 'cnn_contrastive_alt') && (
          <Finding n={5} stat={pct(t('combined', 'cnn_contrastive_alt')!.top1_accuracy)} statLabel="combined, contrastive CNN + altitude"
            bars={[{ label: 'Combined, + altitude', value: t('combined', 'cnn_contrastive_alt')!.top1_accuracy, color: methodColor('cnn_contrastive_alt'), strong: true },
              { label: 'Combined, base', value: t('combined', 'cnn_contrastive')!.top1_accuracy, color: methodColor('cnn_contrastive') },
              { label: 'Bias 20 m, + altitude', value: t('bias20', 'cnn_contrastive_alt')!.top1_accuracy, color: methodColor('cnn_contrastive_alt') },
              { label: 'Bias 20 m, base', value: t('bias20', 'cnn_contrastive')!.top1_accuracy, color: methodColor('cnn_contrastive') }]}
            title="Letting the network see absolute altitude — a trade-off">
            <p>The base encoder only sees the demeaned profile, so it is blind to bias by construction but also discards the
              strongest single cue. Giving it the profile's mean altitude as a third input, and training with random bias, lifts
              combined accuracy markedly. The price is paid under a large altitude bias, where the bias-blind model stays
              {(t('bias20', 'cnn_contrastive')!.top1_accuracy > t('bias20', 'cnn_contrastive_alt')!.top1_accuracy) ? ' ahead' : ' level'}.
              Which model to fly depends on how good the altitude reference is.</p>
          </Finding>
        )}
        {learned.length > 0 && (
          <Finding n={6} stat={`${wins.length} / ${wins.length + losses.length}`} statLabel="headline conditions led by a learned method"
            title={losses.length ? 'No single method wins everywhere' : 'The learned methods lead in every tested condition'}>
            <p>Where the measurement is unbiased and only mildly noisy, direct comparison of altitudes remains hard to beat. Where
              it is biased, drifting or badly corrupted, a learned embedding is the safer choice.</p>
            <table className="data" style={{ marginTop: 14 }}>
              <thead><tr><th>Condition</th><th>Best classic</th><th className="num">Top-1</th><th>Best learned</th><th className="num">Top-1</th><th className="num">Δ pts</th></tr></thead>
              <tbody>
                {contest.filter((x) => x.cl && x.le).map(({ c, cl, le }) => (
                  <tr key={c}>
                    <td>{conditionLabel(c)}</td>
                    <td className="muted">{methodLabel(cl!.algorithm)}</td><td className="num mono">{pct(cl!.top1_accuracy)}</td>
                    <td className="muted">{methodLabel(le!.algorithm)}</td><td className="num mono">{pct(le!.top1_accuracy)}</td>
                    <td className="num mono" style={{ color: le!.top1_accuracy >= cl!.top1_accuracy ? 'var(--hit)' : 'var(--miss)' }}>{pp(le!.top1_accuracy, cl!.top1_accuracy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Finding>
        )}
        {cTime?.single_query_latency_ms != null && mTime && (
          <Finding n={7} stat={`${cTime.avg_query_runtime_ms.toFixed(2)} ms`} statLabel="CPU time per query, learned search (batched)"
            title="It runs comfortably on a CPU">
            <p>The {methodLabel(feat)} encoder has {cTime.n_params?.toLocaleString()} parameters ({cTime.checkpoint_mb?.toFixed(1)} MB).
              Embedding the 295,704-profile database takes {cTime.db_prep_time_s.toFixed(1)} s and the index occupies
              {' '}{cTime.db_index_mb?.toFixed(0)} MB; a single query is answered in {cTime.single_query_latency_ms.toFixed(1)} ms, and in
              batch {cTime.avg_query_runtime_ms.toFixed(2)} ms against {mTime.avg_query_runtime_ms.toFixed(2)} ms for exhaustive raw-MSE search.</p>
          </Finding>
        )}

        <section className="frow">
          <div className="fside"><div className="fn">—</div><div className="fstat-l">How it was tested</div></div>
          <div className="fbody">
            <h2>Method</h2>
            <p>Terrain is the Copernicus GLO-30 elevation model over the Western Ghats and coastal Karnataka (74.6–75.5° E,
              13.0–13.9° N), reprojected to UTM 43N at 30 m and cut into twelve 21 km blocks: six for training, three for
              validation and three for testing, so no test terrain is ever seen in training. Queries are 64-sample, 3.78 km
              profiles in eight headings, each matched against every reference profile of its split (a 120 m grid × 8 headings,
              295,704 profiles). A fix is correct within 150 m. Models were selected on validation only; the test split was evaluated once.</p>
          </div>
        </section>
        <section className="frow">
          <div className="fside"><div className="fn">—</div><div className="fstat-l">What this does not show</div></div>
          <div className="fbody">
            <h2>Limitations</h2>
            <ul>
              <li>One region and one terrain model. Flatter plains, deserts or snow are untested.</li>
              <li>Straight tracks with heading known to the nearest 45°; curved flight and heading error are not modelled.</li>
              <li>The search area is three 21 km blocks. Larger areas contain more look-alike terrain.</li>
              <li>Measurements are simulated from the same terrain model as the database; vegetation, buildings and terrain-model error are not represented.</li>
              <li>One training run per model; differences of a point or two between learned variants are within run-to-run variation.</li>
            </ul>
            <p className="small muted" style={{ marginTop: 16 }}>Elevation data: Copernicus DEM GLO-30, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA.</p>
          </div>
        </section>
      </div>
    </div>
  )
}
