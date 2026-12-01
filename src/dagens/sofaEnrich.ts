/**
 * SofaScore enrichment for Dagens matcher only (same source module as tip,
 * separate merge into DayIntel — does not call tip engine).
 */
import {
  fetchSofaEnrichment,
  type SofaEnrichment,
} from '../lib/sofascore'
import type { DayFixture, DayIntel, FactSource } from './types'

function nowIso(): string {
  return new Date().toISOString()
}

function sofaSources(sofa: SofaEnrichment, fixture: DayFixture): FactSource[] {
  const pair = `${fixture.home}–${fixture.away}`
  if (!sofa.ok) {
    return [
      {
        label: 'SofaScore',
        at: nowIso(),
        note: `${pair}: ${sofa.note}`,
      },
    ]
  }
  return [
    {
      label: 'SofaScore form/H2H',
      at: nowIso(),
      note: `${pair}: ${sofa.note}`,
    },
  ]
}

export function mergeSofaIntoDayIntel(
  intel: DayIntel,
  sofa: SofaEnrichment,
): DayIntel {
  const sources = [...intel.sources, ...sofaSources(sofa, intel.fixture)]

  if (!sofa.ok) {
    return { ...intel, sources, sofaNote: sofa.note, sofaEventId: null }
  }

  const formHome =
    intel.formHome.length >= 3 ? intel.formHome : sofa.formHome
  const formAway =
    intel.formAway.length >= 3 ? intel.formAway : sofa.formAway

  const injHome = new Set(intel.injuriesHome)
  const injAway = new Set(intel.injuriesAway)
  for (const i of sofa.injuries) {
    if (i.side === 'home') injHome.add(i.name)
    else injAway.add(i.name)
  }

  const h2hScores = [...intel.h2hScores]
  const seen = new Set(h2hScores.map((h) => `${h.ymd}|${h.hs}-${h.as}`))
  for (const m of sofa.h2h) {
    const [hs, as] = m.score.split(/[–-]/).map((x) => Number(x.trim()))
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue
    const key = `${m.ymd}|${hs}-${as}`
    if (seen.has(key)) continue
    seen.add(key)
    h2hScores.push({
      ymd: m.ymd,
      home: m.home,
      away: m.away,
      hs,
      as,
    })
  }

  return {
    ...intel,
    formHome,
    formAway,
    injuriesHome: [...injHome].slice(0, 8),
    injuriesAway: [...injAway].slice(0, 8),
    h2hScores: h2hScores.slice(0, 10),
    sources,
    sofaNote: sofa.note,
    sofaEventId: sofa.sofaEventId,
  }
}

/** Additive SofaScore merge into FotMob-based DayIntel (fetches SofaScore). */
export async function enrichDayIntelWithSofa(
  intel: DayIntel,
): Promise<DayIntel> {
  const f = intel.fixture
  const sofa = await fetchSofaEnrichment({
    home: f.home,
    away: f.away,
    kickoffIso: f.kickoffIso,
  })
  return mergeSofaIntoDayIntel(intel, sofa)
}

/** Parallel: FotMob day intel + SofaScore enrichment. */
export async function fetchDayIntelWithSofa(
  fixture: DayFixture,
  fetchDayIntel: (f: DayFixture) => Promise<DayIntel>,
): Promise<DayIntel> {
  const [base, sofa] = await Promise.all([
    fetchDayIntel(fixture),
    fetchSofaEnrichment({
      home: fixture.home,
      away: fixture.away,
      kickoffIso: fixture.kickoffIso,
    }),
  ])
  return mergeSofaIntoDayIntel(base, sofa)
}
