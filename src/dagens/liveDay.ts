/**
 * LiveScore scheduled fixtures — primary Dagens day list (popular/EU first).
 */
import { leaguePriority } from './leagues'
import type { DayFixture } from './types'

const PROXY = '/api/livescore'

function stockholmTzOffsetHours(d = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Stockholm',
    timeZoneName: 'shortOffset',
  }).formatToParts(d)
  const off = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+1'
  const m = off.match(/([+-]?\d+)/)
  return m ? Number(m[1]) : 1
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

type LsEvent = {
  Eid?: string | number
  Esd?: number | string
  Eps?: string
  Tr1?: string | number
  Tr2?: string | number
  T1?: { ID?: string; Nm?: string }[]
  T2?: { ID?: string; Nm?: string }[]
}

type LsStage = {
  Sid?: string
  Snm?: string
  Scd?: string
  Cnm?: string
  Ccd?: string
  CompN?: string
  CompId?: string
  Events?: LsEvent[]
}

/** Minimum priority to keep in the European/popular pool (drops AFC/EFL Trophy). */
export const LIVE_POPULAR_MIN = 50

export async function fetchLiveDayFixtures(ymd: string): Promise<DayFixture[]> {
  const tz = stockholmTzOffsetHours()
  const res = await fetch(
    `${PROXY}/v1/api/app/date/soccer/${ymd}/${tz}?locale=en&countryCode=SE`,
    { headers: { Accept: 'application/json' } },
  )
  if (!res.ok) throw new Error(`LiveScore day ${res.status} ${ymd}`)
  const text = await res.text()
  if (!text) throw new Error(`LiveScore day empty ${ymd}`)
  const data = JSON.parse(text) as { Stages?: LsStage[] }
  const out: DayFixture[] = []
  for (const st of data.Stages ?? []) {
    const leagueName = st.Snm ?? 'Okänd liga'
    const competitionName = st.CompN || st.Cnm || ''
    const ccode = (st.Ccd || st.Cnm || '').toUpperCase()
    const leagueId = Number(st.CompId || st.Sid) || 0
    const pri = leaguePriority(leagueId, leagueName, ccode, competitionName)
    for (const ev of st.Events ?? []) {
      const home = ev.T1?.[0]?.Nm
      const away = ev.T2?.[0]?.Nm
      if (!home || !away || ev.Eid == null) continue
      // Skip youth sides even inside senior comps
      if (/\b(u19|u21|u23)\b/i.test(`${home} ${away}`)) continue
      const eps = (ev.Eps ?? '').toUpperCase()
      if (eps === 'CANC' || eps === 'POST' || eps === 'ABAN') continue
      const finished = eps === 'FT' || eps === 'AET' || eps === 'AP'
      const started =
        finished ||
        (!!eps && eps !== 'NS' && eps !== 'SCHEDULED' && eps !== 'TBD')
      const eidNum = Number(ev.Eid)
      out.push({
        fotmobId: Number.isFinite(eidNum) ? eidNum : 0,
        home,
        away,
        homeId: Number(ev.T1?.[0]?.ID) || 0,
        awayId: Number(ev.T2?.[0]?.ID) || 0,
        leagueId,
        leagueName: competitionName
          ? `${competitionName}: ${leagueName}`
          : leagueName,
        countryCode: ccode,
        kickoffIso: esdToIso(ev.Esd),
        started,
        finished,
        scoreHome:
          ev.Tr1 != null && ev.Tr1 !== '' ? Number(ev.Tr1) : null,
        scoreAway:
          ev.Tr2 != null && ev.Tr2 !== '' ? Number(ev.Tr2) : null,
        priority: pri,
        source: 'livescore',
      })
    }
  }
  out.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    return (a.kickoffIso || '').localeCompare(b.kickoffIso || '')
  })
  return out
}
