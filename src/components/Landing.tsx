type Props = {
  memoryCount: number
  onStart: () => void
}

export function Landing({ memoryCount, onStart }: Props) {
  return (
    <section className="landing" aria-label="Start">
      <div className="landing-glow" aria-hidden />
      <div className="landing-pitch" aria-hidden />
      <p className="eyebrow">Personlig tippare · offline</p>
      <h1 className="brand">Kupongbordet</h1>
      <p className="tagline">
        Smarter tips med synligt matchminne — H2H som kan bryta en spik, förklarat
        på svenska.
      </p>
      <div className="cta-row">
        <button type="button" className="btn-primary" onClick={onStart}>
          Öppna kupongen
        </button>
      </div>
      <p className="landing-meta">
        {memoryCount} matcher i minnet · 18+ · Stödlinjen 020-81 91 00
      </p>
    </section>
  )
}
