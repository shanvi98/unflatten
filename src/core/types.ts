/** Shared, rendering-independent types for the Unflatten data pipeline. */

export type ColumnType = 'number' | 'category' | 'date' | 'text'
/** A column-type choice, or `unit:<id>` = read as a number in that unit (`unit:none` = plain numbers). */
export type ColumnOverride = ColumnType | `unit:${string}`
export type Overrides = Record<string, ColumnOverride>

export const LIMITS = {
  /** Largest file accepted, in bytes. */
  maxFileBytes: 15 * 1024 * 1024,
  /** Most data rows parsed. */
  maxRows: 100_000,
  maxColumns: 100,
  /** Most buildings the 3D scene draws. Larger inputs must be aggregated or sampled. */
  maxObjects: 5_000,
} as const

/** Header names plus untouched cell strings, as read from the file. */
export interface RawTable {
  fileName: string
  headers: string[]
  rows: string[][]
}

export interface ValueFormat {
  prefix: string
  suffix: string
}

/** The unit a numeric column was read in. Values are already normalized to it. */
export interface ColumnUnit {
  id: string
  /** Short text shown in legends and after values ("min", "kg", "USD", "%"). */
  label: string
  family: string
  /** True when cells written in different (compatible) units were converted to this one. */
  converted: boolean
  /** True when the user chose this unit instead of it being detected. */
  override: boolean
}

export interface Column {
  index: number
  name: string
  type: ColumnType
  /** Parsed numbers (number columns) or epoch-ms UTC (date columns); null = missing/unparseable. */
  nums: (number | null)[]
  /** Trimmed strings (category/text columns); null = missing. */
  strs: (string | null)[]
  format: ValueFormat
  /** For ambiguous day/month dates: which reading was applied. */
  dateOrder?: 'dmy' | 'mdy' | 'ymd' | 'named'
  /** Count of non-missing cells that could not be read as this column's type. */
  unparseable: number
  /** Number columns: the detected (or chosen) unit; null for plain numbers. */
  unit?: ColumnUnit | null
  /** Number columns: cells in a unit or currency that cannot be combined with the rest (left out). */
  conflicts?: number
}

export interface Table {
  fileName: string
  rowCount: number
  columns: Column[]
  raw: RawTable
}

export interface ColumnProfile {
  name: string
  type: ColumnType
  count: number
  missing: number
  distinct: number
  min: number | null
  max: number | null
  mean: number | null
  median: number | null
  negatives: number
  zeros: number
  integers: boolean
  /** Looks like a row counter (unique consecutive integers). */
  sequential: boolean
  top: { value: string; count: number }[]
}

export type Aggregation = 'sum' | 'mean' | 'median' | 'min' | 'max' | 'count'
export type HeightScale = 'linear' | 'sqrt'
/** How numeric values map onto the color ramp. Dates always use linear. */
export type ColorScale = 'linear' | 'log' | 'quantile'

/** The renderer-independent description of how columns become a city. */
export interface Mapping {
  /** Column naming each building. null = "Row N". */
  label: string | null
  height: { column: string | null; aggregation: Aggregation; scale: HeightScale }
  /** Column driving color: numeric/date → gradient, category → palette. */
  color: string | null
  /** Ramp scaling for a numeric color column (ignored for dates and categories). */
  colorScale: ColorScale
  /**
   * Multi-valued text columns ("Drama, Crime") reduced to their first value wherever they are used
   * as color, district or group. Original cells are untouched.
   */
  primary: string[]
  /** Column that clusters buildings into districts (rows stay separate buildings). */
  district: string | null
  /** If set, one building per distinct value of this column (explicit aggregation). */
  aggregateBy: string | null
  /** How signed height values are shown. */
  negatives: 'absolute' | 'exclude'
  /** How records with a missing height value are shown. */
  missing: 'plot' | 'hide'
  /**
   * Optional relationship data: each row is a link from the building labelled by `source`
   * to the one labelled by `target`. Never inferred — only drawn when the user maps it.
   */
  link: { source: string | null; target: string | null; weight: string | null }
}

export interface Building {
  id: number
  label: string
  /** Source row indices (1 for record mode, ≥1 when aggregated). */
  rows: number[]
  /** Metric behind the height, signed; null when missing. */
  value: number | null
  /** World-space height (≥ 0). */
  height: number
  negative: boolean
  missing: boolean
  district: number
  /** Raw color driver: category string, numeric, or null when missing/unmapped. */
  colorValue: string | number | null
  /** The cell as written ("142 min", "$1,250.50"), when it differs from the plain number; single-row buildings only. */
  valueText: string | null
  colorText: string | null
  color: string
  /** Legend entry label this building falls under ('' when color is unmapped). */
  colorKey: string
  /** Glyph shown beside the color in legend, tooltip and table (non-color cue). */
  symbol: string
  x: number
  z: number
}

export interface Link {
  from: number
  to: number
  /** Sum of the weight column (or row count) over every row with this from→to pair. */
  weight: number
  rows: number
}

export interface LinkInfo {
  title: string
  /** True when the weight is a row count rather than a mapped column. */
  isCount: boolean
  format: ValueFormat
  max: number
  total: number
  shown: number
  unresolved: number
  ignored: number
}

export interface District {
  id: number
  name: string
  count: number
  cx: number
  cz: number
  width: number
  depth: number
}

export interface LegendEntry {
  label: string
  color: string
  symbol: string
  count: number
}

export interface HeightLegend {
  title: string
  detail: string
  max: number
  column: string | null
  format: ValueFormat
  ticks: { value: number; height: number }[]
  mapped: boolean
  /** Unit the values are shown in ("min", "USD"), when the column has one. */
  unit: string | null
}

export interface ColorLegend {
  kind: 'none' | 'numeric' | 'category'
  title: string
  min?: number
  max?: number
  isDate?: boolean
  format?: ValueFormat
  stops?: string[]
  /** Scale applied to the ramp; min/max are always the original values. */
  scale?: ColorScale
  /** Labelled interior positions along the ramp (t is 0..1), original values. */
  ticks?: { t: number; value: number }[]
  /** Plain-language description of the transformation. */
  scaleNote?: string
  entries: LegendEntry[]
  missingCount: number
  /** Unit of a numeric color column, when it has one. */
  unit?: string | null
}

export interface Notice {
  level: 'info' | 'warn'
  code: 'sampled' | 'links' | 'excluded-negative' | 'missing-height' | 'aggregated' | 'collapsed-categories' | 'uniform-height' | 'other-bucket' | 'units'
  message: string
}

export interface CityModel {
  buildings: Building[]
  districts: District[]
  height: HeightLegend
  color: ColorLegend
  notices: Notice[]
  /** Relationship links; empty unless the user mapped link columns. */
  links: Link[]
  linkInfo: LinkInfo | null
  /** Plain-language explanations of encodings, for the legend. */
  explanations: string[]
  /** Outer extent of the layout, for cameras. */
  extent: { width: number; depth: number; maxHeight: number }
  stats: { sourceRows: number; buildings: number; sampled: boolean; aggregated: boolean }
}
