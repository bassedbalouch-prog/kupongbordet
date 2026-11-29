type Props = {
  memoryCount: number
  onStart: () => void
}

export function Landing({ memoryCount, onStart }: Props) {
  return (
    <section className="landing" aria-label="Start">
      <div className="landing-glow" aria-hidden />
      <div className="landing-pitch" aria-hidden />
      <h1 className="brand">Kupongbordet</h1>
      <p className="tagline">
        Din tiprobot — H2H, skador och facit. Ett tryck bygger kupongen.
      </p>
      <div className="cta-row">
        <button type="button" className="btn-primary" onClick={onStart}>
          Bygg min kupong
        </button>
      </div>
      <p className="landing-meta">
        {memoryCount} i minnet · 18+ · Stödlinjen 020-81 91 00
      </p>
    </section>
  )
}
