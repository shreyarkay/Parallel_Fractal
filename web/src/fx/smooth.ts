import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'

gsap.registerPlugin(ScrollTrigger, SplitText)
// handle for tooling (the showcase recorder replays page intros through it); inert otherwise
;(window as unknown as { __gsap?: typeof gsap }).__gsap = gsap

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

let lenis: Lenis | null = null
type Listener = (e: { scroll: number; progress: number; direction: number; velocity: number }) => void
const listeners = new Set<Listener>()

/** One Lenis instance for the whole app, ticked by GSAP so ScrollTrigger and smooth scroll share a clock. */
export function startSmoothScroll() {
  if (lenis || reducedMotion()) return lenis
  lenis = new Lenis({
    lerp: 0.085,
    wheelMultiplier: 1,
    // 3D canvases keep their own wheel zoom; scrollable panels scroll natively
    prevent: (node: HTMLElement) => !!node.closest?.('canvas, .demo-panel, [data-lenis-prevent]'),
  })
  lenis.on('scroll', (l: Lenis) => {
    ScrollTrigger.update()
    listeners.forEach((f) => f({ scroll: l.scroll, progress: l.progress, direction: l.direction, velocity: l.velocity }))
  })
  gsap.ticker.add((t) => lenis?.raf(t * 1000))
  gsap.ticker.lagSmoothing(0)
  ;(window as unknown as { __lenis?: Lenis }).__lenis = lenis
  return lenis
}

export function onSmoothScroll(f: Listener) {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

export function scrollTop() {
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true })
  else window.scrollTo(0, 0)
}

export { gsap, ScrollTrigger, SplitText }
