# Unflatten — agent notes

Source of truth: `UNFLATTEN.md`. Keep `PROGRESS.md` current (done / decisions / tests / blockers).

## Commands
`npm run dev` · `npm run typecheck` · `npm run lint` · `npm test` · `npm run build` (all four checks must pass).

## Architecture (smallest that works)
- `src/core/` — pure TS, **no React/Three imports**: parse → infer → profile → mapping → model (aggregation, scale, color, layout, legend) → filter. All unit-tested in `pipeline.test.ts`.
- `src/world/` — R3F scene. Reads a `CityModel` only; never touches raw CSV.
- `src/ui/` — React panels. `App.tsx` is a 3-stage switch (landing / import / workspace).
- Plain CSS in `src/styles.css`; fonts bundled via @fontsource (no network at runtime).

## Rules that matter
- Privacy: never send data anywhere. No fetch/XHR/analytics/CDN assets (Drei `Environment`/`Text` load from CDN — don't use them).
- Honesty: height from zero baseline, nothing clipped; missing ≠ 0 (hatched plot); negatives = |value| + ▼ cap; decoration (ground, streets) carries no meaning; sampling/aggregation always announced.
- Mapping recommendations use column *shape* only, never column names.
- Limits live in `LIMITS` (`core/types.ts`). Change there, update README.
- `src/world/` disables two React-compiler lint rules (imperative Three.js mutation) — intentional.
- No AI branding or co-author trailers in commits/PRs; don't change git identity.
- Later phases (other worlds, export, save/load, JSON) are out of scope until the MVP is signed off.
