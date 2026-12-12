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

const FOV = 34
/** Fraction of the half-viewport the city may fill at the home pose (leaves room for overlays). */
const FIT = 0.9
const PERSPECTIVE_DIR = new THREE.Vector3(0.72, 0.6, 1).normalize()
/** Tall, narrow viewports (phones) look down more steeply, so the plan fills the height instead of a thin band. */
const PORTRAIT_DIR = new THREE.Vector3(0.6, 1.05, 0.85).normalize()
const ISO_DIR = new THREE.Vector3(1, 0.9, 1).normalize()

/** What the home pose must show: the ground under every footprint, the ruler, and the tallest tops. */
function framePoints(model: CityModel, ruler: boolean): THREE.Vector3[] {
  const w = model.extent.width / 2 + 1.2
  const d = model.extent.depth / 2 + 1.2
  const pts: THREE.Vector3[] = []
  for (const x of [-w, w]) for (const z of [-d, d]) pts.push(new THREE.Vector3(x, 0, z))
  if (ruler) pts.push(new THREE.Vector3(-model.extent.width / 2 - 1.6, model.extent.maxHeight + 0.3, model.extent.depth / 2 + 1.6))
  // The tallest few hundred buildings bound the skyline; +0.9 leaves room for rooftop markers and caps.
  const tall = [...model.buildings].sort((a, b) => b.height - a.height).slice(0, 240)
  for (const b of tall) pts.push(new THREE.Vector3(b.x, b.height + 0.9, b.z))
  return pts
}

const tmpPersp = new THREE.PerspectiveCamera()
const tmpOrtho = new THREE.OrthographicCamera()
const tmpV = new THREE.Vector3()

/** Projected bounds of the points, in normalised device coordinates. */
function ndcBounds(cam: THREE.Camera, pts: THREE.Vector3[]) {
  cam.updateMatrixWorld()
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const p of pts) {
    tmpV.copy(p).project(cam)
    x0 = Math.min(x0, tmpV.x); x1 = Math.max(x1, tmpV.x)
    y0 = Math.min(y0, tmpV.y); y1 = Math.max(y1, tmpV.y)
  }
  return { x0, x1, y0, y1, spread: Math.max(-x0, x1, -y0, y1) }
}

/** Closest pose, along a fixed viewing direction, at which the whole city fits and sits centred. */
function homePose(model: CityModel, view: ViewMode, viewport: { width: number; height: number }, preview = false): Pose {
  // The landing preview has no ruler and no overlays, so it can fill more of its frame.
  const pts = framePoints(model, !preview)
  const MARGIN = preview ? 0.96 : FIT
  const H = model.extent.maxHeight
  const aspect = Math.max(viewport.width, 1) / Math.max(viewport.height, 1)
  if (view === 'perspective') {
    const dir = aspect < 0.85 ? PORTRAIT_DIR : PERSPECTIVE_DIR
    const target = new THREE.Vector3(0, H * 0.3, 0)
    tmpPersp.fov = FOV
    tmpPersp.aspect = aspect
    tmpPersp.near = 0.1
    tmpPersp.far = 5000
    tmpPersp.updateProjectionMatrix()
    let dist = 40
    for (let pass = 0; pass < 3; pass++) {
      // Binary search on distance: the projected spread shrinks monotonically as the camera backs away.
      let lo = 2
      let hi = 4000
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2
        tmpPersp.position.copy(target).addScaledVector(dir, mid)
        tmpPersp.lookAt(target)
        if (ndcBounds(tmpPersp, pts).spread > MARGIN) lo = mid
        else hi = mid
      }
      dist = hi
      if (pass === 2) break
      // Re-centre: slide the target in the view plane by the offset of the projected bounds.
      tmpPersp.position.copy(target).addScaledVector(dir, dist)
      tmpPersp.lookAt(target)
      const b = ndcBounds(tmpPersp, pts)
      const halfH = dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2))
      const right = new THREE.Vector3().setFromMatrixColumn(tmpPersp.matrixWorld, 0)
      const up = new THREE.Vector3().setFromMatrixColumn(tmpPersp.matrixWorld, 1)
      target.addScaledVector(right, ((b.x0 + b.x1) / 2) * halfH * aspect).addScaledVector(up, ((b.y0 + b.y1) / 2) * halfH)
    }
    return { pos: target.clone().addScaledVector(dir, dist), target, zoom: 1 }
  }
  const plan = view === 'plan'
  const target = plan ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(0, H * 0.35, 0)
  const span = Math.max(model.extent.width, model.extent.depth, 11) + H
  const dir = plan ? new THREE.Vector3(0, 1, 0.000001).normalize() : ISO_DIR
  const dist = plan ? span * 3 : span * 2.2
  tmpOrtho.left = -viewport.width / 2
  tmpOrtho.right = viewport.width / 2
  tmpOrtho.top = viewport.height / 2
  tmpOrtho.bottom = -viewport.height / 2
  tmpOrtho.near = -500
  tmpOrtho.far = 5000
  tmpOrtho.zoom = 1
  tmpOrtho.updateProjectionMatrix()
  tmpOrtho.position.copy(target).addScaledVector(dir, dist)
  tmpOrtho.lookAt(target)
  const b = ndcBounds(tmpOrtho, pts)
  // Centre, then fit (orthographic: the projected size doesn't depend on distance).
  const right = new THREE.Vector3().setFromMatrixColumn(tmpOrtho.matrixWorld, 0)
  const up = new THREE.Vector3().setFromMatrixColumn(tmpOrtho.matrixWorld, 1)
  target.addScaledVector(right, ((b.x0 + b.x1) / 2) * viewport.width / 2).addScaledVector(up, ((b.y0 + b.y1) / 2) * viewport.height / 2)
  const half = Math.max((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, 1e-6)
  return { pos: target.clone().addScaledVector(dir, dist), target, zoom: MARGIN / half }
}

/** A pose expressed around its target, so transitions can swing around the city instead of cutting through it. */
interface Orbit {
  target: THREE.Vector3
  sph: THREE.Spherical
  zoom: number
}
const toOrbit = (p: Pose): Orbit => ({ target: p.target.clone(), sph: new THREE.Spherical().setFromVector3(p.pos.clone().sub(p.target)), zoom: p.zoom })

interface Tween {
  from: Orbit
  to: Orbit
  t0: number
  dur: number
}

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)
const lerpAngle = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * k
}

interface Props {
  model: CityModel
  view: ViewMode
  command: CameraCommand | null
  reduced: boolean
  autoRotate?: boolean
  interactive: boolean
}

/** Owns camera + orbit controls: fitted home poses, eased focus/reset/zoom, gentle arrival, bounded panning. */
export function CameraRig({ model, view, command, reduced, autoRotate = false, interactive }: Props) {
  const controls = useRef<OrbitControlsImpl>(null)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const tween = useRef<Tween | null>(null)
  /** True until the user moves the camera themselves; then resizes and new data don't yank it back. */
  const atHome = useRef(true)
  const ortho = view !== 'perspective'
  const home = useMemo(() => homePose(model, view, size, autoRotate), [model, view, size, autoRotate])
  const homeRef = useRef(home)
  homeRef.current = home

  const current = (): Pose => ({
    pos: camera.position.clone(),
    target: controls.current?.target.clone() ?? new THREE.Vector3(),
    zoom: camera instanceof THREE.OrthographicCamera ? camera.zoom : 1,
  })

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

  const glide = (from: Pose, to: Pose, dur: number) => {
    if (reduced || dur <= 0) {
      tween.current = null
      apply(to)
      return
    }
    tween.current = { from: toOrbit(from), to: toOrbit(to), t0: performance.now(), dur: dur * 1000 }
    invalidate()
  }

  // New camera (view change): start a little wider and swing into the fitted home pose.
  useEffect(() => {
    const h = homeRef.current
    atHome.current = true
    if (reduced) {
      apply(h)
      return
    }
    const o = toOrbit(h)
    o.sph.radius *= 1.22
    o.sph.theta -= 0.32
    o.sph.phi = Math.max(0.05, o.sph.phi - (view === 'plan' ? 0 : 0.08))
    const start: Pose = { pos: new THREE.Vector3().setFromSpherical(o.sph).add(o.target), target: h.target.clone(), zoom: h.zoom * 0.82 }
    apply(start)
    glide(start, h, 1.5)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, view])

  // New data or a resized viewport: follow the new home only if the user hasn't moved away from it.
  const firstModel = useRef(true)
  useEffect(() => {
    if (firstModel.current) {
      firstModel.current = false
      return
    }
    if (atHome.current) glide(current(), homeRef.current, 0.7)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home])

  useEffect(() => {
    if (!command) return
    const c = controls.current
    if (!c) return
    const start = current()
    let next: Pose | null = null
    let dur = 1.1
    if (command.kind === 'reset') {
      next = homeRef.current
      atHome.current = true
    } else if (command.kind === 'focus' && command.id != null && model.buildings[command.id]) {
      const b = model.buildings[command.id]
      const target = new THREE.Vector3(b.x, Math.max(b.height, 0.1) * 0.5, b.z)
      const offset = start.pos.clone().sub(start.target)
      if (ortho) next = { pos: target.clone().add(offset), target, zoom: homeRef.current.zoom * 2.4 }
      else {
        // Look down steeply enough to see over taller neighbours, from the side the user is already on.
        const sph = new THREE.Spherical().setFromVector3(offset)
        sph.radius = Math.max(7, 4.5 + b.height * 0.85)
        sph.phi = THREE.MathUtils.clamp(sph.phi, 0.3, 0.78)
        next = { pos: target.clone().add(new THREE.Vector3().setFromSpherical(sph)), target, zoom: 1 }
      }
      atHome.current = false
    } else if (command.kind === 'zoomIn' || command.kind === 'zoomOut') {
      const k = command.kind === 'zoomIn' ? 0.7 : 1 / 0.7
      const offset = start.pos.clone().sub(start.target)
      next = ortho
        ? { pos: start.pos, target: start.target, zoom: start.zoom / k }
        : { pos: start.target.clone().add(offset.multiplyScalar(k)), target: start.target, zoom: 1 }
      dur = 0.4
      atHome.current = false
    }
    if (next) glide(start, next, dur)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command])

  useFrame((state) => {
    const tw = tween.current
    const c = controls.current
    if (!tw || !c) return
    const u = Math.min(1, (performance.now() - tw.t0) / tw.dur)
    const k = ease(u)
    const { from, to } = tw
    c.target.lerpVectors(from.target, to.target, k)
    const sph = new THREE.Spherical(
      Math.exp(THREE.MathUtils.lerp(Math.log(from.sph.radius), Math.log(to.sph.radius), k)),
      THREE.MathUtils.lerp(from.sph.phi, to.sph.phi, k),
      lerpAngle(from.sph.theta, to.sph.theta, k),
    )
    camera.position.setFromSpherical(sph).add(c.target)
    if (camera instanceof THREE.OrthographicCamera) {
      camera.zoom = Math.exp(THREE.MathUtils.lerp(Math.log(from.zoom), Math.log(to.zoom), k))
      camera.updateProjectionMatrix()
    }
    c.update()
    if (u >= 1) tween.current = null
    state.invalidate()
  })

  // Keep the orbit target over the model so panning can't lose the city off-screen.
  const bounds = useMemo(
    () => ({ x: model.extent.width / 2 + 3, z: model.extent.depth / 2 + 3, y: Math.max(model.extent.maxHeight, 1) }),
    [model.extent],
  )
  const clampTarget = () => {
    const c = controls.current
    if (!c || tween.current) return
    const t = c.target
    const cx = THREE.MathUtils.clamp(t.x, -bounds.x, bounds.x)
    const cy = THREE.MathUtils.clamp(t.y, 0, bounds.y)
    const cz = THREE.MathUtils.clamp(t.z, -bounds.z, bounds.z)
    if (cx === t.x && cy === t.y && cz === t.z) return
    const shift = new THREE.Vector3(cx - t.x, cy - t.y, cz - t.z)
    t.add(shift)
    camera.position.add(shift)
  }

  const far = home.pos.distanceTo(home.target)

  // Fog starts beyond the far side of the city at its home pose, so it never tints the data.
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    if (!(scene.fog instanceof THREE.Fog)) return
    const span = Math.max(model.extent.width, model.extent.depth, 11) + model.extent.maxHeight
    scene.fog.near = far + span * 0.7
    scene.fog.far = scene.fog.near + far + span * 5
    invalidate()
  }, [scene, far, model.extent, invalidate])

  // Camera props are applied whenever they change, so pass the pose only once per camera: after that
  // the rig moves it (otherwise a resize would teleport a camera the user had moved).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const initial = useMemo(() => ({ pos: home.pos.toArray(), zoom: home.zoom }), [ortho])
  return (
    <>
      {ortho ? (
        <OrthographicCamera makeDefault position={initial.pos} zoom={initial.zoom} near={-500} far={5000} />
      ) : (
        <PerspectiveCamera makeDefault position={initial.pos} fov={FOV} near={0.1} far={Math.max(800, far * 8)} />
      )}
      <OrbitControls
        ref={controls}
        makeDefault
        enabled={interactive}
        enableDamping
        dampingFactor={0.085}
        rotateSpeed={0.7}
        zoomSpeed={0.9}
        zoomToCursor
        autoRotate={autoRotate && !reduced}
        autoRotateSpeed={0.5}
        maxPolarAngle={view === 'plan' ? 0.001 : Math.PI / 2 - 0.06}
        minPolarAngle={0}
        enableRotate={view !== 'plan'}
        minDistance={2.5}
        maxDistance={far * 2.5}
        minZoom={home.zoom * 0.4}
        maxZoom={home.zoom * 40}
        screenSpacePanning
        onStart={() => {
          tween.current = null
          atHome.current = false
        }}
        onChange={clampTarget}
      />
    </>
  )
}
