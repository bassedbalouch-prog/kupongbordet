import { sanitizeFrameNoSpikX } from './tips'
import type { HistoryGap } from './svs'
import type {
  MemoryMatch,
  OutcomeStat,
  SavedCoupon,
  SavedRound,
  TipDecision,
} from './types'

const KEYS = {
  memory: 'kb2:minne:v1',
  coupons: 'kb2:kupong:v1',
  outcomes: 'kb2:utfall:v1',
  draft: 'kb2:draft:v1',
  onboarded: 'kb2:onboarded:v1',
  learned: 'kb2:learned:v1',
  rounds: 'kb2:rounds:v1',
  history: 'kb2:history:v1',
} as const

export type HistoryCoverage = {
  missing: HistoryGap[]
  oldest: Partial<Record<string, string | null>>
  newest: Partial<Record<string, string | null>>
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJSON(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
}

export function loadMemory(): MemoryMatch[] {
  return readJSON<MemoryMatch[]>(KEYS.memory, [])
}

export function saveMemory(rows: MemoryMatch[]) {
  writeJSON(KEYS.memory, rows)
}

export function loadRounds(): SavedRound[] {
  return readJSON<SavedRound[]>(KEYS.rounds, [])
}

export function saveRounds(rows: SavedRound[]) {
  writeJSON(KEYS.rounds, rows)
}

export function loadHistoryCoverage(): HistoryCoverage {
  return readJSON<HistoryCoverage>(KEYS.history, {
    missing: [],
    oldest: {},
    newest: {},
  })
}

export function saveHistoryCoverage(coverage: HistoryCoverage) {
  writeJSON(KEYS.history, coverage)
}

export function loadCoupons(): SavedCoupon[] {
  return readJSON<SavedCoupon[]>(KEYS.coupons, [])
}

export function saveCoupon(coupon: SavedCoupon) {
  const all = loadCoupons().filter(
    (c) =>
      !(c.product === coupon.product && c.drawNumber === coupon.drawNumber),
  )
  all.push(coupon)
  writeJSON(KEYS.coupons, all)
}

export function getCoupon(
  product: string,
  drawNumber: string,
): SavedCoupon | undefined {
  return loadCoupons().find(
    (c) => c.product === product && c.drawNumber === drawNumber,
  )
}

export function loadOutcomes(): OutcomeStat[] {
  return readJSON<OutcomeStat[]>(KEYS.outcomes, [])
}

export function recordOutcomes(stats: OutcomeStat[]) {
  const existing = loadOutcomes()
  const key = (s: OutcomeStat) =>
    `${s.product}:${s.drawNumber}:${s.matchNr}`
  const map = new Map(existing.map((s) => [key(s), s]))
  for (const s of stats) map.set(key(s), s)
  writeJSON(KEYS.outcomes, [...map.values()])
}

export type DraftState = {
  product: string
  drawNumber: string
  frame: TipDecision['frame'][]
  decisionsMeta?: { kind: TipDecision['kind']; memoryInfluence: TipDecision['memoryInfluence'] }[]
}

export function loadDraft(): DraftState | null {
  const draft = readJSON<DraftState | null>(KEYS.draft, null)
  if (!draft?.frame?.length) return draft
  return {
    ...draft,
    frame: sanitizeFrameNoSpikX(draft.frame),
  }
}

export function saveDraft(draft: DraftState) {
  writeJSON(KEYS.draft, {
    ...draft,
    frame: sanitizeFrameNoSpikX(draft.frame),
  })
}

export function isOnboarded(): boolean {
  return localStorage.getItem(KEYS.onboarded) === '1'
}

export function setOnboarded() {
  localStorage.setItem(KEYS.onboarded, '1')
}

export function loadLearnedDraws(): string[] {
  return readJSON<string[]>(KEYS.learned, [])
}

export function markDrawLearned(key: string) {
  const all = loadLearnedDraws()
  if (!all.includes(key)) {
    all.push(key)
    writeJSON(KEYS.learned, all.slice(-80))
  }
}

export function accuracySummary(outcomes: OutcomeStat[]) {
  const real = outcomes.filter((o) => o.source !== 'demo')
  const use = real.length ? real : outcomes
  const total = use.length
  const hits = use.filter((o) => o.hit).length
  const byKind = {
    spik: { n: 0, hits: 0 },
    halvgardering: { n: 0, hits: 0 },
    helgardering: { n: 0, hits: 0 },
  }
  for (const o of use) {
    byKind[o.kind].n += 1
    if (o.hit) byKind[o.kind].hits += 1
  }
  const autoRounds = new Set(
    outcomes.filter((o) => o.source === 'auto').map((o) => `${o.product}:${o.drawNumber}`),
  ).size
  return {
    total,
    hits,
    pct: total ? (hits / total) * 100 : 0,
    byKind,
    autoRounds,
    demoOnly: real.length === 0 && outcomes.length > 0,
  }
}
