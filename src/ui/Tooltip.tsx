import type { CityModel, Table } from '../core/types'
import { formatNumber } from '../core/format'
import { useHover } from './hoverStore'

export function Tooltip({ model, table }: { model: CityModel; table: Table }) {
  const h = useHover()
  if (!h) return null
  const b = model.buildings[h.id]
  if (!b) return null
  const left = Math.min(h.x + 16, window.innerWidth - 240)
  const top = Math.min(h.y + 16, window.innerHeight - 120)
  const hl = model.height
  return (
    <div className="tooltip" style={{ left, top }} role="status">
      <div className="tooltip-title">{b.label}</div>
      <dl>
        {hl.mapped && (
          <>
            <dt>{hl.title}</dt>
            <dd>
              {b.value === null ? 'missing' : formatNumber(b.value, hl.format)}{b.negative ? ' ▼ negative' : ''}
              {b.value !== null && <Written text={b.valueText} shown={formatNumber(b.value, hl.format)} />}
            </dd>
          </>
        )}
        {model.color.kind !== 'none' && (
          <>
            <dt>{model.color.title}</dt>
            <dd>
              {b.symbol && <span className="sym" style={{ color: b.color }}>{b.symbol} </span>}
              {b.colorValue === null ? 'missing' : typeof b.colorValue === 'number' ? colorNum(model, b.colorValue) : b.colorValue}
              {typeof b.colorValue === 'number' && <Written text={b.colorText} shown={colorNum(model, b.colorValue)} />}
            </dd>
          </>
        )}
        {b.rows.length > 1 && (
          <>
            <dt>Rows</dt>
            <dd>{b.rows.length.toLocaleString()}</dd>
          </>
        )}
        {model.districts.length > 1 && (
          <>
            <dt>District</dt>
            <dd>{model.districts[b.district].name}</dd>
          </>
        )}
      </dl>
      <div className="tooltip-hint">Click for all values · {table.fileName}</div>
    </div>
  )
}

/** The cell as the data wrote it, when that differs from the normalized value shown. */
export function Written({ text, shown }: { text: string | null; shown: string }) {
  if (!text || text.replace(/\s/g, '') === shown.replace(/\s/g, '')) return null
  return <span className="written"> · as written: {text}</span>
}

export function colorNum(model: CityModel, v: number): string {
  if (model.color.isDate) return new Date(v).toISOString().slice(0, 10)
  return formatNumber(v, model.color.format)
}
