/** Types for Dagens matcher only — not shared with tip engine. */

export type MarketKind = 'spik' | 'halv' | 'maal_u35' | 'gula'

export type SpikPick = '1' | '2' | 'Ej rekommenderad'
export type HalvPick = '1X' | 'X2' | 'Ej rekommenderad'
export type MaalPick = 'U3.5' | 'Ej rekommenderad'
export type GulaPick = string // e.g. "U3.5 totalt" | "Ö3.5 totalt" | "Ej rekommenderad"

export type ProcessStepId =
  | 'OBSERVERA'
  | 'TOLKA'
  | 'UTMANA'
  | 'PRIORITERA'
  | 'UNDERKÄNN'
  | 'ANPASSA'

export type ProcessLogEntry = {
  step: ProcessStepId
  lines: string[]
}

export type FactSource = {
  label: string
  at: string // ISO
  note?: string
}

export type DayFixture = {
  /** FotMob match id, or LiveScore event id when source is livescore. */
  fotmobId: number
  home: string
  away: string
  homeId: number
  awayId: number
  leagueId: number
  leagueName: string
  countryCode: string
  kickoffIso: string
  started: boolean
  finished: boolean
  scoreHome: number | null
  scoreAway: number | null
  priority: number
  /** Fixture list origin — LiveScore used when FotMob day feed is blocked. */
  source?: 'fotmob' | 'livescore'
}

export type DayIntel = {
  fixture: DayFixture
  formHome: string[]
  formAway: string[]
  /** Recent form goal totals (home perspective of each form match). */
  formGoalsHome: number[]
  formGoalsAway: number[]
  h2hScores: { ymd: string; home: string; away: string; hs: number; as: number }[]
  injuriesHome: string[]
  injuriesAway: string[]
  formationHome: string | null
  formationAway: string | null
  referee: string | null
  refereeYellowPerMatch: number | null
  weather: string | null
  temperature: number | null
  goalsForHome: number | null
  goalsAgainstHome: number | null
  goalsForAway: number | null
  goalsAgainstAway: number | null
  yellowPerMatchHome: number | null
  yellowPerMatchAway: number | null
  foulsPerMatchHome: number | null
  foulsPerMatchAway: number | null
  tablePosHome: number | null
  tablePosAway: number | null
  sources: FactSource[]
  /** LiveScore enrichment note (additive). */
  liveNote?: string | null
  liveEventId?: string | null
}

export type MarketAssessment = {
  kind: MarketKind
  pick: string
  pct: number | null
  note: string
  weak: boolean
}

export type MatchAnalysis = {
  intel: DayIntel
  markets: {
    spik: MarketAssessment
    halv: MarketAssessment
    maal: MarketAssessment
    gula: MarketAssessment
  }
  /** Best primary market for ranking this match. */
  bestMarket: MarketKind
  robustness: number
  risk: 'låg' | 'medel' | 'hög'
  deathCondition: string
  rejected: boolean
  rejectReason: string | null
  challengeNotes: string[]
  shortBrief: string
}

export type DagensReport = {
  dateYmd: string
  dateLabel: string
  generatedAt: string
  processLog: ProcessLogEntry[]
  candidates: MatchAnalysis[]
  selected: MatchAnalysis[]
  /** Hard daily max (quality-filtered only). */
  targetCount: number
  /** Set when fewer than max pass filters (no weak padding). */
  shortfallNote: string | null
  sourcesSummary: string[]
}
