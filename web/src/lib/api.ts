import { useEffect, useState } from 'react'

export type Split = 'val' | 'test'

export interface Block {
  id: string
  split: 'train' | 'val' | 'test'
  row: number
  col: number
  size: number
  roughness: number
  elev_min: number
  elev_max: number
  elev_mean: number
}

export interface Meta {
  region: string
  source: string
  crs: string
  resolution_m: number
  width: number
  height: number
  corners_lonlat: Record<'nw' | 'ne' | 'sw' | 'se', [number, number]>
  elev_min: number
  elev_max: number
  elev_mean: number
  land_fraction: number
  overview: { file: string; factor: number; width: number; height: number }
  heightmap: { file: string; factor: number; width: number; height: number; min: number; max: number }
  ramp: [number, [number, number, number]][]
  profile: { samples: number; spacing_m: number; headings: number; db_stride_m: number; margin_px: number }
  tolerance_m: number
  blocks: Block[]
}

export interface Status {
  state: string
  device: string
  models: string[]
  methods: string[]
}

export interface Candidate {
  db_index: number
  xy: [number, number]
  heading: number
  block: string
  score: number
  error_m: number
  profile: number[]
}

export interface SimMap {
  block: string
  origin_px: [number, number]
  stride_px: number
  n: number
  grid: (number | null)[][]
}

export interface MethodResult {
  label: string
  top: Candidate[]
  margin: number
  runtime_ms: number
  error_m: number
  hit: boolean
  map?: SimMap
}

export interface MatchResponse {
  split: Split
  index: number
  condition: string | null
  query: number[]
  clean: number[]
  true_xy: [number, number]
  true_heading: number
  true_block: string
  roughness: number
  terrain: 'flat' | 'moderate' | 'rugged'
  results: Record<string, MethodResult>
}

export interface Noise { sigma: number; bias: number; drift: number; keep: number; seed: number }

export interface QueryIndex {
  xy: [number, number][]
  heading: number[]
  block: string[]
  roughness: number[]
  tertiles: [number, number]
}

export interface ResultRow {
  split: Split
  condition: string
  algorithm: string
  n_queries: number
  db_size: number
  top1_accuracy: number
  top5_accuracy: number
  mean_localization_error_m: number
  median_localization_error_m: number
  rmse_localization_error_m: number
  p90_localization_error_m: number
  top1_flat: number
  top1_moderate: number
  top1_rugged: number
  avg_query_runtime_ms: number
  db_prep_time_s: number
  single_query_latency_ms?: number
  embed_ms_per_query?: number
  search_ms_per_query?: number
  n_params?: number
  checkpoint_mb?: number
  db_index_mb?: number
  checkpoint_step?: number
}

export interface Results { rows: ResultRow[]; ablations: ResultRow[]; labels: Record<string, string> }

export interface HistoryRow {
  step: number
  train_loss: number
  lr: number
  elapsed_s: number
  val_top1_clean: number
  val_top1_sigma10: number
  val_top1_keep25: number
  val_top1_combined: number
  val_top1_mean: number
}

export interface Run {
  history: HistoryRow[]
  config: Record<string, unknown> & { objective: string; features: string; emb_dim: number; aug: string; batch: string; tau: number; steps: number; batch_size: number }
  summary: { best_val_top1_mean?: number; best_step?: number; train_time_s?: number; n_params?: number }
}

export interface Projection {
  run: string
  method: string
  points: { x: number; y: number; block: string; heading: number; roughness: number; elev: number; profile: number[] }[]
}

export type Predictions = Record<string, { err: number[]; margin: number[] }>

const cache = new Map<string, Promise<unknown>>()

export async function getJSON<T>(url: string): Promise<T> {
  if (!cache.has(url)) {
    const p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? `${r.status} ${r.statusText}`)
      return r.json()
    })
    p.catch(() => cache.delete(url))
    cache.set(url, p)
  }
  return cache.get(url) as Promise<T>
}

export async function postMatch(body: {
  split: Split
  index: number
  condition?: string | null
  noise?: Noise | null
  methods?: string[]
  maps?: string[]
}): Promise<MatchResponse> {
  const r = await fetch('/api/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? r.statusText)
  return r.json()
}

export interface FlightResult {
  label: string; xy: [number, number]; heading: number; error_m: number; hit: boolean
  first_xy: [number, number]; first_error_m: number; first_hit: boolean; runtime_ms: number
}
export interface FlightResponse {
  start: [number, number]; heading: number; samples: number; length_km: number; pieces: number[]
  condition: string | null; clean: number[]; measured: number[]; true_xy: [number, number]; max_km: number
  results: Record<string, FlightResult>
}

export async function postFlight(body: {
  row: number; col: number; heading: number; length_km: number; condition: string; seed: number; methods?: string[]
}): Promise<FlightResponse> {
  const r = await fetch('/api/flight', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? r.statusText)
  return r.json()
}

export function useJSON<T>(url: string | null): { data: T | null; error: string | null; loading: boolean } {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: !!url })
  useEffect(() => {
    if (!url) return
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    getJSON<T>(url)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((e: Error) => alive && setState({ data: null, error: e.message, loading: false }))
    return () => {
      alive = false
    }
  }, [url])
  return state
}

export const useMeta = () => useJSON<Meta>('/data/meta.json')
export const useResults = () => useJSON<Results>('/api/results')
export const useStatus = () => useJSON<Status>('/api/status')
