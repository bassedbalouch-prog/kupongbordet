import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertStrip } from './components/AlertStrip'
import { CouponDock } from './components/CouponDock'
import { DagensView } from './components/DagensView'
import { Landing } from './components/Landing'
import { MatchCard } from './components/MatchCard'
import { MemoryView } from './components/MemoryView'
import { ReducePanel } from './components/ReducePanel'
import { ShapeControls } from './components/ShapeControls'
import { StatsView } from './components/StatsView'
import { DRAWS, SEED_MEMORY } from './data/sample'
import { buildAlerts } from './lib/alerts'
import { learnCalibration, learnFromFinishedDraw } from './lib/learn'
import {
  memoryForProduct,
  roundFromDraw,
  roundsFromMemory,
  upsertMemory,
  upsertRounds,
} from './lib/memory'
import { alignWeightsToFrame, weightsFromConviction } from './lib/reduce'
import { applyShape, parseShape } from './lib/shape'
import { tipRiskScore } from './lib/tips'
import {
  getCoupon,
  isOnboarded,
  loadDraft,
  loadHistoryCoverage,
  loadMemory,
  loadOutcomes,
  loadRounds,
  recordOutcomes,
  saveCoupon,
  saveDraft,
  saveHistoryCoverage,
  saveMemory,
  saveRounds,
  setOnboarded,
} from './lib/storage'
import type { HistoryCoverage } from './lib/storage'
import { attachIntel } from './lib/fotmob'
import { attachEuroTips, fetchEuroTips } from './lib/euroTips'
import type { EuroTipsPayload } from './lib/euroTips'
import { fetchLatestDraw, fetchReviewMemory } from './lib/svs'
import {
  buildFrame,
  rowCount,
  sanitizeDecisionsNoSpikX,
  sanitizeFrameNoSpikX,
  summarizeKinds,
} from './lib/tips'
import type { LearnReport } from './lib/learn'
import type {
  Draw,
  FrameCell,
  OutcomeStat,
  Product,
  SavedRound,
  Sign,
  TipDecision,
  WeightRow,
} from './lib/types'
import './App.css'

type View = 'landing' | 'tips' | 'memory' | 'stats' | 'reduce' | 'dagens'

function ensureMemory(): ReturnType<typeof loadMemory> {
  const existing = loadMemory()
  if (existing.length >= 20) return existing
  const merged = upsertMemory(existing, SEED_MEMORY)
  saveMemory(merged)
  return merged
}

export default function App() {
  const [view, setView] = useState<View>(() =>
    isOnboarded() ? 'tips' : 'landing',
  )
  const [product, setProduct] = useState<Product>('europatipset')
  const [draws, setDraws] = useState<Partial<Record<Product, Draw>>>({})
  const [loadState, setLoadState] = useState<'loading' | 'live' | 'sample'>(
    'loading',
  )
  const [intelState, setIntelState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle')
  const [euroTips, setEuroTips] = useState<EuroTipsPayload | null>(null)
  const euroTipsRef = useRef<EuroTipsPayload | null>(null)
  const strykTipsRef = useRef<EuroTipsPayload | null>(null)
  const [euroTipsState, setEuroTipsState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle')
  const [, setLoadError] = useState<string | null>(null)
  const [memory, setMemory] = useState(ensureMemory)
  const [rounds, setRounds] = useState<SavedRound[]>(() =>
    upsertRounds(loadRounds(), roundsFromMemory(loadMemory())),
  )
  const [coverage, setCoverage] = useState<HistoryCoverage>(() =>
    loadHistoryCoverage(),
  )
  const [outcomes, setOutcomes] = useState(loadOutcomes)
  const [expanded, setExpanded] = useState<number | null>(1)
  const [savedFlash, setSavedFlash] = useState(false)
  const [weights, setWeights] = useState<WeightRow[]>([])
  const [targetRows, setTargetRows] = useState(250)
  const [spikeText, setSpikeText] = useState('')
  const [halfText, setHalfText] = useState('')
  const [fullText, setFullText] = useState('')
  const [learnNotes, setLearnNotes] = useState<string[]>([])
  const [shapeOpen, setShapeOpen] = useState(false)
  const [autopilotFlash, setAutopilotFlash] = useState<string | null>(null)
  const [autopilotBusy, setAutopilotBusy] = useState(false)
  const [runAutopilotOnReady, setRunAutopilotOnReady] = useState(false)

  const draw: Draw =
    draws[product] ?? DRAWS.find((d) => d.product === product)!

  const usableMemory = useMemo(
    () => memoryForProduct(memory, draw.product, draw.drawNumber),
    [memory, draw.product, draw.drawNumber],
  )

  const hedgeBias = useMemo(() => learnCalibration(outcomes), [outcomes])

  const shapeParsed = useMemo(
    () => parseShape(spikeText, halfText, fullText),
    [spikeText, halfText, fullText],
  )

  const decisions = useMemo(() => {
    const bias = hedgeBias.preferHedge ? hedgeBias : null
    const raw = shapeParsed.shape
      ? applyShape(draw.matches, usableMemory, shapeParsed.shape, bias)
      : buildFrame(draw.matches, usableMemory, bias)
    return sanitizeDecisionsNoSpikX(raw)
  }, [draw, usableMemory, shapeParsed.shape, hedgeBias])

  const [frame, setFrame] = useState<FrameCell[]>(() =>
    decisions.map((d) => d.frame),
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoadState('loading')
      setLoadError(null)
      try {
        const [euro, stryk, revE, revS] = await Promise.all([
          fetchLatestDraw('europatipset'),
          fetchLatestDraw('stryktipset'),
          fetchReviewMemory('europatipset'),
          fetchReviewMemory('stryktipset'),
        ])
        if (cancelled) return
        setDraws({ europatipset: euro, stryktipset: stryk })
        let merged = upsertMemory(
          upsertMemory(loadMemory(), [...revE.rows, ...revS.rows]),
          SEED_MEMORY,
        )
        saveMemory(merged)
        setMemory(merged)
        const nextRounds = upsertRounds(
          upsertRounds(loadRounds(), roundsFromMemory(merged)),
          [
            ...revE.rounds,
            ...revS.rounds,
            roundFromDraw(euro),
            roundFromDraw(stryk),
          ],
        )
        saveRounds(nextRounds)
        setRounds(nextRounds)
        const nextCoverage: HistoryCoverage = {
          missing: [...revE.missing, ...revS.missing],
          oldest: {
            europatipset: revE.oldestYmd,
            stryktipset: revS.oldestYmd,
          },
          newest: {
            europatipset: revE.newestYmd,
            stryktipset: revS.newestYmd,
          },
        }
        saveHistoryCoverage(nextCoverage)
        setCoverage(nextCoverage)
        setLoadState('live')

        // Start reading Swedish signs as soon as the open coupon is known.
        // The card can already show form and injuries while this is still running.
        for (const current of [euro, stryk]) {
          if (!current.matches.length) continue
          fetchEuroTips(current)
            .then((payload) => {
              if (cancelled) return
              if (current.product === 'europatipset') euroTipsRef.current = payload
              else strykTipsRef.current = payload
              setDraws((prev) => {
                const live = prev[current.product] ?? current
                return {
                  ...prev,
                  [current.product]: {
                    ...live,
                    matches: attachEuroTips(live.matches, payload),
                  },
                }
              })
              if (current.product === product) {
                setEuroTips(payload)
                setEuroTipsState('ready')
              }
            })
            .catch(() => {
              if (!cancelled && current.product === product) setEuroTipsState('error')
            })
        }
        setEuroTipsState('loading')

        // Auto-learn facit from current draws when enough results exist
        const notes: string[] = []
        for (const d of [euro, stryk]) {
          const learned = learnFromFinishedDraw(d, merged)
          merged = learned.memory
          if (learned.report.memoryAdded > 0) {
            notes.push(learned.report.message)
            setOutcomes(learned.outcomes)
          }
        }
        setMemory(merged)
        setRounds(loadRounds())
        if (notes.length) setLearnNotes(notes)

        // Enrich LiveScore-first; FotMob only for gaps (public sources; never invent)
        setIntelState('loading')
        try {
          const [euroI, strykI] = await Promise.all([
            attachIntel(euro.matches),
            attachIntel(stryk.matches),
          ])
          if (cancelled) return
          const euroD = {
            ...euro,
            matches: attachEuroTips(euroI, euroTipsRef.current),
          }
          const strykD = {
            ...stryk,
            matches: attachEuroTips(strykI, strykTipsRef.current),
          }
          setDraws({ europatipset: euroD, stryktipset: strykD })
          setIntelState('ready')

          // Re-learn after intel attach if draw already had facit (idempotent)
          let mem2 = loadMemory()
          for (const d of [euroD, strykD]) {
            const learned = learnFromFinishedDraw(d, mem2)
            mem2 = learned.memory
            if (learned.report.memoryAdded > 0) {
              notes.push(learned.report.message)
              setOutcomes(learned.outcomes)
            }
          }
          setMemory(mem2)
          setRounds(loadRounds())
          if (notes.length) setLearnNotes(notes)
        } catch {
          if (!cancelled) setIntelState('error')
        }
      } catch (err) {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : String(err))
        setDraws({
          europatipset: DRAWS.find((d) => d.product === 'europatipset'),
          stryktipset: DRAWS.find((d) => d.product === 'stryktipset'),
        })
        setLoadState('sample')
        setIntelState('idle')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Re-read Swedish signs when either coupon is opened.
  useEffect(() => {
    if (view !== 'tips') return
    if (product !== 'europatipset' && product !== 'stryktipset') return
    const currentDraw = draws[product]
    if (!currentDraw?.matches.length || loadState !== 'live') return
    let cancelled = false
    setEuroTipsState('loading')
    const run = (attempt: number) => {
      fetchEuroTips(currentDraw)
        .then((payload) => {
          if (cancelled) return
          if (product === 'europatipset') euroTipsRef.current = payload
          else strykTipsRef.current = payload
          setEuroTips(payload)
          setDraws((prev) => {
            const current = prev[product]
            if (!current) return prev
            return {
              ...prev,
              [product]: {
                ...current,
                matches: attachEuroTips(current.matches, payload),
              },
            }
          })
          setEuroTipsState('ready')
        })
        .catch(() => {
          if (cancelled) return
          if (attempt < 2) {
            run(attempt + 1)
            return
          }
          setEuroTipsState('error')
        })
    }
    run(1)
    return () => {
      cancelled = true
    }
  }, [view, product, draws.europatipset?.drawNumber, draws.stryktipset?.drawNumber, loadState])

  // Rebuild frame when draw identity, intel, or shape counts change
  useEffect(() => {
    if (!draw.matches.length) return
    const bias = hedgeBias.preferHedge ? hedgeBias : null
    const nextDecisions = shapeParsed.shape
      ? applyShape(draw.matches, usableMemory, shapeParsed.shape, bias)
      : buildFrame(draw.matches, usableMemory, bias)

    const draft = loadDraft()
    const useDraft =
      !shapeParsed.shape &&
      draft &&
      draft.product === draw.product &&
      draft.drawNumber === draw.drawNumber &&
      draft.frame.length === draw.matches.length &&
      (intelState !== 'ready' ||
        (euroTipsState !== 'ready' && euroTipsState !== 'error'))

    const raw = useDraft
      ? draft!.frame
      : nextDecisions.map((d) => d.frame)
    const fr = sanitizeFrameNoSpikX(
      raw,
      nextDecisions.map((d) => d.favorite),
    )
    setFrame(fr)
    setWeights(
      alignWeightsToFrame(
        weightsFromConviction(draw.matches, fr, nextDecisions),
        fr,
      ),
    )
    const full = fr.reduce((n, c) => n * Math.max(c.length, 1), 1)
    setTargetRows(Math.min(250, full))
    setExpanded(1)
  }, [
    draw.product,
    draw.drawNumber,
    draw.matches.length,
    intelState,
    euroTipsState,
    shapeParsed.shape,
    hedgeBias.preferHedge,
  ]) // eslint-disable-line react-hooks/exhaustive-deps

  const kinds = summarizeKinds(
    decisions.map((d, i) => {
      const cell = frame[i] ?? d.frame
      const len = cell.length
      // Sole X is never a spik — treat as half until sanitized
      const kind =
        len === 1 && (cell[0] === '1' || cell[0] === '2')
          ? ('spik' as const)
          : len === 1 && cell[0] === 'X'
            ? ('halvgardering' as const)
            : len === 2
              ? ('halvgardering' as const)
              : ('helgardering' as const)
      return {
        ...d,
        frame: cell,
        kind,
      }
    }) as TipDecision[],
  )

  const rows = rowCount(frame)

  function start() {
    setOnboarded()
    setView('tips')
    setRunAutopilotOnReady(true)
  }

  function applyProposal() {
    const bias = hedgeBias.preferHedge ? hedgeBias : null
    const nextDecisions = sanitizeDecisionsNoSpikX(
      shapeParsed.shape
        ? applyShape(draw.matches, usableMemory, shapeParsed.shape, bias)
        : buildFrame(draw.matches, usableMemory, bias),
    )
    const next = sanitizeFrameNoSpikX(
      nextDecisions.map((d) => d.frame),
      nextDecisions.map((d) => d.favorite),
    )
    setFrame(next)
    setWeights(
      alignWeightsToFrame(
        weightsFromConviction(draw.matches, next, nextDecisions),
        next,
      ),
    )
    saveDraft({
      product: draw.product,
      drawNumber: draw.drawNumber,
      frame: next,
    })
  }

  /** One-tap: clear form → natural tips → conviction weights → draft. */
  function runAutopilot() {
    if (
      loadState === 'loading' ||
      intelState === 'loading' ||
      euroTipsState === 'loading'
    ) {
      setAutopilotFlash('Väntar på underlag…')
      setRunAutopilotOnReady(true)
      return
    }
    setAutopilotBusy(true)
    setSpikeText('')
    setHalfText('')
    setFullText('')
    const bias = hedgeBias.preferHedge ? hedgeBias : null
    const nextDecisions = sanitizeDecisionsNoSpikX(
      buildFrame(draw.matches, usableMemory, bias),
    )
    const next = sanitizeFrameNoSpikX(
      nextDecisions.map((d) => d.frame),
      nextDecisions.map((d) => d.favorite),
    )
    setFrame(next)
    const w = alignWeightsToFrame(
      weightsFromConviction(draw.matches, next, nextDecisions),
      next,
    )
    setWeights(w)
    const full = next.reduce((n, c) => n * Math.max(c.length, 1), 1)
    const target = Math.min(250, Math.max(48, Math.floor(full * 0.08)))
    setTargetRows(target)
    saveDraft({
      product: draw.product,
      drawNumber: draw.drawNumber,
      frame: next,
    })
    const summary = summarizeKinds(nextDecisions)
    // Expand riskiest interesting match
    let bestIdx = 0
    let bestRisk = -1
    nextDecisions.forEach((d, i) => {
      const r = tipRiskScore(d, draw.matches[i])
      if (r > bestRisk) {
        bestRisk = r
        bestIdx = i
      }
    })
    setExpanded(draw.matches[bestIdx]?.nr ?? 1)
    setAutopilotFlash(
      `Kupong byggd: ${summary.spikar} spik · ${summary.halv} halv · ${summary.hel} hel · övertygelsevikter · ${target} rader`,
    )
    setAutopilotBusy(false)
    setRunAutopilotOnReady(false)
    window.setTimeout(() => setAutopilotFlash(null), 5000)
  }

  function applyShapeForm() {
    if (!shapeParsed.shape || shapeParsed.error) return
    applyProposal()
  }

  function clearShapeForm() {
    setSpikeText('')
    setHalfText('')
    setFullText('')
  }

  function toggleSign(matchIdx: number, sign: Sign) {
    setFrame((prev) => {
      const cell = [...(prev[matchIdx] ?? [])]
      const isSpik = cell.length === 1 && (cell[0] === '1' || cell[0] === '2')
      // Spik: only 1 or 2 — block selecting X while locked as spik
      if (isSpik && sign === 'X') return prev
      const i = cell.indexOf(sign)
      if (i >= 0) {
        if (cell.length === 1) return prev
        cell.splice(i, 1)
      } else {
        cell.push(sign)
      }
      const order: Sign[] = ['1', 'X', '2']
      const sorted = order.filter((s) => cell.includes(s))
      // Never leave sole X (would show as Spik X)
      if (sorted.length === 1 && sorted[0] === 'X') return prev
      const next = prev.map((c, idx) => (idx === matchIdx ? sorted : c))
      saveDraft({
        product: draw.product,
        drawNumber: draw.drawNumber,
        frame: next,
      })
      const bias = hedgeBias.preferHedge ? hedgeBias : null
      const nextDecisions = shapeParsed.shape
        ? applyShape(draw.matches, usableMemory, shapeParsed.shape, bias)
        : buildFrame(draw.matches, usableMemory, bias)
      setWeights(
        alignWeightsToFrame(
          weightsFromConviction(draw.matches, next, nextDecisions),
          next,
        ),
      )
      return next
    })
  }

  function refreshLearn() {
    const report: LearnReport[] = []
    let mem = memory
    for (const p of ['europatipset', 'stryktipset'] as Product[]) {
      const d = draws[p]
      if (!d) continue
      const learned = learnFromFinishedDraw(d, mem)
      mem = learned.memory
      report.push(learned.report)
      if (learned.report.outcomesRecorded || learned.report.memoryAdded) {
        setOutcomes(learned.outcomes)
      }
    }
    setMemory(mem)
    const synced = upsertRounds(loadRounds(), [
      ...(['europatipset', 'stryktipset'] as Product[])
        .map((p) => draws[p])
        .filter((d): d is Draw => !!d)
        .map(roundFromDraw),
      ...roundsFromMemory(mem),
    ])
    saveRounds(synced)
    setRounds(synced)
    setLearnNotes(report.map((r) => r.message))
    setAutopilotFlash(report.map((r) => r.message).join(' · '))
    window.setTimeout(() => setAutopilotFlash(null), 5000)
  }

  // Autopilot after landing CTA once live+intel ready
  useEffect(() => {
    if (!runAutopilotOnReady) return
    if (loadState === 'loading' || intelState === 'loading') return
    if (euroTipsState === 'loading') return
    if (!draw.matches.length) return
    runAutopilot()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    runAutopilotOnReady,
    loadState,
    intelState,
    euroTipsState,
    draw.product,
    draw.drawNumber,
  ])

  const alerts = useMemo(
    () =>
      buildAlerts({
        draw,
        product,
        intelState,
        loadState,
      }),
    [draw, product, intelState, loadState],
  )

  function save() {
    saveCoupon({
      product: draw.product,
      drawNumber: draw.drawNumber,
      frame,
      locked: true,
      savedAt: new Date().toISOString(),
    })
    setSavedFlash(true)
    window.setTimeout(() => setSavedFlash(false), 2000)
  }

  function demoFillOutcomes() {
    const coupon = getCoupon(draw.product, draw.drawNumber)
    const usedFrame = coupon?.frame ?? frame
    const demoResults: Sign[] = draw.matches.map((m, i) => {
      if (m.result) return m.result
      if (m.home.includes('Arsenal') && m.away.includes('City')) return '2'
      const cycle: Sign[] = ['1', 'X', '2']
      return cycle[i % 3]
    })

    const stats: OutcomeStat[] = draw.matches.map((m, i) => {
      const tipped = usedFrame[i] ?? ['1']
      const result = demoResults[i]
      const len = tipped.length
      const kind =
        len === 1 && (tipped[0] === '1' || tipped[0] === '2')
          ? 'spik'
          : len === 2 || (len === 1 && tipped[0] === 'X')
            ? 'halvgardering'
            : 'helgardering'
      return {
        product: draw.product,
        drawNumber: draw.drawNumber,
        matchNr: m.nr,
        home: m.home,
        away: m.away,
        tipped,
        kind,
        result,
        hit: tipped.includes(result),
        recordedAt: new Date().toISOString(),
        source: 'demo',
      }
    })

    const rowsMem = draw.matches.map((m, i) => ({
      id: `${draw.product}-${draw.drawNumber}-${m.nr}`,
      product: draw.product,
      drawNumber: draw.drawNumber,
      ymd: (draw.closeTime || '').slice(0, 10) || '2026-12-06',
      home: m.home,
      away: m.away,
      folkSign: (Object.entries(m.folkPct).sort(
        (a, b) => b[1] - a[1],
      )[0]?.[0] ?? '1') as Sign,
      folkPct: m.folkPct,
      result: demoResults[i],
      score:
        m.score ??
        (demoResults[i] === 'X'
          ? '1–1'
          : demoResults[i] === '1'
            ? '2–0'
            : '0–2'),
    }))
    const merged = upsertMemory(memory, rowsMem)
    saveMemory(merged)
    setMemory(merged)
    recordOutcomes(stats)
    setOutcomes(loadOutcomes())
    saveCoupon({
      product: draw.product,
      drawNumber: draw.drawNumber,
      frame: usedFrame,
      locked: true,
      savedAt: new Date().toISOString(),
      results: demoResults,
    })
  }

  const influenced = decisions
    .map((d, i) => ({
      nr: draw.matches[i]?.nr ?? i + 1,
      home: draw.matches[i]?.home ?? '',
      away: draw.matches[i]?.away ?? '',
      decision: d,
    }))
    .filter(
      (x) =>
        x.decision.memoryInfluence === 'broke_spike' ||
        x.decision.memoryInfluence === 'confirmed',
    )

  if (view === 'landing') {
    return <Landing memoryCount={memory.length} onStart={start} />
  }

  if (view === 'memory') {
    return (
      <MemoryView
        memory={memory}
        rounds={rounds}
        coverage={coverage}
        influenced={influenced}
        onBack={() => setView('tips')}
      />
    )
  }

  if (view === 'stats') {
    return (
      <StatsView
        outcomes={outcomes}
        onBack={() => setView('tips')}
        onDemoFill={demoFillOutcomes}
      />
    )
  }

  if (view === 'reduce') {
    return (
      <ReducePanel
        matches={draw.matches}
        frame={frame}
        decisions={decisions}
        weights={alignWeightsToFrame(weights, frame)}
        targetRows={targetRows}
        onWeights={setWeights}
        onTargetRows={setTargetRows}
        onClose={() => setView('tips')}
      />
    )
  }

  if (view === 'dagens') {
    return <DagensView onBack={() => setView('tips')} />
  }

  const stateLabel =
    draw.drawState === 'Open'
      ? 'öppen'
      : draw.drawState === 'Closed'
        ? 'stängd'
        : draw.drawState === 'Finalized'
          ? 'färdig'
          : loadState === 'loading'
            ? 'hämtar…'
            : ''

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1 className="brand-sm">Kupongbordet</h1>
          <p className="eyebrow compact">
            {draw.label}
            {stateLabel ? ` · ${stateLabel}` : ''}
            {draw.closeTime
              ? ` · stopp ${new Date(draw.closeTime).toLocaleString('sv-SE', {
                  weekday: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
          </p>
        </div>
        <p className="top-disclaimer">18+</p>
      </header>

      <div className="product-switch" role="tablist">
        {(['europatipset', 'stryktipset'] as Product[]).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={product === p}
            className={product === p ? 'on' : ''}
            onClick={() => setProduct(p)}
          >
            {p === 'stryktipset' ? 'Stryktipset' : 'Europatipset'}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          aria-selected={false}
          className="tab-dagens"
          onClick={() => setView('dagens')}
        >
          Dagens matcher
        </button>
      </div>

      <AlertStrip
        alerts={alerts}
        onLearn={refreshLearn}
        onAutopilot={runAutopilot}
      />

      {learnNotes.length > 0 && (
        <p className="learn-inline muted small">{learnNotes[0]}</p>
      )}

      <ShapeControls
        open={shapeOpen}
        onToggle={() => setShapeOpen((o) => !o)}
        spikeText={spikeText}
        halfText={halfText}
        fullText={fullText}
        error={shapeParsed.error}
        active={shapeParsed.shape}
        onSpike={setSpikeText}
        onHalf={setHalfText}
        onFull={setFullText}
        onApply={applyShapeForm}
        onClear={clearShapeForm}
      />

      {(product === 'europatipset' || product === 'stryktipset') && (
        <p className="euro-tips-banner">
          {euroTipsState === 'loading'
            ? 'Läser svenska tipssidor för den öppna omgången…'
            : euroTipsState === 'error'
              ? 'Svenska tipssidor kunde inte läsas. Tipset går på appens analys.'
              : euroTips
                ? `Svenska tips lästa ${new Date(euroTips.fetchedAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}: ${euroTips.sourcesRead.length} källor. ${euroTips.sourcesRead.map((s) => s.name).join(', ') || 'inga'}.`
                : 'Svenska tips läses när kupongen öppnas.'}
        </p>
      )}

      <main className="match-list">
        {draw.matches.map((m, i) => (
          <MatchCard
            key={`${draw.product}-${draw.drawNumber}-${m.nr}`}
            match={m}
            decision={decisions[i]}
            frame={frame[i] ?? decisions[i]?.frame ?? ['1', 'X', '2']}
            expanded={expanded === m.nr}
            tipsPending={euroTipsState === 'loading' || euroTipsState === 'idle'}
            tipsError={euroTipsState === 'error'}
            onToggle={() =>
              setExpanded((cur) => (cur === m.nr ? null : m.nr))
            }
            onToggleSign={(s) => toggleSign(i, s)}
          />
        ))}
      </main>

      <CouponDock
        spikar={kinds.spikar}
        halv={kinds.halv}
        hel={kinds.hel}
        rows={rows}
        memoryHits={kinds.memoryHits}
        saved={savedFlash || !!getCoupon(draw.product, draw.drawNumber)}
        autopilotBusy={autopilotBusy}
        autopilotFlash={autopilotFlash}
        onAutopilot={runAutopilot}
        onSave={save}
        onOpenMemory={() => setView('memory')}
        onOpenStats={() => setView('stats')}
        onOpenReduce={() => setView('reduce')}
        onOpenDagens={() => setView('dagens')}
      />
    </div>
  )
}
