import type { MatchRow, Sign } from './types'

export type Streak = {
  kind: 'W' | 'L' | 'D' | null
  length: number
}

export type FootballContext = {
  streakHome: Streak
  streakAway: Streak
  restDaysHome: number | null
  restDaysAway: number | null
  /** Side with clearly more rest (≥2 days). */
  restLean: Sign | null
  /** Soft home lean when other signals tied. */
  homeLean: boolean
  rivalry: boolean
  h2hDepth: number
  leagueTier: 'top' | 'mid' | 'cup' | 'unknown'
  /** Plain Swedish notes for tips/explanations. */
  notes: string[]
  /** Net lean from football context alone: 1 / 2 / X / null */
  lean: Sign | null
}

const TOP_LEAGUES =
  /premier league|la liga|serie a|bundesliga|ligue 1|eredivisie|primeira|championship|allsvenskan|superettan|eliteserien|superliga/i
const CUP =
  /cup|pokal|fa cup|efl|copa|coupe|svenska cupen|conference|europa league|champions league|uefa/i

export function formStreak(form: string[]): Streak {
  if (!form.length) return { kind: null, length: 0 }
  const kind = form[0] === 'W' || form[0] === 'L' || form[0] === 'D' ? form[0] : null
  if (!kind) return { kind: null, length: 0 }
  let length = 0
  for (const r of form) {
    if (r !== kind) break
    length += 1
  }
  return { kind, length }
}

function daysBetween(isoA: string, isoB: string): number | null {
  const a = new Date(isoA).getTime()
  const b = new Date(isoB).getTime()
  if (Number.isNaN(a) || Number.isNaN(b)) return null
  return Math.round(Math.abs(b - a) / 86_400_000)
}

export function leagueTier(league: string): FootballContext['leagueTier'] {
  if (CUP.test(league)) return 'cup'
  if (TOP_LEAGUES.test(league)) return 'top'
  if (league && league !== 'Fotboll') return 'mid'
  return 'unknown'
}

/** Known derbies / rivalries only — deep H2H alone is not automatic derby. */
export function isRivalry(match: MatchRow, _h2hCount: number): boolean {
  const pair = `${match.home} ${match.away}`.toLowerCase()
  const derbies =
    /arsenal.*(?:tottenham|spurs)|(?:tottenham|spurs).*arsenal|liverpool.*everton|everton.*liverpool|man(?:chester)?\s*city.*man(?:chester)?\s*u|man(?:chester)?\s*u.*man(?:chester)?\s*city|inter.*milan|milan.*inter|real\s*madrid.*barcelona|barcelona.*real\s*madrid|atl(?:etico|ético).*real\s*madrid|real\s*madrid.*atl(?:etico|ético)|dortmund.*schalke|schalke.*dortmund|ajax.*feyenoord|feyenoord.*ajax|benfica.*porto|porto.*benfica|celtic.*rangers|rangers.*celtic|ai[k].*djurg|djurg.*ai[k]|hammarby.*djurg|djurg.*hammarby|göteborg.*malmö|malmö.*göteborg|roma.*lazio|lazio.*roma|west\s*ham.*tottenham|newcastle.*sunderland|sunderland.*newcastle/i
  return derbies.test(pair)
}

/**
 * Build football context from match + FotMob intel (no odds/folk).
 */
export function buildFootballContext(match: MatchRow): FootballContext {
  const intel = match.intel
  const formHome = intel?.formHome ?? []
  const formAway = intel?.formAway ?? []
  const streakHome = formStreak(formHome)
  const streakAway = formStreak(formAway)
  const h2hDepth = intel?.h2h?.length ?? 0
  const rivalry = isRivalry(match, h2hDepth)
  const tier = leagueTier(match.league)

  const kick = match.kickoffIso
  const lastHome = intel?.lastMatchIsoHome ?? null
  const lastAway = intel?.lastMatchIsoAway ?? null
  const restDaysHome =
    kick && lastHome ? daysBetween(lastHome, kick) : null
  const restDaysAway =
    kick && lastAway ? daysBetween(lastAway, kick) : null

  let restLean: Sign | null = null
  if (
    restDaysHome != null &&
    restDaysAway != null &&
    Math.abs(restDaysHome - restDaysAway) >= 2
  ) {
    restLean = restDaysHome > restDaysAway ? '1' : '2'
  }

  const notes: string[] = []

  if (streakHome.length >= 3 && streakHome.kind === 'W') {
    notes.push(
      `${match.home} har ${streakHome.length} raka segrar (formstreak).`,
    )
  } else if (streakHome.length >= 3 && streakHome.kind === 'L') {
    notes.push(
      `${match.home} har ${streakHome.length} raka förluster — varningssignal hemma.`,
    )
  }
  if (streakAway.length >= 3 && streakAway.kind === 'W') {
    notes.push(
      `${match.away} har ${streakAway.length} raka segrar på formraden.`,
    )
  } else if (streakAway.length >= 3 && streakAway.kind === 'L') {
    notes.push(
      `${match.away} har ${streakAway.length} raka förluster.`,
    )
  }

  if (restDaysHome != null && restDaysAway != null) {
    notes.push(
      `Vila: ${match.home} ${restDaysHome} d · ${match.away} ${restDaysAway} d sedan senaste redovisade match (FotMob).`,
    )
    if (restLean === '1') {
      notes.push(`${match.home} har tydligt mer vila — hemmafördel i belastning.`)
    } else if (restLean === '2') {
      notes.push(`${match.away} har tydligt mer vila.`)
    }
  }

  if (rivalry) {
    notes.push(
      'Känd rivalitet / derby — utfall mer oförutsägbara, gardera bredare.',
    )
  } else if (h2hDepth >= 6) {
    notes.push(
      `Djup H2H-historik (${h2hDepth} möten) — mer data, men inte automatiskt derby.`,
    )
  }

  if (tier === 'cup') {
    notes.push('Cup-/europakontext — mer skrällrisk än ligaspel.')
  } else if (tier === 'top') {
    notes.push(`Toppliga (${match.league}) — form och skador väger tungt.`)
  }

  // Soft home lean when no strong away streak and not cup chaos
  const homeLean =
    tier !== 'cup' &&
    !(streakAway.kind === 'W' && streakAway.length >= 3) &&
    !(streakHome.kind === 'L' && streakHome.length >= 3)

  if (homeLean && !rivalry) {
    notes.push('Hemmafördel i balanserad match (mjuk signal, inte odds).')
  }

  // Net lean from football-only signals
  let lean: Sign | null = null
  let score1 = homeLean ? 1 : 0
  let score2 = 0
  if (streakHome.kind === 'W' && streakHome.length >= 3) score1 += 2
  if (streakHome.kind === 'L' && streakHome.length >= 3) score1 -= 2
  if (streakAway.kind === 'W' && streakAway.length >= 3) score2 += 2
  if (streakAway.kind === 'L' && streakAway.length >= 3) score2 -= 2
  if (restLean === '1') score1 += 1
  if (restLean === '2') score2 += 1
  if (rivalry || tier === 'cup') {
    lean = null // uncertainty
  } else if (score1 >= score2 + 2) lean = '1'
  else if (score2 >= score1 + 2) lean = '2'

  return {
    streakHome,
    streakAway,
    restDaysHome,
    restDaysAway,
    restLean,
    homeLean,
    rivalry,
    h2hDepth,
    leagueTier: tier,
    notes,
    lean,
  }
}
