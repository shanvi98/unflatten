/**
 * Generic vocabulary for column names. Used only as a weak tie-breaker next to the column's
 * shape (type, uniqueness, spread, gaps) — never to override it, and never dataset-specific.
 */

const SINGULAR = (t: string) => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t)

/** "Released_Year", "movieTitle", "No of Votes" → ['released','year'] / ['movie','title'] / ['no','of','vote']. */
export function nameTokens(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(SINGULAR)
}

const set = (s: string) => new Set(s.split(' '))

const LABEL = set('title name label product item movie film series player team school company brand town store station city country person employee customer')
const GROUP = set('genre category type kind class region continent department division segment sector industry group status state tier district country city team branch channel')
/** Additive quantities: sensible to stack as a height. */
const MEASURE = set('revenue gross sale profit income budget cost price amount total population pop gdp vote count quantity qty stock unit volume size area weight salary value spend expense earning turnover headcount runtime duration length distance emission')
/** Bounded or relative scales (ratings, percentages): better as a color than a zero-based height. */
const BOUNDED = set('rating score rank percent pct ratio rate margin nps grade')
const ID = set('id uuid guid ref sku zip postal phone isbn serial')
/** Counts as an identifier only when the values are also unique integers. */
const ID_WEAK = set('index idx code no num number key')
const YEAR = set('year yr')
const RANK = set('rank ranking position')

export interface NameHints {
  label: boolean
  group: boolean
  measure: boolean
  bounded: boolean
  id: boolean
  idWeak: boolean
  year: boolean
  rank: boolean
}

export function nameHints(name: string): NameHints {
  const t = nameTokens(name)
  const any = (s: Set<string>) => t.some((x) => s.has(x))
  return {
    label: any(LABEL),
    group: any(GROUP),
    measure: any(MEASURE),
    bounded: any(BOUNDED),
    id: any(ID),
    idWeak: any(ID_WEAK),
    year: any(YEAR),
    rank: any(RANK),
  }
}
