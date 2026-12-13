import type { ColorScale, Column, ColumnProfile, Mapping, Table } from './types'
import { formatNumber } from './format'
import { nameHints, type NameHints } from './hints'
import { applyPrimary, detectMultiValue } from './multivalue'
import { profileTable } from './profile'
import { recommendColorScale } from './colorscale'

export const DEFAULT_MAPPING: Mapping = {
  label: null,
  height: { column: null, aggregation: 'sum', scale: 'linear' },
  color: null,
  colorScale: 'linear',
  district: null,
  primary: [],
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

const MAX_DISTRICTS = 20
const MAX_COLOR_CATEGORIES = 8
const quote = (n: string) => `“${n}”`
const list = (xs: string[]) => (xs.length <= 4 ? xs : [...xs.slice(0, 4), `${xs.length - 4} more`]).join(', ')
const pct = (x: number) => `${Math.round(x * 100)}%`

/** (max − min) relative to the larger magnitude: ~0 for a near-constant column, ≥1 for one that varies a lot. */
function spreadOf(p: ColumnProfile): number {
  const top = Math.max(Math.abs(p.max ?? 0), Math.abs(p.min ?? 0))
  return top === 0 ? 0 : ((p.max ?? 0) - (p.min ?? 0)) / top
}

/** Why a numeric column should not be a default height, or null if it can be. Shape first; names only confirm. */
function numericExclusion(p: ColumnProfile, h: NameHints): 'identifier' | 'calendar year' | 'rank' | null {
  if (p.type !== 'number') return null
  if (p.sequential || h.id || (h.idWeak && p.integers && p.distinct === p.count && p.count > 2)) return 'identifier'
  if (h.rank && p.integers) return 'rank'
  const calendar = p.integers && p.min! >= 1000 && p.max! <= 2200 && (spreadOf(p) < 0.5 || h.year)
  if (calendar && !(h.measure && !h.year)) return 'calendar year'
  return null
}

interface GroupStats {
  name: string
  k: number
  count: number
  share: number
  entropy: number
  score: number
  multi: boolean
}

/** Deterministic recommendation from column shape, with names only as a weak generic tie-breaker. */
export function recommendMapping(table: Table): Recommendation {
  const profiles = profileTable(table.columns)
  const n = Math.max(table.rowCount, 1)
  const reasons: string[] = []
  const mapping: Mapping = structuredClone(DEFAULT_MAPPING)
  const hints = table.columns.map((c) => nameHints(c.name))
  const multi = table.columns.map((c) => detectMultiValue(c))
  const hint = (name: string) => hints[table.columns.findIndex((c) => c.name === name)]

  // Label: short, mostly-unique text that is not a list, link or long prose.
  const labelCand = table.columns
    .filter((c) => (c.type === 'text' || c.type === 'category') && profiles[c.index].count > 0 && !multi[c.index])
    .map((c) => {
      const p = profiles[c.index]
      const vals = c.strs.filter((s): s is string => s !== null)
      const avg = vals.reduce((s, v) => s + v.length, 0) / vals.length
      const url = vals.filter((v) => /^(https?:\/\/|www\.)/i.test(v)).length / vals.length > 0.5
      const uniq = p.distinct / Math.max(p.count, 1)
      const h = hints[c.index]
      const score = uniq + (h.label ? 1 : 0) - (avg > 100 ? 2 : avg > 60 ? 1 : 0) - (url ? 3 : 0) - (h.id ? 1 : 0)
      return { c, p, uniq, h, avg, score, ok: !url && (uniq >= 0.9 || (h.label && uniq >= 0.6)) }
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.score - a.score || a.c.index - b.c.index)
  const bestLabel = labelCand[0]
  if (bestLabel) {
    mapping.label = bestLabel.c.name
    reasons.push(
      `Label ${quote(bestLabel.c.name)}: ${pct(bestLabel.uniq)} of its values are unique${bestLabel.avg <= 60 ? ' and short' : ''}${bestLabel.h.label ? '; the name reads like a label' : ''}.`,
    )
  } else {
    reasons.push('No column has mostly unique short text, so buildings are labelled “Row N”.')
  }
  const skippedLabels = table.columns
    .filter((c) => c.name !== mapping.label && ((c.type === 'text' || c.type === 'category') && profiles[c.index].distinct / Math.max(profiles[c.index].count, 1) >= 0.6))
    .map((c) => `${quote(c.name)} (${multi[c.index] ? 'lists of several values' : 'unique but long or link-like'})`)
  if (skippedLabels.length && bestLabel) reasons.push(`Not used as label: ${list(skippedLabels)}.`)

  // Height: a measure that actually varies. Skip identifiers, calendar years, ranks and near-constant columns.
  const numeric = table.columns.filter((c) => c.type === 'number' && profiles[c.index].count > 0 && profiles[c.index].distinct > 1)
  const excluded: string[] = []
  const usable = numeric.filter((c) => {
    const why = numericExclusion(profiles[c.index], hints[c.index])
    if (why) excluded.push(`${quote(c.name)} (${why})`)
    return !why
  })
  const varied = usable.filter((c) => profiles[c.index].distinct >= 3 && spreadOf(profiles[c.index]) >= 0.5)
  const narrow = usable.filter((c) => !varied.includes(c))
  const scoreHeight = (c: Column) => {
    const p = profiles[c.index]
    const h = hints[c.index]
    return (1 - p.missing / n) * 2 + (p.negatives === 0 ? 1.5 : 0) + Math.min(p.distinct / n, 1) + (p.min! >= 0 ? 0.5 : 0) + (h.measure ? 1.5 : 0) - (h.bounded ? 1 : 0)
  }
  const byHeight = (a: Column, b: Column) => scoreHeight(b) - scoreHeight(a) || a.index - b.index
  const heightCand = (varied.length ? varied : narrow).sort(byHeight)
  const bestHeight = heightCand[0]
  if (bestHeight) {
    const p = profiles[bestHeight.index]
    mapping.height.column = bestHeight.name
    reasons.push(
      `Height ${quote(bestHeight.name)}: numeric, ${p.missing === 0 ? 'no missing values' : `${p.missing} missing`}${p.negatives ? `, ${p.negatives} negative` : ', nonnegative'}, ${varied.length ? `varies from ${formatNumber(p.min!, bestHeight.format, 'compact')} to ${formatNumber(p.max!, bestHeight.format, 'compact')}` : 'but its values barely vary, so buildings will look alike'}${hints[bestHeight.index].measure ? '; the name reads like a measure' : ''}.`,
    )
  } else {
    reasons.push('No varied numeric measure was found, so height is left uniform.')
  }
  const narrowSkipped = varied.length ? narrow.filter((c) => c.name !== mapping.height.column).map((c) => `${quote(c.name)} (narrow range)`) : []
  const notHeight = [...excluded, ...narrowSkipped]
  if (notHeight.length) reasons.push(`Not used as height: ${list(notHeight)}.`)

  // Districts and color from categorical columns, judged by cardinality and how evenly values spread.
  const multiNames = table.columns.filter((c) => multi[c.index] && c.name !== mapping.label).map((c) => c.name)
  const eff = applyPrimary(table, multiNames)
  const effProfiles = profileTable(eff.columns)
  const groups: GroupStats[] = []
  for (const c of eff.columns) {
    if (c.type !== 'category' && c.type !== 'text') continue
    const h = hints[c.index]
    if (c.name === mapping.label || h.id) continue
    const m = effProfiles[c.index].count
    const counts = new Map<string, number>()
    for (const s of c.strs) if (s !== null) counts.set(s, (counts.get(s) ?? 0) + 1)
    const k = counts.size
    if (k < 2 || k > MAX_DISTRICTS || k / m > 0.5 || m < n * 0.5) continue
    const top = Math.max(...counts.values())
    if (top / m > 0.9) continue
    const entropy = -[...counts.values()].reduce((s, v) => s + (v / m) * Math.log(v / m), 0) / Math.log(k)
    const card = k >= 3 && k <= 10 ? 1 : k === 2 ? 0.6 : 0.4
    const isMulti = multiNames.includes(c.name)
    const score = 2 * entropy + card + (h.group ? 1 : 0) + Math.min(m / k / 5, 1) * 0.5 - (1 - m / n) - (isMulti ? 0.2 : 0)
    groups.push({ name: c.name, k, count: m, share: top / m, entropy, score, multi: isMulti })
  }
  groups.sort((a, b) => b.score - a.score || table.columns.findIndex((c) => c.name === a.name) - table.columns.findIndex((c) => c.name === b.name))
  const usedMulti = new Set<string>()
  const groupWhy = (g: GroupStats) => {
    const first = table.columns.find((c) => c.name === g.name)!
    const sample = first.strs.find((s) => s && multi[first.index] && s.includes(multi[first.index]!.delimiter))
    const e = sample ? eff.columns[first.index].strs[first.strs.indexOf(sample)] : null
    return `${g.k} groups, largest holds ${pct(g.share)}${g.multi ? `; each cell lists several values, so the first is used${sample ? ` (${quote(sample)} → ${quote(e ?? '')})` : ''}` : ''}${hint(g.name).group ? '; the name reads like a grouping' : ''}`
  }
  const district = groups[0]
  if (district) {
    mapping.district = district.name
    if (district.multi) usedMulti.add(district.name)
    reasons.push(`Districts ${quote(district.name)}: ${groupWhy(district)}.`)
  } else {
    reasons.push('Districts: no categorical column has a useful number of balanced groups, so none is set.')
  }

  const cat2 = groups.find((g) => g !== district && g.k <= MAX_COLOR_CATEGORIES)
  const colorNums = numeric
    .filter((c) => c.name !== mapping.height.column && !numericExclusion(profiles[c.index], hints[c.index]))
    .sort((a, b) => {
      const s = (c: Column) => {
        const p = profiles[c.index]
        return (1 - p.missing / n) * 2 + Math.min(p.distinct / n, 1) + (hints[c.index].bounded ? 1 : 0) + (spreadOf(p) >= 0.5 ? 0.5 : 0)
      }
      return s(b) - s(a) || a.index - b.index
    })
  if (cat2) {
    mapping.color = cat2.name
    if (cat2.multi) usedMulti.add(cat2.name)
    reasons.push(`Color ${quote(cat2.name)}: ${groupWhy(cat2)}.`)
  } else if (colorNums[0]) {
    const c = colorNums[0]
    const rec = recommendScaleFor(table, c.name)
    mapping.color = c.name
    mapping.colorScale = rec.scale
    reasons.push(`Color ${quote(c.name)}: a second numeric column, shown as a gradient.`)
    if (rec.scale !== 'linear') reasons.push(`Color scale ${rec.scale === 'log' ? 'logarithmic' : 'quantile'}: ${rec.reason}.`)
  } else {
    const timeLike = table.columns.find((c) => c.type === 'date') ?? numeric.find((c) => numericExclusion(profiles[c.index], hints[c.index]) === 'calendar year')
    if (timeLike) {
      mapping.color = timeLike.name
      reasons.push(`Color ${quote(timeLike.name)}: a gradient over time (not used as height).`)
    } else if (district && district.k <= MAX_COLOR_CATEGORIES) {
      mapping.color = district.name
      reasons.push(`Color ${quote(district.name)} (same as districts).`)
    }
  }
  mapping.primary = [...usedMulti]
  // Links are never recommended: relationships are drawn only when the user supplies them.
  return { mapping, reasons }
}

/** Drop mapping references to columns that no longer exist / changed to an unusable type. */
export function sanitizeMapping(table: Table, m: Mapping): Mapping {
  const eff = applyPrimary(table, m.primary)
  const has = (name: string | null, types?: string[]) => {
    if (!name) return null
    const c = eff.columns.find((x) => x.name === name)
    return c && (!types || types.includes(c.type)) ? name : null
  }
  return {
    ...m,
    label: has(m.label),
    height: { ...m.height, column: has(m.height.column, ['number']) },
    color: has(m.color, ['number', 'date', 'category']),
    colorScale: m.colorScale === 'log' || m.colorScale === 'quantile' ? m.colorScale : 'linear',
    district: has(m.district, ['category', 'text', 'date', 'number']),
    primary: (m.primary ?? []).filter((n) => table.columns.some((c) => c.name === n && detectMultiValue(c))),
    aggregateBy: has(m.aggregateBy),
    // Each end is kept if it exists; the model draws links only when both are set.
    link: { source: has(m.link?.source ?? null), target: has(m.link?.target ?? null), weight: has(m.link?.weight ?? null, ['number']) },
  }
}
