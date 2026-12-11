import { describe, expect, it } from 'vitest'
import { parseAny, validateFileMeta } from './parse'
import { parseJson } from './json'
import { buildTable } from './infer'
import { DEFAULT_MAPPING, recommendMapping, sanitizeMapping } from './mapping'
import { buildCityModel, DARK_CATEGORY_COLORS, CATEGORY_COLORS } from './model'
import { applyFilters, NO_FILTERS } from './filter'
import { buildTimeline, stepOf, timeMask } from './timeline'
import { applyProjectMapping, decodeShare, encodeShare, makeProject, missingColumns, parseProject, readMapping, signature } from './project'
import { WORLDS, isWorld } from './worlds'
import type { Mapping, Table } from './types'

function csvTable(csv: string): Table {
  const r = parseAny(csv, 't.csv')
  if (!r.ok) throw new Error(r.error)
  return buildTable(r.table)
}
function jsonTable(text: string): Table {
  const r = parseJson(text, 't.json')
  if (!r.ok) throw new Error(r.error)
  return buildTable(r.table)
}
const map = (o: Omit<Partial<Mapping>, 'height' | 'link'> & { height?: Partial<Mapping['height']>; link?: Partial<Mapping['link']> }): Mapping => ({
  ...DEFAULT_MAPPING,
  ...o,
  height: { ...DEFAULT_MAPPING.height, ...o.height },
  link: { ...DEFAULT_MAPPING.link, ...o.link },
})

describe('JSON input', () => {
  it('reads an array of objects, with a union of keys and gaps as missing', () => {
    const r = parseJson('[{"a":1,"b":"x"},{"a":2},{"b":"y","c":true}]')
    expect(r.ok && r.table.headers).toEqual(['a', 'b', 'c'])
    expect(r.ok && r.table.rows).toEqual([['1', 'x', ''], ['2', '', ''], ['', 'y', 'true']])
    expect(r.ok && r.warnings.join(' ')).toMatch(/lack some fields/)
  })
  it('flattens nested objects and keeps arrays as JSON text', () => {
    const r = parseJson('[{"id":1,"geo":{"lat":1.5,"lon":2},"tags":["a","b"]}]')
    expect(r.ok && r.table.headers).toEqual(['id', 'geo.lat', 'geo.lon', 'tags'])
    expect(r.ok && r.table.rows[0]).toEqual(['1', '1.5', '2', '["a","b"]'])
  })
  it('finds records under data/rows keys, JSON Lines and array-of-arrays', () => {
    expect(parseJson('{"meta":1,"data":[{"x":1},{"x":2}]}').ok).toBe(true)
    const jl = parseJson('{"x":1}\n{"x":2}\n{"x":3}\n')
    expect(jl.ok && jl.table.rows.length).toBe(3)
    const aoa = parseJson('[["n","v"],["a",1],["b",2]]')
    expect(aoa.ok && aoa.table.headers).toEqual(['n', 'v'])
    expect(aoa.ok && aoa.table.rows).toEqual([['a', '1'], ['b', '2']])
  })
  it('explains bad input instead of guessing', () => {
    expect(parseJson('{oops').ok).toBe(false)
    expect(parseJson('   ').ok).toBe(false)
    const none = parseJson('{"a":1}')
    expect(!none.ok && none.error).toMatch(/No list of records/)
    expect(parseJson('[]').ok).toBe(false)
  })
  it('is routed by file name and no longer refused by the size/type check', () => {
    expect(validateFileMeta('x.json', 10)).toBeNull()
    expect(validateFileMeta('x.xlsx', 10)).toMatch(/not a CSV or JSON/)
    expect(parseAny('[{"a":1}]', 'x.json').ok).toBe(true)
    expect(parseAny('a,b\n1,2', 'x.csv').ok).toBe(true)
  })
  it('produces the same model as the equivalent CSV', () => {
    const j = jsonTable('[{"n":"a","v":3},{"n":"b","v":9}]')
    const c = csvTable('n,v\na,3\nb,9')
    const m = map({ label: 'n', height: { column: 'v' } })
    expect(buildCityModel(j, m).buildings.map((b) => [b.label, b.value, b.height])).toEqual(buildCityModel(c, m).buildings.map((b) => [b.label, b.value, b.height]))
  })
})

describe('relationship links', () => {
  const csv = 'from,to,qty\nA,B,10\nA,B,5\nB,C,7\nC,Z,3\nA,A,2\nB,A,\nA,C,-4'
  const t = csvTable(csv)
  it('are never recommended automatically', () => {
    expect(recommendMapping(t).mapping.link).toEqual({ source: null, target: null, weight: null })
  })
  it('draw nothing without a mapping', () => {
    const m = buildCityModel(t, map({ aggregateBy: 'from' }))
    expect(m.links).toEqual([])
    expect(m.linkInfo).toBeNull()
  })
  it('sum weights per pair and report what could not be drawn', () => {
    const m = buildCityModel(t, map({ aggregateBy: 'from', height: { column: 'qty' }, link: { source: 'from', target: 'to', weight: 'qty' } }))
    const label = (i: number) => m.buildings[i].label
    const named = m.links.map((l) => `${label(l.from)}>${label(l.to)}=${l.weight}`)
    expect(named).toContain('A>B=15')
    expect(named).toContain('B>C=7')
    expect(m.linkInfo!.unresolved).toBe(1)
    expect(m.linkInfo!.ignored).toBe(3)
    expect(m.notices.some((n) => n.code === 'links')).toBe(true)
    expect(m.links[0].weight).toBeGreaterThanOrEqual(m.links[m.links.length - 1].weight)
  })
  it('count rows when no weight column is given, and need both ends', () => {
    const m = buildCityModel(t, map({ aggregateBy: 'from', link: { source: 'from', target: 'to', weight: null } }))
    expect(m.linkInfo!.isCount).toBe(true)
    expect(m.links.find((l) => m.buildings[l.from].label === 'A' && m.buildings[l.to].label === 'B')!.weight).toBe(2)
    const half = sanitizeMapping(t, map({ link: { source: 'from', target: 'nope', weight: null } }))
    expect(half.link).toEqual({ source: 'from', target: null, weight: null })
    expect(buildCityModel(t, half).links).toEqual([]) // half a link draws nothing
  })
  it('warn when labels do not match anything', () => {
    const m = buildCityModel(t, map({ link: { source: 'from', target: 'to', weight: null } }))
    expect(m.links.length).toBe(0)
    expect(m.notices.find((n) => n.code === 'links')!.level).toBe('warn')
  })
})

describe('themes', () => {
  it('dark worlds use the bright palette and matching ramp', () => {
    const t = csvTable('n,c,v\na,x,1\nb,y,2\nc,x,3')
    const light = buildCityModel(t, map({ color: 'c' }))
    const dark = buildCityModel(t, map({ color: 'c' }), { dark: true })
    expect(light.color.entries[0].color).toBe(CATEGORY_COLORS[0])
    expect(dark.color.entries[0].color).toBe(DARK_CATEGORY_COLORS[0])
    expect(buildCityModel(t, map({ color: 'v' }), { dark: true }).color.stops).not.toEqual(buildCityModel(t, map({ color: 'v' })).color.stops)
  })
  it('keeps layout and heights identical across worlds', () => {
    const t = csvTable('n,v\na,1\nb,5\nc,3')
    const a = buildCityModel(t, map({ height: { column: 'v' } }))
    const b = buildCityModel(t, map({ height: { column: 'v' } }), { dark: true })
    expect(a.buildings.map((x) => [x.x, x.z, x.height])).toEqual(b.buildings.map((x) => [x.x, x.z, x.height]))
  })
  it('lists five worlds', () => {
    expect(WORLDS.map((w) => w.id)).toEqual(['city', 'warehouse', 'datacenter', 'garden', 'galaxy'])
    expect(isWorld('galaxy') && !isWorld('moon')).toBe(true)
  })
})

describe('timeline', () => {
  const t = csvTable('d,v\n2020-01-01,1\n2020-03-01,2\n2020-06-01,3\n2020-12-31,4\n,5')
  it('needs a date column and ungrouped buildings', () => {
    expect(buildTimeline(t, 'v', null)).toBeNull()
    expect(buildTimeline(t, 'd', 'v')).toBeNull()
    const tl = buildTimeline(t, 'd', null)!
    expect(tl.dated).toBe(4)
    expect(tl.undated).toBe(1)
    expect(tl.steps).toBeLessThanOrEqual(4)
  })
  it('reveals records cumulatively or per period, and hides undated rows', () => {
    const tl = buildTimeline(t, 'd', null)!
    const model = buildCityModel(t, map({ height: { column: 'v' } }))
    const col = t.columns[0]
    expect(stepOf(tl, col.nums[0])).toBe(0)
    expect(stepOf(tl, col.nums[3])).toBe(tl.steps - 1)
    expect(timeMask(model, t, tl, { column: 'd', step: 0, mode: 'cumulative' })).toEqual([true, true, false, false, false]) // Jan 1 and Mar 1 share the first ~91-day bin
    expect(timeMask(model, t, tl, { column: 'd', step: tl.steps - 1, mode: 'cumulative' })).toEqual([true, true, true, true, false])
    const only = timeMask(model, t, tl, { column: 'd', step: tl.steps - 1, mode: 'period' })
    expect(only.filter(Boolean).length).toBeGreaterThan(0)
    expect(only.filter(Boolean).length).toBeLessThan(4)
  })
  it('feeds the shared filter mask', () => {
    const model = buildCityModel(t, map({ height: { column: 'v' } }))
    const v = applyFilters(model, t, { ...NO_FILTERS, time: { column: 'd', step: 0, mode: 'cumulative' } })
    expect(v.filter(Boolean).length).toBe(2)
    expect(applyFilters(model, t, NO_FILTERS).every(Boolean)).toBe(true)
  })
  it('does not apply to grouped buildings', () => {
    const model = buildCityModel(t, map({ aggregateBy: 'v' }))
    const v = applyFilters(model, t, { ...NO_FILTERS, time: { column: 'd', step: 1, mode: 'cumulative' } })
    expect(v.some(Boolean)).toBe(true)
  })
})

describe('projects and sharing', () => {
  const t = csvTable('n,r,v\na,x,1\nb,y,2')
  const mapping = map({ label: 'n', color: 'r', height: { column: 'v', scale: 'sqrt' } })
  it('round-trips configuration without any row data', () => {
    const p = makeProject(t, { world: 'garden', view: 'iso', mapping, overrides: { r: 'text' }, time: null })
    const text = JSON.stringify(p)
    expect(text).not.toContain('"a"')
    const back = parseProject(text)
    expect(back.ok && back.project.world).toBe('garden')
    expect(back.ok && back.project.mapping.height.scale).toBe('sqrt')
    expect(back.ok && back.project.overrides).toEqual({ r: 'text' })
  })
  it('rejects foreign or malformed files and sanitises odd values', () => {
    expect(parseProject('nope').ok).toBe(false)
    expect(parseProject('{"app":"other"}').ok).toBe(false)
    expect(parseProject('{"app":"unflatten","version":9,"mapping":{}}').ok).toBe(false)
    const odd = parseProject('{"app":"unflatten","version":1,"world":"moon","view":"x","mapping":{"height":{"aggregation":"evil","scale":"cubic"},"label":7},"overrides":{"a":"number","b":"hax"}}')
    expect(odd.ok).toBe(true)
    if (odd.ok) {
      expect(odd.project.world).toBe('city')
      expect(odd.project.mapping.height.aggregation).toBe('sum')
      expect(odd.project.mapping.label).toBeNull()
      expect(odd.project.overrides).toEqual({ a: 'number' })
    }
  })
  it('reports columns missing from the current dataset and drops them from the mapping', () => {
    const other = csvTable('n,v\na,1')
    const p = makeProject(t, { world: 'city', view: 'perspective', mapping, overrides: {}, time: { column: 'when', mode: 'period' } })
    expect(missingColumns(other, p).sort()).toEqual(['r', 'when'])
    expect(applyProjectMapping(other, p).color).toBeNull()
  })
  it('signature depends on column names', () => {
    expect(signature(['a', 'b'])).toBe(signature(['a', 'b']))
    expect(signature(['a', 'b'])).not.toBe(signature(['a', 'c']))
  })
  it('share links carry settings only and reject tampering', () => {
    const h = encodeShare({ sample: 'sales', world: 'galaxy', view: 'plan', mapping })
    expect(h.startsWith('#share=')).toBe(true)
    const d = decodeShare(h)!
    expect(d.sample).toBe('sales')
    expect(d.world).toBe('galaxy')
    expect(d.mapping.height.column).toBe('v')
    expect(decodeShare('#share=!!!')).toBeNull()
    expect(decodeShare('#other')).toBeNull()
    expect(readMapping(null)).toBeNull()
  })
})
