import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      setSize((s) => (Math.abs(s.width - width) > 0.5 || Math.abs(s.height - height) > 0.5 ? { width, height } : s))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

export interface Margin { t: number; r: number; b: number; l: number }

type Scale = ((v: number) => number) & { ticks?: (n?: number) => number[] }

export function AxisBottom({ scale, y, ticks, format = String, title, width }: {
  scale: Scale; y: number; ticks: number[]; format?: (v: number) => string; title?: string; width?: number
}) {
  return (
    <g className="axis" transform={`translate(0,${y})`}>
      {ticks.map((t) => (
        <g key={t} transform={`translate(${scale(t)},0)`}>
          <line y2={4} />
          <text y={16} textAnchor="middle">{format(t)}</text>
        </g>
      ))}
      {title && width && <text className="axis-title" x={width} y={32} textAnchor="end">{title}</text>}
    </g>
  )
}

export function AxisLeft({ scale, x = 0, ticks, format = String, title }: {
  scale: Scale; x?: number; ticks: number[]; format?: (v: number) => string; title?: string
}) {
  return (
    <g className="axis" transform={`translate(${x},0)`}>
      {ticks.map((t) => (
        <text key={t} x={-8} y={scale(t)} dy="0.32em" textAnchor="end">{format(t)}</text>
      ))}
      {title && <text className="axis-title" x={-8} y={-10} textAnchor="start" transform="translate(0,0)">{title}</text>}
    </g>
  )
}

export function GridY({ scale, ticks, x1, x2 }: { scale: Scale; ticks: number[]; x1: number; x2: number }) {
  return (
    <g className="grid">
      {ticks.map((t) => <line key={t} x1={x1} x2={x2} y1={scale(t)} y2={scale(t)} />)}
    </g>
  )
}

export function GridX({ scale, ticks, y1, y2 }: { scale: Scale; ticks: number[]; y1: number; y2: number }) {
  return (
    <g className="grid">
      {ticks.map((t) => <line key={t} y1={y1} y2={y2} x1={scale(t)} x2={scale(t)} />)}
    </g>
  )
}

/** Fixed-position tooltip following the pointer. */
export function Tooltip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    setPos({ x: x + w + 24 > window.innerWidth ? x - w - 24 : x, y: y + h + 24 > window.innerHeight ? y - h - 24 : y })
  }, [x, y])
  return createPortal(
    <div ref={ref} className="tooltip" style={{ left: pos.x, top: pos.y }}>{children}</div>,
    document.body,
  )
}

export function ChartFrame({ height, children, className = '' }: {
  height: number
  className?: string
  children: (w: number, h: number) => ReactNode
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  return (
    <div ref={ref} className={`chart ${className}`} style={{ width: '100%', height, position: 'relative' }}>
      {size.width > 0 && children(size.width, height)}
    </div>
  )
}
