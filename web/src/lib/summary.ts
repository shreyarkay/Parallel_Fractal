import type { ResultRow, Split } from './api'
import { METHOD } from './methods'

export const CLASSIC = ['mse_raw', 'mse_demean', 'ncc', 'mad_demean']
export const LEARNED = ['cnn_supervised', 'cnn_contrastive', 'cnn_contrastive+rerank', 'cnn_supervised_alt', 'cnn_contrastive_alt', 'cnn_contrastive_alt+rerank']

export function pick(rows: ResultRow[], split: Split, condition: string, algorithm: string) {
  return rows.find((r) => r.split === split && r.condition === condition && r.algorithm === algorithm)
}

export function bestOf(rows: ResultRow[], split: Split, condition: string, algs: string[], metric: keyof ResultRow = 'top1_accuracy') {
  let best: ResultRow | undefined
  for (const a of algs) {
    const r = pick(rows, split, condition, a)
    if (r && (best === undefined || (r[metric] as number) > (best[metric] as number))) best = r
  }
  return best
}

export function availableAlgorithms(rows: ResultRow[]) {
  const present = new Set(rows.map((r) => r.algorithm))
  return Object.keys(METHOD).filter((k) => present.has(k))
}

/** The headline learned model: the altitude-aware contrastive encoder when it has been evaluated. */
export const FEATURED_ORDER = ['cnn_contrastive_alt', 'cnn_contrastive']
export const featured = (present: Iterable<string>) => {
  const s = new Set(present)
  return FEATURED_ORDER.find((k) => s.has(k)) ?? FEATURED_ORDER[1]
}

export const hasLearned = (rows: ResultRow[]) => rows.some((r) => r.algorithm.startsWith('cnn_'))
