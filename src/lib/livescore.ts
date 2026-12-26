/**
 * LiveScore enrichment — primary tip underlag for Stryk/Euro; FotMob fills gaps.
 * Never drives picks from odds/folkstreck.
 */
import { teamsMatch } from './normalize'
import { classifySeverity } from './fotmob'
import type { InjurySeverity, MatchIntel, MatchRow, Sign } from './types'

const PROXY = '/api/livescore'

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
      status === 403 ||
      status === 429 ||
      res.headers.get('x-livescore-blocked') === '1'
    const text = await res.text()
    if (!res.ok) {
      return { data: null, status, blocked, detail: `HTTP ${status}` }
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

type LsTeam = { ID?: string; Id?: string; Nm?: string }
type LsEvent = {
  Eid?: string | number
  Esd?: number | string
  Eps?: string
  Esid?: number
  Tr1?: string | number
  Tr2?: string | number
  T1?: LsTeam[]
  T2?: LsTeam[]
  Pids?: Record<string, string>
}
type LsStage = {
  Sid?: string
  Snm?: string
  Cnm?: string
  Ccd?: string
  Events?: LsEvent[]
}
type LsDay = { Stages?: LsStage[] }

type LsInjured = {
  Fn?: string
  Ln?: string
  Rs?: string
  Rt?: number
}
type LsLineupSide = {
  Tnb?: number
  Fo?: number[]
  IS?: LsInjured[]
  Ps?: unknown[]
}
type LsLineups = { Eid?: string; Lu?: LsLineupSide[] }

const dayCache = new Map<string, Promise<LsDay | null>>()

function ymdFromKickoff(iso?: string): string {
  if (!iso) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Stockholm',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(new Date())
      .replace(/-/g, '')
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date(iso))
    .replace(/-/g, '')
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(4, 6))
  const d = Number(ymd.slice(6, 8))
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}${mm}${dd}`
}

function esdToIso(esd: number | string | undefined): string {
  const s = String(esd ?? '')
  if (s.length < 14) return ''
  const y = s.slice(0, 4)
  const mo = s.slice(4, 6)
  const d = s.slice(6, 8)
  const h = s.slice(8, 10)
  const mi = s.slice(10, 12)
  const se = s.slice(12, 14)
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${se}Z`).toISOString()
}

function formationStr(fo?: number[]): string | null {
  if (!fo?.length) return null
  return fo.join('-')
}

function playerName(p: LsInjured): string {
  return [p.Fn, p.Ln].filter(Boolean).join(' ').trim()
}

/** Stockholm tz offset hours for LiveScore date boundary (approx). */
function stockholmTzOffsetHours(d = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Stockholm',
    timeZoneName: 'shortOffset',
  }).formatToParts(d)
  const off = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+1'
  const m = off.match(/([+-]?\d+)/)
  return m ? Number(m[1]) : 1
}

export async function fetchLiveDayRaw(ymd: string): Promise<LsDay | null> {
  const key = ymd
  const hit = dayCache.get(key)
  if (hit) return hit
  const tz = stockholmTzOffsetHours()
  const p = (async () => {
    const res = await fetchJson<LsDay>(
      `/v1/api/app/date/soccer/${ymd}/${tz}?locale=en&countryCode=SE`,
    )
    if (res.blocked) return null
    return res.data
  })()
  dayCache.set(key, p)
  return p
}

function flattenEvents(day: LsDay | null): {
  event: LsEvent
  stage: LsStage
}[] {
  const out: { event: LsEvent; stage: LsStage }[] = []
  for (const st of day?.Stages ?? []) {
    for (const ev of st.Events ?? []) {
      if (ev?.Eid != null) out.push({ event: ev, stage: st })
    }
  }
  return out
}

function findEvent(
  days: (LsDay | null)[],
  home: string,
  away: string,
  kickoffIso?: string,
): { event: LsEvent; stage: LsStage } | null {
  const all = days.flatMap(flattenEvents)
  const kick = kickoffIso ? new Date(kickoffIso).getTime() : null
  let best: { event: LsEvent; stage: LsStage } | null = null
  let bestDelta = Infinity
  for (const row of all) {
    const hn = row.event.T1?.[0]?.Nm
    const an = row.event.T2?.[0]?.Nm
    if (!hn || !an) continue
    const same = teamsMatch(hn, home) && teamsMatch(an, away)
    const flip = teamsMatch(hn, away) && teamsMatch(an, home)
    if (!same && !flip) continue
    if (kick != null) {
      const iso = esdToIso(row.event.Esd)
      const t = iso ? new Date(iso).getTime() : NaN
      if (!Number.isFinite(t)) {
        if (!best) best = row
        continue
      }
      const d = Math.abs(t - kick)
      if (d < bestDelta) {
        bestDelta = d
        best = row
      }
    } else if (!best) {
      best = row
    }
  }
  return best
}

function resultLetter(
  ev: LsEvent,
  teamId: string,
): Sign | null {
  const hs = Number(ev.Tr1)
  const as = Number(ev.Tr2)
  if (!Number.isFinite(hs) || !Number.isFinite(as)) return null
  const homeId = String(ev.T1?.[0]?.ID ?? ev.T1?.[0]?.Id ?? '')
  const awayId = String(ev.T2?.[0]?.ID ?? ev.T2?.[0]?.Id ?? '')
  const homeWin = hs > as
  const awayWin = as > hs
  if (!homeWin && !awayWin) return 'X'
  if (teamId === homeId) return homeWin ? '1' : '2'
  if (teamId === awayId) return awayWin ? '1' : '2'
  return null
}

function formLetter(ev: LsEvent, teamId: string): string | null {
  const r = resultLetter(ev, teamId)
  if (r === '1') return 'W'
  if (r === '2') return 'L'
  if (r === 'X') return 'D'
  return null
}

async function recentFormForTeam(
  teamId: string,
  aroundYmd: string,
): Promise<{ form: string[]; lastIso: string | null }> {
  const form: string[] = []
  let lastIso: string | null = null
  for (let back = 1; back <= 10 && form.length < 6; back++) {
    const ymd = shiftYmd(aroundYmd, -back)
    const day = await fetchLiveDayRaw(ymd)
    for (const { event } of flattenEvents(day)) {
      const eps = (event.Eps ?? '').toUpperCase()
      if (eps !== 'FT' && eps !== 'AET' && eps !== 'AP') continue
      const homeId = String(event.T1?.[0]?.ID ?? '')
      const awayId = String(event.T2?.[0]?.ID ?? '')
      if (teamId !== homeId && teamId !== awayId) continue
      const letter = formLetter(event, teamId)
      if (!letter) continue
      form.push(letter)
      if (!lastIso) lastIso = esdToIso(event.Esd) || null
      if (form.length >= 6) break
    }
  }
  return { form, lastIso }
}

export type LiveEnrichment = {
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
  formationHome: string | null
  formationAway: string | null
  liveEventId: string | null
  liveHomeId: string | null
  liveAwayId: string | null
  /** True when the lineups endpoint returned a Lu list (injuries may be empty). */
  injuriesChecked: boolean
}

export function emptyLive(note: string): LiveEnrichment {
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
    formationHome: null,
    formationAway: null,
    liveEventId: null,
    liveHomeId: null,
    liveAwayId: null,
    injuriesChecked: false,
  }
}

function weightedForm(form: string[]): number | null {
  if (!form.length) return null
  let score = 0
  form.slice(0, 6).forEach((r, i) => {
    const w = 6 - i
    if (r === 'W') score += w
    else if (r === 'L') score -= w
  })
  return score / 3
}

function injuriesFromLineups(
  lu: LsLineups | null,
  homeName: string,
  awayName: string,
): MatchIntel['injuries'] {
  if (!lu?.Lu?.length) return []
  const out: MatchIntel['injuries'] = []
  for (const side of lu.Lu) {
    const isHome = side.Tnb === 1
    const team = isHome ? homeName : awayName
    const which: 'home' | 'away' = isHome ? 'home' : 'away'
    for (const p of side.IS ?? []) {
      const name = playerName(p)
      if (!name) continue
      const reason = p.Rs ?? ''
      let severity: InjurySeverity = classifySeverity('injury', reason)
      if (p.Rt === 4) severity = 'out'
      else if (p.Rt === 3) severity = 'doubt'
      out.push({
        team,
        name,
        detail: `LiveScore ${reason || 'saknas'}`,
        severity,
        side: which,
      })
    }
  }
  return out.slice(0, 16)
}

export async function fetchLiveEnrichment(
  match: Pick<MatchRow, 'home' | 'away' | 'kickoffIso'>,
): Promise<LiveEnrichment> {
  const ymd = ymdFromKickoff(match.kickoffIso)
  const days = await Promise.all([
    fetchLiveDayRaw(ymd),
    fetchLiveDayRaw(shiftYmd(ymd, -1)),
    fetchLiveDayRaw(shiftYmd(ymd, 1)),
  ])
  if (days.every((d) => !d)) {
    return emptyLive('LiveScore blockerad eller tom day-feed.')
  }
  const found = findEvent(days, match.home, match.away, match.kickoffIso)
  if (!found) {
    return emptyLive(
      `LiveScore hittade inte match (${match.home}–${match.away}).`,
    )
  }
  const eid = String(found.event.Eid)
  const homeId = String(found.event.T1?.[0]?.ID ?? '')
  const awayId = String(found.event.T2?.[0]?.ID ?? '')

  const [lineupsRes, formHome, formAway] = await Promise.all([
    fetchJson<LsLineups>(`/v1/api/app/lineups/soccer/${eid}?locale=en`),
    homeId ? recentFormForTeam(homeId, ymd) : Promise.resolve({ form: [], lastIso: null }),
    awayId ? recentFormForTeam(awayId, ymd) : Promise.resolve({ form: [], lastIso: null }),
  ])

  const lu = lineupsRes.data
  const injuriesChecked = Array.isArray(lu?.Lu)
  const injuries = injuriesFromLineups(lu, match.home, match.away)
  const homeSide = lu?.Lu?.find((s) => s.Tnb === 1)
  const awaySide = lu?.Lu?.find((s) => s.Tnb === 2)

  return {
    ok: true,
    note: `LiveScore event ${eid}: form ${formHome.form.length}+${formAway.form.length}, frånvaro ${injuriesChecked ? injuries.length : 'okänd'}, formation ${formationStr(homeSide?.Fo) ?? '–'}/${formationStr(awaySide?.Fo) ?? '–'}.`,
    formHome: formHome.form,
    formAway: formAway.form,
    formScoreHome: weightedForm(formHome.form),
    formScoreAway: weightedForm(formAway.form),
    lastMatchIsoHome: formHome.lastIso,
    lastMatchIsoAway: formAway.lastIso,
    h2h: [],
    injuries,
    formationHome: formationStr(homeSide?.Fo),
    formationAway: formationStr(awaySide?.Fo),
    liveEventId: eid,
    liveHomeId: homeId || null,
    liveAwayId: awayId || null,
    injuriesChecked,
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

/** LiveScore → MatchIntel (primary tip underlag). */
export function liveEnrichmentToIntel(live: LiveEnrichment): MatchIntel {
  return {
    source: 'LiveScore',
    sourceNote: live.note,
    injuries: live.injuries,
    formHome: live.formHome,
    formAway: live.formAway,
    formScoreHome: live.formScoreHome,
    formScoreAway: live.formScoreAway,
    lastMatchIsoHome: live.lastMatchIsoHome,
    lastMatchIsoAway: live.lastMatchIsoAway,
    h2h: live.h2h,
    formationHome: live.formationHome,
    formationAway: live.formationAway,
    fotmobMatchId: null,
    liveEventId: live.liveEventId,
    injuriesChecked: live.injuriesChecked,
  }
}

/**
 * FotMob only when LiveScore missed the fixture or lacks form/lineup signals.
 * Solid LiveScore (event + form and/or lineups) → skip FotMob.
 */
export function liveNeedsFotmob(live: LiveEnrichment): boolean {
  if (!live.ok || !live.liveEventId) return true
  if (!live.injuriesChecked) return true
  const formThin = live.formHome.length < 3 && live.formAway.length < 3
  const lineupThin =
    !live.formationHome &&
    !live.formationAway &&
    live.injuries.length === 0
  return formThin || lineupThin
}

/**
 * Merge FotMob into LiveScore-primary intel.
 * LiveScore wins form/formation/injuries when present; FotMob fills gaps + H2H.
 * Källor note order: LiveScore first, then FotMob.
 */
export function mergeFotmobIntoLive(
  liveIntel: MatchIntel,
  fotmob: MatchIntel,
): MatchIntel {
  const fotmobOk = fotmob.fotmobMatchId != null
  if (!fotmobOk) {
    return {
      ...liveIntel,
      source: liveIntel.liveEventId ? 'LiveScore' : liveIntel.source,
      sourceNote: `${liveIntel.sourceNote} · ${fotmob.sourceNote}`,
      injuriesChecked: Boolean(liveIntel.injuriesChecked),
    }
  }

  const useFmFormHome =
    liveIntel.formHome.length < 3 && fotmob.formHome.length >= 3
  const useFmFormAway =
    liveIntel.formAway.length < 3 && fotmob.formAway.length >= 3

  return {
    ...liveIntel,
    source: liveIntel.liveEventId ? 'LiveScore+FotMob' : 'FotMob',
    sourceNote: `${liveIntel.sourceNote} · ${fotmob.sourceNote}`,
    formHome: useFmFormHome ? fotmob.formHome : liveIntel.formHome,
    formAway: useFmFormAway ? fotmob.formAway : liveIntel.formAway,
    formScoreHome: useFmFormHome
      ? fotmob.formScoreHome
      : (liveIntel.formScoreHome ?? fotmob.formScoreHome),
    formScoreAway: useFmFormAway
      ? fotmob.formScoreAway
      : (liveIntel.formScoreAway ?? fotmob.formScoreAway),
    lastMatchIsoHome:
      liveIntel.lastMatchIsoHome ?? fotmob.lastMatchIsoHome,
    lastMatchIsoAway:
      liveIntel.lastMatchIsoAway ?? fotmob.lastMatchIsoAway,
    h2h: liveIntel.h2h.length ? liveIntel.h2h : fotmob.h2h,
    injuries: mergeInjuries(liveIntel.injuries, fotmob.injuries),
    formationHome: liveIntel.formationHome ?? fotmob.formationHome,
    formationAway: liveIntel.formationAway ?? fotmob.formationAway,
    fotmobMatchId: fotmob.fotmobMatchId,
    injuriesChecked: Boolean(
      liveIntel.injuriesChecked || fotmob.injuriesChecked,
    ),
  }
}

/** @deprecated Prefer liveEnrichmentToIntel + mergeFotmobIntoLive (LiveScore-first). */
export function mergeLiveIntoIntel(
  base: MatchIntel,
  live: LiveEnrichment,
): MatchIntel {
  const liveIntel = liveEnrichmentToIntel(live)
  if (!base.fotmobMatchId && !/fotmob/i.test(base.source)) {
    return liveIntel
  }
  return mergeFotmobIntoLive(liveIntel, base)
}
