import { useMemo, useState } from 'react'
import { roundsFromMemory, upsertRounds } from '../lib/memory'
import type { MemoryMatch, Product, SavedRound, TipDecision } from '../lib/types'

type Props = {
  memory: MemoryMatch[]
  rounds: SavedRound[]
  influenced: { nr: number; home: string; away: string; decision: TipDecision }[]
  onBack: () => void
}

function productLabel(product: Product): string {
  return product === 'stryktipset' ? 'Stryktipset' : 'Europatipset'
}

export function MemoryView({ memory, rounds, influenced, onBack }: Props) {
  const [product, setProduct] = useState<Product>('stryktipset')
  const [openKey, setOpenKey] = useState<string | null>(null)

  const reviewRounds = useMemo(() => {
    const merged = upsertRounds(roundsFromMemory(memory), rounds)
    // Full coupons only — skip seed/H2H filler rows that are not a whole round
    return merged.filter(
      (r) => r.product === product && r.matches.length >= 10,
    )
  }, [memory, rounds, product])

  const openRound = reviewRounds.find(
    (r) => `${r.product}:${r.drawNumber}` === openKey,
  )

  if (openRound) {
    const finished = openRound.matches.filter((m) => m.result).length
    return (
      <section className="panel">
        <button
          type="button"
          className="linkish back"
          onClick={() => setOpenKey(null)}
        >
          ← Tillbaka till omgångar
        </button>
        <h2>
          {productLabel(openRound.product)} {openRound.drawNumber}
        </h2>
        <p className="lede">
          {openRound.ymd}
          {openRound.label ? ` · ${openRound.label}` : ''}
          {` · ${finished}/${openRound.matches.length || 13} matcher med facit`}
        </p>
        <div className="panel-block">
          <h3>Sparade resultat</h3>
          <ul className="round-facit">
            {openRound.matches.map((m) => (
              <li key={`${openRound.drawNumber}-${m.nr}`}>
                <span className="round-nr">{String(m.nr).padStart(2, '0')}</span>
                <span>
                  {m.home}–{m.away}
                </span>
                <span className="h2h-res">
                  {m.score ?? '–'}
                  {m.result ? ` · ${m.result}` : m.score ? ' · pågår' : ' · ej klar'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    )
  }

  return (
    <section className="panel">
      <button type="button" className="linkish back" onClick={onBack}>
        ← Tillbaka
      </button>
      <h2>Matchminne</h2>
      <p className="lede">
        {memory.length} sparade matcher. Gå tillbaka till en omgång och se hur
        varje match slutade. Nästa kupong läser samma facit: senaste mötet och
        lagets senaste sparade resultat.
      </p>

      <div className="product-switch" role="tablist">
        {(['stryktipset', 'europatipset'] as Product[]).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={product === p}
            className={product === p ? 'on' : ''}
            onClick={() => {
              setProduct(p)
              setOpenKey(null)
            }}
          >
            {productLabel(p)}
          </button>
        ))}
      </div>

      {influenced.length > 0 && (
        <div className="panel-block">
          <h3>Påverkade denna omgång</h3>
          <ul className="plain-list">
            {influenced.map(({ nr, home, away, decision }) => (
              <li key={nr}>
                <strong>
                  {String(nr).padStart(2, '0')} {home}–{away}
                </strong>
                <span>
                  {decision.memoryInfluence === 'broke_spike'
                    ? 'Bröt spik → '
                    : 'Bekräftade → '}
                  {decision.frame.join('')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel-block">
        <h3>Sparade omgångar</h3>
        {reviewRounds.length === 0 ? (
          <p className="muted">Inga sparade omgångar ännu.</p>
        ) : (
          <ul className="round-list">
            {reviewRounds.map((r) => {
              const done = r.matches.filter((m) => m.result).length
              const key = `${r.product}:${r.drawNumber}`
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="round-open"
                    onClick={() => setOpenKey(key)}
                  >
                    <strong>
                      {productLabel(r.product)} {r.drawNumber}
                    </strong>
                    <span>
                      {r.ymd} · {done}/{r.matches.length || 13} facit
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
