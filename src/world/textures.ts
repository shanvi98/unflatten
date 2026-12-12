import * as THREE from 'three'

/** Soft square falloff used as a contact shade under each object (alpha only). */
export function contactTexture(): THREE.CanvasTexture {
  const S = 64
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const img = g.createImageData(S, S)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = Math.abs((x + 0.5) / S - 0.5) * 2
      const v = Math.abs((y + 0.5) / S - 0.5) * 2
      const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25) // rounded square
      const a = Math.pow(Math.max(0, 1 - Math.max(0, d - 0.38) / 0.62), 2.2)
      const i = (y * S + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(a * 255)
      img.data[i + 3] = 255
    }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  return t
}
