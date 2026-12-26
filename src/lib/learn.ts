import { roundFromDraw, upsertMemory, upsertRounds } from './memory'
import {
  getCoupon,
  loadLearnedDraws,
  loadOutcomes,
  loadRounds,
  markDrawLearned,
  recordOutcomes,
  saveCoupon,
  saveMemory,
  saveRounds,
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

function isFinalSign(result: string | undefined): result is Sign {
  return result === '1' || result === 'X' || result === '2'
}

/** Coupon stats wait until every match has a sign, or the round is finalized. */
export function isRoundReadyToLearn(draw: Draw): boolean {
  const n = finishedCount(draw)
  if (!draw.matches.length) return false
  if (n === draw.matches.length) return true
  return draw.drawState === 'Finalized' && n >= 10
}

function memoryRowsFromDraw(draw: Draw): MemoryMatch[] {
  const ymd = ymdFromDraw(draw)
  return draw.matches
    .filter((m) => isFinalSign(m.result))
    .map((m) => ({
      id: `${draw.product}-${draw.drawNumber}-${m.nr}`,
      product: draw.product,
      drawNumber: draw.drawNumber,
      ymd,
      home: m.home,
      away: m.away,
      folkSign: null,
      folkPct: {},
      result: m.result as Sign,
      score: m.score,
    }))
}

/**
 * Persist every finished match (sign + score) as soon as it exists.
 * Safe to call repeatedly; later matches on the same round are added.
 */
export function persistFinishedDraw(
  draw: Draw,
  currentMemory: MemoryMatch[],
): { memory: MemoryMatch[]; added: number } {
  const memRows = memoryRowsFromDraw(draw)
  const before = new Map(currentMemory.map((r) => [r.id, r]))
  let added = 0
  for (const row of memRows) {
    const prev = before.get(row.id)
    if (!prev || prev.result !== row.result || prev.score !== row.score) added += 1
  }
  const memory = memRows.length ? upsertMemory(currentMemory, memRows) : currentMemory
  if (memRows.length) saveMemory(memory)

  saveRounds(upsertRounds(loadRounds(), [roundFromDraw(draw)]))
  return { memory, added }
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

  // Always write finished signs/scores, even if coupon stats already ran
  // or the last match (e.g. late kickoff) is still open.
  const persisted = persistFinishedDraw(draw, currentMemory)
  const memory = persisted.memory
  const memRows = memoryRowsFromDraw(draw)

  if (learned.includes(key)) {
    return {
      memory,
      outcomes: loadOutcomes(),
      report: {
        product,
        drawNumber,
        memoryAdded: persisted.added,
        outcomesRecorded: 0,
        hits: 0,
        total: 0,
        alreadyLearned: true,
        message:
          persisted.added > 0
            ? `Uppdaterade facit för omgång ${drawNumber}: ${memRows.length} matcher i minnet.`
            : `Omgång ${drawNumber} redan inlärd.`,
      },
    }
  }

  if (!isRoundReadyToLearn(draw)) {
    return {
      memory,
      outcomes: loadOutcomes(),
      report: {
        product,
        drawNumber,
        memoryAdded: persisted.added,
        outcomesRecorded: 0,
        hits: 0,
        total: 0,
        alreadyLearned: false,
        message: `Sparade ${memRows.length} färdiga matcher. Väntar på mer facit (${finishedCount(draw)}/${draw.matches.length || 13}).`,
      },
    }
  }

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
