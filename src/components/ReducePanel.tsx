import {
  reduceFreely,
  setWeight,
  weightsFromConviction,
  weightsFromFolk,
  weightsFromFrame,
  weightsFromOdds,
  weightsOk,
} from '../lib/reduce'
import type {
  FrameCell,
  MatchRow,
  Sign,
  TipDecision,
  WeightRow,
} from '../lib/types'

type Props = {
  matches: MatchRow[]
  frame: FrameCell[]
  decisions: TipDecision[]
  weights: WeightRow[]
  targetRows: number
  onWeights: (w: WeightRow[]) => void
  onTargetRows: (n: number) => void
  onClose: () => void
}

export function ReducePanel({
  matches,
  frame,
  decisions,
  weights,
  targetRows,
  onWeights,
  onTargetRows,
  onClose,
}: Props) {
  const ok = weightsOk(weights, frame)
  const full =
    frame.reduce((n, c) => n * Math.max(c.length, 1), 1) || 1
  const preview = ok
    ? reduceFreely(frame, weights, Math.min(targetRows, 2000), 7)
    : null

  const shapeSummary = {
    spikes: frame.filter((c) => c.length === 1).length,
    half: frame.filter((c) => c.length === 2).length,
    full: frame.filter((c) => c.length >= 3).length,
  }

  function patch(mi: number, sign: Sign, value: number) {
    const allowed = frame[mi] ?? []
    if (!allowed.includes(sign)) return
    const next = weights.map((row, i) =>
      i === mi ? setWeight(row, sign, value, allowed) : row,
    )
    onWeights(next)
  }

  return (
    <section className="panel reduce-panel">
      <button type="button" className="linkish back" onClick={onClose}>
        ← Tillbaka
      </button>
      <h2>Reducera fritt</h2>
      <p className="lede">
        Hos Svenska Spel sätter du procent (spelvikter) per match och önskat
        antal rader — sedan <strong>slumpas</strong> raderna enligt procenten.
        Ingen R/U-garanti. Jämn 33/33/33 eller 50/50 ger ingen edge: då
        behandlas dina garderingar lika och systemet kan dra rader du inte tror
        på. Default här väger i stället mot tippets ankare, H2H och FotMob
        (skador/form). Bortvalda tecken = 0, summa 100.
      </p>

      <div className="panel-block">
        <h3>Din ram (före fördelning)</h3>
        <p className="muted">
          {shapeSummary.spikes} spik · {shapeSummary.half} halv ·{' '}
          {shapeSummary.full} hel = {full.toLocaleString('sv-SE')} rader i
          matematisk produkt
        </p>
      </div>

      <div className="reduce-tools">
        <label className="reduce-target">
          Önskat antal rader
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={full}
            value={targetRows}
            onChange={(e) =>
              onTargetRows(
                Math.max(1, Math.min(full, Number(e.target.value) || 1)),
              )
            }
          />
        </label>
        <p className="muted small">
          Tänkt kostnad {targetRows.toLocaleString('sv-SE')} kr · SvS slumpar
          enligt spelvikterna. Spela inte för nära hela ramen — då jämnas
          fördelningen ut.
        </p>
        <div className="seed-row">
          <button
            type="button"
            className="btn-chip primary-chip"
            onClick={() =>
              onWeights(weightsFromConviction(matches, frame, decisions))
            }
          >
            Från övertygelse (default)
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => onWeights(weightsFromOdds(matches, frame))}
          >
            Från odds
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => onWeights(weightsFromFrame(frame))}
          >
            Jämn delning
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => onWeights(weightsFromFolk(matches, frame))}
          >
            Från folket
          </button>
        </div>
        <p className="muted small">
          Default = tippankare + H2H + form − skador. Jämn/odds/folk är valfria
          frön — inte tipplogik.
        </p>
      </div>

      {!ok && (
        <p className="warn-banner">
          Varje match måste summera till 100 % på valda tecken (bortvalda = 0).
        </p>
      )}

      <ul className="weight-list">
        {matches.map((m, i) => {
          const cell = frame[i] ?? []
          const w = weights[i] ?? { '1': 0, X: 0, '2': 0 }
          const sum = cell.reduce((a, s) => a + w[s], 0)
          const fav = decisions[i]?.favorite
          return (
            <li key={m.nr} className="weight-card">
              <header>
                <strong>
                  {String(m.nr).padStart(2, '0')} {m.home}–{m.away}
                </strong>
                <span className="val-chip">Val {cell.join('') || '–'}</span>
                {fav && cell.includes(fav) ? (
                  <span className="val-chip soft">Ankare {fav}</span>
                ) : null}
                <span className={sum === 100 ? 'ok-sum' : 'bad-sum'}>
                  {sum} %
                </span>
              </header>
              <div className="weight-signs">
                {(['1', 'X', '2'] as Sign[]).map((s) => {
                  const on = cell.includes(s)
                  return (
                    <label
                      key={s}
                      className={`weight-sign${on ? '' : ' off'}${
                        on && s === fav ? ' fav' : ''
                      }`}
                    >
                      <span className="sign-letter">{s}</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        disabled={!on}
                        min={0}
                        max={100}
                        value={on ? w[s] : 0}
                        onChange={(e) =>
                          patch(i, s, Number(e.target.value) || 0)
                        }
                      />
                      <span className="pct-suffix">%</span>
                    </label>
                  )
                })}
              </div>
              <div className="weight-bars" aria-hidden>
                {(['1', 'X', '2'] as Sign[]).map((s) => (
                  <span
                    key={s}
                    className={`wbar s-${s}`}
                    style={{ width: `${cell.includes(s) ? w[s] : 0}%` }}
                  />
                ))}
              </div>
            </li>
          )
        })}
      </ul>

      {preview && (
        <div className="panel-block">
          <h3>Simulerad fördelning</h3>
          <p className="muted">
            {preview.targetRows.toLocaleString('sv-SE')} dragningar ·{' '}
            {preview.uniqueRows.toLocaleString('sv-SE')} unika rader. Utfallet
            hos Svenska Spel kan avvika. Tabellen är inte verifierade
            enkelrader.
          </p>
          <ul className="plain-list compact">
            {matches.slice(0, 5).map((m, i) => (
              <li key={m.nr}>
                <strong>
                  {String(m.nr).padStart(2, '0')} · {frame[i]?.join('') || '–'}
                </strong>
                <span>
                  1:{preview.empirical[i]['1']} X:{preview.empirical[i].X} 2:
                  {preview.empirical[i]['2']}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Exempelrad (bara tecken från ramen):{' '}
            {preview.rows[0]?.join(' ') ?? '–'}
          </p>
        </div>
      )}
    </section>
  )
}
