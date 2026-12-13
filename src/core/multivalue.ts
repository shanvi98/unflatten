import type { Column, Table } from './types'

/** Separators tried in order; the first that fits the column's shape is used. */
const DELIMITERS = ['|', ';', ',', '/'] as const

export interface MultiValue {
  delimiter: string
  /** Share of non-missing cells holding two or more values. */
  share: number
  /** Distinct individual values across all cells. */
  distinct: number
}

const tokens = (s: string, d: string) => s.split(d).map((t) => t.trim()).filter(Boolean)

/**
 * Does this text/category column hold lists ("Drama, Crime") rather than single values?
 * Shape only: most cells split into several parts, and the parts repeat across rows
 * (a vocabulary of shared values), which tells lists apart from one-off text like "Last, First".
 */
export function detectMultiValue(col: Column): MultiValue | null {
  if (col.type !== 'text' && col.type !== 'category') return null
  const cells = col.strs.filter((s): s is string => s !== null)
  if (cells.length < 4) return null
  for (const d of DELIMITERS) {
    const counts = cells.map((c) => tokens(c, d).length)
    const multi = counts.filter((n) => n >= 2).length
    if (multi / cells.length < 0.5) continue
    const all = new Set<string>()
    let total = 0
    cells.forEach((c) => {
      for (const t of tokens(c, d)) {
        all.add(t)
        total++
      }
    })
    const varies = new Set(counts).size > 1
    const ratio = all.size / total // 1 = every value unique, small = a shared vocabulary
    if (ratio <= 0.9 && (varies || ratio <= 0.5)) return { delimiter: d, share: multi / cells.length, distinct: all.size }
  }
  return null
}

/**
 * A table where each named multi-valued column is reduced to its first value (type category).
 * Columns that are missing or are not multi-valued are left alone. Original table is not modified.
 */
export function applyPrimary(table: Table, names: string[] | undefined): Table {
  if (!names?.length) return table
  let changed = false
  const columns = table.columns.map((c) => {
    if (!names.includes(c.name)) return c
    const mv = detectMultiValue(c)
    if (!mv) return c
    changed = true
    return { ...c, type: 'category' as const, strs: c.strs.map((s) => (s === null ? null : (tokens(s, mv.delimiter)[0] ?? null))) }
  })
  return changed ? { ...table, columns } : table
}
