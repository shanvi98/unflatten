import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import type { CityModel } from '../core/types'
import { Buildings } from './Buildings'
import { CameraRig } from './CameraRig'
import { districtLabels, Ground, LabelProjector, Lights, Ruler, rulerLabels, SelectionBox } from './Furniture'
import { Links } from './Links'
import { THEMES } from './themes'
import type { World } from '../core/worlds'
import type { CameraCommand, ViewMode } from './constants'
import { prefersReducedMotion } from './webgl'

/** Renders the current frame and returns the canvas, for export. Call it synchronously and copy the pixels at once. */
export type Capture = () => HTMLCanvasElement

interface Props {
  world?: World
  model: CityModel
  visible: boolean[]
  selectedId: number | null
  hoveredId: number | null
  view?: ViewMode
  command?: CameraCommand | null
  /** Lightweight landing-page mode: no UI furniture, auto-rotate, smaller shadows. */
  lite?: boolean
  /** Turn shadows off (plan view, where they would hide lower buildings). */
  hideShadows?: boolean
  onHover?: (id: number | null, x: number, y: number) => void
  onSelect?: (id: number | null) => void
  /** Double-click on a building. */
  onFocus?: (id: number) => void
  onError?: (message: string) => void
  onCapture?: (capture: Capture | null) => void
}

class Boundary extends Component<{ onError?: (m: string) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(e: Error) {
    this.props.onError?.(e.message)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * Caps the pixel ratio by a pixel budget, so a fullscreen canvas on a large high-density display
 * doesn't render four times the pixels it needs.
 */
function DprGovernor({ budget, max }: { budget: number; max: number }) {
  const size = useThree((s) => s.size)
  const setDpr = useThree((s) => s.setDpr)
  useEffect(() => {
    const device = window.devicePixelRatio || 1
    const fit = Math.sqrt(budget / Math.max(size.width * size.height, 1))
    setDpr(Math.max(1, Math.min(device, max, fit)))
  }, [size.width, size.height, budget, max, setDpr])
  return null
}

/** Shadows are rendered on demand only: when the scene's geometry or lighting changes, never for camera moves. */
function ShadowSync({ deps }: { deps: unknown[] }) {
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    gl.shadowMap.needsUpdate = true
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, invalidate, ...deps])
  return null
}

export function CityScene({ world = 'city', onCapture, model, visible, selectedId, hoveredId, view = 'perspective', command = null, lite = false, hideShadows = false, onHover, onSelect, onFocus, onError }: Props) {
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null)
  const theme = THEMES[world]
  const interactive = !lite
  const shadows = !hideShadows
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!canvasEl) return
    const lost = (e: Event) => {
      e.preventDefault()
      onError?.('The graphics context was lost. Reload the page, or use the table view.')
    }
    canvasEl.addEventListener('webglcontextlost', lost)
    return () => canvasEl.removeEventListener('webglcontextlost', lost)
  }, [canvasEl, onError])

  // The landing preview animates continuously; stop when it scrolls out of view.
  const [onScreen, setOnScreen] = useState(true)
  useEffect(() => {
    const el = wrap.current
    if (!lite || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.05 })
    io.observe(el)
    return () => io.disconnect()
  }, [lite])

  const visibleDistricts = useMemo(() => {
    const s = new Set<number>()
    model.buildings.forEach((b, i) => visible[i] !== false && s.add(b.district))
    return s
  }, [model, visible])

  const labels = useMemo(() => (lite ? [] : [...districtLabels(model, visibleDistricts), ...rulerLabels(model)]), [lite, model, visibleDistricts])
  const labelEls = useRef(new Map<string, HTMLElement>())

  const hover = useCallback((id: number | null, x: number, y: number) => {
    onHover?.(id, x, y)
    if (canvasEl) canvasEl.style.cursor = id === null ? '' : 'pointer'
  }, [onHover, canvasEl])

  return (
    <Boundary onError={onError}>
      <div className="scene" ref={wrap}>
        <Canvas
          flat
          shadows="percentage"
          dpr={[1, lite ? 1.5 : 2]}
          frameloop={lite && !reduced && onScreen ? 'always' : 'demand'}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl, get }) => {
            gl.shadowMap.autoUpdate = false
            gl.shadowMap.needsUpdate = true
            setCanvasEl(gl.domElement)
            onCapture?.(() => {
              const now = get() // the active camera changes with the view mode
              gl.render(now.scene, now.camera)
              return gl.domElement
            })
          }}
          onPointerMissed={() => onSelect?.(null)}
          aria-label={`3D ${world} built from your data. Use the table view for an accessible alternative.`}
        >
          <DprGovernor budget={lite ? 1.6e6 : 4.2e6} max={lite ? 1.5 : 2} />
          <ShadowSync deps={[model, visible, world, shadows]} />
          <color attach="background" args={[theme.bg]} />
          <fog attach="fog" args={[theme.bg, 60, 260]} />
          <Lights model={model} shadows={shadows} big={!lite} world={world} />
          <Ground model={model} shadows={shadows} world={world} />
          <Buildings
            world={world}
            model={model}
            visible={visible}
            selectedId={selectedId}
            hoveredId={hoveredId}
            interactive={interactive}
            reduced={reduced}
            shadows={shadows}
            onHover={hover}
            onSelect={(id) => onSelect?.(id)}
            onFocus={onFocus}
          />
          {!lite && model.links.length > 0 && <Links world={world} model={model} visible={visible} selectedId={selectedId} reduced={reduced} />}
          {!lite && <Ruler model={model} world={world} />}
          {!lite && <SelectionBox model={model} id={selectedId} world={world} reduced={reduced} />}
          <LabelProjector specs={labels} els={labelEls} />
          <CameraRig model={model} view={view} command={command} reduced={reduced} autoRotate={lite} interactive={interactive} />
        </Canvas>
        {labels.length > 0 && (
          <div className="scene-labels">
            {labels.map((l) => (
              <span
                key={l.key}
                className={`scene-label ${l.kind}`}
                style={{ visibility: 'hidden' }}
                ref={(el) => {
                  if (el) labelEls.current.set(l.key, el)
                  else labelEls.current.delete(l.key)
                }}
              >
                <span className={l.kind === 'district' ? 'district-label' : 'ruler-label'}>{l.text}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </Boundary>
  )
}
