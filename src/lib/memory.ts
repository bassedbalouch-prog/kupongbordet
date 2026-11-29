import { flipSign, normalizeTeam, teamsMatch } from './normalize'
import type { H2HSummary, MemoryMatch, Sign } from './types'

/**
 * Recency-weighted H2H: newer meetings count more toward dominance.
 * Still reports raw meeting counts for display.
 */
export function lookupH2H(
  memory: MemoryMatch[],
  home: string,
  away: string,
  excludeIds: Set<string> = new Set(),
): H2HSummary {
  const counts: Record<Sign, number> = { '1': 0, X: 0, '2': 0 }
  const weighted: Record<Sign, number> = { '1': 0, X: 0, '2': 0 }
  const recent: H2HSummary['recent'] = []

  const hits: { oriented: Sign; ymd: string; row: MemoryMatch }[] = []

  for (const m of memory) {
    if (excludeIds.has(m.id)) continue
    let oriented: Sign | null = null

    if (teamsMatch(m.home, home) && teamsMatch(m.away, away)) {
      oriented = m.result
    } else if (teamsMatch(m.home, away) && teamsMatch(m.away, home)) {
      oriented = flipSign(m.result)
    } else {
      // Fallback exact normalize equality for short names
      const mh = normalizeTeam(m.home)
      const ma = normalizeTeam(m.away)
      const nh = normalizeTeam(home)
      const na = normalizeTeam(away)
      if (mh === nh && ma === na) oriented = m.result
      else if (mh === na && ma === nh) oriented = flipSign(m.result)
    }

    if (!oriented) continue
    hits.push({ oriented, ymd: m.ymd, row: m })
  }

  hits.sort((a, b) => b.ymd.localeCompare(a.ymd))
  hits.forEach((h, i) => {
    counts[h.oriented] += 1
    const w = Math.max(1, hits.length - i) // newest heaviest
    weighted[h.oriented] += w
    recent.push({
      ymd: h.row.ymd,
      home: h.row.home,
      away: h.row.away,
      result: h.row.result,
      score: h.row.score,
    })
  })

  const meetings = counts['1'] + counts.X + counts['2']

  let dominant: Sign | null = null
  if (meetings >= 2) {
    const byWeight = (Object.entries(weighted) as [Sign, number][]).sort(
      (a, b) => b[1] - a[1],
    )
    const [top, w] = byWeight[0]
    const totalW = weighted['1'] + weighted.X + weighted['2']
    // Dominant if ≥2 raw meetings AND clear weighted majority
    if (counts[top] >= 2 && w > totalW / 2) dominant = top
  }

  return {
    meetings,
    counts,
    dominant,
    recent: recent.slice(0, 8),
  }
}

export function memoryForProduct(
  memory: MemoryMatch[],
  product: string,
  drawNumber: string,
): MemoryMatch[] {
  return memory.filter(
    (m) => !(m.product === product && m.drawNumber === drawNumber),
  )
}

export function upsertMemory(
  existing: MemoryMatch[],
  rows: MemoryMatch[],
): MemoryMatch[] {
  const map = new Map(existing.map((r) => [r.id, r]))
  for (const row of rows) map.set(row.id, row)
  return [...map.values()].sort((a, b) => b.ymd.localeCompare(a.ymd))
}
