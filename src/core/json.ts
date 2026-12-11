import { LIMITS, type RawTable } from './types'
import type { ParseResult } from './parse'

const ROW_KEYS = ['data', 'rows', 'records', 'items', 'results', 'entries']
const MAX_DEPTH = 3

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }
const isObj = (v: unknown): v is { [k: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Flatten nested objects into dotted keys (to MAX_DEPTH); arrays become compact JSON text. */
function flatten(rec: { [k: string]: Json }, out: Map<string, string>, flags: { nested: boolean; arrays: boolean }, prefix = '', depth = 0) {
  for (const [k, v] of Object.entries(rec)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (isObj(v) && depth < MAX_DEPTH) {
      flags.nested = true
      flatten(v, out, flags, key, depth + 1)
    } else if (v === null || v === undefined) out.set(key, '')
    else if (typeof v === 'string') out.set(key, v)
    else if (typeof v === 'number' || typeof v === 'boolean') out.set(key, String(v))
    else {
      flags.arrays = true
      out.set(key, JSON.stringify(v))
    }
  }
}

function parseJsonText(text: string): { ok: true; value: Json } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) as Json }
  } catch (e) {
    // JSON Lines: one object per line.
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
    if (lines.length > 1 && lines[0].trim().startsWith('{')) {
      try {
        return { ok: true, value: lines.map((l) => JSON.parse(l) as Json) }
      } catch (e2) {
        const m = e2 instanceof Error ? e2.message : String(e2)
        return { ok: false, error: `A line of this JSON Lines file is not valid JSON (${m}).` }
      }
    }
    const m = e instanceof Error ? e.message : String(e)
    return { ok: false, error: `This is not valid JSON (${m}).` }
  }
}

/** Find the list of records inside a parsed JSON document. */
function findRecords(root: Json): { records: Json[]; where: string } | null {
  if (Array.isArray(root)) return { records: root, where: 'top-level array' }
  if (!isObj(root)) return null
  const arrays = Object.entries(root).filter(([, v]) => Array.isArray(v) && v.length > 0 && (v as Json[]).every((x) => isObj(x) || Array.isArray(x)))
  const named = arrays.find(([k]) => ROW_KEYS.includes(k.toLowerCase()))
  const pick = named ?? (arrays.length === 1 ? arrays[0] : undefined)
  if (pick) return { records: pick[1] as Json[], where: `“${pick[0]}”` }
  // An object of objects ({"a": {...}, "b": {...}}): keys become a row label.
  const vals = Object.entries(root)
  if (vals.length > 1 && vals.every(([, v]) => isObj(v))) {
    return { records: vals.map(([k, v]) => ({ key: k, ...(v as { [k: string]: Json }) })), where: 'object keys' }
  }
  return null
}

/** Read JSON (array of records, {data:[…]}, array of arrays, or JSON Lines) into the same RawTable CSV produces. */
export function parseJson(text: string, fileName = 'data.json'): ParseResult {
  const clean = text.replace(/^\uFEFF/, '')
  if (!clean.trim()) return { ok: false, error: 'This file is empty.' }
  if (clean.includes('\u0000')) return { ok: false, error: 'This looks like a binary file, not text JSON.' }
  const parsed = parseJsonText(clean)
  if (!parsed.ok) return parsed
  const found = findRecords(parsed.value)
  if (!found || found.records.length === 0)
    return { ok: false, error: 'No list of records was found. Expected an array of objects, an object holding one such array (for example {"data": […]}), an array of arrays, or JSON Lines.' }

  const warnings: string[] = []
  const { records } = found

  // Array of arrays: first row is the header if it is all strings.
  if (records.every((r) => Array.isArray(r))) {
    const rowsA = records as Json[][]
    if (rowsA.length < 2) return { ok: false, error: 'Only a header row was found — there is no data below it.' }
    const headerRow = rowsA[0]
    if (!headerRow.every((h) => typeof h === 'string')) return { ok: false, error: 'For an array of arrays the first row must be the column names (all text).' }
    return finish(
      headerRow.map((h) => String(h).trim()),
      rowsA.slice(1).map((r) => r.map((c) => cellText(c))),
      fileName,
      warnings,
    )
  }

  const flags = { nested: false, arrays: false }
  const headerSet = new Map<string, number>()
  const flat: Map<string, string>[] = []
  let skipped = 0
  for (const rec of records) {
    if (!isObj(rec)) {
      skipped++
      continue
    }
    const m = new Map<string, string>()
    flatten(rec, m, flags)
    for (const k of m.keys()) if (!headerSet.has(k)) headerSet.set(k, headerSet.size)
    flat.push(m)
    if (headerSet.size > LIMITS.maxColumns) return { ok: false, error: `These records have more than ${LIMITS.maxColumns} distinct fields; the limit is ${LIMITS.maxColumns} columns.` }
  }
  if (skipped) warnings.push(`${skipped.toLocaleString()} item${skipped > 1 ? 's were' : ' was'} not an object and ${skipped > 1 ? 'were' : 'was'} skipped.`)
  if (flat.length === 0) return { ok: false, error: 'No records (objects) were found in this file.' }
  const headers = [...headerSet.keys()]
  let sparse = 0
  const rows = flat.map((m) => {
    if (m.size < headers.length) sparse++
    return headers.map((h) => m.get(h) ?? '')
  })
  if (sparse) warnings.push(`${sparse.toLocaleString()} record${sparse > 1 ? 's lack' : ' lacks'} some fields; the gaps are treated as missing values, not zero.`)
  if (flags.nested) warnings.push(`Nested objects were flattened into columns named like “parent.child” (up to ${MAX_DEPTH} levels).`)
  if (flags.arrays) warnings.push('Lists inside records were kept as JSON text in one cell.')
  if (found.where !== 'top-level array') warnings.push(`Records were read from ${found.where}.`)
  return finish(headers, rows, fileName, warnings)
}

function cellText(c: Json): string {
  if (c === null || c === undefined) return ''
  if (typeof c === 'string') return c
  if (typeof c === 'number' || typeof c === 'boolean') return String(c)
  return JSON.stringify(c)
}

function finish(headersIn: string[], rows: string[][], fileName: string, warnings: string[]): ParseResult {
  if (headersIn.length === 0) return { ok: false, error: 'The records have no fields.' }
  if (headersIn.length > LIMITS.maxColumns) return { ok: false, error: `This data has ${headersIn.length} columns; the limit is ${LIMITS.maxColumns}.` }
  if (rows.length === 0) return { ok: false, error: 'Only a header row was found — there is no data below it.' }
  if (rows.length > LIMITS.maxRows)
    return { ok: false, error: `This data has ${rows.length.toLocaleString()} rows; the limit is ${LIMITS.maxRows.toLocaleString()}. Filter or aggregate it before uploading.` }
  const seen = new Map<string, number>()
  let blanks = 0
  let dups = 0
  const headers = headersIn.map((h, i) => {
    let name = h
    if (!name) {
      name = `column_${i + 1}`
      blanks++
    }
    const n = seen.get(name) ?? 0
    seen.set(name, n + 1)
    if (n > 0) {
      dups++
      name = `${name}_${n + 1}`
    }
    return name
  })
  if (blanks) warnings.push(`${blanks} column${blanks > 1 ? 's have' : ' has'} no name and ${blanks > 1 ? 'were' : 'was'} labelled column_N.`)
  if (dups) warnings.push(`${dups} duplicate column name${dups > 1 ? 's were' : ' was'} renamed with a numeric suffix.`)
  const table: RawTable = { fileName, headers, rows }
  return { ok: true, table, warnings }
}
