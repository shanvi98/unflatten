import { columnByName } from './infer'
import { formatDate, formatNumber, niceTicks } from './format'
import { applyPrimary } from './multivalue'
import { sampleIndices } from './rng'
import { makeColorScaler, type ColorScaler } from './colorscale'
import {
  LIMITS,
  type Aggregation,
  type Building,
  type CityModel,
  type Column,
  type District,
  type LegendEntry,
  type Mapping,
  type Notice,
  type Table,
} from './types'

export const SEQUENTIAL_STOPS = ['#efe3c8', '#e2a65a', '#c4552f', '#7d2a2e', '#2b1a2e']
export const CATEGORY_COLORS = ['#c4552f', '#2f7478', '#d6a03c', '#5b4e92', '#7c9b45', '#b84b78', '#3f5f8a']
export const OTHER_COLOR = '#a89f90'
export const MISSING_COLOR = '#cdc6b8'
export const NEUTRAL_COLOR = '#d8cdb8'
export const CATEGORY_SYMBOLS = ['●', '■', '▲', '◆', '★', '✚', '⬢']
export const OTHER_SYMBOL = '○'
export const MISSING_SYMBOL = '·'
export const MAX_CATEGORIES = CATEGORY_COLORS.length

/** Brighter equivalents for dark scenes (data center, galaxy): low = dim, high = bright. */
export const DARK_STOPS = ['#34417a', '#4f7fcf', '#7fc8e6', '#d6f0c4', '#fff1a8']
export const DARK_CATEGORY_COLORS = ['#ff8a5c', '#4fd1c5', '#ffd166', '#a99bff', '#a8d86a', '#ff7eb3', '#6ea8ff']
const DARK_OTHER = '#b9b4c9'
const DARK_MISSING = '#8a8fa6'
const DARK_NEUTRAL = '#8fa3c8'

export interface ModelOptions {
  /** Use the bright palette meant for dark backgrounds. */
  dark?: boolean
}
const MAX_LINKS = 300

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Piecewise-linear sequential ramp, t ∈ [0,1]. */
export function rampColor(t: number, stops = SEQUENTIAL_STOPS): string {
  const c = Math.min(1, Math.max(0, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(c))
  const f = c - i
  const a = hexToRgb(stops[i])
  const b = hexToRgb(stops[i + 1])
  const ch = a.map((v, k) => Math.round(v + (b[k] - v) * f))
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('')
}

export function aggregate(values: number[], how: Aggregation, rowCount: number): number | null {
  if (how === 'count') return rowCount
  if (values.length === 0) return null // never invent zero for all-missing groups
  switch (how) {
    case 'sum':
      return values.reduce((s, v) => s + v, 0)
    case 'mean':
      return values.reduce((s, v) => s + v, 0) / values.length
    case 'min':
      return Math.min(...values)
    case 'max':
      return Math.max(...values)
    case 'median': {
      const s = [...values].sort((a, b) => a - b)
      const m = s.length >> 1
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
    }
  }
}

function mode(values: string[]): string | null {
  if (!values.length) return null
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
}

const MISSING_KEY = '(missing)'

function cellKey(col: Column | null, row: number): string {
  if (!col) return ''
  if (col.type === 'number') {
    const v = col.nums[row]
    return v === null ? MISSING_KEY : formatNumber(v, col.format)
  }
  if (col.type === 'date') {
    const v = col.nums[row]
    return v === null ? MISSING_KEY : formatDate(v)
  }
  return col.strs[row] ?? MISSING_KEY
}

interface Unit {
  rows: number[]
  label: string
  value: number | null
  districtKey: string
  colorRaw: string | number | null
}

/** Build the renderer-independent city model from a typed table and a mapping. */
export function buildCityModel(source: Table, mapping: Mapping, options: ModelOptions = {}): CityModel {
  const table = applyPrimary(source, mapping.primary)
  const dark = options.dark === true
  const STOPS = dark ? DARK_STOPS : SEQUENTIAL_STOPS
  const PALETTE = dark ? DARK_CATEGORY_COLORS : CATEGORY_COLORS
  const OTHER = dark ? DARK_OTHER : OTHER_COLOR
  const MISSING = dark ? DARK_MISSING : MISSING_COLOR
  const NEUTRAL = dark ? DARK_NEUTRAL : NEUTRAL_COLOR
  const notices: Notice[] = []
  const explanations: string[] = []
  const labelCol = columnByName(table, mapping.label)
  const heightCol = columnByName(table, mapping.height.column)
  const colorCol = columnByName(table, mapping.color)
  const districtCol = columnByName(table, mapping.district)
  const aggCol = columnByName(table, mapping.aggregateBy)
  const aggregated = aggCol !== null
  const aggMode: Aggregation = aggregated ? (heightCol ? mapping.height.aggregation : 'count') : 'sum'

  // 1. Units: one per record, or one per distinct aggregateBy value.
  let units: Unit[] = []
  let sampled = false
  const colorNumeric = colorCol && (colorCol.type === 'number' || colorCol.type === 'date')

  const colorOf = (rows: number[]): string | number | null => {
    if (!colorCol) return null
    if (colorNumeric) {
      const vals = rows.map((r) => colorCol.nums[r]).filter((v): v is number => v !== null)
      return aggregate(vals, 'mean', rows.length)
    }
    return mode(rows.map((r) => colorCol.strs[r]).filter((v): v is string => v !== null))
  }

  if (aggregated) {
    const groups = new Map<string, number[]>()
    for (let r = 0; r < table.rowCount; r++) {
      const k = cellKey(aggCol, r)
      const g = groups.get(k)
      if (g) g.push(r)
      else groups.set(k, [r])
    }
    for (const [key, rows] of groups) {
      const vals = heightCol ? rows.map((r) => heightCol.nums[r]).filter((v): v is number => v !== null) : []
      units.push({
        rows,
        label: key,
        value: aggregate(vals, aggMode, rows.length),
        districtKey: districtCol ? (mode(rows.map((r) => cellKey(districtCol, r))) ?? MISSING_KEY) : '',
        colorRaw: colorOf(rows),
      })
    }
    notices.push({
      level: 'info',
      code: 'aggregated',
      message: `${table.rowCount.toLocaleString()} rows are grouped into ${units.length.toLocaleString()} buildings by “${aggCol.name}”. Each building is a ${aggMode === 'count' ? 'row count' : aggMode} over its group.`,
    })
  } else {
    let idx = Array.from({ length: table.rowCount }, (_, i) => i)
    if (idx.length > LIMITS.maxObjects) {
      idx = sampleIndices(idx.length, LIMITS.maxObjects)
      sampled = true
      notices.push({
        level: 'warn',
        code: 'sampled',
        message: `Showing a deterministic random sample of ${LIMITS.maxObjects.toLocaleString()} of ${table.rowCount.toLocaleString()} rows. The city does not represent every row — choose “Group into buildings by…” to aggregate all rows instead.`,
      })
    }
    units = idx.map((r) => ({
      rows: [r],
      label: labelCol ? cellKey(labelCol, r) : `Row ${r + 1}`,
      value: heightCol ? heightCol.nums[r] : null,
      districtKey: districtCol ? cellKey(districtCol, r) : '',
      colorRaw: colorOf([r]),
    }))
  }
  if (aggregated && units.length > LIMITS.maxObjects) {
    const keep = sampleIndices(units.length, LIMITS.maxObjects)
    notices.push({
      level: 'warn',
      code: 'sampled',
      message: `“${aggCol!.name}” has ${units.length.toLocaleString()} distinct values; showing a deterministic random sample of ${LIMITS.maxObjects.toLocaleString()} groups. Pick a column with fewer distinct values to include everything.`,
    })
    units = keep.map((i) => units[i])
    sampled = true
  }

  // 2. Negative / missing handling on the height metric.
  const hasHeight = heightCol !== null || aggregated
  let excludedNeg = 0
  let hiddenMissing = 0
  let plotMissing = 0
  let negShown = 0
  if (hasHeight) {
    units = units.filter((u) => {
      if (u.value !== null && u.value < 0 && mapping.negatives === 'exclude') {
        excludedNeg++
        return false
      }
      if (u.value === null && mapping.missing === 'hide') {
        hiddenMissing++
        return false
      }
      return true
    })
    for (const u of units) {
      if (u.value === null) plotMissing++
      else if (u.value < 0) negShown++
    }
  }
  if (excludedNeg)
    notices.push({ level: 'warn', code: 'excluded-negative', message: `${excludedNeg.toLocaleString()} record${excludedNeg > 1 ? 's with negative' : ' with a negative'} height value ${excludedNeg > 1 ? 'are' : 'is'} excluded from the city (setting: exclude negatives).` })
  if (hiddenMissing)
    notices.push({ level: 'info', code: 'missing-height', message: `${hiddenMissing.toLocaleString()} record${hiddenMissing > 1 ? 's' : ''} with no height value ${hiddenMissing > 1 ? 'are' : 'is'} hidden (setting: hide missing).` })
  if (plotMissing)
    notices.push({ level: 'info', code: 'missing-height', message: `${plotMissing.toLocaleString()} record${plotMissing > 1 ? 's have' : ' has'} no height value and ${plotMissing > 1 ? 'appear' : 'appears'} as flat hatched plots. They are not treated as zero.` })

  // 3. Color assignment.
  const colorEntries: LegendEntry[] = []
  let colorKind: 'none' | 'numeric' | 'category' = 'none'
  let cMin: number | undefined
  let cMax: number | undefined
  let colorMissing = 0
  let scaler: ColorScaler | undefined
  const colorOfUnit = new Map<number, { color: string; key: string; symbol: string }>()

  if (colorCol && colorNumeric) {
    colorKind = 'numeric'
    const vals = units.map((u) => u.colorRaw).filter((v): v is number => typeof v === 'number')
    cMin = vals.length ? Math.min(...vals) : 0
    cMax = vals.length ? Math.max(...vals) : 1
    scaler = makeColorScaler(vals, colorCol.type === 'date' ? 'linear' : mapping.colorScale ?? 'linear')
    units.forEach((u, i) => {
      if (typeof u.colorRaw !== 'number') {
        colorMissing++
        colorOfUnit.set(i, { color: MISSING, key: 'no value', symbol: MISSING_SYMBOL })
      } else {
        colorOfUnit.set(i, { color: rampColor(scaler!.t(u.colorRaw), STOPS), key: '', symbol: '' })
      }
    })
  } else if (colorCol) {
    colorKind = 'category'
    const counts = new Map<string, number>()
    for (const u of units) if (typeof u.colorRaw === 'string') counts.set(u.colorRaw, (counts.get(u.colorRaw) ?? 0) + 1)
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    const needsOther = ranked.length > MAX_CATEGORIES + 0
    const kept = needsOther ? ranked.slice(0, MAX_CATEGORIES - 1) : ranked
    const keptMap = new Map(kept.map(([k], i) => [k, i]))
    kept.forEach(([k, c], i) => colorEntries.push({ label: k, color: PALETTE[i], symbol: CATEGORY_SYMBOLS[i], count: c }))
    if (needsOther) {
      const otherCount = ranked.slice(MAX_CATEGORIES - 1).reduce((s, [, c]) => s + c, 0)
      colorEntries.push({ label: `Other (${ranked.length - kept.length} values)`, color: OTHER, symbol: OTHER_SYMBOL, count: otherCount })
      notices.push({
        level: 'info',
        code: 'other-bucket',
        message: `“${colorCol.name}” has ${ranked.length} distinct values; the ${kept.length} most common get their own color and the rest share “Other”.`,
      })
    }
    const otherLabel = colorEntries.find((e) => e.symbol === OTHER_SYMBOL)?.label
    units.forEach((u, i) => {
      if (typeof u.colorRaw !== 'string') {
        colorMissing++
        colorOfUnit.set(i, { color: MISSING, key: 'no value', symbol: MISSING_SYMBOL })
      } else if (keptMap.has(u.colorRaw)) {
        const e = colorEntries[keptMap.get(u.colorRaw)!]
        colorOfUnit.set(i, { color: e.color, key: e.label, symbol: e.symbol })
      } else {
        colorOfUnit.set(i, { color: OTHER_COLOR, key: otherLabel!, symbol: OTHER_SYMBOL })
      }
    })
  } else {
    units.forEach((_, i) => colorOfUnit.set(i, { color: NEUTRAL, key: '', symbol: '' }))
  }

  // 4. Layout: districts as packed blocks, tallest building nearest each district's center.
  const absVals = units.map((u) => (u.value === null ? 0 : Math.abs(u.value)))
  const maxAbs = absVals.length ? Math.max(...absVals) : 0
  const scaleFn = mapping.height.scale === 'sqrt' ? Math.sqrt : (x: number) => x
  const districtKeys = new Map<string, number[]>()
  units.forEach((u, i) => {
    const g = districtKeys.get(u.districtKey)
    if (g) g.push(i)
    else districtKeys.set(u.districtKey, [i])
  })
  const order = [...districtKeys.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  const CELL = 1
  const GAP = 2.4
  const blocks = order.map(([key, members]) => {
    const n = members.length
    const cols = Math.ceil(Math.sqrt(n))
    const rows = Math.ceil(n / cols)
    return { key, members, cols, rows }
  })
  const totalArea = blocks.reduce((s, b) => s + (b.cols * CELL + GAP) * (b.rows * CELL + GAP), 0)
  const targetW = Math.max(Math.sqrt(totalArea) * 1.15, blocks[0] ? blocks[0].cols * CELL + GAP : 4)
  let cx = 0
  let cz = 0
  let rowH = 0
  let usedW = 0
  const placed: { key: string; members: number[]; x0: number; z0: number; cols: number; rows: number }[] = []
  for (const b of blocks) {
    const w = b.cols * CELL
    const d = b.rows * CELL
    if (cx > 0 && cx + w > targetW) {
      cx = 0
      cz += rowH + GAP
      rowH = 0
    }
    placed.push({ ...b, x0: cx, z0: cz })
    cx += w + GAP
    rowH = Math.max(rowH, d)
    usedW = Math.max(usedW, cx - GAP)
  }
  const usedD = cz + rowH
  const offX = usedW / 2
  const offZ = usedD / 2
  const extentSpan = Math.max(usedW, usedD, 4)
  const Hmax = Math.min(16, Math.max(4, extentSpan * 0.45))

  const heightOf = (u: Unit): number => {
    if (!hasHeight) return Hmax * 0.18
    if (u.value === null || maxAbs === 0) return 0
    return (scaleFn(Math.abs(u.value)) / scaleFn(maxAbs)) * Hmax
  }

  /** The cell as written, when it is not just the plain number (so "142 min" and "$1,250.50" stay visible). */
  const written = (col: Column | null, rows: number[]): string | null => {
    if (!col || rows.length !== 1 || (col.type !== 'number' && col.type !== 'date')) return null
    const raw = table.raw.rows[rows[0]]?.[col.index]?.trim()
    if (!raw || col.nums[rows[0]] === null) return null
    if (col.type === 'date') return null
    return Number(raw.replace(/,/g, '')) === col.nums[rows[0]] ? null : raw
  }

  const buildings: Building[] = units.map((u, i) => {
    const c = colorOfUnit.get(i)!
    return {
      id: i,
      label: u.label,
      rows: u.rows,
      value: u.value,
      height: heightOf(u),
      negative: u.value !== null && u.value < 0,
      missing: hasHeight && u.value === null,
      district: 0,
      colorValue: u.colorRaw,
      valueText: aggregated ? null : written(heightCol, u.rows),
      colorText: colorNumeric ? written(colorCol, u.rows) : null,
      colorKey: c.key,
      color: c.color,
      symbol: c.symbol,
      x: 0,
      z: 0,
    }
  })

  const districts: District[] = placed.map((p, di) => {
    const n = p.members.length
    const mx = (p.cols - 1) / 2
    const mz = (p.rows - 1) / 2
    const cells: { x: number; z: number; d: number; a: number }[] = []
    for (let r = 0; r < p.rows; r++)
      for (let c = 0; c < p.cols; c++) {
        const dx = c - mx
        const dz = r - mz
        cells.push({ x: c, z: r, d: dx * dx + dz * dz, a: Math.atan2(dz, dx) })
      }
    cells.sort((a, b) => a.d - b.d || a.a - b.a)
    const chosen = cells.slice(0, n)
    const byHeight = [...p.members].sort((a, b) => buildings[b].height - buildings[a].height || a - b)
    byHeight.forEach((bi, k) => {
      const cell = chosen[k]
      buildings[bi].district = di
      buildings[bi].x = p.x0 + cell.x * CELL + CELL / 2 - offX
      buildings[bi].z = p.z0 + cell.z * CELL + CELL / 2 - offZ
    })
    return {
      id: di,
      name: p.key,
      count: n,
      cx: p.x0 + (p.cols * CELL) / 2 - offX,
      cz: p.z0 + (p.rows * CELL) / 2 - offZ,
      width: p.cols * CELL,
      depth: p.rows * CELL,
    }
  })

  // 4b. Relationship links: only when the user mapped both ends. Endpoints must match building labels.
  const { links, linkInfo } = buildLinks(table, mapping, buildings, notices)

  // 5. Legends and plain-language explanations.
  // A row count has no unit, even when the column it is grouped over does.
  const countOnly = aggregated && aggMode === 'count'
  const fmt = (!countOnly && heightCol?.format) || { prefix: '', suffix: '' }
  const heightUnit = countOnly ? null : (heightCol?.unit?.label ?? null)
  const colorUnit = colorNumeric && colorCol?.type === 'number' ? (colorCol.unit?.label ?? null) : null
  const withUnit = (t: string, unit: string | null) => (unit ? `${t} (${unit})` : t)
  const scaleName = mapping.height.scale === 'sqrt' ? 'square-root' : 'linear'
  const heightTitle = heightCol
    ? aggregated
      ? `${aggMode === 'count' ? 'Row count' : withUnit(`${cap(aggMode)} of ${heightCol.name}`, heightUnit)} per ${aggCol!.name}`
      : withUnit(heightCol.name, heightUnit)
    : aggregated
      ? `Row count per ${aggCol!.name}`
      : 'Height not mapped'
  const ticks = niceTicks(maxAbs).map((v) => ({
    value: v,
    height: maxAbs ? (scaleFn(v) / scaleFn(maxAbs)) * Hmax : 0,
  }))
  const heightLegend = {
    title: heightTitle,
    detail: hasHeight
      ? `${cap(scaleName)} scale from a zero baseline; the tallest building is ${formatNumber(maxAbs, fmt)}.`
      : 'Every building has the same height because no numeric column is mapped to it.',
    max: maxAbs,
    column: heightCol?.name ?? null,
    format: fmt,
    ticks,
    mapped: hasHeight,
    unit: heightUnit,
  }
  if (!hasHeight) {
    notices.push({ level: 'info', code: 'uniform-height', message: 'No height column is selected, so all buildings share one height.' })
  }

  explanations.push(
    hasHeight
      ? mapping.height.scale === 'sqrt'
        ? 'Height uses a square-root scale from zero: a building twice as tall holds about four times the value. Use the ruler for exact reading.'
        : 'Height is linear from a zero baseline: a building twice as tall holds twice the value.'
      : 'Height is uniform (not mapped).',
  )
  if (negShown) explanations.push(`${negShown.toLocaleString()} negative value${negShown > 1 ? 's' : ''}: height shows magnitude |value|, and a ▼ inverted cap on the roof marks the negative sign.`)
  if (plotMissing) explanations.push('Hatched flat plots mean the height value is missing — not zero.')
  explanations.push('Nothing is clipped: the tallest building sets the top of the scale, outliers included.')
  if (aggregated) explanations.push(`Grouped buildings show a ${aggMode === 'count' ? 'count' : aggMode}${colorCol ? `; color is the ${colorNumeric ? 'mean' : 'most common value'} of “${colorCol.name}” in each group` : ''}.`)
  if (linkInfo)
    explanations.push(
      `Lines are your relationship data: each runs from the “${mapping.link.source}” building to the “${mapping.link.target}” building, with ${linkInfo.isCount ? 'thickness showing the number of rows' : `thickness showing the sum of “${linkInfo.title}”`}. Only links whose both ends are drawn are shown.`,
    )
  if (scaler && scaler.scale !== 'linear') explanations.push(`Color scale — ${scaler.note} Hover a building for its original value.`)
  for (const col of [heightCol, colorNumeric ? colorCol : null]) {
    if (!col || col.type !== 'number') continue
    if (col.unit?.converted && !(col === heightCol && countOnly))
      explanations.push(`“${col.name}” was written in several compatible units; every value is converted to ${col.unit.label}. Hover a building to see the value as written.`)
    if (col.conflicts && !(col === heightCol && countOnly)) {
      const msg = `${col.conflicts.toLocaleString()} value${col.conflicts > 1 ? 's' : ''} in “${col.name}” use a unit or currency that cannot be combined with the rest${col.unit ? ` (${col.unit.label})` : ''}. They are treated as missing, not converted or zero.`
      notices.push({ level: 'warn', code: 'units', message: msg })
    }
  }
  explanations.push('Ground, aisles and district pads are decorative; positions carry no meaning beyond grouping.')

  const colorLegend = {
    kind: colorKind,
    title: colorCol ? withUnit(colorCol.name, colorUnit) : 'Color not mapped',
    min: cMin,
    max: cMax,
    isDate: colorCol?.type === 'date',
    format: colorCol?.format,
    stops: colorKind === 'numeric' ? STOPS : undefined,
    scale: scaler?.scale,
    ticks: scaler?.ticks,
    scaleNote: scaler?.note,
    entries: colorEntries,
    missingCount: colorMissing,
    unit: colorUnit,
  }

  return {
    buildings,
    districts,
    height: heightLegend,
    color: colorLegend,
    notices,
    links,
    linkInfo,
    explanations,
    extent: { width: usedW, depth: usedD, maxHeight: Hmax },
    stats: { sourceRows: table.rowCount, buildings: buildings.length, sampled, aggregated },
  }
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1)
}

function buildLinks(table: Table, mapping: Mapping, buildings: Building[], notices: Notice[]): Pick<CityModel, 'links' | 'linkInfo'> {
  const srcCol = columnByName(table, mapping.link.source)
  const tgtCol = columnByName(table, mapping.link.target)
  if (!srcCol || !tgtCol) return { links: [], linkInfo: null }
  const wCol = columnByName(table, mapping.link.weight)
  const byLabel = new Map<string, number>()
  for (const b of buildings) if (!byLabel.has(b.label)) byLabel.set(b.label, b.id)
  const acc = new Map<string, { from: number; to: number; weight: number; rows: number }>()
  let unresolved = 0
  let ignored = 0
  for (let r = 0; r < table.rowCount; r++) {
    const sk = cellKey(srcCol, r)
    const tk = cellKey(tgtCol, r)
    if (sk === MISSING_KEY || tk === MISSING_KEY) {
      unresolved++
      continue
    }
    const from = byLabel.get(sk)
    const to = byLabel.get(tk)
    if (from === undefined || to === undefined) {
      unresolved++
      continue
    }
    if (from === to) {
      ignored++
      continue
    }
    let w = 1
    if (wCol) {
      const v = wCol.nums[r]
      if (v === null || v < 0) {
        ignored++
        continue
      }
      w = v
    }
    const key = `${from}>${to}`
    const e = acc.get(key)
    if (e) {
      e.weight += w
      e.rows++
    } else acc.set(key, { from, to, weight: w, rows: 1 })
  }
  const all = [...acc.values()].sort((a, b) => b.weight - a.weight || a.from - b.from || a.to - b.to)
  const links = all.slice(0, MAX_LINKS)
  const info = {
    title: wCol ? wCol.name : 'Rows',
    isCount: !wCol,
    format: wCol?.format ?? { prefix: '', suffix: '' },
    max: links.length ? links[0].weight : 0,
    total: all.length,
    shown: links.length,
    unresolved,
    ignored,
  }
  const parts: string[] = []
  if (all.length > links.length) parts.push(`showing the ${links.length} heaviest of ${all.length.toLocaleString()} links`)
  if (unresolved) parts.push(`${unresolved.toLocaleString()} row${unresolved > 1 ? 's' : ''} could not be drawn because ${unresolved > 1 ? 'their' : 'its'} source or target does not match any building label`)
  if (ignored) parts.push(`${ignored.toLocaleString()} row${ignored > 1 ? 's were' : ' was'} skipped (self-links, missing or negative weights)`)
  if (!all.length)
    notices.push({ level: 'warn', code: 'links', message: `No links could be drawn: the values in “${srcCol.name}” and “${tgtCol.name}” must match building labels exactly. Set “Group into buildings by” or the label to the column that names them.` })
  else if (parts.length) notices.push({ level: 'info', code: 'links', message: `Links: ${parts.join('; ')}.` })
  return { links, linkInfo: info }
}
