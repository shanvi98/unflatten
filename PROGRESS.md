# Progress

## Status: MVP (phase 1) implemented and verified in a real browser — see "Not tested".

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

## Decisions
- Plain CSS + bundled variable fonts (Fraunces/Inter) instead of Tailwind/Google Fonts: zero network, fewer deps.
- Layout is computed in core from the *unfiltered* model, so filtering hides buildings without reshuffling the city (spatial memory); scene and table share one visibility mask.
- Footprint is constant: only height + color carry data.
- Missing height → hatched flat plot (toggle: hide). Never zero. All-missing group → no value.
- Over 5,000 buildings: labelled deterministic sample by default, one-click aggregate-by banner.
- `frameloop="demand"` in the workspace (battery); landing preview runs continuously unless reduced motion.
- Colors: warm sequential ramp (monotonic luminance) + 7-color categorical palette + "Other"; categories also get glyphs (● ■ ▲ ◆ ★ ✚ ⬢ ○) shown in legend/tooltip/table AND as matching 3D rooftop markers (added after MVP sign-off; checked visually at close range only, not at 5,000-building scale).
- Model choice: whole build done by a single Sonnet-class session; no subagents were spawned (work was tightly coupled, handoff cost > benefit).

## Test results (latest)
- `npm run typecheck` ✔ · `npm run lint` ✔ · `npm test` ✔ 27 tests · `npm run build` ✔
- 100k-row CSV: parse+infer ≈ 0.26 s; 5,000-building model ≈ 16 ms (Node).
- Browser (Chrome 1440×900 and 390×844 emulated, software WebGL): demo → hover tooltip → click → detail with original values → focus; keyboard stepping; table + search filter agree (8 of 160); legend-toggle filter (113 of 160); mapping changes update legend; numeric color ramp; isometric/plan; aggregation; 6 bad-input uploads show explicit errors (unclosed quote, empty, header-only, .xlsx, 16 MB, ragged warning); 7,000-row file → sample banner → aggregate by column (40 buildings). Zero console errors; zero requests outside localhost.

## Not tested / known gaps
- Real-GPU frame rate (only software WebGL available); Safari/Firefox; physical phone/touch gestures; screen readers.
- WebGL context-loss handler is coded but not exercised. (WebGL-unavailable fallback *was* verified: Chrome with WebGL disabled → landing/workspace show a message, table + row selection + detail still work, no errors.)
- Reduced-motion branch verified by code reading only.
- Rooftop category markers added (post-MVP polish); verified visually at close range only, not at 5,000-building scale.
- Deployed to Cloudflare Pages (direct upload) at https://unflatten.pages.dev on 2026-12-11. Verified in Chrome against the live URL: demo loads, WebGL canvas renders with rooftop markers, 0 console errors, 0 third-party requests. Not Git-connected: redeploy manually (see README). Free-plan limits not re-verified against Cloudflare's own docs.

## Blockers
None.
