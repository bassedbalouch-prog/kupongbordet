import { roundFromDraw } from './memory'
import type {
  Draw,
  MatchRow,
  MemoryMatch,
  Product,
  SavedRound,
  Sign,
} from './types'

const PROXY = '/api/svs'

type SvsFolk = {
  one?: string
  x?: string
  two?: string
}

type SvsOdds = {
  one?: string
  x?: string
  two?: string
}

type SvsEvent = {
  eventNumber: number
  eventDescription?: string
  cancelled?: boolean
  match?: {
    matchStart?: string
    status?: string
    sportEventStatus?: string
    participants?: { type: string; name: string; mediumName?: string }[]
    league?: { name?: string }
    result?: { sportEventResultType?: string; home?: string; away?: string }[]
  }
  odds?: SvsOdds | null
  svenskaFolket?: SvsFolk | null
}

type SvsDraw = {
  productName?: string
  drawNumber: number
  drawState?: string
  regCloseTime?: string
  regCloseDescription?: string
  currentNetSale?: string
  rowPrice?: string
  drawEvents?: SvsEvent[]
}

function parseSvNumber(raw: string | undefined | null): number | null {
  if (raw == null || raw === '') return null
  const n = Number(String(raw).replace(',', '.').replace(/\s/g, ''))
  return Number.isFinite(n) ? n : null
}

function parsePct(raw: string | undefined | null): number {
  const n = parseSvNumber(raw)
  return n == null ? 0 : n
}

function kickoffLabel(iso?: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('sv-SE', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function matchStatus(ev: SvsEvent): MatchRow['status'] {
  const s = ev.match?.sportEventStatus ?? ''
  if (s === 'Ended' || s === 'Final' || s === 'Finished') return 'finished'
  if (s === 'NotStarted' || s === 'Scheduled') return 'open'
  // FirstHalf, SecondHalf, Halftime, Closed registration, etc.
  if (ev.match?.status) return 'closed'
  return 'open'
}

function resultFromEvent(ev: SvsEvent): { result?: Sign; score?: string } {
  const current = ev.match?.result?.find(
    (r) => r.sportEventResultType === 'Current' || r.sportEventResultType === 'Final',
  )
  if (!current || current.home == null || current.away == null) return {}
  const h = Number(current.home)
  const a = Number(current.away)
  if (!Number.isFinite(h) || !Number.isFinite(a)) return {}
  const score = `${h}–${a}`
  if (ev.match?.sportEventStatus !== 'Ended' && matchStatus(ev) !== 'finished') {
    // live score only — no tip result yet unless ended
    const ended = /slut|ended|final/i.test(ev.match?.status ?? '')
    if (!ended) return { score }
  }
  const result: Sign = h > a ? '1' : h < a ? '2' : 'X'
  return { result, score }
}

export function mapSvsDraw(product: Product, draw: SvsDraw): Draw {
  const matches: MatchRow[] = (draw.drawEvents ?? [])
    .filter((e) => !e.cancelled)
    .sort((a, b) => a.eventNumber - b.eventNumber)
    .map((e) => {
      const home =
        e.match?.participants?.find((p) => p.type === 'home')?.name ??
        e.eventDescription?.split(' - ')[0]?.trim() ??
        'Hemma'
      const away =
        e.match?.participants?.find((p) => p.type === 'away')?.name ??
        e.eventDescription?.split(' - ')[1]?.trim() ??
        'Borta'
      const folk = e.svenskaFolket
      const { result, score } = resultFromEvent(e)
      const status = matchStatus(e)
      return {
        nr: e.eventNumber,
        home,
        away,
        league: e.match?.league?.name ?? 'Fotboll',
        kickoff: kickoffLabel(e.match?.matchStart),
        kickoffIso: e.match?.matchStart,
        odds: {
          '1': parseSvNumber(e.odds?.one ?? null),
          X: parseSvNumber(e.odds?.x ?? null),
          '2': parseSvNumber(e.odds?.two ?? null),
        },
        folkPct: {
          '1': parsePct(folk?.one),
          X: parsePct(folk?.x),
          '2': parsePct(folk?.two),
        },
        result,
        score,
        status: result && status === 'closed' ? 'finished' : status,
      }
    })

  const label =
    draw.regCloseDescription?.split(',')[0]?.trim() ||
    `${product === 'stryktipset' ? 'Stryktipset' : 'Europatipset'} ${draw.drawNumber}`

  return {
    product,
    drawNumber: String(draw.drawNumber),
    label,
    closeTime: draw.regCloseTime ?? '',
    matches,
    drawState: draw.drawState,
    netSale: draw.currentNetSale,
    source: 'live',
  }
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${PROXY}${path}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`SVS ${res.status} ${path}`)
  return res.json() as Promise<T>
}

/** Resolve latest usable draw: peek past last result until Open/Closed found. */
export async function fetchLatestDraw(product: Product): Promise<Draw> {
  const resultPayload = await fetchJson<{
    result?: { drawNumber?: number }
  }>(`/draw/1/${product}/draws/result`)

  const base = resultPayload.result?.drawNumber
  if (base == null) throw new Error(`Ingen resultatomgång för ${product}`)

  let best: SvsDraw | null = null

  for (let n = base + 3; n >= base; n--) {
    try {
      const payload = await fetchJson<{ draw?: SvsDraw | null }>(
        `/draw/1/${product}/draws/${n}`,
      )
      const draw = payload.draw
      if (!draw?.drawEvents?.length) continue
      const state = draw.drawState ?? ''
      if (state === 'Open' || state === 'Ongoing') {
        best = draw
        break
      }
      if (state === 'Closed') {
        best = draw
        break
      }
      if (!best) best = draw
    } catch {
      /* skip missing numbers */
    }
  }

  if (!best) throw new Error(`Kunde inte hämta omgång för ${product}`)
  return mapSvsDraw(product, best)
}

/** Append finished results into match memory. */
export async function fetchResultMemory(
  product: Product,
): Promise<MemoryMatch[]> {
  const payload = await fetchJson<{
    result?: {
      drawNumber: number
      regCloseTime?: string
      events?: {
        eventNumber: number
        outcome?: string
        outcomeScore?: { home: number; away: number }
        participants?: { type: string; name: string }[]
        eventDescription?: string
      }[]
    }
  }>(`/draw/1/${product}/draws/result`)

  const result = payload.result
  if (!result?.events?.length) return []
  const ymd = (result.regCloseTime ?? '').slice(0, 10) || '1970-01-01'

  const fromResult: MemoryMatch[] = []
  for (const e of result.events) {
    const home =
      e.participants?.find((p) => p.type === 'home')?.name ??
      e.eventDescription?.split(' - ')[0]?.trim() ??
      '?'
    const away =
      e.participants?.find((p) => p.type === 'away')?.name ??
      e.eventDescription?.split(' - ')[1]?.trim() ??
      '?'
    if (e.outcome !== '1' && e.outcome !== 'X' && e.outcome !== '2') continue
    const score =
      e.outcomeScore != null
        ? `${e.outcomeScore.home}–${e.outcomeScore.away}`
        : undefined
    fromResult.push({
      id: `${product}-${result.drawNumber}-${e.eventNumber}`,
      product,
      drawNumber: String(result.drawNumber),
      ymd,
      home,
      away,
      folkSign: null,
      folkPct: {},
      result: e.outcome,
      score,
    })
  }

  const extra: MemoryMatch[] = []
  const base = result.drawNumber
  // Include the current closed round plus older finalized draws
  for (let n = base + 2; n >= base - 7 && n > 0; n--) {
    if (n === base) continue
    try {
      const payload2 = await fetchJson<{ draw?: SvsDraw | null }>(
        `/draw/1/${product}/draws/${n}`,
      )
      const draw = payload2.draw
      if (!draw?.drawEvents?.length) continue
      if (
        draw.drawState !== 'Finalized' &&
        draw.drawState !== 'Closed' &&
        draw.drawState !== 'Ongoing'
      ) {
        continue
      }
      const mapped = mapSvsDraw(product, draw)
      for (const m of mapped.matches) {
        if (m.result !== '1' && m.result !== 'X' && m.result !== '2') continue
        extra.push({
          id: `${product}-${mapped.drawNumber}-${m.nr}`,
          product,
          drawNumber: mapped.drawNumber,
          ymd: (mapped.closeTime || '').slice(0, 10) || ymd,
          home: m.home,
          away: m.away,
          folkSign: null,
          folkPct: {},
          result: m.result,
          score: m.score,
        })
      }
    } catch {
      /* skip */
    }
  }

  return [...fromResult, ...extra]
}

function memoryFromDraw(draw: Draw): MemoryMatch[] {
  const ymd = (draw.closeTime || '').slice(0, 10) || '1970-01-01'
  return draw.matches
    .filter((m) => m.result === '1' || m.result === 'X' || m.result === '2')
    .map((m) => ({
      id: `${draw.product}-${draw.drawNumber}-${m.nr}`,
      product: draw.product,
      drawNumber: draw.drawNumber,
      ymd,
      home: m.home,
      away: m.away,
      folkSign: null,
      folkPct: {},
      result: m.result as Sign,
      score: m.score,
    }))
}

/** Past + current closed rounds, with scores, for review and next-tip memory. */
export async function fetchReviewMemory(product: Product): Promise<{
  rows: MemoryMatch[]
  rounds: SavedRound[]
}> {
  const payload = await fetchJson<{
    result?: { drawNumber?: number }
  }>(`/draw/1/${product}/draws/result`)
  const base = payload.result?.drawNumber
  if (base == null) return { rows: [], rounds: [] }

  const numbers: number[] = []
  for (let n = base + 2; n >= base - 7 && n > 0; n--) numbers.push(n)

  const fetched = await Promise.all(
    numbers.map(async (n) => {
      try {
        const drawPayload = await fetchJson<{ draw?: SvsDraw | null }>(
          `/draw/1/${product}/draws/${n}`,
        )
        return drawPayload.draw ?? null
      } catch {
        return null
      }
    }),
  )

  const rows: MemoryMatch[] = []
  const rounds: SavedRound[] = []
  for (const raw of fetched) {
    if (!raw?.drawEvents?.length) continue
    const state = raw.drawState ?? ''
    if (state === 'Open') continue
    const mapped = mapSvsDraw(product, raw)
    const finished = memoryFromDraw(mapped)
    if (!finished.length && state !== 'Closed' && state !== 'Finalized') continue
    rows.push(...finished)
    rounds.push(roundFromDraw(mapped))
  }
  return { rows, rounds }
}
