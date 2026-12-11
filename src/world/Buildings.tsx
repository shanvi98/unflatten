import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { CityModel } from '../core/types'
import { CATEGORY_SYMBOLS, MISSING_COLOR, MISSING_SYMBOL, OTHER_SYMBOL } from '../core/model'
import { FOOT, INK, PLOT_H, SLAB } from './constants'

interface Props {
  model: CityModel
  visible: boolean[]
  selectedId: number | null
  hoveredId: number | null
  interactive: boolean
  reduced: boolean
  shadows: boolean
  onHover: (id: number | null, x: number, y: number) => void
  onSelect: (id: number | null) => void
}

/** Adds constant-pitch floor bands to side faces (also a measuring cue) and a soft base shade. */
function patchMaterial(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying float vSide;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWPos = wp.xyz;
        vSide = abs(normal.y) < 0.5 ? 1.0 : 0.0;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying float vSide;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float fl = fract(vWPos.y / 0.32);
        float line = smoothstep(0.0, 0.07, fl) * (1.0 - smoothstep(0.93, 1.0, fl));
        diffuseColor.rgb *= mix(1.0, 0.8 + 0.2 * line, vSide);
        diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 0.5, vWPos.y));`,
      )
  }
}

function hatchTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#e4ddd0'
  g.fillRect(0, 0, 64, 64)
  g.strokeStyle = '#8c8272'
  g.lineWidth = 5
  for (let i = -64; i < 128; i += 16) {
    g.beginPath()
    g.moveTo(i, 64)
    g.lineTo(i + 64, 0)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

const MARK = 0.52

/** One small roof shape per legend glyph, base at y=0, so category is readable without color. */
function markerGeometry(symbol: string): THREE.BufferGeometry {
  const merge = (parts: THREE.BufferGeometry[]) => {
    const pos: number[] = []
    const idx: number[] = []
    let off = 0
    for (const g of parts) {
      const ng = g.index ? g : g.toNonIndexed()
      const p = ng.getAttribute('position')
      for (let i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i))
      if (ng.index) for (let i = 0; i < ng.index.count; i++) idx.push(ng.index.getX(i) + off)
      else for (let i = 0; i < p.count; i++) idx.push(off + i)
      off += p.count
      g.dispose()
    }
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    out.setIndex(idx)
    out.computeVertexNormals()
    return out
  }
  const m = MARK
  switch (symbol) {
    case CATEGORY_SYMBOLS[0]: // ● dome
      return new THREE.SphereGeometry(m * 0.6, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)
    case CATEGORY_SYMBOLS[1]: // ■ cube
      return new THREE.BoxGeometry(m, m, m).translate(0, m / 2, 0)
    case CATEGORY_SYMBOLS[2]: // ▲ triangular spire (upright, 3-sided)
      return new THREE.ConeGeometry(m * 0.65, m * 1.3, 3).translate(0, m * 0.65, 0)
    case CATEGORY_SYMBOLS[3]: // ◆ diamond
      return new THREE.OctahedronGeometry(m * 0.7).translate(0, m * 0.7, 0)
    case CATEGORY_SYMBOLS[4]: // ★ star-ish: two crossed diamonds
      return merge([
        new THREE.OctahedronGeometry(m * 0.75).scale(1.5, 0.8, 0.4).translate(0, m * 0.6, 0),
        new THREE.OctahedronGeometry(m * 0.75).scale(0.4, 0.8, 1.5).translate(0, m * 0.6, 0),
      ])
    case CATEGORY_SYMBOLS[5]: // ✚ plus
      return merge([
        new THREE.BoxGeometry(m * 1.3, m * 0.4, m * 0.4).translate(0, m * 0.2, 0),
        new THREE.BoxGeometry(m * 0.4, m * 0.4, m * 1.3).translate(0, m * 0.2, 0),
      ])
    case CATEGORY_SYMBOLS[6]: // ⬢ hex plinth
      return new THREE.CylinderGeometry(m * 0.6, m * 0.6, m * 0.7, 6).translate(0, m * 0.35, 0)
    case OTHER_SYMBOL: // ○ ring
      return new THREE.TorusGeometry(m * 0.5, m * 0.14, 8, 18).rotateX(Math.PI / 2).translate(0, m * 0.14, 0)
    default:
      return new THREE.BoxGeometry(m, m, m).translate(0, m / 2, 0)
  }
}

const tmpColor = new THREE.Color()
const dummy = new THREE.Object3D()

export function Buildings({ model, visible, selectedId, hoveredId, interactive, reduced, shadows, onHover, onSelect }: Props) {
  const { buildings } = model
  const solidRef = useRef<THREE.InstancedMesh>(null)
  const plotRef = useRef<THREE.InstancedMesh>(null)
  const capRef = useRef<THREE.InstancedMesh>(null)

  const { solidIds, plotIds, capIds, slot } = useMemo(() => {
    const solidIds: number[] = []
    const plotIds: number[] = []
    const capIds: number[] = []
    const slot = new Int32Array(buildings.length)
    for (const b of buildings) {
      if (b.missing) {
        slot[b.id] = plotIds.length
        plotIds.push(b.id)
      } else {
        slot[b.id] = solidIds.length
        solidIds.push(b.id)
      }
      if (b.negative) capIds.push(b.id)
    }
    return { solidIds, plotIds, capIds, slot }
  }, [buildings])

  const markerGroups = useMemo(() => {
    const g = new Map<string, number[]>()
    for (const b of buildings) {
      if (!b.symbol || b.symbol === MISSING_SYMBOL || b.missing) continue
      const list = g.get(b.symbol)
      if (list) list.push(b.id)
      else g.set(b.symbol, [b.id])
    }
    return [...g.entries()]
  }, [buildings])
  const markerRefs = useRef(new Map<string, THREE.InstancedMesh | null>())
  const markerRes = useMemo(() => {
    const geos = new Map(markerGroups.map(([sym]) => [sym, markerGeometry(sym)]))
    const mat = new THREE.MeshStandardMaterial({ color: '#fbf5e8', roughness: 0.55 })
    return { geos, mat }
  }, [markerGroups])
  useEffect(
    () => () => {
      markerRes.geos.forEach((g) => g.dispose())
      markerRes.mat.dispose()
    },
    [markerRes],
  )

  const res = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1)
    box.translate(0, 0.5, 0)
    const cone = new THREE.ConeGeometry(0.3, 0.55, 4)
    cone.rotateY(Math.PI / 4)
    cone.rotateX(Math.PI) // apex pointing down: an inverted cap = negative
    cone.translate(0, 0.275, 0)
    const solid = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 })
    patchMaterial(solid)
    const hatch = hatchTexture()
    const plot = new THREE.MeshStandardMaterial({ roughness: 0.95, map: hatch })
    const cap = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.5 })
    return { box, cone, solid, plot, cap, hatch }
  }, [])
  useEffect(
    () => () => {
      res.box.dispose()
      res.cone.dispose()
      res.solid.dispose()
      res.plot.dispose()
      res.cap.dispose()
      res.hatch.dispose()
    },
    [res],
  )

  // Animation state per building (indexed by building id).
  const anim = useMemo(() => {
    const n = buildings.length
    const maxD = Math.max(model.extent.width, model.extent.depth, 1)
    return {
      h: new Float32Array(n),
      f: new Float32Array(n),
      th: new Float32Array(n),
      tf: new Float32Array(n),
      delay: Float32Array.from(buildings, (b) => (Math.hypot(b.x, b.z) / maxD) * 0.9),
      age: new Float32Array(n),
      dirty: true,
    }
  }, [buildings, model.extent])

  const invalidate = useThree((s) => s.invalidate)

  const colorOf = (id: number, hovered: number | null, selected: number | null) => {
    const b = buildings[id]
    tmpColor.set(b.missing ? MISSING_COLOR : b.color)
    if (id === hovered) tmpColor.lerp(new THREE.Color('#ffffff'), 0.3)
    else if (id === selected) tmpColor.lerp(new THREE.Color('#ffffff'), 0.12)
    return tmpColor
  }

  // Targets follow the filter mask.
  useLayoutEffect(() => {
    buildings.forEach((b, i) => {
      const show = visible[i] !== false
      anim.th[i] = show ? (b.missing ? PLOT_H : Math.max(b.height, SLAB)) : 0
      anim.tf[i] = show ? FOOT : 0
      if (reduced) {
        anim.h[i] = anim.th[i]
        anim.f[i] = anim.tf[i]
        anim.age[i] = 1e9
      }
    })
    anim.dirty = true
    invalidate()
  }, [buildings, visible, anim, reduced, invalidate])

  // Base colors.
  useLayoutEffect(() => {
    const s = solidRef.current
    const p = plotRef.current
    solidIds.forEach((id, j) => s?.setColorAt(j, colorOf(id, null, null)))
    plotIds.forEach((id, j) => p?.setColorAt(j, colorOf(id, null, null)))
    if (s?.instanceColor) s.instanceColor.needsUpdate = true
    if (p?.instanceColor) p.instanceColor.needsUpdate = true
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solidIds, plotIds, buildings])

  // Hover / selection highlight touches only the affected instances.
  const lastHl = useRef<(number | null)[]>([])
  useLayoutEffect(() => {
    const touched = new Set<number>([...lastHl.current, hoveredId, selectedId].filter((v): v is number => v !== null))
    for (const id of touched) {
      if (!buildings[id]) continue
      const mesh = buildings[id].missing ? plotRef.current : solidRef.current
      mesh?.setColorAt(slot[id], colorOf(id, hoveredId, selectedId))
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    lastHl.current = [hoveredId, selectedId]
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredId, selectedId, buildings, slot])

  useFrame((state, dt) => {
    const s = solidRef.current
    const p = plotRef.current
    const c = capRef.current
    if (!s && !p) return
    let moving = false
    let changed = anim.dirty
    anim.dirty = false
    const step = Math.min(dt, 0.12) // generous clamp so slow devices still finish the grow-in quickly
    for (let i = 0; i < buildings.length; i++) {
      if (anim.age[i] < anim.delay[i]) {
        anim.age[i] += step
        moving = true
        continue
      }
      const th = anim.th[i]
      const tf = anim.tf[i]
      let h = anim.h[i]
      let f = anim.f[i]
      if (h !== th || f !== tf) {
        h = THREE.MathUtils.damp(h, th, 8, step)
        f = THREE.MathUtils.damp(f, tf, 12, step)
        if (Math.abs(h - th) < 0.002 && Math.abs(f - tf) < 0.002) {
          h = th
          f = tf
        } else moving = true
        anim.h[i] = h
        anim.f[i] = f
        changed = true
      }
    }
    if (changed) {
      solidIds.forEach((id, j) => {
        const b = buildings[id]
        dummy.position.set(b.x, 0, b.z)
        dummy.scale.set(anim.f[id], Math.max(anim.h[id], 0.0001), anim.f[id])
        dummy.updateMatrix()
        s!.setMatrixAt(j, dummy.matrix)
      })
      plotIds.forEach((id, j) => {
        const b = buildings[id]
        dummy.position.set(b.x, 0, b.z)
        dummy.scale.set(anim.f[id], Math.max(anim.h[id], 0.0001), anim.f[id])
        dummy.updateMatrix()
        p!.setMatrixAt(j, dummy.matrix)
      })
      capIds.forEach((id, j) => {
        const b = buildings[id]
        const k = anim.f[id] / FOOT
        dummy.position.set(b.x, anim.h[id], b.z)
        dummy.scale.set(k, k, k)
        dummy.updateMatrix()
        c!.setMatrixAt(j, dummy.matrix)
      })
      for (const [sym, ids] of markerGroups) {
        const m = markerRefs.current.get(sym)
        if (!m) continue
        ids.forEach((id, j) => {
          const b = buildings[id]
          const k = anim.f[id] / FOOT
          dummy.position.set(b.x, anim.h[id] + (b.negative ? 0.55 : 0), b.z)
          dummy.scale.set(k, k, k)
          dummy.updateMatrix()
          m.setMatrixAt(j, dummy.matrix)
        })
        m.instanceMatrix.needsUpdate = true
      }
      if (s) s.instanceMatrix.needsUpdate = true
      if (p) p.instanceMatrix.needsUpdate = true
      if (c) c.instanceMatrix.needsUpdate = true
    }
    if (moving) state.invalidate()
  })

  const idFromEvent = (ids: number[], e: { instanceId?: number }) => (e.instanceId == null ? null : (ids[e.instanceId] ?? null))
  const handlers = (ids: number[]) =>
    interactive
      ? {
          onPointerMove: (e: { stopPropagation: () => void; instanceId?: number; nativeEvent: PointerEvent }) => {
            e.stopPropagation()
            const id = idFromEvent(ids, e)
            if (id !== null && anim.tf[id] > 0) onHover(id, e.nativeEvent.clientX, e.nativeEvent.clientY)
          },
          onPointerOut: () => onHover(null, 0, 0),
          onClick: (e: { stopPropagation: () => void; instanceId?: number; delta: number }) => {
            e.stopPropagation()
            if (e.delta > 4) return // was a drag, not a click
            const id = idFromEvent(ids, e)
            if (id !== null && anim.tf[id] > 0) onSelect(id)
          },
        }
      : {}

  // Remount instanced meshes when counts change (instance count is fixed at construction).
  const key = `${solidIds.length}-${plotIds.length}-${capIds.length}-${buildings.length}`
  return (
    <group>
      {solidIds.length > 0 && (
        <instancedMesh
          key={'s' + key}
          ref={solidRef}
          args={[res.box, res.solid, solidIds.length]}
          castShadow={shadows}
          receiveShadow={shadows}
          frustumCulled={false}
          {...handlers(solidIds)}
        />
      )}
      {plotIds.length > 0 && (
        <instancedMesh
          key={'p' + key}
          ref={plotRef}
          args={[res.box, res.plot, plotIds.length]}
          receiveShadow={shadows}
          frustumCulled={false}
          {...handlers(plotIds)}
        />
      )}
      {markerGroups.map(([sym, ids]) => (
        <instancedMesh
          key={`m${sym}-${ids.length}-${buildings.length}`}
          ref={(m) => {
            markerRefs.current.set(sym, m)
          }}
          args={[markerRes.geos.get(sym)!, markerRes.mat, ids.length]}
          castShadow={shadows}
          frustumCulled={false}
          raycast={() => null}
        />
      ))}
      {capIds.length > 0 && (
        <instancedMesh
          key={'c' + key}
          ref={capRef}
          args={[res.cone, res.cap, capIds.length]}
          castShadow={shadows}
          frustumCulled={false}
          raycast={() => null}
        />
      )}
    </group>
  )
}
