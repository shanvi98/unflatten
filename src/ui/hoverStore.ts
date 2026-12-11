import { useSyncExternalStore } from 'react'

export interface Hover {
  id: number
  x: number
  y: number
}
let state: Hover | null = null
const subs = new Set<() => void>()

export const hoverStore = {
  set(next: Hover | null) {
    if (next === null && state === null) return
    if (next && state && next.id === state.id && Math.abs(next.x - state.x) < 2 && Math.abs(next.y - state.y) < 2) return
    state = next
    subs.forEach((f) => f())
  },
  get: () => state,
  subscribe(f: () => void) {
    subs.add(f)
    return () => subs.delete(f)
  },
}

export function useHover(): Hover | null {
  return useSyncExternalStore(hoverStore.subscribe, hoverStore.get)
}
