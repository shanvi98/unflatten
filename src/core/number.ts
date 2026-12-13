const MISSING = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', 'nil', '-', '--', '—', '?', '#n/a', 'undefined'])

export function isMissing(s: string | null | undefined): boolean {
  return s == null || MISSING.has(s.trim().toLowerCase())
}

/** Currency symbols and codes we recognise → ISO-style code. A bare "$" is read as USD. */
export const CURRENCY_SYMBOLS: Record<string, string> = { $: 'USD', '₹': 'INR', '€': 'EUR', '£': 'GBP', '¥': 'JPY', Rs: 'INR', 'Rs.': 'INR' }
export const CURRENCY_CODES = ['USD', 'INR', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'NZD', 'SGD', 'HKD']
const CODE_ALT = CURRENCY_CODES.join('|')

const CURRENCY = new RegExp(
  `^[\\s]*([-−(]?)\\s*([$₹€£¥]|Rs\\.?|${CODE_ALT})?\\s*([-−]?)\\s*([\\d.,]+)\\s*(%|[kKmMbB])?\\s*(\\)?)\\s*$`,
)

export interface ParsedNumber {
  value: number
  prefix: string
  suffix: string
  /** ISO-style currency code when a currency symbol or code was written. */
  currency?: string
  /** The magnitude letter that was applied (k, m or b), if any. */
  magnitude?: string
  /** Value before any magnitude multiplier (sign applied). */
  unscaled?: number
}

/** Validate and read the digits part of a number ("1,234.5", "12,34,567"). Leading zeros stay text. */
export function readDigits(digits: string): number | null {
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
  const v = Number(body)
  return Number.isFinite(v) ? v : null
}

/** Parse a human-written number. Returns null when the string is not unambiguously numeric. */
export function parseNumber(input: string): ParsedNumber | null {
  const m = CURRENCY.exec(input)
  if (!m) return null
  const [, lead, cur, mid, digits, suffixRaw, close] = m
  const read = readDigits(digits)
  if (read === null) return null
  let value = read
  const negative = lead === '-' || lead === '−' || mid === '-' || mid === '−' || (lead === '(' && close === ')')
  if (lead === '(' && close !== ')') return null
  if (close === ')' && lead !== '(') return null
  const suffix = suffixRaw ?? ''
  const mult: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 }
  let outSuffix = ''
  let magnitude: string | undefined
  if (suffix === '%') outSuffix = '%'
  else if (suffix) {
    value *= mult[suffix.toLowerCase()]
    magnitude = suffix
  }
  const unscaled = negative ? -read : read
  if (negative) value = -value
  const currency = cur ? (CURRENCY_SYMBOLS[cur] ?? cur) : undefined
  return { value, prefix: cur && /[$₹€£¥]/.test(cur) ? cur : '', suffix: outSuffix, currency, magnitude, unscaled }
}
