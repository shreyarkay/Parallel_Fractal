/** Visual identity of every matching method, used by every chart and map. */
export interface MethodStyle { key: string; label: string; short: string; color: string; family: 'classic' | 'learned' }

export const METHODS: MethodStyle[] = [
  { key: 'mse_raw', label: 'Raw MSE', short: 'MSE', color: '#b9b6af', family: 'classic' },
  { key: 'mse_demean', label: 'Demeaned MSE', short: 'dMSE', color: '#7d838c', family: 'classic' },
  { key: 'ncc', label: 'Normalised cross-correlation', short: 'NCC', color: '#d6c69c', family: 'classic' },
  { key: 'mad_demean', label: 'Demeaned MAD', short: 'dMAD', color: '#4b4f56', family: 'classic' },
  { key: 'cnn_supervised', label: 'Supervised CNN', short: 'CNN-S', color: '#93a6f0', family: 'learned' },
  { key: 'cnn_contrastive', label: 'Contrastive CNN', short: 'CNN-C', color: '#2a45c9', family: 'learned' },
  { key: 'cnn_contrastive+rerank', label: 'Contrastive CNN + re-rank', short: 'CNN-C+R', color: '#0f1b3d', family: 'learned' },
  { key: 'cnn_supervised_alt', label: 'Supervised CNN + altitude', short: 'CNN-SA', color: '#c4b6f0', family: 'learned' },
  { key: 'cnn_contrastive_alt', label: 'Contrastive CNN + altitude', short: 'CNN-CA', color: '#7c5cd6', family: 'learned' },
  { key: 'cnn_contrastive_alt+rerank', label: 'Contrastive CNN + altitude + re-rank', short: 'CNN-CA+R', color: '#3a1f8a', family: 'learned' },
]

export const METHOD = Object.fromEntries(METHODS.map((m) => [m.key, m])) as Record<string, MethodStyle>
export const methodColor = (k: string) => METHOD[k]?.color ?? '#737880'
export const methodLabel = (k: string) => METHOD[k]?.label ?? k
export const methodShort = (k: string) => METHOD[k]?.short ?? k

export const CONDITIONS: { key: string; label: string; group: string; value: number | null }[] = [
  { key: 'clean', label: 'Clean', group: 'Reference', value: null },
  { key: 'sigma1', label: 'σ 1 m', group: 'Gaussian noise', value: 1 },
  { key: 'sigma2', label: 'σ 2 m', group: 'Gaussian noise', value: 2 },
  { key: 'sigma5', label: 'σ 5 m', group: 'Gaussian noise', value: 5 },
  { key: 'sigma10', label: 'σ 10 m', group: 'Gaussian noise', value: 10 },
  { key: 'sigma20', label: 'σ 20 m', group: 'Gaussian noise', value: 20 },
  { key: 'keep75', label: '75 %', group: 'Samples kept', value: 75 },
  { key: 'keep50', label: '50 %', group: 'Samples kept', value: 50 },
  { key: 'keep25', label: '25 %', group: 'Samples kept', value: 25 },
  { key: 'bias5', label: '5 m', group: 'Altitude bias', value: 5 },
  { key: 'bias20', label: '20 m', group: 'Altitude bias', value: 20 },
  { key: 'drift5', label: '5 m', group: 'Linear drift', value: 5 },
  { key: 'drift20', label: '20 m', group: 'Linear drift', value: 20 },
  { key: 'combined', label: 'Combined', group: 'Combined', value: null },
]
export const CONDITION = Object.fromEntries(CONDITIONS.map((c) => [c.key, c]))
export const conditionLabel = (k: string) => {
  const c = CONDITION[k]
  if (!c) return k
  return c.group === 'Reference' || c.group === 'Combined' ? c.label : `${c.group.replace('Samples kept', 'Kept')} ${c.label}`
}

export const SPLIT_COLOR = { train: 'var(--split-train)', val: 'var(--split-val)', test: 'var(--split-test)' } as const
export const HEADING_NAMES = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']
