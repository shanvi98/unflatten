# Unflatten — agent notes

Source of truth: `UNFLATTEN.md`. Keep `PROGRESS.md` current (done / decisions / tests / blockers).

## Commands
`npm run dev` · `npm run typecheck` · `npm run lint` · `npm test` · `npm run build` (all four checks must pass).

## Architecture (smallest that works)
- `src/core/` — pure TS, **no React/Three imports**: parse (CSV) / json → infer (number.ts, units.ts: unit-aware numbers) → profile → mapping → model (aggregation, scale, color, layout, legend, links) → filter (+ timeline). Also worlds, project (save/share), describe. Unit-tested in `pipeline.test.ts` and `phase2.test.ts`.
- `src/world/` — R3F scene. Reads a `CityModel` only; never touches raw CSV. A world = `makeParts` (Buildings.tsx) + a theme (themes.ts).
- `src/export/` — PNG composer and standalone HTML (viewer.js is plain browser JS, lint-ignored).
- `src/ui/` — React panels. `App.tsx` is a 3-stage switch (landing / import / workspace).
- Plain CSS in `src/styles.css`; fonts bundled via @fontsource (no network at runtime).

## Rules that matter
- Privacy: never send data anywhere. No fetch/XHR/analytics/CDN assets (Drei `Environment`/`Text` load from CDN — don't use them).
- Honesty: height from zero baseline, nothing clipped; missing ≠ 0 (hatched plot); negatives = |value| + ▼ cap; decoration (ground, streets) carries no meaning; sampling/aggregation always announced.
- Mapping recommendations are shape-first; column names are only a weak generic tie-breaker via `core/hints.ts` (never dataset-specific rules, never overriding shape).
- Limits live in `LIMITS` (`core/types.ts`). Change there, update README.
- `src/world/` disables two React-compiler lint rules (imperative Three.js mutation) — intentional.
- No AI branding or co-author trailers in commits/PRs; don't change git identity.
- Relationships are drawn only from user-mapped link columns; never inferred. Project files/share links hold settings only; only built-in synthetic samples are shareable; the HTML export needs confirmation. No AI/LLM features (cost/privacy) — documented in README.
- Dark worlds (data center, galaxy) must pass `dark: true` to `buildCityModel` so the legend matches the scene.
