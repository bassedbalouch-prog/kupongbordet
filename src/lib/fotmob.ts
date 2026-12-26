import { flipSign, teamsMatch } from './normalize'
import {
  fetchLiveEnrichment,
  liveEnrichmentToIntel,
  liveNeedsFotmob,
  mergeFotmobIntoLive,
} from './livescore'
import type { InjurySeverity, MatchIntel, MatchRow, Sign } from './types'

/** Tip-product PWA stamp — verify in prod JS after deploy. */
export const TIPS_BUILD = '20261226b-history-injuries'

const PROXY = '/api/fotmob'

function ymdFromKickoff(iso?: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year')?.value
  const m = parts.find((p) => p.type === 'month')?.value
  const day = parts.find((p) => p.type === 'day')?.value
  if (!y || !m || !day) return null
  return `${y}${m}${day}`
}

function shiftYmd(ymd: string, days: number): string {
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(4, 6)) - 1
  const d = Number(ymd.slice(6, 8))
  const dt = new Date(Date.UTC(y, m, d + days))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}${mm}${dd}`
}

type FmMatch = {
  id: number
  home: { name: string; id: number }
  away: { name: string; id: number }
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${PROXY}${path}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`FotMob ${res.status} ${path}`)
  return res.json() as Promise<T>
}

function orientResult(
  homeName: string,
  awayName: string,
  wantHome: string,
  wantAway: string,
  homeScore: number,
  awayScore: number,
): Sign {
  const sameWay =
    teamsMatch(homeName, wantHome) && teamsMatch(awayName, wantAway)
  const flipped =
    teamsMatch(homeName, wantAway) && teamsMatch(awayName, wantHome)
  const raw: Sign =
    homeScore > awayScore ? '1' : homeScore < awayScore ? '2' : 'X'
  if (sameWay) return raw
  if (flipped) return flipSign(raw)
  return raw
}

export function classifySeverity(
  type: string | undefined,
  expectedReturn: string | undefined,
): InjurySeverity {
  const t = (type ?? '').toLowerCase()
  const er = (expectedReturn ?? '').toLowerCase()
  if (t.includes('international') || t === 'internationalduty') return 'duty'
  if (/doubtful|osäker|questionable|late fitness/.test(er)) return 'doubt'
  if (/out for season|out for the season|indefinitely|several months|long[- ]term/.test(er))
    return 'out'
  if (/mid |late |early |january|february|march|april|may|june|july|august|september|october|november|december|202[6-9]/.test(er))
    return 'out'
  if (t === 'suspended' || t.includes('suspend')) return 'out'
  if (t === 'injury') return er ? 'out' : 'minor'
  return 'minor'
}

function severityWeight(s: InjurySeverity): number {
  if (s === 'out') return 3
  if (s === 'doubt') return 1
  if (s === 'minor') return 1
  return 0 // duty — show but don't tip-drive
}

/** Recent-weighted form: newest first entries get higher weight. */
export function weightedFormScore(form: string[]): number | null {
  if (form.length < 3) return null
  let score = 0
  let wSum = 0
  form.forEach((r, i) => {
    const w = form.length - i // newest (index 0) heaviest if we keep newest-first
    wSum += w
    if (r === 'W') score += w
    else if (r === 'L') score -= w
  })
  return wSum ? score / (wSum / form.length) : null
}

function emptyIntel(note: string): MatchIntel {
  return {
    source: 'FotMob',
    sourceNote: note,
    injuries: [],
    formHome: [],
    formAway: [],
    formScoreHome: null,
    formScoreAway: null,
    lastMatchIsoHome: null,
    lastMatchIsoAway: null,
    h2h: [],
    formationHome: null,
    formationAway: null,
    fotmobMatchId: null,
    liveEventId: null,
    injuriesChecked: false,
  }
}

async function findFotmobMatch(
  match: MatchRow,
  ymd: string,
): Promise<FmMatch | null> {
  const dates = [ymd, shiftYmd(ymd, -1), shiftYmd(ymd, 1)]
  for (const date of dates) {
    try {
      const day = await fetchJson<{
        leagues?: { matches?: FmMatch[] }[]
      }>(`/api/data/matches?date=${date}`)
      const candidates: FmMatch[] = []
      for (const lg of day.leagues ?? []) {
        for (const m of lg.matches ?? []) candidates.push(m)
      }
      const found = candidates.find(
        (m) =>
          (teamsMatch(m.home.name, match.home) &&
            teamsMatch(m.away.name, match.away)) ||
          (teamsMatch(m.home.name, match.away) &&
            teamsMatch(m.away.name, match.home)),
      )
      if (found) return found
    } catch {
      /* try next day */
    }
  }
  return null
}

export async function fetchMatchIntel(
  match: MatchRow,
): Promise<MatchIntel | null> {
  const ymd =
    ymdFromKickoff(match.kickoffIso) ??
    ymdFromKickoff(new Date().toISOString())
  if (!ymd) return null

  try {
    const found = await findFotmobMatch(match, ymd)
    if (!found) {
      return emptyIntel(
        `Ingen FotMob-match hittades för ${match.home}–${match.away} (${ymd} ±1 dag).`,
      )
    }

    const details = await fetchJson<{
      content?: {
        lineup?: {
          homeTeam?: {
            name?: string
            formation?: string
            unavailable?: {
              name: string
              unavailability?: {
                type?: string
                expectedReturn?: string
                expectedReturnDate?: string
              }
            }[]
          }
          awayTeam?: {
            name?: string
            formation?: string
            unavailable?: {
              name: string
              unavailability?: {
                type?: string
                expectedReturn?: string
                expectedReturnDate?: string
              }
            }[]
          }
        }
        matchFacts?: {
          teamForm?: {
            resultString?: string
            result?: number
            date?: { utcTime?: string }
          }[][]
        }
        h2h?: {
          summary?: number[]
          matches?: {
            finished?: boolean
            status?: { finished?: boolean; scoreStr?: string }
            home?: { name?: string }
            away?: { name?: string }
            time?: { utcTime?: string }
          }[]
        }
      }
    }>(`/api/data/matchDetails?matchId=${found.id}`)

    const lu = details.content?.lineup
    const injuriesChecked = !!(lu?.homeTeam || lu?.awayTeam)
    const injuries: MatchIntel['injuries'] = []
    for (const side of ['homeTeam', 'awayTeam'] as const) {
      const team = lu?.[side]
      const teamName =
        team?.name ?? (side === 'homeTeam' ? match.home : match.away)
      const sideLabel: 'home' | 'away' =
        side === 'homeTeam' ? 'home' : 'away'
      for (const p of team?.unavailable ?? []) {
        const t = p.unavailability?.type
        const er = p.unavailability?.expectedReturn
        const severity = classifySeverity(t, er)
        const typeSv =
          t === 'injury'
            ? 'skada'
            : t === 'suspended'
              ? 'avstängning'
              : t === 'internationalDuty' || t === 'international'
                ? 'landskamp'
                : t
        injuries.push({
          team: teamName,
          name: p.name,
          detail: [typeSv, er].filter(Boolean).join(', ') || 'otillgänglig',
          severity,
          side: sideLabel,
        })
      }
    }

    // Prefer tip-relevant injuries first (out > doubt > minor); keep duty for display
    injuries.sort(
      (a, b) => severityWeight(b.severity) - severityWeight(a.severity),
    )

    const forms = details.content?.matchFacts?.teamForm ?? []
    // FotMob returns oldest→newest; reverse so index 0 is most recent
    const formHomeRaw = [...(forms[0] ?? [])].reverse()
    const formAwayRaw = [...(forms[1] ?? [])].reverse()
    const formHome = formHomeRaw
      .slice(0, 6)
      .map((f) => f.resultString ?? '?')
      .filter(Boolean)
    const formAway = formAwayRaw
      .slice(0, 6)
      .map((f) => f.resultString ?? '?')
      .filter(Boolean)
    const lastMatchIsoHome = formHomeRaw[0]?.date?.utcTime ?? null
    const lastMatchIsoAway = formAwayRaw[0]?.date?.utcTime ?? null

    const h2h: MatchIntel['h2h'] = []
    for (const m of details.content?.h2h?.matches ?? []) {
      const finished = m.status?.finished || m.finished
      const scoreStr = m.status?.scoreStr
      if (!finished || !scoreStr || !m.home?.name || !m.away?.name) continue
      const [hs, as] = scoreStr.split(/\s*-\s*/).map((x) => Number(x.trim()))
      if (!Number.isFinite(hs) || !Number.isFinite(as)) continue
      const result = orientResult(
        m.home.name,
        m.away.name,
        match.home,
        match.away,
        hs,
        as,
      )
      h2h.push({
        ymd: (m.time?.utcTime ?? '').slice(0, 10),
        home: m.home.name,
        away: m.away.name,
        score: `${hs}–${as}`,
        result,
      })
      if (h2h.length >= 8) break
    }

    const tipInj = injuries.filter((i) => i.severity !== 'duty')
    return {
      source: 'FotMob',
      sourceNote: `FotMob matchId ${found.id}. ${tipInj.length} tipprelevant frånvaro (skada/avstängning); landskamp visas men styr inte tipset.`,
      injuries: injuries.slice(0, 12),
      formHome,
      formAway,
      formScoreHome: weightedFormScore(formHome),
      formScoreAway: weightedFormScore(formAway),
      lastMatchIsoHome,
      lastMatchIsoAway,
      h2h,
      formationHome: lu?.homeTeam?.formation ?? null,
      formationAway: lu?.awayTeam?.formation ?? null,
      fotmobMatchId: found.id,
      injuriesChecked,
    }
  } catch (err) {
    return emptyIntel(
      `Kunde inte hämta FotMob: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

export async function attachIntel(matches: MatchRow[]): Promise<MatchRow[]> {
  const out: MatchRow[] = []
  const queue = [...matches]
  const workers = 3
  async function worker() {
    while (queue.length) {
      const m = queue.shift()!
      // LiveScore first; FotMob only for gaps (never replaces SvS fixtures)
      const live = await fetchLiveEnrichment(m)
      let intel = liveEnrichmentToIntel(live)
      if (liveNeedsFotmob(live)) {
        const fotmob = await fetchMatchIntel(m)
        intel = mergeFotmobIntoLive(
          intel,
          fotmob ?? emptyIntel('Ingen FotMob-data.'),
        )
      }
      out.push({ ...m, intel })
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()))
  const byNr = new Map(out.map((m) => [m.nr, m]))
  return matches.map((m) => byNr.get(m.nr) ?? m)
}

/** True when a source actually returned lineup / unavailable players. */
export function injuriesKnown(
  intel: MatchIntel | null | undefined,
): boolean {
  if (!intel) return false
  if (typeof intel.injuriesChecked === 'boolean') return intel.injuriesChecked
  return intel.injuries.length > 0
}

/** Tip-driving injury load on a side (home=1, away=2). */
export function injuryLoad(
  intel: MatchIntel | null | undefined,
  side: 'home' | 'away',
): { weight: number; names: string[]; count: number } {
  if (!intel?.injuries?.length) return { weight: 0, names: [], count: 0 }
  const list = intel.injuries.filter(
    (i) => i.side === side && i.severity !== 'duty',
  )
  const weight = list.reduce((a, i) => a + severityWeight(i.severity), 0)
  return {
    weight,
    names: list.slice(0, 4).map((i) => i.name),
    count: list.length,
  }
}
