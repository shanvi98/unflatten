import type { Column, Table, ValueFormat } from './types'

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export function formatNumber(n: number, f?: ValueFormat, mode: 'full' | 'compact' = 'full'): string {
  const abs = Math.abs(n)
  let body: string
  if (mode === 'compact' && abs >= 10_000) body = compact.format(abs)
  else if (Number.isInteger(n)) body = abs.toLocaleString('en-US')
  else {
    const digits = abs >= 100 ? 1 : abs >= 1 ? 2 : 3
    body = abs.toLocaleString('en-US', { maximumFractionDigits: digits })
  }
  const sign = n < 0 ? '−' : ''
  return `${sign}${f?.prefix ?? ''}${body}${f?.suffix ?? ''}`
}

/** A table cell for display: numbers written with a unit, currency or suffix show as written (sorting still uses the number). */
export function displayCell(table: Table, col: Column, row: number): string {
  if (col.type === 'number' && col.nums[row] !== null) {
    const raw = table.raw.rows[row]?.[col.index]?.trim()
    if (raw && Number(raw.replace(/,/g, '')) !== col.nums[row]) return raw
  }
  return formatCell(col, row)
}

export function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function formatCell(col: Column, row: number): string {
  if (col.type === 'number') {
    const v = col.nums[row]
    return v === null ? '—' : formatNumber(v, col.format)
  }
  if (col.type === 'date') {
    const v = col.nums[row]
    return v === null ? '—' : formatDate(v)
  }
  return col.strs[row] ?? '—'
}

/** "Nice" tick values from 0..max for a ruler (1, 2, 2.5, 5 × 10^n). */
export function niceTicks(max: number, target = 4): number[] {
  if (!(max > 0)) return [0]
  const rough = max / target
  const pow = Math.pow(10, Math.floor(Math.log10(rough)))
  const frac = rough / pow
  const step = (frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10) * pow
  const out: number[] = []
  for (let v = 0; v <= max * 1.0001; v += step) out.push(+v.toPrecision(12))
  return out
}
