import SheetMark from '../fx/SheetMark'
import CountUp from '../bits/CountUp'
// Why this problem, and what is new in our approach.
export default function Idea() {
  return (
    <div className="page how">
      <header className="page-head"><SheetMark />
        <h1 className="page-title">The <em className="serif">idea</em></h1>
        <p className="lede">Why we chose this problem, and what is new in our approach.</p>
      </header>

      <section className="why">
        <h2 className="block-title">Why this problem?</h2>
        <div className="cards-3">
          <div className="card">
            <div className="card-k">The problem</div>
            <h3>GPS is easy to block</h3>
            <p>GPS signals from space are very weak. A cheap jammer can block them, and spoofing can fake them. Drones and aircraft
              then lose their position, and the inertial sensors they fall back on drift further off over time.</p>
          </div>
          <div className="card">
            <div className="card-k">The idea</div>
            <h3>The ground cannot be jammed</h3>
            <p>Hills and valleys do not change and cannot be faked. If an aircraft measures the shape of the ground under it and
              finds that shape on a map, it knows where it is. Classical terrain matching (TERCOM) has used this idea for decades.</p>
          </div>
          <div className="card">
            <div className="card-k">The gap</div>
            <h3>Classical matching breaks with a bad sensor</h3>
            <p>Classical methods compare heights number by number, so they need clean readings. In our tests, simple height matching
              drops from <b>99.4%</b> to <b>59.4%</b> when three out of four readings are lost. Real sensors are noisy, so we use deep
              learning to make the matching robust.</p>
          </div>
        </div>
      </section>

      <section className="novel">
        <h2 className="block-title">What is new in our work</h2>
        <p className="block-sub">Each idea is measured on the same 3,000 test flights with every problem at once: noise, missing readings, offset and drift.</p>
        <div className="ladder">
          {[
            { k: 'Best classical method', v: 75.2, c: '#8a8476', note: 'compares heights number by number' },
            { k: 'Standard 1D CNN', v: 69.7, c: '#a7c7b0', note: 'deep learning, trained the usual way' },
            { k: '+ contrastive training', v: 77.7, c: '#6a9f7f', note: 'learns from damaged copies (idea 1)' },
            { k: '+ altitude hint', v: 84.7, c: '#1f5c42', note: 'our final model (idea 2)' },
          ].map((r) => (
            <div key={r.k} className="rung">
              <div className="rk"><b>{r.k}</b><span>{r.note}</span></div>
              <div className="rbar"><div style={{ width: `${r.v}%`, background: r.c }} /><span><CountUp to={r.v} decimals={1} suffix="%" duration={1.3} /></span></div>
            </div>
          ))}
        </div>
        <div className="cards-4">
          <div className="card"><div className="card-k">Idea 1</div><h3>Learn from damaged copies</h3>
            <p>Instead of comparing raw heights, the network is trained to match a clean profile with a deliberately damaged copy.
              It learns which shapes stay the same when the sensor is bad. <b>+8 points</b> over the standard CNN.</p></div>
          <div className="card"><div className="card-k">Idea 2</div><h3>Shape plus height level</h3>
            <p>The network sees two things: the shape of the ground, and how high it is overall. Shape alone confuses look-alike
              hills at different heights. <b>+7 more points.</b></p></div>
          <div className="card"><div className="card-k">Real data</div><h3>Real Indian terrain</h3>
            <p>Not a toy map: 98 × 100 km of satellite elevation data over the Western Ghats and coast. The test areas are never
              used in training, so the model has to generalise to new ground.</p></div>
          <div className="card"><div className="card-k">Practical</div><h3>Small and fast</h3>
            <p>The model is <b>2.3 MB</b> with about 600,000 parameters. It runs on an ordinary CPU in about <b>16 ms</b> per position,
              so it could fit on a drone's onboard computer.</p></div>
        </div>
      </section>
    </div>
  )
}
