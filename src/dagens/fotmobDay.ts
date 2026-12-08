/**
 * FotMob fetch for Dagens matcher only.
 * Does not import tip-engine fotmob/attachIntel.
 */
import { isBannedCompetition } from './leagues'
import { teamsMatch } from '../lib/normalize'
import type { DayFixture, DayIntel, FactSource } from './types'

const PROXY = '/api/fotmob'

function stockholmYmd(d = new Date()): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year')?.value
  const m = parts.find((p) => p.type === 'month')?.value
  const day = parts.find((p) => p.type === 'day')?.value
  return `${y}${m}${day}`
}

export function stockholmDateLabel(d = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(d)
}

export function todayYmdStockholm(): string {
  return stockholmYmd(new Date())
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${PROXY}${path}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`FotMob ${res.status} ${path}`)
  return res.json() as Promise<T>
}

type FmDayMatch = {
  id: number
  leagueId?: number
  time?: string
  home: { id: number; name: string; score?: number }
  away: { id: number; name: string; score?: number }
  status?: {
    utcTime?: string
    started?: boolean
    finished?: boolean
    cancelled?: boolean
  }
}

type FmDayLeague = {
  id?: number
  name?: string
  ccode?: string
  matches?: FmDayMatch[]
}

/** Stamp shown in OBSERVERA so prod/PWA cache can be verified. */
export const DAGENS_BUILD = '20261208c-livescore-elite'

/**
 * Dagens fixture list: LiveScore ONLY.
 * Never pad from FotMob day feed (that pulled in AFC/EFL Trophy).
 * Empty LiveScore → hard fail (prefer empty over junk).
 * FotMob still enriches match intel after selection via name lookup.
 */
export async function fetchDayFixtures(ymd?: string): Promise<DayFixture[]> {
  const date = ymd ?? todayYmdStockholm()
  const { fetchLiveDayFixtures } = await import('./liveDay')
  let live: DayFixture[]
  try {
    live = await fetchLiveDayFixtures(date)
  } catch (err) {
    throw new Error(
      `LiveScore day feed misslyckades (${err instanceof Error ? err.message : String(err)}). Ingen FotMob-fyllnad.`,
    )
  }
  if (!live.length) {
    throw new Error(
      'LiveScore day feed tom — Dagens avbryts (ingen FotMob-fyllnad med AFC/EFL Trophy).',
    )
  }
  return live
}

function nowIso(): string {
  return new Date().toISOString()
}

function src(label: string, note?: string): FactSource {
  return { label, at: nowIso(), note }
}

type TeamSeasonBits = {
  goalsFor: number | null
  goalsAgainst: number | null
  yellowPerMatch: number | null
  foulsPerMatch: number | null
  matchesPlayed: number | null
}

function readTeamSeason(statsTeams: unknown): TeamSeasonBits {
  const empty: TeamSeasonBits = {
    goalsFor: null,
    goalsAgainst: null,
    yellowPerMatch: null,
    foulsPerMatch: null,
    matchesPlayed: null,
  }
  if (!Array.isArray(statsTeams)) return empty
  const byStat = new Map<string, number>()
  for (const item of statsTeams) {
    if (!item || typeof item !== 'object') continue
    const rec = item as {
      stat?: string
      participant?: { value?: number }
    }
    if (rec.stat != null && typeof rec.participant?.value === 'number') {
      byStat.set(rec.stat, rec.participant.value)
    }
  }
  const gf = byStat.get('goals_team_match') ?? null
  const ga = byStat.get('goals_conceded_team_match') ?? null
  const fouls = byStat.get('fk_foul_lost_team') ?? null
  const yelTotal = byStat.get('total_yel_card_team') ?? null
  const xg = byStat.get('expected_goals_team') ?? null
  let matches: number | null = null
  if (gf != null && gf > 0 && xg != null && xg > 0) {
    matches = Math.max(1, Math.round(xg / gf))
  }
  let yelPm: number | null = null
  if (yelTotal != null && matches != null) yelPm = yelTotal / matches
  return {
    goalsFor: gf,
    goalsAgainst: ga,
    yellowPerMatch: yelPm,
    foulsPerMatch: fouls,
    matchesPlayed: matches,
  }
}

function parseForm(
  forms: {
    resultString?: string
    tooltipText?: {
      homeScore?: string
      awayScore?: string
      utcTime?: string
    }
  }[][],
): {
  formHome: string[]
  formAway: string[]
  formGoalsHome: number[]
  formGoalsAway: number[]
} {
  const homeRaw = [...(forms[0] ?? [])].reverse()
  const awayRaw = [...(forms[1] ?? [])].reverse()
  const formHome = homeRaw
    .slice(0, 6)
    .map((f) => f.resultString ?? '?')
    .filter(Boolean)
  const formAway = awayRaw
    .slice(0, 6)
    .map((f) => f.resultString ?? '?')
    .filter(Boolean)
  const goals = (raw: typeof homeRaw) =>
    raw.slice(0, 6).map((f) => {
      const hs = Number(f.tooltipText?.homeScore)
      const as = Number(f.tooltipText?.awayScore)
      if (!Number.isFinite(hs) || !Number.isFinite(as)) return 0
      return hs + as
    })
  return {
    formHome,
    formAway,
    formGoalsHome: goals(homeRaw),
    formGoalsAway: goals(awayRaw),
  }
}

function emptyDayIntel(
  fixture: DayFixture,
  sources: FactSource[],
  note?: string,
): DayIntel {
  return {
    fixture,
    formHome: [],
    formAway: [],
    formGoalsHome: [],
    formGoalsAway: [],
    h2hScores: [],
    injuriesHome: [],
    injuriesAway: [],
    formationHome: null,
    formationAway: null,
    referee: null,
    refereeYellowPerMatch: null,
    weather: null,
    temperature: null,
    goalsForHome: null,
    goalsAgainstHome: null,
    goalsForAway: null,
    goalsAgainstAway: null,
    yellowPerMatchHome: null,
    yellowPerMatchAway: null,
    foulsPerMatchHome: null,
    foulsPerMatchAway: null,
    tablePosHome: null,
    tablePosAway: null,
    sources: note
      ? [...sources, src('FotMob matchDetails', note)]
      : sources,
  }
}

async function resolveFotmobMatchId(fixture: DayFixture): Promise<{
  matchId: number | null
  homeId: number
  awayId: number
  note: string
}> {
  if (fixture.source !== 'livescore' && fixture.fotmobId > 0) {
    return {
      matchId: fixture.fotmobId,
      homeId: fixture.homeId,
      awayId: fixture.awayId,
      note: `date fixture ${fixture.fotmobId}`,
    }
  }
  // LiveScore event ids ≠ FotMob ids — resolve by team names on FotMob day feed
  const ymd =
    (fixture.kickoffIso || '').slice(0, 10).replace(/-/g, '') ||
    todayYmdStockholm()
  const dates = [
    ymd,
    stockholmYmd(new Date(Date.UTC(
      Number(ymd.slice(0, 4)),
      Number(ymd.slice(4, 6)) - 1,
      Number(ymd.slice(6, 8)) - 1,
    ))),
    stockholmYmd(new Date(Date.UTC(
      Number(ymd.slice(0, 4)),
      Number(ymd.slice(4, 6)) - 1,
      Number(ymd.slice(6, 8)) + 1,
    ))),
  ]
  for (const date of dates) {
    try {
      const day = await fetchJson<{ leagues?: FmDayLeague[] }>(
        `/api/data/matches?date=${date}`,
      )
      for (const lg of day.leagues ?? []) {
        for (const m of lg.matches ?? []) {
          const same =
            teamsMatch(m.home.name, fixture.home) &&
            teamsMatch(m.away.name, fixture.away)
          const flip =
            teamsMatch(m.home.name, fixture.away) &&
            teamsMatch(m.away.name, fixture.home)
          if (!same && !flip) continue
          return {
            matchId: m.id,
            homeId: same ? m.home.id : m.away.id,
            awayId: same ? m.away.id : m.home.id,
            note: `resolved LiveScore→FotMob matchId ${m.id}`,
          }
        }
      }
    } catch {
      /* try next date */
    }
  }
  return {
    matchId: null,
    homeId: fixture.homeId,
    awayId: fixture.awayId,
    note: `ingen FotMob-id för ${fixture.home}–${fixture.away}`,
  }
}

export async function fetchDayIntel(fixture: DayFixture): Promise<DayIntel> {
  const resolved = await resolveFotmobMatchId(fixture)
  const sources: FactSource[] = [
    src(
      fixture.source === 'livescore' ? 'LiveScore schedule' : 'FotMob matches',
      fixture.source === 'livescore'
        ? `event ${fixture.fotmobId}; ${resolved.note}`
        : resolved.note,
    ),
  ]
  if (resolved.matchId == null) {
    return emptyDayIntel(
      fixture,
      sources,
      'Ingen FotMob matchDetails — LiveScore-form/lineups används om tillgängligt.',
    )
  }

  const details = await fetchJson<{
    content?: {
      lineup?: {
        homeTeam?: {
          formation?: string
          unavailable?: { name: string; unavailability?: { type?: string } }[]
        }
        awayTeam?: {
          formation?: string
          unavailable?: { name: string; unavailability?: { type?: string } }[]
        }
      }
      matchFacts?: {
        teamForm?: {
          resultString?: string
          tooltipText?: {
            homeScore?: string
            awayScore?: string
            utcTime?: string
          }
        }[][]
        infoBox?: {
          Referee?: {
            text?: string
            stats?: { type?: string; value?: number; valueType?: string }[]
          }
          Tournament?: { leagueName?: string }
        }
      }
      h2h?: {
        matches?: {
          finished?: boolean
          status?: { finished?: boolean; scoreStr?: string }
          home?: { name?: string }
          away?: { name?: string }
          time?: { utcTime?: string }
        }[]
      }
      weather?: {
        description?: string
        temperature?: number
        defaultTitle?: string
      }
      table?: { teams?: unknown }
    }
  }>(`/api/data/matchDetails?matchId=${resolved.matchId}`)
  sources.push(src('FotMob matchDetails', `matchId ${resolved.matchId}`))

  const content = details.content ?? {}
  const lu = content.lineup
  const forms = parseForm(content.matchFacts?.teamForm ?? [])
  const ref = content.matchFacts?.infoBox?.Referee
  const yelStat = ref?.stats?.find(
    (s) => s.type === 'yellowCards' && s.valueType === 'perMatch',
  )
  const injuriesHome = (lu?.homeTeam?.unavailable ?? [])
    .map((p) => p.name)
    .slice(0, 6)
  const injuriesAway = (lu?.awayTeam?.unavailable ?? [])
    .map((p) => p.name)
    .slice(0, 6)

  const h2hScores: DayIntel['h2hScores'] = []
  for (const m of content.h2h?.matches ?? []) {
    const finished = m.status?.finished || m.finished
    const scoreStr = m.status?.scoreStr
    if (!finished || !scoreStr || !m.home?.name || !m.away?.name) continue
    const [hs, as] = scoreStr.split(/\s*-\s*/).map((x) => Number(x.trim()))
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue
    h2hScores.push({
      ymd: (m.time?.utcTime ?? '').slice(0, 10),
      home: m.home.name,
      away: m.away.name,
      hs,
      as,
    })
    if (h2hScores.length >= 8) break
  }

  let homeSeason = readTeamSeason(null)
  let awaySeason = readTeamSeason(null)
  try {
    const [ht, at] = await Promise.all([
      fetchJson<{ stats?: { teams?: unknown } }>(
        `/api/data/teams?id=${resolved.homeId}`,
      ),
      fetchJson<{ stats?: { teams?: unknown } }>(
        `/api/data/teams?id=${resolved.awayId}`,
      ),
    ])
    homeSeason = readTeamSeason(ht.stats?.teams)
    awaySeason = readTeamSeason(at.stats?.teams)
    sources.push(
      src('FotMob team stats', `${fixture.home} / ${fixture.away}`),
    )
  } catch {
    sources.push(
      src('FotMob team stats', 'kunde inte hämtas — form/H2H används'),
    )
  }

  // Table positions if present as nested league table on team pages — skip if opaque
  const tablePosHome: number | null = null
  const tablePosAway: number | null = null

  const weather = content.weather
  return {
    fixture,
    formHome: forms.formHome,
    formAway: forms.formAway,
    formGoalsHome: forms.formGoalsHome,
    formGoalsAway: forms.formGoalsAway,
    h2hScores,
    injuriesHome,
    injuriesAway,
    formationHome: lu?.homeTeam?.formation ?? null,
    formationAway: lu?.awayTeam?.formation ?? null,
    referee: ref?.text ?? null,
    refereeYellowPerMatch:
      typeof yelStat?.value === 'number' ? yelStat.value : null,
    weather: weather?.description ?? weather?.defaultTitle ?? null,
    temperature:
      typeof weather?.temperature === 'number' ? weather.temperature : null,
    goalsForHome: homeSeason.goalsFor,
    goalsAgainstHome: homeSeason.goalsAgainst,
    goalsForAway: awaySeason.goalsFor,
    goalsAgainstAway: awaySeason.goalsAgainst,
    yellowPerMatchHome: homeSeason.yellowPerMatch,
    yellowPerMatchAway: awaySeason.yellowPerMatch,
    foulsPerMatchHome: homeSeason.foulsPerMatch,
    foulsPerMatchAway: awaySeason.foulsPerMatch,
    tablePosHome,
    tablePosAway,
    sources,
  }
}

/** Candidate pool before quality filters (enough to often reach max 8 survivors). */
export const DAGENS_CANDIDATE_POOL = 20

/** Elite floor: UCL/UEL/UECL + top-5 (~90+). Never pad with junk. */
export const DAGENS_ELITE_MIN = 90
/** Secondary floor only when no elite slate exists today. */
export const DAGENS_STRONG_MIN = 85

/** Pick top N elite EU fixtures. Prefer fewer than padding with lower comps. */
export function pickCandidateFixtures(
  all: DayFixture[],
  limit = DAGENS_CANDIDATE_POOL,
): DayFixture[] {
  const open = all
    .filter(
      (f) =>
        !f.finished &&
        f.priority > 0 &&
        !isBannedCompetition(f.leagueName, '', f.home, f.away),
    )
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority
      return (a.kickoffIso || '').localeCompare(b.kickoffIso || '')
    })

  const elite = open.filter((f) => f.priority >= DAGENS_ELITE_MIN)
  if (elite.length > 0) return elite.slice(0, limit)

  // No UCL/top-5 slate — allow other strong EU (e.g. Eredivisie), still no junk
  const strong = open.filter((f) => f.priority >= DAGENS_STRONG_MIN)
  return strong.slice(0, limit)
}
