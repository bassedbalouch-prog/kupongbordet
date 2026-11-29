import type { FrameCell, MatchRow, Sign, TipDecision, WeightRow } from './types'

const SIGNS: Sign[] = ['1', 'X', '2']

/** Even split across selected signs in the frame (classic 100/50/33…). */
export function weightsFromFrame(frame: FrameCell[]): WeightRow[] {
  return frame.map((cell) => {
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    if (!cell.length) return w
    const each = Math.floor(100 / cell.length)
    let rest = 100 - each * cell.length
    for (const s of cell) {
      w[s] = each + (rest > 0 ? 1 : 0)
      if (rest > 0) rest -= 1
    }
    return w
  })
}

/** Seed weights from odds reference % but only on selected signs; renormalize to 100. */
export function weightsFromOdds(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = frame[i] ?? []
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    if (!cell.length) return w
    const inv: Partial<Record<Sign, number>> = {}
    let sum = 0
    for (const s of cell) {
      const o = m.odds[s]
      const p = o && o > 1 ? 1 / o : 1
      inv[s] = p
      sum += p
    }
    if (sum <= 0) return weightsFromFrame([cell])[0]
    let used = 0
    cell.forEach((s, idx) => {
      if (idx === cell.length - 1) {
        w[s] = Math.max(0, 100 - used)
      } else {
        const v = Math.round(((inv[s] as number) / sum) * 100)
        w[s] = v
        used += v
      }
    })
    return w
  })
}

/** Seed from folk streck on selected signs. */
export function weightsFromFolk(
  matches: MatchRow[],
  frame: FrameCell[],
): WeightRow[] {
  return matches.map((m, i) => {
    const cell = frame[i] ?? []
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    if (!cell.length) return w
    let sum = 0
    for (const s of cell) sum += m.folkPct[s] || 0
    if (sum <= 0) return weightsFromFrame([cell])[0]
    let used = 0
    cell.forEach((s, idx) => {
      if (idx === cell.length - 1) {
        w[s] = Math.max(0, 100 - used)
      } else {
        const v = Math.round((m.folkPct[s] / sum) * 100)
        w[s] = v
        used += v
      }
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
    return next
  }
  if (others.length === 1) {
    next[others[0]] = remaining
    for (const s of SIGNS) if (!allowed.includes(s)) next[s] = 0
    return next
  }
  // Two others: keep their ratio if possible
  const oSum = others.reduce((a, s) => a + row[s], 0)
  if (oSum <= 0) {
    const each = Math.floor(remaining / others.length)
    let rest = remaining - each * others.length
    for (const s of others) {
      next[s] = each + (rest > 0 ? 1 : 0)
      if (rest > 0) rest -= 1
    }
  } else {
    let used = 0
    others.forEach((s, i) => {
      if (i === others.length - 1) next[s] = Math.max(0, remaining - used)
      else {
        const part = Math.round((row[s] / oSum) * remaining)
        next[s] = part
        used += part
      }
    })
  }
  for (const s of SIGNS) if (!allowed.includes(s)) next[s] = 0
  return next
}

export function weightsOk(weights: WeightRow[], frame: FrameCell[]): boolean {
  return weights.every((w, i) => {
    const cell = frame[i] ?? []
    const sum = SIGNS.reduce((a, s) => a + (cell.includes(s) ? w[s] : 0), 0)
    return sum === 100 && cell.every((s) => w[s] > 0)
  })
}

/** Mulberry32 PRNG for reproducible demos. */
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
  /** Empirical % of each sign per match after sampling. */
  empirical: WeightRow[]
}

/**
 * Simulate Svenska Spel “reducera fritt”: sample `targetRows` full coupons
 * where each match picks 1/X/2 with probability = spelvikter.
 * Duplicate rows can occur (SvS slump); we keep them for cost, report unique.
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

  const empirical = counts.map((c) => {
    const w: WeightRow = { '1': 0, X: 0, '2': 0 }
    for (const s of SIGNS) w[s] = Math.round((c[s] / n) * 100)
    // fix rounding to 100
    const sum = w['1'] + w.X + w['2']
    if (sum !== 100) {
      const top = (SIGNS as Sign[]).sort((a, b) => w[b] - w[a])[0]
      w[top] += 100 - sum
    }
    return w
  })

  const unique = new Set(rows.map((r) => r.join(''))).size
  return { targetRows: n, uniqueRows: unique, rows, empirical }
}

export function mSystemLine(rows: Sign[][]): string {
  // Compact: show first few unique patterns as illustration — SvS M-format for full system is huge
  return `M${rows.length},${rows[0]?.join(',') ?? ''}`
}

export function suggestTargetRows(
  decisions: TipDecision[],
  budgetKr: number,
): number {
  const full = decisions.reduce((n, d) => n * Math.max(d.frame.length, 1), 1)
  if (budgetKr <= 0) return Math.min(full, 250)
  return Math.max(1, Math.min(full, Math.floor(budgetKr)))
}
