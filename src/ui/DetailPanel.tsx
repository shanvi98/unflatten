import type { CityModel, Table } from '../core/types'
import { formatCell, formatNumber } from '../core/format'
import { Written, colorNum } from './Tooltip'

interface Props {
  model: CityModel
  table: Table
  id: number
  onClose: () => void
  onFocus: () => void
  onStep: (dir: 1 | -1) => void
}

export function DetailPanel({ model, table, id, onClose, onFocus, onStep }: Props) {
  const b = model.buildings[id]
  if (!b) return null
  const hl = model.height
  const shownRows = b.rows.slice(0, 8)
  return (
    <div className="detail" aria-live="polite">
      <div className="panel-head">
        <h2 className="h4">Selected</h2>
        <button className="link-btn" onClick={onClose} aria-label="Clear selection">Clear ✕</button>
      </div>
      <h3 className="detail-title">{b.symbol && <span className="sym" style={{ color: b.color }}>{b.symbol}</span>} {b.label}</h3>
      <dl className="kv">
        {hl.mapped && (
          <>
            <dt>{hl.title}</dt>
            <dd>{b.value === null ? 'missing — shown as a flat plot' : formatNumber(b.value, hl.format)}{b.negative ? '  ▼ negative' : ''}{b.value !== null && <Written text={b.valueText} shown={formatNumber(b.value, hl.format)} />}</dd>
          </>
        )}
        {model.color.kind !== 'none' && (
          <>
            <dt>{model.color.title}</dt>
            <dd>{b.colorValue === null ? 'missing' : typeof b.colorValue === 'number' ? colorNum(model, b.colorValue) : b.colorValue}{b.rows.length > 1 && model.color.kind === 'numeric' ? ' (mean)' : b.rows.length > 1 ? ' (most common)' : ''}</dd>
          </>
        )}
        {model.districts.length > 1 && (<><dt>District</dt><dd>{model.districts[b.district].name}</dd></>)}
      </dl>
      {model.links.length > 0 && <LinkList model={model} id={id} />}
      <div className="btn-row">
        <button className="btn small" onClick={() => onStep(-1)} aria-label="Previous building">←</button>
        <button className="btn small" onClick={onFocus}>Focus camera</button>
        <button className="btn small" onClick={() => onStep(1)} aria-label="Next building">→</button>
      </div>
      <h4 className="h5">Original values{b.rows.length > 1 ? ` · ${b.rows.length.toLocaleString()} rows${b.rows.length > shownRows.length ? ` (first ${shownRows.length})` : ''}` : ''}</h4>
      {b.rows.length === 1 ? (
        <dl className="kv orig">
          {table.columns.map((c) => (
            <div key={c.name} className="kv-row">
              <dt>{c.name}</dt>
              <dd className={table.raw.rows[b.rows[0]][c.index] === '' ? 'empty' : ''}>
                {table.raw.rows[b.rows[0]][c.index] === '' ? 'missing' : table.raw.rows[b.rows[0]][c.index]}
                {c.type === 'number' && table.raw.rows[b.rows[0]][c.index] !== '' && c.nums[b.rows[0]] === null && ' (not a number)'}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="table-scroll small-scroll">
          <table className="data compact">
            <thead><tr>{table.columns.map((c) => <th key={c.name}>{c.name}</th>)}</tr></thead>
            <tbody>
              {shownRows.map((r) => (
                <tr key={r}>{table.columns.map((c) => <td key={c.name}>{formatCell(c, r)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function LinkList({ model, id }: { model: CityModel; id: number }) {
  const info = model.linkInfo
  if (!info) return null
  const fmt = (w: number) => (info.isCount ? `${w.toLocaleString()} row${w === 1 ? '' : 's'}` : formatNumber(w, info.format))
  const out = model.links.filter((l) => l.from === id).slice(0, 6)
  const inn = model.links.filter((l) => l.to === id).slice(0, 6)
  if (!out.length && !inn.length) return <p className="muted small">No links from or to this one.</p>
  return (
    <div className="links-list">
      <h4 className="h5">Links · {info.isCount ? 'rows' : info.title}</h4>
      <ul>
        {out.map((l) => <li key={'o' + l.to}>→ {model.buildings[l.to].label} <span>{fmt(l.weight)}</span></li>)}
        {inn.map((l) => <li key={'i' + l.from}>← {model.buildings[l.from].label} <span>{fmt(l.weight)}</span></li>)}
      </ul>
    </div>
  )
}
