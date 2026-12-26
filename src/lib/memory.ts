import { flipSign, normalizeTeam, teamsMatch } from './normalize'
import type {
  Draw,
  H2HSummary,
  MemoryMatch,
  SavedRound,
  Sign,
} from './types'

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

export type TeamLastResult = {
  row: MemoryMatch
  venue: 'home' | 'away'
  opponent: string
  /** Result from this team's view: 1 win, X draw, 2 loss. */
  teamSign: Sign
}

function teamResultFromRow(row: MemoryMatch, team: string): TeamLastResult {
  const venue: 'home' | 'away' = teamsMatch(row.home, team) ? 'home' : 'away'
  const opponent = venue === 'home' ? row.away : row.home
  const teamSign: Sign =
    row.result === 'X' ? 'X' : row.result === (venue === 'home' ? '1' : '2') ? '1' : '2'
  return { row, venue, opponent, teamSign }
}

function teamHits(memory: MemoryMatch[], team: string): MemoryMatch[] {
  const hits: MemoryMatch[] = []
  for (const m of memory) {
    if (teamsMatch(m.home, team) || teamsMatch(m.away, team)) hits.push(m)
  }
  hits.sort((a, b) => {
    const d = b.ymd.localeCompare(a.ymd)
    if (d) return d
    return Number(b.drawNumber) - Number(a.drawNumber)
  })
  return hits
}

/** Most recent saved match for a team (any opponent). */
export function lastTeamMatch(
  memory: MemoryMatch[],
  team: string,
): TeamLastResult | null {
  const hits = teamHits(memory, team)
  if (!hits.length) return null
  return teamResultFromRow(hits[0], team)
}

export type TeamRecentForm = {
  /** Newest first: W / D / L from this team's view. */
  form: string[]
  score: number | null
  recent: TeamLastResult[]
}

function formLetterFromTeamSign(sign: Sign): string {
  if (sign === '1') return 'W'
  if (sign === '2') return 'L'
  return 'D'
}

function weightedSavedForm(form: string[]): number | null {
  if (form.length < 2) return null
  let score = 0
  let wSum = 0
  form.forEach((r, i) => {
    const w = form.length - i
    wSum += w
    if (r === 'W') score += w
    else if (r === 'L') score -= w
  })
  return wSum ? score / (wSum / form.length) : null
}

/** Recent saved facit for a team (any opponent), newest first. */
export function teamRecentForm(
  memory: MemoryMatch[],
  team: string,
  limit = 5,
): TeamRecentForm {
  const recent = teamHits(memory, team)
    .slice(0, limit)
    .map((row) => teamResultFromRow(row, team))
  const form = recent.map((r) => formLetterFromTeamSign(r.teamSign))
  return { form, score: weightedSavedForm(form), recent }
}

function matchNrFromId(id: string): number {
  const n = Number(id.split('-').pop())
  return Number.isFinite(n) ? n : 0
}

/** Build reviewable rounds from saved match memory. */
export function roundsFromMemory(memory: MemoryMatch[]): SavedRound[] {
  const map = new Map<string, SavedRound>()
  for (const m of memory) {
    const key = `${m.product}:${m.drawNumber}`
    let round = map.get(key)
    if (!round) {
      round = {
        product: m.product,
        drawNumber: m.drawNumber,
        ymd: m.ymd,
        label:
          m.product === 'stryktipset'
            ? `Stryktipset ${m.drawNumber}`
            : `Europatipset ${m.drawNumber}`,
        matches: [],
      }
      map.set(key, round)
    }
    if (m.ymd > round.ymd) round.ymd = m.ymd
    const nr = matchNrFromId(m.id)
    const existing = round.matches.find(
      (x) => x.nr === nr || (x.home === m.home && x.away === m.away),
    )
    if (existing) {
      existing.result = m.result
      existing.score = m.score ?? existing.score
    } else {
      round.matches.push({
        nr: nr || round.matches.length + 1,
        home: m.home,
        away: m.away,
        result: m.result,
        score: m.score,
      })
    }
  }
  for (const round of map.values()) {
    round.matches.sort((a, b) => a.nr - b.nr)
  }
  return [...map.values()].sort((a, b) => {
    const d = b.ymd.localeCompare(a.ymd)
    if (d) return d
    return Number(b.drawNumber) - Number(a.drawNumber)
  })
}

export function roundFromDraw(draw: Draw): SavedRound {
  return {
    product: draw.product,
    drawNumber: draw.drawNumber,
    ymd: (draw.closeTime || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    label: draw.label,
    drawState: draw.drawState,
    matches: draw.matches.map((m) => ({
      nr: m.nr,
      home: m.home,
      away: m.away,
      result: m.result,
      score: m.score,
    })),
  }
}

export function upsertRounds(
  existing: SavedRound[],
  incoming: SavedRound[],
): SavedRound[] {
  const map = new Map(
    existing.map((r) => [`${r.product}:${r.drawNumber}`, r]),
  )
  for (const round of incoming) {
    const key = `${round.product}:${round.drawNumber}`
    const prev = map.get(key)
    if (!prev) {
      map.set(key, round)
      continue
    }
    const matches = [...prev.matches]
    for (const m of round.matches) {
      const i = matches.findIndex(
        (x) => x.nr === m.nr || (x.home === m.home && x.away === m.away),
      )
      if (i >= 0) {
        matches[i] = {
          ...matches[i],
          ...m,
          result: m.result ?? matches[i].result,
          score: m.score ?? matches[i].score,
        }
      } else {
        matches.push(m)
      }
    }
    matches.sort((a, b) => a.nr - b.nr)
    map.set(key, {
      ...prev,
      ...round,
      ymd: round.ymd || prev.ymd,
      label: round.label || prev.label,
      matches,
    })
  }
  return [...map.values()].sort((a, b) => {
    const d = b.ymd.localeCompare(a.ymd)
    if (d) return d
    return Number(b.drawNumber) - Number(a.drawNumber)
  })
}
