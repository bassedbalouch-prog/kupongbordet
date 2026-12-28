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

type TipView = {
  top: Sign
  second: Sign
  gap: number
  unique: boolean
  majority: boolean
  n: number
  counts: Record<Sign, number>
}

function tipView(match: MatchRow): TipView | null {
  const support = match.euroTips
  if (!support || support.sourceCount <= 0) return null
  const order: Sign[] = ['1', 'X', '2']
  const ranked = [...order].sort(
    (a, b) =>
      support.counts[b] - support.counts[a] || order.indexOf(a) - order.indexOf(b),
  )
  const top = ranked[0]
  const second = ranked[1]
  const gap = support.counts[top] - support.counts[second]
  const unique = support.counts[second] < support.counts[top]
  const majority = unique && support.counts[top] * 2 > support.sourceCount
  return {
    top,
    second,
    gap,
    unique,
    majority,
    n: support.sourceCount,
    counts: support.counts,
  }
}

/** Spik only when analysis and counted tips agree on one side. Never X. */
function spikeSignFor(
  match: MatchRow,
  decision: TipDecision,
): '1' | '2' | null {
  const fav = decision.favorite
  if (fav !== '1' && fav !== '2') return null
  const tips = tipView(match)
  if (!tips) return fav
  if (!tips.majority || tips.top === 'X') return null
  if (tips.top !== fav) return null
  return fav
}

/** Higher means the free choice should hedge rather than spike. */
function openness(match: MatchRow, decision: TipDecision): number {
  let score = tipRiskScore(decision, match)
  if (decision.kind === 'helgardering') score += 28
  else if (decision.kind === 'halvgardering') score += 10
  if (decision.favorite === 'X') score += 14
  const tips = tipView(match)
  if (!tips) return score
  if (!tips.unique) score += 26
  else if (!tips.majority) score += 16
  else if (tips.gap <= 1) score += 8
  if (tips.top === 'X') score += 18
  if (
    decision.favorite !== 'X' &&
    tips.top !== 'X' &&
    tips.top !== decision.favorite
  ) {
    score += 20
  }
  if (spikeSignFor(match, decision)) score -= 22
  return score
}

/** Second sign for half-hedge without odds: tip runner-up, else X, else H2H. */
function halfCover(match: MatchRow, decision: TipDecision, fav: Sign): Sign {
  const tips = tipView(match)
  if (tips?.unique && tips.top !== fav && tips.top !== 'X') return tips.top
  if (tips && tips.counts.X > 0 && fav !== 'X') return 'X'
  const h2h = decision.h2h
  if (fav === 'X') {
    if (tips?.unique && (tips.top === '1' || tips.top === '2')) return tips.top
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
  const tips = tipView(match)
  let frame: FrameCell
  if (fav === 'X') {
    frame = sortSigns(['X', halfCover(match, decision, 'X')])
  } else if (
    decision.kind === 'halvgardering' &&
    decision.frame.length === 2 &&
    decision.frame.includes(fav)
  ) {
    frame = [...decision.frame]
  } else if (tips?.majority && tips.top !== 'X' && tips.top !== fav) {
    frame = sortSigns([fav, tips.top])
  } else {
    frame = sortSigns([fav, halfCover(match, decision, fav)])
  }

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
 * Free choice: pick hel, halv and spik from app analysis plus counted
 * Swedish 1/X/2 support. Odds and folkstreck are not weights.
 * If tips were not read, the app analysis alone decides.
 */
export function applyShape(
  matches: MatchRow[],
  memory: MemoryMatch[],
  shape: ShapeCounts,
  bias: HedgeBias | null = null,
): TipDecision[] {
  const natural = matches.map((m) => decideTip(m, memory, bias))

  const ranked = natural.map((d, mi) => ({
    mi,
    open: openness(matches[mi], d),
    spike: spikeSignFor(matches[mi], d),
  }))

  const spikeOrdered = ranked
    .filter((x) => x.spike)
    .sort((a, b) => a.open - b.open || a.mi - b.mi)
  const spikeSet = new Set(
    spikeOrdered.slice(0, shape.spikes).map((x) => x.mi),
  )
  const missingSpikes = Math.max(0, shape.spikes - spikeSet.size)

  const rest = ranked
    .filter((x) => !spikeSet.has(x.mi))
    .sort((a, b) => b.open - a.open || a.mi - b.mi)

  const fullSet = new Set(rest.slice(0, shape.full).map((x) => x.mi))
  const halfPool = rest.filter((x) => !fullSet.has(x.mi))
  const halfOrdered = [...halfPool].sort((a, b) => {
    const aX = natural[a.mi].favorite === 'X' ? 0 : 1
    const bX = natural[b.mi].favorite === 'X' ? 0 : 1
    return aX - bX || b.open - a.open || a.mi - b.mi
  })
  const halfSet = new Set(
    halfOrdered.slice(0, shape.half + missingSpikes).map((x) => x.mi),
  )

  return sanitizeDecisionsNoSpikX(
    natural.map((d, mi) => {
      const match = matches[mi]
      const tips = tipView(match)
      const tipNote = tips
        ? ` Svenska tips 1:${tips.counts['1']} X:${tips.counts.X} 2:${tips.counts['2']}.`
        : ' Svenska tips saknas — valet går på appens analys.'

      if (fullSet.has(mi)) {
        return sanitizeDecisionNoSpikX({
          ...d,
          frame: ['1', 'X', '2'] as FrameCell,
          kind: 'helgardering' as const,
          steps: [
            ...d.steps,
            `Fritt val: helgardering (${shape.full} st). Delat eller jämnt teckenstöd lutar åt 1X2.${tipNote}`,
          ],
        })
      }
      if (halfSet.has(mi) || !spikeSet.has(mi)) {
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
              ? `Fritt val gav halv, men 12 med X-risk blev ${frame.join('')}.${tipNote}`
              : `Fritt val: halvgardering → ${frame.join('')}.${tipNote}`,
          ],
        })
      }

      // Spike remainder — never lock X as spik; drop X-anchor to halv
      if (d.favorite === 'X' || !spikeSignFor(match, d)) {
        const cover = halfCover(match, d, 'X')
        const frame = sortFrame(['X', cover === 'X' ? '1' : cover])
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
            `Fritt val ville spika (${shape.spikes} st), men X spikas inte → halv ${frame.join('')}.`,
          ],
        })
      }
      const fav = spikeSignFor(match, d) ?? spikSignFromFavorite(d.favorite, d.h2h)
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
          `Fritt val: spik (${shape.spikes} st) på ${fav}. Tydlig majoritet i analys och svenska tips.${tipNote}`,
        ],
      })
    }),
  )
}
