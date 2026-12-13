import { DEFAULT_MAPPING, sanitizeMapping } from './mapping'
import type { Aggregation, ColumnOverride, ColumnType, Mapping, Overrides, Table } from './types'
import { isKnownUnit } from './units'
import type { TimeMode } from './timeline'
import { isWorld, type World } from './worlds'
import type { ViewMode } from '../world/constants'

/**
 * A saved configuration: how columns map to a world. It never contains row data —
 * loading it needs the same (or a similar) dataset.
 */
export interface ProjectFile {
  app: 'unflatten'
  version: 1
  savedAt: string
  world: World
  view: ViewMode
  mapping: Mapping
  overrides: Overrides
  time: { column: string; mode: TimeMode } | null
  source: { fileName: string; columns: string[]; rowCount: number }
}

const AGGS: Aggregation[] = ['sum', 'mean', 'median', 'min', 'max', 'count']
const TYPES: ColumnType[] = ['number', 'category', 'date', 'text']
const VIEWS: ViewMode[] = ['perspective', 'iso', 'plan']
const MAX_PROJECT_BYTES = 1024 * 1024

const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.length <= 300 ? v : null)
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Read a mapping from untrusted JSON; unknown or malformed pieces fall back to defaults. */
export function readMapping(v: unknown): Mapping | null {
  if (!isRec(v)) return null
  const h = isRec(v.height) ? v.height : {}
  const l = isRec(v.link) ? v.link : {}
  const d = DEFAULT_MAPPING
  return {
    label: strOrNull(v.label),
    height: {
      column: strOrNull(h.column),
      aggregation: AGGS.includes(h.aggregation as Aggregation) ? (h.aggregation as Aggregation) : d.height.aggregation,
      scale: h.scale === 'sqrt' ? 'sqrt' : 'linear',
    },
    color: strOrNull(v.color),
    colorScale: v.colorScale === 'log' || v.colorScale === 'quantile' ? v.colorScale : 'linear',
    district: strOrNull(v.district),
    primary: Array.isArray(v.primary) ? v.primary.filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
    aggregateBy: strOrNull(v.aggregateBy),
    negatives: v.negatives === 'exclude' ? 'exclude' : 'absolute',
    missing: v.missing === 'hide' ? 'hide' : 'plot',
    link: { source: strOrNull(l.source), target: strOrNull(l.target), weight: strOrNull(l.weight) },
  }
}

export function makeProject(table: Table, p: { world: World; view: ViewMode; mapping: Mapping; overrides: Overrides; time: ProjectFile['time'] }): ProjectFile {
  return {
    app: 'unflatten',
    version: 1,
    savedAt: new Date().toISOString(),
    world: p.world,
    view: p.view,
    mapping: p.mapping,
    overrides: p.overrides,
    time: p.time,
    source: { fileName: table.fileName, columns: table.columns.map((c) => c.name), rowCount: table.rowCount },
  }
}

export type ProjectResult = { ok: true; project: ProjectFile } | { ok: false; error: string }

export function parseProject(text: string): ProjectResult {
  if (text.length > MAX_PROJECT_BYTES) return { ok: false, error: 'This file is too large to be an Unflatten project.' }
  let v: unknown
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return { ok: false, error: 'This is not a valid project file (not JSON).' }
  }
  if (!isRec(v) || v.app !== 'unflatten') return { ok: false, error: 'This is not an Unflatten project file.' }
  if (v.version !== 1) return { ok: false, error: `This project uses version ${String(v.version)}, which this app does not understand.` }
  const mapping = readMapping(v.mapping)
  if (!mapping) return { ok: false, error: 'The project has no usable mapping.' }
  const overrides: Overrides = {}
  if (isRec(v.overrides))
    for (const [k, t] of Object.entries(v.overrides)) {
      if (k.length > 300 || typeof t !== 'string') continue
      if (TYPES.includes(t as ColumnType) || (t.startsWith('unit:') && isKnownUnit(t.slice(5)))) overrides[k] = t as ColumnOverride
    }
  const t = isRec(v.time) && typeof v.time.column === 'string' ? { column: v.time.column, mode: (v.time.mode === 'period' ? 'period' : 'cumulative') as TimeMode } : null
  const src = isRec(v.source) ? v.source : {}
  return {
    ok: true,
    project: {
      app: 'unflatten',
      version: 1,
      savedAt: typeof v.savedAt === 'string' ? v.savedAt.slice(0, 40) : '',
      world: isWorld(v.world) ? v.world : 'city',
      view: VIEWS.includes(v.view as ViewMode) ? (v.view as ViewMode) : 'perspective',
      mapping,
      overrides,
      time: t,
      source: {
        fileName: typeof src.fileName === 'string' ? src.fileName.slice(0, 200) : '',
        columns: Array.isArray(src.columns) ? src.columns.filter((c): c is string => typeof c === 'string').slice(0, 200) : [],
        rowCount: typeof src.rowCount === 'number' ? src.rowCount : 0,
      },
    },
  }
}

/** Columns a project refers to that this table does not have. */
export function missingColumns(table: Table, p: ProjectFile): string[] {
  const have = new Set(table.columns.map((c) => c.name))
  const m = p.mapping
  const wanted = [m.label, m.height.column, m.color, m.district, m.aggregateBy, m.link.source, m.link.target, m.link.weight, p.time?.column ?? null]
  return [...new Set(wanted.filter((c): c is string => c !== null && !have.has(c)))]
}

/** The mapping to use on this table: references to absent columns are dropped. */
export function applyProjectMapping(table: Table, p: ProjectFile): Mapping {
  return sanitizeMapping(table, p.mapping)
}

// ---- browser-local storage (settings only, never rows) ----

const KEY = 'unflatten:project:'
/** Stable key from column names, so settings return for the same file layout. */
export function signature(columns: string[]): string {
  let h = 5381
  for (const ch of columns.join('\u0001')) h = ((h << 5) + h + ch.charCodeAt(0)) | 0
  return (h >>> 0).toString(36) + ':' + columns.length
}

export function saveLocal(p: ProjectFile): boolean {
  try {
    localStorage.setItem(KEY + signature(p.source.columns), JSON.stringify(p))
    return true
  } catch {
    return false
  }
}

export function loadLocal(columns: string[]): ProjectFile | null {
  try {
    const s = localStorage.getItem(KEY + signature(columns))
    if (!s) return null
    const r = parseProject(s)
    return r.ok ? r.project : null
  } catch {
    return null
  }
}

// ---- opt-in sharing of built-in synthetic samples (a link, never data) ----

export interface ShareLink {
  sample: string
  world: World
  view: ViewMode
  mapping: Mapping
}

function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64decode(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export function encodeShare(l: ShareLink): string {
  return '#share=' + b64encode(JSON.stringify({ s: l.sample, w: l.world, v: l.view, m: l.mapping }))
}

export function decodeShare(hash: string): ShareLink | null {
  const m = /^#share=([A-Za-z0-9_-]{1,8000})$/.exec(hash)
  if (!m) return null
  try {
    const v: unknown = JSON.parse(b64decode(m[1]))
    if (!isRec(v) || typeof v.s !== 'string') return null
    const mapping = readMapping(v.m)
    if (!mapping) return null
    return { sample: v.s.slice(0, 40), world: isWorld(v.w) ? v.w : 'city', view: VIEWS.includes(v.v as ViewMode) ? (v.v as ViewMode) : 'perspective', mapping }
  } catch {
    return null
  }
}
