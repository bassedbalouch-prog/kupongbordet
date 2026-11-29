import type { MemoryMatch, TipDecision } from '../lib/types'

type Props = {
  memory: MemoryMatch[]
  influenced: { nr: number; home: string; away: string; decision: TipDecision }[]
  onBack: () => void
}

export function MemoryView({ memory, influenced, onBack }: Props) {
  return (
    <section className="panel">
      <button type="button" className="linkish back" onClick={onBack}>
        ← Tillbaka
      </button>
      <h2>Matchminne</h2>
      <p className="lede">
        {memory.length} sparade matcher. Tippmotorn läser H2H (≥2 möten +
        dominant tecken) och kan bryta en spik till halvgardering.
      </p>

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
        <h3>Senaste sparade</h3>
        <ul className="h2h-list dense">
          {memory.slice(0, 24).map((m) => (
            <li key={m.id}>
              <span>{m.ymd}</span>
              <span>
                {m.home}–{m.away}
              </span>
              <span className="h2h-res">
                {m.score ?? m.result} · {m.result}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
