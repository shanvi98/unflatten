# Unflatten

Turn ordinary CSV spreadsheets into explorable 3D cities. Every building is a row (or an explicit group of rows); height, color and district come from the columns you choose.

Everything runs in your browser. No backend, database, account, API key, telemetry or LLM — your file is never uploaded. Fonts are bundled, so the deployed app makes no third-party requests.

> Status: MVP. Live at https://unflatten.pages.dev (Cloudflare Pages, direct upload — see [Deploying](#deploying-for-free)).

## Setup
```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck && npm run lint && npm test && npm run build
npm run preview    # serve the production build
```
Node 20+ recommended (developed on Node 22).

## Using it
1. **Try a demo** (three synthetic datasets, labelled *Sample data*) or **Upload CSV** (drop or choose a file).
2. For uploads, review the preview and detected column types; fix any that are wrong.
3. Adjust **Mapping** on the left. Hover for a tooltip, click a building (or table row) for all original values, use **Filter** and the search box, switch **World / Table**.
4. Camera: drag = orbit, right-drag/two-finger = pan, wheel/pinch = zoom. Views: Perspective, Isometric and Plan (orthographic, for fair comparison). Ruler beside the city shows exact heights.
5. Keyboard (focus the 3D area): `← →` step through buildings, `F` focus, `R` reset, `+ −` zoom, `1 2 3` views, `Esc` clear.

## Architecture
```
src/core/   pure TypeScript, no React/Three — unit tested
  parse.ts    Papa Parse wrapper + validation + warnings
  infer.ts    number/date/missing parsing, type inference, typed Table
  profile.ts  per-column stats (range, cardinality, missing, negatives, sequential-id)
  mapping.ts  Mapping defaults, deterministic recommendation, sanitising
  model.ts    Mapping + Table → CityModel (aggregate, scale, color, layout, legend, notices)
  filter.ts   one visibility mask shared by scene and table
  samples.ts  seeded synthetic datasets
src/world/  React Three Fiber: instanced buildings, ground, ruler, labels, camera rig
src/ui/     landing, importer, workspace, mapping, legend, detail, table
```
The renderer receives only a `CityModel`; the mapping engine knows nothing about Three.js. Future worlds (warehouse, galaxy…) can reuse `core/` unchanged.

Rendering: one `InstancedMesh` for buildings, one for hatched missing-value plots, one for ▼ caps, and one per category for rooftop markers. Floor-band shading uses constant world-space pitch (doubles as a measuring cue). Animations only run while something is moving (`frameloop="demand"`); reduced-motion snaps instantly. Geometries, materials and textures are disposed on unmount.

## Mapping conventions
- **Label** – building name column (default: most unique text column; else “Row N”).
- **Height** – numeric column. Zero baseline. *Linear* (default) or *square root* (area-like; read exact values on the ruler). The tallest value sets the top of the scale; nothing is clipped, so outliers stay visible.
- **Negative values** – *absolute* (default): height = |value| plus an inverted ▼ cap on the roof, repeated in tooltip/table/legend; or *exclude* (announced).
- **Missing values** – never zero. Shown as hatched flat plots (or hidden, announced). A group whose values are all missing has no value.
- **Color** – numeric/date → warm sequential gradient (min→max of what’s shown); category → up to 7 colors (6 + “Other” when there are more values), each with a glyph in legend/tooltip/table and a matching 3D rooftop marker (dome, cube, spire, diamond, star, plus, hex, ring), so color isn’t the only cue. Missing → neutral grey with a legend entry.
- **Districts** – clusters buildings by a column. Position only; it does not claim a relationship. Streets and pads are decorative.
- **Group into buildings by** – explicit aggregation: one building per distinct value; height = sum / average / median / min / max / row count; color = mean (numeric) or most common (category).
- **Units** – `$ ₹ € £ ¥`, `%`, and `k/m/b` suffixes are parsed; `$`/`%` are kept as display prefix/suffix. Percent values stay as written (45% → 45).
- **Recommendations** use only column shape (type, uniqueness, gaps, sign, sequential IDs). Column names are never interpreted.

## Limits (`LIMITS` in `src/core/types.ts`)
| Limit | Value | Behaviour when exceeded |
|---|---|---|
| File size | 15 MB | Rejected with a message |
| Rows | 100,000 | Rejected with a message |
| Columns | 100 | Rejected with a message |
| Buildings drawn | 5,000 | Labelled deterministic sample, with a banner offering aggregation |

Measured in Node: 100k rows parse+infer ≈ 0.26 s, 5,000-building model ≈ 16 ms. Browser frame rate was only measured under software WebGL, which isn’t representative; the 5,000 limit is a conservative guess for typical laptops, not a benchmarked guarantee.

## Testing
`npm test` runs 27 unit tests (parsing edge cases, number/date inference, profiling, recommendation, height scaling, negatives, missing values, aggregation, sampling, color palette, layout, filters, performance guard). A scripted Chrome session also exercised the real workflow (see `PROGRESS.md` for exactly what was and wasn’t covered).

## Limitations
- CSV only (also reads tab/semicolon-delimited text). No JSON/Excel yet.
- Rooftop markers are small, so they’re best read when zoomed in; at city scale rely on the legend, tooltip and table. The marker shapes are approximations of the glyphs (e.g. ★ is a crossed-diamond).
- Ambiguous `01/02/2024` dates are read month-first unless another value in the column proves day-first.
- Not tested on real GPUs, Safari, Firefox, physical phones or screen readers.
- Later phases (other worlds, export, save/load, time series) are intentionally not built.

## Deploying for free
The build is a static folder (`dist/`, relative asset paths), so any static host works. Two options with free tiers:
- **Cloudflare Pages** – connect the repo; build command `npm run build`, output `dist`. A web search on 2026‑12‑11 reported the Free plan as unlimited static bandwidth, 500 builds/month, 20,000 files/site and 25 MiB max per file.
- **Vercel (Hobby)** – import the repo; framework preset *Vite*. Hobby is restricted to non-commercial personal use per Vercel’s fair-use guidelines.

Those figures came from search summaries, not from the providers’ pages directly — **re-check the current limits pages before relying on them.**

The current production site was deployed by direct upload (not Git-connected):
```bash
npm run build
npx wrangler pages deploy dist --project-name unflatten --branch main
```
Wrangler 4.30 was used because newer releases need Node ≥ 22.19. To redeploy automatically on every push, connect the GitHub repo to the Pages project in the Cloudflare dashboard.
