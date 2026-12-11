import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { CityModel } from '../core/types'
import { MISSING_COLOR } from '../core/model'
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
