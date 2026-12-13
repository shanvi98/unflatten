import { useEffect, useMemo, useRef, useState } from 'react'
import type { CityModel, Table } from '../core/types'
import { displayCell, formatNumber } from '../core/format'
import { colorNum } from './Tooltip'

interface Props {
  model: CityModel
  table: Table
  visible: boolean[]
  selectedId: number | null
  onSelect: (id: number) => void
}

type SortKey = 'label' | 'value' | 'color' | 'district' | `col:${number}`
const PAGE = 100

export function DataTable({ model, table, visible, selectedId, onSelect }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'value', dir: -1 })
  const [limit, setLimit] = useState(PAGE)
  const selRef = useRef<HTMLTableRowElement>(null)
  const recordMode = !model.stats.aggregated
  const hl = model.height

  const rows = useMemo(() => {
    const ids = model.buildings.filter((b) => visible[b.id] !== false).map((b) => b.id)
    const val = (id: number): string | number | null => {
      const b = model.buildings[id]
      switch (sort.key) {
        case 'label': return b.label
        case 'value': return b.value
        case 'color': return b.colorValue
        case 'district': return model.districts[b.district].name
        default: {
          const col = table.columns[Number(sort.key.slice(4))]
          const r = b.rows[0]
          return col.type === 'number' || col.type === 'date' ? col.nums[r] : col.strs[r]
        }
      }
    }
    return ids.sort((a, b) => {
      const va = val(a)
      const vb = val(b)
      if (va === null && vb === null) return a - b
      if (va === null) return 1 // missing always last
      if (vb === null) return -1
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true })
      return c * sort.dir || a - b
    })
  }, [model, table, visible, sort])

  useEffect(() => setLimit(PAGE), [model, visible, sort])
  useEffect(() => { selRef.current?.scrollIntoView({ block: 'nearest' }) }, [selectedId])

  const th = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} key={key}>
      <button className="th-btn" onClick={() => setSort((s) => (s.key === key ? { key, dir: (-s.dir) as 1 | -1 } : { key, dir: key === 'value' ? -1 : 1 }))}>
        {label} {sort.key === key ? (sort.dir === 1 ? '↑' : '↓') : ''}
      </button>
    </th>
  )

  return (
    <div className="table-wrap">
      <p className="muted small" aria-live="polite">{rows.length.toLocaleString()} of {model.buildings.length.toLocaleString()} buildings{rows.length > limit ? ` · showing ${limit}` : ''}. Select a row to inspect it in the scene.</p>
      <div className="table-scroll tall">
        <table className="data">
          <thead>
            <tr>
              <th aria-label="Color symbol">{model.color.kind === 'category' ? '◐' : ''}</th>
              {!recordMode && th('label', 'Group')}
              {!recordMode && hl.mapped && th('value', hl.title)}
              {!recordMode && model.color.kind !== 'none' && th('color', model.color.title)}
              {!recordMode && model.districts.length > 1 && th('district', 'District')}
              {!recordMode && <th>Rows</th>}
              {recordMode && table.columns.map((c) => th(c.name === hl.column ? 'value' : `col:${c.index}`, `${c.name}${c.name === hl.column ? ' ↕' : c.name === model.color.title && model.color.kind !== 'none' ? ' ◐' : ''}`))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((id) => {
              const b = model.buildings[id]
              const sel = id === selectedId
              return (
                <tr
                  key={id}
                  ref={sel ? selRef : undefined}
                  className={sel ? 'sel' : ''}
                  tabIndex={0}
                  aria-selected={sel}
                  onClick={() => onSelect(id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id) } }}
                >
                  <td><span className="swatch small" style={{ background: b.color }} aria-hidden>{b.symbol}</span></td>
                  {!recordMode && <td className="strong">{b.label}</td>}
                  {!recordMode && hl.mapped && <td className={`num${b.value === null ? ' empty' : ''}`}>{b.value === null ? 'missing' : formatNumber(b.value, hl.format)}{b.negative ? ' ▼' : ''}</td>}
                  {!recordMode && model.color.kind !== 'none' && <td className={b.colorValue === null ? 'empty' : ''}>{b.colorValue === null ? 'missing' : typeof b.colorValue === 'number' ? colorNum(model, b.colorValue) : b.colorValue}</td>}
                  {!recordMode && model.districts.length > 1 && <td>{model.districts[b.district].name}</td>}
                  {!recordMode && <td className="num">{b.rows.length.toLocaleString()}</td>}
                  {recordMode && table.columns.map((c) => (
                    <td key={c.index} className={`${displayCell(table, c, b.rows[0]) === '—' ? 'empty' : ''}${c.type === 'number' ? ' num' : ''}`}>
                      {displayCell(table, c, b.rows[0])}{c.name === hl.column && b.negative ? ' ▼' : ''}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <button className="btn small" onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more</button>}
    </div>
  )
}
