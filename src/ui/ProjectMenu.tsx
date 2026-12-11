import { useRef, useState } from 'react'

export interface MenuActions {
  /** Whether the dataset is a built-in synthetic sample (the only thing that can be shared by link). */
  isSample: boolean
  hasLocal: boolean
  canPng: boolean
  onSaveLocal: () => void
  onRestoreLocal: () => void
  onDownloadProject: () => void
  onLoadProject: (file: File) => void
  onExportPng: () => void
  onExportHtml: () => void
  onCopyShare: () => void
  onDownloadSample: () => void
}

/** Save/load settings, exports and opt-in sharing. Nothing here uploads anything. */
export function ProjectMenu(a: MenuActions) {
  const file = useRef<HTMLInputElement>(null)
  const [confirmHtml, setConfirmHtml] = useState(false)
  // Remounting an uncontrolled <details> is the most reliable way to close it.
  const [generation, setGeneration] = useState(0)
  const close = () => {
    setGeneration((g) => g + 1)
    setConfirmHtml(false)
  }
  const run = (fn: () => void) => () => {
    fn()
    close()
  }
  return (
    <details className="menu" key={generation}>
      <summary className="btn small">Save &amp; export</summary>
      <div className="menu-pop" role="menu">
        <p className="menu-h">Settings (no data)</p>
        <button role="menuitem" onClick={run(a.onSaveLocal)}>Save settings in this browser</button>
        <button role="menuitem" onClick={run(a.onRestoreLocal)} disabled={!a.hasLocal}>Restore saved settings{a.hasLocal ? '' : ' (none yet)'}</button>
        <button role="menuitem" onClick={run(a.onDownloadProject)}>Download project file…</button>
        <button role="menuitem" onClick={() => file.current?.click()}>Load project file…</button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) a.onLoadProject(f)
            e.target.value = ''
            close()
          }}
        />
        <p className="menu-h">Export this view</p>
        <button role="menuitem" onClick={run(a.onExportPng)} disabled={!a.canPng} title={a.canPng ? '' : 'Needs the 3D view (WebGL)'}>Picture (PNG) with legend</button>
        {confirmHtml ? (
          <div className="menu-confirm">
            <p>The HTML file will contain the labels and values of the records currently shown (not your other columns). Anyone you send it to can read them.</p>
            <button className="btn small primary" onClick={run(a.onExportHtml)}>Create HTML file</button>{' '}
            <button className="link-btn" onClick={() => setConfirmHtml(false)}>Cancel</button>
          </div>
        ) : (
          <button role="menuitem" onClick={() => setConfirmHtml(true)}>Standalone HTML file…</button>
        )}
        <p className="menu-h">Share</p>
        {a.isSample ? (
          <>
            <button role="menuitem" onClick={run(a.onCopyShare)}>Copy link to this sample view</button>
            <button role="menuitem" onClick={run(a.onDownloadSample)}>Download this sample as CSV</button>
            <p className="menu-note">Sharing is opt-in and limited to the built-in synthetic samples. A link carries only the sample’s name and your settings.</p>
          </>
        ) : (
          <p className="menu-note">Your uploaded data is never shared or uploaded. Use the project file or an export instead.</p>
        )}
      </div>
    </details>
  )
}
