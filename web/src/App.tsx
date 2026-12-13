import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { usePageMotion } from './fx/motion'
import SiteFooter from './fx/SiteFooter'
import Home from './pages/Home'
import './styles/app.css'

const Demo = lazy(() => import('./pages/Demo'))
const HowItWorks = lazy(() => import('./pages/HowItWorks'))
const Results = lazy(() => import('./pages/SimpleResults'))
const Idea = lazy(() => import('./pages/Idea'))
const Profiles = lazy(() => import('./pages/Profiles'))
const Model = lazy(() => import('./pages/Model'))
const Detailed = lazy(() => import('./pages/Results'))

// The simplified site: four tabs. The full research dashboard is kept at the git tag dashboard-full.
const LINKS = [
  { to: '/', label: 'Terrain' },
  { to: '/demo', label: 'Live demo' },
  { to: '/how', label: 'How it works' },
  { to: '/measurement', label: 'Measurement' },
  { to: '/model', label: 'The model' },
  { to: '/results', label: 'Results' },
  { to: '/detailed', label: 'Detailed results' },
  { to: '/idea', label: 'The idea' },
]
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M2 16.5c2.2-.6 3-4.6 5.4-4.6s2.3 3.1 4.6 3.1 2.4-6.4 4.7-6.4 1.7 4.6 2.6 4.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2 20.5h20" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

function Nav() {
  const { pathname } = useLocation()
  const overlay = pathname === '/' || pathname === '/demo'
  return (
    <header className={`nav ${overlay ? 'nav-overlay' : ''}`}>
      <NavLink to="/" className="brand">
        <Mark />
        <span>TerrainMatch</span>
      </NavLink>
      <nav>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
            {l.label}
          </NavLink>
        ))}
      </nav>
    </header>
  )
}

function Loading() {
  return <div className="page"><div className="skeleton" style={{ height: 40, width: 320, marginBottom: 24 }} /><div className="skeleton" style={{ height: 420 }} /></div>
}

export default function App() {
  const location = useLocation()
  const mapPage = location.pathname === '/' || location.pathname === '/demo'
  usePageMotion(location.pathname)
  return (
    <>
      {!mapPage && <div className="contour-bg" aria-hidden />}
      <Nav />
      <AnimatePresence mode="wait">
        <motion.main
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.28, ease: [0.22, 0.8, 0.24, 1] }}
        >
          <Suspense fallback={<Loading />}>
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/demo" element={<Demo />} />
              <Route path="/how" element={<HowItWorks />} />
              <Route path="/results" element={<Results />} />
              <Route path="/measurement" element={<Profiles />} />
              <Route path="/model" element={<Model />} />
              <Route path="/detailed" element={<Detailed />} />
              <Route path="/idea" element={<Idea />} />
              <Route path="*" element={<div className="page"><h1 className="page-title">Page not found</h1><p className="lede" style={{ marginTop: 12 }}><NavLink to="/">Back to the terrain</NavLink></p></div>} />
            </Routes>
          </Suspense>
        </motion.main>
      </AnimatePresence>
      {!mapPage && <SiteFooter />}
    </>
  )
}
