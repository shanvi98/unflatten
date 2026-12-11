# Unflatten — Product specification

> Turn ordinary spreadsheets into explorable 3D worlds.

## Goal
Build a public, deployable web app that converts CSV datasets into interactive, data-driven 3D environments. Users should be able to try it without an account, coding knowledge, or an API key. This is an independent product inspired by spatial data visualization, not a recreation of another creator's implementation.

## Constraints
- Strict ₹0 operating budget. No paid APIs, required billing, servers, or database for the MVP.
- Process uploaded data entirely in the browser. Do not transmit it to external services, telemetry, or an LLM.
- Build real working functionality, not a dashboard mockup. Prioritize the visual experience and accurate data encoding.
- Use React, TypeScript, Vite, Three.js via React Three Fiber, Drei, and Papa Parse where appropriate. Use Tailwind if useful; avoid unnecessary libraries. Use a static hosting provider's eligible free plan (e.g. Vercel or Cloudflare Pages); verify current limits before deployment.

## MVP: one excellent world

### 1. Entry experience
- Editorial landing page with a working, lightweight 3D city preview and clear Try a demo / Upload CSV actions.
- Include bundled synthetic demo datasets (sales, company metrics, and learning activity), clearly labeled as sample data.
- Drag-and-drop or select a CSV; validate file size, row count, headers and malformed input. Show an understandable error instead of crashing.
- Parse quoted values, missing values, categorical and numeric fields, and common date formats. Preview the table and inferred types; allow user correction. Never silently replace missing numbers with zero.

### 2. Data mapping engine
- Build a reusable, typed mapping schema independent of the rendering layer.
- Recommend mappings using deterministic column profiling (types, ranges, cardinality, missing values); do not invent domain meaning or relationships.
- Let the user choose label, numeric height, color metric/category, and optional grouping columns. Provide sensible defaults and a clear legend.
- Explain scaling, units, aggregation and treatment of negative/missing values. Height starts at a zero baseline for nonnegative quantities. For signed metrics use an explicit sign encoding (e.g. color plus label) with clearly labeled magnitude, or restrict the height mapping to nonnegative metrics. Keep values truthful; do not silently truncate outliers.
- When datasets exceed the supported object count, offer explicit aggregation or a clearly labeled sample; never imply that a subset represents every row.

### 3. Procedural 3D city
- Generate buildings dynamically from records or explicitly grouped records, not a fixed decorative scene.
- Building height, color and grouping must respond to the chosen data mappings. Streets and terrain are decorative unless real geographic/relationship data is supplied; do not imply fictional connections are factual.
- Create a beautiful miniature architectural world: considered lighting, shadows, restrained materials, clear districts and smooth camera transitions.
- Support orbit, zoom, pan, reset camera, hover tooltip, object selection and a detail panel with original values. Include search/filter and focus on selected object.
- Offer a readable table view and keyboard-accessible controls; respect reduced motion. Use symbols/labels alongside color to convey important differences.
- Use instanced meshes or equivalent efficient rendering where beneficial. Dispose of resources and handle unsupported WebGL gracefully. Set and document practical dataset limits; test performance on a typical laptop and mobile layout where available.

### 4. Experience and visual direction
- Think creative developer studio meets a premium scientific visualization tool, not a generic SaaS admin dashboard.
- Strong editorial typography, warm neutral interface, understated accent colors, generous whitespace, and an immersive 3D canvas.
- Workspace: mapping controls, central scene, details panel, legend and data table. Keep controls unobtrusive and usable on smaller screens.
- The 3D world is the hero. Animations should clarify interactions, not obscure values. Provide an orthographic view or table for accurate comparison.
- Keep the sample experience usable immediately, without sign-in or setup.

## Later phases (do not implement before MVP passes)
- Additional world renderers: warehouse/logistics (with actual flows), data center (with actual infrastructure metrics), garden and galaxy. Reuse the same mapping engine. Only infer or render relationships if the user supplies relationship data.
- Save/load project configuration locally, export PNG and a standalone HTML visualization, and share synthetic/public datasets by explicit opt-in. Never publish uploaded data by default. Export should preserve the legend and mapping information.
- JSON support, larger dataset aggregation, time-series animation, and optional AI-assisted recommendations only if they add value and can run within the zero-cost/privacy constraints.

## MVP acceptance criteria
- Opening the app and choosing a demo generates an interactive city without credentials or network services beyond loading the app.
- Uploading two different CSVs generates visibly different scenes and correct inspectable data values.
- Changing a mapping changes the relevant visual encoding and legend; filtering updates the scene and table consistently.
- Malformed CSVs, missing values, negative values and oversized inputs receive explicit, sensible handling.
- No uploaded data leaves the browser; no API keys or paid services are needed.
- Type check, lint, mapping/parser unit tests, and production build pass. Verify a real browser workflow where available; report anything not actually tested.
- Include a README explaining setup, architecture, mapping conventions, limitations and free static deployment. No fake features or claims of deployment.
## 
Choose and delegate to the most appropriate model based on task complexity: Haiku for simple tasks, Sonnet for standard development, and Opus for complex reasoning and architecture. Use model-specific subagents where supported. Optimize for quality, speed, and token efficiency. Avoid unnecessary usage of expensive models or separately billed APIs.
## Coding agent workflow
Inspect the existing repository first. Choose the smallest architecture that meets the MVP. Create a short implementation checklist and keep PROGRESS.md updated with completed work, decisions, test results and blockers. Keep CLAUDE.md concise. Build a vertical slice first: sample CSV → mapping → rendered city → selectable record. Then add uploads, controls, validation, polish and tests. Work directly in the repo rather than returning only code snippets. Do not start later phases until the MVP works. Ask only for genuinely blocking input or authorization.

Do not add AI promotional branding or co-author trailers to commits or PRs. Preserve required licenses and any applicable disclosure obligations. Do not change Git author identity.
