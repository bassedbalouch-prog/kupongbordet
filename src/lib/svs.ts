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

function matchEnded(ev: SvsEvent): boolean {
  const s = ev.match?.sportEventStatus ?? ''
  if (s === 'Ended' || s === 'Final' || s === 'Finished') return true
  // Extra time / penalties: coupon sign is still the 90-minute result.
  if (/^Ended/i.test(s)) return true
  return /slut|ended|final/i.test(ev.match?.status ?? '')
}

function matchStatus(ev: SvsEvent): MatchRow['status'] {
  if (matchEnded(ev)) return 'finished'
  const s = ev.match?.sportEventStatus ?? ''
  if (s === 'NotStarted' || s === 'Scheduled') return 'open'
  // FirstHalf, SecondHalf, Halftime, Closed registration, etc.
  if (ev.match?.status) return 'closed'
  return 'open'
}

function scorePair(
  row: { home?: string; away?: string } | undefined,
): { home: number; away: number } | null {
  if (!row || row.home == null || row.away == null) return null
  const h = Number(row.home)
  const a = Number(row.away)
  if (!Number.isFinite(h) || !Number.isFinite(a)) return null
  return { home: h, away: a }
}

function resultFromEvent(ev: SvsEvent): { result?: Sign; score?: string } {
  const rows = ev.match?.result ?? []
  // Prefer full time (90 min). Current can include extra time.
  const picked =
    scorePair(rows.find((r) => r.sportEventResultType === 'Fulltime')) ??
    scorePair(
      rows.find(
        (r) =>
          r.sportEventResultType === 'Current' || r.sportEventResultType === 'Final',
      ),
    )
  if (!picked) return {}
  const score = `${picked.home}–${picked.away}`
  if (!matchEnded(ev) && matchStatus(ev) !== 'finished') {
    return { score }
  }
  const result: Sign =
    picked.home > picked.away ? '1' : picked.home < picked.away ? '2' : 'X'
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

/** How far back finished coupon rounds are fetched and saved. */
export const HISTORY_DAYS = 100

export type HistoryGap = {
  product: Product
  drawNumber: string
  reason: string
}

export type ReviewMemory = {
  rows: MemoryMatch[]
  rounds: SavedRound[]
  missing: HistoryGap[]
  oldestYmd: string | null
  newestYmd: string | null
}

type OfficialResult = {
  drawNumber?: number
  regCloseTime?: string
  events?: {
    eventNumber: number
    outcome?: string
    outcomeScore?: { home: number; away: number }
    cancelled?: boolean
  }[]
}

function stockholmTodayYmd(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
}

function ymdMinusDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  dt.setUTCDate(dt.getUTCDate() - days)
  return dt.toISOString().slice(0, 10)
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const idx = next++
      out[idx] = await fn(items[idx])
    }
  }
  const n = Math.max(1, Math.min(limit, items.length || 1))
  await Promise.all(Array.from({ length: n }, () => worker()))
  return out
}

function applyOfficialResult(draw: Draw, official: OfficialResult | null): Draw {
  if (!official?.events?.length) return draw
  const byNr = new Map(official.events.map((e) => [e.eventNumber, e]))
  return {
    ...draw,
    matches: draw.matches.map((m) => {
      const ev = byNr.get(m.nr)
      if (!ev || ev.cancelled) return m
      if (ev.outcome !== '1' && ev.outcome !== 'X' && ev.outcome !== '2') return m
      const score =
        ev.outcomeScore != null
          ? `${ev.outcomeScore.home}–${ev.outcomeScore.away}`
          : m.score
      return {
        ...m,
        result: ev.outcome,
        score,
        status: 'finished' as const,
      }
    }),
  }
}

/** Append finished results into match memory. */
export async function fetchResultMemory(
  product: Product,
): Promise<MemoryMatch[]> {
  const review = await fetchReviewMemory(product)
  return review.rows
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
export async function fetchReviewMemory(product: Product): Promise<ReviewMemory> {
  const empty: ReviewMemory = {
    rows: [],
    rounds: [],
    missing: [],
    oldestYmd: null,
    newestYmd: null,
  }
  const payload = await fetchJson<{
    result?: { drawNumber?: number }
  }>(`/draw/1/${product}/draws/result`)
  const base = payload.result?.drawNumber
  if (base == null) return empty

  const cutoff = ymdMinusDays(stockholmTodayYmd(), HISTORY_DAYS)
  const rows: MemoryMatch[] = []
  const rounds: SavedRound[] = []
  const missing: HistoryGap[] = []

  let cursor = base + 3
  let reachedCutoff = false
  let scanned = 0
  const maxScan = 48

  while (!reachedCutoff && cursor > 0 && scanned < maxScan) {
    const batch: number[] = []
    for (let i = 0; i < 6 && cursor > 0 && scanned < maxScan; i++) {
      batch.push(cursor)
      cursor -= 1
      scanned += 1
    }

    const fetched = await mapPool(batch, 4, async (n) => {
      try {
        const drawPayload = await fetchJson<{ draw?: SvsDraw | null }>(
          `/draw/1/${product}/draws/${n}`,
        )
        return { n, draw: drawPayload.draw ?? null, error: null as string | null }
      } catch (err) {
        return {
          n,
          draw: null,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    })

    const inWindow: { n: number; raw: SvsDraw }[] = []
    for (const item of fetched) {
      const n = item.n
      if (item.error) {
        // Numbers above the latest result are often unpublished. A failed
        // fetch inside the known range is a real gap.
        if (n <= base + 1) {
          missing.push({
            product,
            drawNumber: String(n),
            reason: 'kunde inte hämtas',
          })
        }
        continue
      }
      const raw = item.draw
      if (!raw?.drawEvents?.length) continue
      const ymd = (raw.regCloseTime || '').slice(0, 10)
      if (ymd && ymd < cutoff) {
        reachedCutoff = true
        continue
      }
      const state = raw.drawState ?? ''
      if (state === 'Open') continue
      inWindow.push({ n, raw })
    }

    const withOfficial = await mapPool(inWindow, 4, async ({ n, raw }) => {
      let official: OfficialResult | null = null
      if ((raw.drawState ?? '') === 'Finalized') {
        try {
          const resultPayload = await fetchJson<{ result?: OfficialResult | null }>(
            `/draw/1/${product}/draws/${n}/result`,
          )
          official = resultPayload.result ?? null
        } catch {
          official = null
        }
      }
      return { n, raw, official }
    })

    for (const item of withOfficial) {
      const mapped = applyOfficialResult(mapSvsDraw(product, item.raw), item.official)
      const finished = memoryFromDraw(mapped)
      const state = item.raw.drawState ?? ''
      if (!finished.length && state !== 'Closed' && state !== 'Finalized') continue
      if (
        state === 'Finalized' &&
        finished.length < mapped.matches.length &&
        !item.official
      ) {
        missing.push({
          product,
          drawNumber: mapped.drawNumber,
          reason: 'ofullständigt facit',
        })
      }
      rows.push(...finished)
      rounds.push(roundFromDraw(mapped))
    }
  }

  const dates = rounds.map((r) => r.ymd).filter(Boolean).sort()
  return {
    rows,
    rounds,
    missing,
    oldestYmd: dates[0] ?? null,
    newestYmd: dates[dates.length - 1] ?? null,
  }
}
