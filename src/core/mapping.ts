import type { ColorScale, ColumnProfile, Mapping, Table } from './types'
import { profileTable } from './profile'
import { recommendColorScale } from './colorscale'

export const DEFAULT_MAPPING: Mapping = {
  label: null,
  height: { column: null, aggregation: 'sum', scale: 'linear' },
  color: null,
  colorScale: 'linear',
  district: null,
  aggregateBy: null,
  negatives: 'absolute',
  missing: 'plot',
  link: { source: null, target: null, weight: null },
}

export interface Recommendation {
  mapping: Mapping
  /** One short, factual sentence per choice (based only on profiling). */
  reasons: string[]
}

/** Recommended ramp scale for a column; dates and non-numeric columns stay linear. */
export function recommendScaleFor(table: Table, name: string | null): { scale: ColorScale; reason: string } {
  const col = table.columns.find((c) => c.name === name)
  if (!col || col.type !== 'number') return { scale: 'linear', reason: '' }
  return recommendColorScale(col.nums.filter((v): v is number => v !== null))
}

/** Deterministic, profile-only recommendation. Never infers domain meaning from names. */
export function recommendMapping(table: Table): Recommendation {
  const profiles = profileTable(table.columns)
  const n = table.rowCount
  const reasons: string[] = []
  const mapping: Mapping = structuredClone(DEFAULT_MAPPING)

  // Label: the most name-like column (text/category that is nearly unique).
  const labelCand = profiles
    .filter((p) => (p.type === 'text' || p.type === 'category') && p.count > 0)
    .map((p) => ({ p, uniq: p.distinct / Math.max(p.count, 1) }))
    .sort((a, b) => b.uniq - a.uniq || a.p.name.localeCompare(b.p.name))
  const bestLabel = labelCand.find((c) => c.uniq >= 0.9) ?? null
  if (bestLabel) {
    mapping.label = bestLabel.p.name
    reasons.push(`Label “${bestLabel.p.name}”: ${Math.round(bestLabel.uniq * 100)}% of its values are unique.`)
  } else {
    reasons.push('No column has mostly unique text, so buildings are labelled “Row N”.')
  }

  // Height: a numeric column that is not a row counter; prefer complete, nonnegative, varied.
  const numeric = profiles.filter((p) => p.type === 'number' && p.count > 0 && !p.sequential && p.distinct > 1)
  const scoreHeight = (p: ColumnProfile) =>
    (1 - p.missing / n) * 2 + (p.negatives === 0 ? 1.5 : 0) + Math.min(p.distinct / n, 1) + (p.min! >= 0 ? 0.5 : 0)
  const heightCand = [...numeric].sort((a, b) => scoreHeight(b) - scoreHeight(a) || a.name.localeCompare(b.name))
  const bestHeight = heightCand[0]
  if (bestHeight) {
    mapping.height.column = bestHeight.name
    reasons.push(
      `Height “${bestHeight.name}”: numeric, ${bestHeight.missing === 0 ? 'no missing values' : `${bestHeight.missing} missing`}${bestHeight.negatives ? `, ${bestHeight.negatives} negative` : ', nonnegative'}.`,
    )
  } else {
    reasons.push('No varied numeric column was found, so height is left uniform.')
  }

  // Links are never recommended: relationships are drawn only when the user supplies them.

  // Categories: low-cardinality columns (2–12 distinct), in column order, excluding the label.
  const cats = profiles.filter(
    (p) => p.type === 'category' && p.name !== mapping.label && p.distinct >= 2 && p.distinct <= 12,
  )
  if (cats[0]) {
    mapping.district = cats[0].name
    reasons.push(`Districts “${cats[0].name}”: ${cats[0].distinct} distinct groups.`)
  }
  if (cats[1] && cats[1].distinct <= 8) {
    mapping.color = cats[1].name
    reasons.push(`Color “${cats[1].name}”: ${cats[1].distinct} categories.`)
  } else {
    const other = heightCand.find((p) => p.name !== mapping.height.column)
    if (other) {
      mapping.color = other.name
      const rec = recommendScaleFor(table, other.name)
      mapping.colorScale = rec.scale
      reasons.push(`Color “${other.name}”: a second numeric column, shown as a gradient.`)
      if (rec.scale !== 'linear') reasons.push(`Color scale ${rec.scale === 'log' ? 'logarithmic' : 'quantile'}: ${rec.reason}.`)
    } else if (cats[0] && cats[0].distinct <= 8) {
      mapping.color = cats[0].name
      reasons.push(`Color “${cats[0].name}” (same as districts).`)
    }
  }
  return { mapping, reasons }
}

/** Drop mapping references to columns that no longer exist / changed to an unusable type. */
export function sanitizeMapping(table: Table, m: Mapping): Mapping {
  const has = (name: string | null, types?: string[]) => {
    if (!name) return null
    const c = table.columns.find((x) => x.name === name)
    return c && (!types || types.includes(c.type)) ? name : null
  }
  return {
    ...m,
    label: has(m.label),
    height: { ...m.height, column: has(m.height.column, ['number']) },
    color: has(m.color, ['number', 'date', 'category']),
    colorScale: m.colorScale === 'log' || m.colorScale === 'quantile' ? m.colorScale : 'linear',
    district: has(m.district, ['category', 'text', 'date', 'number']),
    aggregateBy: has(m.aggregateBy),
    // Each end is kept if it exists; the model draws links only when both are set.
    link: { source: has(m.link?.source ?? null), target: has(m.link?.target ?? null), weight: has(m.link?.weight ?? null, ['number']) },
  }
}
