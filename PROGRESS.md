# Progress

## Status: MVP and later phases implemented and verified in a real browser — see "Not tested". AI-assisted recommendations deliberately not built (README → Not built on purpose).

## Checklist
- [x] Scaffold (Vite + React 19 + TS strict + R3F/Drei + Papa Parse; no Tailwind, no state lib)
- [x] CSV parse/validate (quotes, BOM, delimiters, ragged rows, dup/blank headers, size/row/column limits, binary, unclosed quote)
- [x] Type inference (number incl. currency/%/(neg)/Indian+Western grouping, dates incl. day-first resolution, category, text) + user correction
- [x] Profiling + deterministic mapping recommendation (+ "why" reasons)
- [x] Mapping schema independent of rendering (`Mapping`, `CityModel`)
- [x] Procedural city: instanced buildings, district packing, spiral-by-height layout, ruler, labels, selection outline
- [x] Truthful encodings: zero baseline, linear/√ scale, ▼ negative caps, hatched missing plots, symbols + color, explicit aggregation, labelled deterministic sampling
- [x] Interaction: orbit/zoom/pan, perspective/isometric/plan views, animated focus/reset, hover tooltip, click select, detail panel w/ original values, search + legend/district/range filters, sortable table, keyboard stepping
- [x] Landing with live 3D preview, 3 synthetic samples, importer with type editor
- [x] Reduced-motion path, WebGL-unavailable fallback, context-lost handler, GPU resource disposal
- [x] README, tests, build

## Later phases (built after MVP sign-off, 2026-12-11)
- [x] Worlds: Warehouse, Data center, Garden, Galaxy (+ City) as instanced part lists over the same `CityModel`; themes; bright palette for dark worlds
- [x] Relationships: optional From/To/weight mapping → arrows (+ packets in Warehouse); never inferred; unresolved/ignored rows announced; selected building lists its links
- [x] JSON input (array, `{data:[…]}`, array-of-arrays, JSON Lines, nested flattening)
- [x] Time-series animation over a date column (cumulative / period), layout fixed
- [x] Save/load: browser storage + project file (settings only)
- [x] Export: PNG with legend/mapping panel; standalone offline HTML (confirm-before-create, shown values only)
- [x] Opt-in sharing: link to a built-in synthetic sample + settings, sample CSV download; uploads never shareable
- [x] "Larger dataset aggregation": already covered by group-by aggregation + labelled sampling (MVP); no further change
- [ ] AI-assisted recommendations: **not built on purpose** (needs paid API or heavy in-browser model; privacy/cost rules)

## Decisions
- Worlds are data (parts + theme), not forks of the scene. Heights stay honest everywhere: the top of the shape is the value; Garden reads to the bloom centre (documented in the legend).
- Link endpoints must equal building labels exactly; half a link draws nothing. Weighted by sum of a numeric column or row count; 300 heaviest drawn.
- Timeline is disabled for grouped buildings (a group has no single date) rather than faking cumulative values.
- Project files and share links carry settings only. Standalone HTML embeds only the shown labels/values and needs explicit confirmation.
- Standalone HTML uses a dependency-free 2D canvas projection instead of bundling Three.js (small, offline, no network).
- Save menu closes by remounting an uncontrolled `<details>` (a controlled `open` raced with the native toggle event).
- Plain CSS + bundled variable fonts (Fraunces/Inter) instead of Tailwind/Google Fonts: zero network, fewer deps.
- Layout is computed in core from the *unfiltered* model, so filtering hides buildings without reshuffling the city (spatial memory); scene and table share one visibility mask.
- Footprint is constant: only height + color carry data.
- Missing height → hatched flat plot (toggle: hide). Never zero. All-missing group → no value.
- Over 5,000 buildings: labelled deterministic sample by default, one-click aggregate-by banner.
- `frameloop="demand"` in the workspace (battery); landing preview runs continuously unless reduced motion.
- Colors: warm sequential ramp (monotonic luminance) + 7-color categorical palette + "Other"; categories also get glyphs (● ■ ▲ ◆ ★ ✚ ⬢ ○) shown in legend/tooltip/table AND as matching 3D rooftop markers (added after MVP sign-off; checked visually at close range only, not at 5,000-building scale).
- Model choice: whole build done by a single Sonnet-class session; no subagents were spawned (work was tightly coupled, handoff cost > benefit).

## Test results (latest)
- `npm run typecheck` ✔ · `npm run lint` ✔ · `npm test` ✔ 50 tests · `npm run build` ✔
- 100k-row CSV: parse+infer ≈ 0.26 s; 5,000-building model ≈ 16 ms (Node).
- Browser (Chrome 1440×900 and 390×844 emulated, software WebGL): demo → hover tooltip → click → detail with original values → focus; keyboard stepping; table + search filter agree (8 of 160); legend-toggle filter (113 of 160); mapping changes update legend; numeric color ramp; isometric/plan; aggregation; 6 bad-input uploads show explicit errors (unclosed quote, empty, header-only, .xlsx, 16 MB, ragged warning); 7,000-row file → sample banner → aggregate by column (40 buildings). Zero console errors; zero requests outside localhost.
- Browser, later phases (Chrome, software WebGL, 1440×900 and 390×844): all five worlds render; timeline slider/mode/play and off; PNG and standalone-HTML downloads (HTML opened from file://: 0 errors, 0 network requests, hover/click detail works); project download → switch world → load restores it; save/restore in browser; share link opens the sample in the shared world; JSON upload (nested + arrays warnings, 48 racks); flows CSV with links (43 links, 1 unresolved row announced, detail panel lists links, legend explains them); mobile has no horizontal overflow. Zero console errors and zero external requests throughout.

## Not tested / known gaps
- Later phases: real-GPU performance of 300 link tubes + packets, Safari/Firefox, touch gestures, screen readers; standalone HTML only checked in Chrome; clipboard fallback path (clipboard blocked) not exercised; very large JSON (near 15 MB).
- Warehouse packets keep the scene rendering continuously while links exist (battery); not measured.
- Real-GPU frame rate (only software WebGL available); Safari/Firefox; physical phone/touch gestures; screen readers.
- WebGL context-loss handler is coded but not exercised. (WebGL-unavailable fallback *was* verified: Chrome with WebGL disabled → landing/workspace show a message, table + row selection + detail still work, no errors.)
- Reduced-motion branch verified by code reading only.
- Rooftop category markers added (post-MVP polish); verified visually at close range only, not at 5,000-building scale.
- Deployed to Cloudflare Pages (direct upload) at https://unflatten.pages.dev on 2026-12-11. Verified in Chrome against the live URL: demo loads, WebGL canvas renders with rooftop markers, 0 console errors, 0 third-party requests. Not Git-connected: redeploy manually (see README). Free-plan limits not re-verified against Cloudflare's own docs.

## Blockers
None.
