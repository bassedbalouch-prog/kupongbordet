import type { FrameCell, MatchRow, Sign, TipDecision, WeightRow } from './types'

const SIGNS: Sign[] = ['1', 'X', '2']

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

/**
 * Spelvikter AFTER tip frame — same as old app `Oe(match, frameSigns)`:
 * only selected signs get weight; proportional to market (1/odds);
 * unselected = 0; sum = 100.
 */
export function weightsFromFrameMarket(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = frame[i] ?? []
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    if (!cell.length) return w
    const markets = cell.map((s) => {
      const o = m.odds[s]
      return o && o > 1 ? 1 / o : 1
    })
    const ints = allocate100(markets)
    cell.forEach((s, idx) => {
      w[s] = ints[idx] ?? 0
    })
    return w
  })
}

/** Even split across selected signs (100 / 50-50 / 34-33-33). */
export function weightsFromFrame(frame: FrameCell[]): WeightRow[] {
  return frame.map((cell) => {
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    if (!cell.length) return w
    const ints = allocate100(cell.map(() => 1))
    cell.forEach((s, idx) => {
      w[s] = ints[idx] ?? 0
    })
    return w
  })
}

/** Alias — odds/market seed is the SvS/old-app default. */
export function weightsFromOdds(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return weightsFromFrameMarket(matches, frame)
}

/** Seed from folk streck on selected signs only (optional; not old-app default). */
export function weightsFromFolk(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = frame[i] ?? []
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    if (!cell.length) return w
    const ints = allocate100(cell.map((s) => m.folkPct[s] || 0))
    cell.forEach((s, idx) => {
      w[s] = ints[idx] ?? 0
    })
    return w
  })
}

export function setWeight(
  row: WeightRow,
  sign: Sign,
  value: number,
  allowed: Sign[],
): WeightRow {
  const next: WeightRow = { ...row }
  const v = Math.max(0, Math.min(100, Math.round(value)))
  next[sign] = v
  const others = allowed.filter((s) => s !== sign)
  const remaining = 100 - v
  if (others.length === 0) {
    next[sign] = 100
    for (const s of SIGNS) if (!allowed.includes(s)) next[s] = 0
    return next
  }
  if (others.length === 1) {
    next[others[0]] = remaining
    for (const s of SIGNS) if (!allowed.includes(s)) next[s] = 0
    return next
  }
  const oSum = others.reduce((a, s) => a + row[s], 0)
  const ratios = oSum > 0 ? others.map((s) => row[s]) : others.map(() => 1)
  const remParts = allocate100(ratios)
  let used = 0
  others.forEach((s, i) => {
    if (i === others.length - 1) next[s] = Math.max(0, remaining - used)
    else {
      const part = Math.round((remParts[i] / 100) * remaining)
      next[s] = part
      used += part
    }
  })
  for (const s of SIGNS) if (!allowed.includes(s)) next[s] = 0
  return next
}

export function weightsOk(weights: WeightRow[], frame: FrameCell[]): boolean {
  return weights.every((w, i) => {
    const cell = frame[i] ?? []
    if (!cell.length) return false
    const sum = cell.reduce((a, s) => a + w[s], 0)
    // Unselected must be 0; selected must be > 0 and sum 100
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
      // Guard: never pick outside frame
      const s = pickSign(weights[mi] ?? { '1': 100, X: 0, '2': 0 }, cell, rnd)
      counts[mi][s] += 1
      return s
    })
    rows.push(row)
  }

  const empirical = counts.map((c, mi) => {
    const cell = frame[mi] ?? []
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    const parts = cell.map((s) => c[s])
    const ints = allocate100(parts.map((p) => p || 0))
    cell.forEach((s, idx) => {
      w[s] = ints[idx] ?? 0
    })
    return w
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
