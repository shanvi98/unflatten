import { useEffect, useMemo } from 'react'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import type { CityModel } from '../core/types'
import { formatNumber } from '../core/format'
import { BG, FOOT, INK } from './constants'

/** Decorative ground: a plinth, district pads and faint street lines. None of it encodes data. */
export function Ground({ model, shadows }: { model: CityModel; shadows: boolean }) {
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
    return new Float32Array(pts)
  }, [model])
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(lines, 3))
    return g
  }, [lines])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <group>
      <mesh position={[0, -0.25, 0]} receiveShadow={shadows}>
        <boxGeometry args={[width + pad * 2, 0.5, depth + pad * 2]} />
        <meshStandardMaterial color="#cbbfa8" roughness={1} />
      </mesh>
      {model.districts.map((d) => (
        <mesh key={d.id} position={[d.cx, 0.004, d.cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
          <planeGeometry args={[d.width + 1.1, d.depth + 1.1]} />
          <meshStandardMaterial color="#e6dcc7" roughness={1} />
        </mesh>
      ))}
      <lineSegments geometry={geo}>
        <lineBasicMaterial color="#a89c84" />
      </lineSegments>
      {/* Infinite-feeling field that fades into the page colour. */}
      <mesh position={[0, -0.51, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color={BG} roughness={1} />
      </mesh>
    </group>
  )
}

export function Lights({ model, shadows, big }: { model: CityModel; shadows: boolean; big: boolean }) {
  const span = Math.max(model.extent.width, model.extent.depth, 6) * 0.8 + model.extent.maxHeight
  return (
    <>
      <hemisphereLight args={['#fff6e6', '#b8a98f', 1.1]} />
      <directionalLight
        position={[span * 0.7, span * 1.1, span * 0.45]}
        intensity={2.3}
        color="#fff0d8"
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
      <directionalLight position={[-span, span * 0.4, -span * 0.6]} intensity={0.45} color="#c9d7ff" />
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
export function Ruler({ model }: { model: CityModel }) {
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
        <lineBasicMaterial color={INK} />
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
export function SelectionBox({ model, id }: { model: CityModel; id: number | null }) {
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), [])
  useEffect(() => () => geo.dispose(), [geo])
  if (id === null) return null
  const b = model.buildings[id]
  if (!b) return null
  const h = Math.max(b.height, 0.06) + (b.negative ? 0.55 : 0) + (b.symbol && b.symbol !== '·' && !b.missing ? 0.7 : 0)
  return (
    <lineSegments geometry={geo} position={[b.x, 0, b.z]} scale={[FOOT + 0.1, h + 0.05, FOOT + 0.1]}>
      <lineBasicMaterial color={INK} />
    </lineSegments>
  )
}
