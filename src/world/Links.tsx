import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { CityModel } from '../core/types'
import { THEMES } from './themes'
import type { World } from '../core/worlds'

interface Props {
  world: World
  model: CityModel
  visible: boolean[]
  selectedId: number | null
  reduced: boolean
}

function topOf(model: CityModel, id: number, extra: number): THREE.Vector3 {
  const b = model.buildings[id]
  return new THREE.Vector3(b.x, Math.max(b.height, 0.05) + extra, b.z)
}

/** Arcs from source top to target top, with arrowheads for direction. Drawn only for mapped relationship data. */
export function Links({ world, model, visible, selectedId, reduced }: Props) {
  const theme = THEMES[world]
  const invalidate = useThree((s) => s.invalidate)
  const packets = useRef<THREE.InstancedMesh>(null)

  const drawn = useMemo(
    () => model.links.filter((l) => visible[l.from] !== false && visible[l.to] !== false && !model.buildings[l.from].missing && !model.buildings[l.to].missing),
    [model, visible],
  )

  const built = useMemo(() => {
    const max = model.linkInfo?.max || 1
    const tubes: THREE.BufferGeometry[] = []
    const hot: THREE.BufferGeometry[] = []
    const arrows: { pos: THREE.Vector3; dir: THREE.Vector3; r: number }[] = []
    const curves: { curve: THREE.QuadraticBezierCurve3; phase: number; w: number }[] = []
    drawn.forEach((l, i) => {
      const a = topOf(model, l.from, 0.05)
      const b = topOf(model, l.to, 0.05)
      const d = a.distanceTo(b)
      const mid = a.clone().add(b).multiplyScalar(0.5)
      mid.y += Math.max(1.2, d * 0.32) + Math.max(a.y, b.y) * 0.15
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
      const r = 0.022 + 0.07 * Math.sqrt(l.weight / max)
      const g = new THREE.TubeGeometry(curve, 24, r, 5, false)
      const isHot = selectedId !== null && (l.from === selectedId || l.to === selectedId)
      ;(isHot ? hot : tubes).push(g)
      const at = curve.getPoint(0.72)
      arrows.push({ pos: at, dir: curve.getTangent(0.72).normalize(), r: Math.max(r * 2.6, 0.1) })
      curves.push({ curve, phase: (i * 0.37) % 1, w: l.weight / max })
    })
    return {
      tubes: tubes.length ? mergeGeometries(tubes) : null,
      hot: hot.length ? mergeGeometries(hot) : null,
      arrows,
      curves,
    }
  }, [drawn, model, selectedId])

  useEffect(
    () => () => {
      built.tubes?.dispose()
      built.hot?.dispose()
    },
    [built],
  )

  const cone = useMemo(() => new THREE.ConeGeometry(1, 2.4, 8).rotateX(Math.PI / 2), [])
  const arrowRef = useRef<THREE.InstancedMesh>(null)
  useEffect(() => () => cone.dispose(), [cone])
  useEffect(() => {
    const m = arrowRef.current
    if (!m) return
    const d = new THREE.Object3D()
    built.arrows.forEach((a, i) => {
      d.position.copy(a.pos)
      d.lookAt(a.pos.clone().add(a.dir))
      d.scale.setScalar(a.r)
      d.updateMatrix()
      m.setMatrixAt(i, d.matrix)
    })
    m.instanceMatrix.needsUpdate = true
    invalidate()
  }, [built, invalidate])

  // Moving packets show flow direction; skipped for reduced motion (arrowheads still show it).
  const animate = !reduced && world === 'warehouse' && built.curves.length > 0
  const dummy = useMemo(() => new THREE.Object3D(), [])
  useFrame((state) => {
    const m = packets.current
    if (!m || !animate) return
    const t = state.clock.elapsedTime
    built.curves.forEach((c, i) => {
      const u = (c.phase + t * 0.16) % 1
      dummy.position.copy(c.curve.getPoint(u))
      dummy.scale.setScalar(0.07 + 0.09 * Math.sqrt(c.w))
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
    state.invalidate()
  })

  if (drawn.length === 0) return null
  const dim = selectedId !== null
  return (
    <group>
      {built.tubes && (
        <mesh geometry={built.tubes} raycast={() => null}>
          <meshBasicMaterial color={theme.link} transparent opacity={dim ? 0.28 : 0.78} toneMapped={false} depthWrite={false} />
        </mesh>
      )}
      {built.hot && (
        <mesh geometry={built.hot} raycast={() => null}>
          <meshBasicMaterial color={theme.link} toneMapped={false} />
        </mesh>
      )}
      <instancedMesh key={`a${built.arrows.length}`} ref={arrowRef} args={[cone, undefined, built.arrows.length]} frustumCulled={false} raycast={() => null}>
        <meshBasicMaterial color={theme.link} toneMapped={false} />
      </instancedMesh>
      {animate && (
        <instancedMesh key={`p${built.curves.length}`} ref={packets} args={[undefined, undefined, built.curves.length]} frustumCulled={false} raycast={() => null}>
          <sphereGeometry args={[1, 8, 6]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </instancedMesh>
      )}
    </group>
  )
}
