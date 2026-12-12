import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Papa from 'papaparse'
import { buildTable } from '../core/infer'
import { applyFilters, NO_FILTERS, type Filters } from '../core/filter'
import { recommendMapping, sanitizeMapping } from '../core/mapping'
import { encodeShare, loadLocal, makeProject, missingColumns, parseProject, saveLocal, type ProjectFile } from '../core/project'
import { buildTimeline, type TimeMode } from '../core/timeline'
import { WORLDS, isWorld, worldInfo, type World } from '../core/worlds'
import { composePng, downloadBlob, safeName } from '../export/png'
import { buildStandaloneHtml } from '../export/html'
import { buildCityModel } from '../core/model'
import { profileTable } from '../core/profile'
import type { ColumnType, Mapping, RawTable } from '../core/types'
import type { CameraCommand, ViewMode } from '../world/constants'
import type { Capture } from '../world/CityScene'
import { hasWebGL, prefersReducedMotion } from '../world/webgl'
import { DataTable } from './DataTable'
import { DetailPanel } from './DetailPanel'
import { Legend } from './Legend'
import { ProjectMenu } from './ProjectMenu'
import { TimelineBar } from './TimelineBar'
import { MappingPanel } from './MappingPanel'
import { Tooltip } from './Tooltip'
import { hoverStore } from './hoverStore'

const CityScene = lazy(() => import('../world/CityScene').then((m) => ({ default: m.CityScene })))

interface Props {
  raw: RawTable
  sample: boolean
  /** Built-in sample id (the only kind of dataset that can be shared by link). */
  sampleId: string | null
  initialOverrides: Record<string, ColumnType>
  initialProject: Pick<ProjectFile, 'world' | 'view' | 'mapping'> | null
  onExit: () => void
}

const VIEWS: { v: ViewMode; label: string; hint: string }[] = [
  { v: 'perspective', label: 'Perspective', hint: 'Free orbit' },
  { v: 'iso', label: 'Isometric', hint: 'Orthographic — no perspective distortion' },
  { v: 'plan', label: 'Plan', hint: 'Orthographic top-down' },
]

export function Workspace({ raw, sample, sampleId, initialOverrides, initialProject, onExit }: Props) {
  const [overrides, setOverrides] = useState(initialOverrides)
  const table = useMemo(() => buildTable(raw, overrides), [raw, overrides])
  const recommendation = useMemo(() => recommendMapping(table), [table])
  const [rawMapping, setRawMapping] = useState<Mapping>(initialProject?.mapping ?? recommendation.mapping)
  const mapping = useMemo(() => sanitizeMapping(table, rawMapping), [table, rawMapping])
  const [world, setWorld] = useState<World>(initialProject?.world ?? 'city')
  const info = worldInfo(world)
  const model = useMemo(() => buildCityModel(table, mapping, { dark: info.dark }), [table, mapping, info.dark])
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)

  // Time-series playback: a date column reveals records without moving the layout.
  const [timeCol, setTimeCol] = useState<string | null>(null)
  const [timeMode, setTimeMode] = useState<TimeMode>('cumulative')
  const [step, setStep] = useState(1e9)
  const [playing, setPlaying] = useState(false)
  const timeline = useMemo(() => buildTimeline(table, timeCol, mapping.aggregateBy), [table, timeCol, mapping.aggregateBy])
  const curStep = timeline ? Math.min(step, timeline.steps - 1) : 0
  const time = useMemo(() => (timeline && timeCol ? { column: timeCol, step: curStep, mode: timeMode } : null), [timeline, timeCol, curStep, timeMode])
  const effFilters = useMemo(() => ({ ...filters, time }), [filters, time])
  const visible = useMemo(() => applyFilters(model, table, effFilters), [model, table, effFilters])
  const shown = useMemo(() => visible.reduce((n, v) => n + (v ? 1 : 0), 0), [visible])

  const [sel, setSel] = useState<{ model: typeof model; id: number } | null>(null)
  const selectedId = sel && sel.model === model && visible[sel.id] ? sel.id : null
  const [hoveredId, setHoveredId] = useState<number | null>(null)
  const [view, setView] = useState<ViewMode>(initialProject?.view ?? 'perspective')
  const [tab, setTab] = useState<'world' | 'table'>('world')
  const [panelOpen, setPanelOpen] = useState(false)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [command, setCommand] = useState<CameraCommand | null>(null)
  const nonce = useRef(0)
  const webgl = useMemo(() => hasWebGL(), [])
  const showWorld = webgl && !sceneError
  const stageRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  // ---- presentation mode: the world fills the screen; controls collapse, the legend stays ----
  const [present, setPresent] = useState(false)
  const [chrome, setChrome] = useState(true)
  const inFullscreen = useRef(false)
  const enterPresent = () => {
    setPresent(true)
    setChrome(true)
    setTab('world')
    setPanelOpen(false)
    const el = rootRef.current
    // Real fullscreen where the browser allows it; otherwise the CSS overlay alone (e.g. iPhone Safari).
    if (el && document.fullscreenEnabled && !document.fullscreenElement)
      el.requestFullscreen({ navigationUI: 'hide' }).then(() => { inFullscreen.current = true }, () => {})
    requestAnimationFrame(() => {
      stageRef.current?.focus({ preventScroll: true })
      stageRef.current?.querySelector('.stage-top')?.scrollTo({ left: 0 })
    })
  }
  const exitPresent = () => {
    setPresent(false)
    setChrome(true)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    inFullscreen.current = false
  }
  useEffect(() => {
    const onFs = () => {
      if (document.fullscreenElement || !inFullscreen.current) return
      inFullscreen.current = false // left fullscreen with Esc or the browser's own control
      setPresent(false)
      setChrome(true)
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      document.removeEventListener('fullscreenchange', onFs)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [])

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

  // ---- save / load / export / share (nothing is uploaded) ----
  const captureRef = useRef<Capture | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [localVersion, setLocalVersion] = useState(0)
  const say = useCallback((m: string) => {
    setToast(m)
    window.setTimeout(() => setToast((t) => (t === m ? null : t)), 7000)
  }, [])
  const columnNames = useMemo(() => table.columns.map((c) => c.name), [table])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hasLocal = useMemo(() => loadLocal(columnNames) !== null, [columnNames, localVersion])
  const currentProject = () => makeProject(table, { world, view, mapping, overrides, time: timeCol ? { column: timeCol, mode: timeMode } : null })
  const applyProject = (p: ProjectFile, from: string) => {
    const missing = missingColumns(table, p)
    setWorld(p.world)
    setView(p.view)
    setOverrides(p.overrides)
    setRawMapping(p.mapping)
    setTimeCol(p.time?.column ?? null)
    setTimeMode(p.time?.mode ?? 'cumulative')
    setStep(1e9)
    setPlaying(false)
    setFilters(NO_FILTERS)
    say(missing.length ? `Loaded ${from}. Skipped columns this dataset doesn’t have: ${missing.join(', ')}.` : `Loaded ${from}.`)
  }
  const actions = {
    isSample: sampleId !== null,
    hasLocal,
    canPng: showWorld,
    onSaveLocal: () => {
      const ok = saveLocal(currentProject())
      setLocalVersion((v) => v + 1)
      say(ok ? 'Saved settings in this browser (no rows are stored).' : 'This browser blocked local storage, so nothing was saved.')
    },
    onRestoreLocal: () => {
      const p = loadLocal(columnNames)
      if (p) applyProject(p, 'saved settings')
    },
    onDownloadProject: () => {
      downloadBlob(new Blob([JSON.stringify(currentProject(), null, 2)], { type: 'application/json' }), `${safeName(raw.fileName)}.unflatten.json`)
      say('Project file downloaded. It holds settings only, not your data.')
    },
    onLoadProject: async (f: File) => {
      if (f.size > 1024 * 1024) return say('That file is too large to be a project file.')
      const r = parseProject(await f.text())
      if (!r.ok) return say(r.error)
      applyProject(r.project, f.name)
    },
    onExportPng: async () => {
      try {
        const cap = captureRef.current
        if (!cap) return say('The 3D view is not ready yet.')
        const blob = await composePng({ scene: cap(), model, mapping, world, fileName: raw.fileName, shown })
        downloadBlob(blob, `${safeName(raw.fileName)}-${world}.png`)
        say('Picture saved with its legend and mapping notes.')
      } catch (e) {
        say(e instanceof Error ? e.message : 'The picture could not be created.')
      }
    },
    onExportHtml: () => {
      const html = buildStandaloneHtml({ model, mapping, world, fileName: raw.fileName, visible })
      downloadBlob(new Blob([html], { type: 'text/html' }), `${safeName(raw.fileName)}-${world}.html`)
      say(`HTML file created with ${shown.toLocaleString()} ${info.plural}. It works offline.`)
    },
    onCopyShare: async () => {
      if (!sampleId) return
      const url = `${location.origin}${location.pathname}${encodeShare({ sample: sampleId, world, view, mapping })}`
      try {
        await navigator.clipboard.writeText(url)
        say('Link copied. It carries only the sample’s name and your settings.')
      } catch {
        say(url)
      }
    },
    onDownloadSample: () => {
      downloadBlob(new Blob([Papa.unparse({ fields: raw.headers, data: raw.rows })], { type: 'text/csv' }), raw.fileName)
      say('Sample CSV downloaded.')
    },
  }

  const stepSel = (dir: 1 | -1) => {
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
    if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); stepSel(1) }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); stepSel(-1) }
    else if (k === 'Escape') {
      if (selectedId !== null) select(null)
      else if (present) exitPresent()
    }
    else if (k === 'p' || k === 'P') {
      if (present) exitPresent()
      else if (showWorld) enterPresent()
    }
    else if ((k === 'h' || k === 'H') && present) setChrome((c) => !c)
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
    <div className={`ws${present ? ' present' : ''}${present && !chrome ? ' chrome-off' : ''}`} ref={rootRef}>
      <header className="ws-bar">
        <button className="wordmark btn-reset" onClick={onExit} aria-label="Unflatten home"><span className="mark" aria-hidden>▤</span> Unflatten</button>
        <div className="ws-title">
          <span className="ws-file">{raw.fileName}</span>
          {sample && <span className="badge">Sample data</span>}
          <span className="muted small">{table.rowCount.toLocaleString()} rows → {model.buildings.length.toLocaleString()} {info.plural}</span>
        </div>
        <div className="tabs" role="tablist" aria-label="View">
          <button role="tab" aria-selected={tab === 'world'} className={tab === 'world' ? 'on' : ''} onClick={() => setTab('world')}>World</button>
          <button role="tab" aria-selected={tab === 'table'} className={tab === 'table' ? 'on' : ''} onClick={() => setTab('table')}>Table</button>
        </div>
        <ProjectMenu {...actions} />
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
            timeColumn={timeCol} timeAvailable={timeline !== null} onTimeColumn={(c) => { setTimeCol(c); setStep(1e9); setPlaying(false) }}
            onMapping={onMapping} onFilters={setFilters} onOverrides={setOverrides}
          />
        </aside>

        <section className="ws-stage" data-world={world} data-dark={info.dark || undefined} ref={stageRef} tabIndex={0} onKeyDown={onKey} aria-label={`3D ${info.name.toLowerCase()} world. Arrow keys step through buildings, F focuses, R resets the camera, plus and minus zoom, 1 to 3 change view.`}>
          {showWorld ? (
            <Suspense fallback={<div className="stage-fallback">Raising the {info.name.toLowerCase()}…</div>}>
              <CityScene
                world={world} onCapture={(c) => { captureRef.current = c }}
                model={model} visible={visible} selectedId={selectedId} hoveredId={hoveredId}
                view={view} command={command} hideShadows={view === 'plan'} onHover={hover} onSelect={select} onError={setSceneError}
                onFocus={(id) => { select(id); cmd('focus', id) }}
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
            <select className="world-pick" aria-label="World" title={info.blurb} value={world} onChange={(e) => isWorld(e.target.value) && setWorld(e.target.value)}>
              {WORLDS.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            {showWorld && tab === 'world' && (
              <div className="seg" role="group" aria-label="Camera view">
                {VIEWS.map((v) => (
                  <button key={v.v} className={view === v.v ? 'on' : ''} aria-pressed={view === v.v} title={v.hint} onClick={() => setView(v.v)}>{v.label}</button>
                ))}
              </div>
            )}
            {showWorld && tab === 'world' && (
              <div className="seg seg-camera" role="group" aria-label="Camera controls">
                <button className="zoom-btn" onClick={() => cmd('zoomIn')} aria-label="Zoom in">＋</button>
                <button className="zoom-btn" onClick={() => cmd('zoomOut')} aria-label="Zoom out">−</button>
                <button onClick={() => cmd('reset')}>Reset</button>
              </div>
            )}
            {showWorld && (
              <div className="seg seg-present" role="group" aria-label="Presentation">
                {present ? (
                  <>
                    <button onClick={() => setChrome(false)} title="Hide controls (H)">Hide controls</button>
                    <button onClick={exitPresent} title="Leave presentation (Esc or P)">Exit</button>
                  </>
                ) : (
                  <button className="icon-btn" onClick={enterPresent} title="Presentation mode (P)" aria-label="Presentation mode"><span aria-hidden>⛶</span></button>
                )}
              </div>
            )}
          </div>
          {present && !chrome && (
            <>
              <button className="chrome-pill" onClick={() => setChrome(true)} title="Show controls (H)">Show controls</button>
              <div className="present-caption" aria-hidden>
                <span className="present-file">{raw.fileName}</span>
                <span>{table.rowCount.toLocaleString()} rows → {shown.toLocaleString()} of {model.buildings.length.toLocaleString()} {info.plural}{sample ? ' · sample data' : ''}</span>
              </div>
            </>
          )}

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

          {timeline && timeCol && (
            <TimelineBar
              timeline={timeline} step={curStep} mode={timeMode} playing={playing} reduced={prefersReducedMotion()} shown={shown}
              onStep={setStep} onMode={setTimeMode} onPlaying={setPlaying}
            />
          )}
          {toast && <div className="toast" role="status">{toast}</div>}
          <Legend model={model} filters={filters} onFilters={setFilters} />
          {showWorld && <p className="kbd-hint">← → step · F focus · R reset · + − zoom · 1 2 3 views · {present ? 'H controls · Esc exit' : 'P present'}</p>}

          {tab === 'table' && (
            <div className="table-overlay">
              <DataTable model={model} table={table} visible={visible} selectedId={selectedId} onSelect={(id) => select(id)} />
            </div>
          )}
          {present && selected && selectedId !== null && (
            <div className="present-detail">
              <DetailPanel model={model} table={table} id={selectedId} onClose={() => select(null)} onFocus={() => focus(selectedId)} onStep={stepSel} />
            </div>
          )}
          <Tooltip model={model} table={table} />
        </section>

        <aside className="ws-right" aria-label="Details">
          {selected && selectedId !== null ? (
            <DetailPanel model={model} table={table} id={selectedId} onClose={() => select(null)} onFocus={() => focus(selectedId)} onStep={stepSel} />
          ) : (
            <div className="detail empty-detail">
              <h2 className="h4">Details</h2>
              <p className="muted">Hover a building for a quick look. Click one — or a table row — to see every original value here.</p>
              <button className="btn small" onClick={() => stepSel(1)} disabled={shown === 0}>Select first building</button>
            </div>
          )}
        </aside>
      </div>
      <p className="sr-only" aria-live="polite">{selected ? `Selected ${selected.label}` : ''}</p>
    </div>
  )
}
