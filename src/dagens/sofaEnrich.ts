/**
 * SofaScore enrichment for Dagens matcher only (same source module as tip,
 * separate merge into DayIntel — does not call tip engine).
 */
import { fetchSofaEnrichment } from '../lib/sofascore'
import type { DayIntel } from './types'

function nowIso(): string {
  return new Date().toISOString()
}

/** Additive SofaScore merge into FotMob-based DayIntel. */
export async function enrichDayIntelWithSofa(
  intel: DayIntel,
): Promise<DayIntel> {
  const f = intel.fixture
  const sofa = await fetchSofaEnrichment({
    home: f.home,
    away: f.away,
    kickoffIso: f.kickoffIso,
  })

  const sources = [
    ...intel.sources,
    {
      label: 'SofaScore',
      at: nowIso(),
      note: sofa.note,
    },
  ]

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

  // Merge H2H scores from sofa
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
