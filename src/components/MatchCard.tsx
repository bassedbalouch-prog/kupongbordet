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
  confirmed: 'H2H bekräftar',
  broke_spike: 'H2H bröt spik',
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
  const intel = match.intel
  const notes = decision.intelNotes ?? []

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
          {intel?.fotmobMatchId ? (
            <span className="badge intel">FotMob-underlag</span>
          ) : null}
          {intel?.injuries?.some((i) => i.severity === 'out') ? (
            <span className="badge intel">Skador</span>
          ) : null}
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

      {(intel?.formHome?.length || intel?.formAway?.length) && (
        <p className="intel-form">
          Form (FotMob): {match.home}{' '}
          <strong>{intel.formHome.join(' ') || '–'}</strong>
          {' · '}
          {match.away}{' '}
          <strong>{intel.formAway.join(' ') || '–'}</strong>
        </p>
      )}

      <p className="match-summary">{decision.steps[decision.steps.length - 1]}</p>

      <button type="button" className="linkish" onClick={onToggle}>
        {expanded ? 'Dölj förklaring' : 'Visa förklaring, H2H & underlag'}
      </button>

      {expanded && (
        <div className="explain">
          <h4>Så tänkte tippmotorn</h4>
          <ol>
            {decision.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>

          {notes.length > 0 && (
            <div className="intel-block">
              <h4>Lagunderlag · FotMob</h4>
              <ul className="intel-list">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              {intel?.injuries?.length ? (
                <ul className="injury-list">
                  {intel.injuries.map((i) => (
                    <li key={`${i.team}-${i.name}`}>
                      <span>{i.name}</span>
                      <span className="muted">
                        {i.team}
                        {i.severity === 'out'
                          ? ' · lång'
                          : i.severity === 'doubt'
                            ? ' · osäker'
                            : i.severity === 'duty'
                              ? ' · landskamp'
                              : ''}
                      </span>
                      <span>{i.detail}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}

          {decision.h2h ? (
            <div className="h2h">
              <h4>H2H · minne + FotMob</h4>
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
            <p className="muted">Inga H2H för dessa lag ännu.</p>
          )}
        </div>
      )}
    </article>
  )
}
