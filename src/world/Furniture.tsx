import { useEffect, useMemo } from 'react'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import type { CityModel } from '../core/types'
import { formatNumber } from '../core/format'
import { FOOT } from './constants'
import { THEMES } from './themes'
import type { World } from '../core/worlds'

/** Decorative ground: a plinth, district pads and faint lines. None of it encodes data. */
export function Ground({ model, shadows, world }: { model: CityModel; shadows: boolean; world: World }) {
  const theme = THEMES[world]
  const { width, depth } = model.extent
  const pad = 3
  const lines = useMemo(() => {
    const pts: number[] = []
    for (const dist of model.districts) {
      const x0 = dist.cx - dist.width / 2 - 0.55
      const x1 = dist.cx + dist.width / 2 + 0.55
      const z0 = dist.cz - dist.depth / 2 - 0.55
      const z1 = dist.cz + dist.depth / 2 + 0.55
      pts.push(x0, 0.012, z0, x1, 0.012, z0, x1, 0.012, z0, x1, 0.012, z1, x1, 0.012, z1, x0, 0.012, z1, x0, 0.012, z1, x0, 0.012, z0)
    }
    // Decorative extras per world (aisles, floor tiles, garden rows).
    const W = width + pad * 2
    const D = depth + pad * 2
    if (theme.deco === 'tiles') {
      for (let x = -W / 2; x <= W / 2 + 0.01; x += 1) pts.push(x, 0.006, -D / 2, x, 0.006, D / 2)
      for (let z = -D / 2; z <= D / 2 + 0.01; z += 1) pts.push(-W / 2, 0.006, z, W / 2, 0.006, z)
    } else if (theme.deco === 'rows') {
      for (let z = -D / 2; z <= D / 2 + 0.01; z += 1) pts.push(-W / 2, 0.005, z, W / 2, 0.005, z)
    } else if (theme.deco === 'rings') {
      const R = Math.hypot(W, D) / 2
      for (let r = 3; r <= R + 2; r += 3) for (let i = 0; i < 72; i++) {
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
  const dim = world === 'galaxy'
  return (
    <group>
      {theme.plinth && (
        <mesh position={[0, -0.25, 0]} receiveShadow={shadows}>
          <boxGeometry args={[width + pad * 2, 0.5, depth + pad * 2]} />
          <meshStandardMaterial color={theme.plinth} roughness={1} />
        </mesh>
      )}
      {model.districts.map((d) => (
        <mesh key={d.id} position={[d.cx, 0.004, d.cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
          <planeGeometry args={[d.width + 1.1, d.depth + 1.1]} />
          <meshStandardMaterial color={theme.pad} roughness={1} transparent={dim} opacity={dim ? 0.55 : 1} />
        </mesh>
      ))}
      <lineSegments geometry={geo}>
        <lineBasicMaterial color={theme.line} transparent={dim} opacity={dim ? 0.7 : 1} />
      </lineSegments>
      {/* Infinite-feeling field that fades into the page colour. */}
      <mesh position={[0, -0.51, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color={theme.bg} roughness={1} />
      </mesh>
    </group>
  )
}

export function Lights({ model, shadows, big, world }: { model: CityModel; shadows: boolean; big: boolean; world: World }) {
  const t = THEMES[world]
  const span = Math.max(model.extent.width, model.extent.depth, 6) * 0.8 + model.extent.maxHeight
  return (
    <>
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
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
      />
      <directionalLight position={[-span, span * 0.4, -span * 0.6]} intensity={t.fill[1]} color={t.fill[0]} />
    </>
  )
}

export function DistrictLabels({ model, visibleDistricts }: { model: CityModel; visibleDistricts: Set<number> }) {
  if (model.districts.length <= 1 || model.districts.length > 40) return null
  return (
    <>
      {model.districts.map((d) =>
        visibleDistricts.has(d.id) ? (
          <Html key={d.id} position={[d.cx, 0.02, d.cz + d.depth / 2 + 0.75]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <span className="district-label">{d.name || '—'}</span>
          </Html>
        ) : null,
      )}
    </>
  )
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
    <group position={[x, 0, z]}>
      <lineSegments geometry={geo}>
        <lineBasicMaterial color={ink} />
      </lineSegments>
      {height.ticks.map((t) => (
        <Html key={t.value} position={[0.45, t.height, 0]} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
          <span className="ruler-label">{formatNumber(t.value, height.format, 'compact')}</span>
        </Html>
      ))}
    </group>
  )
}

/** Outline around the selected building. */
export function SelectionBox({ model, id, world }: { model: CityModel; id: number | null; world: World }) {
  const t = THEMES[world]
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), [])
  useEffect(() => () => geo.dispose(), [geo])
  if (id === null) return null
  const b = model.buildings[id]
  if (!b) return null
  const h = Math.max(b.height, 0.06) + t.topExtra + (b.negative ? 0.55 : 0) + (b.symbol && b.symbol !== '·' && !b.missing ? 0.7 : 0)
  return (
    <lineSegments geometry={geo} position={[b.x, 0, b.z]} scale={[FOOT + 0.1, h + 0.05, FOOT + 0.1]}>
      <lineBasicMaterial color={t.ink} />
    </lineSegments>
  )
}
