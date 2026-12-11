import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { CityModel } from '../core/types'
import type { CameraCommand, ViewMode } from './constants'

interface Pose {
  pos: THREE.Vector3
  target: THREE.Vector3
  zoom: number
}

function homePose(model: CityModel, view: ViewMode, viewport: { width: number; height: number }): Pose {
  const span = Math.max(model.extent.width, model.extent.depth, 11)
  const H = model.extent.maxHeight
  const target = new THREE.Vector3(0, H * 0.25, 0)
  if (view === 'perspective') return { pos: new THREE.Vector3(span * 0.75, span * 0.7 + H * 0.5, span * 1.05), target, zoom: 1 }
  const zoom = Math.min(viewport.width, viewport.height) / (span * 1.55 + H * 0.6)
  if (view === 'plan') return { pos: new THREE.Vector3(0, span * 3, 0.001), target: new THREE.Vector3(0, 0, 0), zoom }
  const d = span * 2
  return { pos: new THREE.Vector3(d, d * 0.9, d), target, zoom }
}

interface Props {
  model: CityModel
  view: ViewMode
  command: CameraCommand | null
  reduced: boolean
  autoRotate?: boolean
  interactive: boolean
}

/** Owns camera + orbit controls: view modes, animated focus/reset, zoom nudges. */
export function CameraRig({ model, view, command, reduced, autoRotate = false, interactive }: Props) {
  const controls = useRef<OrbitControlsImpl>(null)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const goal = useRef<Pose | null>(null)
  const ortho = view !== 'perspective'
  const home = useMemo(() => homePose(model, view, size), [model, view, size])
  const homeRef = useRef(home)
  homeRef.current = home

  const apply = (p: Pose) => {
    camera.position.copy(p.pos)
    if (camera instanceof THREE.OrthographicCamera) {
      camera.zoom = p.zoom
      camera.updateProjectionMatrix()
    }
    controls.current?.target.copy(p.target)
    controls.current?.update()
    invalidate()
  }

  // New camera (view change) or new model: snap to the home pose.
  useEffect(() => {
    goal.current = null
    apply(homeRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, model, view])

  useEffect(() => {
    if (!command) return
    const c = controls.current
    if (!c) return
    const start = { pos: camera.position.clone(), target: c.target.clone(), zoom: camera instanceof THREE.OrthographicCamera ? camera.zoom : 1 }
    let next: Pose | null = null
    if (command.kind === 'reset') next = homeRef.current
    else if (command.kind === 'focus' && command.id != null && model.buildings[command.id]) {
      const b = model.buildings[command.id]
      const target = new THREE.Vector3(b.x, Math.max(b.height, 0.1) * 0.5, b.z)
      const offset = start.pos.clone().sub(start.target)
      if (ortho) next = { pos: target.clone().add(offset), target, zoom: homeRef.current.zoom * 2.4 }
      else {
        const dist = 6 + b.height * 0.9
        next = { pos: target.clone().add(offset.setLength(dist)), target, zoom: 1 }
      }
    } else if (command.kind === 'zoomIn' || command.kind === 'zoomOut') {
      const k = command.kind === 'zoomIn' ? 0.7 : 1 / 0.7
      const offset = start.pos.clone().sub(start.target)
      next = ortho
        ? { pos: start.pos, target: start.target, zoom: start.zoom / k }
        : { pos: start.target.clone().add(offset.multiplyScalar(k)), target: start.target, zoom: 1 }
    }
    if (!next) return
    if (reduced) apply(next)
    else {
      goal.current = next
      invalidate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command])

  useFrame((state, dt) => {
    const g = goal.current
    const c = controls.current
    if (!g || !c) return
    const k = 1 - Math.exp(-6 * Math.min(dt, 0.05))
    camera.position.lerp(g.pos, k)
    c.target.lerp(g.target, k)
    let zoomDone = true
    if (camera instanceof THREE.OrthographicCamera) {
      camera.zoom += (g.zoom - camera.zoom) * k
      camera.updateProjectionMatrix()
      zoomDone = Math.abs(camera.zoom - g.zoom) < g.zoom * 0.002
    }
    c.update()
    if (camera.position.distanceTo(g.pos) < 0.01 && c.target.distanceTo(g.target) < 0.01 && zoomDone) {
      camera.position.copy(g.pos)
      c.target.copy(g.target)
      goal.current = null
    }
    state.invalidate()
  })

  const span = Math.max(model.extent.width, model.extent.depth, 11)
  return (
    <>
      {ortho ? (
        <OrthographicCamera makeDefault position={home.pos.toArray()} zoom={home.zoom} near={-500} far={1000} />
      ) : (
        <PerspectiveCamera makeDefault position={home.pos.toArray()} fov={34} near={0.1} far={800} />
      )}
      <OrbitControls
        ref={controls}
        makeDefault
        enabled={interactive}
        enableDamping
        dampingFactor={0.09}
        autoRotate={autoRotate && !reduced}
        autoRotateSpeed={0.55}
        maxPolarAngle={view === 'plan' ? 0.001 : Math.PI / 2 - 0.04}
        minPolarAngle={view === 'plan' ? 0 : 0}
        enableRotate={view !== 'plan'}
        minDistance={3}
        maxDistance={span * 5}
        minZoom={5}
        maxZoom={400}
        screenSpacePanning
        onStart={() => {
          goal.current = null
        }}
      />
    </>
  )
}
