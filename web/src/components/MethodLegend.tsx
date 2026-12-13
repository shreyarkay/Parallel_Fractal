import { methodColor, methodLabel } from '../lib/methods'

export default function MethodLegend({ keys, onFocus, short = false }: { keys: string[]; onFocus?: (k: string | null) => void; short?: boolean }) {
  return (
    <div className="legend">
      {keys.map((k) => (
        <span key={k} className="key" onMouseEnter={() => onFocus?.(k)} onMouseLeave={() => onFocus?.(null)} style={{ cursor: onFocus ? 'pointer' : 'default' }}>
          <span className="dot" style={{ background: methodColor(k) }} />
          {short ? methodLabel(k).replace('Normalised cross-correlation', 'NCC') : methodLabel(k)}
        </span>
      ))}
    </div>
  )
}
