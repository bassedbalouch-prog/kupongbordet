import { buildFootballContext } from './football'
import { injuriesKnown, injuryLoad, TIPS_BUILD } from './fotmob'
import { lastTeamMatch, lookupH2H, teamRecentForm } from './memory'
import type {
  FrameCell,
  H2HSummary,
  MatchIntel,
  MatchRow,
  MemoryMatch,
  Sign,
  TipDecision,
} from './types'

export type HedgeBias = {
  preferHedge: boolean
  spikeHitRate: number | null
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

/** Spik = ensam 1 eller 2. X får aldrig vara spik. */
export function isSpikFrame(frame: FrameCell): boolean {
  return frame.length === 1 && (frame[0] === '1' || frame[0] === '2')
}

/** Prefer 1/2 for a forced spik when the favorite is X. */
export function spikSignFromFavorite(
  favorite: Sign,
  h2h: H2HSummary | null,
): '1' | '2' {
  if (favorite === '1' || favorite === '2') return favorite
  if (h2h) {
    if (h2h.counts['1'] > h2h.counts['2']) return '1'
    if (h2h.counts['2'] > h2h.counts['1']) return '2'
  }
  return '1'
}

/** Cover sign when promoting sole X → half. */
export function coverForSoleX(
  favorite?: Sign | null,
  h2h?: H2HSummary | null,
): '1' | '2' {
  return spikSignFromFavorite(favorite === '1' || favorite === '2' ? favorite : 'X', h2h ?? null)
}

/** Rewrite sole-X cells to a half (X + side) so drafts never show Spik X. */
export function sanitizeFrameNoSpikX(
  cells: FrameCell[],
  favorites?: Sign[],
): FrameCell[] {
  return cells.map((cell, i) => {
    if (cell.length === 1 && cell[0] === 'X') {
      const cover = coverForSoleX(favorites?.[i] ?? null, null)
      return sortFrame(['X', cover])
    }
    return cell
  })
}

/**
 * Hard invariant: never emit kind=spik with sole X (or any X-only frame).
 * X-anchor → halv 1X/X2. Mislabeled multi-sign "spik" is reclassified.
 */
export function sanitizeDecisionNoSpikX(d: TipDecision): TipDecision {
  const frame = sortFrame(d.frame.length ? [...d.frame] : ['1', 'X'])
  const steps = d.steps.filter((s) => !/\bspik\s*X\b/i.test(s))

  if (frame.length === 1 && frame[0] === 'X') {
    const cover = coverForSoleX(d.favorite, d.h2h)
    const next = sortFrame(['X', cover])
    return {
      ...d,
      frame: next,
      kind: 'halvgardering',
      steps: [
        ...steps,
        `X spikas inte — halvgardering ${next.join('')} i stället.`,
      ],
    }
  }

  if (d.kind === 'spik') {
    if (!isSpikFrame(frame)) {
      const kind: TipDecision['kind'] =
        frame.length === 2 ? 'halvgardering' : 'helgardering'
      return { ...d, frame, kind, steps }
    }
    // Spik may only be sole 1 or 2
    return { ...d, frame, favorite: frame[0] as '1' | '2', steps }
  }

  return { ...d, frame, steps }
}

export function sanitizeDecisionsNoSpikX(
  decisions: TipDecision[],
): TipDecision[] {
  return decisions.map(sanitizeDecisionNoSpikX)
}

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

function sourceParts(
  intel: NonNullable<MatchRow['intel']>,
): { live: string | null; fotmob: string | null } {
  const parts = intel.sourceNote.split('·').map((s) => s.trim())
  const live =
    parts.find((p) => /^LiveScore\b/i.test(p)) ??
    (intel.liveEventId
      ? `LiveScore event ${intel.liveEventId}`
      : /LiveScore/i.test(intel.source)
        ? 'LiveScore anropad (ingen event-id).'
        : null)
  const fotmob =
    parts.find((p) => /^FotMob\b/i.test(p) || /fotmob matchId/i.test(p)) ??
    (intel.fotmobMatchId ? `FotMob matchId ${intel.fotmobMatchId}` : null)
  return { live, fotmob }
}

function intelNotes(match: MatchRow): string[] {
  const intel = match.intel
  const notes: string[] = []
  if (!intel) {
    notes.push('Lagunderlag (LiveScore/FotMob) inte inläst för den här matchen.')
    return notes
  }
  // Källor: LiveScore first, FotMob second when used
  const { live, fotmob } = sourceParts(intel)
  if (live) notes.push(live)
  if (fotmob) notes.push(fotmob)
  else if (!live) notes.push(intel.sourceNote)
  const srcLabel = intel.source || 'LiveScore'
  if (intel.formationHome || intel.formationAway) {
    notes.push(
      `Formation: ${match.home} ${intel.formationHome ?? '–'} · ${match.away} ${intel.formationAway ?? '–'} (${srcLabel}).`,
    )
  }
  if (intel.formHome.length || intel.formAway.length) {
    const hs =
      intel.formScoreHome != null
        ? ` (${intel.formScoreHome >= 0 ? '+' : ''}${intel.formScoreHome.toFixed(1)})`
        : ''
    const as =
      intel.formScoreAway != null
        ? ` (${intel.formScoreAway >= 0 ? '+' : ''}${intel.formScoreAway.toFixed(1)})`
        : ''
    notes.push(
      `Form (viktad, ${srcLabel}): ${match.home} ${intel.formHome.join(' ') || '–'}${hs} · ${match.away} ${intel.formAway.join(' ') || '–'}${as}.`,
    )
  }
  const tipInj = intel.injuries.filter((i) => i.severity !== 'duty')
  if (tipInj.length) {
    const list = tipInj
      .slice(0, 6)
      .map(
        (i) =>
          `${i.name} (${i.team}, ${i.detail}, ${i.severity === 'out' ? 'lång frånvaro' : i.severity === 'doubt' ? 'osäker' : 'mindre'})`,
      )
      .join('; ')
    notes.push(`Tipprelevant frånvaro (${srcLabel}): ${list}.`)
  } else if (injuriesKnown(intel)) {
    notes.push('Inga tipprelevanta skador/avstängningar i underlaget.')
  } else {
    notes.push(
      'Skade-/frånvarodata saknas — H2H från appminnet räcker för tipset.',
    )
  }
  const duty = intel.injuries.filter((i) => i.severity === 'duty')
  if (duty.length) {
    notes.push(
      `Landskamp (visas, styr inte tipset): ${duty
        .slice(0, 3)
        .map((i) => i.name)
        .join(', ')}.`,
    )
  }
  if (intel.h2h.length) {
    const c = { '1': 0, X: 0, '2': 0 } as Record<Sign, number>
    for (const m of intel.h2h) c[m.result] += 1
    notes.push(
      `H2H (${srcLabel}, orienterat hemma): ${intel.h2h.length} möten · 1:${c['1']} X:${c.X} 2:${c['2']}.`,
    )
  }
  const fb = buildFootballContext(match)
  for (const n of fb.notes) notes.push(n)
  return notes
}

function formLean(
  match: MatchRow,
  memoryForm?: {
    home: ReturnType<typeof teamRecentForm>
    away: ReturnType<typeof teamRecentForm>
  },
): {
  lean: Sign | null
  homeScore: number | null
  awayScore: number | null
  note: string | null
  gap: number
} {
  const intel = match.intel
  const intelThin =
    !intel || (intel.formHome.length < 3 && intel.formAway.length < 3)
  const useMemory =
    intelThin &&
    !!memoryForm &&
    (memoryForm.home.form.length >= 2 || memoryForm.away.form.length >= 2)
  if (!intel && !useMemory) {
    return { lean: null, homeScore: null, awayScore: null, note: null, gap: 0 }
  }
  const h = useMemory ? memoryForm!.home.form : (intel?.formHome ?? [])
  const a = useMemory ? memoryForm!.away.form : (intel?.formAway ?? [])
  const hs = useMemory ? memoryForm!.home.score : (intel?.formScoreHome ?? null)
  const as = useMemory ? memoryForm!.away.score : (intel?.formScoreAway ?? null)
  const src = useMemory ? 'sparat facit' : intel?.source || 'LiveScore'
  const note =
    h.length || a.length
      ? `Form (${src}, viktad): ${match.home} ${h.join(' ') || '–'}${hs != null ? ` (${hs >= 0 ? '+' : ''}${hs.toFixed(1)})` : ''} · ${match.away} ${a.join(' ') || '–'}${as != null ? ` (${as >= 0 ? '+' : ''}${as.toFixed(1)})` : ''}.`
      : null

  let lean: Sign | null = null
  let gap = 0
  if (hs != null && as != null) {
    gap = Math.abs(hs - as)
    // Stronger threshold using weighted scores
    if (hs >= as + 1.5) lean = '1'
    else if (as >= hs + 1.5) lean = '2'
  }
  return { lean, homeScore: hs, awayScore: as, note, gap }
}

function sideFormWeak(match: MatchRow, side: Sign): string | null {
  const intel = match.intel
  if (!intel || side === 'X') return null
  const form = side === '1' ? intel.formHome : intel.formAway
  const score = side === '1' ? intel.formScoreHome : intel.formScoreAway
  if (form.length < 4) return null
  const team = side === '1' ? match.home : match.away
  const src = intel.source || 'LiveScore'
  const wins = form.filter((r) => r === 'W').length
  if (wins === 0) {
    return `${team} har ingen seger i de ${form.length} senaste (${src}).`
  }
  if (score != null && score < -1) {
    return `${team} har svag viktad form ${score.toFixed(1)} (${form.join(' ')}, ${src}).`
  }
  if (wins <= 1 && form.filter((r) => r === 'L').length >= 2) {
    return `${team} har svag form (${form.join(' ')}, ${src}).`
  }
  return null
}

function sideFormStrong(match: MatchRow, side: Sign): boolean {
  const intel = match.intel
  if (!intel || side === 'X') return false
  const form = side === '1' ? intel.formHome : intel.formAway
  const score = side === '1' ? intel.formScoreHome : intel.formScoreAway
  if (form.length < 4) return false
  const wins = form.filter((r) => r === 'W').length
  const losses = form.filter((r) => r === 'L').length
  if (score != null && score >= 2.5 && losses <= 1) return true
  return wins >= 3 && losses <= 1
}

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
  // Never allow sole X as spik — promote to half with a side cover.
  if (frame.length === 1 && frame[0] === 'X') {
    const cover =
      h2h && h2h.counts['1'] !== h2h.counts['2']
        ? h2h.counts['1'] > h2h.counts['2']
          ? '1'
          : '2'
        : favorite === '1' || favorite === '2'
          ? favorite
          : '1'
    const next = sortFrame(['X', cover])
    steps.push(`X spikas inte — halvgardering ${next.join('')} i stället.`)
    return { frame: next, kind: 'halvgardering' }
  }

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

  const next = sortFrame([favorite, 'X'])
  steps.push(
    `12 är inte tillåten. ${check.reason} Halvgardering ${next.join('')} i stället.`,
  )
  return { frame: next, kind: 'halvgardering' }
}

function coverFor(
  anchor: Sign,
  h2h: H2HSummary,
  form: ReturnType<typeof formLean>,
): Sign {
  if (anchor === 'X') {
    if (h2h.counts['1'] >= h2h.counts['2'] && h2h.counts['1'] > 0) return '1'
    if (h2h.counts['2'] > h2h.counts['1']) return '2'
    if (form.lean === '1' || form.lean === '2') return form.lean
    return '1'
  }
  if (h2h.counts.X >= 1 || h2h.meetings < 2 || !h2h.dominant) return 'X'
  if (h2h.dominant !== anchor) return h2h.dominant
  if (form.lean && form.lean !== anchor) return form.lean
  return 'X'
}

/**
 * Tip engine: ZERO odds/folk. H2H + LiveScore-first injuries/form (+ FotMob gaps, optional learn bias).
 */
export function decideTip(
  match: MatchRow,
  memory: MemoryMatch[],
  bias: HedgeBias | null = null,
): TipDecision {
  const steps: string[] = []
  const notes = intelNotes(match)
  const localH2H = lookupH2H(memory, match.home, match.away)
  const h2h = mergeH2H(localH2H, match.intel)
  const memHome = teamRecentForm(memory, match.home)
  const memAway = teamRecentForm(memory, match.away)
  const form = formLean(match, { home: memHome, away: memAway })
  const football = buildFootballContext(match)
  const srcLabel = match.intel?.source || 'LiveScore'
  const absenceKnown = injuriesKnown(match.intel)
  const cardLines: string[] = []

  steps.push(
    `Tips BUILD ${TIPS_BUILD}: sparat facit + LiveScore först, FotMob vid luckor (skador/form/vila/liga) — odds används inte i tippvalet. Europatipset väger också in lästa svenska tecken.`,
  )
  if (match.intel) {
    const { live, fotmob } = sourceParts(match.intel)
    if (live) steps.push(live)
    if (fotmob) steps.push(fotmob)
  }

  if (bias?.preferHedge && bias.spikeHitRate != null) {
    steps.push(
      `Kalibrering från facit: spikar har träffat ${(bias.spikeHitRate * 100).toFixed(0)} % — hellre gardering tills spikarna bevisar sig.`,
    )
  }

  if (form.note) steps.push(form.note)
  for (const n of football.notes.slice(0, 3)) steps.push(n)

  if (h2h.meetings === 0) {
    steps.push(`Inga H2H-möten (minne/${srcLabel}) för dessa lag.`)
  } else {
    steps.push(
      `${h2h.meetings} H2H-möten: 1×${h2h.counts['1']}, X×${h2h.counts.X}, 2×${h2h.counts['2']}` +
        (h2h.dominant
          ? `. Dominant tecken: ${h2h.dominant}.`
          : '. Inget dominant tecken.'),
    )
    const lastMeet = h2h.recent[0]
    if (lastMeet) {
      steps.push(
        `Senaste sparade mötet: ${lastMeet.home}–${lastMeet.away} ${lastMeet.score ?? lastMeet.result} (${lastMeet.result}, ${lastMeet.ymd}).`,
      )
    }
  }

  const lastHome = lastTeamMatch(memory, match.home)
  const lastAway = lastTeamMatch(memory, match.away)
  if (lastHome) {
    const line = `${match.home} senast i minnet: ${lastHome.row.score ?? lastHome.row.result} mot ${lastHome.opponent} (${lastHome.row.result}, ${lastHome.row.ymd}).`
    steps.push(line)
    cardLines.push(line)
  }
  if (lastAway) {
    const line = `${match.away} senast i minnet: ${lastAway.row.score ?? lastAway.row.result} mot ${lastAway.opponent} (${lastAway.row.result}, ${lastAway.row.ymd}).`
    steps.push(line)
    cardLines.push(line)
  }
  if (memHome.form.length) {
    const line = `${match.home} sparad form: ${memHome.form.join(' ')}.`
    steps.push(line)
    cardLines.push(line)
  }
  if (memAway.form.length) {
    const line = `${match.away} sparad form: ${memAway.form.join(' ')}.`
    steps.push(line)
    cardLines.push(line)
  }
  if (!lastHome && !lastAway && h2h.meetings === 0) {
    steps.push('Inget sparat facit för de här lagen ännu.')
  }

  if (absenceKnown) {
    const homeAbs = injuryLoad(match.intel, 'home')
    const awayAbs = injuryLoad(match.intel, 'away')
    if (homeAbs.count || awayAbs.count) {
      const bits = [
        homeAbs.count
          ? `${match.home}: ${homeAbs.names.join(', ')}`
          : null,
        awayAbs.count
          ? `${match.away}: ${awayAbs.names.join(', ')}`
          : null,
      ].filter(Boolean)
      const line = `Frånvaro (${srcLabel}): ${bits.join(' · ')}.`
      steps.push(line)
      cardLines.push(line)
    } else {
      const line = `Frånvaro kollad (${srcLabel}): inga listade spelare borta.`
      steps.push(line)
      cardLines.push(line)
    }
  } else {
    const h2hBit =
      localH2H.meetings > 0
        ? `${localH2H.meetings} H2H-möten i appminnet (1×${localH2H.counts['1']} X×${localH2H.counts.X} 2×${localH2H.counts['2']})`
        : h2h.meetings > 0
          ? `${h2h.meetings} H2H-möten`
          : 'senaste sparade resultaten'
    const line = `Skade-/frånvarodata saknas — tipset går på H2H från appminnet (${h2hBit}).`
    steps.push(line)
    cardLines.push(line)
  }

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
    steps.push(
      `Ankare från form (${form.note?.includes('sparat facit') ? 'sparat facit' : srcLabel}): ${anchor} (gap ${form.gap.toFixed(1)}).`,
    )
  } else if (!absenceKnown && localH2H.meetings > 0) {
    const top = (['1', 'X', '2'] as Sign[]).sort(
      (a, b) => localH2H.counts[b] - localH2H.counts[a],
    )[0]
    anchor = top === 'X' ? (localH2H.counts['1'] >= localH2H.counts['2'] ? '1' : '2') : top
    memoryInfluence = 'weak'
    steps.push(
      `Frånvaro saknas — ankare från H2H i appminnet: ${anchor} (${localH2H.counts[anchor]}/${localH2H.meetings}).`,
    )
  } else if (football.lean) {
    anchor = football.lean
    steps.push(
      `Ankare från fotbollskontext (streak/vila/hemma): ${anchor}.`,
    )
  } else {
    anchor = football.homeLean ? '1' : '1'
    steps.push(
      'Inget tydligt H2H-/formankare — mjuk hemmafördel och bred gardering.',
    )
  }

  const side: 'home' | 'away' | null =
    anchor === '1' ? 'home' : anchor === '2' ? 'away' : null
  const oppSide: 'home' | 'away' | null =
    anchor === '1' ? 'away' : anchor === '2' ? 'home' : null
  const inj = side ? injuryLoad(match.intel, side) : { weight: 0, names: [], count: 0 }
  const injOpp = oppSide
    ? injuryLoad(match.intel, oppSide)
    : { weight: 0, names: [], count: 0 }

  if (inj.count) {
    steps.push(
      `Frånvaro på ankaret (${inj.count}, belastning ${inj.weight}): ${inj.names.join(', ') || '–'} (${srcLabel}).`,
    )
  }
  if (injOpp.count && injOpp.weight >= inj.weight + 2) {
    steps.push(
      `Motståndaren har tyngre frånvaro (belastning ${injOpp.weight}) — stödjer ankaret ${anchor}.`,
    )
  }

  const formWeak = sideFormWeak(match, anchor)
  if (formWeak) steps.push(formWeak)

  const injuryRisk = inj.weight >= 2
  const injuryHeavy = inj.weight >= 5 || inj.count >= 3
  const formAgainst = !!formWeak || (form.lean != null && form.lean !== anchor)
  const formConfirms = sideFormStrong(match, anchor) && !formAgainst
  const h2hSolid = h2h.dominant === anchor && h2h.meetings >= 3
  const h2hThin = h2h.meetings < 2
  const h2hMixed = h2h.meetings >= 2 && !h2h.dominant
  const formUncertain =
    form.lean == null ||
    (form.homeScore != null &&
      form.awayScore != null &&
      Math.abs(form.homeScore - form.awayScore) < 1.5)
  const footballChaos = football.rivalry || football.leagueTier === 'cup'
  // Missing injury lists must not block the tip; H2H from app memory is enough.
  const h2hEnoughWithoutInjuries =
    !absenceKnown && (localH2H.meetings > 0 || h2h.meetings > 0)
  const streakAgainst =
    (anchor === '1' &&
      football.streakHome.kind === 'L' &&
      football.streakHome.length >= 3) ||
    (anchor === '2' &&
      football.streakAway.kind === 'L' &&
      football.streakAway.length >= 3)
  const restAgainst =
    football.restLean != null && football.restLean !== anchor

  const riskFlags = [
    injuryRisk,
    formAgainst,
    h2hThin && !h2hEnoughWithoutInjuries,
    h2hMixed,
    formUncertain && !h2hSolid && !h2hEnoughWithoutInjuries,
    !!(bias?.preferHedge),
    footballChaos,
    streakAgainst,
    restAgainst,
  ].filter(Boolean).length

  let frame: FrameCell
  let kind: TipDecision['kind']

  const spikeOk =
    anchor !== 'X' &&
    h2hSolid &&
    formConfirms &&
    !injuryRisk &&
    !formAgainst &&
    !h2hMixed &&
    !footballChaos &&
    !streakAgainst &&
    !bias?.preferHedge &&
    riskFlags === 0

  if (spikeOk) {
    frame = [anchor]
    kind = 'spik'
    steps.push(
      `Spik ${anchor}: H2H + form håller, utan derby/cup/skaderisk.`,
    )
  } else if (anchor === 'X' && riskFlags === 0 && !bias?.preferHedge) {
    // Draw lean is never a spik — always at least half.
    const cover = coverFor(anchor, h2h, form)
    frame = sortFrame([anchor, cover])
    kind = 'halvgardering'
    steps.push(
      `Ankare X spikas inte — halvgardering ${frame.join('')}.`,
    )
  } else if (
    injuryHeavy ||
    footballChaos ||
    riskFlags >= 3 ||
    (h2hThin && formUncertain && !h2hEnoughWithoutInjuries) ||
    (h2hMixed && injuryRisk)
  ) {
    frame = ['1', 'X', '2']
    kind = 'helgardering'
    const why = footballChaos
      ? football.rivalry
        ? 'derby/rival-H2H'
        : 'cupkontext'
      : injuryHeavy
        ? `tung frånvarobelastning (${inj.weight}) på ankaret`
        : streakAgainst
          ? 'negativ formstreak på ankaret'
          : `${riskFlags} risksignaler`
    steps.push(`Osäkerhet — ${why} → helgardering 1X2.`)
    if (h2h.meetings > 0 && memoryInfluence === 'none') {
      memoryInfluence = 'weak'
    }
  } else if (h2h.dominant && form.lean && form.lean !== h2h.dominant) {
    const a = h2h.dominant
    const b = form.lean
    frame = sortFrame([a, b === a ? 'X' : b])
    kind = 'halvgardering'
    memoryInfluence = 'broke_spike'
    steps.push(
      `H2H (${a}) och form (${form.lean}) pekar olika → halvgardering ${frame.join('')}.`,
    )
  } else if (injuryRisk) {
    const cover = coverFor(anchor, h2h, form)
    frame = sortFrame([anchor, cover])
    kind = 'halvgardering'
    steps.push(
      `Skadebelastning på ankaret → halvgardering ${frame.join('')} (inte spik).`,
    )
    if (h2h.dominant === anchor) memoryInfluence = 'confirmed'
    else if (h2h.meetings > 0) memoryInfluence = 'weak'
  } else {
    const cover = coverFor(anchor, h2h, form)
    frame = sortFrame([anchor, cover])
    kind = 'halvgardering'
    const why = [
      formAgainst ? 'svag form' : null,
      h2hThin ? 'tunt H2H' : null,
      h2hMixed ? 'blandad H2H' : null,
      bias?.preferHedge ? 'facit säger gardera' : null,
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

  const lastContradictsSpike =
    kind === 'spik' &&
    ((anchor === '1' && lastHome?.teamSign === '2') ||
      (anchor === '2' && lastAway?.teamSign === '2'))
  if (lastContradictsSpike) {
    const cover = coverFor(anchor, h2h, form)
    frame = sortFrame([anchor, cover === anchor ? 'X' : cover])
    kind = 'halvgardering'
    memoryInfluence = 'broke_spike'
    const who = anchor === '1' ? match.home : match.away
    steps.push(
      `${who} förlorade senast i sparat facit — spiken bryts till halvgardering ${frame.join('')}.`,
    )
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

  const blended = applyEuroTipSupport(
    match,
    {
      frame,
      kind,
      favorite: anchor,
      memoryInfluence,
      steps,
      h2h: h2h.meetings ? h2h : null,
      intelNotes: notes,
      cardLines,
    },
  )

  return sanitizeDecisionNoSpikX(blended)
}

/**
 * Europatipset only: Swedish written tips are support, not the sole input.
 * Used for both Europatipset and Stryktipset when live signs were read.
 */
export function applyEuroTipSupport(
  match: MatchRow,
  decision: TipDecision,
): TipDecision {
  const support = match.euroTips
  if (!support || support.sourceCount <= 0) {
    if (support) {
      return {
        ...decision,
        steps: [
          ...decision.steps,
          'Svenska tips: inga läsbara tecken — tipset går på appens analys.',
        ],
      }
    }
    return decision
  }

  const steps = [...decision.steps]
  const names = support.tips
    .map((t) => `${t.name} ${t.sign}`)
    .join(', ')
  steps.push(
    `Svenska tips (${support.sourceCount} källor): 1:${support.counts['1']} X:${support.counts.X} 2:${support.counts['2']}. ${names}.`,
  )

  let frame = [...decision.frame]
  let kind = decision.kind
  const n = support.sourceCount
  const half = Math.max(1, Math.ceil(n / 2))
  const ranked = (['1', 'X', '2'] as Sign[]).sort(
    (a, b) => support.counts[b] - support.counts[a] || a.localeCompare(b),
  )
  const top = ranked[0]
  const topCount = support.counts[top]
  const uniqueTop =
    support.counts[ranked[1]] < topCount ? top : null

  // A spike needs tip support when sources were read. Tips never make sole X.
  if (kind === 'spik' && frame.length === 1) {
    const spike = frame[0]
    const spikeCount = support.counts[spike]
    const rival = ranked.find((s) => s !== spike && support.counts[s] > spikeCount)
    if (spikeCount < half || rival) {
      const extra =
        rival && rival !== 'X'
          ? rival
          : uniqueTop && uniqueTop !== spike
            ? uniqueTop
            : spike === '1'
              ? 'X'
              : 'X'
      frame = sortFrame([spike, extra === spike ? 'X' : extra])
      if (frame.length === 1) frame = sortFrame([spike, 'X'])
      kind = 'halvgardering'
      steps.push(
        `Spiken ${spike} saknar tillräckligt tippstöd (${spikeCount}/${n}) — halvgardering ${frame.join('')}.`,
      )
    }
  }

  // Add a sign that at least half the read sources include, without dropping the app sign.
  for (const s of ['1', 'X', '2'] as Sign[]) {
    if (support.counts[s] >= half && !frame.includes(s) && frame.length < 3) {
      frame = sortFrame([...frame, s])
      steps.push(
        `Tipstöd för ${s} (${support.counts[s]}/${n}) läggs till appens ${decision.frame.join('')}.`,
      )
    }
  }

  if (uniqueTop && uniqueTop !== 'X' && !frame.includes(uniqueTop) && frame.length < 3) {
    frame = sortFrame([...frame, uniqueTop])
    steps.push(
      `Tydligast tippstöd är ${uniqueTop} (${topCount}/${n}) — tecknet tas med tillsammans med analysen.`,
    )
  }

  if (frame.length === 1 && frame[0] === 'X') {
    const cover = decision.favorite === '2' ? '2' : '1'
    frame = sortFrame(['X', cover])
  }

  kind =
    frame.length === 1 && (frame[0] === '1' || frame[0] === '2')
      ? 'spik'
      : frame.length === 2
        ? 'halvgardering'
        : 'helgardering'

  return {
    ...decision,
    frame,
    kind,
    steps,
  }
}

export function buildFrame(
  matches: MatchRow[],
  memory: MemoryMatch[],
  bias: HedgeBias | null = null,
): TipDecision[] {
  return sanitizeDecisionsNoSpikX(
    matches.map((m) => decideTip(m, memory, bias)),
  )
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

export function tipRiskScore(decision: TipDecision, match: MatchRow): number {
  let score = 0
  if (decision.kind === 'helgardering') score += 30
  else if (decision.kind === 'halvgardering') score += 15
  if (decision.memoryInfluence === 'broke_spike') score += 8
  if (decision.memoryInfluence === 'weak') score += 4
  if (!decision.h2h || decision.h2h.meetings < 2) score += 10
  else if (!decision.h2h.dominant) score += 6
  const home = injuryLoad(match.intel, 'home').weight
  const away = injuryLoad(match.intel, 'away').weight
  score += Math.min(home + away, 12)
  const formH = match.intel?.formHome ?? []
  const formA = match.intel?.formAway ?? []
  if (formH.length < 3 && formA.length < 3) score += 5
  return score
}
