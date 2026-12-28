export type Product = 'stryktipset' | 'europatipset'
export type Sign = '1' | 'X' | '2'
export type FrameCell = Sign[]

export type MemoryMatch = {
  id: string
  product: Product
  drawNumber: string
  ymd: string
  home: string
  away: string
  folkSign: Sign | null
  folkPct: Partial<Record<Sign, number>>
  result: Sign
  score?: string
}

/** Snapshot of one coupon round so past facit can be reviewed in the app. */
export type SavedRoundMatch = {
  nr: number
  home: string
  away: string
  result?: Sign
  score?: string
}

export type SavedRound = {
  product: Product
  drawNumber: string
  ymd: string
  label: string
  drawState?: string
  matches: SavedRoundMatch[]
}

export type MatchOdds = {
  '1': number | null
  X: number | null
  '2': number | null
}

export type InjurySeverity = 'out' | 'doubt' | 'minor' | 'duty'

export type MatchIntel = {
  source: string
  sourceNote: string
  injuries: {
    team: string
    name: string
    detail: string
    severity: InjurySeverity
    side: 'home' | 'away'
  }[]
  formHome: string[]
  formAway: string[]
  /** Recent-weighted form score (wins−losses, recent heavier). */
  formScoreHome: number | null
  formScoreAway: number | null
  /** ISO of most recent listed form match (for rest-day calc). */
  lastMatchIsoHome: string | null
  lastMatchIsoAway: string | null
  h2h: {
    ymd: string
    home: string
    away: string
    score: string
    result: Sign
  }[]
  formationHome: string | null
  formationAway: string | null
  fotmobMatchId: number | null
  /** LiveScore event id when enrichment found a matching fixture. */
  liveEventId?: string | null
  /**
   * True when LiveScore (or FotMob fallback) actually returned a lineup /
   * unavailable list. False or missing means injury data was not checked.
   */
  injuriesChecked?: boolean
}

export type MatchRow = {
  nr: number
  home: string
  away: string
  league: string
  kickoff: string
  /** ISO kickoff for intel lookup */
  kickoffIso?: string
  odds: MatchOdds
  /** Display only — never used for tip picks */
  folkPct: Record<Sign, number>
  result?: Sign
  score?: string
  status: 'open' | 'finished' | 'closed'
  intel?: MatchIntel | null
  /** Live Swedish sign support for Europatipset. Display + tip blend only. */
  euroTips?: {
    counts: Record<Sign, number>
    sourceCount: number
    tips: { name: string; sign: string; url: string }[]
    fetchedAt: string
    sourcesRead: string[]
  } | null
}

export type Draw = {
  product: Product
  drawNumber: string
  label: string
  closeTime: string
  matches: MatchRow[]
  drawState?: string
  netSale?: string
  source?: 'live' | 'sample'
}

/** Spelvikter per match: 1/X/2 sum = 100 (Svenska Spel reducera fritt). */
export type WeightRow = Record<Sign, number>

export type TipDecision = {
  frame: FrameCell
  kind: 'spik' | 'halvgardering' | 'helgardering'
  favorite: Sign
  memoryInfluence: 'none' | 'confirmed' | 'broke_spike' | 'weak'
  steps: string[]
  h2h: H2HSummary | null
  intelNotes: string[]
  /** Visible card lines: saved facit lookup + injuries or H2H fallback. */
  cardLines?: string[]
}

export type H2HSummary = {
  meetings: number
  counts: Record<Sign, number>
  dominant: Sign | null
  recent: { ymd: string; home: string; away: string; result: Sign; score?: string }[]
}

export type SavedCoupon = {
  product: Product
  drawNumber: string
  frame: FrameCell[]
  locked: boolean
  savedAt: string
  results?: (Sign | null)[]
  scores?: (string | null)[]
}

export type OutcomeStat = {
  product: Product
  drawNumber: string
  matchNr: number
  home: string
  away: string
  tipped: FrameCell
  kind: TipDecision['kind']
  result: Sign
  hit: boolean
  recordedAt: string
  /** auto = facit-inlärning; demo = manuell simulering */
  source?: 'auto' | 'demo' | 'manual'
}
