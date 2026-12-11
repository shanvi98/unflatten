import type { Column, ColumnProfile } from './types'

function median(sorted: number[]): number | null {
  if (!sorted.length) return null
  const m = sorted.length >> 1
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2
}

export function profileColumn(col: Column): ColumnProfile {
  const numeric = col.type === 'number' || col.type === 'date'
  const total = numeric ? col.nums.length : col.strs.length
  const base: ColumnProfile = {
    name: col.name,
    type: col.type,
    count: 0,
    missing: 0,
    distinct: 0,
    min: null,
    max: null,
    mean: null,
    median: null,
    negatives: 0,
    zeros: 0,
    integers: false,
    sequential: false,
    top: [],
  }
  if (numeric) {
    const vals = col.nums.filter((v): v is number => v !== null)
    base.count = vals.length
    base.missing = total - vals.length
    base.distinct = new Set(vals).size
    if (vals.length) {
      const sorted = [...vals].sort((a, b) => a - b)
      base.min = sorted[0]
      base.max = sorted[sorted.length - 1]
      base.mean = vals.reduce((s, v) => s + v, 0) / vals.length
      base.median = median(sorted)
      base.negatives = vals.filter((v) => v < 0).length
      base.zeros = vals.filter((v) => v === 0).length
      base.integers = col.type === 'number' && vals.every(Number.isInteger)
      base.sequential =
        base.integers && base.distinct === vals.length && vals.length > 2 && base.max! - base.min! === vals.length - 1
    }
  } else {
    const counts = new Map<string, number>()
    for (const s of col.strs) if (s !== null) counts.set(s, (counts.get(s) ?? 0) + 1)
    base.count = [...counts.values()].reduce((a, b) => a + b, 0)
    base.missing = total - base.count
    base.distinct = counts.size
    base.top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12)
      .map(([value, count]) => ({ value, count }))
  }
  return base
}

export function profileTable(columns: Column[]): ColumnProfile[] {
  return columns.map(profileColumn)
}
