import { useLayoutEffect, useRef } from 'react'
import { gsap, ScrollTrigger, SplitText, reducedMotion, scrollTop } from './smooth'

/*
 * Page choreography, applied to whatever the current route renders (including content that arrives later):
 *   - headings rise word by word out of a mask (GSAP SplitText)
 *   - the page intro staggers in; blocks reveal as they scroll into view (ScrollTrigger.batch)
 *   - headline numbers count up, bars grow, chart lines draw, matrix cells cascade
 * Everything is created inside one gsap.context and reverted when the route unmounts.
 */

const HEADINGS = 'h1.page-title, .demo-title, .home-copy h1, .fbody h2, h2.section-title'
const INTRO = '.page-head .lede, .home-copy > :not(h1), .hud, .lab-side > :not(:has(h1.page-title)), .demo-panel > :not(.demo-title)'
const BLOCKS = [
  '.grid-4 > *', '.grid-2 > *', '.frow', '.section-head', '.bench > *', '.lab > :not(.lab-side)',
  '.section > .chart', '.section > table', '.section > figure', '.fx-block', '.statement',
].join(', ')
const NUM = /-?[\d,]*\.?\d+/

function countUp(el: HTMLElement) {
  const node = [...el.childNodes].find((n) => n.nodeType === 3 && NUM.test(n.nodeValue ?? '')) as Text | undefined
  if (!node) return
  const text = node.nodeValue!
  const m = text.match(NUM)!
  const raw = m[0]
  const target = parseFloat(raw.replace(/,/g, ''))
  const decimals = (raw.split('.')[1] ?? '').length
  const commas = raw.includes(',')
  const fmt = (v: number) => {
    const s = v.toFixed(decimals)
    return commas ? Number(s).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : s
  }
  const o = { v: 0 }
  node.nodeValue = text.replace(raw, fmt(0))
  gsap.to(o, {
    v: target, duration: 1.6, ease: 'expo.out',
    scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    onUpdate: () => { node.nodeValue = text.replace(raw, fmt(o.v)) },
    onComplete: () => { node.nodeValue = text },
  })
}

function drawLine(p: SVGPathElement) {
  let len = 0
  try { len = p.getTotalLength() } catch { return }
  if (!len || len < 40) return
  gsap.fromTo(p, { strokeDasharray: len, strokeDashoffset: len }, {
    strokeDashoffset: 0, duration: 1.6, ease: 'power3.inOut',
    scrollTrigger: { trigger: p.closest('.chart') ?? p, start: 'top 88%', once: true },
    onComplete: () => { gsap.set(p, { clearProps: 'strokeDasharray,strokeDashoffset' }) },
  })
}

function process(root: HTMLElement, first: boolean) {
  const fresh = <T extends Element>(sel: string) =>
    [...root.querySelectorAll<T & HTMLElement>(sel)].filter((e) => !e.dataset.fx && (e.dataset.fx = '1'))

  // headings: masked word rise
  const heads = fresh<HTMLElement>(HEADINGS)
  heads.forEach((h, i) => {
    const big = h.matches('h1.page-title, .demo-title, .home-copy h1')
    const split = SplitText.create(h, { type: 'words', mask: 'words', wordsClass: 'fx-w' })
    gsap.from(split.words, {
      yPercent: 118, rotate: big ? 4 : 0, duration: big ? 1.15 : 0.9, ease: 'expo.out', stagger: big ? 0.075 : 0.035,
      delay: big ? 0.08 + i * 0.05 : 0,
      scrollTrigger: big ? undefined : { trigger: h, start: 'top 90%', once: true },
    })
  })

  // page intro
  const intro = fresh<HTMLElement>(INTRO)
  if (intro.length) gsap.from(intro, { y: 22, opacity: 0, filter: 'blur(8px)', duration: 0.9, ease: 'power3.out', stagger: 0.07, delay: first ? 0.3 : 0, clearProps: 'filter' })

  // scroll reveals (innermost targets only, so nested blocks stagger instead of moving twice)
  const blocks = fresh<HTMLElement>(BLOCKS)
  const leaves = blocks.filter((b) => !blocks.some((o) => o !== b && b.contains(o)))
  blocks.filter((b) => !leaves.includes(b)).forEach((b) => delete b.dataset.fx)
  if (leaves.length) {
    gsap.set(leaves, { y: 44, opacity: 0, filter: 'blur(6px)' })
    ScrollTrigger.batch(leaves, {
      start: 'top 90%', once: true,
      onEnter: (els) => gsap.to(els, { y: 0, opacity: 1, filter: 'blur(0px)', duration: 1.0, ease: 'expo.out', stagger: 0.09, overwrite: true, clearProps: 'filter,transform' }),
    })
  }

  fresh<HTMLElement>('.fstat, [data-count]').forEach(countUp)
  fresh<HTMLElement>('.fbar .ff').forEach((f) => gsap.from(f, { scaleX: 0, duration: 1.3, ease: 'expo.out', scrollTrigger: { trigger: f, start: 'top 92%', once: true } }))
  fresh<SVGPathElement>('path.lc-line').forEach(drawLine)

  fresh<HTMLElement>('.matrix').forEach((t) => {
    const cells = t.querySelectorAll('.cell')
    gsap.from(cells, { opacity: 0, scale: 0.4, duration: 0.7, ease: 'back.out(1.6)', stagger: { each: 0.012, from: 'start', grid: 'auto' },
      scrollTrigger: { trigger: t, start: 'top 85%', once: true } })
  })

  // gentle parallax on page headers
  fresh<HTMLElement>('.page-head').forEach((h) => gsap.to(h, { yPercent: -18, opacity: 0.35, ease: 'none', scrollTrigger: { trigger: h, start: 'top top+=60', end: 'bottom top', scrub: true } }))

  ScrollTrigger.refresh()
}

export default function PageFx() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const root = ref.current?.parentElement
    if (!root) return
    scrollTop()
    if (reducedMotion()) return
    const ctx = gsap.context(() => {}, root)
    let first = true
    let t = 0
    const run = () => { ctx.add(() => process(root, first)); first = false }
    const sched = () => { clearTimeout(t); t = window.setTimeout(run, 60) }
    // wait for webfonts so SplitText measures the final glyphs
    ;(document.fonts?.ready ?? Promise.resolve()).then(run)
    const mo = new MutationObserver(sched)
    mo.observe(root, { childList: true, subtree: true })
    return () => { mo.disconnect(); clearTimeout(t); ctx.revert() }
  }, [])
  return <span ref={ref} hidden />
}
