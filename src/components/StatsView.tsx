import { accuracySummary } from '../lib/storage'
import type { OutcomeStat } from '../lib/types'

type Props = {
  outcomes: OutcomeStat[]
  onBack: () => void
  onDemoFill: () => void
}

export function StatsView({ outcomes, onBack, onDemoFill }: Props) {
  const summary = accuracySummary(outcomes)

  return (
    <section className="panel">
      <button type="button" className="linkish back" onClick={onBack}>
        ← Tillbaka
      </button>
      <h2>Träffstatistik</h2>
      <p className="lede">
        Jämför sparade tips mot facit lokalt — ingen molnsynk. Lär dig vilka
        spikar som håller.
      </p>

      {summary.total === 0 ? (
        <div className="panel-block">
          <p className="muted">
            Inga utfall ännu. Fyll i resultat på en sparad omgång, eller prova
            demo-facit.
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
        </>
      )}
    </section>
  )
}
