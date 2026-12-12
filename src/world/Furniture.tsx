import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { CityModel } from '../core/types'
import { formatNumber } from '../core/format'
import { mulberry32 } from '../core/rng'
import { FOOT } from './constants'
import { THEMES } from './themes'
import { contactTexture } from './textures'
import type { World } from '../core/worlds'

const PAD = 3

/** Decorative ground: a model base, district pads with kerbs and faint lines. None of it encodes data. */
export function Ground({ model, shadows, world }: { model: CityModel; shadows: boolean; world: World }) {
  const theme = THEMES[world]
  const { width, depth } = model.extent
  const lines = useMemo(() => {
    const pts: number[] = []
    for (const dist of model.districts) {
      const x0 = dist.cx - dist.width / 2 - 0.55
      const x1 = dist.cx + dist.width / 2 + 0.55
      const z0 = dist.cz - dist.depth / 2 - 0.55
      const z1 = dist.cz + dist.depth / 2 + 0.55
      pts.push(x0, 0.012, z0, x1, 0.012, z0, x1, 0.012, z0, x1, 0.012, z1, x1, 0.012, z1, x0, 0.012, z1, x0, 0.012, z1, x0, 0.012, z0)
    }
    // Decorative extras per world (floor tiles, garden rows, orbit rings).
    const W = width + PAD * 2
    const D = depth + PAD * 2
    if (theme.deco === 'tiles') {
      for (let x = -W / 2; x <= W / 2 + 0.01; x += 1) pts.push(x, 0.006, -D / 2, x, 0.006, D / 2)
      for (let z = -D / 2; z <= D / 2 + 0.01; z += 1) pts.push(-W / 2, 0.006, z, W / 2, 0.006, z)
    } else if (theme.deco === 'rows') {
      for (let z = -D / 2; z <= D / 2 + 0.01; z += 1) pts.push(-W / 2, 0.005, z, W / 2, 0.005, z)
    } else if (theme.deco === 'rings') {
      const R = Math.hypot(W, D) / 2
      for (let r = 3; r <= R + 2; r += 3)
        for (let i = 0; i < 72; i++) {
          const a0 = (i / 72) * Math.PI * 2
          const a1 = ((i + 1) / 72) * Math.PI * 2
          pts.push(Math.cos(a0) * r, 0.004, Math.sin(a0) * r, Math.cos(a1) * r, 0.004, Math.sin(a1) * r)
        }
    }
    return new Float32Array(pts)
  }, [model, theme.deco, width, depth])
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(lines, 3))
    return g
  }, [lines])
  useEffect(() => () => geo.dispose(), [geo])

  // Kerbs sit on the pad edge, 0.55 outside the district bounds, so they never touch a footprint.
  const curbs = useMemo(() => {
    const c = theme.curb
    if (!c) return null
    const parts: THREE.BufferGeometry[] = []
    for (const d of model.districts) {
      const w = d.width + 1.1
      const dd = d.depth + 1.1
      const y = c.height / 2
      const box = (sx: number, sz: number, x: number, z: number) => parts.push(new THREE.BoxGeometry(sx, c.height, sz).translate(x, y, z))
      box(w, c.width, d.cx, d.cz - dd / 2 + c.width / 2)
      box(w, c.width, d.cx, d.cz + dd / 2 - c.width / 2)
      box(c.width, dd - c.width * 2, d.cx - w / 2 + c.width / 2, d.cz)
      box(c.width, dd - c.width * 2, d.cx + w / 2 - c.width / 2, d.cz)
    }
    const merged = parts.length ? mergeGeometries(parts) : null
    parts.forEach((p) => p.dispose())
    return merged
  }, [model.districts, theme.curb])
  useEffect(() => () => curbs?.dispose(), [curbs])

  const baseShade = useMemo(() => contactTexture(), [])
  useEffect(() => () => baseShade.dispose(), [baseShade])
  const dim = world === 'galaxy'
  const lip = useMemo(() => (theme.plinth ? new THREE.Color(theme.plinth).multiplyScalar(0.82).getStyle() : null), [theme.plinth])
  return (
    <group>
      {theme.plinth && (
        <>
          <mesh position={[0, -0.21, 0]} receiveShadow={shadows}>
            <boxGeometry args={[width + PAD * 2, 0.42, depth + PAD * 2]} />
            <meshStandardMaterial color={theme.plinth} roughness={0.95} />
          </mesh>
          {/* A slightly wider, darker foot: reads as a model base, like an architect's maquette. */}
          <mesh position={[0, -0.47, 0]}>
            <boxGeometry args={[width + PAD * 2 + 0.5, 0.1, depth + PAD * 2 + 0.5]} />
            <meshStandardMaterial color={lip!} roughness={1} />
          </mesh>
        </>
      )}
      {model.districts.map((d) => (
        <mesh key={d.id} position={[d.cx, 0.004, d.cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
          <planeGeometry args={[d.width + 1.1, d.depth + 1.1]} />
          <meshStandardMaterial color={theme.pad} roughness={1} transparent={dim} opacity={dim ? 0.55 : 1} />
        </mesh>
      ))}
      {curbs && theme.curb && (
        <mesh geometry={curbs} castShadow={shadows} receiveShadow={shadows} raycast={() => null}>
          <meshStandardMaterial color={theme.curb.color} roughness={0.9} />
        </mesh>
      )}
      <lineSegments geometry={geo} raycast={() => null}>
        <lineBasicMaterial color={theme.line} transparent={dim} opacity={dim ? 0.7 : 1} />
      </lineSegments>
      {theme.plinth && (
        <>
          {/* Unlit, so the field is exactly the page colour and the model base appears to rest on the page. */}
          <mesh position={[0, -0.53, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
            <planeGeometry args={[600, 600]} />
            <meshBasicMaterial color={theme.bg} toneMapped={false} />
          </mesh>
          <mesh position={[0.6, -0.525, 0.5]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
            <planeGeometry args={[width + PAD * 2 + 4, depth + PAD * 2 + 4]} />
            <meshBasicMaterial color="#000000" alphaMap={baseShade} transparent opacity={theme.dark ? 0.5 : 0.22} depthWrite={false} toneMapped={false} />
          </mesh>
        </>
      )}
      {world === 'galaxy' && <Stars span={Math.max(width, depth, 12)} />}
    </group>
  )
}

/** Distant, dim, deterministic star field for the galaxy world. Decoration only: not pickable, no data. */
function Stars({ span }: { span: number }) {
  const geo = useMemo(() => {
    const rand = mulberry32(7)
    const n = 1400
    const pos = new Float32Array(n * 3)
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const u = rand() * 2 - 1
      const a = rand() * Math.PI * 2
      const r = span * (5 + rand() * 4)
      const s = Math.sqrt(1 - u * u)
      pos.set([Math.cos(a) * s * r, u * r * 0.7, Math.sin(a) * s * r], i * 3)
      const b = 0.35 + rand() * 0.5
      col.set([b * 0.9, b * 0.93, b], i * 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  }, [span])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <points geometry={geo} raycast={() => null}>
      <pointsMaterial size={1.6} sizeAttenuation={false} vertexColors transparent opacity={0.85} depthWrite={false} toneMapped={false} fog={false} />
    </points>
  )
}

/** Soft studio reflections from a procedural room (built locally, no files or network). */
function StudioEnvironment({ intensity }: { intensity: number }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const target = pmrem.fromScene(room, 0.04)
    room.dispose()
    pmrem.dispose()
    scene.environment = target.texture
    invalidate()
    return () => {
      scene.environment = null
      target.dispose()
    }
  }, [gl, scene, invalidate])
  useEffect(() => {
    scene.environmentIntensity = intensity
    invalidate()
  }, [scene, intensity, invalidate])
  return null
}

export function Lights({ model, shadows, big, world }: { model: CityModel; shadows: boolean; big: boolean; world: World }) {
  const t = THEMES[world]
  const span = Math.max(model.extent.width, model.extent.depth, 6) * 0.8 + model.extent.maxHeight
  return (
    <>
      <StudioEnvironment intensity={t.env} />
      <hemisphereLight args={t.hemi} />
      <directionalLight
        position={[span * 0.7, span * 1.1, span * 0.45]}
        intensity={t.sun[1]}
        color={t.sun[0]}
        castShadow={shadows}
        shadow-mapSize={big ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
        shadow-camera-near={0.5}
        shadow-camera-far={span * 4}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
        shadow-radius={big ? 3.5 : 2.5}
        shadow-intensity={t.shadow}
      />
      <directionalLight position={[-span, span * 0.4, -span * 0.6]} intensity={t.fill[1]} color={t.fill[0]} />
    </>
  )
}

/** A label pinned to a world position, drawn as plain DOM over the canvas (no per-label React roots). */
export interface LabelSpec {
  key: string
  pos: [number, number, number]
  text: string
  kind: 'district' | 'ruler'
}

export function districtLabels(model: CityModel, visibleDistricts: Set<number>): LabelSpec[] {
  if (model.districts.length <= 1 || model.districts.length > 40) return []
  return model.districts
    .filter((d) => visibleDistricts.has(d.id))
    .map((d) => ({ key: `d${d.id}`, pos: [d.cx, 0.02, d.cz + d.depth / 2 + 0.75], text: d.name || '—', kind: 'district' }))
}

export function rulerLabels(model: CityModel): LabelSpec[] {
  const { height, extent } = model
  if (!height.mapped || height.max <= 0) return []
  const x = -extent.width / 2 - 1.6 + 0.45
  const z = extent.depth / 2 + 1.6
  return height.ticks.map((t) => ({ key: `r${t.value}`, pos: [x, t.height, z], text: formatNumber(t.value, height.format, 'compact'), kind: 'ruler' }))
}

/** Moves the DOM labels to their projected positions, only on frames that are actually rendered. */
export function LabelProjector({ specs, els }: { specs: LabelSpec[]; els: React.RefObject<Map<string, HTMLElement>> }) {
  const v = useMemo(() => new THREE.Vector3(), [])
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    invalidate()
  }, [specs, invalidate])
  useFrame(({ camera, size }) => {
    for (const s of specs) {
      const el = els.current.get(s.key)
      if (!el) continue
      v.set(s.pos[0], s.pos[1], s.pos[2]).project(camera)
      const off = v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3
      const next = off ? 'off' : `translate3d(${((v.x * 0.5 + 0.5) * size.width).toFixed(1)}px,${((-v.y * 0.5 + 0.5) * size.height).toFixed(1)}px,0)`
      if (el.dataset.t === next) continue
      el.dataset.t = next
      if (off) el.style.visibility = 'hidden'
      else {
        el.style.visibility = ''
        el.style.transform = next
      }
    }
  })
  return null
}

/** Vertical ruler from the zero baseline, ticked in data units through the same scale as the buildings. */
export function Ruler({ model, world }: { model: CityModel; world: World }) {
  const ink = THEMES[world].ink
  const { height, extent } = model
  const x = -extent.width / 2 - 1.6
  const z = extent.depth / 2 + 1.6
  const geo = useMemo(() => {
    const pts: number[] = [0, 0, 0, 0, extent.maxHeight, 0]
    for (const t of height.ticks) pts.push(0, t.height, 0, 0.35, t.height, 0)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3))
    return g
  }, [height.ticks, extent.maxHeight])
  useEffect(() => () => geo.dispose(), [geo])
  if (!height.mapped || height.max <= 0) return null
  return (
    <lineSegments geometry={geo} position={[x, 0, z]} raycast={() => null}>
      <lineBasicMaterial color={ink} />
    </lineSegments>
  )
}

/** Outline around the selected building, with a soft pulse unless motion is reduced. */
export function SelectionBox({ model, id, world, reduced }: { model: CityModel; id: number | null; world: World; reduced: boolean }) {
  const t = THEMES[world]
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), [])
  useEffect(() => () => geo.dispose(), [geo])
  const mat = useRef<THREE.LineBasicMaterial>(null)
  const since = useRef(0)
  useEffect(() => {
    since.current = performance.now()
  }, [id])
  useFrame((state) => {
    if (!mat.current || reduced || id === null) return
    // A short settle-in pulse after selecting, then steady (keeps the demand frameloop idle).
    const k = (performance.now() - since.current) / 1000
    if (k > 1.2) {
      mat.current.opacity = 1
      return
    }
    mat.current.opacity = 0.55 + 0.45 * Math.abs(Math.cos(k * Math.PI * 1.6))
    state.invalidate()
  })
  if (id === null) return null
  const b = model.buildings[id]
  if (!b) return null
  const h = Math.max(b.height, 0.06) + t.topExtra + (b.negative ? 0.55 : 0) + (b.symbol && b.symbol !== '·' && !b.missing ? 0.7 : 0)
  return (
    <lineSegments geometry={geo} position={[b.x, 0, b.z]} scale={[FOOT + 0.1, h + 0.05, FOOT + 0.1]} raycast={() => null}>
      <lineBasicMaterial ref={mat} color={t.ink} transparent />
    </lineSegments>
  )
}
