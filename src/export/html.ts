import viewerJs from './viewer.js?raw'
import { describeMapping } from '../core/describe'
import { formatDate, formatNumber } from '../core/format'
import type { CityModel, Mapping } from '../core/types'
import { worldInfo, type World } from '../core/worlds'
import { THEMES } from '../world/themes'

interface Input {
  model: CityModel
  mapping: Mapping
  world: World
  fileName: string
  /** Which buildings to include (the current filter). */
  visible: boolean[]
}

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Safe to embed inside <script type="application/json">. */
const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/**
 * One self-contained HTML file: the scene, legend, mapping notes and a data table.
 * It contains only the values shown (labels, the height value, the colour value, district) — not your original columns.
 * It makes no network requests.
 */
export function buildStandaloneHtml({ model, mapping, world, fileName, visible }: Input): string {
  const info = worldInfo(world)
  const theme = THEMES[world]
  const keep = model.buildings.filter((b) => visible[b.id] !== false)
  const remap = new Map(keep.map((b, i) => [b.id, i]))
  const c = model.color
  const fmtColor = (v: string | number | null) => {
    if (v === null) return ''
    if (typeof v === 'string') return v
    return c.isDate ? formatDate(v) : formatNumber(v, c.format)
  }
  const links = model.links
    .filter((l) => remap.has(l.from) && remap.has(l.to))
    .map((l) => ({ a: remap.get(l.from)!, b: remap.get(l.to)!, w: l.weight, t: formatNumber(l.weight, model.linkInfo?.format ?? { prefix: '', suffix: '' }) + (model.linkInfo?.isCount ? ' rows' : '') }))
  const data = {
    world,
    noun: info.noun,
    heightTitle: model.height.title,
    colorTitle: c.title,
    theme: { bg: theme.bg, ink: theme.ink, pad: theme.pad, line: theme.line, link: theme.link, cap: theme.cap, dark: theme.dark, topExtra: theme.topExtra },
    extent: model.extent,
    districts: model.districts.map((d) => ({ n: d.name || '—', cx: d.cx, cz: d.cz, w: d.width, d: d.depth })),
    linkMax: model.linkInfo?.max ?? 0,
    links,
    buildings: keep.map((b) => ({
      l: b.label,
      v: b.value === null ? 'missing' : formatNumber(b.value, model.height.format),
      h: b.height,
      n: b.negative,
      m: b.missing,
      c: b.color,
      s: b.symbol,
      ct: b.colorKey || fmtColor(b.colorValue),
      dn: model.districts[b.district]?.name ?? '',
      x: b.x,
      z: b.z,
    })),
  }

  const legendColor =
    c.kind === 'category'
      ? `<ul class="sw">${c.entries.map((e) => `<li><i style="background:${esc(e.color)}"></i><b>${esc(e.symbol)}</b> ${esc(e.label)} <span>${e.count.toLocaleString()}</span></li>`).join('')}${c.missingCount ? `<li><i class="miss"></i><b>·</b> no value <span>${c.missingCount.toLocaleString()}</span></li>` : ''}</ul>`
      : c.kind === 'numeric' && c.stops
        ? `<div class="ramp" style="background:linear-gradient(90deg,${c.stops.map(esc).join(',')})"></div><div class="rl"><span>${esc(c.isDate ? formatDate(c.min ?? 0) : formatNumber(c.min ?? 0, c.format, 'compact'))}</span><span>${esc(c.isDate ? formatDate(c.max ?? 0) : formatNumber(c.max ?? 0, c.format, 'compact'))}</span></div>${c.scale && c.scale !== 'linear' ? `<p class="mute">${esc(c.scaleNote ?? '')}${c.ticks?.length ? ` Marks: ${esc(c.ticks.map((k) => (c.isDate ? formatDate(k.value) : formatNumber(k.value, c.format, 'compact'))).join(' · '))}.` : ''}</p>` : ''}`
        : '<p class="mute">Color is not mapped.</p>'

  const ticks = model.height.mapped ? model.height.ticks.map((t) => esc(formatNumber(t.value, model.height.format, 'compact'))).join(' · ') : ''
  const rows = keep
    .map((b) => `<tr><td>${esc(b.label)}</td><td>${esc(b.value === null ? 'missing' : formatNumber(b.value, model.height.format))}</td><td>${esc(b.symbol)} ${esc(b.colorKey || fmtColor(b.colorValue))}</td><td>${esc(model.districts[b.district]?.name ?? '')}</td></tr>`)
    .join('')
  const mapLines = describeMapping(mapping, model, world, fileName)
  const title = `${fileName} — ${info.name}`

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{--bg:${theme.dark ? '#0b121a' : '#f7f2e9'};--fg:${theme.dark ? '#e6edf5' : '#2b1a2e'};--mute:${theme.dark ? '#9fb0c2' : '#6a5d66'};--line:${theme.dark ? '#26384a' : '#e0d6c4'};--card:${theme.dark ? '#111c28' : '#fffaf1'}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{padding:14px 18px;border-bottom:1px solid var(--line)}h1{font:600 20px Georgia,serif;margin:0}header p{margin:2px 0 0;color:var(--mute);font-size:12.5px}
main{display:grid;grid-template-columns:1fr 320px;min-height:calc(100vh - 70px)}@media(max-width:820px){main{grid-template-columns:1fr}}
.stage{position:relative;min-height:60vh}#cv{width:100%;height:100%;min-height:60vh;display:block;touch-action:none;outline-offset:-3px}
.bar{position:absolute;top:10px;left:10px;display:flex;gap:6px;flex-wrap:wrap}.bar button{font:inherit;padding:5px 10px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}
#tip{position:absolute;max-width:230px;white-space:pre-line;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12.5px;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,.2)}
aside{padding:14px 16px;border-left:1px solid var(--line);overflow:auto}@media(max-width:820px){aside{border-left:0;border-top:1px solid var(--line)}}
h2{font:600 11px system-ui;letter-spacing:.1em;text-transform:uppercase;color:var(--mute);margin:16px 0 6px}h2:first-child{margin-top:0}
.sw{list-style:none;margin:0;padding:0}.sw li{display:flex;gap:8px;align-items:center;padding:2px 0}.sw i{width:14px;height:14px;border-radius:3px;display:inline-block}.sw .miss{background:repeating-linear-gradient(45deg,#9aa3b8,#9aa3b8 3px,#3c4358 3px,#3c4358 5px)}.sw span{margin-left:auto;color:var(--mute)}
.ramp{height:12px;border-radius:6px}.rl{display:flex;justify-content:space-between;color:var(--mute);font-size:12px}.mute,li.n{color:var(--mute)}
#detail{white-space:pre-line;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px;min-height:60px}
ul.plain{margin:0;padding-left:18px}details{margin:14px 18px}summary{cursor:pointer}table{border-collapse:collapse;width:100%;font-size:12.5px}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--line)}
</style></head><body>
<header><h1>${esc(fileName)}</h1><p>${esc(info.name)} · ${keep.length.toLocaleString()} of ${model.buildings.length.toLocaleString()} ${esc(info.plural)} · exported ${esc(new Date().toISOString().slice(0, 10))}</p></header>
<main>
<div class="stage"><canvas id="cv" tabindex="0" aria-label="${esc(`${info.name} built from ${fileName}. Use arrow keys to step through ${info.plural}; the data table below has the same values.`)}"></canvas>
<div class="bar"><button id="b-in" aria-label="Zoom in">＋</button><button id="b-out" aria-label="Zoom out">−</button><button id="b-iso">Angled</button><button id="b-plan">Plan</button><button id="b-reset">Reset</button></div>
<div id="tip" hidden></div></div>
<aside>
<h2>Selected</h2><div id="detail" aria-live="polite"></div>
<h2>Height · ${esc(model.height.title)}</h2><p>${esc(model.height.detail)} ${esc(info.heightNote)}</p>${ticks ? `<p class="mute">Scale: ${ticks}</p>` : ''}
<h2>Color · ${esc(c.title)}</h2>${legendColor}
<h2>How this was made</h2><ul class="plain">${mapLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
${model.notices.length ? `<h2>Notes</h2><ul class="plain">${model.notices.map((n) => `<li>${esc(n.message)}</li>`).join('')}</ul>` : ''}
<h2>Reading the picture</h2><ul class="plain">${model.explanations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
<p class="mute">Drag to rotate · Shift-drag to pan · scroll to zoom. This file works offline and contains only the values shown here, not your original spreadsheet.</p>
</aside></main>
<details><summary>Data table (${keep.length.toLocaleString()} ${esc(info.plural)})</summary><table><thead><tr><th>Label</th><th>${esc(model.height.title)}</th><th>${esc(c.title)}</th><th>District</th></tr></thead><tbody>${rows}</tbody></table></details>
<script type="application/json" id="unflatten-data">${jsonForScript(data)}</script>
<script>${viewerJs.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`
}
