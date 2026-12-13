import { useEffect, useState } from 'react'
import {
  alignWeightsToFrame,
  reduceFreely,
  setWeight,
  weightInputBounds,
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

const SIGNS: Sign[] = ['1', 'X', '2']

function lastSelected(cell: FrameCell): Sign | null {
  const ordered = SIGNS.filter((s) => cell.includes(s))
  return ordered.length ? ordered[ordered.length - 1] : null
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
  const aligned = alignWeightsToFrame(weights, frame)
  const ok = weightsOk(aligned, frame)
  const full =
    frame.reduce((n, c) => n * Math.max(c.length, 1), 1) || 1
  const preview = ok
    ? reduceFreely(frame, aligned, Math.min(targetRows, 2000), 7)
    : null

  const [draft, setDraft] = useState<Record<string, string>>({})
  const frameKey = frame.map((cell) => (cell ?? []).join('')).join('|')

  useEffect(() => {
    setDraft({})
  }, [frameKey])

  useEffect(() => {
    const same =
      weights.length === aligned.length &&
      aligned.every((row, i) =>
        SIGNS.every((s) => row[s] === (weights[i]?.[s] ?? 0)),
      )
    if (!same) onWeights(aligned)
    // Keep stored weights on the current frame, including load and seed updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameKey, weights])

  const shapeSummary = {
    spikes: frame.filter((c) => c.length === 1).length,
    half: frame.filter((c) => c.length === 2).length,
    full: frame.filter((c) => c.length >= 3).length,
  }

  function commit(mi: number, sign: Sign, raw: string) {
    const allowed = frame[mi] ?? []
    if (!allowed.includes(sign)) return
    const parsed = Number(String(raw).replace(',', '.'))
    if (!Number.isFinite(parsed)) return
    const next = aligned.map((row, i) =>
      i === mi ? setWeight(row, sign, parsed, allowed) : row,
    )
    onWeights(next)
    setDraft((prev) => {
      const copy = { ...prev }
      delete copy[`${mi}:${sign}`]
      return copy
    })
  }

  function patch(mi: number, sign: Sign, raw: string) {
    const allowed = frame[mi] ?? []
    if (!allowed.includes(sign)) return
    setDraft((prev) => ({ ...prev, [`${mi}:${sign}`]: raw }))
    if (raw.trim() === '') return
    const parsed = Number(String(raw).replace(',', '.'))
    if (!Number.isFinite(parsed)) return
    const next = aligned.map((row, i) =>
      i === mi ? setWeight(row, sign, parsed, allowed) : row,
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
        Ingen R/U-garanti. Fördelningen följer dina valda tecken (1/X/2 på
        kupongen). Bortvalda tecken är låsta på 0 %. Varje valt tecken på halv
        eller hel får minst 10 %. Default väger mot tippets ankare, H2H och
        form bland de tecken du faktiskt valt. Summa 100.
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
            onClick={() => {
              setDraft({})
              onWeights(
                alignWeightsToFrame(
                  weightsFromConviction(matches, frame, decisions),
                  frame,
                ),
              )
            }}
          >
            Från övertygelse (default)
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => {
              setDraft({})
              onWeights(alignWeightsToFrame(weightsFromOdds(matches, frame), frame))
            }}
          >
            Från odds
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => {
              setDraft({})
              onWeights(alignWeightsToFrame(weightsFromFrame(frame), frame))
            }}
          >
            Jämn delning
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => {
              setDraft({})
              onWeights(alignWeightsToFrame(weightsFromFolk(matches, frame), frame))
            }}
          >
            Från folket
          </button>
        </div>
        <p className="muted small">
          Default = övertygelse bland dina valda tecken. Odds, jämn delning och
          folkstreck är valfria frön och läggs också bara på valda tecken.
          Sista valda tecknet får resten. Halv går 10–90. Hel har minst 10 %
          per valt tecken, så ett tecken kan som mest få 80 %. Spik är 100 %.
        </p>
      </div>

      {!ok && (
        <p className="warn-banner">
          Varje match måste summera till 100 % på valda tecken (bortvalda = 0).
          Valda tecken på halv och hel har minst 10 %.
        </p>
      )}

      <ul className="weight-list">
        {matches.map((m, i) => {
          const cell = frame[i] ?? []
          const w = aligned[i] ?? { '1': 0, X: 0, '2': 0 }
          const sum = cell.reduce((a, s) => a + w[s], 0)
          const fav = decisions[i]?.favorite
          const last = lastSelected(cell)
          const bounds = weightInputBounds(cell)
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
                {SIGNS.map((s) => {
                  const on = cell.includes(s)
                  const isRest = on && cell.length > 1 && s === last
                  const key = `${i}:${s}`
                  const shown = !on
                    ? '0'
                    : !isRest && draft[key] != null
                      ? draft[key]
                      : String(w[s])
                  return (
                    <label
                      key={s}
                      className={`weight-sign${on ? '' : ' off'}${
                        on && s === fav ? ' fav' : ''
                      }${isRest ? ' rest' : ''}`}
                    >
                      <span className="sign-letter">{s}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        disabled={!on || isRest}
                        min={on ? bounds.min : 0}
                        max={on ? bounds.max : 0}
                        aria-label={
                          on
                            ? isRest
                              ? `${s} restprocent för valda tecken`
                              : `${s} procent, ${bounds.min}–${bounds.max}`
                            : `${s} ej valt, 0 procent`
                        }
                        value={shown}
                        onChange={(e) => patch(i, s, e.target.value)}
                        onBlur={(e) => {
                          if (!on || isRest) return
                          commit(i, s, e.target.value)
                        }}
                      />
                      <span className="pct-suffix">%</span>
                    </label>
                  )
                })}
              </div>
              <p className="muted small weight-hint">
                {cell.length <= 1
                  ? 'Spik: 100 % på det valda tecknet.'
                  : cell.length === 2
                    ? `Valda ${cell.join('')} delar 100 %, minst 10 % vardera (10–90). ${last} får resten. Övriga tecken är 0 %.`
                    : `Valda ${cell.join('')} delar 100 %, minst 10 % vardera och högst 80 % på ett tecken. ${last} får resten. Övriga tecken är 0 %.`}
              </p>
              <div className="weight-bars" aria-hidden>
                {SIGNS.map((s) => (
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
