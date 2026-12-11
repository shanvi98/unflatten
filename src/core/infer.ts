import type { Column, ColumnType, RawTable, Table, ValueFormat } from './types'

const MISSING = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', 'nil', '-', '--', '—', '?', '#n/a', 'undefined'])

export function isMissing(s: string | null | undefined): boolean {
  return s == null || MISSING.has(s.trim().toLowerCase())
}

const CURRENCY = /^[\s]*([-−(]?)\s*([$₹€£¥]|Rs\.?|INR|USD|EUR)?\s*([-−]?)\s*([\d.,]+)\s*(%|[kKmMbB])?\s*(\)?)\s*$/

export interface ParsedNumber {
  value: number
  prefix: string
  suffix: string
}

/** Parse a human-written number. Returns null when the string is not unambiguously numeric. */
export function parseNumber(input: string): ParsedNumber | null {
  const m = CURRENCY.exec(input)
  if (!m) return null
  const [, lead, cur, mid, digits, suffixRaw, close] = m
  if (!/\d/.test(digits)) return null
  // Reject things like leading zeros ("007", ZIP codes, phone-like ids): keep them as text.
  if (/^0\d/.test(digits.replace(/,/g, ''))) return null
  let body = digits
  if (body.includes(',')) {
    // Accept thousands separators (1,234,567 / 12,34,567) only in valid grouping.
    if (!/^(\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})+,\d{3})(\.\d+)?$/.test(body)) return null
    body = body.replace(/,/g, '')
  }
  if ((body.match(/\./g) ?? []).length > 1) return null
  let value = Number(body)
  if (!Number.isFinite(value)) return null
  const negative = lead === '-' || lead === '−' || mid === '-' || mid === '−' || (lead === '(' && close === ')')
  if (lead === '(' && close !== ')') return null
  if (close === ')' && lead !== '(') return null
  const suffix = suffixRaw ?? ''
  const mult: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 }
  let outSuffix = ''
  if (suffix === '%') outSuffix = '%'
  else if (suffix) value *= mult[suffix.toLowerCase()]
  if (negative) value = -value
  return { value, prefix: cur && /[$₹€£¥]/.test(cur) ? cur : '', suffix: outSuffix }
}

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
  let numeric = 0
  for (const c of present) if (parseNumber(c)) numeric++
  if (numeric / present.length >= threshold) return { type: 'number', ambiguousDates: false }
  const dates = parseDateColumn(present)
  if (dates.parsed / present.length >= threshold) return { type: 'date', ambiguousDates: dates.ambiguous }
  const distinct = new Set(present).size
  const avgLen = present.reduce((s, c) => s + c.length, 0) / present.length
  const lowCard = distinct <= 40 || distinct / present.length <= 0.2
  if (lowCard && avgLen <= 40 && distinct < present.length) return { type: 'category', ambiguousDates: false }
  return { type: 'text', ambiguousDates: false }
}

function majorityFormat(cells: string[]): ValueFormat {
  const prefixes = new Map<string, number>()
  const suffixes = new Map<string, number>()
  let n = 0
  for (const c of cells) {
    if (isMissing(c)) continue
    const p = parseNumber(c)
    if (!p) continue
    n++
    prefixes.set(p.prefix, (prefixes.get(p.prefix) ?? 0) + 1)
    suffixes.set(p.suffix, (suffixes.get(p.suffix) ?? 0) + 1)
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]
  const tp = top(prefixes)
  const ts = top(suffixes)
  return {
    prefix: tp && tp[1] / Math.max(n, 1) > 0.5 ? tp[0] : '',
    suffix: ts && ts[1] / Math.max(n, 1) > 0.5 ? ts[0] : '',
  }
}

/** Build typed columns from raw cells. `overrides` maps header → user-chosen type. */
export function buildTable(raw: RawTable, overrides: Record<string, ColumnType> = {}): Table {
  const columns: Column[] = raw.headers.map((name, index) => {
    const cells = raw.rows.map((r) => r[index] ?? '')
    const type = overrides[name] ?? inferType(cells).type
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
      col.format = majorityFormat(cells)
      col.nums = cells.map((c) => {
        if (isMissing(c)) return null
        const p = parseNumber(c.trim())
        if (!p) {
          col.unparseable++
          return null
        }
        return p.value
      })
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
