import { buildFootballContext } from './football'
import { injuryLoad } from './fotmob'
import type {
  FrameCell,
  MatchRow,
  Sign,
  TipDecision,
  WeightRow,
} from './types'

const SIGNS: Sign[] = ['1', 'X', '2']

function orderedAllowed(allowed: Sign[]): Sign[] {
  return SIGNS.filter((s) => allowed.includes(s))
}

function emptyWeights(): WeightRow {
  return { '1': 0, X: 0, '2': 0 }
}

/**
 * Pull conviction shares toward an even split so every selected sign
 * keeps a real slice. Ranking still follows conviction among the frame.
 */
export function temperSelectionParts(parts: number[]): number[] {
  const n = parts.length
  if (n <= 1) return parts.map((p) => Math.max(1, p))
  const cleaned = parts.map((p) => (p > 0 ? p : 0))
  const sum = cleaned.reduce((a, b) => a + b, 0)
  const raw = sum > 0 ? cleaned.map((p) => p / sum) : cleaned.map(() => 1 / n)
  const even = 1 / n
  const pull = n === 2 ? 0.5 : 0.35
  return raw.map((s) => even * pull + s * (1 - pull))
}

/** Build a weight row: unselected = 0, selected sum to 100, last selected gets remainder. */
export function rowFromSelectedParts(
  allowed: Sign[],
  parts: number[],
): WeightRow {
  const w = emptyWeights()
  const ordered = orderedAllowed(allowed)
  if (!ordered.length) return w
  if (ordered.length === 1) {
    w[ordered[0]] = 100
    return w
  }
  const ints = allocate100(parts)
  let used = 0
  ordered.forEach((s, idx) => {
    if (idx === ordered.length - 1) {
      w[s] = Math.max(1, 100 - used)
    } else {
      const remainSlots = ordered.length - 1 - idx
      const maxHere = Math.max(1, 100 - used - remainSlots)
      const v = Math.max(1, Math.min(maxHere, ints[idx] ?? 1))
      w[s] = v
      used += v
    }
  })
  const last = ordered[ordered.length - 1]
  const sum = ordered.reduce((a, s) => a + w[s], 0)
  if (sum !== 100) w[last] = Math.max(1, w[last] + (100 - sum))
  const sum2 = ordered.reduce((a, s) => a + w[s], 0)
  if (sum2 !== 100) w[ordered[0]] += 100 - sum2
  return w
}

/**
 * Snap a row onto the current frame: unselected signs = 0,
 * selected signs keep relative mass and sum to 100.
 */
export function alignWeightRow(row: WeightRow, allowed: Sign[]): WeightRow {
  const ordered = orderedAllowed(allowed)
  if (!ordered.length) return emptyWeights()
  if (ordered.length === 1) {
    const w = emptyWeights()
    w[ordered[0]] = 100
    return w
  }
  const mass = ordered.map((s) => Math.max(0, row[s] ?? 0))
  const total = mass.reduce((a, b) => a + b, 0)
  if (total <= 0) return rowFromSelectedParts(ordered, ordered.map(() => 1))
  return rowFromSelectedParts(ordered, mass)
}

export function alignWeightsToFrame(
  weights: WeightRow[],
  frame: FrameCell[],
): WeightRow[] {
  return frame.map((cell, i) =>
    alignWeightRow(weights[i] ?? emptyWeights(), cell ?? []),
  )
}

/** Valid manual range for a selected sign given how many signs are in the frame. */
export function weightInputBounds(allowed: Sign[]): { min: number; max: number } {
  const n = orderedAllowed(allowed).length
  if (n <= 1) return { min: 100, max: 100 }
  return { min: 1, max: 100 - (n - 1) }
}

/**
 * Largest-remainder allocation to integers summing to 100.
 * Matches old Kupongbordet `ke()`.
 */
export function allocate100(parts: number[]): number[] {
  const cleaned = parts.map((p) => (p > 0 ? p : 0))
  const sum = cleaned.reduce((a, b) => a + b, 0)
  if (sum <= 0) {
    const n = cleaned.length || 1
    const each = Math.floor(100 / n)
    const out = cleaned.map(() => each)
    let rest = 100 - each * n
    for (let i = 0; i < out.length && rest > 0; i++) {
      out[i] += 1
      rest -= 1
    }
    return out
  }
  const scaled = cleaned.map((p) => (100 * p) / sum)
  const floors = scaled.map((p) => Math.floor(p))
  let rem = 100 - floors.reduce((a, b) => a + b, 0)
  const order = scaled
    .map((p, i) => ({ i, frac: p - Math.floor(p) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
  const out = floors.slice()
  for (let i = 0; i < order.length && rem > 0; i++) {
    out[order[i].i] += 1
    rem -= 1
  }
  return out
}

function formScoreForSign(match: MatchRow, sign: Sign): number {
  const intel = match.intel
  if (!intel || sign === 'X') return 0
  const scored =
    sign === '1' ? intel.formScoreHome : intel.formScoreAway
  if (scored != null) return scored
  const form = sign === '1' ? intel.formHome : intel.formAway
  if (form.length < 3) return 0
  return (
    form.filter((r) => r === 'W').length - form.filter((r) => r === 'L').length
  )
}

/**
 * Conviction raw score for a selected sign — H2H + tip anchor + FotMob.
 * Never uses odds or folkstreck.
 */
export function convictionScore(
  match: MatchRow,
  decision: TipDecision | undefined,
  sign: Sign,
): number {
  let score = 8 // floor so every selected sign stays > 0 after allocate100

  const fav = decision?.favorite
  if (fav === sign) score += 55

  const h2h = decision?.h2h
  if (h2h) {
    score += (h2h.counts[sign] ?? 0) * 14
    if (h2h.dominant === sign) score += 28
    if (sign === 'X' && h2h.counts.X >= 1) score += 6
  }

  if (sign === '1' || sign === '2') {
    const fs = formScoreForSign(match, sign)
    score += Math.max(-12, Math.min(24, fs * 8))
    const side = sign === '1' ? 'home' : 'away'
    const inj = injuryLoad(match.intel, side)
    score -= Math.min(36, inj.weight * 8)
  } else {
    // X: mild boost when form is even / no dominant H2H
    const hs = formScoreForSign(match, '1')
    const as = formScoreForSign(match, '2')
    if (Math.abs(hs - as) <= 1) score += 10
    if (!h2h?.dominant) score += 8
  }

  if (decision?.memoryInfluence === 'confirmed' && fav === sign) score += 12
  if (decision?.memoryInfluence === 'broke_spike' && fav === sign) score += 6

  // Kind softens overconfidence on hedges
  if (decision?.kind === 'helgardering' && fav === sign) score -= 8
  if (decision?.kind === 'spik' && fav === sign) score += 20

  const fb = buildFootballContext(match)
  if (fb.lean === sign) score += 14
  if (fb.restLean === sign) score += 8
  if (fb.homeLean && sign === '1') score += 4
  if (fb.rivalry || fb.leagueTier === 'cup') {
    // flatten toward more even among selected — slightly reduce favorite bias
    if (fav === sign) score -= 10
  }

  return Math.max(1, score)
}

/**
 * Default spelvikter: bias toward tip conviction / H2H / FotMob.
 * Only selected signs get weight; sum = 100. Not even, not odds-market.
 */
export function weightsFromConviction(
  matches: MatchRow[],
  frame: FrameCell[],
  decisions: TipDecision[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = orderedAllowed(frame[i] ?? [])
    if (!cell.length) return emptyWeights()
    const d = decisions[i]
    const fav = d?.favorite
    const parts = cell.map((s) => {
      let score = convictionScore(m, d, s)
      // Favorite bonus only counts when that sign is actually selected.
      if (fav && cell.includes(fav) && fav === s) score += 8
      return score
    })
    return rowFromSelectedParts(cell, temperSelectionParts(parts))
  })
}

/**
 * Market (1/odds) on selected signs — optional SvS-style seed, not our default.
 */
export function weightsFromFrameMarket(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = orderedAllowed(frame[i] ?? [])
    if (!cell.length) return emptyWeights()
    const markets = cell.map((s) => {
      const o = m.odds[s]
      return o && o > 1 ? 1 / o : 1
    })
    return rowFromSelectedParts(cell, markets)
  })
}

/** Even split across selected signs (100 / 50-50 / 34-33-33). Avoid as default. */
export function weightsFromFrame(frame: FrameCell[]): WeightRow[] {
  return frame.map((cell) => {
    const ordered = orderedAllowed(cell)
    if (!ordered.length) return emptyWeights()
    return rowFromSelectedParts(
      ordered,
      ordered.map(() => 1),
    )
  })
}

/** Odds/market seed — optional, not tip-engine default. */
export function weightsFromOdds(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return weightsFromFrameMarket(matches, frame)
}

/** Seed from folk streck on selected signs only (optional info seed). */
export function weightsFromFolk(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = orderedAllowed(frame[i] ?? [])
    if (!cell.length) return emptyWeights()
    return rowFromSelectedParts(
      cell,
      cell.map((s) => m.folkPct[s] || 0),
    )
  })
}

export function setWeight(
  row: WeightRow,
  sign: Sign,
  value: number,
  allowed: Sign[],
): WeightRow {
  const ordered = orderedAllowed(allowed)
  const next = alignWeightRow(row, ordered)
  if (!ordered.includes(sign)) return next
  if (ordered.length === 1) {
    next[ordered[0]] = 100
    return next
  }

  const { min, max } = weightInputBounds(ordered)
  const v = Math.max(min, Math.min(max, Math.round(Number(value) || 0)))
  next[sign] = v

  const others = ordered.filter((s) => s !== sign)
  const remaining = 100 - v
  if (others.length === 1) {
    next[others[0]] = remaining
    for (const s of SIGNS) if (!ordered.includes(s)) next[s] = 0
    return next
  }

  const oSum = others.reduce((a, s) => a + Math.max(0, row[s] ?? 0), 0)
  const ratios = oSum > 0 ? others.map((s) => Math.max(0, row[s] ?? 0)) : others.map(() => 1)
  const remParts = allocate100(ratios)
  let used = 0
  others.forEach((s, i) => {
    const slotsAfter = others.length - 1 - i
    if (i === others.length - 1) {
      next[s] = Math.max(1, remaining - used)
    } else {
      const maxHere = Math.max(1, remaining - used - slotsAfter)
      const part = Math.max(
        1,
        Math.min(maxHere, Math.round((remParts[i] / 100) * remaining)),
      )
      next[s] = part
      used += part
    }
  })
  const last = ordered[ordered.length - 1]
  const sum = ordered.reduce((a, s) => a + next[s], 0)
  if (sum !== 100) next[last] = Math.max(1, next[last] + (100 - sum))
  for (const s of SIGNS) if (!ordered.includes(s)) next[s] = 0
  return next
}

export function weightsOk(weights: WeightRow[], frame: FrameCell[]): boolean {
  return weights.every((w, i) => {
    const cell = frame[i] ?? []
    if (!cell.length) return false
    const sum = cell.reduce((a, s) => a + w[s], 0)
    const outsideOk = SIGNS.every((s) => cell.includes(s) || w[s] === 0)
    return outsideOk && sum === 100 && cell.every((s) => w[s] > 0)
  })
}

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickSign(row: WeightRow, allowed: Sign[], rnd: () => number): Sign {
  const bag = allowed.filter((s) => row[s] > 0)
  if (!bag.length) return allowed[0] ?? '1'
  const total = bag.reduce((a, s) => a + row[s], 0)
  let r = rnd() * total
  for (const s of bag) {
    r -= row[s]
    if (r <= 0) return s
  }
  return bag[bag.length - 1]
}

export type ReducedSystem = {
  targetRows: number
  uniqueRows: number
  rows: Sign[][]
  empirical: WeightRow[]
}

/**
 * Simulate SvS “reducera fritt”: AFTER the tip frame is fixed, sample rows
 * using spelvikter as probabilities (unselected signs never appear).
 * No R/U guarantee — pure weighted random draw, same idea as SvS.
 */
export function reduceFreely(
  frame: FrameCell[],
  weights: WeightRow[],
  targetRows: number,
  seed = 42,
): ReducedSystem {
  const n = Math.max(1, Math.min(targetRows, 50000))
  const rnd = mulberry32(seed)
  const rows: Sign[][] = []
  const counts = frame.map(() => ({ '1': 0, X: 0, '2': 0 }) as WeightRow)

  for (let i = 0; i < n; i++) {
    const row: Sign[] = frame.map((cell, mi) => {
      const s = pickSign(weights[mi] ?? { '1': 100, X: 0, '2': 0 }, cell, rnd)
      counts[mi][s] += 1
      return s
    })
    rows.push(row)
  }

  const empirical = counts.map((c, mi) => {
    const cell = frame[mi] ?? []
    const ordered = orderedAllowed(cell)
    return rowFromSelectedParts(
      ordered,
      ordered.map((s) => c[s] || 0),
    )
  })

  const unique = new Set(rows.map((r) => r.join(''))).size
  return { targetRows: n, uniqueRows: unique, rows, empirical }
}

export function suggestTargetRows(
  decisions: TipDecision[],
  budgetKr: number,
): number {
  const full = decisions.reduce((n, d) => n * Math.max(d.frame.length, 1), 1)
  if (budgetKr <= 0) return Math.min(full, 250)
  return Math.max(1, Math.min(full, Math.floor(budgetKr)))
}
