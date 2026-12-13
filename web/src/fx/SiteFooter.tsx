import { lazy, Suspense } from 'react'
import { NavLink } from 'react-router-dom'
import ScrollVelocity from '../bits/ScrollVelocity'
import { LINKS, Mark } from './brand'

const Topography = lazy(() => import('../bits/Topography'))

// Only figures that come straight from the experiment outputs.
const ROW_A = ['295,704 reference profiles', '30 m Copernicus terrain', '64 readings · 3.8 km', '0.69 ms per query']
const ROW_B = ['84.7% located under combined disturbance', 'Navigation by the shape of the land', '603,552 parameters · 2.3 MB']

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="sf-topo" aria-hidden>
        <Suspense fallback={null}>
          <Topography lightMode color="#2a45c9" lineCount={26} speed={0.35} opacity={0.55} mouseInteraction hoverEffect="lift" clickEffect="pulse" intro={false} />
        </Suspense>
      </div>
      <div className="sf-marquee">
        <ScrollVelocity
          texts={[ROW_A.join('   ◆   ') + '   ◆   ', ROW_B.join('   ◆   ') + '   ◆   ']}
          velocity={38}
          fadeEdges
          skewWithVelocity={6}
          fontSize="clamp(34px, 5.2vw, 76px)"
          fontWeight={600}
          color="#121417"
          gap={0}
        />
      </div>
      <div className="sf-base">
        <div className="sf-brand">
          <Mark size={30} />
          <div>
            <div className="sf-name">TerrainMatch</div>
            <div className="sf-sub">Deep-learning terrain profile matching for GPS-denied navigation</div>
          </div>
        </div>
        <nav className="sf-links">
          {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.to === '/'}>{l.label}</NavLink>)}
        </nav>
        <div className="sf-run mono">$ python run.py <span>— runs offline</span></div>
      </div>
    </footer>
  )
}
