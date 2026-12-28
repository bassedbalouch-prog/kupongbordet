import type { Draw, MatchRow, Sign } from './types'

export type EuroTipSource = {
  name: string
  sign: string
  url: string
}

export type EuroMatchTips = {
  nr: number
  counts: Record<Sign, number>
  sourceCount: number
  tips: EuroTipSource[]
}

export type EuroTipsPayload = {
  fetchedAt: string
  drawNumber: string
  sourcesRead: { name: string; url: string; matchesWithSigns: number }[]
  skipped: { name: string; url: string; reason: string }[]
  matches: EuroMatchTips[]
  hardcoded: boolean
}

export async function fetchEuroTips(draw: Draw): Promise<EuroTipsPayload> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), 28000)
  try {
    const res = await fetch('/api/eurotips', {
      method: 'POST',
      cache: 'no-store',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        drawNumber: draw.drawNumber,
        closeTime: draw.closeTime,
        product: draw.product,
        matches: draw.matches.map((m) => ({
          nr: m.nr,
          home: m.home,
          away: m.away,
        })),
      }),
    })
    if (!res.ok) {
      throw new Error(`eurotips ${res.status}`)
    }
    return (await res.json()) as EuroTipsPayload
  } finally {
    window.clearTimeout(timer)
  }
}

export function attachEuroTips(
  matches: MatchRow[],
  payload: EuroTipsPayload | null,
): MatchRow[] {
  if (!payload) return matches
  return matches.map((m) => {
    const row = payload.matches.find((x) => x.nr === m.nr)
    if (!row) return { ...m, euroTips: null }
    return {
      ...m,
      euroTips: {
        counts: row.counts,
        sourceCount: row.sourceCount,
        tips: row.tips,
        fetchedAt: payload.fetchedAt,
        sourcesRead: payload.sourcesRead.map((s) => s.name),
      },
    }
  })
}
