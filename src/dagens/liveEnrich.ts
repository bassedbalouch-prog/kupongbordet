/**
 * LiveScore enrichment for Dagens matcher only (same source module as tip,
 * separate merge into DayIntel — does not call tip engine).
 */
import {
  fetchLiveEnrichment,
  type LiveEnrichment,
} from '../lib/livescore'
import type { DayFixture, DayIntel, FactSource } from './types'

function nowIso(): string {
  return new Date().toISOString()
}

function liveSources(live: LiveEnrichment, fixture: DayFixture): FactSource[] {
  const pair = `${fixture.home}–${fixture.away}`
  if (!live.ok) {
    return [
      {
        label: 'LiveScore',
        at: nowIso(),
        note: `${pair}: ${live.note}`,
      },
    ]
  }
  return [
    {
      label: 'LiveScore form/lineups',
      at: nowIso(),
      note: `${pair}: ${live.note}`,
    },
  ]
}

export function mergeLiveIntoDayIntel(
  intel: DayIntel,
  live: LiveEnrichment,
): DayIntel {
  const sources = [...intel.sources, ...liveSources(live, intel.fixture)]

  if (!live.ok) {
    return { ...intel, sources, liveNote: live.note, liveEventId: null }
  }

  const formHome =
    intel.formHome.length >= 3 ? intel.formHome : live.formHome
  const formAway =
    intel.formAway.length >= 3 ? intel.formAway : live.formAway

  const injHome = new Set(intel.injuriesHome)
  const injAway = new Set(intel.injuriesAway)
  for (const i of live.injuries) {
    if (i.side === 'home') injHome.add(i.name)
    else injAway.add(i.name)
  }

  return {
    ...intel,
    formHome,
    formAway,
    injuriesHome: [...injHome].slice(0, 8),
    injuriesAway: [...injAway].slice(0, 8),
    formationHome: intel.formationHome ?? live.formationHome,
    formationAway: intel.formationAway ?? live.formationAway,
    sources,
    liveNote: live.note,
    liveEventId: live.liveEventId,
  }
}

/** Parallel: FotMob day intel + LiveScore enrichment. */
export async function fetchDayIntelWithLive(
  fixture: DayFixture,
  fetchDayIntel: (f: DayFixture) => Promise<DayIntel>,
): Promise<DayIntel> {
  const [base, live] = await Promise.all([
    fetchDayIntel(fixture),
    fetchLiveEnrichment({
      home: fixture.home,
      away: fixture.away,
      kickoffIso: fixture.kickoffIso,
    }),
  ])
  return mergeLiveIntoDayIntel(base, live)
}
