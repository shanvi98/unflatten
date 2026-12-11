import { describe, expect, it } from 'vitest'
import { parseCsv, validateFileMeta } from './parse'
import { buildTable, inferType, parseDateColumn, parseNumber } from './infer'
import { profileColumn } from './profile'
import { recommendMapping, DEFAULT_MAPPING } from './mapping'
import { buildCityModel } from './model'
import { applyFilters, NO_FILTERS } from './filter'
import { LIMITS, type Mapping, type Table } from './types'
import { SAMPLES } from './samples'

function table(csv: string): Table {
  const r = parseCsv(csv, 't.csv')
  if (!r.ok) throw new Error(r.error)
  return buildTable(r.table)
}
const map = (o: Omit<Partial<Mapping>, 'height'> & { height?: Partial<Mapping['height']> }): Mapping => ({
  ...DEFAULT_MAPPING,
  ...o,
  height: { ...DEFAULT_MAPPING.height, ...o.height },
})

describe('parseCsv', () => {
  it('parses quoted values with commas, quotes and newlines', () => {
    const r = parseCsv('name,note\n"Smith, J","said ""hi"""\n"multi\nline",x')
    expect(r.ok && r.table.rows).toEqual([['Smith, J', 'said "hi"'], ['multi\nline', 'x']])
  })
  it('strips BOM, skips blank lines, detects delimiters', () => {
    const r = parseCsv('﻿a;b\n1;2\n\n3;4\n')
    expect(r.ok && r.table.headers).toEqual(['a', 'b'])
    expect(r.ok && r.table.rows.length).toBe(2)
  })
  it('pads ragged rows and warns', () => {
    const r = parseCsv('a,b,c\n1,2\n1,2,3,4')
    expect(r.ok && r.table.rows).toEqual([['1', '2', ''], ['1', '2', '3']])
    expect(r.ok && r.warnings.join(' ')).toMatch(/different number of fields/)
  })
  it('renames blank and duplicate headers', () => {
    const r = parseCsv('a,a,\n1,2,3')
    expect(r.ok && r.table.headers).toEqual(['a', 'a_2', 'column_3'])
  })
  it('rejects empty, header-only, binary, unclosed quotes, too many rows', () => {
    expect(parseCsv('   ').ok).toBe(false)
    expect(parseCsv('a,b').ok).toBe(false)
    expect(parseCsv('a,b\n\u00001,2').ok).toBe(false)
    expect(parseCsv('a,b\n"oops,2\n3,4').ok).toBe(false)
    const big = 'a\n' + Array(LIMITS.maxRows + 1).fill('1').join('\n')
    expect(parseCsv(big).ok).toBe(false)
  })
  it('validates file metadata', () => {
    expect(validateFileMeta('x.csv', 0)).toMatch(/empty/)
    expect(validateFileMeta('x.csv', LIMITS.maxFileBytes + 1)).toMatch(/limit/)
    expect(validateFileMeta('x.xlsx', 100)).toMatch(/not a CSV/)
    expect(validateFileMeta('x.csv', 100)).toBeNull()
  })
})

describe('number and date parsing', () => {
  it('parses currency, thousands, percent, parentheses negatives', () => {
    expect(parseNumber('$1,234.50')).toMatchObject({ value: 1234.5, prefix: '$' })
    expect(parseNumber('12,34,567')?.value).toBe(1234567)
    expect(parseNumber('45%')).toMatchObject({ value: 45, suffix: '%' })
    expect(parseNumber('(500)')?.value).toBe(-500)
    expect(parseNumber('−3.5')?.value).toBe(-3.5)
  })
  it('rejects non-numbers, leading zeros and bad grouping', () => {
    for (const s of ['abc', '007', '1,23', '1.2.3', '12-34', '']) expect(parseNumber(s)).toBeNull()
  })
  it('parses ISO, named and ambiguous dates', () => {
    const iso = parseDateColumn(['2024-03-05', '2024/12/31'])
    expect(iso.values[0]).toBe(Date.UTC(2024, 2, 5))
    const named = parseDateColumn(['5 Jan 2024', 'Mar 3, 2023'])
    expect(named.values).toEqual([Date.UTC(2024, 0, 5), Date.UTC(2023, 2, 3)])
    const dmy = parseDateColumn(['25/12/2024', '01/02/2024'])
    expect(dmy.values[1]).toBe(Date.UTC(2024, 1, 1))
    const mdy = parseDateColumn(['12/25/2024', '01/02/2024'])
    expect(mdy.values[1]).toBe(Date.UTC(2024, 0, 2))
    expect(parseDateColumn(['01/02/2024', '03/04/2024']).ambiguous).toBe(true)
    expect(parseDateColumn(['2024-02-31']).values[0]).toBeNull()
  })
})

describe('type inference and profiling', () => {
  it('infers number / date / category / text', () => {
    expect(inferType(['1', '2', '', 'NA', '3.5']).type).toBe('number')
    expect(inferType(['2024-01-01', '2024-02-01']).type).toBe('date')
    expect(inferType(['a', 'b', 'a', 'b', 'a', 'b']).type).toBe('category')
    expect(inferType(Array.from({ length: 80 }, (_, i) => `unique sentence number ${i}`)).type).toBe('text')
  })
  it('never turns missing numbers into zero', () => {
    const t = table('n,v\na,1\nb,\nc,NA\nd,4')
    expect(t.columns[1].nums).toEqual([1, null, null, 4])
    const p = profileColumn(t.columns[1])
    expect(p).toMatchObject({ count: 2, missing: 2, min: 1, max: 4, mean: 2.5 })
  })
  it('flags sequential id columns and negatives', () => {
    const t = table('id,v\n1,-5\n2,3\n3,0\n4,8')
    expect(profileColumn(t.columns[0]).sequential).toBe(true)
    expect(profileColumn(t.columns[1])).toMatchObject({ negatives: 1, zeros: 1 })
  })
  it('honours user type overrides', () => {
    const r = parseCsv('zip,v\n10001,1\n20002,2')
    if (!r.ok) throw new Error()
    expect(buildTable(r.table, { zip: 'category' }).columns[0].type).toBe('category')
  })
})

describe('recommendMapping', () => {
  it('picks label, height and groupings from profiles only', () => {
    const t = table('Name,Region,Kind,Sales,Id\nA,N,x,10,1\nB,S,y,20,2\nC,N,x,30,3\nD,S,y,5,4')
    const { mapping } = recommendMapping(t)
    expect(mapping.label).toBe('Name')
    expect(mapping.height.column).toBe('Sales') // Id is sequential, excluded
    expect(mapping.district).toBe('Region')
    expect(mapping.color).toBe('Kind')
  })
})

describe('buildCityModel', () => {
  const csv = 'n,g,v,c\na,X,10,1\nb,X,20,2\nc,Y,40,3\nd,Y,,4\ne,Y,-20,5'
  it('scales height linearly from a zero baseline without clipping', () => {
    const m = buildCityModel(table(csv), map({ label: 'n', height: { column: 'v' }, negatives: 'absolute' }))
    const by = Object.fromEntries(m.buildings.map((b) => [b.label, b]))
    expect(by.c.height).toBeCloseTo(m.extent.maxHeight)
    expect(by.a.height / by.c.height).toBeCloseTo(0.25)
    expect(by.e.height).toBeCloseTo(by.c.height / 2)
    expect(by.e.negative).toBe(true)
  })
  it('keeps missing values distinct from zero', () => {
    const m = buildCityModel(table(csv), map({ label: 'n', height: { column: 'v' } }))
    const d = m.buildings.find((b) => b.label === 'd')!
    expect(d.missing).toBe(true)
    expect(d.value).toBeNull()
    expect(m.notices.some((n) => n.code === 'missing-height')).toBe(true)
  })
  it('can exclude negatives or hide missing, with a notice', () => {
    const m = buildCityModel(table(csv), map({ label: 'n', height: { column: 'v' }, negatives: 'exclude', missing: 'hide' }))
    expect(m.buildings.map((b) => b.label)).toEqual(['a', 'b', 'c'])
    expect(m.notices.map((n) => n.code)).toEqual(expect.arrayContaining(['excluded-negative', 'missing-height']))
  })
  it('sqrt scale is monotonic and square-root proportional', () => {
    const m = buildCityModel(table(csv), map({ label: 'n', height: { column: 'v', scale: 'sqrt' } }))
    const by = Object.fromEntries(m.buildings.map((b) => [b.label, b]))
    expect(by.a.height / by.c.height).toBeCloseTo(0.5)
  })
  it('aggregates explicitly by group', () => {
    const m = buildCityModel(table(csv), map({ height: { column: 'v', aggregation: 'sum' }, aggregateBy: 'g' }))
    const by = Object.fromEntries(m.buildings.map((b) => [b.label, b]))
    expect(by.X.value).toBe(30)
    expect(by.Y.value).toBe(20) // 40 + (-20), missing ignored not zeroed
    expect(by.Y.rows).toHaveLength(3)
    expect(m.stats.aggregated).toBe(true)
    const cnt = buildCityModel(table(csv), map({ aggregateBy: 'g' }))
    expect(cnt.buildings.map((b) => b.value)).toEqual([2, 3])
  })
  it('an all-missing group has no value rather than zero', () => {
    const m = buildCityModel(table('g,v\nA,\nA,NA\nB,2'), map({ height: { column: 'v' }, aggregateBy: 'g' }))
    expect(m.buildings.find((b) => b.label === 'A')!.value).toBeNull()
  })
  it('samples deterministically and says so when over the object limit', () => {
    const rows = Array.from({ length: LIMITS.maxObjects + 500 }, (_, i) => `r${i},${i % 7}`)
    const t = table('n,v\n' + rows.join('\n'))
    const a = buildCityModel(t, map({ label: 'n', height: { column: 'v' } }))
    const b = buildCityModel(t, map({ label: 'n', height: { column: 'v' } }))
    expect(a.buildings).toHaveLength(LIMITS.maxObjects)
    expect(a.stats.sampled).toBe(true)
    expect(a.notices.find((n) => n.code === 'sampled')?.message).toMatch(/sample/)
    expect(a.buildings.map((x) => x.label)).toEqual(b.buildings.map((x) => x.label))
    const agg = buildCityModel(t, map({ label: 'n', height: { column: 'v' }, aggregateBy: 'v' }))
    expect(agg.stats.sampled).toBe(false)
    expect(agg.buildings).toHaveLength(7)
  })
  it('colors categories with a capped palette plus Other, and ramps numbers', () => {
    const cats = Array.from({ length: 12 }, (_, i) => `k${i}`)
    const t = table('c,v\n' + cats.map((c, i) => `${c},${i}`).join('\n'))
    const m = buildCityModel(t, map({ color: 'c', height: { column: 'v' } }))
    expect(m.color.entries.length).toBe(7)
    expect(m.color.entries[6].label).toMatch(/^Other/)
    const n = buildCityModel(t, map({ color: 'v', height: { column: 'v' } }))
    expect(n.color.kind).toBe('numeric')
    expect(n.buildings[0].color).not.toBe(n.buildings[11].color)
  })
  it('lays out buildings without overlap', () => {
    const t = table(SAMPLES[0].csv())
    const m = buildCityModel(t, { ...recommendMapping(t).mapping })
    const seen = new Set(m.buildings.map((b) => `${b.x.toFixed(2)}|${b.z.toFixed(2)}`))
    expect(seen.size).toBe(m.buildings.length)
  })
  it('produces visibly different scenes for different datasets', () => {
    const [a, b] = [SAMPLES[0], SAMPLES[1]].map((s) => {
      const t = table(s.csv())
      return buildCityModel(t, recommendMapping(t).mapping)
    })
    expect(a.buildings.length).not.toBe(b.buildings.length)
    expect(a.districts.length).not.toBe(b.districts.length)
  })
})

describe('filters', () => {
  const t = table('n,g,v\nalpha,X,10\nbeta,X,20\ngamma,Y,40')
  const m = buildCityModel(t, map({ label: 'n', height: { column: 'v' }, color: 'g' }))
  it('applies query, legend, district and range filters', () => {
    expect(applyFilters(m, t, NO_FILTERS)).toEqual([true, true, true])
    expect(applyFilters(m, t, { ...NO_FILTERS, query: 'ALP' })).toEqual([true, false, false])
    expect(applyFilters(m, t, { ...NO_FILTERS, query: 'y' })).toEqual([false, false, true]) // matches cell "Y"
    expect(applyFilters(m, t, { ...NO_FILTERS, hiddenColors: ['X'] })).toEqual([false, false, true])
    expect(applyFilters(m, t, { ...NO_FILTERS, range: [15, 50] })).toEqual([false, true, true])
  })
})

describe('bundled samples', () => {
  it('all parse cleanly and recommend a complete mapping', () => {
    for (const s of SAMPLES) {
      const r = parseCsv(s.csv(), s.fileName)
      expect(r.ok).toBe(true)
      if (!r.ok) throw new Error(r.error)
      const t = buildTable(r.table)
      expect(t.rowCount).toBe(s.rows)
      const rec = recommendMapping(t).mapping
      expect(rec.height.column).toBeTruthy()
      expect(rec.label).toBeTruthy()
    }
  })
})

describe('performance guards', () => {
  it('parses 100k rows and builds a 5,000-building model quickly', () => {
    const rows = Array.from({ length: LIMITS.maxRows }, (_, i) => `r${i},g${i % 50},${(i * 7919) % 1000},${i % 3 === 0 ? '' : i % 97}`)
    const csv = 'name,grp,val,score\n' + rows.join('\n')
    let t0 = performance.now()
    const t = table(csv)
    const parseMs = performance.now() - t0
    t0 = performance.now()
    const m = buildCityModel(t, map({ label: 'name', height: { column: 'val' }, color: 'grp', district: 'grp' }))
    const buildMs = performance.now() - t0
    expect(m.buildings).toHaveLength(LIMITS.maxObjects)
    expect(parseMs).toBeLessThan(5000)
    expect(buildMs).toBeLessThan(1500)
    console.info(`100k rows: parse+infer ${parseMs.toFixed(0)} ms, model(5000) ${buildMs.toFixed(0)} ms`)
  })
})
