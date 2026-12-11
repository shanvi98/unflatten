import { formatDate, formatNumber } from './format'
import type { CityModel, Mapping } from './types'
import { worldInfo, type World } from './worlds'

/** Plain-language lines describing how the data became this picture. Used by exports and the legend. */
export function describeMapping(mapping: Mapping, model: CityModel, world: World, fileName: string): string[] {
  const w = worldInfo(world)
  const lines: string[] = []
  lines.push(`${w.name} world · ${model.stats.sourceRows.toLocaleString()} rows from ${fileName}`)
  lines.push(
    mapping.aggregateBy
      ? `One ${w.noun} per distinct “${mapping.aggregateBy}” (${model.buildings.length.toLocaleString()} ${w.plural}).`
      : `One ${w.noun} per row${model.stats.sampled ? ' (a labelled sample — not every row)' : ''}; label: ${mapping.label ? `“${mapping.label}”` : 'row number'}.`,
  )
  lines.push(`Height: ${model.height.title}. ${model.height.detail} ${w.heightNote}`)
  const c = model.color
  if (c.kind === 'none') lines.push('Color: not mapped.')
  else if (c.kind === 'numeric') {
    const f = (v: number) => (c.isDate ? formatDate(v) : formatNumber(v, c.format, 'compact'))
    lines.push(`Color: “${c.title}”, gradient from ${f(c.min ?? 0)} to ${f(c.max ?? 0)}.`)
  } else lines.push(`Color: “${c.title}”, ${c.entries.length} categories, each with its own symbol.`)
  if (mapping.district) lines.push(`Districts: grouped by “${mapping.district}” (position only, not a relationship).`)
  if (model.linkInfo)
    lines.push(`Links: “${mapping.link.source}” → “${mapping.link.target}”, ${model.linkInfo.isCount ? 'counted by rows' : `weighted by sum of “${model.linkInfo.title}”`}; ${model.linkInfo.shown.toLocaleString()} drawn.`)
  return lines
}
