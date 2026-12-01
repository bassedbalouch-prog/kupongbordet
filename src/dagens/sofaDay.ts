/**
 * SofaScore scheduled fixtures for Dagens (fallback when FotMob day feed fails).
 */
import { leaguePriority } from './leagues'
import type { DayFixture } from './types'

const PROXY = '/api/sofascore'

function ymdToIsoDate(ymd: string): string {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
}

type SofaEvent = {
  id: number
  startTimestamp?: number
  homeTeam?: { id?: number; name?: string }
  awayTeam?: { id?: number; name?: string }
  homeScore?: { current?: number }
  awayScore?: { current?: number }
  status?: { type?: string; code?: number }
  tournament?: {
    name?: string
    category?: { name?: string; alpha2?: string; flag?: string }
    uniqueTournament?: { id?: number; name?: string }
  }
}

export async function fetchSofaDayFixtures(ymd: string): Promise<DayFixture[]> {
  const date = ymdToIsoDate(ymd)
  const res = await fetch(
    `${PROXY}/api/v1/sport/football/scheduled-events/${date}`,
    { headers: { Accept: 'application/json' } },
  )
  if (!res.ok) {
    throw new Error(`SofaScore day ${res.status} ${date}`)
  }
  const text = await res.text()
  if (!text) throw new Error(`SofaScore day empty ${date}`)
  const data = JSON.parse(text) as { events?: SofaEvent[] }
  const out: DayFixture[] = []
  for (const ev of data.events ?? []) {
    const home = ev.homeTeam?.name
    const away = ev.awayTeam?.name
    if (!home || !away || !ev.id) continue
    const st = (ev.status?.type ?? '').toLowerCase()
    if (st === 'cancelled' || st === 'postponed') continue
    const leagueName =
      ev.tournament?.uniqueTournament?.name ||
      ev.tournament?.name ||
      'Okänd liga'
    const ccode = (
      ev.tournament?.category?.alpha2 ||
      ev.tournament?.category?.flag ||
      ''
    ).toUpperCase()
    const leagueId = ev.tournament?.uniqueTournament?.id ?? 0
    const kickoffIso = ev.startTimestamp
      ? new Date(ev.startTimestamp * 1000).toISOString()
      : ''
    const finished = st === 'finished' || st === 'ended'
    const started =
      finished || st === 'inprogress' || st === 'live' || st === '1sthalf' || st === '2ndhalf'
    out.push({
      fotmobId: ev.id,
      home,
      away,
      homeId: ev.homeTeam?.id ?? 0,
      awayId: ev.awayTeam?.id ?? 0,
      leagueId,
      leagueName,
      countryCode: ccode,
      kickoffIso,
      started,
      finished,
      scoreHome: ev.homeScore?.current ?? null,
      scoreAway: ev.awayScore?.current ?? null,
      priority: leaguePriority(leagueId, leagueName, ccode),
      source: 'sofascore',
    })
  }
  out.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    return (a.kickoffIso || '').localeCompare(b.kickoffIso || '')
  })
  return out
}
