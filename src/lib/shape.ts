import { decideTip, forbidTwelve, sortFrame } from './tips'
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

function refFromOdds(match: MatchRow): Record<Sign, number> | null {
  const raw: Partial<Record<Sign, number>> = {}
  let sum = 0
  for (const s of ['1', 'X', '2'] as Sign[]) {
    const o = match.odds[s]
    if (o == null || o <= 1) return null
    const p = 1 / o
    raw[s] = p
    sum += p
  }
  if (sum <= 0) return null
  return {
    '1': ((raw['1'] as number) / sum) * 100,
    X: ((raw.X as number) / sum) * 100,
    '2': ((raw['2'] as number) / sum) * 100,
  }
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
      : (() => {
          const others = (['1', 'X', '2'] as Sign[])
            .filter((s) => s !== fav)
            .map((s) => {
              const o = match.odds[s]
              const p = o && o > 1 ? 1 / o : 0
              return { s, p }
            })
            .sort((a, b) => b.p - a.p)
          const second: Sign = others[0]?.s ?? (fav === 'X' ? '1' : 'X')
          return sortSigns([fav, second])
        })()

  // Never leave 12 when X threatens (same guard as tip engine)
  const steps: string[] = []
  // Prefer merged H2H from tip decision (local minne + FotMob); fall back to local only
  const h2h =
    decision.h2h ?? lookupH2H(memory, match.home, match.away)
  const resolved = forbidTwelve(
    match,
    frame,
    fav,
    refFromOdds(match),
    h2h.meetings ? h2h : null,
    steps,
  )
  return sortFrame(resolved.frame)
}

/**
 * Like old Kupongbordet `he`: assign full hedges to riskiest matches,
 * then halves, remainder spikes. Counts must sum to 13.
 * “Källan väljer vilka matcher — inte hur många.”
 */
export function applyShape(
  matches: MatchRow[],
  memory: MemoryMatch[],
  shape: ShapeCounts,
): TipDecision[] {
  const natural = matches.map((m) => decideTip(m, memory))

  const ranked = natural
    .map((d, mi) => ({
      mi,
      hedge: d.kind === 'helgardering' ? 0 : d.kind === 'halvgardering' ? 1 : 2,
      q: (() => {
        const o = matches[mi].odds[d.favorite]
        return o && o > 1 ? 1 / o : 0
      })(),
    }))
    .sort((a, b) => a.hedge - b.hedge || a.q - b.q || a.mi - b.mi)

  const fullSet = new Set(ranked.slice(0, shape.full).map((x) => x.mi))
  const halfSet = new Set(
    ranked.slice(shape.full, shape.full + shape.half).map((x) => x.mi),
  )

  return natural.map((d, mi) => {
    const match = matches[mi]
    if (fullSet.has(mi)) {
      return {
        ...d,
        frame: ['1', 'X', '2'] as FrameCell,
        kind: 'helgardering' as const,
        steps: [
          ...d.steps,
          `Formkrav: helgardering (${shape.full} st). Riskigaste matcherna får 1X2.`,
        ],
      }
    }
    if (halfSet.has(mi)) {
      const frame = halfFrame(match, d, memory)
      const kind =
        frame.length >= 3 ? ('helgardering' as const) : ('halvgardering' as const)
      return {
        ...d,
        frame,
        kind,
        steps: [
          ...d.steps,
          frame.length >= 3
            ? `Formkrav gav halv, men 12 med X-risk blev ${frame.join('')}.`
            : `Formkrav: halvgardering (${shape.half} st) → ${frame.join('')}.`,
        ],
      }
    }
    const fav = favoriteSign(d)
    return {
      ...d,
      frame: [fav] as FrameCell,
      kind: 'spik' as const,
      // Form overrides prior hedge/memory badges for display consistency
      memoryInfluence:
        d.memoryInfluence === 'broke_spike' ? 'weak' : d.memoryInfluence,
      steps: [
        ...d.steps.filter((s) => !/Minnet bryter spiken/i.test(s)),
        d.memoryInfluence === 'broke_spike'
          ? `Minnet ville bryta spiken, men formkravet behåller spik ${fav}.`
          : `Formkrav: spik (${shape.spikes} st) på favoriten ${fav}.`,
      ],
    }
  })
}
