import { flipSign, normalizeTeam } from './normalize'
import type { H2HSummary, MemoryMatch, Sign } from './types'

export function lookupH2H(
  memory: MemoryMatch[],
  home: string,
  away: string,
  excludeIds: Set<string> = new Set(),
): H2HSummary {
  const nh = normalizeTeam(home)
  const na = normalizeTeam(away)
  const counts: Record<Sign, number> = { '1': 0, X: 0, '2': 0 }
  const recent: H2HSummary['recent'] = []

  for (const m of memory) {
    if (excludeIds.has(m.id)) continue
    const mh = normalizeTeam(m.home)
    const ma = normalizeTeam(m.away)
    let oriented: Sign | null = null

    if (mh === nh && ma === na) {
      oriented = m.result
    } else if (mh === na && ma === nh) {
      oriented = flipSign(m.result)
    }

    if (!oriented) continue
    counts[oriented] += 1
    recent.push({
      ymd: m.ymd,
      home: m.home,
      away: m.away,
      result: m.result,
      score: m.score,
    })
  }

  recent.sort((a, b) => b.ymd.localeCompare(a.ymd))
  const meetings = counts['1'] + counts.X + counts['2']

  let dominant: Sign | null = null
  if (meetings >= 2) {
    const entries = (Object.entries(counts) as [Sign, number][]).sort(
      (a, b) => b[1] - a[1],
    )
    const [top, n] = entries[0]
    if (n >= 2 && n > meetings / 2) dominant = top
  }

  return { meetings, counts, dominant, recent: recent.slice(0, 8) }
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
