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

/** Merge local memory H2H with FotMob H2H (oriented to our home/away). */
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
    notes.push(
      'Inga publicerade skador/avstängningar i FotMob för den här matchen.',
    )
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

function seriousInjury(detail: string): boolean {
  const d = detail.toLowerCase()
  if (/international|landskamp|call[- ]?up/.test(d)) return false
  if (/doubtful|osäker|questionable/.test(d) && !/skada|injury|suspend/.test(d))
    return false
  return (
    /skada|injury|suspend|avstäng|banned|out for|out until|red card|rött/.test(
      d,
    ) || d === 'otillgänglig'
  )
}

function injuriesOnSide(
  match: MatchRow,
  side: Sign,
): { team: string; list: MatchIntel['injuries'] } | null {
  const intel = match.intel
  if (!intel?.injuries?.length) return null
  const team = side === '1' ? match.home : side === '2' ? match.away : null
  if (!team) return null
  const list = intel.injuries.filter((i) => {
    const sameTeam =
      i.team.toLowerCase().includes(team.toLowerCase().slice(0, 6)) ||
      team.toLowerCase().includes(i.team.toLowerCase().slice(0, 6))
    return sameTeam && seriousInjury(i.detail)
  })
  return { team, list }
}

function formWins(form: string[]): number {
  return form.filter((r) => r === 'W').length
}

function formLosses(form: string[]): number {
  return form.filter((r) => r === 'L').length
}

function formScore(form: string[]): number | null {
  if (form.length < 3) return null
  return formWins(form) - formLosses(form)
}

/** Form lean from FotMob only — never odds. */
function formLean(match: MatchRow): {
  lean: Sign | null
  homeScore: number | null
  awayScore: number | null
  note: string | null
} {
  const intel = match.intel
  if (!intel) return { lean: null, homeScore: null, awayScore: null, note: null }
  const h = intel.formHome
  const a = intel.formAway
  const hs = formScore(h)
  const as = formScore(a)
  const note =
    h.length || a.length
      ? `Form (FotMob): ${match.home} ${h.join(' ') || '–'}${hs != null ? ` (${hs >= 0 ? '+' : ''}${hs})` : ''} · ${match.away} ${a.join(' ') || '–'}${as != null ? ` (${as >= 0 ? '+' : ''}${as})` : ''}.`
      : null

  let lean: Sign | null = null
  if (hs != null && as != null) {
    if (hs >= as + 2) lean = '1'
    else if (as >= hs + 2) lean = '2'
    else if (hs === as && hs >= 2 && Math.abs(hs - as) === 0) {
      // both strong / equal — no lean
      lean = null
    }
  }
  return { lean, homeScore: hs, awayScore: as, note }
}

function sideFormWeak(match: MatchRow, side: Sign): string | null {
  const intel = match.intel
  if (!intel || side === 'X') return null
  const form = side === '1' ? intel.formHome : intel.formAway
  if (form.length < 4) return null
  const team = side === '1' ? match.home : match.away
  const wins = formWins(form)
  if (wins === 0) {
    return `${team} har ingen seger i de ${form.length} senaste (FotMob).`
  }
  if (wins <= 1 && formLosses(form) >= 2) {
    return `${team} har svag form (${form.join(' ')}, FotMob).`
  }
  return null
}

function sideFormStrong(match: MatchRow, side: Sign): boolean {
  const intel = match.intel
  if (!intel || side === 'X') return false
  const form = side === '1' ? intel.formHome : intel.formAway
  if (form.length < 4) return false
  return formWins(form) >= 3 && formLosses(form) <= 1
}

/**
 * X risk from H2H / form uncertainty only — never odds.
 */
export function xIsPlausible(
  _match: MatchRow,
  h2h: H2HSummary | null,
  formUncertain: boolean,
): { plausible: boolean; reason: string } {
  if (h2h && h2h.counts.X >= 2) {
    return {
      plausible: true,
      reason: `H2H har X i ${h2h.counts.X} av ${h2h.meetings} möten.`,
    }
  }
  if (h2h?.dominant === 'X') {
    return { plausible: true, reason: 'Dominant H2H-tecken är X.' }
  }
  if (h2h && h2h.meetings >= 3 && h2h.counts.X >= 1) {
    return {
      plausible: true,
      reason: `X har förekommit i H2H (${h2h.counts.X}/${h2h.meetings}).`,
    }
  }
  if (formUncertain) {
    return {
      plausible: true,
      reason: 'Form/H2H ger ingen tydlig sida — X kan inte lämnas bort.',
    }
  }
  if (!h2h || h2h.meetings < 2) {
    return {
      plausible: true,
      reason: 'För tunt H2H — X lämnas inte bort i 12.',
    }
  }
  return {
    plausible: false,
    reason: 'H2H visar knappt något X-stöd.',
  }
}

export function forbidTwelve(
  match: MatchRow,
  frame: FrameCell,
  favorite: Sign,
  h2h: H2HSummary | null,
  formUncertain: boolean,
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

  const check = xIsPlausible(match, h2h, formUncertain)
  if (!check.plausible) {
    steps.push(`12 står: ${check.reason}`)
    return { frame, kind: 'halvgardering' }
  }

  if (favorite === 'X') {
    steps.push(
      `12 är inte tillåten (${check.reason}) Ankare X → helgardering 1X2.`,
    )
    return { frame: ['1', 'X', '2'], kind: 'helgardering' }
  }

  // Prefer covering X with the anchor rather than 12
  const next = sortFrame([favorite, 'X'])
  steps.push(
    `12 är inte tillåten. ${check.reason} Halvgardering ${next.join('')} i stället.`,
  )
  return { frame: next, kind: 'halvgardering' }
}

/** Cover partner for a half-hedge without using odds. */
function coverFor(
  anchor: Sign,
  h2h: H2HSummary,
  form: ReturnType<typeof formLean>,
): Sign {
  if (anchor === 'X') {
    // Prefer the stronger side from H2H or form
    if (h2h.counts['1'] >= h2h.counts['2'] && h2h.counts['1'] > 0) return '1'
    if (h2h.counts['2'] > h2h.counts['1']) return '2'
    if (form.lean === '1' || form.lean === '2') return form.lean
    return '1'
  }
  // Always consider X first when H2H has draws or uncertainty
  if (h2h.counts.X >= 1 || h2h.meetings < 2 || !h2h.dominant) return 'X'
  if (h2h.dominant !== anchor) return h2h.dominant
  if (form.lean && form.lean !== anchor) return form.lean
  return 'X'
}

/**
 * Tip engine: ZERO odds influence on picks.
 * Drivers: H2H/minne + FotMob injuries/form (+ shape later).
 * Odds & folkstreck are display-only elsewhere.
 */
export function decideTip(
  match: MatchRow,
  memory: MemoryMatch[],
): TipDecision {
  const steps: string[] = []
  const notes = intelNotes(match)
  const localH2H = lookupH2H(memory, match.home, match.away)
  const h2h = mergeH2H(localH2H, match.intel)
  const form = formLean(match)

  steps.push(
    'Tips styrs av H2H/minne och FotMob (skador/form) — odds används inte i tippvalet (visas bara som info).',
  )
  steps.push('Folkstreck visas bara som info och styr inte tipset.')

  if (form.note) steps.push(form.note)

  if (h2h.meetings === 0) {
    steps.push('Inga H2H-möten (minne/FotMob) för dessa lag.')
  } else {
    steps.push(
      `${h2h.meetings} H2H-möten: 1×${h2h.counts['1']}, X×${h2h.counts.X}, 2×${h2h.counts['2']}` +
        (h2h.dominant
          ? `. Dominant tecken: ${h2h.dominant}.`
          : '. Inget dominant tecken.'),
    )
  }

  // --- Pick anchor without odds ---
  let anchor: Sign
  let memoryInfluence: TipDecision['memoryInfluence'] = 'none'

  if (h2h.dominant) {
    anchor = h2h.dominant
    memoryInfluence = 'confirmed'
    steps.push(
      `Ankare från H2H: ${anchor} (${h2h.counts[anchor]}/${h2h.meetings}).`,
    )
  } else if (form.lean) {
    anchor = form.lean
    steps.push(`Ankare från form (FotMob): ${anchor}.`)
  } else {
    // No clear signal — default home as soft anchor, will hedge heavily
    anchor = '1'
    steps.push(
      'Inget tydligt H2H- eller formankare — utgår från hemma (1) och garderar brett.',
    )
  }

  const inj = injuriesOnSide(match, anchor)
  if (inj && inj.list.length) {
    const n = inj.list.length
    steps.push(
      `${n} allvarlig${n === 1 ? '' : 'a'} frånvaro på ankaret ${inj.team} (FotMob: ${inj.list
        .slice(0, 3)
        .map((i) => i.name)
        .join(', ')}).`,
    )
  }

  const formWeak = sideFormWeak(match, anchor)
  if (formWeak) steps.push(formWeak)

  const injuryRisk = (inj?.list.length ?? 0) >= 1
  const injuryHeavy = (inj?.list.length ?? 0) >= 3
  const formAgainst = !!formWeak || (form.lean != null && form.lean !== anchor)
  const formConfirms = sideFormStrong(match, anchor) && !formAgainst
  const h2hSolid = h2h.dominant === anchor && h2h.meetings >= 3
  const h2hThin = h2h.meetings < 2
  const h2hMixed = h2h.meetings >= 2 && !h2h.dominant
  const formUncertain =
    form.lean == null ||
    (form.homeScore != null &&
      form.awayScore != null &&
      Math.abs(form.homeScore - form.awayScore) <= 1)

  const riskFlags = [
    injuryRisk,
    formAgainst,
    h2hThin,
    h2hMixed,
    formUncertain && !h2hSolid,
  ].filter(Boolean).length

  let frame: FrameCell
  let kind: TipDecision['kind']

  // Spike only with solid H2H + form, no injury — never from odds
  const spikeOk =
    h2hSolid &&
    formConfirms &&
    !injuryRisk &&
    !formAgainst &&
    !h2hMixed &&
    riskFlags === 0

  if (spikeOk) {
    frame = [anchor]
    kind = 'spik'
    steps.push(
      `Spik ${anchor}: H2H dominant + stark form, utan skaderisk. (Odds påverkar inte.)`,
    )
  } else if (
    injuryHeavy ||
    riskFlags >= 3 ||
    (h2hThin && formUncertain) ||
    (h2hMixed && injuryRisk)
  ) {
    frame = ['1', 'X', '2']
    kind = 'helgardering'
    steps.push(
      `Osäkerhet (${riskFlags} risksignaler) eller tung frånvaro → helgardering 1X2.`,
    )
    if (h2h.meetings > 0 && memoryInfluence === 'none') {
      memoryInfluence = 'weak'
    }
  } else if (h2h.dominant && form.lean && form.lean !== h2h.dominant) {
    // H2H and form disagree → cover both (or X)
    const a = h2h.dominant
    const b = form.lean === 'X' ? 'X' : form.lean
    frame = sortFrame([a, b === a ? 'X' : b])
    kind = 'halvgardering'
    memoryInfluence = 'broke_spike'
    steps.push(
      `H2H (${a}) och form (${form.lean}) pekar olika → halvgardering ${frame.join('')}.`,
    )
  } else {
    const cover = coverFor(anchor, h2h, form)
    frame = sortFrame([anchor, cover])
    kind = 'halvgardering'
    const why = [
      injuryRisk ? 'skador' : null,
      formAgainst ? 'svag form' : null,
      h2hThin ? 'tunt H2H' : null,
      h2hMixed ? 'blandad H2H' : null,
      !formConfirms ? 'form bekräftar inte spik' : null,
      !h2hSolid ? 'H2H räcker inte för spik' : null,
    ]
      .filter(Boolean)
      .slice(0, 3)
      .join(', ')
    steps.push(
      `Halvgardering ${frame.join('')} (${why || 'osäkerhet'}). Hellre gardering än ensam spik.`,
    )
    if (h2h.dominant === anchor) memoryInfluence = 'confirmed'
    else if (h2h.meetings > 0 && memoryInfluence === 'none') {
      memoryInfluence = 'weak'
    }
  }

  const resolved = forbidTwelve(
    match,
    frame,
    anchor,
    h2h.meetings ? h2h : null,
    formUncertain,
    steps,
  )
  frame = resolved.frame
  kind = resolved.kind

  return {
    frame,
    kind,
    favorite: anchor,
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

/** Risk score for shape ranking — higher = riskier (no odds). */
export function tipRiskScore(decision: TipDecision, match: MatchRow): number {
  let score = 0
  if (decision.kind === 'helgardering') score += 30
  else if (decision.kind === 'halvgardering') score += 15
  if (decision.memoryInfluence === 'broke_spike') score += 8
  if (decision.memoryInfluence === 'weak') score += 4
  if (!decision.h2h || decision.h2h.meetings < 2) score += 10
  else if (!decision.h2h.dominant) score += 6
  const inj = match.intel?.injuries?.length ?? 0
  score += Math.min(inj, 5) * 2
  const formH = match.intel?.formHome ?? []
  const formA = match.intel?.formAway ?? []
  if (formH.length < 3 && formA.length < 3) score += 5
  return score
}
