import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import Home from './pages/Home'
import ClickSpark from './bits/ClickSpark'
import SiteFooter from './fx/SiteFooter'
import PageFx from './fx/PageFx'
import { onSmoothScroll, startSmoothScroll } from './fx/smooth'
import { LINKS, Mark } from './fx/brand'
import './styles/app.css'
import './styles/fx.css'

const Profiles = lazy(() => import('./pages/Profiles'))
const Match = lazy(() => import('./pages/Match'))
const Model = lazy(() => import('./pages/Model'))
const Results = lazy(() => import('./pages/Results'))
const Cases = lazy(() => import('./pages/Cases'))
const Findings = lazy(() => import('./pages/Findings'))
const Demo = lazy(() => import('./pages/Demo'))

const OVERLAY = new Set(['/', '/demo'])

function Nav() {
  const { pathname } = useLocation()
  const overlay = OVERLAY.has(pathname)
  const [hidden, setHidden] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setHidden(false)
    if (bar.current) bar.current.style.transform = 'scaleX(0)'
    return onSmoothScroll(({ scroll, progress, direction }) => {
      setScrolled(scroll > 8)
      setHidden(direction === 1 && scroll > 160)
      if (bar.current) bar.current.style.transform = `scaleX(${progress || 0})`
    })
  }, [pathname])

  return (
    <header className={`nav ${overlay ? 'nav-overlay' : ''} ${hidden ? 'nav-hidden' : ''} ${scrolled ? 'nav-scrolled' : ''}`}>
      <NavLink to="/" className="brand">
        <Mark />
        <span>TerrainMatch</span>
      </NavLink>
      <nav>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                <span className="nav-label">{l.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      {!overlay && <div className="scroll-progress" ref={bar} />}
    </header>
  )
}

function Loading() {
  return <div className="page"><div className="skeleton" style={{ height: 40, width: 320, marginBottom: 24 }} /><div className="skeleton" style={{ height: 420 }} /></div>
}

export default function App() {
  const location = useLocation()
  const overlay = OVERLAY.has(location.pathname)
  useEffect(() => { startSmoothScroll() }, [])
  return (
    <ClickSpark sparkColor={['#2a45c9', '#5a70dc', '#f0612e']} sparkCount={10} sparkRadius={22} sparkSize={9} duration={520} style={{ height: 'auto', minHeight: '100%' }}>
      <Nav />
      <AnimatePresence mode="wait">
        <motion.main
          key={location.pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: -14, filter: 'blur(6px)' }}
          transition={{ duration: 0.32, ease: [0.22, 0.8, 0.24, 1] }}
        >
          <Suspense fallback={<Loading />}>
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/profiles" element={<Profiles />} />
              <Route path="/match" element={<Match />} />
              <Route path="/model" element={<Model />} />
              <Route path="/results" element={<Results />} />
              <Route path="/cases" element={<Cases />} />
              <Route path="/findings" element={<Findings />} />
              <Route path="/demo" element={<Demo />} />
              <Route path="*" element={<div className="page"><h1 className="page-title">Page not found</h1><p className="lede" style={{ marginTop: 12 }}><NavLink to="/">Back to the terrain</NavLink></p></div>} />
            </Routes>
          </Suspense>
          {!overlay && <SiteFooter />}
          <PageFx />
        </motion.main>
      </AnimatePresence>
    </ClickSpark>
  )
}
