import { lookupH2H } from './memory'
import type {
  FrameCell,
  H2HSummary,
  MatchIntel,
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

/** Merge local memory H2H with FotMob H2H (FotMob oriented to our home/away). */
function mergeH2H(
  local: H2HSummary,
  intel: MatchIntel | null | undefined,
): H2HSummary {
  if (!intel?.h2h?.length) return local
  const counts: Record<Sign, number> = {
    '1': local.counts['1'],
    X: local.counts.X,
    '2': local.counts['2'],
  }
  const recent = [...local.recent]
  for (const m of intel.h2h) {
    counts[m.result] += 1
    recent.push({
      ymd: m.ymd,
      home: m.home,
      away: m.away,
      result: m.result,
      score: m.score,
    })
  }
  recent.sort((a, b) => b.ymd.localeCompare(a.ymd))
  const meetings = counts['1'] + counts.X + counts['2']
  let dominant: Sign | null = null
  if (meetings >= 2) {
    const entries = (Object.entries(counts) as [Sign, number][]).sort(
      (a, b) => b[1] - a[1],
    )
    const [top, n] = entries[0]
    if (n >= 2 && n > meetings / 2) dominant = top
  }
  return {
    meetings,
    counts,
    dominant,
    recent: recent.slice(0, 8),
  }
}

function intelNotes(match: MatchRow): string[] {
  const intel = match.intel
  const notes: string[] = []
  if (!intel) {
    notes.push('Lagunderlag (FotMob) inte inläst för den här matchen.')
    return notes
  }
  notes.push(intel.sourceNote)
  if (intel.formationHome || intel.formationAway) {
    notes.push(
      `Formation: ${match.home} ${intel.formationHome ?? '–'} · ${match.away} ${intel.formationAway ?? '–'} (FotMob).`,
    )
  }
  if (intel.formHome.length || intel.formAway.length) {
    notes.push(
      `Form (senaste, FotMob): ${match.home} ${intel.formHome.join(' ') || '–'} · ${match.away} ${intel.formAway.join(' ') || '–'}.`,
    )
  }
  if (intel.injuries.length) {
    const list = intel.injuries
      .slice(0, 5)
      .map((i) => `${i.name} (${i.team}, ${i.detail})`)
      .join('; ')
    notes.push(`Otillgängliga enligt FotMob: ${list}.`)
  } else if (intel.fotmobMatchId) {
    notes.push('Inga publicerade skador/avstängningar i FotMob för den här matchen.')
  }
  if (intel.h2h.length) {
    const c = { '1': 0, X: 0, '2': 0 } as Record<Sign, number>
    for (const m of intel.h2h) c[m.result] += 1
    notes.push(
      `FotMob H2H (orienterat hemma): ${intel.h2h.length} möten · 1:${c['1']} X:${c.X} 2:${c['2']}.`,
    )
  }
  return notes
}

/** Serious enough to affect a tip (ignore landskamp/osäkert). */
function seriousInjury(detail: string): boolean {
  const d = detail.toLowerCase()
  if (/international|landskamp|call[- ]?up/.test(d)) return false
  if (/doubtful|osäker|questionable/.test(d) && !/skada|injury|suspend/.test(d))
    return false
  return /skada|injury|suspend|avstäng|banned|out for|out until|red card|rött/.test(
    d,
  ) || d === 'otillgänglig'
}

function injuriesOnSide(
  match: MatchRow,
  favorite: Sign,
): { team: string; list: MatchIntel['injuries'] } | null {
  const intel = match.intel
  if (!intel?.injuries?.length) return null
  const favTeam =
    favorite === '1' ? match.home : favorite === '2' ? match.away : null
  if (!favTeam) return null
  const onFav = intel.injuries.filter((i) => {
    const sameTeam =
      i.team.toLowerCase().includes(favTeam.toLowerCase().slice(0, 6)) ||
      favTeam.toLowerCase().includes(i.team.toLowerCase().slice(0, 6))
    return sameTeam && seriousInjury(i.detail)
  })
  return { team: favTeam, list: onFav }
}

/**
 * Serious injuries on the favorite soften a spike to half.
 * Alone they never force helgardering (odds/H2H/formkrav stil styr hel).
 */
function injuryBreaksSpike(
  match: MatchRow,
  favorite: Sign,
): { level: 'none' | 'half'; text: string | null } {
  const hit = injuriesOnSide(match, favorite)
  if (!hit || hit.list.length === 0) return { level: 'none', text: null }
  const names = hit.list
    .slice(0, 3)
    .map((i) => i.name)
    .join(', ')
  return {
    level: 'half',
    text: `${hit.list.length} allvarlig frånvaro på favoriten ${hit.team} (FotMob: ${names}). Spiken mjukas upp.`,
  }
}

/** Poor form (no wins in listed results) on favorite can soften spike. */
function poorFormOnFavorite(match: MatchRow, favorite: Sign): string | null {
  const intel = match.intel
  if (!intel) return null
  const form =
    favorite === '1'
      ? intel.formHome
      : favorite === '2'
        ? intel.formAway
        : null
  if (!form || form.length < 4) return null
  if (form.every((r) => r !== 'W')) {
    const team = favorite === '1' ? match.home : match.away
    return `${team} har ingen seger i de ${form.length} senaste redovisade matcherna (FotMob).`
  }
  return null
}

/** X risk from odds + H2H only — folkstreck ignored. */
export function xIsPlausible(
  _match: MatchRow,
  ref: Record<Sign, number> | null,
  h2h: H2HSummary | null,
): { plausible: boolean; reason: string } {
  const xRef = ref?.X ?? null
  const weakerSide = ref ? Math.min(ref['1'], ref['2']) : null
  const upsetRef = ref ? Math.max(ref['1'], ref['2']) : null

  if (h2h && h2h.counts.X >= 2) {
    return {
      plausible: true,
      reason: `H2H har X i ${h2h.counts.X} av ${h2h.meetings} möten.`,
    }
  }
  if (h2h?.dominant === 'X') {
    return { plausible: true, reason: 'Dominant H2H-tecken är X.' }
  }
  if (xRef != null && xRef >= 22) {
    return {
      plausible: true,
      reason: `Oddsreferens för X är ${xRef.toFixed(1).replace('.', ',')} %.`,
    }
  }
  if (xRef != null && weakerSide != null && xRef + 2 >= weakerSide) {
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
    reason: `X är tunt (${xRef != null ? `${xRef.toFixed(0)} % referens` : 'saknas'}).`,
  }
}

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

  if (favorite === 'X') {
    steps.push(
      `12 är inte tillåten när X hotar (${check.reason}) Favoriten är X → helgardering 1X2.`,
    )
    return { frame: ['1', 'X', '2'], kind: 'helgardering' }
  }

  const xRef = ref?.X ?? 0
  const upset: Sign = favorite === '1' ? '2' : '1'
  const upsetRef = ref?.[upset] ?? 0

  if (xRef >= 24 && upsetRef >= 26 && (ref?.[favorite] ?? 0) < 48) {
    steps.push(
      `12 är inte tillåten. ${check.reason} Både X och ${upset} är reella → helgardering 1X2.`,
    )
    return { frame: ['1', 'X', '2'], kind: 'helgardering' }
  }

  const next = sortFrame([favorite, 'X'])
  steps.push(
    `12 är inte tillåten. Tänk om det blir X: ${check.reason} Halvgardering ${next.join('')} i stället.`,
  )
  return { frame: next, kind: 'halvgardering' }
}

/** Tip engine: odds + memory/H2H + FotMob injuries/form. Folkstreck does NOT drive picks. */
export function decideTip(
  match: MatchRow,
  memory: MemoryMatch[],
): TipDecision {
  const steps: string[] = []
  const notes = intelNotes(match)
  const fav = favoriteFromOdds(match)
  const ref = marginClean(match)
  const localH2H = lookupH2H(memory, match.home, match.away)
  const h2h = mergeH2H(localH2H, match.intel)

  if (!fav || !ref) {
    steps.push('Oddsunderlag saknas. Helgardering tills data finns.')
    return {
      frame: ['1', 'X', '2'],
      kind: 'helgardering',
      favorite: '1',
      memoryInfluence: 'none',
      steps,
      h2h: h2h.meetings ? h2h : null,
      intelNotes: notes,
    }
  }

  const favorite = fav.sign
  const favRef = ref[favorite]

  steps.push(
    `Favorit enligt odds: ${favorite} (referens ${favRef.toFixed(1).replace('.', ',')} %).`,
  )
  steps.push(
    'Folkstreck visas bara som info och styr inte tipset.',
  )

  if (h2h.meetings === 0) {
    steps.push('Inga H2H-möten (minne/FotMob) för dessa lag.')
  } else {
    steps.push(
      `${h2h.meetings} H2H-möten: 1×${h2h.counts['1']}, X×${h2h.counts.X}, 2×${h2h.counts['2']}` +
        (h2h.dominant
          ? `. Dominant tecken: ${h2h.dominant}.`
          : '. Inget dominant tecken (≥2 och majoritet).'),
    )
  }

  const clearFavorite = favRef >= 42 && fav.prob >= 0.38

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
  } else {
    steps.push(`Spik på oddsfavoriten ${favorite}.`)
  }

  // Injury / form intel can soften a spike → half (never force hel alone)
  const inj = injuryBreaksSpike(match, favorite)
  if (kind === 'spik' && inj.level === 'half' && inj.text) {
    const second = (Object.entries(ref) as [Sign, number][])
      .filter(([s]) => s !== favorite)
      .sort((a, b) => b[1] - a[1])[0]
    if (second) {
      frame = sortFrame([favorite, second[0]])
      kind = 'halvgardering'
      steps.push(`${inj.text} Halvgardering ${frame.join('')}.`)
    }
  } else if (kind === 'spik') {
    const formNote = poorFormOnFavorite(match, favorite)
    if (formNote) {
      const second = (Object.entries(ref) as [Sign, number][])
        .filter(([s]) => s !== favorite)
        .sort((a, b) => b[1] - a[1])[0]
      if (second) {
        frame = sortFrame([favorite, second[0]])
        kind = 'halvgardering'
        steps.push(`${formNote} Halvgardering ${frame.join('')}.`)
      }
    }
  }

  // Memory / merged H2H can break a spike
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
      `H2H bryter spiken: ${h2h.counts[h2h.dominant]} av ${h2h.meetings} möten slutade ${h2h.dominant}. Halvgardering ${frame.join('')}.`,
    )
  } else if (
    kind === 'spik' &&
    h2h.dominant === favorite &&
    h2h.meetings >= 2
  ) {
    memoryInfluence = 'confirmed'
    steps.push(
      `H2H bekräftar spiken: dominant ${h2h.dominant} (${h2h.counts[h2h.dominant]}/${h2h.meetings}).`,
    )
  } else if (h2h.meetings > 0 && h2h.dominant && kind !== 'spik') {
    memoryInfluence = 'weak'
    steps.push('H2H finns men ramen styrs främst av odds/underlag.')
  }

  if (kind === 'spik' && memoryInfluence === 'none' && h2h.meetings < 2) {
    steps.push('För få H2H för att påverka — odds får styra.')
  }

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
    intelNotes: notes,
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
