import { describe, expect, it } from 'vitest'
import { parseAny } from './parse'
import { buildTable, inferType, parseNumber } from './infer'
import { interpretCell, resolveNumericColumn } from './units'
import { buildCityModel } from './model'
import { DEFAULT_MAPPING, recommendMapping } from './mapping'
import { parseProject, makeProject } from './project'
import { formatNumber } from './format'
import type { Table } from './types'

const col = (cells: string[], override?: string) => resolveNumericColumn(cells, override)
const csvTable = (csv: string, overrides = {}): Table => {
  const r = parseAny(csv, 't.csv')
  if (!r.ok) throw new Error(r.error)
  return buildTable(r.table, overrides)
}

describe('single cells', () => {
  const one = (s: string) => {
    const r = interpretCell(s)
    return r.length === 1 ? r[0] : r
  }
  it('reads the documented examples', () => {
    expect(one('142 min')).toMatchObject({ family: 'duration', value: 142 * 60 })
    expect(one('2h 30m')).toMatchObject({ family: 'duration', value: 150 * 60 })
    expect(one('$1,250.50')).toMatchObject({ family: 'currency:USD', value: 1250.5 })
    expect(one('₹50,000')).toMatchObject({ family: 'currency:INR', value: 50000 })
    expect(one('85%')).toMatchObject({ family: 'percent', value: 85 })
    expect(one('1.2M')).toMatchObject({ family: 'plain', value: 1_200_000 })
    expect(one('4.5 kg')).toMatchObject({ family: 'mass', value: 4.5 })
  })
  it('reads more forms: words, codes, parentheses, signs', () => {
    expect(one('5 USD')).toMatchObject({ family: 'currency:USD', value: 5 })
    expect(one('USD 5')).toMatchObject({ family: 'currency:USD', value: 5 })
    expect(one('€12.5')).toMatchObject({ family: 'currency:EUR' })
    expect(one('₹5 crore')).toMatchObject({ family: 'currency:INR', value: 5e7 })
    expect(one('2.5 million')).toMatchObject({ family: 'plain', value: 2.5e6 })
    expect(one('(12 kg)')).toMatchObject({ value: -12 })
    expect(one('−3 kg')).toMatchObject({ value: -3 })
    expect(one('1h 15m')).toMatchObject({ value: 75 * 60 })
    expect(one('2 hours')).toMatchObject({ family: 'duration', value: 7200 })
    expect(one('1 lb')).toMatchObject({ family: 'mass', value: 0.45359237 })
    expect(one('500 g')).toMatchObject({ family: 'mass', value: 0.5 })
    expect(one('21.5°C')).toMatchObject({ family: 'temp:C', value: 21.5 })
  })
  it('a lone "m" stays a million but may also be minutes (the column decides)', () => {
    const r = interpretCell('45m')
    expect(r.map((x) => x.family).sort()).toEqual(['duration', 'plain'])
    expect(r.find((x) => x.family === 'plain')!.value).toBe(45e6)
    expect(r.find((x) => x.family === 'duration')!.value).toBe(45 * 60)
  })
  it('refuses things that are not quantities', () => {
    for (const s of [
      '007', '10001-1234', 'A100', '100A', '5 apples', '$5 kg', '₹5 min', 'Blade Runner 2049', '300', // plain number is fine; the rest are not
      '2020-01-01', '12/05/2020', '1:30', '2nd', 'abc', '30m 2h', '2h 2h', '5 m2', '12 kg 3', '1,23 kg', '1.2.3 kg', 'kg 5', '5 kgg',
    ]) {
      const r = interpretCell(s)
      if (s === '300') expect(r[0].family).toBe('plain')
      else expect(r).toEqual([])
    }
  })
  it('keeps the legacy parser unchanged', () => {
    expect(parseNumber('$1,234.50')).toMatchObject({ value: 1234.5, prefix: '$' })
    expect(parseNumber('142 min')).toBeNull()
    expect(parseNumber('45%')).toMatchObject({ value: 45, suffix: '%' })
  })
})

describe('column resolution', () => {
  it('IMDb-style runtimes become minutes', () => {
    const c = col(['142 min', '175 min', '', '152 min', 'NA'])
    expect(c.values).toEqual([142, 175, null, 152, null])
    expect(c.unit).toMatchObject({ label: 'min', converted: false })
    expect(c.format.suffix).toBe(' min')
    expect(c.unparseable).toBe(0)
  })
  it('mixed compatible duration notations are normalized to the most common unit', () => {
    const c = col(['142 min', '2h 30m', '1 hour', '95 min', '45m'])
    expect(c.values).toEqual([142, 150, 60, 95, 45])
    expect(c.unit).toMatchObject({ label: 'min', converted: true })
  })
  it('all-composite durations default to minutes', () => {
    expect(col(['2h 30m', '1h 5m', '3h']).values).toEqual([150, 65, 180])
  })
  it('mixed g and kg convert to the most common', () => {
    const c = col(['2 kg', '3.5 kg', '500 g', '1 kg'])
    expect(c.unit?.label).toBe('kg')
    expect(c.values).toEqual([2, 3.5, 0.5, 1])
  })
  it('currency: symbol sets the prefix; magnitudes apply', () => {
    const c = col(['$1,250.50', '$80', '$1.2M'])
    expect(c.values).toEqual([1250.5, 80, 1_200_000])
    expect(c.format.prefix).toBe('$')
    expect(c.unit).toMatchObject({ label: 'USD', family: 'currency:USD' })
    expect(formatNumber(1250.5, c.format)).toBe('$1,250.5')
    expect(col(['₹50,000', '₹1,20,000']).format.prefix).toBe('₹')
  })
  it('percent keeps percentage points (85, not 0.85)', () => {
    const c = col(['85%', '12.5%', '100%'])
    expect(c.values).toEqual([85, 12.5, 100])
    expect(c.format.suffix).toBe('%')
  })
  it('bare numbers join the column\'s unit', () => {
    const c = col(['100 min', '120', '90 min'])
    expect(c.values).toEqual([100, 120, 90])
    expect(c.unit?.label).toBe('min')
  })
  it('does not merge different currencies: the minority is left out and counted', () => {
    const c = col(['$5', '$6', '$7', '$8', '$9', '$10', '$11', '$12', '$13', '€14'])
    expect(c.unit?.label).toBe('USD')
    expect(c.values[9]).toBeNull()
    expect(c.conflicts).toBe(1)
    expect(c.unparseable).toBe(1)
  })
  it('does not merge incompatible families (minutes vs kilograms)', () => {
    const c = col(['10 min', '20 min', '30 min', '5 kg'])
    expect(c.values).toEqual([10, 20, 30, null])
    expect(c.conflicts).toBe(1)
  })
  it('Celsius and Fahrenheit are never combined', () => {
    const c = col(['20°C', '22°C', '21°C', '70°F'])
    expect(c.values[3]).toBeNull()
    expect(c.unit?.label).toBe('°C')
  })
  it('an evenly mixed column is not treated as numeric at all', () => {
    expect(inferType(['$5', '€6', '$7', '€8']).type).not.toBe('number')
    expect(inferType(['5 kg', '6 min', '7 kg', '8 min']).type).not.toBe('number')
  })
  it('a few unit cells among mostly bare numbers do not relabel the bare numbers', () => {
    const c = col(['10', '20', '30', '40', '50', '5 kg'])
    expect(c.unit).toBeNull()
    expect(c.values[5]).toBeNull()
    expect(c.conflicts).toBe(1)
  })
  it('legacy plain, currency and percent columns behave as before', () => {
    expect(col(['1', '2', '3.5']).values).toEqual([1, 2, 3.5])
    expect(col(['1,234', '(5)', '1k', '2.5M']).values).toEqual([1234, -5, 1000, 2_500_000])
    const mostly = col(['$5', '6', '7', '8'])
    expect(mostly.format.prefix).toBe('')
    expect(mostly.values).toEqual([5, 6, 7, 8])
    expect(col(['10%', '20', '30', '40']).format.suffix).toBe('')
  })
  it('missing markers stay missing everywhere', () => {
    const c = col(['5 kg', '', 'n/a', 'NA', '—', '7 kg'])
    expect(c.values).toEqual([5, null, null, null, null, 7])
    expect(c.unparseable).toBe(0)
    expect(c.present).toBe(2)
  })
  it('is deterministic', () => {
    const cells = ['2h', '90 min', '1 hr', '45m', '30 min']
    expect(col(cells)).toEqual(col([...cells]))
  })
})

describe('type inference', () => {
  it('unit columns are numbers; ids, titles, codes and dates are not', () => {
    expect(inferType(['142 min', '175 min', '90 min']).type).toBe('number')
    expect(inferType(['007', '012', '045']).type).not.toBe('number')
    expect(inferType(['A100', 'B200', 'C300']).type).not.toBe('number')
    expect(inferType(['Blade Runner 2049', 'Se7en', '12 Years a Slave']).type).not.toBe('number')
    expect(inferType(['2020-01-01', '2021-03-04']).type).toBe('date')
    expect(inferType(['10001-1234', '20002-0001']).type).not.toBe('number')
    expect(inferType(['5 apples', '6 apples', '7 apples']).type).not.toBe('number')
    expect(inferType(['3D', '2D', 'IMAX', '3D', 'IMAX']).type).not.toBe('number') // "3D" alone reads as 3 days; a column of formats does not
  })
})

describe('overrides', () => {
  const csv = 'name,run\nA,142 min\nB,2h 30m\nC,1 hour\nD,95 min'
  it('convert to another unit in the same family', () => {
    const t = csvTable(csv, { run: 'unit:h' })
    expect(t.columns[1].nums).toEqual([142 / 60, 2.5, 1, 95 / 60].map((x) => +x.toPrecision(12)))
    expect(t.columns[1].unit).toMatchObject({ label: 'h', override: true })
  })
  it('"no unit" treats unit-bearing cells as unreadable but keeps currency/percent as plain numbers', () => {
    const t = csvTable(csv, { run: 'unit:none' })
    expect(t.columns[1].unit).toBeNull()
    expect(t.columns[1].nums.every((v) => v === null)).toBe(true)
    expect(csvTable('n,v\na,$5\nb,$6', { v: 'unit:none' }).columns[1].nums).toEqual([5, 6])
  })
  it('a currency override relabels without converting', () => {
    const t = csvTable('n,v\na,$5\nb,$6\nc,7', { v: 'unit:CAD' })
    expect(t.columns[1].nums).toEqual([5, 6, 7])
    expect(t.columns[1].unit).toMatchObject({ label: 'CAD', override: true })
    expect(t.columns[1].format.prefix).toBe('CAD ')
  })
  it('forcing a unit on a text column reads it as a number', () => {
    const t = csvTable('n,v\na,5 kg\nb,x\nc,7 kg', { v: 'unit:kg' })
    expect(t.columns[1].type).toBe('number')
    expect(t.columns[1].nums).toEqual([5, null, 7])
    expect(t.columns[1].unparseable).toBe(1)
  })
  it('survive a project round-trip and reject unknown units', () => {
    const t = csvTable(csv)
    const p = makeProject(t, { world: 'city', view: 'perspective', mapping: DEFAULT_MAPPING, overrides: { run: 'unit:h', x: 'unit:bogus' as never }, time: null })
    const r = parseProject(JSON.stringify(p))
    expect(r.ok && r.project.overrides).toEqual({ run: 'unit:h' })
  })
})

describe('end to end: a movie table', () => {
  const rows = ['Title,Runtime,Gross,Rating']
  for (let i = 0; i < 40; i++) rows.push(`Film ${i},${80 + ((i * 37) % 120)} min,"$${(1 + i * 13) * 1000}",${(6 + (i % 30) / 10).toFixed(1)}`)
  const t = csvTable(rows.join('\n'))
  it('detects numeric Runtime and Gross with units', () => {
    expect(t.columns[1].type).toBe('number')
    expect(t.columns[1].unit?.label).toBe('min')
    expect(t.columns[2].unit?.label).toBe('USD')
  })
  it('can map Runtime to height; originals are still in the raw table', () => {
    const m = buildCityModel(t, { ...DEFAULT_MAPPING, label: 'Title', height: { ...DEFAULT_MAPPING.height, column: 'Runtime' } })
    expect(m.height.mapped).toBe(true)
    expect(m.buildings[0].value).toBe(80)
    expect(m.buildings[0].height).toBeGreaterThan(0)
    expect(m.height.title).toBe('Runtime (min)')
    expect(m.height.unit).toBe('min')
    expect(m.buildings[0].valueText).toBe('80 min')
    expect(t.raw.rows[0][1]).toBe('80 min')
  })
  it('the recommender now offers Runtime or Gross as height', () => {
    expect(['Runtime', 'Gross']).toContain(recommendMapping(t).mapping.height.column)
  })
  it('colors by a unit column and names the unit in the legend', () => {
    const m = buildCityModel(t, { ...DEFAULT_MAPPING, label: 'Title', height: { ...DEFAULT_MAPPING.height, column: 'Gross' }, color: 'Runtime' })
    expect(m.color.kind).toBe('numeric')
    expect(m.color.unit).toBe('min')
    expect(m.color.title).toBe('Runtime (min)')
    expect(m.buildings[1].colorText).toBe('117 min')
  })
  it('missing and conflicting cells are missing, not zero', () => {
    const t2 = csvTable('n,r\nA,10 min\nB,\nC,20 min\nD,5 kg\nE,30 min\nF,40 min\nG,50 min\nH,60 min\nI,70 min\nJ,80 min\nK,90 min')
    const m = buildCityModel(t2, { ...DEFAULT_MAPPING, label: 'n', height: { ...DEFAULT_MAPPING.height, column: 'r' } })
    expect(m.buildings.filter((b) => b.missing).map((b) => b.label)).toEqual(['B', 'D'])
    expect(t2.columns[1].conflicts).toBe(1)
  })
})
