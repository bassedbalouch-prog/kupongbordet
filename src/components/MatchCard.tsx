import type { FrameCell, MatchRow, Sign, TipDecision } from '../lib/types'

type Props = {
  match: MatchRow
  decision: TipDecision
  frame: FrameCell
  expanded: boolean
  onToggle: () => void
  onToggleSign: (sign: Sign) => void
}

const KIND_LABEL: Record<TipDecision['kind'], string> = {
  spik: 'Spik',
  halvgardering: 'Halvgardering',
  helgardering: 'Helgardering',
}

const MEM_LABEL: Record<TipDecision['memoryInfluence'], string | null> = {
  none: null,
  confirmed: 'Minne bekräftar',
  broke_spike: 'Minne bröt spik',
  weak: 'H2H i bakgrund',
}

export function MatchCard({
  match,
  decision,
  frame,
  expanded,
  onToggle,
  onToggleSign,
}: Props) {
  const mem = MEM_LABEL[decision.memoryInfluence]

  return (
    <article className="match-card">
      <header className="match-head">
        <div>
          <p className="match-meta">
            {String(match.nr).padStart(2, '0')} · {match.league} · {match.kickoff}
          </p>
          <h3 className="match-teams">
            {match.home} – {match.away}
          </h3>
          {match.score && (
            <p className="match-meta">
              {match.status === 'finished' ? 'Slut' : 'Ställning'} {match.score}
              {match.result ? ` · tecken ${match.result}` : ''}
            </p>
          )}
        </div>
        <div className="match-badges">
          <span className={`badge kind-${decision.kind}`}>
            {KIND_LABEL[decision.kind]}
          </span>
          {mem && <span className="badge mem">{mem}</span>}
        </div>
      </header>

      <div className="sign-row" role="group" aria-label="Tecken">
        {(['1', 'X', '2'] as Sign[]).map((s) => {
          const on = frame.includes(s)
          const odds = match.odds[s]
          const folk = match.folkPct[s]
          return (
            <button
              key={s}
              type="button"
              className={`sign-btn${on ? ' on' : ''}`}
              onClick={() => onToggleSign(s)}
              aria-pressed={on}
            >
              <span className="sign-letter">{s}</span>
              <span className="sign-odds">
                {odds != null ? odds.toFixed(2).replace('.', ',') : '–'}
              </span>
              <span className="sign-folk">{folk} % folk</span>
            </button>
          )
        })}
      </div>

      <p className="match-summary">{decision.steps[decision.steps.length - 1]}</p>

      <button type="button" className="linkish" onClick={onToggle}>
        {expanded ? 'Dölj förklaring' : 'Visa förklaring & H2H'}
      </button>

      {expanded && (
        <div className="explain">
          <h4>Så tänkte tippmotorn</h4>
          <ol>
            {decision.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>

          {decision.h2h ? (
            <div className="h2h">
              <h4>Matchminne · H2H</h4>
              <p>
                {decision.h2h.meetings} möten · 1:{decision.h2h.counts['1']} X:
                {decision.h2h.counts.X} 2:{decision.h2h.counts['2']}
                {decision.h2h.dominant
                  ? ` · dominant ${decision.h2h.dominant}`
                  : ''}
              </p>
              <ul className="h2h-list">
                {decision.h2h.recent.map((r) => (
                  <li key={`${r.ymd}-${r.home}-${r.away}`}>
                    <span>{r.ymd}</span>
                    <span>
                      {r.home}–{r.away}
                    </span>
                    <span className="h2h-res">
                      {r.score ?? r.result} · {r.result}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="muted">Inga sparade H2H för dessa lag ännu.</p>
          )}
        </div>
      )}
    </article>
  )
}
