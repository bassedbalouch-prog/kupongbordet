import { upsertMemory } from './memory'
import {
  getCoupon,
  loadLearnedDraws,
  loadOutcomes,
  markDrawLearned,
  recordOutcomes,
  saveCoupon,
  saveMemory,
} from './storage'
import type {
  Draw,
  FrameCell,
  MemoryMatch,
  OutcomeStat,
  Product,
  Sign,
  TipDecision,
} from './types'

export type LearnReport = {
  product: Product
  drawNumber: string
  memoryAdded: number
  outcomesRecorded: number
  hits: number
  total: number
  alreadyLearned: boolean
  message: string
}

function ymdFromDraw(draw: Draw): string {
  return (draw.closeTime || '').slice(0, 10) || new Date().toISOString().slice(0, 10)
}

function kindFromCell(cell: FrameCell): TipDecision['kind'] {
  const len = cell.length
  if (len === 1 && (cell[0] === '1' || cell[0] === '2')) return 'spik'
  if (len === 1) return 'halvgardering' // sole X is never spik
  return len === 2 ? 'halvgardering' : 'helgardering'
}

/** How many matches have a final 1/X/2 result. */
export function finishedCount(draw: Draw): number {
  return draw.matches.filter((m) => m.result === '1' || m.result === 'X' || m.result === '2')
    .length
}

export function isRoundReadyToLearn(draw: Draw): boolean {
  const n = finishedCount(draw)
  // Learn when most of the coupon is decided (Closed/Finalized or ≥10 results)
  if (draw.drawState === 'Finalized' && n >= 10) return true
  if (draw.drawState === 'Closed' && n >= 10) return true
  return n >= 12
}

/**
 * Persist finished matches into memory + compare against saved coupon → stats.
 * Idempotent per product:drawNumber via kb2:learned.
 */
export function learnFromFinishedDraw(
  draw: Draw,
  currentMemory: MemoryMatch[],
): { memory: MemoryMatch[]; outcomes: OutcomeStat[]; report: LearnReport } {
  const product = draw.product
  const drawNumber = draw.drawNumber
  const learned = loadLearnedDraws()
  const key = `${product}:${drawNumber}`

  if (learned.includes(key)) {
    return {
      memory: currentMemory,
      outcomes: loadOutcomes(),
      report: {
        product,
        drawNumber,
        memoryAdded: 0,
        outcomesRecorded: 0,
        hits: 0,
        total: 0,
        alreadyLearned: true,
        message: `Omgång ${drawNumber} redan inlärd.`,
      },
    }
  }

  if (!isRoundReadyToLearn(draw)) {
    return {
      memory: currentMemory,
      outcomes: loadOutcomes(),
      report: {
        product,
        drawNumber,
        memoryAdded: 0,
        outcomesRecorded: 0,
        hits: 0,
        total: 0,
        alreadyLearned: false,
        message: `Väntar på mer facit (${finishedCount(draw)}/13).`,
      },
    }
  }

  const ymd = ymdFromDraw(draw)
  const memRows: MemoryMatch[] = draw.matches
    .filter((m) => m.result === '1' || m.result === 'X' || m.result === '2')
    .map((m) => ({
      id: `${product}-${drawNumber}-${m.nr}`,
      product,
      drawNumber,
      ymd,
      home: m.home,
      away: m.away,
      folkSign: null,
      folkPct: {},
      result: m.result as Sign,
      score: m.score,
    }))

  const memory = upsertMemory(currentMemory, memRows)
  saveMemory(memory)

  const coupon = getCoupon(product, drawNumber)
  const tippedFrame: FrameCell[] | null = coupon?.frame?.length
    ? coupon.frame
    : null

  let outcomesRecorded = 0
  let hits = 0
  const stats: OutcomeStat[] = []

  if (tippedFrame && tippedFrame.length === draw.matches.length) {
    for (let i = 0; i < draw.matches.length; i++) {
      const m = draw.matches[i]
      if (m.result !== '1' && m.result !== 'X' && m.result !== '2') continue
      const tipped = tippedFrame[i] ?? ['1']
      const hit = tipped.includes(m.result)
      if (hit) hits += 1
      stats.push({
        product,
        drawNumber,
        matchNr: m.nr,
        home: m.home,
        away: m.away,
        tipped,
        kind: kindFromCell(tipped),
        result: m.result,
        hit,
        recordedAt: new Date().toISOString(),
        source: 'auto',
      })
    }
    if (stats.length) {
      recordOutcomes(stats)
      outcomesRecorded = stats.length
      saveCoupon({
        ...coupon!,
        results: draw.matches.map((m) => m.result ?? null),
        scores: draw.matches.map((m) => m.score ?? null),
      })
    }
  }

  markDrawLearned(key)

  const pct = outcomesRecorded
    ? Math.round((hits / outcomesRecorded) * 100)
    : null

  return {
    memory,
    outcomes: loadOutcomes(),
    report: {
      product,
      drawNumber,
      memoryAdded: memRows.length,
      outcomesRecorded,
      hits,
      total: outcomesRecorded,
      alreadyLearned: false,
      message: tippedFrame
        ? `Lärde omgång ${drawNumber}: ${memRows.length} matcher i minnet` +
          (pct != null
            ? `, tippträff ${hits}/${outcomesRecorded} (${pct} %).`
            : '.')
        : `Lärde omgång ${drawNumber}: ${memRows.length} matcher i minnet (ingen sparad kupong att jämföra).`,
    },
  }
}

/**
 * Build a light calibration map: how often tipped sign sets hit by kind.
 * Used only as a soft hedge bias — never invents odds.
 */
export function learnCalibration(outcomes: OutcomeStat[]): {
  spikeHitRate: number | null
  halfHitRate: number | null
  fullHitRate: number | null
  preferHedge: boolean
} {
  const by = {
    spik: { n: 0, hits: 0 },
    halvgardering: { n: 0, hits: 0 },
    helgardering: { n: 0, hits: 0 },
  }
  for (const o of outcomes) {
    if (o.source === 'demo') continue
    by[o.kind].n += 1
    if (o.hit) by[o.kind].hits += 1
  }
  const rate = (k: keyof typeof by) =>
    by[k].n >= 8 ? by[k].hits / by[k].n : null
  const spikeHitRate = rate('spik')
  const halfHitRate = rate('halvgardering')
  const fullHitRate = rate('helgardering')
  // If spikes underperform halves, tip engine should prefer hedges
  const preferHedge =
    spikeHitRate != null && halfHitRate != null && spikeHitRate < halfHitRate - 0.08
  return { spikeHitRate, halfHitRate, fullHitRate, preferHedge }
}
