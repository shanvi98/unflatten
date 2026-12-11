import type { CityModel, Table } from './types'
import { buildTimeline, timeMask, type TimeSpec } from './timeline'

export interface Filters {
  query: string
  /** Legend entry keys (Building.colorKey) switched off. */
  hiddenColors: string[]
  /** District ids switched off. */
  hiddenDistricts: number[]
  /** Inclusive range on the signed height value; null = no range. */
  range: [number, number] | null
  /** Time-series playback position; null = timeline off. */
  time: TimeSpec | null
}

export const NO_FILTERS: Filters = { query: '', hiddenColors: [], hiddenDistricts: [], range: null, time: null }

export function isFiltering(f: Filters): boolean {
  return f.query.trim() !== '' || f.hiddenColors.length > 0 || f.hiddenDistricts.length > 0 || f.range !== null || f.time !== null
}

const haystacks = new WeakMap<CityModel, string[]>()

function haystackFor(model: CityModel, table: Table): string[] {
  let h = haystacks.get(model)
  if (!h) {
    h = model.buildings.map((b) => {
      const parts = [b.label]
      // Record mode: search every original cell. Grouped mode: label only (rows can be huge).
      if (b.rows.length === 1) parts.push(...table.raw.rows[b.rows[0]])
      return parts.join('\u0001').toLowerCase()
    })
    haystacks.set(model, h)
  }
  return h
}

/** One boolean per building: true = visible. Scene and table both read this. */
export function applyFilters(model: CityModel, table: Table, f: Filters): boolean[] {
  const q = f.query.trim().toLowerCase()
  const hay = q ? haystackFor(model, table) : null
  const hc = new Set(f.hiddenColors)
  const hd = new Set(f.hiddenDistricts)
  const tl = f.time ? buildTimeline(table, f.time.column, model.stats.aggregated ? 'grouped' : null) : null
  const tm = f.time && tl ? timeMask(model, table, tl, f.time) : null
  return model.buildings.map((b, i) => {
    if (tm && !tm[i]) return false
    if (hay && !hay[i].includes(q)) return false
    if (hc.size && hc.has(b.colorKey)) return false
    if (hd.size && hd.has(b.district)) return false
    if (f.range) {
      if (b.value === null) return false
      if (b.value < f.range[0] || b.value > f.range[1]) return false
    }
    return true
  })
}
