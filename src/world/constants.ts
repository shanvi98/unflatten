export const BG = '#e8dfd0'
export const INK = '#2b1a2e'
export const FOOT = 0.74
export const SLAB = 0.05
export const PLOT_H = 0.07
export type ViewMode = 'perspective' | 'iso' | 'plan'

export type CameraCommand = { kind: 'reset' | 'focus' | 'zoomIn' | 'zoomOut'; id?: number; nonce: number }
