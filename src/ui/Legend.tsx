import { useState } from 'react'
import type { CityModel } from '../core/types'
import type { Filters } from '../core/filter'
import { formatDate, formatNumber } from '../core/format'

interface Props {
  model: CityModel
  filters: Filters
  onFilters: (f: Filters) => void
}

export function Legend({ model, filters, onFilters }: Props) {
  const { height: h, color: c } = model
  const [open, setOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia('(max-width: 820px), (max-height: 520px)').matches)
  const negatives = model.buildings.some((b) => b.negative)
  const plots = model.buildings.some((b) => b.missing)
  const fmtC = (v: number) => (c.isDate ? formatDate(v) : formatNumber(v, c.format, 'compact'))
  if (!open)
    return (
      <aside className="legend collapsed" aria-label="Legend">
        <div className="legend-head"><button aria-expanded={false} onClick={() => setOpen(true)}>Legend ▸</button></div>
      </aside>
    )
  return (
    <aside className="legend" aria-label="Legend">
      <div className="legend-head"><button aria-expanded onClick={() => setOpen(false)}>Legend ▾</button></div>
      <div className="legend-block">
        <h3 className="legend-title"><span aria-hidden>↕</span> Height · {h.title}</h3>
        <p className="legend-note">{h.detail}</p>
        {(negatives || plots) && (
          <ul className="legend-marks">
            {negatives && <li><span className="mark-cap" aria-hidden>▼</span> negative value (height = magnitude)</li>}
            {plots && <li><span className="mark-hatch" aria-hidden /> value missing (not zero)</li>}
          </ul>
        )}
      </div>
      <div className="legend-block">
        <h3 className="legend-title"><span aria-hidden>◐</span> Color · {c.title}</h3>
        {c.kind === 'numeric' && c.stops && (
          <>
            <div className="ramp" style={{ background: `linear-gradient(90deg, ${c.stops.join(',')})` }} role="img" aria-label={`Gradient from ${fmtC(c.min ?? 0)} to ${fmtC(c.max ?? 0)}`} />
            {c.ticks && c.ticks.length > 0 && (
              <div className="ramp-ticks" aria-hidden>
                {c.ticks.map((k) => <span key={k.t} style={{ left: `${k.t * 100}%` }}>{fmtC(k.value)}</span>)}
              </div>
            )}
            <div className="ramp-ends"><span>{fmtC(c.min ?? 0)}</span><span>{fmtC(c.max ?? 0)}</span></div>
            {c.scale && c.scale !== 'linear' && <p className="legend-note">{c.scaleNote}</p>}
          </>
        )}
        {c.kind === 'category' && (
          <ul className="entries">
            {c.entries.map((e) => {
              const on = !filters.hiddenColors.includes(e.label)
              return (
                <li key={e.label}>
                  <button
                    className={`entry${on ? '' : ' off'}`}
                    aria-pressed={on}
                    title={on ? 'Click to hide these buildings' : 'Click to show these buildings'}
                    onClick={() => onFilters({ ...filters, hiddenColors: on ? [...filters.hiddenColors, e.label] : filters.hiddenColors.filter((x) => x !== e.label) })}
                  >
                    <span className="swatch" style={{ background: e.color }} aria-hidden>{e.symbol}</span>
                    <span className="entry-label">{e.label}</span>
                    <span className="entry-n">{e.count}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {c.kind === 'none' && <p className="legend-note">All buildings share one color.</p>}
        {c.missingCount > 0 && <p className="legend-note"><span className="swatch small" style={{ background: '#cdc6b8' }} aria-hidden>·</span> {c.missingCount} with no color value</p>}
      </div>
      {model.linkInfo && model.links.length > 0 && (
        <div className="legend-block">
          <h3 className="legend-title"><span aria-hidden>↗</span> Links · {model.linkInfo.isCount ? 'rows' : model.linkInfo.title}</h3>
          <p className="legend-note">
            Arrows point from source to target. Thicker = {model.linkInfo.isCount ? 'more rows' : 'larger sum'}; the thickest is {model.linkInfo.isCount ? `${model.linkInfo.max.toLocaleString()} rows` : formatNumber(model.linkInfo.max, model.linkInfo.format)}. {model.linkInfo.shown.toLocaleString()} drawn.
          </p>
        </div>
      )}
      <details className="legend-block">
        <summary>How to read this</summary>
        <ul className="explain">{model.explanations.map((e) => <li key={e}>{e}</li>)}</ul>
      </details>
    </aside>
  )
}
