import Papa from 'papaparse'
import { LIMITS, type RawTable } from './types'
import { parseJson } from './json'

export type ParseResult =
  | { ok: true; table: RawTable; warnings: string[] }
  | { ok: false; error: string }

/** Cheap pre-flight checks on a File-like before reading it. */
export function validateFileMeta(name: string, size: number): string | null {
  if (size === 0) return 'This file is empty.'
  if (size > LIMITS.maxFileBytes)
    return `This file is ${(size / 1048576).toFixed(1)} MB; the limit is ${LIMITS.maxFileBytes / 1048576} MB. Try a smaller export or filter it first.`
  if (/\.(xlsx?|ods|numbers|pdf|zip|png|jpe?g)$/i.test(name))
    return `“${name}” is not a CSV or JSON file. Export it as CSV (comma-separated values) or JSON and try again.`
  return null
}

export const isJsonName = (name: string) => /\.(json|jsonl|ndjson)$/i.test(name)

/** Parse an uploaded file's text as JSON or delimited text, chosen by its name. */
export function parseAny(text: string, fileName: string): ParseResult {
  return isJsonName(fileName) ? parseJson(text, fileName) : parseCsv(text, fileName)
}

/** Parse CSV text into headers + rows with explicit, user-readable warnings and errors. */
export function parseCsv(text: string, fileName = 'data.csv'): ParseResult {
  if (text.includes('\u0000')) return { ok: false, error: 'This looks like a binary file, not text CSV.' }
  const clean = text.replace(/^\uFEFF/, '')
  if (!clean.trim()) return { ok: false, error: 'This file is empty.' }

  const res = Papa.parse<string[]>(clean, { header: false, skipEmptyLines: 'greedy', dynamicTyping: false })
  const warnings: string[] = []

  const fatal = res.errors.find((e) => e.type === 'Quotes' && e.code === 'MissingQuotes')
  if (fatal) {
    return {
      ok: false,
      error: `A quoted value is never closed${fatal.row != null ? ` (near row ${fatal.row + 1})` : ''}. Check for a stray " character.`,
    }
  }
  const data = res.data.filter((r) => Array.isArray(r))
  if (data.length === 0) return { ok: false, error: 'No rows were found in this file.' }

  const headerRow = data[0].map((h) => (h ?? '').trim())
  if (headerRow.every((h) => h === '')) return { ok: false, error: 'The first row has no column names.' }
  if (headerRow.length > LIMITS.maxColumns)
    return { ok: false, error: `This file has ${headerRow.length} columns; the limit is ${LIMITS.maxColumns}.` }
  if (data.length < 2) return { ok: false, error: 'Only a header row was found — there is no data below it.' }
  if (data.length - 1 > LIMITS.maxRows)
    return {
      ok: false,
      error: `This file has ${(data.length - 1).toLocaleString()} rows; the limit is ${LIMITS.maxRows.toLocaleString()}. Filter or aggregate it before uploading.`,
    }

  // Headers: fill blanks, de-duplicate.
  const seen = new Map<string, number>()
  let blanks = 0
  let dups = 0
  const headers = headerRow.map((h, i) => {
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

  // Rows: pad/truncate ragged rows, count them.
  let ragged = 0
  const width = headers.length
  const rows = data.slice(1).map((r) => {
    if (r.length !== width) ragged++
    const out = r.slice(0, width).map((c) => (c ?? '').toString())
    while (out.length < width) out.push('')
    return out
  })
  if (ragged) {
    warnings.push(
      `${ragged.toLocaleString()} row${ragged > 1 ? 's have' : ' has'} a different number of fields than the header. Short rows were padded with missing values; extra fields were ignored.`,
    )
  }
  const delim = res.meta.delimiter
  if (delim && delim !== ',') warnings.push(`Detected “${delim === '\t' ? 'tab' : delim}” as the delimiter.`)

  return { ok: true, table: { fileName, headers, rows }, warnings }
}
