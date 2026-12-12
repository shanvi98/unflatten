import type { World } from '../core/worlds'

export interface Theme {
  bg: string
  ink: string
  /** Colour of the ▼ negative cap. */
  cap: string
  plinth: string | null
  pad: string
  line: string
  /** Colour of links (flows, cabling, …). */
  link: string
  hemi: [string, string, number]
  sun: [string, number]
  fill: [string, number]
  /** Extra decoration drawn by Ground. */
  deco: 'none' | 'lanes' | 'tiles' | 'rows' | 'rings'
  dark: boolean
  /** How far above the stem top the bloom/orb extends, so caps and markers clear it. */
  topExtra: number
  /** Low decorative kerb around each district pad (outside every footprint), or null for none. */
  curb: { color: string; height: number; width: number } | null
  /** Strength of the soft image-based fill (a procedural studio room, generated locally). */
  env: number
  /** Darkness of the soft contact shade under each object (0 = none). */
  contact: number
  /** How dark cast shadows get (1 = black where the sun is fully blocked). */
  shadow: number
}

export const THEMES: Record<World, Theme> = {
  city: {
    bg: '#e8dfd0', ink: '#2b1a2e', cap: '#2b1a2e', plinth: '#cbbfa8', pad: '#e6dcc7', line: '#a89c84', link: '#2b1a2e',
    hemi: ['#fff6e6', '#b8a98f', 0.95], sun: ['#fff0d8', 2.4], fill: ['#c9d7ff', 0.4], deco: 'none', dark: false, topExtra: 0,
    curb: { color: '#f3ecdf', height: 0.05, width: 0.12 }, env: 0.14, contact: 0.32, shadow: 0.9,
  },
  warehouse: {
    bg: '#dedad2', ink: '#2a2a2e', cap: '#2a2a2e', plinth: '#b9b5ab', pad: '#cfcbc0', line: '#d9a62e', link: '#c8571d',
    hemi: ['#fffaf0', '#a6a29a', 1.0], sun: ['#fff4e0', 2.3], fill: ['#d6e0ff', 0.38], deco: 'lanes', dark: false, topExtra: 0,
    curb: null, env: 0.13, contact: 0.34, shadow: 0.88,
  },
  datacenter: {
    bg: '#0f1822', ink: '#cfe3f2', cap: '#ffb4a2', plinth: '#1a2733', pad: '#223344', line: '#35506a', link: '#5ce0ff',
    hemi: ['#7a9bc4', '#101a24', 0.7], sun: ['#cfe6ff', 1.5], fill: ['#4b7fb8', 0.5], deco: 'tiles', dark: true, topExtra: 0,
    curb: null, env: 0.16, contact: 0.45, shadow: 0.9,
  },
  garden: {
    bg: '#dbe5c8', ink: '#2c3a22', cap: '#2c3a22', plinth: '#87a461', pad: '#a38463', line: '#6b8a48', link: '#2c3a22',
    hemi: ['#f4fbe6', '#8ea36c', 1.0], sun: ['#fff3d6', 2.3], fill: ['#d3e4ff', 0.38], deco: 'rows', dark: false, topExtra: 0.34,
    curb: { color: '#7d5b3c', height: 0.09, width: 0.14 }, env: 0.13, contact: 0.26, shadow: 0.85,
  },
  galaxy: {
    bg: '#070a1c', ink: '#dfe6ff', cap: '#ffb4a2', plinth: null, pad: '#10173a', line: '#26306a', link: '#9fb4ff',
    hemi: ['#6f7fc0', '#05070f', 0.55], sun: ['#aab8ff', 0.8], fill: ['#5b3fa0', 0.4], deco: 'rings', dark: true, topExtra: 0.34,
    curb: null, env: 0.12, contact: 0, shadow: 0.6,
  },
}
