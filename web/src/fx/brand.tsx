export const LINKS = [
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
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="mark">
      <path className="mark-ridge" d="M2 16.5c2.2-.6 3-4.6 5.4-4.6s2.3 3.1 4.6 3.1 2.4-6.4 4.7-6.4 1.7 4.6 2.6 4.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
      <path d="M2 20.5h20" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}
