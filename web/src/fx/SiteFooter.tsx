import { useMeta } from '../lib/api'
import { ridgePath, useRidges } from './SheetMark'

const SPLIT = { train: '#9aa39b', val: '#e0a21a', test: '#2c5578' } as const

/** Page footer: project line, a mini map of the twelve blocks, and the data credit. */
export default function SiteFooter() {
  const { data: meta } = useMeta()
  const ridges = useRidges()
  const tall = ridges ? ridges.ridges.reduce((a, b) => (Math.max(...b.ys) > Math.max(...a.ys) ? b : a)) : null
  const W = meta ? meta.overview.width * meta.overview.factor : 1
  const H = meta ? meta.overview.height * meta.overview.factor : 1
  return (
    <footer className="site-footer">
      {tall && (<svg className="footer-ridge" viewBox="0 0 1000 110" preserveAspectRatio="none" aria-hidden><path d={ridgePath(tall.ys, 1000, 110, 0.05).area} /></svg>)}
      <div className="footer-inner">
        <div>
          <div className="footer-title">TerrainMatch</div>
          <p>Deep-learning terrain profile matching for GPS-denied navigation. Western Ghats and coastal Karnataka, 98 × 100 km.</p>
        </div>
        {meta && (
          <div className="footer-map">
            <svg viewBox={`0 0 ${W} ${H}`} aria-label="The twelve blocks of the study area">
              <image href="/data/terrain.png" width={W} height={H} opacity={0.85} />
              {meta.blocks.map((b) => (
                <rect key={b.id} x={b.col} y={b.row} width={b.size} height={b.size} fill="none" stroke={SPLIT[b.split]} strokeWidth={46} />
              ))}
            </svg>
            <div className="footer-keys">
              <span><i style={{ background: SPLIT.train }} />6 training areas</span>
              <span><i style={{ background: SPLIT.val }} />3 tuning areas</span>
              <span><i style={{ background: SPLIT.test }} />3 test areas</span>
            </div>
          </div>
        )}
        <div className="footer-credit">
          Elevation data: Copernicus DEM GLO-30, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under
          COPERNICUS by the European Union and ESA.
        </div>
      </div>
    </footer>
  )
}
