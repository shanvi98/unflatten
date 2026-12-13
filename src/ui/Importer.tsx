import { useRef, useState } from 'react'
import { UNIT_CHOICES } from '../core/units'
import { buildTable } from '../core/infer'
import { profileColumn } from '../core/profile'
import type { ColumnType, Overrides, RawTable } from '../core/types'
import { LIMITS } from '../core/types'

const TYPES: { v: ColumnType; label: string }[] = [
  { v: 'number', label: 'Number' },
  { v: 'category', label: 'Category' },
  { v: 'date', label: 'Date' },
  { v: 'text', label: 'Text' },
]

export function ColumnTypes({ raw, overrides, onChange }: { raw: RawTable; overrides: Overrides; onChange: (o: Overrides) => void }) {
  const table = buildTable(raw, overrides)
  return (
    <div className="type-grid" role="table" aria-label="Inferred column types">
      {table.columns.map((c) => {
        const p = profileColumn(c)
        const overridden = overrides[c.name] !== undefined
        const ov = overrides[c.name]
        const unitChoice = ov?.startsWith('unit:') ? ov.slice(5) : 'auto'
        return (
          <div className="type-row" role="row" key={c.name}>
            <div role="cell" className="type-name" title={c.name}>{c.name}</div>
            <div role="cell">
              <select
                aria-label={`Type of ${c.name}`}
                value={c.type}
                onChange={(e) => onChange({ ...overrides, [c.name]: e.target.value as ColumnType })}
              >
                {TYPES.map((t) => (
                  <option key={t.v} value={t.v}>{t.label}{!overridden && t.v === c.type ? ' (detected)' : ''}</option>
                ))}
              </select>
            </div>
            <div role="cell" className="type-meta">
              {p.missing > 0 ? `${p.missing} missing` : 'complete'}
              {c.unit && <span> · unit {c.unit.label}{c.unit.converted ? ' (converted)' : ''}{c.unit.override ? ' (chosen)' : ''}</span>}
              {(c.conflicts ?? 0) > 0 && <span className="warn-text"> · {c.conflicts} in a different unit, left out</span>}
              {c.unparseable - (c.conflicts ?? 0) > 0 && <span className="warn-text"> · {c.unparseable - (c.conflicts ?? 0)} unreadable as {c.type}</span>}
              {c.type === 'number' && (
                <select
                  className="unit-select"
                  aria-label={`Unit of ${c.name}`}
                  value={unitChoice}
                  onChange={(e) => {
                    const next = { ...overrides }
                    // Choosing "auto" keeps the column a number but lets the unit be detected again.
                    next[c.name] = e.target.value === 'auto' ? 'number' : (`unit:${e.target.value}` as const)
                    onChange(next)
                  }}
                >
                  <option value="auto">Unit: {c.unit && !c.unit.override ? `${c.unit.label} (detected)` : 'auto'}</option>
                  <option value="none">No unit (plain numbers)</option>
                  {UNIT_CHOICES.map((g) => (
                    <optgroup key={g.group} label={g.group}>
                      {g.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </optgroup>
                  ))}
                </select>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

interface Props {
  error: string | null
  pending: { raw: RawTable; warnings: string[] } | null
  onFile: (file: File) => void
  onBuild: (overrides: Overrides) => void
  onBack: () => void
  onDemo: () => void
}

export function Importer({ error, pending, onFile, onBuild, onBack, onDemo }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [overrides, setOverrides] = useState<Overrides>({})
  const raw = pending?.raw
  const table = raw ? buildTable(raw, overrides) : null

  return (
    <main className="import page">
      <button className="link-btn" onClick={onBack}>← Back</button>
      <h1 className="display-sm">Bring a spreadsheet.</h1>
      <p className="lede">Your file is read by your browser and never uploaded. Limits: {LIMITS.maxFileBytes / 1048576} MB, {LIMITS.maxRows.toLocaleString()} rows, {LIMITS.maxColumns} columns.</p>

      <div
        className={`dropzone${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files[0]
          if (f) onFile(f)
        }}
      >
        <p><strong>Drop a CSV or JSON file here</strong> or</p>
        <button className="btn" onClick={() => input.current?.click()}>Choose a file</button>
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson,text/csv,text/plain,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
            e.target.value = ''
          }}
        />
        <p className="muted small">Quoted fields, missing values, currency, percentages and common date formats are understood. JSON can be an array of records, an object holding one, or JSON Lines.</p>
      </div>

      {error && (
        <div className="alert error" role="alert">
          <strong>Couldn’t read that file.</strong> {error}
          <div><button className="link-btn" onClick={onDemo}>Try a sample dataset instead</button></div>
        </div>
      )}

      {pending && table && raw && (
        <section className="preview" aria-label="Data preview">
          <h2 className="h2">{raw.fileName}</h2>
          <p className="muted">{table.rowCount.toLocaleString()} rows · {table.columns.length} columns</p>
          {pending.warnings.map((w) => (
            <div className="alert warn" key={w}>{w}</div>
          ))}
          {table.rowCount > LIMITS.maxObjects && (
            <div className="alert warn">
              This has more rows than the {LIMITS.maxObjects.toLocaleString()} buildings the city can draw. You’ll be shown a labelled sample, and can group rows into buildings by a column instead.
            </div>
          )}
          <h3 className="h3">Column types</h3>
          <p className="muted small">Types are detected from the values. Change any that look wrong — for example an ID column that should be a category.</p>
          <ColumnTypes raw={raw} overrides={overrides} onChange={setOverrides} />
          <h3 className="h3">First rows</h3>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>{table.columns.map((c) => <th key={c.name}>{c.name}<span className="type-tag">{c.type}</span></th>)}</tr>
              </thead>
              <tbody>
                {raw.rows.slice(0, 8).map((r, i) => (
                  <tr key={i}>{table.columns.map((c) => <td key={c.name} className={r[c.index] === '' ? 'empty' : ''}>{r[c.index] === '' ? 'missing' : r[c.index]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button className="btn primary" onClick={() => onBuild(overrides)}>Build the world →</button>
          </div>
        </section>
      )}
    </main>
  )
}
