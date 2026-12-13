import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import Home from './pages/Home'
import './styles/app.css'

const Profiles = lazy(() => import('./pages/Profiles'))
const Match = lazy(() => import('./pages/Match'))
const Model = lazy(() => import('./pages/Model'))
const Results = lazy(() => import('./pages/Results'))
const Cases = lazy(() => import('./pages/Cases'))
const Findings = lazy(() => import('./pages/Findings'))
const Demo = lazy(() => import('./pages/Demo'))

const LINKS = [
  { to: '/', label: 'Terrain' },
  { to: '/demo', label: 'Demo' },
  { to: '/profiles', label: 'Profiles' },
  { to: '/match', label: 'Matching' },
  { to: '/model', label: 'Model' },
  { to: '/results', label: 'Results' },
  { to: '/cases', label: 'Cases' },
  { to: '/findings', label: 'Findings' },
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
  return (
    <>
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
              <Route path="/profiles" element={<Profiles />} />
              <Route path="/match" element={<Match />} />
              <Route path="/model" element={<Model />} />
              <Route path="/results" element={<Results />} />
              <Route path="/cases" element={<Cases />} />
              <Route path="/findings" element={<Findings />} />`n              <Route path="/demo" element={<Demo />} />
              <Route path="*" element={<div className="page"><h1 className="page-title">Page not found</h1><p className="lede" style={{ marginTop: 12 }}><NavLink to="/">Back to the terrain</NavLink></p></div>} />
            </Routes>
          </Suspense>
        </motion.main>
      </AnimatePresence>
    </>
  )
}
