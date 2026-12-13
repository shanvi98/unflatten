import { CURRENCY_CODES, CURRENCY_SYMBOLS, isMissing, parseNumber, readDigits } from './number'
import type { ColumnUnit, ValueFormat } from './types'

/**
 * Unit-aware numeric reading. Deterministic, local, table-driven: a cell is only a quantity when
 * the whole string is `number + known unit/currency/percent/magnitude`. Anything else stays text.
 */

export interface UnitDef {
  id: string
  family: string
  /** How many of the family's base unit one of these is. */
  factor: number
  /** Appended to formatted values ("142 min"). */
  suffix: string
  aliases: string[]
}

const u = (family: string, id: string, factor: number, aliases: string[], suffix = ` ${id}`): UnitDef => ({ id, family, factor, suffix, aliases: [id.toLowerCase(), ...aliases] })

/** Order matters: it breaks ties deterministically. Bare "m" is never a unit (it means million / minutes by context). */
export const UNITS: UnitDef[] = [
  u('duration', 'ms', 0.001, ['millisecond', 'milliseconds']),
  u('duration', 's', 1, ['sec', 'secs', 'second', 'seconds']),
  u('duration', 'min', 60, ['mins', 'minute', 'minutes']),
  u('duration', 'h', 3600, ['hr', 'hrs', 'hour', 'hours']),
  u('duration', 'd', 86400, ['day', 'days']),
  u('duration', 'wk', 604800, ['wks', 'week', 'weeks']),
  u('duration', 'yr', 31557600, ['yrs', 'year', 'years']),
  u('mass', 'mg', 1e-6, ['milligram', 'milligrams']),
  u('mass', 'g', 1e-3, ['gram', 'grams', 'gm']),
  u('mass', 'kg', 1, ['kgs', 'kilogram', 'kilograms', 'kilo', 'kilos']),
  u('mass', 'lb', 0.45359237, ['lbs', 'pound', 'pounds']),
  u('mass', 'oz', 0.028349523125, ['ounce', 'ounces']),
  u('length', 'mm', 1e-3, ['millimeter', 'millimeters', 'millimetre', 'millimetres']),
  u('length', 'cm', 1e-2, ['centimeter', 'centimeters', 'centimetre', 'centimetres']),
  u('length', 'm', 1, ['meter', 'meters', 'metre', 'metres'].concat([]), ' m'),
  u('length', 'km', 1e3, ['kilometer', 'kilometers', 'kilometre', 'kilometres']),
  u('length', 'in', 0.0254, ['inch', 'inches']),
  u('length', 'ft', 0.3048, ['foot', 'feet']),
  u('length', 'mi', 1609.344, ['mile', 'miles']),
  u('volume', 'ml', 1e-3, ['milliliter', 'milliliters', 'millilitre', 'millilitres']),
  u('volume', 'l', 1, ['liter', 'liters', 'litre', 'litres']),
  u('volume', 'gal', 3.785411784, ['gallon', 'gallons']),
  u('data', 'kB', 1e3, ['kb', 'kilobyte', 'kilobytes']),
  u('data', 'MB', 1e6, ['mb', 'megabyte', 'megabytes']),
  u('data', 'GB', 1e9, ['gb', 'gigabyte', 'gigabytes']),
  u('data', 'TB', 1e12, ['tb', 'terabyte', 'terabytes']),
  // Celsius and Fahrenheit are different scales: each is its own family and never merged.
  u('temp:C', '°C', 1, ['°c', 'celsius'], '°C'),
  u('temp:F', '°F', 1, ['°f', 'fahrenheit'], '°F'),
]

// "m" as a lone alias would clash with the million suffix, so it is only reachable through its long names.
const BY_ALIAS = new Map<string, UnitDef>()
for (const d of UNITS) for (const a of d.aliases) if (!(d.id === 'm' && a === 'm')) BY_ALIAS.set(a, d)
const BY_ID = new Map(UNITS.map((d) => [d.id, d]))

export function unitById(id: string): UnitDef | undefined {
  return BY_ID.get(id)
}

const MAGNITUDE_WORDS: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, lakh: 1e5, lac: 1e5, crore: 1e7 }
const DURATION_RANK: Record<string, number> = { d: 4, h: 3, m: 2, s: 1 }
const DURATION_COMPOSITE_ALIAS: Record<string, string> = {
  d: 'd', day: 'd', days: 'd', h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
  m: 'm', min: 'm', mins: 'm', minute: 'm', minutes: 'm', s: 's', sec: 's', secs: 's', second: 's', seconds: 's',
}
const DURATION_SECONDS: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 }

/** One way of reading a cell. `value` is in the family's base unit (seconds, kg, m, L, bytes…) or as written. */
export interface Interp {
  value: number
  /** 'plain' | 'percent' | 'currency:USD' | 'duration' | 'mass' | … */
  family: string
  /** Unit written in the cell (null for plain, percent, currency or composite durations like "2h 30m"). */
  unit: string | null
}

const clean = (n: number) => +n.toPrecision(12)

function composite(s: string): Interp | null {
  if (!/^\s*\d+(\.\d+)?\s*[a-z]+(?:[\s,]+\d+(\.\d+)?\s*[a-z]+)+\s*$/i.test(s)) return null
  let seconds = 0
  let last = Infinity
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) {
    const unit = DURATION_COMPOSITE_ALIAS[m[2].toLowerCase()]
    if (!unit || DURATION_RANK[unit] >= last) return null // parts must be distinct and descending: 2h 30m, not 30m 2h
    last = DURATION_RANK[unit]
    seconds += Number(m[1]) * DURATION_SECONDS[unit]
  }
  return { value: seconds, family: 'duration', unit: null }
}

const TRAILING = /^\s*(\(?)\s*([-−]?)\s*([$₹€£¥]|Rs\.?)?\s*([-−]?)\s*([\d.,]+)\s*([A-Za-z°]+)\.?\s*(\)?)\s*$/

/** All readings of one cell: [] = not a quantity, 2+ = ambiguous (resolved per column). */
export function interpretCell(input: string): Interp[] {
  const s = input.trim()
  const hasLetters = /[A-Za-z°]/.test(s)
  if (hasLetters) {
    const c = composite(s)
    if (c) return [c]
  }
  const legacy = parseNumber(s)
  if (legacy) {
    const family = legacy.suffix === '%' ? 'percent' : legacy.currency ? `currency:${legacy.currency}` : 'plain'
    const out: Interp[] = [{ value: legacy.value, family, unit: null }]
    // "45m" alone: million (as always) or 45 minutes — the column decides.
    if (legacy.magnitude === 'm' && !legacy.currency && legacy.unscaled !== undefined) out.push({ value: legacy.unscaled * 60, family: 'duration', unit: 'min' })
    return out
  }
  if (!hasLetters) return []
  const m = TRAILING.exec(s)
  if (!m) return []
  const [, lead, mid, cur, mid2, digits, wordRaw, close] = m
  if ((lead === '(') !== (close === ')')) return []
  const read = readDigits(digits)
  if (read === null) return []
  const neg = lead === '(' || mid === '-' || mid === '−' || mid2 === '-' || mid2 === '−'
  const sign = neg ? -1 : 1
  const word = wordRaw.toLowerCase()
  const symbolCode = cur ? CURRENCY_SYMBOLS[cur] : undefined
  if (word in MAGNITUDE_WORDS) {
    const value = sign * read * MAGNITUDE_WORDS[word]
    return [{ value, family: symbolCode ? `currency:${symbolCode}` : 'plain', unit: null }]
  }
  if (cur) return [] // "$5 kg", "₹5 min": a currency with a physical unit is not a quantity we know
  const code = wordRaw.toUpperCase()
  if (CURRENCY_CODES.includes(code) && wordRaw === code) return [{ value: sign * read, family: `currency:${code}`, unit: null }]
  const def = BY_ALIAS.get(word) ?? BY_ALIAS.get(wordRaw)
  if (!def) return []
  return [{ value: clean(sign * read * def.factor), family: def.family, unit: def.id }]
}

const SYMBOL_OF: Record<string, string> = { USD: '$', INR: '₹', EUR: '€', GBP: '£', JPY: '¥' }

export interface NumericColumn {
  values: (number | null)[]
  unit: ColumnUnit | null
  format: ValueFormat
  /** Non-missing cells that did not become a number (includes `conflicts`). */
  unparseable: number
  /** Cells that were quantities but in a unit or currency that cannot be combined with the rest. */
  conflicts: number
  /** Non-missing cells read successfully. */
  parsed: number
  present: number
}

/** Override ids: 'none' = plain numbers, or a unit id (min, kg, …), a currency code, or '%'. */
export const NO_UNIT = 'none'

/**
 * Read a whole column of cells as numbers, deciding one unit for it.
 * Compatible units are converted to the most common one; incompatible units and currencies are
 * never merged — those cells become missing and are counted in `conflicts`.
 */
export function resolveNumericColumn(cells: string[], override?: string): NumericColumn {
  const interps = cells.map((c) => (isMissing(c) ? null : interpretCell(c)))
  const present = interps.filter((i) => i !== null).length
  const isMoney = (f: string) => f.startsWith('currency:')
  const tally = new Map<string, number>()
  let plain = 0
  for (const i of interps) {
    if (!i || i.length !== 1) continue // unreadable or ambiguous cells do not vote
    if (i[0].family === 'plain') plain++
    else tally.set(i[0].family, (tally.get(i[0].family) ?? 0) + 1)
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))

  // Decide the column's one family, which families may share it, and (for physical units) the display unit.
  let family = 'plain'
  let accepts: (f: string) => boolean = (f) => f === 'plain'
  let display: UnitDef | undefined
  let currency: string | undefined
  const chosenDef = override ? unitById(override) : undefined
  if (override === NO_UNIT) {
    accepts = (f) => f === 'plain' || f === 'percent' || isMoney(f)
  } else if (chosenDef) {
    display = chosenDef
    family = chosenDef.family
    accepts = (f) => f === 'plain' || f === family
  } else if (override === '%') {
    family = 'percent'
    accepts = (f) => f === 'plain' || f === 'percent'
  } else if (override && CURRENCY_CODES.includes(override)) {
    family = `currency:${override}`
    currency = override
    accepts = (f) => f === 'plain' || isMoney(f) // the user says what these amounts are; nothing is converted
  } else if (ranked.length) {
    const [top, n] = ranked[0]
    if (ranked.length === 1 && n < plain) {
      // Mostly bare numbers with a few unit-bearing ones: the bare ones are not assumed to share that unit.
      // Currency and percent signs are still read as plain numbers, as they always were.
      accepts = (f) => f === 'plain' || (f === top && (isMoney(top) || top === 'percent'))
    } else {
      family = top
      accepts = (f) => f === 'plain' || f === top
    }
  }

  // One reading per cell. A cell in a different unit/currency is left out, never merged.
  const chosen: (Interp | null)[] = []
  let conflicts = 0
  const written = new Map<string, number>()
  for (const i of interps) {
    if (!i) {
      chosen.push(null)
      continue
    }
    const pick = (family !== 'plain' && i.find((x) => x.family === family)) || i.find((x) => accepts(x.family)) || null
    chosen.push(pick)
    if (!pick && i.length) conflicts++
    // A composite duration ("2h 30m") votes for minutes: it is written in more than one unit.
    const w = pick && pick.family === family ? (pick.unit ?? (family === 'duration' ? 'min' : null)) : null
    if (w) written.set(w, (written.get(w) ?? 0) + 1)
  }

  const physical = family !== 'plain' && family !== 'percent' && !isMoney(family)
  if (physical && !display) {
    const order = (id: string) => UNITS.findIndex((d) => d.id === id)
    const top = [...written.entries()].sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0]))[0]
    display = (top && unitById(top[0])) || (family === 'duration' ? unitById('min') : UNITS.find((d) => d.family === family))
  }
  const factor = display?.factor ?? 1
  let converted = false
  const values = chosen.map((c) => {
    if (!c) return null
    if (display && c.family === display.family) {
      if (c.unit !== display.id) converted = true
      return clean(c.value / factor)
    }
    return c.value
  })
  const parsed = values.filter((v) => v !== null).length

  let unit: ColumnUnit | null = null
  const format: ValueFormat = { prefix: '', suffix: '' }
  if (display) {
    unit = { id: display.id, label: display.id, family: display.family, converted, override: chosenDef !== undefined }
    format.suffix = display.suffix
  } else if (isMoney(family)) {
    const code = currency ?? family.slice(9)
    unit = { id: code, label: code, family: `currency:${code}`, converted: false, override: currency !== undefined }
    format.prefix = SYMBOL_OF[code] ?? `${code} `
  } else if (family === 'percent') {
    unit = { id: '%', label: '%', family: 'percent', converted: false, override: override === '%' }
    format.suffix = '%'
  }
  return { values, unit, format, unparseable: present - parsed, conflicts, parsed, present }
}

/** Every unit a user can choose when overriding a column, grouped for display. */
export const UNIT_CHOICES: { group: string; options: { id: string; label: string }[] }[] = [
  { group: 'Duration', options: UNITS.filter((d) => d.family === 'duration').map((d) => ({ id: d.id, label: d.id })) },
  { group: 'Mass', options: UNITS.filter((d) => d.family === 'mass').map((d) => ({ id: d.id, label: d.id })) },
  { group: 'Length', options: UNITS.filter((d) => d.family === 'length').map((d) => ({ id: d.id, label: d.id })) },
  { group: 'Volume', options: UNITS.filter((d) => d.family === 'volume').map((d) => ({ id: d.id, label: d.id })) },
  { group: 'Data size', options: UNITS.filter((d) => d.family === 'data').map((d) => ({ id: d.id, label: d.id })) },
  { group: 'Temperature', options: UNITS.filter((d) => d.family.startsWith('temp:')).map((d) => ({ id: d.id, label: d.id })) },
  { group: 'Currency', options: CURRENCY_CODES.map((c) => ({ id: c, label: SYMBOL_OF[c] ? `${c} (${SYMBOL_OF[c]})` : c })) },
  { group: 'Other', options: [{ id: '%', label: 'Percent (%)' }] },
]

/** Is this a unit id the app knows? Used to validate saved overrides. */
export function isKnownUnit(id: string): boolean {
  return id === NO_UNIT || id === '%' || unitById(id) !== undefined || CURRENCY_CODES.includes(id)
}
