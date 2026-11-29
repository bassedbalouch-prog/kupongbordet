import { lookupH2H } from './memory'
import type {
  FrameCell,
  H2HSummary,
  MatchRow,
  MemoryMatch,
  Sign,
  TipDecision,
} from './types'

function oddsToProb(odds: number | null): number | null {
  if (odds == null || odds <= 1) return null
  return 1 / odds
}

function favoriteFromOdds(match: MatchRow): { sign: Sign; prob: number } | null {
  const signs: Sign[] = ['1', 'X', '2']
  let best: { sign: Sign; prob: number } | null = null
  for (const s of signs) {
    const p = oddsToProb(match.odds[s])
    if (p == null) continue
    if (!best || p > best.prob) best = { sign: s, prob: p }
  }
  return best
}

function marginClean(match: MatchRow): Record<Sign, number> | null {
  const raw: Partial<Record<Sign, number>> = {}
  let sum = 0
  for (const s of ['1', 'X', '2'] as Sign[]) {
    const p = oddsToProb(match.odds[s])
    if (p == null) return null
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

export function sortFrame(cell: FrameCell): FrameCell {
  const order: Sign[] = ['1', 'X', '2']
  return order.filter((s) => cell.includes(s))
}

export function isTwelve(frame: FrameCell): boolean {
  return (
    frame.length === 2 &&
    frame.includes('1') &&
    frame.includes('2') &&
    !frame.includes('X')
  )
}

/** X is a real risk if odds, folk or memory say so. */
export function xIsPlausible(
  match: MatchRow,
  ref: Record<Sign, number> | null,
  h2h: H2HSummary | null,
): { plausible: boolean; reason: string } {
  const xRef = ref?.X ?? null
  const xFolk = match.folkPct.X ?? 0
  const upsetRef = ref
    ? Math.max(ref['1'], ref['2'])
    : null
  const weakerSide = ref ? Math.min(ref['1'], ref['2']) : null

  if (h2h && h2h.counts.X >= 2) {
    return {
      plausible: true,
      reason: `Minnet har X i ${h2h.counts.X} av ${h2h.meetings} möten.`,
    }
  }
  if (h2h?.dominant === 'X') {
    return {
      plausible: true,
      reason: 'Dominant H2H-tecken är X.',
    }
  }
  if (xFolk >= 24) {
    return {
      plausible: true,
      reason: `Folket har ${xFolk.toFixed(0)} % på X.`,
    }
  }
  if (xRef != null && xRef >= 22) {
    return {
      plausible: true,
      reason: `Oddsreferens för X är ${xRef.toFixed(1).replace('.', ',')} %.`,
    }
  }
  // X close to the weaker side / competitive with upset
  if (
    xRef != null &&
    weakerSide != null &&
    xRef + 2 >= weakerSide
  ) {
    return {
      plausible: true,
      reason: `X (${xRef.toFixed(0)} %) är i praktiken lika stark som den svagare sidan (${weakerSide.toFixed(0)} %).`,
    }
  }
  if (
    xRef != null &&
    upsetRef != null &&
    xRef >= upsetRef * 0.55 &&
    xRef >= 18
  ) {
    return {
      plausible: true,
      reason: `X har ${xRef.toFixed(0)} % — för stor risk att lämna utanför 12.`,
    }
  }

  return {
    plausible: false,
    reason: `X är tunt (${xRef != null ? `${xRef.toFixed(0)} % referens` : 'saknas'}, ${xFolk.toFixed(0)} % folk).`,
  }
}

/**
 * Never keep 12 when X threatens. Prefer 1X / X2, else 1X2.
 * Mirrors old Kupongbordet rule: “12 är inte tillåten” when X competes.
 */
export function forbidTwelve(
  match: MatchRow,
  frame: FrameCell,
  favorite: Sign,
  ref: Record<Sign, number> | null,
  h2h: H2HSummary | null,
  steps: string[],
): { frame: FrameCell; kind: TipDecision['kind'] } {
  if (!isTwelve(frame)) {
    const kind: TipDecision['kind'] =
      frame.length === 1
        ? 'spik'
        : frame.length === 2
          ? 'halvgardering'
          : 'helgardering'
    return { frame, kind }
  }

  const check = xIsPlausible(match, ref, h2h)
  if (!check.plausible) {
    steps.push(
      `12 står: ${check.reason} Krysset bedöms inte som reell risk.`,
    )
    return { frame, kind: 'halvgardering' }
  }

  // Prefer favorite + X (1X or X2). If favorite is X somehow, full hedge.
  if (favorite === 'X') {
    steps.push(
      `12 är inte tillåten när X hotar (${check.reason}) Favoriten är X → helgardering 1X2.`,
    )
    return { frame: ['1', 'X', '2'], kind: 'helgardering' }
  }

  const xRef = ref?.X ?? 0
  const upset: Sign = favorite === '1' ? '2' : '1'
  const upsetRef = ref?.[upset] ?? 0

  // If X and upset are both strong vs favorite → 1X2
  if (xRef >= 24 && upsetRef >= 26 && (ref?.[favorite] ?? 0) < 48) {
    const next: FrameCell = ['1', 'X', '2']
    steps.push(
      `12 är inte tillåten. ${check.reason} Både X och ${upset} är reella → helgardering 1X2.`,
    )
    return { frame: next, kind: 'helgardering' }
  }

  const next = sortFrame([favorite, 'X'])
  steps.push(
    `12 är inte tillåten. Tänk om det blir X: ${check.reason} Halvgardering ${next.join('')} i stället.`,
  )
  return { frame: next, kind: 'halvgardering' }
}

/** Rule-based tip engine with explicit Swedish explanation steps. */
export function decideTip(
  match: MatchRow,
  memory: MemoryMatch[],
): TipDecision {
  const steps: string[] = []
  const fav = favoriteFromOdds(match)
  const ref = marginClean(match)
  const h2h = lookupH2H(memory, match.home, match.away)

  if (!fav || !ref) {
    steps.push('Oddsunderlag saknas. Helgardering tills data finns.')
    return {
      frame: ['1', 'X', '2'],
      kind: 'helgardering',
      favorite: '1',
      memoryInfluence: 'none',
      steps,
      h2h: h2h.meetings ? h2h : null,
    }
  }

  const favorite = fav.sign
  const folkTop = (Object.entries(match.folkPct) as [Sign, number][]).sort(
    (a, b) => b[1] - a[1],
  )[0]
  const favRef = ref[favorite]
  const folkOnFav = match.folkPct[favorite]
  const gap = favRef - folkOnFav

  steps.push(
    `Favorit enligt odds: ${favorite} (referens ${favRef.toFixed(1).replace('.', ',')} %).`,
  )
  steps.push(
    `Folket har ${folkOnFav.toFixed(0)} % på ${favorite}` +
      (folkTop[0] !== favorite
        ? `; mest streck ligger på ${folkTop[0]} (${folkTop[1].toFixed(0)} %).`
        : '.'),
  )

  if (h2h.meetings === 0) {
    steps.push('Inga sparade H2H-möten i minnet för dessa lag.')
  } else {
    steps.push(
      `${h2h.meetings} sparade möten: 1×${h2h.counts['1']}, X×${h2h.counts.X}, 2×${h2h.counts['2']}` +
        (h2h.dominant
          ? `. Dominant tecken: ${h2h.dominant}.`
          : '. Inget dominant tecken (≥2 och majoritet).'),
    )
  }

  const clearFavorite = favRef >= 42 && fav.prob >= 0.38
  const folkStronglyAgainst =
    folkTop[0] !== favorite && folkTop[1] >= 48 && folkOnFav <= 32

  let frame: FrameCell = [favorite]
  let kind: TipDecision['kind'] = 'spik'
  let memoryInfluence: TipDecision['memoryInfluence'] = 'none'

  if (!clearFavorite) {
    const second = (Object.entries(ref) as [Sign, number][])
      .filter(([s]) => s !== favorite)
      .sort((a, b) => b[1] - a[1])[0]
    if (second && second[1] >= 28) {
      frame = sortFrame([favorite, second[0]])
      kind = 'halvgardering'
      steps.push(
        `Jämn match (${favRef.toFixed(0)} / ${second[1].toFixed(0)}). Halvgardering ${frame.join('')}.`,
      )
    } else {
      frame = ['1', 'X', '2']
      kind = 'helgardering'
      steps.push('Tunn favoritmarginal. Helgardering 1X2.')
    }
  } else if (folkStronglyAgainst) {
    frame = sortFrame([favorite, folkTop[0]])
    kind = 'halvgardering'
    steps.push(
      `Strecket ligger tungt på ${folkTop[0]} (${folkTop[1].toFixed(0)} %) mot oddsfavoriten. Halvgardering ${frame.join('')}.`,
    )
  } else {
    steps.push(
      gap >= 8
        ? `Värde: referens ligger ${gap.toFixed(1).replace('.', ',')} pp över strecket på ${favorite}. Spik.`
        : `Spik på oddsfavoriten ${favorite}. Strecket styr inte valet.`,
    )
  }

  // Memory can break a spike into half-hedge
  if (
    kind === 'spik' &&
    h2h.dominant &&
    h2h.dominant !== favorite &&
    h2h.meetings >= 2
  ) {
    frame = sortFrame([favorite, h2h.dominant])
    kind = 'halvgardering'
    memoryInfluence = 'broke_spike'
    steps.push(
      `Minnet bryter spiken: ${h2h.counts[h2h.dominant]} av ${h2h.meetings} möten slutade ${h2h.dominant} (orienterat hemma). Halvgardering ${frame.join('')}.`,
    )
  } else if (
    kind === 'spik' &&
    h2h.dominant === favorite &&
    h2h.meetings >= 2
  ) {
    memoryInfluence = 'confirmed'
    steps.push(
      `Minnet bekräftar spiken: dominant H2H ${h2h.dominant} (${h2h.counts[h2h.dominant]}/${h2h.meetings}).`,
    )
  } else if (h2h.meetings > 0 && h2h.dominant && kind !== 'spik') {
    memoryInfluence = 'weak'
    steps.push('H2H finns men ramen styrs främst av odds/streck.')
  }

  if (kind === 'spik' && memoryInfluence === 'none' && h2h.meetings < 2) {
    steps.push('För få H2H i minnet för att påverka — odds får styra.')
  }

  // Final guard: never leave 12 when X threatens
  const resolved = forbidTwelve(
    match,
    frame,
    favorite,
    ref,
    h2h.meetings ? h2h : null,
    steps,
  )
  frame = resolved.frame
  kind = resolved.kind

  return {
    frame,
    kind,
    favorite,
    memoryInfluence,
    steps,
    h2h: h2h.meetings ? h2h : null,
  }
}

export function buildFrame(
  matches: MatchRow[],
  memory: MemoryMatch[],
): TipDecision[] {
  return matches.map((m) => decideTip(m, memory))
}

export function rowCount(frame: FrameCell[]): number {
  return frame.reduce((n, cell) => n * Math.max(cell.length, 1), 1)
}

export function summarizeKinds(decisions: TipDecision[]) {
  return {
    spikar: decisions.filter((d) => d.kind === 'spik').length,
    halv: decisions.filter((d) => d.kind === 'halvgardering').length,
    hel: decisions.filter((d) => d.kind === 'helgardering').length,
    memoryHits: decisions.filter(
      (d) =>
        d.memoryInfluence === 'broke_spike' ||
        d.memoryInfluence === 'confirmed',
    ).length,
  }
}
