/**
 * The simplified site shows only the five methods the project synopsis compares, with plain names.
 * (The full dashboard, with every method and variant, is kept at the git tag `dashboard-full`.)
 */
export const SIMPLE_METHODS = [
  { key: 'mse_raw', name: 'Height matching', tech: 'MSE', kind: 'classical' },
  { key: 'mse_demean', name: 'Shape matching', tech: 'MSE, height offset removed', kind: 'classical' },
  { key: 'ncc', name: 'Correlation', tech: 'NCC', kind: 'classical' },
  { key: 'cnn_supervised', name: '1D CNN', tech: 'supervised', kind: 'deep learning' },
  { key: 'cnn_contrastive_alt', name: 'Contrastive CNN', tech: 'our model', kind: 'deep learning' },
] as const

export const SIMPLE_KEYS: string[] = SIMPLE_METHODS.map((m) => m.key)
export const OURS = 'cnn_contrastive_alt'
export const simpleName = (k: string) => SIMPLE_METHODS.find((m) => m.key === k)?.name ?? k

/** Sensor problems in everyday words, keyed by the evaluated condition. */
export const SIMPLE_CONDITIONS = [
  { key: 'clean', label: 'Perfect sensor', note: 'every reading exact' },
  { key: 'sigma10', label: 'Noisy sensor', note: 'each reading off by about 10 m' },
  { key: 'keep25', label: 'Missing readings', note: 'three out of four readings lost' },
  { key: 'bias20', label: 'Altitude offset', note: 'all readings shifted by the same amount' },
  { key: 'drift20', label: 'Drift', note: 'the error slowly grows along the way' },
  { key: 'combined', label: 'Everything at once', note: 'noise, missing readings, offset and drift together' },
]
export const conditionName = (k: string) => SIMPLE_CONDITIONS.find((c) => c.key === k)?.label ?? k
