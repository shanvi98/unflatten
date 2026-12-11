import { columnByName } from './infer'
import type { CityModel, Table } from './types'

export type TimeMode = 'cumulative' | 'period'

export interface TimeSpec {
  column: string
  /** Index of the current step, 0 … steps-1. */
  step: number
  mode: TimeMode
}

export interface Timeline {
  column: string
  /** Bin edges (epoch ms), length steps+1. Step i covers (edges[i], edges[i+1]]; step 0 also includes edges[0]. */
  edges: number[]
  steps: number
  /** Records with a date. */
  dated: number
  /** Records without a readable date (never shown while the timeline is on). */
  undated: number
}

export const TIME_STEPS = 48

/** A timeline needs a date column and one building per record (grouped buildings have no single date). */
export function buildTimeline(table: Table, column: string | null, groupedBy: string | null): Timeline | null {
  if (!column || groupedBy) return null
  const col = columnByName(table, column)
  if (!col || col.type !== 'date') return null
  let min = Infinity
  let max = -Infinity
  let dated = 0
  for (const v of col.nums) {
    if (v === null) continue
    dated++
    if (v < min) min = v
    if (v > max) max = v
  }
  if (dated < 2 || min === max) return null
  const distinct = new Set(col.nums.filter((v) => v !== null)).size
  const steps = Math.max(2, Math.min(TIME_STEPS, distinct))
  const edges = Array.from({ length: steps + 1 }, (_, i) => min + ((max - min) * i) / steps)
  return { column, edges, steps, dated, undated: table.rowCount - dated }
}

/** The step a record belongs to, or -1 when it has no date. */
export function stepOf(t: Timeline, value: number | null): number {
  if (value === null) return -1
  const span = t.edges[t.steps] - t.edges[0]
  return Math.min(t.steps - 1, Math.max(0, Math.ceil(((value - t.edges[0]) / span) * t.steps) - 1))
}

export function stepRange(t: Timeline, step: number): [number, number] {
  return [t.edges[step], t.edges[step + 1]]
}

/** Visibility mask for the current step. Buildings are one-per-record here. */
export function timeMask(model: CityModel, table: Table, t: Timeline, spec: TimeSpec): boolean[] {
  const col = columnByName(table, t.column)!
  return model.buildings.map((b) => {
    if (b.rows.length !== 1) return false
    const s = stepOf(t, col.nums[b.rows[0]])
    if (s < 0) return false
    return spec.mode === 'cumulative' ? s <= spec.step : s === spec.step
  })
}
