import { plainWhy, whyChips } from '../lib/plainWhy'
import type { FrameCell, MatchRow, Sign, TipDecision } from '../lib/types'

type Props = {
  match: MatchRow
  decision: TipDecision
  frame: FrameCell
  expanded: boolean
  tipsPending?: boolean
  tipsError?: boolean
  onToggle: () => void
  onToggleSign: (sign: Sign) => void
}

const KIND_LABEL: Record<TipDecision['kind'], string> = {
  spik: 'Spik',
  halvgardering: 'Halv',
  helgardering: 'Hel',
}

export function MatchCard({
  match,
  decision,
  frame,
  expanded,
  tipsPending = false,
  tipsError = false,
  onToggle,
  onToggleSign,
}: Props) {
  const intel = match.intel
  const notes = decision.intelNotes ?? []
  const why = plainWhy(decision, match)
  const chips = whyChips(decision, match)
  // Kind follows live frame (spik = sole 1/2 only — never sole X)
  const liveKind: TipDecision['kind'] =
    frame.length === 1 && (frame[0] === '1' || frame[0] === '2')
      ? 'spik'
      : frame.length === 1 && frame[0] === 'X'
        ? 'halvgardering'
        : frame.length === 2
          ? 'halvgardering'
          : 'helgardering'
  const isSpik = liveKind === 'spik'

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
              {match.result ? ` · ${match.result}` : ''}
            </p>
          )}
        </div>
        <div className="match-badges">
          <span className={`badge kind-${liveKind}`}>
            {KIND_LABEL[liveKind]} {frame.join('')}
          </span>
          {chips.map((c) => (
            <span key={c} className="badge mem">
              {c}
            </span>
          ))}
        </div>
      </header>

      <div className="sign-row" role="group" aria-label="Tecken">
        {(['1', 'X', '2'] as Sign[]).map((s) => {
          const on = frame.includes(s)
          const odds = match.odds[s]
          // Spik = ensam 1/2: X får inte väljas
          const spikBlocksX = isSpik && s === 'X'
          return (
            <button
              key={s}
              type="button"
              className={`sign-btn${on ? ' on' : ''}${spikBlocksX ? ' blocked' : ''}`}
              onClick={() => onToggleSign(s)}
              aria-pressed={on}
              disabled={spikBlocksX}
              title={
                spikBlocksX
                  ? 'Spik kan bara vara 1 eller 2 — inte X'
                  : undefined
              }
            >
              <span className="sign-letter">{s}</span>
              <span className="sign-odds">
                {odds != null ? odds.toFixed(2).replace('.', ',') : '–'}
              </span>
            </button>
          )
        })}
      </div>

      {match.euroTips ? (
        <div className="euro-tips">
          <p className="euro-tips-counts">
            Svenska tips · 1: {match.euroTips.counts['1']} · X:{' '}
            {match.euroTips.counts.X} · 2: {match.euroTips.counts['2']}
            {match.euroTips.sourceCount
              ? ` · ${match.euroTips.sourceCount} källor`
              : ' · inga lästa tecken'}
          </p>
          {match.euroTips.tips.length ? (
            <p className="euro-tips-sources">
              {match.euroTips.tips
                .map((t) => `${t.name} ${t.sign}`)
                .join(' · ')}
            </p>
          ) : (
            <p className="euro-tips-sources">
              Inga skrivna tecken lästes för den här matchen.
            </p>
          )}
        </div>
      ) : tipsPending || tipsError ? (
        <div className="euro-tips">
          <p className="euro-tips-counts">
            {tipsError
              ? 'Svenska tips kunde inte läsas. Tipset går på appens analys.'
              : 'Svenska tips läses från aktuella sidor…'}
          </p>
        </div>
      ) : null}

      <p className="match-why">
        <span className="why-label">Därför</span> {why}
      </p>

      {decision.cardLines?.length ? (
        <ul className="match-memory">
          {decision.cardLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      <button type="button" className="linkish" onClick={onToggle}>
        {expanded ? 'Dölj detaljer' : 'Mer underlag'}
      </button>

      {expanded && (
        <div className="explain">
          <h4>Steg för steg</h4>
          <ol>
            {decision.steps
              .filter(
                (s) =>
                  !/odds används inte|Folkstreck visas bara/i.test(s),
              )
              .map((step) => (
                <li key={step}>{step}</li>
              ))}
          </ol>

          {notes.length > 0 && (
            <div className="intel-block">
              <h4>
                {intel?.source === 'LiveScore+FotMob' ||
                intel?.source === 'FotMob+LiveScore'
                  ? 'LiveScore + FotMob'
                  : intel?.source?.includes('LiveScore')
                    ? 'LiveScore'
                    : intel?.source === 'FotMob'
                      ? 'FotMob'
                      : 'LiveScore'}
              </h4>
              <ul className="intel-list">
                {notes.slice(0, 6).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              {intel?.injuries?.length ? (
                <ul className="injury-list">
                  {intel.injuries
                    .filter((i) => i.severity !== 'duty')
                    .slice(0, 5)
                    .map((i) => (
                      <li key={`${i.team}-${i.name}`}>
                        <span>{i.name}</span>
                        <span className="muted">
                          {i.team}
                          {i.severity === 'out'
                            ? ' · lång'
                            : i.severity === 'doubt'
                              ? ' · osäker'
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
              <h4>H2H</h4>
              <p>
                {decision.h2h.meetings} möten · 1:{decision.h2h.counts['1']} X:
                {decision.h2h.counts.X} 2:{decision.h2h.counts['2']}
                {decision.h2h.dominant
                  ? ` · dominant ${decision.h2h.dominant}`
                  : ''}
              </p>
              <ul className="h2h-list">
                {decision.h2h.recent.slice(0, 4).map((r) => (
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
            <p className="muted">Inga H2H ännu.</p>
          )}
        </div>
      )}
    </article>
  )
}
