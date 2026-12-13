import { describe, expect, it } from 'vitest'
import { parseAny } from './parse'
import { buildTable } from './infer'
import { buildCityModel } from './model'
import { recommendMapping, sanitizeMapping } from './mapping'
import { applyPrimary, detectMultiValue } from './multivalue'
import { nameHints, nameTokens } from './hints'
import { readMapping } from './project'
import { mulberry32 } from './rng'
import type { Table } from './types'

function csvTable(rows: (string | number | null)[][]): Table {
  const esc = (v: string | number | null) => (v === null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const r = parseAny(rows.map((x) => x.map(esc).join(',')).join('\n'), 't.csv')
  if (!r.ok) throw new Error(r.error)
  return buildTable(r.table)
}
const pick = <T,>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)]

/** Movie-like: title, year, rating, multi-valued genre and cast, skewed gross, many distinct directors. */
function movies(n = 300): Table {
  const r = mulberry32(5)
  const genres = ['Drama', 'Crime', 'Action', 'Comedy', 'Thriller', 'Romance', 'Sci-Fi', 'Horror']
  const actors = Array.from({ length: 400 }, (_, i) => `Actor ${i}`)
  const rows: (string | number | null)[][] = [['Series_Title', 'Released_Year', 'Certificate', 'Genre', 'IMDB_Rating', 'Director', 'Stars', 'No_of_Votes', 'Gross']]
  for (let i = 0; i < n; i++) {
    const g = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(r, genres))
    const stars = Array.from({ length: 4 }, () => pick(r, actors)).join(', ')
    rows.push([
      `Movie ${i}`,
      1950 + Math.floor(r() * 70),
      pick(r, ['U', 'A', 'UA', 'R', 'PG-13']),
      [...new Set(g)].join(', '),
      +(7.6 + r() * 1.6).toFixed(1),
      `Director ${Math.floor(r() * 200)}`,
      stars,
      Math.round(30000 + r() ** 3 * 2_000_000),
      i % 6 === 0 ? null : Math.round(1e5 * 1.03 ** (r() * 300)),
    ])
  }
  return csvTable(rows)
}

/** Economic indicators per country: skewed population/GDP, a calendar year, region groups. */
function economy(): Table {
  const r = mulberry32(9)
  const regions = ['Africa', 'Asia', 'Europe', 'Americas', 'Oceania']
  const rows: (string | number | null)[][] = [['Country', 'Region', 'Year', 'Population', 'GDP (USD)', 'Life expectancy', 'Unemployment %']]
  for (let i = 0; i < 120; i++)
    rows.push([`Country ${i}`, regions[i % 5], 2015 + (i % 8), Math.round(2e5 * 1.12 ** (r() * 110)), Math.round(1e9 * 1.15 ** (r() * 100)), +(55 + r() * 30).toFixed(1), +(2 + r() * 14).toFixed(1)])
  return csvTable(rows)
}

/** Inventory: SKU ids, product names, categories, warehouse, quantity, price, reorder level. */
function inventory(): Table {
  const r = mulberry32(21)
  const rows: (string | number | null)[][] = [['SKU', 'Product', 'Category', 'Warehouse', 'Quantity', 'Unit price', 'Last restocked']]
  for (let i = 0; i < 150; i++)
    rows.push([100000 + i * 7, `Product ${i}`, pick(r, ['Tools', 'Garden', 'Paint', 'Electrical', 'Plumbing']), pick(r, ['North', 'South', 'East']), Math.round(r() ** 2 * 900), +(2 + r() * 80).toFixed(2), `2024-0${1 + Math.floor(r() * 9)}-1${Math.floor(r() * 9)}`])
  return csvTable(rows)
}

/** Staff: a numeric ID, person names, department, salary, tenure, and a 1–5 rating. */
function staff(): Table {
  const r = mulberry32(33)
  const rows: (string | number | null)[][] = [['Employee ID', 'Full name', 'Department', 'Annual salary', 'Hired', 'Performance score']]
  for (let i = 0; i < 90; i++)
    rows.push([5000 + i, `Person ${i}`, pick(r, ['Eng', 'Sales', 'Ops', 'Legal']), Math.round(40000 + r() ** 2 * 160000), 2005 + Math.floor(r() * 19), +(3 + r() * 2).toFixed(1)])
  return csvTable(rows)
}

describe('name hints', () => {
  it('tokenizes camelCase, underscores and plurals', () => {
    expect(nameTokens('Released_Year')).toEqual(['released', 'year'])
    expect(nameTokens('movieTitle')).toEqual(['movie', 'title'])
    expect(nameTokens('No of Votes')).toEqual(['no', 'of', 'vote'])
  })
  it('does not mistake "No of Votes" for an identifier', () => {
    expect(nameHints('No_of_Votes').id).toBe(false)
    expect(nameHints('Customer ID').id).toBe(true)
  })
})

describe('multi-valued columns', () => {
  it('detects lists with a shared vocabulary and ignores one-off text', () => {
    const t = movies()
    expect(detectMultiValue(t.columns.find((c) => c.name === 'Genre')!)?.delimiter).toBe(',')
    expect(detectMultiValue(t.columns.find((c) => c.name === 'Series_Title')!)).toBeNull()
    const names = csvTable([['n'], ...Array.from({ length: 20 }, (_, i) => [`Surname${i}, First${i}`])])
    expect(detectMultiValue(names.columns[0])).toBeNull()
  })
  it('extracts the first value without touching the source', () => {
    const t = movies()
    const g = t.columns.find((c) => c.name === 'Genre')!
    const out = applyPrimary(t, ['Genre']).columns.find((c) => c.name === 'Genre')!
    expect(out.type).toBe('category')
    out.strs.forEach((s, i) => expect(s).toBe(g.strs[i]!.split(',')[0].trim()))
    expect(g.strs.some((s) => s!.includes(','))).toBe(true)
    expect(applyPrimary(t, [])).toBe(t)
    expect(applyPrimary(t, ['Series_Title'])).toBe(t) // not multi-valued → unchanged
  })
  it('flows through the model: districts are first values', () => {
    const t = movies()
    const m = buildCityModel(t, { ...recommendMapping(t).mapping, district: 'Genre', primary: ['Genre'] })
    expect(m.districts.length).toBeLessThanOrEqual(8)
    expect(m.districts.length).toBeGreaterThan(1)
  })
  it('sanitize keeps a valid primary list and drops stale entries; saved files round-trip it', () => {
    const t = movies()
    const base = recommendMapping(t).mapping
    expect(sanitizeMapping(t, { ...base, primary: ['Genre', 'Nope', 'Series_Title'] }).primary).toEqual(['Genre'])
    expect(readMapping({ primary: ['Genre', 5] })!.primary).toEqual(['Genre'])
    expect(readMapping({})!.primary).toEqual([])
  })
})

describe('recommendation: movies', () => {
  const t = movies()
  const rec = recommendMapping(t)
  const m = rec.mapping
  it('labels by title, not the cast list or director', () => expect(m.label).toBe('Series_Title'))
  it('never uses the calendar year or the rating (narrow range) as height', () => {
    expect(m.height.column).not.toBe('Released_Year')
    expect(m.height.column).not.toBe('IMDB_Rating')
    expect(['Gross', 'No_of_Votes']).toContain(m.height.column)
  })
  it('makes districts from the first genre', () => {
    expect(m.district).toBe('Genre')
    expect(m.primary).toContain('Genre')
  })
  it('colors on a skewed numeric column with a non-linear scale, or a category', () => {
    if (m.color && t.columns.find((c) => c.name === m.color)!.type === 'number') expect(m.colorScale).not.toBe('linear')
    expect(m.color).toBeTruthy()
  })
  it('explains every choice', () => {
    const text = rec.reasons.join('\n')
    expect(text).toMatch(/Label “Series_Title”/)
    expect(text).toMatch(/Height “/)
    expect(text).toMatch(/Districts “Genre”.*first/)
    expect(text).toMatch(/Not used as height:.*Released_Year.*calendar year/)
    expect(text).toMatch(/Not used as label:.*Stars/)
  })
  it('produces a city with varied heights and several districts', () => {
    const city = buildCityModel(t, m)
    const hs = city.buildings.filter((b) => !b.missing).map((b) => b.height)
    expect(Math.min(...hs) / Math.max(...hs)).toBeLessThan(0.5)
    expect(city.districts.length).toBeGreaterThan(2)
  })
})

describe('recommendation: economy', () => {
  const rec = recommendMapping(economy())
  it('picks a skewed measure, groups by region, skips the constant year', () => {
    expect(rec.mapping.label).toBe('Country')
    expect(['Population', 'GDP (USD)']).toContain(rec.mapping.height.column)
    expect(rec.mapping.district).toBe('Region')
    expect(rec.reasons.join('\n')).toMatch(/Year.*calendar year/)
  })
  it('suggests log or quantile color for skewed columns', () => {
    const t = economy()
    const m = recommendMapping(t).mapping
    const colorCol = t.columns.find((c) => c.name === m.color)
    if (colorCol?.type === 'number' && ['Population', 'GDP (USD)'].includes(colorCol.name)) expect(m.colorScale).not.toBe('linear')
  })
})

describe('recommendation: inventory', () => {
  const rec = recommendMapping(inventory())
  it('skips the SKU and uses a quantity-like measure', () => {
    expect(rec.mapping.label).toBe('Product')
    expect(['Quantity', 'Unit price']).toContain(rec.mapping.height.column)
    expect(rec.mapping.height.column).not.toBe('SKU')
    expect(rec.reasons.join('\n')).toMatch(/SKU.*identifier/)
  })
  it('groups by a categorical column of moderate cardinality', () => expect(['Category', 'Warehouse']).toContain(rec.mapping.district))
})

describe('recommendation: staff (id, name, scores)', () => {
  const rec = recommendMapping(staff())
  it('labels by name, skips id/hire-year/bounded score for height', () => {
    expect(rec.mapping.label).toBe('Full name')
    expect(rec.mapping.height.column).toBe('Annual salary')
    expect(rec.mapping.district).toBe('Department')
  })
})

describe('recommendation: robustness', () => {
  it('is deterministic', () => {
    const t = movies()
    expect(recommendMapping(t)).toEqual(recommendMapping(t))
  })
  it('depends on shape, not on column names alone', () => {
    const t = economy()
    const renamed = { ...t, columns: t.columns.map((c, i) => ({ ...c, name: `col${i}` })) }
    const a = recommendMapping(t).mapping
    const b = recommendMapping(renamed).mapping
    expect(b.label).toBe('col0')
    expect(b.district).toBe('col1')
    expect(b.height.column).not.toBe('col2') // the constant year is still avoided by shape
    expect(a.label).toBe('Country')
  })
  it('falls back gracefully on a table with no numeric or categorical columns', () => {
    const t = csvTable([['a', 'b'], ...Array.from({ length: 12 }, (_, i) => [`x${i}`, `long unique text number ${i}`])])
    const rec = recommendMapping(t)
    expect(rec.mapping.height.column).toBeNull()
    expect(rec.mapping.district).toBeNull()
    expect(rec.reasons.length).toBeGreaterThan(0)
  })
})
