import type { ShapeCounts } from '../lib/shape'

type Props = {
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
    <section className="shape-box" aria-label="Kupongform">
      <h3 className="shape-title">Kupongform</h3>
      <p className="muted small">
        Antal spikar, halv- och helgarderingar (summa 13). Tippmotorn väljer
        vilka matcher — helgarderingarna tar störst risk, sedan halv, resten
        spik. Tomt = fri analys.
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
          Halvgarderingar
          <input
            inputMode="numeric"
            value={halfText}
            onChange={(e) => onHalf(e.target.value)}
            placeholder="0–13"
          />
        </label>
        <label>
          Helgarderingar
          <input
            inputMode="numeric"
            value={fullText}
            onChange={(e) => onFull(e.target.value)}
            placeholder="0–13"
          />
        </label>
      </div>
      {error && <p className="warn-banner">{error}</p>}
      {active && !error && (
        <p className="live-note">
          Aktiv form: {active.spikes} spik · {active.half} halv · {active.full}{' '}
          hel
        </p>
      )}
      <div className="seed-row">
        <button type="button" className="btn-chip" onClick={onApply}>
          Använd formen
        </button>
        <button type="button" className="btn-chip" onClick={onClear}>
          Rensa form
        </button>
      </div>
    </section>
  )
}
