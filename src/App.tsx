import { useCallback, useEffect, useState } from 'react'
import { parseCsv, validateFileMeta } from './core/parse'
import type { ColumnType, RawTable } from './core/types'
import { SAMPLES, type SampleDataset } from './core/samples'
import { Importer } from './ui/Importer'
import { Landing } from './ui/Landing'
import { Workspace } from './ui/Workspace'

type Stage =
  | { kind: 'landing' }
  | { kind: 'import' }
  | { kind: 'workspace'; raw: RawTable; sample: boolean; overrides: Record<string, ColumnType>; session: number }

export default function App() {
  const [stage, setStage] = useState<Stage>({ kind: 'landing' })
  const [pending, setPending] = useState<{ raw: RawTable; warnings: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [session, setSession] = useState(0)

  const toImport = useCallback(() => { setError(null); setPending(null); setStage({ kind: 'import' }) }, [])

  const readFile = useCallback(async (file: File) => {
    setStage({ kind: 'import' })
    setPending(null)
    const metaError = validateFileMeta(file.name, file.size)
    if (metaError) return setError(metaError)
    try {
      const res = parseCsv(await file.text(), file.name)
      if (!res.ok) return setError(res.error)
      setError(null)
      setPending({ raw: res.table, warnings: res.warnings })
    } catch {
      setError('The browser could not read this file.')
    }
  }, [])

  const demo = useCallback((s: SampleDataset) => {
    const res = parseCsv(s.csv(), s.fileName)
    if (!res.ok) return
    setSession((n) => n + 1)
    setStage({ kind: 'workspace', raw: res.table, sample: true, overrides: {}, session: session + 1 })
  }, [session])

  // Allow dropping a CSV anywhere on the landing page.
  useEffect(() => {
    if (stage.kind === 'workspace') return
    const over = (e: DragEvent) => e.preventDefault()
    const drop = (e: DragEvent) => {
      if (e.defaultPrevented && (e.target as HTMLElement).closest?.('.dropzone')) return
      e.preventDefault()
      const f = e.dataTransfer?.files[0]
      if (f) void readFile(f)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop) }
  }, [stage.kind, readFile])

  if (stage.kind === 'workspace')
    return <Workspace key={stage.session} raw={stage.raw} sample={stage.sample} initialOverrides={stage.overrides} onExit={() => setStage({ kind: 'landing' })} />
  if (stage.kind === 'import')
    return (
      <Importer
        error={error}
        pending={pending}
        onFile={readFile}
        onBack={() => setStage({ kind: 'landing' })}
        onDemo={() => demo(SAMPLES[0])}
        onBuild={(overrides) => {
          if (!pending) return
          setSession((n) => n + 1)
          setStage({ kind: 'workspace', raw: pending.raw, sample: false, overrides, session: session + 1 })
        }}
      />
    )
  return <Landing onDemo={demo} onUpload={toImport} />
}
