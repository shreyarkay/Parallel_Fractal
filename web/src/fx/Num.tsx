/** A plain formatted number (kept CountUp's props so call sites stay readable; no animation). */
export default function Num({ to, decimals = 0, suffix = '', separator = '' }: {
  to: number; decimals?: number; suffix?: string; separator?: string; duration?: number
}) {
  let s = to.toFixed(decimals)
  if (separator) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, separator)
  return <>{s}{suffix}</>
}
