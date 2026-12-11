/** The same CityModel can be drawn as different worlds. Only presentation changes, never the data encoding. */
export type World = 'city' | 'warehouse' | 'datacenter' | 'garden' | 'galaxy'

export interface WorldInfo {
  id: World
  name: string
  /** What one record is called in this world. */
  noun: string
  plural: string
  /** Dark scenes use a brighter palette so colors stay distinguishable. */
  dark: boolean
  blurb: string
  /** Plain-language description of how height is read. */
  heightNote: string
}

export const WORLDS: WorldInfo[] = [
  { id: 'city', name: 'City', noun: 'building', plural: 'buildings', dark: false, blurb: 'Towers on district blocks.', heightNote: 'Height is the roof level, from a zero baseline.' },
  { id: 'warehouse', name: 'Warehouse', noun: 'stack', plural: 'stacks', dark: false, blurb: 'Crates stacked on pallets. Links, if you supply them, become flows.', heightNote: 'Height is the top of the stack; the pallet is part of it.' },
  { id: 'datacenter', name: 'Data center', noun: 'rack', plural: 'racks', dark: true, blurb: 'Server racks with a status light bar. Links become cabling.', heightNote: 'Height is the top of the rack; the light bar colour is your colour column.' },
  { id: 'garden', name: 'Garden', noun: 'plant', plural: 'plants', dark: false, blurb: 'A bed of plants; stem length is the value.', heightNote: 'Height is read to the centre of the bloom.' },
  { id: 'galaxy', name: 'Galaxy', noun: 'star', plural: 'stars', dark: true, blurb: 'Stars lifted above a faint disc.', heightNote: 'Height is the altitude of the star’s centre above the disc.' },
]

export const worldInfo = (w: World): WorldInfo => WORLDS.find((x) => x.id === w) ?? WORLDS[0]
export const isWorld = (v: unknown): v is World => typeof v === 'string' && WORLDS.some((w) => w.id === v)
