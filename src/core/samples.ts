import { mulberry32 } from './rng'

export interface SampleDataset {
  id: string
  title: string
  blurb: string
  fileName: string
  rows: number
  csv: () => string
}

function csvEscape(v: string | number | null): string {
  if (v === null) return ''
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCsv = (rows: (string | number | null)[][]) => rows.map((r) => r.map(csvEscape).join(',')).join('\n')
const pick = <T,>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)]
const round = (n: number, d = 0) => +n.toFixed(d)

function sales(): string {
  const r = mulberry32(11)
  const regions = ['North', 'South', 'East', 'West', 'Central']
  const cats = ['Furniture', 'Stationery', 'Lighting', 'Textiles']
  const towns = ['Ashby', 'Brookfield', 'Calder', 'Dunmore', 'Elmwood', 'Fairhaven', 'Glenrock', 'Hartley', 'Ivybridge', 'Juniper', 'Kingsley', 'Larkspur', 'Marlow', 'Northgate', 'Oakridge', 'Pinecrest', 'Queensway', 'Ravenhill', 'Stonebridge', 'Thornton']
  const rows: (string | number | null)[][] = [['Store', 'Region', 'Category', 'Revenue', 'Units', 'Margin %', 'Opened']]
  for (let i = 0; i < 160; i++) {
    const region = regions[i % regions.length]
    const cat = pick(r, cats)
    const base = 20000 + r() ** 2.4 * 480000
    const rev = round(base * (region === 'North' ? 1.25 : region === 'West' ? 0.8 : 1))
    const margin = round((r() - 0.12) * 38, 1)
    const name = `${towns[i % towns.length]}${i >= towns.length ? ` ${Math.floor(i / towns.length) + 1}` : ''}`
    const opened = `${2012 + Math.floor(r() * 12)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
    rows.push([
      i === 7 ? `${name}, Old Town` : name,
      region,
      cat,
      i % 23 === 5 ? null : `$${rev.toLocaleString('en-US')}`,
      round(rev / (30 + r() * 40)),
      i % 31 === 9 ? 'n/a' : margin,
      opened,
    ])
  }
  return toCsv(rows)
}

function company(): string {
  const r = mulberry32(29)
  const divisions = ['Platform', 'Growth', 'Operations', 'Research', 'Support', 'Finance']
  const words = ['Atlas', 'Beacon', 'Cedar', 'Delta', 'Ember', 'Falcon', 'Garnet', 'Harbor', 'Iris', 'Jade', 'Kite', 'Lumen']
  const rows: (string | number | null)[][] = [['Team', 'Division', 'Headcount', 'Budget (USD)', 'Net contribution (USD)', 'NPS', 'Attrition %']]
  for (let i = 0; i < 72; i++) {
    const div = divisions[i % divisions.length]
    const head = 3 + Math.floor(r() ** 1.8 * 60)
    const budget = round(head * (90000 + r() * 90000))
    const net = round((r() - 0.38) * budget * 1.6)
    rows.push([
      `${pick(r, words)} ${String.fromCharCode(65 + (i % 26))}${Math.floor(i / 6) + 1}`,
      div,
      head,
      budget,
      net,
      i % 17 === 3 ? null : round(20 + r() * 65),
      round(2 + r() * 22, 1),
    ])
  }
  return toCsv(rows)
}

function learning(): string {
  const r = mulberry32(53)
  const tracks = ['Foundations', 'Data', 'Design', 'Writing', 'Systems']
  const levels = ['Beginner', 'Intermediate', 'Advanced']
  const rows: (string | number | null)[][] = [['Module', 'Track', 'Level', 'Learners', 'Avg minutes', 'Completion %', 'Last active']]
  for (let i = 0; i < 220; i++) {
    const track = tracks[i % tracks.length]
    const lvl = pick(r, levels)
    const learners = Math.max(4, round(r() ** 3 * 900 + 8))
    const d = new Date(Date.UTC(2025, 0, 1) + Math.floor(r() * 330) * 86400000)
    rows.push([
      `${track} ${String(Math.floor(i / tracks.length) + 1).padStart(2, '0')}`,
      track,
      lvl,
      learners,
      round(8 + r() * 70),
      i % 29 === 4 ? null : round(30 + r() * 68, 1),
      `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`,
    ])
  }
  return toCsv(rows)
}

export const SAMPLES: SampleDataset[] = [
  { id: 'sales', title: 'Regional sales', blurb: '160 stores across five regions. Includes a few missing revenues and negative margins.', fileName: 'sample-sales.csv', rows: 160, csv: sales },
  { id: 'company', title: 'Company metrics', blurb: '72 teams in six divisions. Net contribution is signed, so some buildings are losses.', fileName: 'sample-company-metrics.csv', rows: 72, csv: company },
  { id: 'learning', title: 'Learning activity', blurb: '220 course modules in five tracks, with day-first dates and gaps in completion data.', fileName: 'sample-learning-activity.csv', rows: 220, csv: learning },
]
