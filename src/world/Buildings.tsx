import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Building, CityModel } from '../core/types'
import type { World } from '../core/worlds'
import { THEMES } from './themes'
import { CATEGORY_SYMBOLS, MISSING_COLOR, MISSING_SYMBOL, OTHER_SYMBOL } from '../core/model'
import { FOOT, PLOT_H, SLAB } from './constants'
import { contactTexture } from './textures'

interface Props {
  world: World
  model: CityModel
  visible: boolean[]
  selectedId: number | null
  hoveredId: number | null
  interactive: boolean
  reduced: boolean
  shadows: boolean
  onHover: (id: number | null, x: number, y: number) => void
  onSelect: (id: number | null) => void
  onFocus?: (id: number) => void
}

interface Facade {
  /** Floor pitch in world units. Constant everywhere, so the seams double as a measuring cue. */
  pitch: number
  /** How much darker the floor seams are. */
  seam: number
  /** Glazed window panes between the seams (city). */
  windows?: boolean
  /** Darker frame at the vertical edges of each face, as a fraction of the face width (crates, racks). */
  frame?: number
  /** Lighter parapet coping at the top of the walls and an inset roof (city). */
  parapet?: boolean
}

/**
 * Procedural facade on a unit box (base at y=0): floor seams, windows, frames, parapet and a soft base
 * shade. It only modulates shading — geometry, footprint and height are untouched, so the top of the
 * shape is still the value, and every pattern is a darker or lighter shade of the building's own colour.
 */
function facadeMaterial(mat: THREE.MeshStandardMaterial, f: Facade) {
  const n = (v: number) => v.toFixed(3)
  const key = `facade:${n(f.pitch)}:${n(f.seam)}:${f.windows ? 1 : 0}:${n(f.frame ?? 0)}:${f.parapet ? 1 : 0}`
  mat.customProgramCacheKey = () => key // onBeforeCompile's source text is identical for every facade
  mat.onBeforeCompile = (shader) => {
    const vary = 'varying vec3 vWPos;\nvarying vec3 vLoc;\nvarying float vSide;\nvarying float vTop;\nvarying float vFaceU;\nvarying float vFaceW;\nvarying float vH;'
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${vary}`).replace(
      '#include <project_vertex>',
      `#include <project_vertex>
        vec4 wp = vec4(transformed, 1.0);
        float sx = 1.0; float sy = 1.0; float sz = 1.0;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          sx = length(instanceMatrix[0].xyz); sy = length(instanceMatrix[1].xyz); sz = length(instanceMatrix[2].xyz);
        #endif
        wp = modelMatrix * wp;
        vWPos = wp.xyz;
        vLoc = position;
        vSide = abs(normal.y) < 0.5 ? 1.0 : 0.0;
        vTop = normal.y > 0.5 ? 1.0 : 0.0;
        bool alongZ = abs(normal.x) > 0.5;
        vFaceW = alongZ ? sz : sx;
        vFaceU = (alongZ ? position.z : position.x) * vFaceW;
        vH = sy;`,
    )
    let frag = `
        float ly = vLoc.y * vH;
        float fl = fract(vWPos.y / ${n(f.pitch)});
        float seamMask = smoothstep(0.0, 0.07, fl) * (1.0 - smoothstep(0.93, 1.0, fl));
        float shade = mix(1.0, ${n(1 - f.seam)} + ${n(f.seam)} * seamMask, vSide);`
    if (f.frame)
      frag += `
        float edge = smoothstep(${n(0.5 - f.frame)}, ${n(0.5 - f.frame + 0.012)}, abs(vFaceU / max(vFaceW, 1e-4)));
        shade *= mix(1.0, 0.74, edge * vSide);`
    if (f.parapet)
      frag += `
        float tall = step(0.2, vH);
        float par = vSide * tall * smoothstep(vH - 0.062, vH - 0.05, ly);
        float rim = max(abs(vLoc.x), abs(vLoc.z));
        float lip = smoothstep(0.405, 0.425, rim);
        shade = mix(shade, 1.07, par);
        shade *= mix(1.0, mix(0.95, 1.05, lip), vTop * tall);`
    if (f.windows)
      frag += `
        float cols = max(2.0, floor(vFaceW / 0.17 + 0.5));
        float cu = fract((vFaceU / max(vFaceW, 1e-4) + 0.5) * cols);
        float pane = smoothstep(0.17, 0.25, cu) * (1.0 - smoothstep(0.75, 0.83, cu))
                   * smoothstep(0.24, 0.32, fl) * (1.0 - smoothstep(0.82, 0.9, fl));
        // Fade to the panes' average darkness where they would shimmer (far away / grazing angles).
        float aa = clamp(1.7 - 2.6 * max(fwidth(cu), fwidth(fl)), 0.0, 1.0);
        float glazed = vSide * step(0.16, ly) * ${f.parapet ? '(1.0 - par)' : '1.0'};
        float paneMix = mix(0.37, pane, aa) * glazed;
        shade *= 1.0 - 0.3 * paneMix;
        gGlass = pane * aa * glazed;`
    frag += `
        diffuseColor.rgb *= shade;
        diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.0, 0.45, vWPos.y));`
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${vary}\nfloat gGlass = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>${frag}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = mix(roughnessFactor, 0.3, gGlass);')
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

export const MARK = 0.52

/** One small roof shape per legend glyph, base at y=0, so category is readable without color. */
export function markerGeometry(symbol: string): THREE.BufferGeometry {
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


interface Part {
  key: string
  geo: THREE.BufferGeometry
  mat: THREE.Material
  /** Takes the building's colour per instance (and the hover/select tint). */
  colored: boolean
  pick: boolean
  cast: boolean
  place: (d: THREE.Object3D, b: Building, h: number, f: number) => void
}

/** A soft shade on the ground under each object, so things sit on the ground instead of floating. Not data. */
function contactPart(strength: number, spread: number): Part {
  return {
    key: 'contact',
    geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    mat: new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: contactTexture(), transparent: true, opacity: strength, depthWrite: false, toneMapped: false }),
    colored: false,
    pick: false,
    cast: false,
    place: (d, b, _h, f) => {
      d.position.set(b.x, 0.008, b.z)
      d.scale.set(f * spread, 1, f * spread)
    },
  }
}

/** What a record looks like in each world. Heights stay honest: the top of every shape is the value. */
function makeParts(world: World): Part[] {
  const parts = shapeParts(world)
  const t = THEMES[world]
  if (t.contact > 0) parts.unshift(contactPart(t.contact, world === 'garden' ? 1.35 : 1.75))
  return parts
}

function shapeParts(world: World): Part[] {
  const box = () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
  const at = (d: THREE.Object3D, b: Building, y: number) => d.position.set(b.x, y, b.z)
  switch (world) {
    case 'warehouse': {
      const crate = std({ roughness: 0.85 })
      facadeMaterial(crate, { pitch: 0.5, seam: 0.3, frame: 0.07 })
      return [
        {
          key: 'pallet', geo: box(), mat: std({ color: '#8b6b43', roughness: 0.9 }), colored: false, pick: false, cast: true,
          place: (d, b, h, f) => { at(d, b, 0); d.scale.set(f * 1.14, Math.min(0.06, h * 0.5), f * 1.14) },
        },
        {
          key: 'crates', geo: box(), mat: crate, colored: true, pick: true, cast: true,
          place: (d, b, h, f) => { const p = Math.min(0.06, h * 0.5); at(d, b, p); d.scale.set(f * 0.94, Math.max(h - p, 0.0001), f * 0.94) },
        },
      ]
    }
    case 'datacenter': {
      const rack = std({ color: '#2d3b49', roughness: 0.38, metalness: 0.55 })
      facadeMaterial(rack, { pitch: 0.11, seam: 0.18, frame: 0.06 })
      return [
        {
          key: 'rack', geo: box(), mat: rack, colored: false, pick: true, cast: true,
          place: (d, b, h, f) => { at(d, b, 0); d.scale.set(f * 0.84, h, f) },
        },
        {
          key: 'bar', geo: box(), mat: new THREE.MeshBasicMaterial({ toneMapped: false }), colored: true, pick: true, cast: false,
          place: (d, b, h, f) => { at(d, b, h * 0.05); d.position.z += f * 0.5; d.scale.set(f * 0.5, h * 0.9, f * 0.07) },
        },
      ]
    }
    case 'garden': {
      const leaf = new THREE.SphereGeometry(0.5, 8, 6).scale(0.34, 0.07, 0.17)
      const leafMat = std({ color: '#6f9a52', roughness: 0.9 })
      const leafAt = (side: 1 | -1) => (d: THREE.Object3D, b: Building, h: number, f: number) => {
        const k = f / FOOT
        const s = k * Math.min(1, h / 1.4)
        at(d, b, h * 0.42)
        d.position.x += side * 0.15 * s
        d.rotation.set(0, side > 0 ? 0 : Math.PI, 0.5)
        d.scale.set(s, s, s)
      }
      return [
        {
          key: 'mound', geo: new THREE.CylinderGeometry(0.4, 0.46, 0.07, 14), mat: std({ color: '#7a5a3e', roughness: 1 }), colored: false, pick: false, cast: false,
          place: (d, b, _h, f) => { at(d, b, 0.035); d.scale.set(f / FOOT, 1, f / FOOT) },
        },
        {
          key: 'stem', geo: new THREE.CylinderGeometry(0.045, 0.065, 1, 6).translate(0, 0.5, 0), mat: std({ color: '#5f8a4a', roughness: 0.9 }), colored: false, pick: true, cast: true,
          place: (d, b, h, f) => { at(d, b, 0); d.scale.set(f / FOOT, h, f / FOOT) },
        },
        { key: 'leafL', geo: leaf, mat: leafMat, colored: false, pick: false, cast: true, place: leafAt(1) },
        { key: 'leafR', geo: leaf.clone(), mat: leafMat, colored: false, pick: false, cast: true, place: leafAt(-1) },
        {
          key: 'bloom', geo: new THREE.IcosahedronGeometry(0.3, 1), mat: std({ roughness: 0.55 }), colored: true, pick: true, cast: true,
          place: (d, b, h, f) => { const k = f / FOOT; at(d, b, h); d.scale.set(k, k * 0.85, k) },
        },
      ]
    }
    case 'galaxy': {
      return [
        {
          key: 'disc', geo: new THREE.CircleGeometry(0.2, 18).rotateX(-Math.PI / 2), mat: new THREE.MeshBasicMaterial({ color: '#8aa0ff', transparent: true, opacity: 0.45, depthWrite: false }), colored: false, pick: false, cast: false,
          place: (d, b, _h, f) => { at(d, b, 0.012); d.scale.setScalar(f / FOOT) },
        },
        {
          key: 'beam', geo: new THREE.CylinderGeometry(0.012, 0.012, 1, 4).translate(0, 0.5, 0), mat: new THREE.MeshBasicMaterial({ color: '#9fb4ff', transparent: true, opacity: 0.38, depthWrite: false }), colored: false, pick: false, cast: false,
          place: (d, b, h, f) => { at(d, b, 0); d.scale.set(f / FOOT, h, f / FOOT) },
        },
        {
          key: 'halo', geo: new THREE.SphereGeometry(0.46, 14, 10), mat: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), colored: true, pick: false, cast: false,
          place: (d, b, h, f) => { at(d, b, h); d.scale.setScalar(f / FOOT) },
        },
        {
          key: 'orb', geo: new THREE.SphereGeometry(0.2, 18, 14), mat: new THREE.MeshBasicMaterial({ toneMapped: false }), colored: true, pick: true, cast: false,
          place: (d, b, h, f) => { at(d, b, h); d.scale.setScalar(f / FOOT) },
        },
      ]
    }
    default: {
      const solid = std({ roughness: 0.78, metalness: 0 })
      facadeMaterial(solid, { pitch: 0.32, seam: 0.12, windows: true, parapet: true })
      return [
        { key: 'body', geo: box(), mat: solid, colored: true, pick: true, cast: true, place: (d, b, h, f) => { at(d, b, 0); d.scale.set(f, Math.max(h, 0.0001), f) } },
      ]
    }
  }
}

const tmpColor = new THREE.Color()
const dummy = new THREE.Object3D()

export function Buildings({ world, model, visible, selectedId, hoveredId, interactive, reduced, shadows, onHover, onSelect, onFocus }: Props) {
  const { buildings } = model
  const theme = THEMES[world]
  const plotRef = useRef<THREE.InstancedMesh>(null)
  const capRef = useRef<THREE.InstancedMesh>(null)
  const partRefs = useRef(new Map<string, THREE.InstancedMesh | null>())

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
    // In dark worlds the glyphs glow faintly so they stay legible; they never take a data colour.
    const mat = new THREE.MeshStandardMaterial({ color: '#fbf5e8', roughness: 0.55, emissive: '#fbf5e8', emissiveIntensity: theme.dark ? 0.35 : 0 })
    return { geos, mat }
  }, [markerGroups, theme.dark])
  useEffect(
    () => () => {
      markerRes.geos.forEach((g) => g.dispose())
      markerRes.mat.dispose()
    },
    [markerRes],
  )

  const parts = useMemo(() => makeParts(world), [world])
  useEffect(
    () => () => {
      for (const p of parts) {
        p.geo.dispose()
        if (p.mat instanceof THREE.MeshBasicMaterial) p.mat.alphaMap?.dispose()
        p.mat.dispose()
      }
    },
    [parts],
  )
  const res = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1)
    box.translate(0, 0.5, 0)
    const cone = new THREE.ConeGeometry(0.3, 0.55, 4)
    cone.rotateY(Math.PI / 4)
    cone.rotateX(Math.PI) // apex pointing down: an inverted cap = negative
    cone.translate(0, 0.275, 0)
    const hatch = hatchTexture()
    const plot = new THREE.MeshStandardMaterial({ roughness: 0.95, map: hatch })
    const cap = new THREE.MeshStandardMaterial({ color: theme.cap, roughness: 0.5 })
    return { box, cone, plot, cap, hatch }
  }, [theme.cap])
  useEffect(
    () => () => {
      res.box.dispose()
      res.cone.dispose()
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

  // Base colors (refs are re-bound on remount, so key this on the part set too).
  useLayoutEffect(() => {
    for (const part of parts) {
      if (!part.colored) continue
      const m = partRefs.current.get(part.key)
      solidIds.forEach((id, j) => m?.setColorAt(j, colorOf(id, null, null)))
      if (m?.instanceColor) m.instanceColor.needsUpdate = true
    }
    const p = plotRef.current
    plotIds.forEach((id, j) => p?.setColorAt(j, colorOf(id, null, null)))
    if (p?.instanceColor) p.instanceColor.needsUpdate = true
    anim.dirty = true // freshly mounted meshes need their matrices written
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solidIds, plotIds, buildings, parts])

  // Hover / selection highlight touches only the affected instances.
  const lastHl = useRef<(number | null)[]>([])
  useLayoutEffect(() => {
    const touched = new Set<number>([...lastHl.current, hoveredId, selectedId].filter((v): v is number => v !== null))
    for (const id of touched) {
      if (!buildings[id]) continue
      if (buildings[id].missing) {
        plotRef.current?.setColorAt(slot[id], colorOf(id, hoveredId, selectedId))
        if (plotRef.current?.instanceColor) plotRef.current.instanceColor.needsUpdate = true
      } else
        for (const part of parts) {
          if (!part.colored) continue
          const m = partRefs.current.get(part.key)
          m?.setColorAt(slot[id], colorOf(id, hoveredId, selectedId))
          if (m?.instanceColor) m.instanceColor.needsUpdate = true
        }
    }
    lastHl.current = [hoveredId, selectedId]
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredId, selectedId, buildings, slot, parts])

  useFrame((state, dt) => {
    const p = plotRef.current
    const c = capRef.current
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
      for (const part of parts) {
        const m = partRefs.current.get(part.key)
        if (!m) continue
        solidIds.forEach((id, j) => {
          dummy.rotation.set(0, 0, 0)
          dummy.scale.set(1, 1, 1)
          part.place(dummy, buildings[id], Math.max(anim.h[id], 0.0001), anim.f[id])
          dummy.updateMatrix()
          m.setMatrixAt(j, dummy.matrix)
        })
        m.instanceMatrix.needsUpdate = true
      }
      plotIds.forEach((id, j) => {
        const b = buildings[id]
        dummy.rotation.set(0, 0, 0)
        dummy.position.set(b.x, 0, b.z)
        dummy.scale.set(anim.f[id], Math.max(anim.h[id], 0.0001), anim.f[id])
        dummy.updateMatrix()
        p!.setMatrixAt(j, dummy.matrix)
      })
      const top = theme.topExtra
      capIds.forEach((id, j) => {
        const b = buildings[id]
        const k = anim.f[id] / FOOT
        dummy.rotation.set(0, 0, 0)
        dummy.position.set(b.x, anim.h[id] + top * k, b.z)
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
          dummy.rotation.set(0, 0, 0)
          dummy.position.set(b.x, anim.h[id] + (top + (b.negative ? 0.55 : 0)) * k, b.z)
          dummy.scale.set(k, k, k)
          dummy.updateMatrix()
          m.setMatrixAt(j, dummy.matrix)
        })
        m.instanceMatrix.needsUpdate = true
      }
      if (p) p.instanceMatrix.needsUpdate = true
      if (c) c.instanceMatrix.needsUpdate = true
      state.gl.shadowMap.needsUpdate = true // shadows are only re-rendered when something moved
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
          onDoubleClick: (e: { stopPropagation: () => void; instanceId?: number }) => {
            e.stopPropagation()
            const id = idFromEvent(ids, e)
            if (id !== null && anim.tf[id] > 0) onFocus?.(id)
          },
        }
      : {}

  // Remount instanced meshes when counts change (instance count is fixed at construction).
  const key = `${world}-${solidIds.length}-${plotIds.length}-${capIds.length}-${buildings.length}`
  return (
    <group>
      {solidIds.length > 0 &&
        parts.map((part) => (
          <instancedMesh
            key={part.key + key}
            ref={(m) => {
              partRefs.current.set(part.key, m)
            }}
            args={[part.geo, part.mat, solidIds.length]}
            castShadow={shadows && part.cast}
            receiveShadow={shadows && part.cast}
            frustumCulled={false}
            {...(part.pick ? handlers(solidIds) : { raycast: () => null })}
          />
        ))}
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
