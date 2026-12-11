import { Suspense, lazy, useMemo } from 'react'
import { buildTable } from '../core/infer'
import { parseCsv } from '../core/parse'
import { recommendMapping } from '../core/mapping'
import { buildCityModel } from '../core/model'
import { SAMPLES, type SampleDataset } from '../core/samples'
import { hasWebGL } from '../world/webgl'

const CityScene = lazy(() => import('../world/CityScene').then((m) => ({ default: m.CityScene })))

export function Landing({ onDemo, onUpload }: { onDemo: (s: SampleDataset) => void; onUpload: () => void }) {
  const webgl = useMemo(() => hasWebGL(), [])
  const preview = useMemo(() => {
    const r = parseCsv(SAMPLES[0].csv(), SAMPLES[0].fileName)
    if (!r.ok) return null
    const t = buildTable(r.table)
    const m = buildCityModel(t, recommendMapping(t).mapping)
    return { model: m, visible: new Array(m.buildings.length).fill(true) as boolean[] }
  }, [])

  return (
    <main className="landing">
      <header className="topbar">
        <span className="wordmark"><span className="mark" aria-hidden>▤</span> Unflatten</span>
        <nav aria-label="Primary">
          <a href="#how">How it reads data</a>
          <a href="#samples">Samples</a>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Spreadsheets, in three dimensions</p>
          <h1 className="display">Unflatten<br />your <em>data</em>.</h1>
          <p className="lede">
            Drop in a CSV or JSON file and walk through it as a miniature city — or a warehouse, data center, garden or galaxy. Every building is a row, or a group of rows. Height, color and district come from the columns you choose.
          </p>
          <div className="cta">
            <button className="btn primary" onClick={() => onDemo(SAMPLES[0])}>Try a demo</button>
            <button className="btn" onClick={onUpload}>Upload CSV / JSON</button>
          </div>
          <p className="privacy">Nothing leaves your browser. No account, no API key, no tracking.</p>
        </div>
        <div className="hero-stage" aria-label="Live 3D preview of a sample dataset">
          {webgl && preview ? (
            <Suspense fallback={<div className="stage-fallback">Raising the city…</div>}>
              <CityScene model={preview.model} visible={preview.visible} selectedId={null} hoveredId={null} lite />
            </Suspense>
          ) : (
            <div className="stage-fallback">3D preview needs WebGL, which this browser doesn’t provide. The data table view still works.</div>
          )}
          <span className="stage-caption">Live preview · synthetic sample data</span>
        </div>
      </section>

      <section id="how" className="how">
        <h2 className="h2">Honest by construction</h2>
        <div className="how-grid">
          <article>
            <h3 className="h3">Heights start at zero</h3>
            <p>Linear from a zero baseline, never truncated. A ruler beside the city shows exact values, and an orthographic view is one click away for fair comparison.</p>
          </article>
          <article>
            <h3 className="h3">Missing is not zero</h3>
            <p>Blank cells appear as hatched flat plots. Negative values keep their magnitude and gain an inverted ▼ cap, so sign never hides in a color.</p>
          </article>
          <article>
            <h3 className="h3">Decoration stays decoration</h3>
            <p>Streets and pads carry no meaning. Districts only group rows that share a value you picked. Nothing implies a relationship your data doesn’t state.</p>
          </article>
        </div>
      </section>

      <section id="samples" className="samples">
        <h2 className="h2">Start with a sample</h2>
        <p className="muted">All three are synthetic, generated in your browser. They aren’t real businesses or people.</p>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.id} className="sample-card" onClick={() => onDemo(s)}>
              <span className="badge">Sample data</span>
              <strong className="sample-title">{s.title}</strong>
              <span className="muted">{s.blurb}</span>
              <span className="sample-go">Open →</span>
            </button>
          ))}
        </div>
      </section>
      <footer className="foot">Unflatten · runs entirely in your browser · MVP</footer>
    </main>
  )
}
