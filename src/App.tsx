import { useEffect, useMemo, useState } from 'react'
import { CouponDock } from './components/CouponDock'
import { Landing } from './components/Landing'
import { MatchCard } from './components/MatchCard'
import { MemoryView } from './components/MemoryView'
import { ReducePanel } from './components/ReducePanel'
import { ShapeControls } from './components/ShapeControls'
import { StatsView } from './components/StatsView'
import { DRAWS, SEED_MEMORY } from './data/sample'
import { learnCalibration, learnFromFinishedDraw } from './lib/learn'
import { memoryForProduct, upsertMemory } from './lib/memory'
import { weightsFromConviction } from './lib/reduce'
import { applyShape, parseShape } from './lib/shape'
import {
  getCoupon,
  isOnboarded,
  loadDraft,
  loadMemory,
  loadOutcomes,
  recordOutcomes,
  saveCoupon,
  saveDraft,
  saveMemory,
  setOnboarded,
} from './lib/storage'
import { attachIntel } from './lib/fotmob'
import { fetchLatestDraw, fetchResultMemory } from './lib/svs'
import { buildFrame, rowCount, summarizeKinds } from './lib/tips'
import type { LearnReport } from './lib/learn'
import type {
  Draw,
  FrameCell,
  OutcomeStat,
  Product,
  Sign,
  TipDecision,
  WeightRow,
} from './lib/types'
import './App.css'

type View = 'landing' | 'tips' | 'memory' | 'stats' | 'reduce'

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
  const [loadError, setLoadError] = useState<string | null>(null)
  const [memory, setMemory] = useState(ensureMemory)
  const [outcomes, setOutcomes] = useState(loadOutcomes)
  const [expanded, setExpanded] = useState<number | null>(1)
  const [savedFlash, setSavedFlash] = useState(false)
  const [weights, setWeights] = useState<WeightRow[]>([])
  const [targetRows, setTargetRows] = useState(250)
  const [spikeText, setSpikeText] = useState('')
  const [halfText, setHalfText] = useState('')
  const [fullText, setFullText] = useState('')
  const [learnNotes, setLearnNotes] = useState<string[]>([])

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
    if (shapeParsed.shape) {
      return applyShape(draw.matches, usableMemory, shapeParsed.shape, bias)
    }
    return buildFrame(draw.matches, usableMemory, bias)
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
        const [euro, stryk, memE, memS] = await Promise.all([
          fetchLatestDraw('europatipset'),
          fetchLatestDraw('stryktipset'),
          fetchResultMemory('europatipset'),
          fetchResultMemory('stryktipset'),
        ])
        if (cancelled) return
        setDraws({ europatipset: euro, stryktipset: stryk })
        let merged = upsertMemory(
          upsertMemory(loadMemory(), [...memE, ...memS]),
          SEED_MEMORY,
        )
        saveMemory(merged)
        setMemory(merged)
        setLoadState('live')

        // Auto-learn facit from current draws when enough results exist
        const notes: string[] = []
        for (const d of [euro, stryk]) {
          const learned = learnFromFinishedDraw(d, merged)
          merged = learned.memory
          if (!learned.report.alreadyLearned && learned.report.memoryAdded > 0) {
            notes.push(learned.report.message)
            setOutcomes(learned.outcomes)
          }
        }
        setMemory(merged)
        if (notes.length) setLearnNotes(notes)

        // Enrich with FotMob injuries / form / H2H (public source; never invent)
        setIntelState('loading')
        try {
          const [euroI, strykI] = await Promise.all([
            attachIntel(euro.matches),
            attachIntel(stryk.matches),
          ])
          if (cancelled) return
          const euroD = { ...euro, matches: euroI }
          const strykD = { ...stryk, matches: strykI }
          setDraws({ europatipset: euroD, stryktipset: strykD })
          setIntelState('ready')

          // Re-learn after intel attach if draw already had facit (idempotent)
          let mem2 = loadMemory()
          for (const d of [euroD, strykD]) {
            const learned = learnFromFinishedDraw(d, mem2)
            mem2 = learned.memory
            if (!learned.report.alreadyLearned && learned.report.memoryAdded > 0) {
              notes.push(learned.report.message)
              setOutcomes(learned.outcomes)
            }
          }
          setMemory(mem2)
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
      intelState !== 'ready'

    const fr = useDraft
      ? draft!.frame
      : nextDecisions.map((d) => d.frame)
    setFrame(fr)
    setWeights(weightsFromConviction(draw.matches, fr, nextDecisions))
    const full = fr.reduce((n, c) => n * Math.max(c.length, 1), 1)
    setTargetRows(Math.min(250, full))
    setExpanded(1)
  }, [
    draw.product,
    draw.drawNumber,
    draw.matches.length,
    intelState,
    shapeParsed.shape,
    hedgeBias.preferHedge,
  ]) // eslint-disable-line react-hooks/exhaustive-deps

  const kinds = summarizeKinds(
    decisions.map((d, i) => {
      const cell = frame[i] ?? d.frame
      const len = cell.length
      return {
        ...d,
        frame: cell,
        kind:
          len === 1 ? 'spik' : len === 2 ? 'halvgardering' : 'helgardering',
      }
    }) as TipDecision[],
  )

  const rows = rowCount(frame)

  function start() {
    setOnboarded()
    setView('tips')
  }

  function applyProposal() {
    const bias = hedgeBias.preferHedge ? hedgeBias : null
    const nextDecisions = shapeParsed.shape
      ? applyShape(draw.matches, usableMemory, shapeParsed.shape, bias)
      : buildFrame(draw.matches, usableMemory, bias)
    const next = nextDecisions.map((d) => d.frame)
    setFrame(next)
    // Spelvikter AFTER tip frame — conviction (H2H/FotMob), not even/odds
    setWeights(weightsFromConviction(draw.matches, next, nextDecisions))
    saveDraft({
      product: draw.product,
      drawNumber: draw.drawNumber,
      frame: next,
    })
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
      const i = cell.indexOf(sign)
      if (i >= 0) {
        if (cell.length === 1) return prev
        cell.splice(i, 1)
      } else {
        cell.push(sign)
      }
      const order: Sign[] = ['1', 'X', '2']
      const sorted = order.filter((s) => cell.includes(s))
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
      setWeights(weightsFromConviction(draw.matches, next, nextDecisions))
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
      if (learned.report.outcomesRecorded) setOutcomes(learned.outcomes)
    }
    setMemory(mem)
    setLearnNotes(report.map((r) => r.message))
  }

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
        len === 1 ? 'spik' : len === 2 ? 'halvgardering' : 'helgardering'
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
        weights={weights}
        targetRows={targetRows}
        onWeights={setWeights}
        onTargetRows={setTargetRows}
        onClose={() => setView('tips')}
      />
    )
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
          <p className="eyebrow compact">Personlig tippare</p>
          <h1 className="brand-sm">Kupongbordet</h1>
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
      </div>

      <section className="draw-banner">
        <h2>{draw.label}</h2>
        <p>
          {draw.closeTime
            ? `Spelstopp ${new Date(draw.closeTime).toLocaleString('sv-SE', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}`
            : 'Spelstopp saknas'}
          {stateLabel ? ` · ${stateLabel}` : ''} · {usableMemory.length} i
          minnet
        </p>
        {loadState === 'live' ? (
          <p className="live-note">
            Live från Svenska Spel · omgång {draw.drawNumber}
            {draw.netSale
              ? ` · omsättning ${Number(
                  String(draw.netSale).replace(',', '.').replace(/\s/g, ''),
                ).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} kr`
              : ''}
            {intelState === 'loading'
              ? ' · hämtar FotMob-underlag…'
              : intelState === 'ready'
                ? ' · FotMob-underlag inläst'
                : intelState === 'error'
                  ? ' · FotMob ej tillgängligt'
                  : ''}
          </p>
        ) : loadState === 'loading' ? (
          <p className="sample-note">Hämtar aktuell omgång…</p>
        ) : (
          <p className="sample-note">
            Exempelomgång (seed)
            {loadError ? ` — ${loadError}` : ''} — ingen live-inlämning
          </p>
        )}
        <p className="sample-note">
          Odds och folkstreck visas som info — styr inte tipset. Tips bygger
          på H2H/minne och FotMob (skador/form), plus kupongform.
          {hedgeBias.preferHedge
            ? ' Facit säger: spikar har underpresterat — tipset garderar mer.'
            : ''}
        </p>
        {learnNotes.length > 0 && (
          <div className="learn-banner">
            {learnNotes.map((n) => (
              <p key={n}>{n}</p>
            ))}
            <button type="button" className="linkish" onClick={refreshLearn}>
              Uppdatera facit-inlärning
            </button>
          </div>
        )}
        {learnNotes.length === 0 && (
          <button type="button" className="linkish" onClick={refreshLearn}>
            Läs in facit → minne & statistik
          </button>
        )}
      </section>

      <ShapeControls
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

      <main className="match-list">
        {draw.matches.map((m, i) => (
          <MatchCard
            key={`${draw.product}-${draw.drawNumber}-${m.nr}`}
            match={m}
            decision={decisions[i]}
            frame={frame[i] ?? decisions[i]?.frame ?? ['1', 'X', '2']}
            expanded={expanded === m.nr}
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
        onApply={applyProposal}
        onSave={save}
        onOpenMemory={() => setView('memory')}
        onOpenStats={() => setView('stats')}
        onOpenReduce={() => setView('reduce')}
      />
    </div>
  )
}
