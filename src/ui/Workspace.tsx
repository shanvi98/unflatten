import { Suspense, lazy, useCallback, useMemo, useRef, useState } from 'react'
import { buildTable } from '../core/infer'
import { applyFilters, NO_FILTERS, type Filters } from '../core/filter'
import { recommendMapping, sanitizeMapping } from '../core/mapping'
import { buildCityModel } from '../core/model'
import { profileTable } from '../core/profile'
import type { ColumnType, Mapping, RawTable } from '../core/types'
import type { CameraCommand, ViewMode } from '../world/constants'
import { hasWebGL } from '../world/webgl'
import { DataTable } from './DataTable'
import { DetailPanel } from './DetailPanel'
import { Legend } from './Legend'
import { MappingPanel } from './MappingPanel'
import { Tooltip } from './Tooltip'
import { hoverStore } from './hoverStore'

const CityScene = lazy(() => import('../world/CityScene').then((m) => ({ default: m.CityScene })))

interface Props {
  raw: RawTable
  sample: boolean
  initialOverrides: Record<string, ColumnType>
  onExit: () => void
}

const VIEWS: { v: ViewMode; label: string; hint: string }[] = [
  { v: 'perspective', label: 'Perspective', hint: 'Free orbit' },
  { v: 'iso', label: 'Isometric', hint: 'Orthographic — no perspective distortion' },
  { v: 'plan', label: 'Plan', hint: 'Orthographic top-down' },
]

export function Workspace({ raw, sample, initialOverrides, onExit }: Props) {
  const [overrides, setOverrides] = useState(initialOverrides)
  const table = useMemo(() => buildTable(raw, overrides), [raw, overrides])
  const recommendation = useMemo(() => recommendMapping(table), [table])
  const [rawMapping, setRawMapping] = useState<Mapping>(recommendation.mapping)
  const mapping = useMemo(() => sanitizeMapping(table, rawMapping), [table, rawMapping])
  const model = useMemo(() => buildCityModel(table, mapping), [table, mapping])
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const visible = useMemo(() => applyFilters(model, table, filters), [model, table, filters])
  const shown = useMemo(() => visible.reduce((n, v) => n + (v ? 1 : 0), 0), [visible])

  const [sel, setSel] = useState<{ model: typeof model; id: number } | null>(null)
  const selectedId = sel && sel.model === model && visible[sel.id] ? sel.id : null
  const [hoveredId, setHoveredId] = useState<number | null>(null)
  const [view, setView] = useState<ViewMode>('perspective')
  const [tab, setTab] = useState<'world' | 'table'>('world')
  const [panelOpen, setPanelOpen] = useState(false)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [command, setCommand] = useState<CameraCommand | null>(null)
  const nonce = useRef(0)
  const webgl = useMemo(() => hasWebGL(), [])
  const showWorld = webgl && !sceneError
  const stageRef = useRef<HTMLDivElement>(null)

  const cmd = useCallback((kind: CameraCommand['kind'], id?: number) => setCommand({ kind, id, nonce: ++nonce.current }), [])
  const select = useCallback((id: number | null) => setSel(id === null ? null : { model, id }), [model])
  const hover = useCallback((id: number | null, x: number, y: number) => {
    setHoveredId(id)
    hoverStore.set(id === null ? null : { id, x, y })
  }, [])

  const onMapping = (m: Mapping) => {
    setRawMapping(m)
    if (m.district !== mapping.district || m.color !== mapping.color || m.aggregateBy !== mapping.aggregateBy)
      setFilters((f) => ({ ...f, hiddenColors: [], hiddenDistricts: [] }))
    if (m.height.column !== mapping.height.column || m.aggregateBy !== mapping.aggregateBy) setFilters((f) => ({ ...f, range: null }))
  }

  const step = (dir: 1 | -1) => {
    const ids = model.buildings.filter((b) => visible[b.id]).map((b) => b.id)
    if (!ids.length) return
    const at = selectedId === null ? -1 : ids.indexOf(selectedId)
    const next = ids[(at + dir + ids.length) % ids.length]
    select(next)
  }
  const focus = (id: number) => {
    setTab('world')
    cmd('focus', id)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return
    const k = e.key
    if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); step(1) }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); step(-1) }
    else if (k === 'Escape') select(null)
    else if ((k === 'f' || k === 'F') && selectedId !== null) cmd('focus', selectedId)
    else if (k === 'r' || k === 'R') cmd('reset')
    else if (k === '+' || k === '=') cmd('zoomIn')
    else if (k === '-') cmd('zoomOut')
    else if (k === '1') setView('perspective')
    else if (k === '2') setView('iso')
    else if (k === '3') setView('plan')
  }

  const profiles = useMemo(() => profileTable(table.columns), [table])
  const groupable = table.columns.filter((c) => profiles[c.index].distinct > 1 && profiles[c.index].distinct <= 2000 && (c.type !== 'number' || profiles[c.index].distinct <= 60))
  const sampledNotice = model.notices.find((n) => n.code === 'sampled')
  const selected = selectedId !== null ? model.buildings[selectedId] : null

  return (
    <div className="ws">
      <header className="ws-bar">
        <button className="wordmark btn-reset" onClick={onExit} aria-label="Unflatten home"><span className="mark" aria-hidden>▤</span> Unflatten</button>
        <div className="ws-title">
          <span className="ws-file">{raw.fileName}</span>
          {sample && <span className="badge">Sample data</span>}
          <span className="muted small">{table.rowCount.toLocaleString()} rows → {model.buildings.length.toLocaleString()} buildings</span>
        </div>
        <div className="tabs" role="tablist" aria-label="View">
          <button role="tab" aria-selected={tab === 'world'} className={tab === 'world' ? 'on' : ''} onClick={() => setTab('world')}>World</button>
          <button role="tab" aria-selected={tab === 'table'} className={tab === 'table' ? 'on' : ''} onClick={() => setTab('table')}>Table</button>
        </div>
        <button className="btn small panel-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen((o) => !o)}>Mapping & filters</button>
      </header>

      <div className="ws-body">
        <aside className={`ws-left${panelOpen ? ' open' : ''}`} aria-label="Mapping and filters">
          {model.notices.length > 0 && (
            <ul className="notices">
              {model.notices.map((n) => <li key={n.message} className={n.level}>{n.message}</li>)}
            </ul>
          )}
          <MappingPanel
            table={table} raw={raw} mapping={mapping} model={model} filters={filters} shown={shown}
            recommendation={recommendation} overrides={overrides}
            onMapping={onMapping} onFilters={setFilters} onOverrides={setOverrides}
          />
        </aside>

        <section className="ws-stage" ref={stageRef} tabIndex={0} onKeyDown={onKey} aria-label="3D city. Arrow keys step through buildings, F focuses, R resets the camera, plus and minus zoom, 1 to 3 change view.">
          {showWorld ? (
            <Suspense fallback={<div className="stage-fallback">Raising the city…</div>}>
              <CityScene
                model={model} visible={visible} selectedId={selectedId} hoveredId={hoveredId}
                view={view} command={command} hideShadows={view === 'plan'} onHover={hover} onSelect={select} onError={setSceneError}
              />
            </Suspense>
          ) : (
            <div className="stage-fallback">
              <p><strong>{sceneError ?? '3D view unavailable.'}</strong></p>
              <p>{webgl ? '' : 'This browser or device doesn’t provide WebGL. '}Everything else works: use the table, mapping and filters.</p>
              <button className="btn" onClick={() => setTab('table')}>Open table</button>
            </div>
          )}

          <div className="stage-top">
            <input
              className="stage-search"
              type="search"
              aria-label="Search buildings"
              placeholder="Search…"
              value={filters.query}
              onChange={(e) => setFilters({ ...filters, query: e.target.value })}
            />
            {showWorld && tab === 'world' && (
              <div className="seg" role="group" aria-label="Camera view">
                {VIEWS.map((v) => (
                  <button key={v.v} className={view === v.v ? 'on' : ''} aria-pressed={view === v.v} title={v.hint} onClick={() => setView(v.v)}>{v.label}</button>
                ))}
              </div>
            )}
            {showWorld && tab === 'world' && (
              <div className="seg" role="group" aria-label="Camera controls">
                <button onClick={() => cmd('zoomIn')} aria-label="Zoom in">＋</button>
                <button onClick={() => cmd('zoomOut')} aria-label="Zoom out">−</button>
                <button onClick={() => cmd('reset')}>Reset</button>
              </div>
            )}
          </div>

          {sampledNotice && !mapping.aggregateBy && (
            <div className="banner" role="status">
              <span>{sampledNotice.message}</span>
              <select aria-label="Group into buildings by" value="" onChange={(e) => e.target.value && onMapping({ ...mapping, aggregateBy: e.target.value })}>
                <option value="">Group all rows by…</option>
                {groupable.map((c) => <option key={c.name} value={c.name}>{c.name} ({profiles[c.index].distinct})</option>)}
              </select>
            </div>
          )}
          {shown === 0 && <div className="empty-state">No buildings match the current filters.</div>}

          <Legend model={model} filters={filters} onFilters={setFilters} />
          {showWorld && <p className="kbd-hint">← → step · F focus · R reset · + − zoom · 1 2 3 views</p>}

          {tab === 'table' && (
            <div className="table-overlay">
              <DataTable model={model} table={table} visible={visible} selectedId={selectedId} onSelect={(id) => select(id)} />
            </div>
          )}
          <Tooltip model={model} table={table} />
        </section>

        <aside className="ws-right" aria-label="Details">
          {selected && selectedId !== null ? (
            <DetailPanel model={model} table={table} id={selectedId} onClose={() => select(null)} onFocus={() => focus(selectedId)} onStep={step} />
          ) : (
            <div className="detail empty-detail">
              <h2 className="h4">Details</h2>
              <p className="muted">Hover a building for a quick look. Click one — or a table row — to see every original value here.</p>
              <button className="btn small" onClick={() => step(1)} disabled={shown === 0}>Select first building</button>
            </div>
          )}
        </aside>
      </div>
      <p className="sr-only" aria-live="polite">{selected ? `Selected ${selected.label}` : ''}</p>
    </div>
  )
}
