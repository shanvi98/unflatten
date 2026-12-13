# Unflatten

Turn ordinary CSV spreadsheets into explorable 3D cities. Every building is a row (or an explicit group of rows); height, color and district come from the columns you choose.

Everything runs in your browser. No backend, database, account, API key, telemetry or LLM — your file is never uploaded. Fonts are bundled, so the deployed app makes no third-party requests.

> Status: MVP and all later phases built, except AI-assisted recommendations (deliberately not built — see [Not built](#not-built-on-purpose)). The live site at https://unflatten.pages.dev is a direct-upload snapshot and may be older than this repo — see [Deploying](#deploying-for-free).

## Setup
```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck && npm run lint && npm test && npm run build
npm run preview    # serve the production build
```
Node 20+ recommended (developed on Node 22).

## Using it
1. **Try a demo** (three synthetic datasets, labelled *Sample data*) or **Upload** a CSV or JSON file (drop or choose it).
2. For uploads, review the preview and detected column types; fix any that are wrong.
3. Adjust **Mapping** on the left. Hover for a tooltip, click a building (or table row) for all original values, use **Filter** and the search box, switch **World / Table**.
4. Camera: drag = orbit, right-drag/two-finger = pan, wheel/pinch = zoom (toward the pointer), double-click a building to fly to it. Views: Perspective, Isometric and Plan (orthographic, for fair comparison). The home view is fitted to the viewport; Reset returns to it. Ruler beside the city shows exact heights.
5. Pick a **World** (City, Warehouse, Data center, Garden, Galaxy). Same data, same mapping, same legend; only the shapes change.
6. **Save & export** (top right): save/load settings, export a PNG or standalone HTML, or share a sample.
7. **Present** (⛶ in the 3D toolbar, or `P`): the world fills the screen (real fullscreen where the browser allows it, a full-window overlay otherwise, e.g. iPhone Safari). `H` or *Hide controls* collapses the toolbar; the legend, sampling notice and a caption with the file name and counts stay visible. Selecting a building shows its details in a floating card.
8. Keyboard (focus the 3D area): `← →` step through buildings, `F` focus, `R` reset, `+ −` zoom, `1 2 3` views, `P` present, `H` hide/show controls while presenting, `Esc` clear the selection, then leave presentation.

## Architecture
```
src/core/   pure TypeScript, no React/Three — unit tested
  parse.ts    Papa Parse wrapper + validation + warnings
  infer.ts    date parsing, type inference, typed Table
  number.ts   missing markers and the base number parser (currency, %, k/m/b)
  units.ts    unit-aware number reading, unit conversion, per-column unit resolution
  profile.ts  per-column stats (range, cardinality, missing, negatives, sequential-id)
  mapping.ts  Mapping defaults, deterministic recommendation, sanitising
  model.ts    Mapping + Table → CityModel (aggregate, scale, color, layout, legend, notices)
  json.ts     JSON / JSON Lines → the same RawTable CSV produces
  filter.ts   one visibility mask shared by scene and table (search, legend, district, range, time)
  timeline.ts time-series steps over a date column
  worlds.ts   the five worlds (names, nouns, dark/light)
  project.ts  save/load settings (never rows), browser storage, share-link encoding
  describe.ts plain-language mapping summary used by exports
  samples.ts  seeded synthetic datasets
src/world/  React Three Fiber: per-world parts (Buildings), themes, links, ground, ruler, labels, camera rig
src/export/ PNG composer (scene + legend) and the standalone HTML exporter with its dependency-free viewer
src/ui/     landing, importer, workspace, mapping, legend, detail, table, timeline, save/export menu
```
The renderer receives only a `CityModel`; the mapping engine knows nothing about Three.js. Every world reuses `core/` unchanged: a world is a list of instanced parts (`makeParts` in `src/world/Buildings.tsx`) plus a theme (`src/world/themes.ts`). Dark worlds ask the model for a brighter palette so colors stay distinguishable, and the legend matches.

Rendering: one `InstancedMesh` for buildings, one for hatched missing-value plots, one for ▼ caps, and one per category for rooftop markers. Animations only run while something is moving (`frameloop="demand"`); reduced-motion snaps instantly (including camera moves). Geometries, materials and textures are disposed on unmount.

Look and feel, all decoration, none of it data:
- Facades are procedural shading on the same box (`facadeMaterial` in `Buildings.tsx`): floor seams at a constant world-space pitch (still a measuring cue), windows, a parapet and inset roof in the City; plank frames on crates; panel frames on racks. Patterns only darken or lighten the building's own colour, never change its shape, so the top of every shape is still the value.
- Lighting: sun with soft PCF shadows, hemisphere fill, and a faint studio reflection from three.js's procedural `RoomEnvironment` (generated in the browser, no files or network). The canvas stays untone-mapped (`flat`) so palette colours match the legend.
- Ground: a maquette-style base with a soft shadow on the page, kerbs (City) or timber bed edges (Garden) on the pad edges, outside every footprint, and soft contact shading under each object. The Galaxy has a distant star field. Fog starts beyond the far edge of the model at its home view, so it never tints the data.
- Camera: the home pose is fitted to the viewport (steeper on portrait phones) and re-fitted on resize while you haven't moved it; changing mappings doesn't move a camera you've positioned. Focus, reset, zoom and view changes ease along an orbit around the target; panning is bounded to the model.

Performance: shadows are rendered only when something in the scene changes, never for camera moves. The pixel ratio is capped by a pixel budget (about 4.2 MP for the workspace), so fullscreen on large high-density displays doesn't render 4× the pixels. District and ruler labels are plain DOM positioned once per rendered frame (no per-label React roots). The landing preview stops animating when it's scrolled out of view.

## Mapping conventions
- **Label** – building name column (default: most unique text column; else “Row N”).
- **Height** – numeric column. Zero baseline. *Linear* (default) or *square root* (area-like; read exact values on the ruler). The tallest value sets the top of the scale; nothing is clipped, so outliers stay visible.
- **Color scale** – for a numeric color column: *Linear*, *Logarithmic* or *Quantile*. A scale is suggested from the column's distribution alone (values crowded at the low end → log if the spread is multiplicative, otherwise quantile) and you can override it. Zero and negative values use a symmetric log; missing values stay a separate grey. The legend names the transformation and marks the original values along the ramp; tooltips always show the original value. Dates are always linear.
- **Negative values** – *absolute* (default): height = |value| plus an inverted ▼ cap on the roof, repeated in tooltip/table/legend; or *exclude* (announced).
- **Missing values** – never zero. Shown as hatched flat plots (or hidden, announced). A group whose values are all missing has no value.
- **Color** – numeric/date → warm sequential gradient (min→max of what’s shown); category → up to 7 colors (6 + “Other” when there are more values), each with a glyph in legend/tooltip/table and a matching 3D rooftop marker (dome, cube, spire, diamond, star, plus, hex, ring), so color isn’t the only cue. Missing → neutral grey with a legend entry.
- **Districts** – clusters buildings by a column. Position only; it does not claim a relationship. Streets and pads are decorative.
- **Group into buildings by** – explicit aggregation: one building per distinct value; height = sum / average / median / min / max / row count; color = mean (numeric) or most common (category).
- **Units** – numbers are read with their units, no cleaning needed: currency (`$ ₹ € £ ¥`, or codes like `USD`, `5 EUR`), `%` (stays 85, not 0.85), magnitudes (`1.2M`, `3k`, `2.5 million`, `₹5 crore`), durations (`142 min`, `2h 30m`, `1 hour`), mass, length, volume, data size and temperature. Compatible units are converted to the column's most common one (`500 g` next to `2 kg` → kg; `2h 30m` next to `95 min` → min). Different currencies, or unrelated units (minutes vs kilograms, °C vs °F), are **never merged**: the minority cells are left out, treated as missing, counted, and announced. Only a whole cell of the form *number + known unit* is converted, so IDs (`007`), codes (`A100`), titles (`Blade Runner 2049`), dates and other text stay text. A lone `45m` is still 45 million unless the column is clearly durations. The detected unit appears in legend titles and rulers; tooltips and tables show the cell as written (“142 min”, “2h 30m”) next to the normalized value. In the import step, each number column has a **Unit** menu to override the detection (convert to another unit, relabel a currency, or “No unit”); overrides are saved with projects. Data-size units are decimal (1 MB = 1,000,000 B).
- **Worlds** – City (towers), Warehouse (crates on pallets), Data center (racks with a colour light bar), Garden (stem + bloom; height is read to the bloom centre), Galaxy (stars lifted above a disc). In every world the top of the shape is the value, the zero baseline and ruler are unchanged, and the same symbols appear on top.
- **Relationships (optional)** – map a *From* and *To* column (and optionally a numeric weight) and each row becomes an arrow between the buildings whose labels equal those values (group by the node column, or use it as the label). Nothing is ever inferred: with no link columns nothing is drawn. Rows whose ends don't match a building, self-links, and missing/negative weights are counted and announced; the 300 heaviest links are drawn. In the Warehouse world links also animate as packets (not under reduced motion).
- **Time** – “Animate over time” on a date column reveals records by date (cumulative or one period at a time; up to 48 steps). The layout never moves. It needs one building per record, so it is off while rows are grouped; records without a date stay hidden and are counted.
- **Recommendations** are deterministic and run on column *shape* first (type, uniqueness, spread, gaps, cardinality, how evenly values split). Height skips identifiers, calendar years, ranks and near-constant columns, and prefers a measure that varies; the label is short, mostly-unique text (not lists, links or prose); districts come from categorical columns with a useful number of balanced groups. Columns holding lists ("Drama, Crime") are detected and can be reduced to their first value (a checkbox under Color/Districts; original data is untouched). Column names are used only as a weak, generic tie-breaker (a small vocabulary such as title, name, genre, revenue, population, year in `core/hints.ts`); nothing is dataset-specific, and renaming columns to `col1…` still gives sensible results. Every choice comes with a one-line reason, including what was skipped and why.

## Limits (`LIMITS` in `src/core/types.ts`)
| Limit | Value | Behaviour when exceeded |
|---|---|---|
| File size | 15 MB | Rejected with a message |
| Rows | 100,000 | Rejected with a message |
| Columns | 100 | Rejected with a message |
| Buildings drawn | 5,000 | Labelled deterministic sample, with a banner offering aggregation |

Measured in Node: 100k rows parse+infer ≈ 0.26 s, 5,000-building model ≈ 16 ms. In Chrome on an Apple M1 (Metal), orbiting a 5,000-building city held a 60 fps median frame interval. That is one fast integrated GPU, not a range of devices: the 5,000 limit is still a conservative guess for typical laptops, not a benchmarked guarantee.

## Testing
`npm test` runs 50 unit tests (parsing edge cases, number/date inference, profiling, recommendation, height scaling, negatives, missing values, aggregation, sampling, color palette, layout, filters, performance guard, plus JSON input, relationship links, dark palettes, the timeline, project files and share links). A scripted Chrome session also exercised the real workflow (see `PROGRESS.md` for exactly what was and wasn’t covered).

## Limitations
- CSV (also tab/semicolon-delimited) and JSON (array of records, `{"data":[…]}`, array of arrays, JSON Lines). No Excel. Nested JSON objects are flattened to dotted columns (3 levels); arrays stay as text.
- Time animation and relationship links need ungrouped / label-matching data as described above. The standalone HTML export draws a simplified 2D-projected view (no WebGL, no shadows) so it works anywhere offline.
- Saved projects hold settings only, so loading one needs the same (or a similar) dataset; columns that don't exist are skipped and listed.
- Garden, Galaxy and Data-center layouts reuse the city layout and are decorative beyond that: positions mean grouping, nothing else.
- Rooftop markers are small, so they’re best read when zoomed in; at city scale rely on the legend, tooltip and table. The marker shapes are approximations of the glyphs (e.g. ★ is a crossed-diamond).
- Ambiguous `01/02/2024` dates are read month-first unless another value in the column proves day-first.
- Tested on one real GPU (Apple M1, Chrome). Not tested on Safari, Firefox, physical phones, low-end GPUs or screen readers.

## Saving, exporting and sharing
- **Settings** can be saved in this browser (`localStorage`, keyed by the file's column names) or downloaded as a `.unflatten.json` project. They contain the world, camera view, mapping, column-type fixes and timeline choice, never rows.
- **PNG** is the current 3D view plus a legend and mapping panel burned into the image.
- **Standalone HTML** is one offline file with the scene, legend, mapping notes and a data table. It contains only the labels and values of the records currently shown (not your other columns), and asks you to confirm that before it is created.
- **Sharing is opt-in and limited to the built-in synthetic samples**: a link holds only the sample's name and your settings (`#share=…`), and the receiver regenerates the sample locally. Uploaded data is never shared or uploaded; there is no server to receive it.

## Not built on purpose
- **AI-assisted recommendations.** Recommendations are already deterministic and shape-based. A language model would need a paid API or a large in-browser model download, and would either send your data off the device or add a heavy dependency, which breaks the zero-cost/privacy rules for little gain. The spec allowed it only “if they add value and can run within the zero-cost/privacy constraints”; it does not.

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
Wrangler 4.30 was used because newer releases need Node ≥ 22.19. A Pages project created by direct upload can't be switched to Git integration. For automatic deploys on push, add a GitHub Actions workflow with a Pages-scoped API token stored as repository secrets, or create a new Git-connected Pages project in the Cloudflare dashboard.
