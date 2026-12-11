import { useEffect } from 'react'
import { formatDate } from '../core/format'
import { stepRange, type TimeMode, type Timeline } from '../core/timeline'

interface Props {
  timeline: Timeline
  step: number
  mode: TimeMode
  playing: boolean
  reduced: boolean
  shown: number
  onStep: (n: number) => void
  onMode: (m: TimeMode) => void
  onPlaying: (p: boolean) => void
}

/** Plays records in by date. The city layout never moves, so you can watch where growth happens. */
export function TimelineBar({ timeline, step, mode, playing, reduced, shown, onStep, onMode, onPlaying }: Props) {
  const [lo, hi] = stepRange(timeline, step)
  useEffect(() => {
    if (!playing) return
    if (step >= timeline.steps - 1) {
      onPlaying(false)
      return
    }
    const id = window.setTimeout(() => onStep(step + 1), reduced ? 900 : 380)
    return () => window.clearTimeout(id)
  }, [playing, step, timeline.steps, reduced, onStep, onPlaying])
  const label = mode === 'cumulative' ? `up to ${formatDate(hi)}` : `${formatDate(lo)} – ${formatDate(hi)}`
  return (
    <div className="timeline" role="group" aria-label={`Timeline by ${timeline.column}`}>
      <button
        className="btn small"
        onClick={() => {
          if (!playing && step >= timeline.steps - 1) onStep(0)
          onPlaying(!playing)
        }}
        aria-label={playing ? 'Pause timeline' : 'Play timeline'}
      >
        {playing ? '❚❚' : '▶'}
      </button>
      <input
        type="range"
        min={0}
        max={timeline.steps - 1}
        value={step}
        aria-label={`Position on ${timeline.column}`}
        aria-valuetext={label}
        onChange={(e) => {
          onPlaying(false)
          onStep(Number(e.target.value))
        }}
      />
      <span className="tl-label" aria-live="off">
        <strong>{label}</strong> · {shown.toLocaleString()} shown
      </span>
      <select aria-label="Timeline mode" value={mode} onChange={(e) => onMode(e.target.value as TimeMode)}>
        <option value="cumulative">Everything so far</option>
        <option value="period">Only this period</option>
      </select>
      {timeline.undated > 0 && <span className="tl-note">{timeline.undated.toLocaleString()} without a date stay hidden</span>}
    </div>
  )
}
