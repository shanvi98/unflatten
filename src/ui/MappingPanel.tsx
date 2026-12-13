import { useMemo } from 'react'
import { COLOR_SCALE_LABELS } from '../core/colorscale'
import type { Aggregation, CityModel, ColorScale, ColumnType, Mapping, RawTable, Table } from '../core/types'
import type { Filters } from '../core/filter'
import { NO_FILTERS, isFiltering } from '../core/filter'
import { profileTable } from '../core/profile'
import { applyPrimary, detectMultiValue } from '../core/multivalue'
import { recommendScaleFor, type Recommendation } from '../core/mapping'
import { ColumnTypes } from './Importer'

interface Props {
  table: Table
  raw: RawTable
  mapping: Mapping
  model: CityModel
  filters: Filters
  shown: number
  recommendation: Recommendation
  overrides: Record<string, ColumnType>
  timeColumn: string | null
  timeAvailable: boolean
  onTimeColumn: (c: string | null) => void
  onMapping: (m: Mapping) => void
  onFilters: (f: Filters) => void
  onOverrides: (o: Record<string, ColumnType>) => void
}

const AGGS: { v: Aggregation; label: string }[] = [
  { v: 'sum', label: 'Sum' },
  { v: 'mean', label: 'Average' },
  { v: 'median', label: 'Median' },
  { v: 'min', label: 'Minimum' },
  { v: 'max', label: 'Maximum' },
  { v: 'count', label: 'Row count' },
]

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {help && <span className="field-help">{help}</span>}
    </label>
  )
}

export function MappingPanel({ table, raw, mapping, model, filters, shown, recommendation, overrides, timeColumn, timeAvailable, onTimeColumn, onMapping, onFilters, onOverrides }: Props) {
  const profiles = useMemo(() => profileTable(table.columns), [table])
  const heightProfile = profiles.find((p) => p.name === mapping.height.column)
  const set = (patch: Partial<Mapping>) => onMapping({ ...mapping, ...patch })
  const colName = (n: string, t: string) => `${n}  ·  ${t}`
  const nums = table.columns.filter((c) => c.type === 'number')
  // Multi-valued text columns ("Drama, Crime") are offered via their first value; picking one turns that on.
  const multi = useMemo(() => new Set(table.columns.filter((c) => detectMultiValue(c)).map((c) => c.name)), [table])
  const reduced = useMemo(() => applyPrimary(table, [...multi]), [table, multi])
  const reducedProfiles = useMemo(() => profileTable(reduced.columns), [reduced])
  const colorable = reduced.columns.filter((c) => c.type === 'number' || c.type === 'date' || c.type === 'category')
  const withPrimary = (patch: Partial<Mapping>, name: string | null) =>
    set({ ...patch, primary: name && multi.has(name) && !mapping.primary.includes(name) ? [...mapping.primary, name] : mapping.primary })
  const primaryToggle = (name: string | null) =>
    name && multi.has(name) ? (
      <label className="check">
        <input
          type="checkbox"
          checked={mapping.primary.includes(name)}
          onChange={(e) => set({ primary: e.target.checked ? [...mapping.primary, name] : mapping.primary.filter((x) => x !== name) })}
        />
        <span>Each cell lists several values; use only the first</span>
      </label>
    ) : null
  const grouping = table.columns.filter((c) => profiles[c.index].distinct > 1 && profiles[c.index].distinct <= 2000 && (c.type !== 'number' || profiles[c.index].distinct <= 60))
  const dateCols = table.columns.filter((c) => c.type === 'date')
  const aggregated = mapping.aggregateBy !== null
  const colorIsNumber = table.columns.find((c) => c.name === mapping.color)?.type === 'number'
  const colorRec = useMemo(() => recommendScaleFor(table, mapping.color), [table, mapping.color])
  const filtering = isFiltering(filters)

  return (
    <div className="panel-body">
      <section>
        <div className="panel-head">
          <h2 className="h4">Mapping</h2>
          <button className="link-btn" onClick={() => onMapping(recommendation.mapping)}>Reset to suggestion</button>
        </div>
        <details className="why">
          <summary>Why these defaults?</summary>
          <ul>{recommendation.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          <p className="muted small">Suggestions come only from column shape — type, range, uniqueness, gaps. Column names are never interpreted.</p>
        </details>

        <Field label="Group into buildings by" help={aggregated ? 'One building per distinct value. Height is aggregated per group.' : 'Optional. Off = one building per row.'}>
          <select value={mapping.aggregateBy ?? ''} onChange={(e) => set({ aggregateBy: e.target.value || null })}>
            <option value="">None — one building per row</option>
            {grouping.map((c) => <option key={c.name} value={c.name}>{colName(c.name, `${profiles[c.index].distinct} values`)}</option>)}
          </select>
        </Field>

        {!aggregated && (
          <Field label="Building label">
            <select value={mapping.label ?? ''} onChange={(e) => set({ label: e.target.value || null })}>
              <option value="">Row number</option>
              {table.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
        )}

        <Field label="Height" help="Numeric columns only. Zero baseline; nothing is clipped.">
          <select value={mapping.height.column ?? ''} onChange={(e) => set({ height: { ...mapping.height, column: e.target.value || null } })}>
            <option value="">{aggregated ? 'Row count' : 'None — uniform'}</option>
            {nums.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
        </Field>

        {aggregated && mapping.height.column && (
          <Field label="Aggregate height by">
            <select value={mapping.height.aggregation} onChange={(e) => set({ height: { ...mapping.height, aggregation: e.target.value as Aggregation } })}>
              {AGGS.map((a) => <option key={a.v} value={a.v}>{a.label}</option>)}
            </select>
          </Field>
        )}

        {(mapping.height.column || aggregated) && (
          <Field label="Height scale" help={mapping.height.scale === 'sqrt' ? 'Square-root compresses large values; read exact numbers on the ruler.' : 'Height proportional to value.'}>
            <select value={mapping.height.scale} onChange={(e) => set({ height: { ...mapping.height, scale: e.target.value as 'linear' | 'sqrt' } })}>
              <option value="linear">Linear (recommended)</option>
              <option value="sqrt">Square root</option>
            </select>
          </Field>
        )}

        {heightProfile && heightProfile.negatives > 0 && (
          <Field label={`Negative values (${heightProfile.negatives})`} help="Magnitude drives height; negatives get an inverted ▼ cap.">
            <select value={mapping.negatives} onChange={(e) => set({ negatives: e.target.value as Mapping['negatives'] })}>
              <option value="absolute">Show with ▼ cap</option>
              <option value="exclude">Exclude from the city</option>
            </select>
          </Field>
        )}
        {heightProfile && heightProfile.missing > 0 && !aggregated && (
          <Field label={`Missing values (${heightProfile.missing})`} help="Never treated as zero.">
            <select value={mapping.missing} onChange={(e) => set({ missing: e.target.value as Mapping['missing'] })}>
              <option value="plot">Show as hatched flat plot</option>
              <option value="hide">Hide</option>
            </select>
          </Field>
        )}

        <Field label="Color" help="Numbers and dates → gradient. Categories → palette plus a symbol.">
          <select value={mapping.color ?? ''} onChange={(e) => withPrimary({ color: e.target.value || null, colorScale: recommendScaleFor(table, e.target.value || null).scale }, e.target.value || null)}>
            <option value="">None</option>
            {colorable.map((c) => <option key={c.name} value={c.name}>{colName(c.name, c.type)}</option>)}
          </select>
        </Field>
        {primaryToggle(mapping.color)}

        {colorIsNumber && (
          <Field label="Color scale" help={colorRec.scale === mapping.colorScale ? `Suggested: ${colorRec.reason}.` : `Suggested: ${COLOR_SCALE_LABELS[colorRec.scale]} — ${colorRec.reason}.`}>
            <select value={mapping.colorScale} onChange={(e) => set({ colorScale: e.target.value as ColorScale })}>
              {(['linear', 'log', 'quantile'] as const).map((k) => <option key={k} value={k}>{COLOR_SCALE_LABELS[k]}{k === colorRec.scale ? ' (suggested)' : ''}</option>)}
            </select>
          </Field>
        )}

        <Field label="Districts" help="Clusters buildings by a column's value. Position only — not a relationship.">
          <select value={mapping.district ?? ''} onChange={(e) => withPrimary({ district: e.target.value || null }, e.target.value || null)}>
            <option value="">None</option>
            {reduced.columns.filter((c) => reducedProfiles[c.index].distinct > 1 && reducedProfiles[c.index].distinct <= 60).map((c) => (
              <option key={c.name} value={c.name}>{colName(c.name, `${reducedProfiles[c.index].distinct} values`)}</option>
            ))}
          </select>
        </Field>
        {primaryToggle(mapping.district)}

        <details className="why" open={mapping.link.source !== null || mapping.link.target !== null}>
          <summary>Relationships (optional)</summary>
          <p className="muted small">Only if your data lists connections: each row is a link from one building to another. Nothing is ever inferred — values must match building labels exactly.</p>
          <Field label="From (source)">
            <select value={mapping.link.source ?? ''} onChange={(e) => set({ link: { ...mapping.link, source: e.target.value || null } })}>
              <option value="">None</option>
              {table.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="To (target)">
            <select value={mapping.link.target ?? ''} onChange={(e) => set({ link: { ...mapping.link, target: e.target.value || null } })}>
              <option value="">None</option>
              {table.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Link weight" help="Numeric column summed per pair, or count rows.">
            <select value={mapping.link.weight ?? ''} onChange={(e) => set({ link: { ...mapping.link, weight: e.target.value || null } })}>
              <option value="">Count rows</option>
              {nums.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          {(mapping.link.source === null) !== (mapping.link.target === null) && <p className="muted small">Choose both ends to draw links.</p>}
          {model.linkInfo && <p className="muted small">{model.linkInfo.shown.toLocaleString()} link{model.linkInfo.shown === 1 ? '' : 's'} drawn.</p>}
        </details>

        <Field
          label="Animate over time"
          help={
            dateCols.length === 0
              ? 'Needs a date column.'
              : aggregated
                ? 'Not available while rows are grouped: a group has no single date.'
                : timeColumn && !timeAvailable
                  ? 'This column needs at least two different dates.'
                  : 'Reveals records by date. Layout stays put.'
          }
        >
          <select value={timeColumn ?? ''} disabled={dateCols.length === 0 || aggregated} onChange={(e) => onTimeColumn(e.target.value || null)}>
            <option value="">Off</option>
            {dateCols.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
        </Field>
      </section>

      <section>
        <div className="panel-head">
          <h2 className="h4">Filter</h2>
          {filtering && <button className="link-btn" onClick={() => onFilters(NO_FILTERS)}>Clear</button>}
        </div>
        <p className="muted small" aria-live="polite">Showing {shown.toLocaleString()} of {model.buildings.length.toLocaleString()} buildings. Scene and table filter together.</p>
        <Field label="Search">
          <input type="search" value={filters.query} placeholder="Any value…" onChange={(e) => onFilters({ ...filters, query: e.target.value })} />
        </Field>
        {model.height.mapped && model.height.max > 0 && (
          <div className="field">
            <span className="field-label">Height value range</span>
            <div className="range-row">
              <input
                type="number"
                aria-label="Minimum height value"
                placeholder="min"
                value={filters.range?.[0] ?? ''}
                onChange={(e) => {
                  const lo = e.target.value === '' ? -Infinity : Number(e.target.value)
                  const hi = filters.range?.[1] ?? Infinity
                  onFilters({ ...filters, range: lo === -Infinity && hi === Infinity ? null : [lo, hi] })
                }}
              />
              <span aria-hidden>–</span>
              <input
                type="number"
                aria-label="Maximum height value"
                placeholder="max"
                value={filters.range && Number.isFinite(filters.range[1]) ? filters.range[1] : ''}
                onChange={(e) => {
                  const hi = e.target.value === '' ? Infinity : Number(e.target.value)
                  const lo = filters.range?.[0] ?? -Infinity
                  onFilters({ ...filters, range: lo === -Infinity && hi === Infinity ? null : [lo, hi] })
                }}
              />
            </div>
            <span className="field-help">Records with a missing value are hidden while a range is set.</span>
          </div>
        )}
        {model.districts.length > 1 && model.districts.length <= 14 && (
          <fieldset className="chips">
            <legend className="field-label">Districts</legend>
            {model.districts.map((d) => {
              const on = !filters.hiddenDistricts.includes(d.id)
              return (
                <button
                  key={d.id}
                  className={`chip${on ? ' on' : ''}`}
                  aria-pressed={on}
                  onClick={() => onFilters({ ...filters, hiddenDistricts: on ? [...filters.hiddenDistricts, d.id] : filters.hiddenDistricts.filter((x) => x !== d.id) })}
                >
                  {d.name || '—'} <span className="chip-n">{d.count}</span>
                </button>
              )
            })}
          </fieldset>
        )}
      </section>

      <section>
        <details className="why">
          <summary>Column types ({table.columns.length})</summary>
          <p className="muted small">Fix a mis-detected type and the city rebuilds.</p>
          <ColumnTypes raw={raw} overrides={overrides} onChange={onOverrides} />
        </details>
      </section>
    </div>
  )
}
