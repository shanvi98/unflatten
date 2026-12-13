import { formatDate, formatNumber } from '../core/format'
import { describeMapping } from '../core/describe'
import type { CityModel, Mapping } from '../core/types'
import { worldInfo, type World } from '../core/worlds'
import { THEMES } from '../world/themes'

interface Input {
  scene: HTMLCanvasElement
  model: CityModel
  mapping: Mapping
  world: World
  fileName: string
  shown: number
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > max && line) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}

/**
 * The scene plus a legend and mapping panel, so the picture explains itself.
 * Rows of your data are not included; only what the legend and mapping say.
 */
export async function composePng({ scene, model, mapping, world, fileName, shown }: Input): Promise<Blob> {
  const theme = THEMES[world]
  const W = scene.width
  const S = Math.max(1, W / 1200) // scale text with the picture
  const pad = 28 * S
  const sans = '"Inter Variable", Inter, system-ui, sans-serif'
  const serif = '"Fraunces Variable", Fraunces, Georgia, serif'
  const info = worldInfo(world)
  const bg = theme.dark ? '#0b121a' : '#f7f2e9'
  const fg = theme.dark ? '#e6edf5' : '#2b1a2e'
  const mute = theme.dark ? '#9fb0c2' : '#6a5d66'

  const measure = document.createElement('canvas').getContext('2d')!
  const colW = (W - pad * 3) / 2
  measure.font = `${13 * S}px ${sans}`
  const mapLines = describeMapping(mapping, model, world, fileName).flatMap((l) => wrap(measure, l, colW))
  const warn = model.notices.filter((n) => n.level === 'warn').flatMap((n) => wrap(measure, `⚠ ${n.message}`, W - pad * 2))
  const c = model.color
  const legendRows = c.kind === 'category' ? c.entries.length + (c.missingCount ? 1 : 0) : c.kind === 'numeric' ? 3 : 1
  const lh = 20 * S
  const rightH = (legendRows + 4 + model.height.ticks.length / 3) * lh
  const bodyH = Math.max(mapLines.length * lh, rightH)
  const H1 = 54 * S
  const panelH = H1 + bodyH + (warn.length ? warn.length * lh + pad * 0.5 : 0) + 44 * S

  const out = document.createElement('canvas')
  out.width = W
  out.height = scene.height + Math.ceil(panelH)
  const g = out.getContext('2d')!
  g.drawImage(scene, 0, 0)
  g.fillStyle = bg
  g.fillRect(0, scene.height, W, out.height - scene.height)
  let y = scene.height + pad + 4 * S

  g.fillStyle = fg
  g.font = `600 ${22 * S}px ${serif}`
  g.fillText(fileName, pad, y + 14 * S)
  g.font = `${12.5 * S}px ${sans}`
  g.fillStyle = mute
  g.fillText(`${info.name} · showing ${shown.toLocaleString()} of ${model.buildings.length.toLocaleString()} ${info.plural}`, pad, y + 34 * S)
  y += H1

  // Mapping (left)
  g.font = `${13 * S}px ${sans}`
  g.fillStyle = fg
  mapLines.forEach((l, i) => g.fillText(l, pad, y + i * lh + 12 * S))

  // Legend (right)
  const x0 = pad * 2 + colW
  let ry = y
  g.font = `600 ${12 * S}px ${sans}`
  g.fillStyle = mute
  g.fillText('LEGEND', x0, ry + 12 * S)
  ry += lh
  g.font = `${13 * S}px ${sans}`
  g.fillStyle = fg
  const ticks = model.height.ticks.map((t) => formatNumber(t.value, model.height.format, 'compact')).join('  ·  ')
  g.fillText(`Height scale  ${model.height.mapped ? ticks : '(uniform)'}`, x0, ry + 12 * S)
  ry += lh * 1.3
  if (c.kind === 'category') {
    for (const e of c.entries) {
      g.fillStyle = e.color
      g.fillRect(x0, ry + 1 * S, 14 * S, 14 * S)
      g.fillStyle = fg
      g.fillText(`${e.symbol}  ${e.label}  (${e.count.toLocaleString()})`, x0 + 22 * S, ry + 12 * S)
      ry += lh
    }
  } else if (c.kind === 'numeric' && c.stops) {
    const grad = g.createLinearGradient(x0, 0, x0 + colW * 0.7, 0)
    c.stops.forEach((s, i) => grad.addColorStop(i / (c.stops!.length - 1), s))
    g.fillStyle = grad
    g.fillRect(x0, ry, colW * 0.7, 14 * S)
    ry += lh
    g.fillStyle = fg
    const f = (v: number) => (c.isDate ? formatDate(v) : formatNumber(v, c.format, 'compact'))
    const sc = c.scale === 'log' ? ', log scale' : c.scale === 'quantile' ? ', quantile scale' : ''
    g.fillText(`${f(c.min ?? 0)}  →  ${f(c.max ?? 0)}   (${c.title}${sc})`, x0, ry + 12 * S)
    ry += lh
  } else {
    g.fillText('Color not mapped', x0, ry + 12 * S)
    ry += lh
  }
  if (c.missingCount) {
    g.fillStyle = mute
    g.fillText(`·  ${c.missingCount.toLocaleString()} with no colour value`, x0 + 22 * S, ry + 12 * S)
  }
  y += bodyH + pad * 0.4
  if (warn.length) {
    g.fillStyle = theme.dark ? '#ffd166' : '#8a4b00'
    warn.forEach((l, i) => g.fillText(l, pad, y + i * lh + 12 * S))
  }
  g.fillStyle = mute
  g.font = `${11 * S}px ${sans}`
  g.fillText(`Made with Unflatten · ${new Date().toISOString().slice(0, 10)} · values shown are from the current view`, pad, out.height - 14 * S)

  return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('The browser could not encode the image.'))), 'image/png'))
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export const safeName = (s: string) => s.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'unflatten'
