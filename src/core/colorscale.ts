import type { ColorScale } from './types'

/** Where a value falls on the color ramp, plus what the legend needs to describe that honestly. */
export interface ColorScaler {
  /** The scale actually applied. */
  scale: ColorScale
  /** Position on the ramp, 0..1. Monotone in the value, so order is always preserved. */
  t: (v: number) => number
  /** Labelled positions along the ramp (interior only; the ends are the min and max). */
  ticks: { t: number; value: number }[]
  /** One plain-language sentence for the legend. */
  note: string
}

export const COLOR_SCALE_LABELS: Record<ColorScale, string> = {
  linear: 'Linear',
  log: 'Logarithmic',
  quantile: 'Quantile',
}

const log10 = Math.log10

/** Sign-preserving log: ≈ linear near zero, logarithmic far from it. Defined for 0 and negatives. */
function symlog(v: number, c: number): number {
  return Math.sign(v) * log10(1 + Math.abs(v) / c)
}

/** Evenly thin a list to at most `n` entries. */
function thin<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))])
}

function interior<T extends { t: number }>(ticks: T[]): T[] {
  return ticks.filter((k) => k.t > 0.08 && k.t < 0.92)
}

/** Build a scaler for the finite numbers in `values`. Missing values must be removed by the caller. */
export function makeColorScaler(values: number[], scale: ColorScale): ColorScaler {
  const vals = values.filter(Number.isFinite)
  const min = vals.length ? Math.min(...vals) : 0
  const max = vals.length ? Math.max(...vals) : 1
  const flat = max === min
  const linear = (): ColorScaler => ({
    scale: 'linear',
    t: (v) => (flat ? 0.5 : (v - min) / (max - min)),
    ticks: [],
    note: 'Evenly spaced: equal color steps are equal differences in value.',
  })

  if (scale === 'linear' || flat) return linear()

  if (scale === 'log') {
    const pure = min > 0
    let f: (v: number) => number
    let note: string
    let kMin = -6
    if (pure) {
      f = log10
      note = 'Logarithmic: each color step is a constant multiple of the value (×10 steps apart are marked).'
    } else {
      let c = Infinity
      for (const v of vals) if (v !== 0 && Math.abs(v) < c) c = Math.abs(v)
      if (!Number.isFinite(c)) c = 1
      f = (v) => symlog(v, c)
      kMin = Math.ceil(log10(c)) // below the knee the scale is linear, so powers of ten there mean nothing
      note = `Logarithmic, symmetric around zero (this column has ${min < 0 ? 'negative and ' : ''}zero values, which a plain log cannot show): near zero it is nearly linear, farther out each step is a ×10 change in magnitude.`
    }
    const lo = f(min)
    const hi = f(max)
    const t = (v: number) => (f(v) - lo) / (hi - lo)
    const cands: number[] = []
    for (let k = Math.floor(log10(Math.max(Math.abs(min), Math.abs(max)))); k >= kMin; k--) {
      for (const s of pure ? [1] : [1, -1]) {
        const v = s * 10 ** k
        if (v > min && v < max) cands.push(v)
      }
    }
    const ticks = thin(interior(cands.map((value) => ({ value, t: t(value) }))).sort((a, b) => a.t - b.t), 3)
    if (!pure && min < 0 && max > 0) ticks.push({ value: 0, t: t(0) }) // zero is always worth marking
    ticks.sort((a, b) => a.t - b.t)
    return { scale: 'log', t, ticks, note }
  }

  // Quantile: rank-based, so every color step holds about the same number of buildings.
  const sorted = [...vals].sort((a, b) => a - b)
  const n = sorted.length
  const lower = (v: number, strict: boolean) => {
    let a = 0
    let b = n
    while (a < b) {
      const m = (a + b) >> 1
      if (strict ? sorted[m] < v : sorted[m] <= v) a = m + 1
      else b = m
    }
    return a
  }
  // Mid-rank: tied values share one color instead of being split arbitrarily.
  const t = (v: number) => (n < 2 ? 0.5 : (lower(v, true) + lower(v, false) - 1) / 2 / (n - 1))
  const ticks: { t: number; value: number }[] = []
  for (const q of [0.25, 0.5, 0.75]) {
    const value = sorted[Math.round(q * (n - 1))]
    if (!ticks.some((k) => k.value === value)) ticks.push({ value, t: t(value) })
  }
  return {
    scale: 'quantile',
    t,
    ticks: interior(ticks),
    note: 'Quantile: colors are assigned by rank, so each color step holds about the same number of buildings. Color distance does not show how far apart values are.',
  }
}

function skewness(xs: number[]): number {
  const n = xs.length
  const mean = xs.reduce((s, v) => s + v, 0) / n
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / n)
  return sd === 0 ? 0 : xs.reduce((s, v) => s + ((v - mean) / sd) ** 3, 0) / n
}

/**
 * Pick a scale from the distribution's shape alone (never the column name).
 * Linear when values spread across the range; otherwise log if the log of the values is roughly
 * symmetric (multiplicative spread, like populations), else quantile (spikes, many ties, odd shapes).
 */
export function recommendColorScale(values: number[]): { scale: ColorScale; reason: string } {
  const vals = values.filter(Number.isFinite).sort((a, b) => a - b)
  const n = vals.length
  const min = vals[0]
  const max = vals[n - 1]
  if (n < 8 || new Set(vals).size < 4 || max === min) return { scale: 'linear', reason: 'too few distinct values to need a transform' }
  const p90 = vals[Math.floor(0.9 * (n - 1))]
  const share = (p90 - min) / (max - min)
  const mid = (vals[(n - 1) >> 1] - min) / (max - min)
  if (share >= 0.3 && mid >= 0.1) return { scale: 'linear', reason: 'values are spread across the whole range' }
  const squeezed =
    share < 0.3
      ? `90% of values sit in the lowest ${Math.max(1, Math.round(share * 100))}% of the range`
      : `half of the values sit in the lowest ${Math.max(1, Math.round(mid * 100))}% of the range`
  const squeezedFull = `${squeezed}, so a linear ramp would look almost uniform`
  const c = vals.reduce((m, v) => (v !== 0 && Math.abs(v) < m ? Math.abs(v) : m), Infinity)
  const logged = vals.map((v) => (min > 0 ? log10(v) : symlog(v, Number.isFinite(c) ? c : 1)))
  if (Math.abs(skewness(logged)) <= 1) return { scale: 'log', reason: `${squeezedFull}; the spread is multiplicative, which a logarithmic scale evens out` }
  return { scale: 'quantile', reason: `${squeezedFull}; the shape is uneven, so colors are assigned by rank` }
}
