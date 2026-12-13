import type { Column, ColumnType, Overrides, RawTable, Table } from './types'

import { isMissing } from './number'
import { resolveNumericColumn } from './units'

export { isMissing, parseNumber, type ParsedNumber } from './number'

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')

export type DateOrder = 'dmy' | 'mdy' | 'ymd' | 'named'

interface DateParts {
  order: DateOrder
  a: number
  b: number
  c: number
}

function toUtc(y: number, m: number, d: number): number | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const t = Date.UTC(y, m - 1, d)
  const dt = new Date(t)
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  // Date.UTC maps years 0-99 to 1900s; we only ever pass 4-digit years.
  return t
}

function splitDate(s: string): DateParts | null {
  const t = s.trim()
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(t)
  if (m) return { order: 'ymd', a: +m[1], b: +m[2], c: +m[3] }
  m = /^(\d{4})[-/](\d{1,2})$/.exec(t)
  if (m) return { order: 'ymd', a: +m[1], b: +m[2], c: 1 }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t)
  if (m) return { order: 'mdy', a: +m[1], b: +m[2], c: +m[3] } // resolved per-column later
  m = /^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*\.?,?[\s-](\d{4})$/.exec(t)
  if (m) {
    const mi = MONTHS.indexOf(m[2].toLowerCase())
    return mi < 0 ? null : { order: 'named', a: +m[3], b: mi + 1, c: +m[1] }
  }
  m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(t)
  if (m) {
    const mi = MONTHS.indexOf(m[1].toLowerCase())
    return mi < 0 ? null : { order: 'named', a: +m[3], b: mi + 1, c: +m[2] }
  }
  return null
}

/** Decide day-first vs month-first for slash/dash dates from the whole column. */
function resolveOrder(parts: (DateParts | null)[]): 'dmy' | 'mdy' {
  let firstOver12 = 0
  let secondOver12 = 0
  for (const p of parts) {
    if (!p || p.order !== 'mdy') continue
    if (p.a > 12) firstOver12++
    if (p.b > 12) secondOver12++
  }
  if (firstOver12 > 0 && secondOver12 === 0) return 'dmy'
  if (secondOver12 > 0 && firstOver12 === 0) return 'mdy'
  return 'mdy' // ambiguous: month-first, surfaced to the user as a warning
}

export interface DateColumnParse {
  values: (number | null)[]
  order: DateOrder
  ambiguous: boolean
  parsed: number
}

export function parseDateColumn(cells: (string | null)[]): DateColumnParse {
  const parts = cells.map((c) => (isMissing(c) ? null : splitDate(c as string)))
  const slashOrder = resolveOrder(parts)
  let ambiguous = false
  let sawSlash = false
  let sawAmbiguous = false
  let parsed = 0
  let primary: DateOrder = 'ymd'
  const values = parts.map((p) => {
    if (!p) return null
    let t: number | null
    if (p.order === 'ymd' || p.order === 'named') {
      t = toUtc(p.a, p.b, p.c)
      if (p.order === 'named') primary = 'named'
    } else {
      sawSlash = true
      const [d, mo] = slashOrder === 'dmy' ? [p.a, p.b] : [p.b, p.a]
      if (p.a <= 12 && p.b <= 12 && p.a !== p.b) sawAmbiguous = true
      t = toUtc(p.c, mo, d)
      primary = slashOrder
    }
    if (t !== null) parsed++
    return t
  })
  if (sawSlash && sawAmbiguous && slashOrder === 'mdy') {
    // Could not prove which; only flag if no cell disambiguated the order.
    ambiguous = !parts.some((p) => p && p.order === 'mdy' && (p.a > 12 || p.b > 12))
  } else if (sawSlash && sawAmbiguous) {
    ambiguous = !parts.some((p) => p && p.order === 'mdy' && (p.a > 12 || p.b > 12))
  }
  return { values, order: primary, ambiguous, parsed }
}

export interface Inference {
  type: ColumnType
  ambiguousDates: boolean
}

/** Infer a column's type from its cells. Deterministic; never guesses meaning, only shape. */
export function inferType(cells: string[]): Inference {
  const present = cells.filter((c) => !isMissing(c)).map((c) => c.trim())
  if (present.length === 0) return { type: 'text', ambiguousDates: false }
  const threshold = 0.9
  // Plain numbers, currency, percent, magnitudes and known units; mixed units/currencies count against it.
  if (resolveNumericColumn(present).parsed / present.length >= threshold) return { type: 'number', ambiguousDates: false }
  const dates = parseDateColumn(present)
  if (dates.parsed / present.length >= threshold) return { type: 'date', ambiguousDates: dates.ambiguous }
  const distinct = new Set(present).size
  const avgLen = present.reduce((s, c) => s + c.length, 0) / present.length
  const lowCard = distinct <= 40 || distinct / present.length <= 0.2
  if (lowCard && avgLen <= 40 && distinct < present.length) return { type: 'category', ambiguousDates: false }
  return { type: 'text', ambiguousDates: false }
}

/** Build typed columns from raw cells. `overrides` maps header → user-chosen type. */
export function buildTable(raw: RawTable, overrides: Overrides = {}): Table {
  const columns: Column[] = raw.headers.map((name, index) => {
    const cells = raw.rows.map((r) => r[index] ?? '')
    const ov = overrides[name]
    const unitOverride = ov?.startsWith('unit:') ? ov.slice(5) : undefined
    const type: ColumnType = unitOverride !== undefined ? 'number' : ((ov as ColumnType | undefined) ?? inferType(cells).type)
    const col: Column = {
      index,
      name,
      type,
      nums: [],
      strs: [],
      format: { prefix: '', suffix: '' },
      unparseable: 0,
    }
    if (type === 'number') {
      const nc = resolveNumericColumn(cells, unitOverride === 'auto' ? undefined : unitOverride)
      col.nums = nc.values
      col.format = nc.format
      col.unit = nc.unit
      col.conflicts = nc.conflicts
      col.unparseable = nc.unparseable
    } else if (type === 'date') {
      const d = parseDateColumn(cells)
      col.nums = d.values
      col.dateOrder = d.order
      col.unparseable = cells.filter((c, i) => !isMissing(c) && d.values[i] === null).length
    } else {
      col.strs = cells.map((c) => (isMissing(c) ? null : c.trim()))
    }
    return col
  })
  return { fileName: raw.fileName, rowCount: raw.rows.length, columns, raw }
}

export function columnByName(table: Table, name: string | null): Column | null {
  if (!name) return null
  return table.columns.find((c) => c.name === name) ?? null
}
