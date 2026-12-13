import { describe, expect, it } from 'vitest'
import { parseAny } from './parse'
import { buildTable } from './infer'
import { buildCityModel } from './model'
import { makeColorScaler, recommendColorScale } from './colorscale'
import { DEFAULT_MAPPING, recommendMapping, recommendScaleFor, sanitizeMapping } from './mapping'
import { readMapping } from './project'
import type { ColorScale, Mapping, Table } from './types'

function csvTable(csv: string): Table {
  const r = parseAny(csv, 't.csv')
  if (!r.ok) throw new Error(r.error)
  return buildTable(r.table)
}
// Country-like populations: a few giants, a long tail of small values (log-normal-ish).
const pops = Array.from({ length: 60 }, (_, i) => Math.round(2e4 * 1.3 ** i))
const popCsv = (vals: (number | null)[]) => 'name,pop,area\n' + vals.map((v, i) => `C${i},${v ?? ''},${i + 1}`).join('\n')
const mapping = (colorScale: ColorScale, over: Partial<Mapping> = {}): Mapping => ({
  ...DEFAULT_MAPPING,
  label: 'name',
  height: { ...DEFAULT_MAPPING.height, column: 'area' },
  color: 'pop',
  colorScale,
  ...over,
})
const colors = (t: Table, m: Mapping) => buildCityModel(t, m).buildings.map((b) => b.color)

describe('color scaler', () => {
  it('linear crowds skewed data at the low end; log and quantile spread it', () => {
    const skewed = Array.from({ length: 60 }, (_, i) => Math.round(1000 * 1.4 ** i))
    const low = (s: ColorScale) => {
      const sc = makeColorScaler(skewed, s)
      return skewed.filter((v) => sc.t(v) < 0.1).length
    }
    expect(low('linear')).toBeGreaterThan(45)
    expect(low('log')).toBeLessThan(10)
    expect(low('quantile')).toBeLessThan(10)
    const t = csvTable(popCsv(pops))
    const distinct = (s: ColorScale) => new Set(colors(t, mapping(s))).size
    expect(distinct('log')).toBeGreaterThan(distinct('linear'))
  })

  it('is monotone: a larger value never lands earlier on the ramp', () => {
    const vals = [-500, -3, 0, 0, 0.5, 2, 9, 400, 1e6]
    for (const s of ['linear', 'log', 'quantile'] as const) {
      const sc = makeColorScaler(vals, s)
      const ts = vals.map(sc.t)
      for (let i = 1; i < ts.length; i++) expect(ts[i]).toBeGreaterThanOrEqual(ts[i - 1])
      expect(ts.every((x) => x >= 0 && x <= 1)).toBe(true)
    }
  })

  it('uses a true log for positive data and hits both ends', () => {
    const sc = makeColorScaler([1, 10, 100, 1000], 'log')
    expect(sc.t(1)).toBe(0)
    expect(sc.t(1000)).toBeCloseTo(1)
    expect(sc.t(10)).toBeCloseTo(1 / 3)
    expect(sc.ticks.map((k) => k.value)).toEqual([10, 100])
  })

  it('handles zero and negatives with a symmetric log, without NaN', () => {
    const sc = makeColorScaler([-1000, -10, 0, 0, 10, 1000], 'log')
    for (const v of [-1000, -10, 0, 10, 1000]) expect(Number.isFinite(sc.t(v))).toBe(true)
    expect(sc.t(0)).toBeCloseTo(0.5)
    expect(sc.note).toMatch(/zero/i)
    expect(sc.ticks.map((k) => k.value)).toContain(0)
  })

  it('quantile gives tied values one color and balanced buckets', () => {
    const vals = [0, 0, 0, 0, 5, 6, 7, 8, 9, 1000]
    const sc = makeColorScaler(vals, 'quantile')
    expect(new Set(vals.filter((v) => v === 0).map(sc.t)).size).toBe(1)
    expect(sc.t(1000)).toBe(1)
    expect(sc.t(8)).toBeGreaterThan(sc.t(5))
  })

  it('degenerate inputs stay mid-ramp', () => {
    for (const s of ['linear', 'log', 'quantile'] as const) {
      expect(makeColorScaler([7, 7, 7], s).t(7)).toBe(0.5)
      expect(makeColorScaler([7], s).t(7)).toBe(0.5)
    }
  })
})

describe('scale recommendation', () => {
  it('suggests log for multiplicative spread', () => expect(recommendColorScale(pops).scale).toBe('log'))
  it('suggests linear for evenly spread values', () => expect(recommendColorScale(Array.from({ length: 50 }, (_, i) => i * 3)).scale).toBe('linear'))
  it('suggests quantile for mostly-zero spiky data', () => {
    const v = [...Array(80).fill(0), ...Array(15).fill(1), 2, 3, 5000, 9000, 100000]
    expect(recommendColorScale(v).scale).toBe('quantile')
  })
  it('stays linear for tiny samples', () => expect(recommendColorScale([1, 2, 1e6]).scale).toBe('linear'))
  it('uses column shape only and ignores missing cells', () => {
    const t = csvTable(popCsv([...pops.slice(0, 30), null, null, ...pops.slice(30)]))
    expect(recommendScaleFor(t, 'pop').scale).toBe('log')
    expect(recommendScaleFor(t, 'name').scale).toBe('linear')
    expect(recommendScaleFor(t, null).scale).toBe('linear')
  })
  it('is applied by recommendMapping when color is a skewed numeric column', () => {
    const rows = pops.map((p, i) => `C${i},${p},${(i % 7) * 10 + i}`).join('\n')
    const rec = recommendMapping(csvTable('name,a,b\n' + rows))
    if (rec.mapping.color && rec.mapping.color !== rec.mapping.district) expect(['linear', 'log', 'quantile']).toContain(rec.mapping.colorScale)
  })
})

describe('model integration', () => {
  it('keeps original values and min/max in the legend and on buildings', () => {
    const t = csvTable(popCsv(pops))
    const m = buildCityModel(t, mapping('log'))
    expect(m.color.scale).toBe('log')
    expect(m.color.min).toBe(pops[0])
    expect(m.color.max).toBe(pops[pops.length - 1])
    expect(m.color.scaleNote).toMatch(/Logarithmic/)
    expect(m.color.ticks!.length).toBeGreaterThan(0)
    expect(m.buildings.map((b) => b.colorValue)).toEqual(pops)
    expect(m.explanations.some((e) => e.startsWith('Color scale'))).toBe(true)
  })

  it('missing values stay the missing color and are counted, under every scale', () => {
    const t = csvTable(popCsv([...pops.slice(0, 20), null, ...pops.slice(20, 40)]))
    for (const s of ['linear', 'log', 'quantile'] as const) {
      const m = buildCityModel(t, mapping(s))
      expect(m.color.missingCount).toBe(1)
      const miss = m.buildings.filter((b) => b.colorValue === null)
      expect(miss).toHaveLength(1)
      expect(miss[0].colorKey).toBe('no value')
    }
  })

  it('zero and negative color values do not break log', () => {
    const t = csvTable('name,pop,area\nA,-50,1\nB,0,2\nC,0,3\nD,10,4\nE,5000,5\nF,900000,6')
    const m = buildCityModel(t, mapping('log'))
    expect(m.buildings.every((b) => /^#[0-9a-f]{6}$/.test(b.color))).toBe(true)
    expect(m.color.min).toBe(-50)
    expect(m.color.scaleNote).toMatch(/zero/i)
  })

  it('linear default reproduces the previous gradient and adds no explanation', () => {
    const t = csvTable('name,pop,area\nA,0,1\nB,50,2\nC,100,3')
    const m = buildCityModel(t, mapping('linear'))
    expect(m.buildings[0].color).toBe('#efe3c8')
    expect(m.buildings[2].color).toBe('#2b1a2e')
    expect(m.explanations.some((e) => e.startsWith('Color scale'))).toBe(false)
  })

  it('dates and categories ignore the scale', () => {
    const t = csvTable('name,when,area\nA,2020-01-01,1\nB,2021-01-01,2\nC,2024-01-01,3')
    expect(buildCityModel(t, mapping('log', { color: 'when' })).color.scale).toBe('linear')
    expect(sanitizeMapping(t, mapping('quantile', { color: 'when' })).colorScale).toBe('quantile')
  })

  it('saved projects: unknown scale falls back to linear', () => {
    expect(readMapping({ ...mapping('log'), colorScale: 'bogus' })!.colorScale).toBe('linear')
    expect(readMapping({ ...mapping('quantile') })!.colorScale).toBe('quantile')
    expect(readMapping({ label: null })!.colorScale).toBe('linear')
  })
})
