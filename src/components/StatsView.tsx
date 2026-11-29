import { accuracySummary } from '../lib/storage'
import type { OutcomeStat } from '../lib/types'

type Props = {
  outcomes: OutcomeStat[]
  onBack: () => void
  onDemoFill: () => void
}

export function StatsView({ outcomes, onBack, onDemoFill }: Props) {
  const summary = accuracySummary(outcomes)
  const auto = outcomes.filter((o) => o.source === 'auto')
  const recent = [...outcomes]
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
    .slice(0, 8)

  return (
    <section className="panel">
      <button type="button" className="linkish back" onClick={onBack}>
        ← Tillbaka
      </button>
      <h2>Träffstatistik</h2>
      <p className="lede">
        Auto-lärning sparar facit till minne och jämför mot din sparade kupong.
        Demo-facit räknas bort när riktiga utfall finns.
      </p>

      {summary.total === 0 ? (
        <div className="panel-block">
          <p className="muted">
            Inga utfall ännu. Spara en kupong och vänta på facit — eller prova
            demo.
          </p>
          <button type="button" className="btn-secondary" onClick={onDemoFill}>
            Simulera facit på sparad kupong
          </button>
        </div>
      ) : (
        <>
          <div className="stat-hero">
            <p className="stat-big">
              {summary.pct.toFixed(0).replace('.', ',')} %
            </p>
            <p>
              {summary.hits} träffar av {summary.total} tippade matcher
              {summary.autoRounds
                ? ` · ${summary.autoRounds} auto-inlärda omgångar`
                : ''}
              {summary.demoOnly ? ' · (demo)' : ''}
            </p>
          </div>
          <ul className="plain-list">
            {(
              Object.entries(summary.byKind) as [
                keyof typeof summary.byKind,
                { n: number; hits: number },
              ][]
            ).map(([kind, v]) => (
              <li key={kind}>
                <strong>{kind}</strong>
                <span>
                  {v.n
                    ? `${v.hits}/${v.n} (${((v.hits / v.n) * 100).toFixed(0)} %)`
                    : '–'}
                </span>
              </li>
            ))}
          </ul>
          {auto.length > 0 && (
            <div className="panel-block">
              <h3>Senaste auto-facit</h3>
              <ul className="plain-list compact">
                {recent
                  .filter((o) => o.source === 'auto')
                  .slice(0, 6)
                  .map((o) => (
                    <li key={`${o.product}-${o.drawNumber}-${o.matchNr}`}>
                      <strong>
                        {o.drawNumber}:{o.matchNr} {o.home.slice(0, 10)}
                      </strong>
                      <span>
                        {o.tipped.join('')} → {o.result}{' '}
                        {o.hit ? '✓' : '✗'}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <button type="button" className="btn-secondary" onClick={onDemoFill}>
            Simulera facit (demo)
          </button>
        </>
      )}
    </section>
  )
}
