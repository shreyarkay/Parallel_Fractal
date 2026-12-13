import { useEffect } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'

gsap.registerPlugin(ScrollTrigger, SplitText)

/** What eases in as it scrolls into view (each once). */
const BLOCKS = [
  '.page .section', '.how .step', '.how .why', '.how .novel', '.bench', '.grid-4 > *', '.grid-3c > *',
  '.results-simple .big-stat', '.run-facts > div', '.how .card', '.rung',
].join(',')

/**
 * One-shot page choreography with GSAP: the title rises in word by word, then blocks fade up as they
 * enter the viewport and bars grow to their value. Everything runs once and stops: no scroll hijacking,
 * nothing running per frame afterwards, so the WebGL pages stay smooth.
 */
export function usePageMotion(key: string) {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let ctx: gsap.Context | null = null
    let tries = 0
    let raf = 0
    const start = () => {
      const page = document.querySelector('main .page')
      if (!page || !page.querySelector('h1, .section')) {
        if (tries++ < 120) raf = requestAnimationFrame(start)
        return
      }
      ctx = gsap.context(() => {
        const title = page.querySelector('h1.page-title')
        if (title) {
          const split = SplitText.create(title, { type: 'words', mask: 'words' })
          gsap.from(split.words, { yPercent: 105, duration: 0.85, stagger: 0.07, ease: 'power3.out' })
        }
        const lede = page.querySelector('.page-head .lede')
        if (lede) gsap.from(lede, { opacity: 0, y: 12, duration: 0.8, delay: 0.25, ease: 'power2.out' })

        const blocks = gsap.utils.toArray<HTMLElement>(BLOCKS, page)
        gsap.set(blocks, { opacity: 0, y: 26 })
        ScrollTrigger.batch(blocks, {
          start: 'top 92%',
          once: true,
          onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.8, stagger: 0.08, ease: 'power3.out', overwrite: true }),
        })
        gsap.utils.toArray<HTMLElement>('.rbar > div', page).forEach((bar) => {
          gsap.from(bar, { width: 0, duration: 1.2, ease: 'power3.out', scrollTrigger: { trigger: bar, start: 'top 92%', once: true } })
        })
      }, page)
    }
    raf = requestAnimationFrame(start)
    return () => { cancelAnimationFrame(raf); ctx?.revert() }
  }, [key])
}
