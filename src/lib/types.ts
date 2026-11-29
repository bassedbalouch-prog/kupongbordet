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

export type MatchOdds = {
  '1': number | null
  X: number | null
  '2': number | null
}

export type MatchRow = {
  nr: number
  home: string
  away: string
  league: string
  kickoff: string
  odds: MatchOdds
  folkPct: Record<Sign, number>
  result?: Sign
  score?: string
  status: 'open' | 'finished' | 'closed'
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
}
