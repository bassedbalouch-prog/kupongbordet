import type { ShapeCounts } from '../lib/shape'

type Props = {
  open: boolean
  onToggle: () => void
  spikeText: string
  halfText: string
  fullText: string
  error: string | null
  active: ShapeCounts | null
  onSpike: (v: string) => void
  onHalf: (v: string) => void
  onFull: (v: string) => void
  onApply: () => void
  onClear: () => void
}

export function ShapeControls({
  open,
  onToggle,
  spikeText,
  halfText,
  fullText,
  error,
  active,
  onSpike,
  onHalf,
  onFull,
  onApply,
  onClear,
}: Props) {
  return (
    <section className="shape-box compact" aria-label="Kupongform">
      <button type="button" className="shape-toggle" onClick={onToggle}>
        <span>Avancerad form</span>
        <span className="muted small">
          {active
            ? `${active.spikes}/${active.half}/${active.full}`
            : 'valfritt'}{' '}
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <>
          <p className="muted small">
            Spikar + halv + hel = 13. Tomt = autopilotens fria analys.
          </p>
          <div className="shape-grid">
            <label>
              Spikar
              <input
                inputMode="numeric"
                value={spikeText}
                onChange={(e) => onSpike(e.target.value)}
                placeholder="0–13"
              />
            </label>
            <label>
              Halv
              <input
                inputMode="numeric"
                value={halfText}
                onChange={(e) => onHalf(e.target.value)}
                placeholder="0–13"
              />
            </label>
            <label>
              Hel
              <input
                inputMode="numeric"
                value={fullText}
                onChange={(e) => onFull(e.target.value)}
                placeholder="0–13"
              />
            </label>
          </div>
          {error && <p className="warn-banner">{error}</p>}
          <div className="seed-row">
            <button type="button" className="btn-chip" onClick={onApply}>
              Använd formen
            </button>
            <button type="button" className="btn-chip" onClick={onClear}>
              Rensa
            </button>
          </div>
        </>
      )}
    </section>
  )
}
