import {
  decideTip,
  forbidTwelve,
  sanitizeDecisionNoSpikX,
  sanitizeDecisionsNoSpikX,
  sortFrame,
  spikSignFromFavorite,
  tipRiskScore,
} from './tips'
import type { HedgeBias } from './tips'
import { lookupH2H } from './memory'
import type {
  FrameCell,
  MatchRow,
  MemoryMatch,
  Sign,
  TipDecision,
} from './types'

export type ShapeCounts = {
  spikes: number
  half: number
  full: number
}

export function parseShape(
  spikeText: string,
  halfText: string,
  fullText: string,
): { shape: ShapeCounts | null; error: string | null } {
  const fields = [spikeText, halfText, fullText]
  if (!fields.some((t) => t.trim() !== '')) {
    return { shape: null, error: null }
  }
  const spikes = parseCount(spikeText)
  const half = parseCount(halfText)
  const full = parseCount(fullText)
  if (spikes == null || half == null || full == null) {
    return {
      shape: null,
      error: 'Skriv hela tal från 0 till 13 i alla tre fält, eller lämna alla tomma.',
    }
  }
  if (spikes + half + full !== 13) {
    return {
      shape: null,
      error: `${spikes} + ${half} + ${full} är ${spikes + half + full} matcher. Det ska vara 13.`,
    }
  }
  return { shape: { spikes, half, full }, error: null }
}

function parseCount(raw: string): number | null {
  const t = raw.trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n > 13 ? null : n
}

function favoriteSign(decision: TipDecision): Sign {
  return decision.favorite
}

function sortSigns(cell: Sign[]): FrameCell {
  const order: Sign[] = ['1', 'X', '2']
  return order.filter((s) => cell.includes(s))
}

/** Second sign for half-hedge without odds: prefer X, else other side from H2H. */
function halfCover(decision: TipDecision, fav: Sign): Sign {
  const h2h = decision.h2h
  if (fav === 'X') {
    if (h2h) {
      if (h2h.counts['1'] >= h2h.counts['2']) return '1'
      return '2'
    }
    return '1'
  }
  if (h2h?.counts.X) return 'X'
  if (h2h?.dominant && h2h.dominant !== fav) return h2h.dominant
  return 'X'
}

function halfFrame(
  match: MatchRow,
  decision: TipDecision,
  memory: MemoryMatch[],
): FrameCell {
  const fav = favoriteSign(decision)
  let frame: FrameCell =
    decision.kind === 'halvgardering' && decision.frame.length === 2
      ? [...decision.frame]
      : sortSigns([fav, halfCover(decision, fav)])

  const steps: string[] = []
  const h2h =
    decision.h2h ?? lookupH2H(memory, match.home, match.away)
  const formUncertain = !decision.h2h?.dominant
  const resolved = forbidTwelve(
    match,
    frame,
    fav,
    h2h.meetings ? h2h : null,
    formUncertain,
    steps,
  )
  return sortFrame(resolved.frame)
}

/**
 * Assign full hedges to riskiest matches (H2H/form/skador — never odds),
 * then halves, remainder spikes. Counts must sum to 13.
 */
export function applyShape(
  matches: MatchRow[],
  memory: MemoryMatch[],
  shape: ShapeCounts,
  bias: HedgeBias | null = null,
): TipDecision[] {
  const natural = matches.map((m) => decideTip(m, memory, bias))

  const ranked = natural
    .map((d, mi) => ({
      mi,
      // Prefer natural hel first, then risk score (no odds)
      hedge: d.kind === 'helgardering' ? 0 : d.kind === 'halvgardering' ? 1 : 2,
      risk: tipRiskScore(d, matches[mi]),
    }))
    .sort(
      (a, b) =>
        a.hedge - b.hedge || b.risk - a.risk || a.mi - b.mi,
    )

  const fullSet = new Set(ranked.slice(0, shape.full).map((x) => x.mi))
  // Prefer X-favorites for half slots so spike remainder stays 1/2 when possible
  const remaining = ranked.filter((x) => !fullSet.has(x.mi))
  const halfOrdered = [...remaining].sort((a, b) => {
    const aX = natural[a.mi].favorite === 'X' ? 0 : 1
    const bX = natural[b.mi].favorite === 'X' ? 0 : 1
    return aX - bX || a.hedge - b.hedge || b.risk - a.risk || a.mi - b.mi
  })
  const halfSet = new Set(
    halfOrdered.slice(0, shape.half).map((x) => x.mi),
  )

  return sanitizeDecisionsNoSpikX(
    natural.map((d, mi) => {
      const match = matches[mi]
      if (fullSet.has(mi)) {
        return sanitizeDecisionNoSpikX({
          ...d,
          frame: ['1', 'X', '2'] as FrameCell,
          kind: 'helgardering' as const,
          steps: [
            ...d.steps,
            `Formkrav: helgardering (${shape.full} st). Riskigaste matcherna (H2H/form/skador) får 1X2.`,
          ],
        })
      }
      if (halfSet.has(mi)) {
        const frame = halfFrame(match, d, memory)
        const kind =
          frame.length >= 3
            ? ('helgardering' as const)
            : ('halvgardering' as const)
        return sanitizeDecisionNoSpikX({
          ...d,
          frame,
          kind,
          steps: [
            ...d.steps,
            frame.length >= 3
              ? `Formkrav gav halv, men 12 med X-risk blev ${frame.join('')}.`
              : `Formkrav: halvgardering (${shape.half} st) → ${frame.join('')}.`,
          ],
        })
      }
      // Spike remainder — never lock X as spik; drop X-anchor to halv
      if (d.favorite === 'X') {
        const cover = halfCover(d, 'X')
        const frame = sortFrame(['X', cover])
        return sanitizeDecisionNoSpikX({
          ...d,
          frame,
          kind: 'halvgardering' as const,
          memoryInfluence:
            d.memoryInfluence === 'broke_spike' ? 'weak' : d.memoryInfluence,
          steps: [
            ...d.steps.filter(
              (s) => !/Minnet bryter spiken|H2H och form|behåller spik/i.test(s),
            ),
            `Formkrav ville spika (${shape.spikes} st), men X spikas inte → halv ${frame.join('')}.`,
          ],
        })
      }
      const fav = spikSignFromFavorite(d.favorite, d.h2h)
      return sanitizeDecisionNoSpikX({
        ...d,
        frame: [fav] as FrameCell,
        kind: 'spik' as const,
        favorite: fav,
        memoryInfluence:
          d.memoryInfluence === 'broke_spike' ? 'weak' : d.memoryInfluence,
        steps: [
          ...d.steps.filter(
            (s) =>
              !/Minnet bryter spiken|H2H och form|behåller spik/i.test(s),
          ),
          d.memoryInfluence === 'broke_spike'
            ? `Underlaget ville gardera, men formkravet behåller spiken på ${fav}.`
            : `Formkrav: spik (${shape.spikes} st) på ankaret ${fav} (H2H/form — inte odds).`,
        ],
      })
    }),
  )
}
