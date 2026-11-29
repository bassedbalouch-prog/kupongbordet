import { flipSign, normalizeTeam } from './normalize'
import type { MatchIntel, MatchRow, Sign } from './types'

const PROXY = '/api/fotmob'

function ymdFromKickoff(iso?: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  // FotMob dates are local-ish; use Europe/Stockholm calendar day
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

function nameHit(a: string, b: string): boolean {
  const na = normalizeTeam(a)
  const nb = normalizeTeam(b)
  if (!na || !nb) return false
  return na === nb || na.includes(nb) || nb.includes(na)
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
    nameHit(homeName, wantHome) && nameHit(awayName, wantAway)
  const flipped =
    nameHit(homeName, wantAway) && nameHit(awayName, wantHome)
  const raw: Sign =
    homeScore > awayScore ? '1' : homeScore < awayScore ? '2' : 'X'
  if (sameWay) return raw
  if (flipped) return flipSign(raw)
  return raw
}

export async function fetchMatchIntel(
  match: MatchRow,
): Promise<MatchIntel | null> {
  const ymd =
    ymdFromKickoff(match.kickoffIso) ??
    // fallback: today Stockholm
    ymdFromKickoff(new Date().toISOString())
  if (!ymd) return null

  try {
    const day = await fetchJson<{
      leagues?: { matches?: FmMatch[] }[]
    }>(`/api/data/matches?date=${ymd}`)

    const candidates: FmMatch[] = []
    for (const lg of day.leagues ?? []) {
      for (const m of lg.matches ?? []) candidates.push(m)
    }

    const found = candidates.find(
      (m) =>
        (nameHit(m.home.name, match.home) &&
          nameHit(m.away.name, match.away)) ||
        (nameHit(m.home.name, match.away) &&
          nameHit(m.away.name, match.home)),
    )
    if (!found) {
      return {
        source: 'FotMob',
        sourceNote: `Ingen FotMob-match hittades för ${match.home}–${match.away} (${ymd}).`,
        injuries: [],
        formHome: [],
        formAway: [],
        h2h: [],
        formationHome: null,
        formationAway: null,
        fotmobMatchId: null,
      }
    }

    const details = await fetchJson<{
      content?: {
        lineup?: {
          homeTeam?: {
            name?: string
            formation?: string
            unavailable?: {
              name: string
              unavailability?: { type?: string; expectedReturn?: string }
            }[]
          }
          awayTeam?: {
            name?: string
            formation?: string
            unavailable?: {
              name: string
              unavailability?: { type?: string; expectedReturn?: string }
            }[]
          }
        }
        matchFacts?: {
          teamForm?: {
            resultString?: string
            score?: string
            home?: { name?: string }
            away?: { name?: string }
            tooltipText?: {
              homeTeam?: string
              awayTeam?: string
              homeScore?: string
              awayScore?: string
            }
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
    const injuries: MatchIntel['injuries'] = []
    for (const side of ['homeTeam', 'awayTeam'] as const) {
      const team = lu?.[side]
      const teamName = team?.name ?? (side === 'homeTeam' ? match.home : match.away)
      for (const p of team?.unavailable ?? []) {
        const t = p.unavailability?.type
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
          detail:
            [typeSv, p.unavailability?.expectedReturn]
              .filter(Boolean)
              .join(', ') || 'otillgänglig',
        })
      }
    }

    const forms = details.content?.matchFacts?.teamForm ?? []
    const formHome = (forms[0] ?? [])
      .slice(0, 5)
      .map((f) => f.resultString ?? '?')
      .filter(Boolean)
    const formAway = (forms[1] ?? [])
      .slice(0, 5)
      .map((f) => f.resultString ?? '?')
      .filter(Boolean)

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
      if (h2h.length >= 6) break
    }

    return {
      source: 'FotMob',
      sourceNote: `FotMob matchId ${found.id}. Skador/form/H2H från källan — inte egen modell.`,
      injuries: injuries.slice(0, 8),
      formHome,
      formAway,
      h2h,
      formationHome: lu?.homeTeam?.formation ?? null,
      formationAway: lu?.awayTeam?.formation ?? null,
      fotmobMatchId: found.id,
    }
  } catch (err) {
    return {
      source: 'FotMob',
      sourceNote: `Kunde inte hämta FotMob: ${err instanceof Error ? err.message : String(err)}`,
      injuries: [],
      formHome: [],
      formAway: [],
      h2h: [],
      formationHome: null,
      formationAway: null,
      fotmobMatchId: null,
    }
  }
}

export async function attachIntel(
  matches: MatchRow[],
): Promise<MatchRow[]> {
  // Limit parallel fetches
  const out: MatchRow[] = []
  const queue = [...matches]
  const workers = 3
  async function worker() {
    while (queue.length) {
      const m = queue.shift()!
      if (m.status === 'finished' && !m.odds['1']) {
        out.push({ ...m, intel: null })
        continue
      }
      const intel = await fetchMatchIntel(m)
      out.push({ ...m, intel })
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()))
  // restore original order
  const byNr = new Map(out.map((m) => [m.nr, m]))
  return matches.map((m) => byNr.get(m.nr) ?? m)
}
