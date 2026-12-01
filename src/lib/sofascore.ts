/**
 * SofaScore enrichment (additive to FotMob / SvS).
 * Never drives picks from odds/folkstreck.
 */
import { teamsMatch } from './normalize'
import { classifySeverity, weightedFormScore } from './fotmob'
import type { InjurySeverity, MatchIntel, MatchRow, Sign } from './types'

const PROXY = '/api/sofascore'

type FetchResult<T> = {
  data: T | null
  status: number
  blocked: boolean
  detail: string | null
}

async function fetchJson<T>(path: string): Promise<FetchResult<T>> {
  try {
    const res = await fetch(`${PROXY}${path}`, {
      headers: { Accept: 'application/json' },
    })
    const status = res.status
    const blocked =
      status === 403 || res.headers.get('x-sofascore-blocked') === '1'
    const text = await res.text()
    if (!res.ok) {
      let reason = `HTTP ${status}`
      try {
        const err = JSON.parse(text) as { error?: { reason?: string } }
        if (err?.error?.reason) reason = `${status} ${err.error.reason}`
      } catch {
        /* keep reason */
      }
      return { data: null, status, blocked, detail: reason }
    }
    if (!text) {
      return { data: null, status, blocked, detail: 'tomt svar' }
    }
    return {
      data: JSON.parse(text) as T,
      status,
      blocked: false,
      detail: null,
    }
  } catch (err) {
    return {
      data: null,
      status: 0,
      blocked: false,
      detail: err instanceof Error ? err.message : String(err),
    }
  }
}

type SofaTeam = { id: number; name: string; slug?: string }
type SofaEvent = {
  id: number
  startTimestamp?: number
  homeTeam?: SofaTeam
  awayTeam?: SofaTeam
  homeScore?: { current?: number; display?: number }
  awayScore?: { current?: number; display?: number }
  status?: { type?: string; code?: number }
}

function scoreOf(side?: { current?: number; display?: number }): number | null {
  if (!side) return null
  if (typeof side.current === 'number') return side.current
  if (typeof side.display === 'number') return side.display
  return null
}

function resultForTeam(ev: SofaEvent, teamId: number): Sign | null {
  const hs = scoreOf(ev.homeScore)
  const as = scoreOf(ev.awayScore)
  if (hs == null || as == null) return null
  const homeWin = hs > as
  const awayWin = as > hs
  if (!homeWin && !awayWin) return 'X'
  if (ev.homeTeam?.id === teamId) return homeWin ? '1' : '2'
  if (ev.awayTeam?.id === teamId) return awayWin ? '1' : '2'
  return null
}

/** W/D/L from team's perspective for form strings. */
function formLetter(ev: SofaEvent, teamId: number): string | null {
  const r = resultForTeam(ev, teamId)
  if (r === '1') return 'W'
  if (r === '2') return 'L'
  if (r === 'X') return 'D'
  return null
}

async function searchTeam(
  name: string,
): Promise<{ team: SofaTeam | null; detail: string | null; blocked: boolean }> {
  const q = encodeURIComponent(name)
  const res = await fetchJson<{
    results?: { type?: string; entity?: SofaTeam }[]
  }>(`/api/v1/search/all?q=${q}`)
  if (!res.data?.results?.length) {
    return {
      team: null,
      detail: res.detail ?? 'inga träffar',
      blocked: res.blocked,
    }
  }
  const teams = res.data.results
    .filter((r) => r.type === 'team' && r.entity?.id && r.entity?.name)
    .map((r) => r.entity!)
  const exact = teams.find((t) => teamsMatch(t.name, name))
  return {
    team: exact ?? teams[0] ?? null,
    detail: null,
    blocked: false,
  }
}

async function lastEvents(teamId: number): Promise<SofaEvent[]> {
  const res = await fetchJson<{ events?: SofaEvent[] }>(
    `/api/v1/team/${teamId}/events/last/0`,
  )
  return res.data?.events ?? []
}

async function findEventId(
  homeId: number,
  awayId: number,
  kickoffIso?: string,
): Promise<number | null> {
  const pages = await Promise.all([
    fetchJson<{ events?: SofaEvent[] }>(
      `/api/v1/team/${homeId}/events/next/0`,
    ),
    fetchJson<{ events?: SofaEvent[] }>(
      `/api/v1/team/${homeId}/events/last/0`,
    ),
  ])
  const all = [
    ...(pages[0].data?.events ?? []),
    ...(pages[1].data?.events ?? []),
  ]
  const kick = kickoffIso ? new Date(kickoffIso).getTime() / 1000 : null
  let best: SofaEvent | null = null
  let bestDelta = Infinity
  for (const ev of all) {
    const hid = ev.homeTeam?.id
    const aid = ev.awayTeam?.id
    if (
      !(
        (hid === homeId && aid === awayId) ||
        (hid === awayId && aid === homeId)
      )
    )
      continue
    if (kick != null && ev.startTimestamp) {
      const d = Math.abs(ev.startTimestamp - kick)
      if (d < bestDelta) {
        bestDelta = d
        best = ev
      }
    } else if (!best) {
      best = ev
    }
  }
  return best?.id ?? null
}

type LineupMissing = {
  player?: { name?: string }
  type?: number | string
  reason?: number | string
}

async function fetchLineupInjuries(
  eventId: number,
  homeName: string,
  awayName: string,
): Promise<MatchIntel['injuries']> {
  const res = await fetchJson<{
    home?: { missingPlayers?: LineupMissing[] }
    away?: { missingPlayers?: LineupMissing[] }
  }>(`/api/v1/event/${eventId}/lineups`)
  if (!res.data) return []
  const out: MatchIntel['injuries'] = []
  const mapSide = (
    side: 'home' | 'away',
    team: string,
    list?: LineupMissing[],
  ) => {
    for (const p of list ?? []) {
      const name = p.player?.name
      if (!name) continue
      const reason = String(p.reason ?? p.type ?? '')
      let severity: InjurySeverity = 'minor'
      if (/suspen|red|ban/i.test(reason) || reason === '1') severity = 'out'
      else if (/injur|doubt/i.test(reason) || reason === '0') severity = 'out'
      else severity = classifySeverity('injury', reason)
      out.push({
        team,
        name,
        detail: `SofaScore ${reason || 'saknas'}`,
        severity,
        side,
      })
    }
  }
  mapSide('home', homeName, res.data.home?.missingPlayers)
  mapSide('away', awayName, res.data.away?.missingPlayers)
  return out
}

async function fetchH2h(
  eventId: number,
  wantHome: string,
  wantAway: string,
): Promise<MatchIntel['h2h']> {
  const res = await fetchJson<{
    teamDuel?: {
      events?: SofaEvent[]
    }
    events?: SofaEvent[]
  }>(`/api/v1/event/${eventId}/h2h`)
  const events = res.data?.teamDuel?.events ?? res.data?.events ?? []
  const h2h: MatchIntel['h2h'] = []
  for (const ev of events) {
    const hs = scoreOf(ev.homeScore)
    const as = scoreOf(ev.awayScore)
    const hn = ev.homeTeam?.name
    const an = ev.awayTeam?.name
    if (hs == null || as == null || !hn || !an) continue
    if (ev.status?.type && ev.status.type !== 'finished') continue
    let result: Sign =
      hs > as ? '1' : hs < as ? '2' : 'X'
    // Orient to tip home/away
    const same =
      teamsMatch(hn, wantHome) && teamsMatch(an, wantAway)
    const flipped =
      teamsMatch(hn, wantAway) && teamsMatch(an, wantHome)
    if (flipped) {
      result = result === '1' ? '2' : result === '2' ? '1' : 'X'
    } else if (!same) {
      continue
    }
    const ymd = ev.startTimestamp
      ? new Date(ev.startTimestamp * 1000).toISOString().slice(0, 10)
      : ''
    h2h.push({
      ymd,
      home: hn,
      away: an,
      score: `${hs}–${as}`,
      result,
    })
    if (h2h.length >= 8) break
  }
  return h2h
}

export type SofaEnrichment = {
  ok: boolean
  note: string
  formHome: string[]
  formAway: string[]
  formScoreHome: number | null
  formScoreAway: number | null
  lastMatchIsoHome: string | null
  lastMatchIsoAway: string | null
  h2h: MatchIntel['h2h']
  injuries: MatchIntel['injuries']
  sofaEventId: number | null
  sofaHomeId: number | null
  sofaAwayId: number | null
}

export function emptySofa(note: string): SofaEnrichment {
  return {
    ok: false,
    note,
    formHome: [],
    formAway: [],
    formScoreHome: null,
    formScoreAway: null,
    lastMatchIsoHome: null,
    lastMatchIsoAway: null,
    h2h: [],
    injuries: [],
    sofaEventId: null,
    sofaHomeId: null,
    sofaAwayId: null,
  }
}

function formFromEvents(events: SofaEvent[], teamId: number): {
  form: string[]
  lastIso: string | null
} {
  const finished = events.filter(
    (e) => !e.status?.type || e.status.type === 'finished',
  )
  const form: string[] = []
  let lastIso: string | null = null
  for (const ev of finished) {
    const letter = formLetter(ev, teamId)
    if (!letter) continue
    form.push(letter)
    if (!lastIso && ev.startTimestamp) {
      lastIso = new Date(ev.startTimestamp * 1000).toISOString()
    }
    if (form.length >= 6) break
  }
  return { form, lastIso }
}

export async function fetchSofaEnrichment(
  match: Pick<MatchRow, 'home' | 'away' | 'kickoffIso'>,
): Promise<SofaEnrichment> {
  const [homeRes, awayRes] = await Promise.all([
    searchTeam(match.home),
    searchTeam(match.away),
  ])
  if (homeRes.blocked || awayRes.blocked) {
    return emptySofa(
      `SofaScore blockerad (${homeRes.detail || awayRes.detail || '403'}) — form/H2H ej tillagda.`,
    )
  }
  const homeTeam = homeRes.team
  const awayTeam = awayRes.team
  if (!homeTeam || !awayTeam) {
    return emptySofa(
      `SofaScore hittade inte lag (${!homeTeam ? match.home : match.away}${homeRes.detail || awayRes.detail ? `; ${homeRes.detail || awayRes.detail}` : ''}).`,
    )
  }

  const [homeEvents, awayEvents] = await Promise.all([
    lastEvents(homeTeam.id),
    lastEvents(awayTeam.id),
  ])
  if (!homeEvents.length && !awayEvents.length) {
    return emptySofa(
      'SofaScore ingen event-data (proxy/block eller tomt svar).',
    )
  }

  const hf = formFromEvents(homeEvents, homeTeam.id)
  const af = formFromEvents(awayEvents, awayTeam.id)
  const eventId = await findEventId(
    homeTeam.id,
    awayTeam.id,
    match.kickoffIso,
  )

  let injuries: MatchIntel['injuries'] = []
  let h2h: MatchIntel['h2h'] = []
  if (eventId != null) {
    ;[injuries, h2h] = await Promise.all([
      fetchLineupInjuries(eventId, match.home, match.away),
      fetchH2h(eventId, match.home, match.away),
    ])
  }

  return {
    ok: true,
    note: `SofaScore team ${homeTeam.id}/${awayTeam.id}${eventId != null ? ` event ${eventId}` : ''}: form ${hf.form.length}+${af.form.length}, H2H ${h2h.length}, frånvaro ${injuries.length}.`,
    formHome: hf.form,
    formAway: af.form,
    formScoreHome: weightedFormScore(hf.form),
    formScoreAway: weightedFormScore(af.form),
    lastMatchIsoHome: hf.lastIso,
    lastMatchIsoAway: af.lastIso,
    h2h,
    injuries,
    sofaEventId: eventId,
    sofaHomeId: homeTeam.id,
    sofaAwayId: awayTeam.id,
  }
}

function mergeInjuries(
  a: MatchIntel['injuries'],
  b: MatchIntel['injuries'],
): MatchIntel['injuries'] {
  const key = (i: MatchIntel['injuries'][number]) =>
    `${i.side}:${i.name.toLowerCase()}`
  const map = new Map<string, MatchIntel['injuries'][number]>()
  for (const i of [...a, ...b]) {
    const k = key(i)
    if (!map.has(k)) map.set(k, i)
  }
  return [...map.values()].slice(0, 16)
}

function mergeH2h(
  a: MatchIntel['h2h'],
  b: MatchIntel['h2h'],
): MatchIntel['h2h'] {
  const key = (m: MatchIntel['h2h'][number]) =>
    `${m.ymd}|${m.score}|${m.result}`
  const map = new Map<string, MatchIntel['h2h'][number]>()
  for (const m of [...a, ...b]) {
    if (!map.has(key(m))) map.set(key(m), m)
  }
  return [...map.values()]
    .sort((x, y) => y.ymd.localeCompare(x.ymd))
    .slice(0, 10)
}

/** Merge SofaScore into existing FotMob intel (FotMob wins when both have form). */
export function mergeSofaIntoIntel(
  base: MatchIntel,
  sofa: SofaEnrichment,
): MatchIntel {
  const combinedSource =
    base.fotmobMatchId || /fotmob/i.test(base.source)
      ? 'FotMob+SofaScore'
      : 'SofaScore'

  if (!sofa.ok) {
    return {
      ...base,
      // Always mark SofaScore attempted so tip UI/sources show the label.
      source: combinedSource,
      sourceNote: `${base.sourceNote} · ${sofa.note}`,
    }
  }
  const useSofaForm =
    base.formHome.length < 3 && sofa.formHome.length >= 3
  const useSofaFormAway =
    base.formAway.length < 3 && sofa.formAway.length >= 3
  const formHome = useSofaForm ? sofa.formHome : base.formHome
  const formAway = useSofaFormAway ? sofa.formAway : base.formAway
  return {
    ...base,
    source: combinedSource,
    sourceNote: `${base.sourceNote} · ${sofa.note}`,
    formHome,
    formAway,
    formScoreHome: useSofaForm
      ? sofa.formScoreHome
      : base.formScoreHome ?? sofa.formScoreHome,
    formScoreAway: useSofaFormAway
      ? sofa.formScoreAway
      : base.formScoreAway ?? sofa.formScoreAway,
    lastMatchIsoHome:
      base.lastMatchIsoHome ?? sofa.lastMatchIsoHome,
    lastMatchIsoAway:
      base.lastMatchIsoAway ?? sofa.lastMatchIsoAway,
    h2h: mergeH2h(base.h2h, sofa.h2h),
    injuries: mergeInjuries(base.injuries, sofa.injuries),
    sofaEventId: sofa.sofaEventId,
  }
}
