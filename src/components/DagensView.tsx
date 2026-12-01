import { useCallback, useEffect, useState } from 'react'
import { runDagensAnalysis } from '../dagens/engine'
import type { DagensReport, MatchAnalysis } from '../dagens/types'

type Props = {
  onBack: () => void
}

function kickoffSv(iso: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('sv-SE', {
    timeZone: 'Europe/Stockholm',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function pct(n: number | null | undefined): string {
  if (n == null) return '—'
  return `${n} %`
}

function marketCell(pick: string, p: number | null | undefined): string {
  if (pick === 'Ej rekommenderad') return 'Ej rek.'
  return `${pick} (${pct(p)})`
}

export function DagensView({ onBack }: Props) {
  const [report, setReport] = useState<DagensReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)

  const run = useCallback(async () => {
    setBusy(true)
    setError(null)
    setProgress('Startar analys…')
    try {
      const r = await runDagensAnalysis((msg) => setProgress(msg))
      setReport(r)
      setOpenId(r.selected[0]?.intel.fixture.fotmobId ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }, [])

  useEffect(() => {
    void run()
  }, [run])

  return (
    <section className="panel dagens-panel">
      <button type="button" className="linkish back" onClick={onBack}>
        ← Tillbaka
      </button>
      <h2>Dagens matcher</h2>
      <p className="lede">
        Egen analytikermotor (OBSERVERA→ANPASSA). Max 8 EU-matcher som klarar
        kvalitetskraven — hellre färre än svaga. Marknader var för sig. FotMob +
        SofaScore.
      </p>

      <div className="dagens-toolbar">
        <button
          type="button"
          className="btn-primary"
          onClick={() => void run()}
          disabled={busy}
        >
          {busy ? 'Analyserar…' : 'Uppdatera idag'}
        </button>
        {report && (
          <p className="muted small">
            {report.dateLabel}
            {' · '}
            {report.selected.length}/{report.targetCount} max
            {' · '}
            {new Date(report.generatedAt).toLocaleTimeString('sv-SE', {
              timeZone: 'Europe/Stockholm',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        )}
      </div>

      {progress && (
        <p className="dagens-progress" role="status">
          {progress}
        </p>
      )}
      {error && <p className="dagens-error">{error}</p>}

      {report && (
        <>
          {report.shortfallNote && (
            <p className="dagens-shortfall" role="status">
              {report.shortfallNote}
            </p>
          )}
          <div className="panel-block">
            <h3>Processlogg</h3>
            <ol className="dagens-log">
              {report.processLog.map((entry) => (
                <li key={entry.step}>
                  <strong>{entry.step}</strong>
                  {entry.lines.map((line) => (
                    <p key={line.slice(0, 48)} className="muted small">
                      {line}
                    </p>
                  ))}
                </li>
              ))}
            </ol>
          </div>

          <div className="panel-block">
            <h3>Tabell</h3>
            {report.selected.length === 0 ? (
              <p className="muted">Inga matcher klarade filtren idag.</p>
            ) : (
              <div className="dagens-table-wrap">
                <table className="dagens-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Match</th>
                      <th>Tävling</th>
                      <th>Avspark</th>
                      <th>Spik</th>
                      <th>Halv</th>
                      <th>Mål u3.5</th>
                      <th>Gula</th>
                      <th>Risk</th>
                      <th>Dödsvillkor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.selected.map((a, i) => (
                      <TableRow
                        key={a.intel.fixture.fotmobId}
                        index={i + 1}
                        a={a}
                        active={openId === a.intel.fixture.fotmobId}
                        onOpen={() =>
                          setOpenId((cur) =>
                            cur === a.intel.fixture.fotmobId
                              ? null
                              : a.intel.fixture.fotmobId,
                          )
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="panel-block">
            <h3>Matchkort</h3>
            {report.selected.map((a) => {
              const id = a.intel.fixture.fotmobId
              if (openId != null && openId !== id) return null
              return <MatchBrief key={id} a={a} />
            })}
            {openId == null && (
              <p className="muted small">Tryck en rad för kort analys.</p>
            )}
          </div>

          <div className="panel-block">
            <h3>Källor</h3>
            <ul className="plain-list dagens-sources">
              {report.sourcesSummary.map((s) => (
                <li key={s}>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  )
}

function TableRow({
  index,
  a,
  active,
  onOpen,
}: {
  index: number
  a: MatchAnalysis
  active: boolean
  onOpen: () => void
}) {
  const f = a.intel.fixture
  return (
    <tr
      className={active ? 'on' : ''}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      role="button"
    >
      <td>{index}</td>
      <td>
        {f.home}–{f.away}
      </td>
      <td>{f.leagueName}</td>
      <td>{kickoffSv(f.kickoffIso)}</td>
      <td>{marketCell(a.markets.spik.pick, a.markets.spik.pct)}</td>
      <td>{marketCell(a.markets.halv.pick, a.markets.halv.pct)}</td>
      <td>{marketCell(a.markets.maal.pick, a.markets.maal.pct)}</td>
      <td>{marketCell(a.markets.gula.pick, a.markets.gula.pct)}</td>
      <td>{a.risk}</td>
      <td>{a.deathCondition === '—' ? '—' : a.deathCondition}</td>
    </tr>
  )
}

function MatchBrief({ a }: { a: MatchAnalysis }) {
  const f = a.intel.fixture
  const i = a.intel
  return (
    <article className="dagens-brief">
      <header>
        <h4>
          {f.home} – {f.away}
        </h4>
        <p className="muted small">
          {f.leagueName} · {kickoffSv(f.kickoffIso)}
        </p>
      </header>
      <p>{a.shortBrief}</p>
      <ul className="dagens-market-list">
        <li>
          <strong>Spik</strong> {a.markets.spik.pick} ({pct(a.markets.spik.pct)}
          ) — {a.markets.spik.note}
        </li>
        <li>
          <strong>Halv</strong> {a.markets.halv.pick} ({pct(a.markets.halv.pct)}
          ) — {a.markets.halv.note}
        </li>
        <li>
          <strong>Mål u3.5</strong> {a.markets.maal.pick} (
          {pct(a.markets.maal.pct)}) — {a.markets.maal.note}
        </li>
        <li>
          <strong>Gula kort</strong> {a.markets.gula.pick} (
          {pct(a.markets.gula.pct)}) — {a.markets.gula.note}
        </li>
      </ul>
      <p className="muted small">
        Form {i.formHome.join(' ') || '—'} / {i.formAway.join(' ') || '—'} ·
        H2H {i.h2hScores.length} · Domare {i.referee ?? 'saknas'}
        {i.refereeYellowPerMatch != null
          ? ` (${i.refereeYellowPerMatch.toFixed(2)} gult/match)`
          : ''}
        {i.weather
          ? ` · Väder ${i.weather}${i.temperature != null ? `, ${i.temperature}°` : ''}`
          : ''}
        {i.sofaNote ? ` · ${i.sofaNote}` : ''}
      </p>
      {(i.injuriesHome.length > 0 || i.injuriesAway.length > 0) && (
        <p className="muted small">
          Frånvaro: {f.home}: {i.injuriesHome.join(', ') || '—'} · {f.away}:{' '}
          {i.injuriesAway.join(', ') || '—'}
        </p>
      )}
      <p className="muted small">
        Utmaning: {a.challengeNotes.join(' ')}
      </p>
    </article>
  )
}
