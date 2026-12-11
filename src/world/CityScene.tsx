import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import type { CityModel } from '../core/types'
import { Buildings } from './Buildings'
import { CameraRig } from './CameraRig'
import { DistrictLabels, Ground, Lights, Ruler, SelectionBox } from './Furniture'
import { BG, type CameraCommand, type ViewMode } from './constants'
import { prefersReducedMotion } from './webgl'

interface Props {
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
  onError?: (message: string) => void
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

export function CityScene({ model, visible, selectedId, hoveredId, view = 'perspective', command = null, lite = false, hideShadows = false, onHover, onSelect, onError }: Props) {
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null)
  const interactive = !lite
  const shadows = !hideShadows

  useEffect(() => {
    if (!canvasEl) return
    const lost = (e: Event) => {
      e.preventDefault()
      onError?.('The graphics context was lost. Reload the page, or use the table view.')
    }
    canvasEl.addEventListener('webglcontextlost', lost)
    return () => canvasEl.removeEventListener('webglcontextlost', lost)
  }, [canvasEl, onError])

  const visibleDistricts = useMemo(() => {
    const s = new Set<number>()
    model.buildings.forEach((b, i) => visible[i] !== false && s.add(b.district))
    return s
  }, [model, visible])

  const hover = useCallback((id: number | null, x: number, y: number) => {
    onHover?.(id, x, y)
    if (canvasEl) canvasEl.style.cursor = id === null ? '' : 'pointer'
  }, [onHover, canvasEl])

  return (
    <Boundary onError={onError}>
      <Canvas
        flat
        shadows
        dpr={[1, lite ? 1.5 : 2]}
        frameloop={lite && !reduced ? 'always' : 'demand'}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => setCanvasEl(gl.domElement)}
        onPointerMissed={() => onSelect?.(null)}
        aria-label="3D city built from your data. Use the table view for an accessible alternative."
      >
        <color attach="background" args={[BG]} />
        <fog attach="fog" args={[BG, 60, 260]} />
        <Lights model={model} shadows={shadows} big={!lite} />
        <Ground model={model} shadows={shadows} />
        <Buildings
          model={model}
          visible={visible}
          selectedId={selectedId}
          hoveredId={hoveredId}
          interactive={interactive}
          reduced={reduced}
          shadows={shadows}
          onHover={hover}
          onSelect={(id) => onSelect?.(id)}
        />
        {!lite && <DistrictLabels model={model} visibleDistricts={visibleDistricts} />}
        {!lite && <Ruler model={model} />}
        {!lite && <SelectionBox model={model} id={selectedId} />}
        <CameraRig model={model} view={view} command={command} reduced={reduced} autoRotate={lite} interactive={interactive} />
      </Canvas>
    </Boundary>
  )
}
