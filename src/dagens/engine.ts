/**
 * Independent 6-step analyst engine for Dagens matcher.
 * OBSERVERA → TOLKA → UTMANA → PRIORITERA → UNDERKÄNN → ANPASSA
 * Does not use tip/memory/shape/reduce logic.
 */
import {
  DAGENS_BUILD,
  DAGENS_CANDIDATE_POOL,
  DAGENS_ELITE_MIN,
  fetchDayFixtures,
  fetchDayIntel,
  pickCandidateFixtures,
  stockholmDateLabel,
  todayYmdStockholm,
} from './fotmobDay'
import { fetchDayIntelWithLive } from './liveEnrich'
import type {
  DagensReport,
  DayIntel,
  MarketAssessment,
  MatchAnalysis,
  ProcessLogEntry,
} from './types'

/** Hard daily cap — only quality survivors, never pad to fill. */
export const DAGENS_MAX = 8

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n))
}

function formPoints(form: string[]): number {
  let p = 0
  form.slice(0, 5).forEach((r, i) => {
    const w = 5 - i
    if (r === 'W') p += 3 * w
    else if (r === 'D') p += 1 * w
  })
  return p
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

function expectedGoals(intel: DayIntel): number | null {
  const gfH = intel.goalsForHome
  const gaH = intel.goalsAgainstHome
  const gfA = intel.goalsForAway
  const gaA = intel.goalsAgainstAway
  if (gfH != null && gaA != null && gfA != null && gaH != null) {
    const homeExp = (gfH + gaA) / 2
    const awayExp = (gfA + gaH) / 2
    return homeExp + awayExp
  }
  const formAvg = avg([...intel.formGoalsHome, ...intel.formGoalsAway])
  if (formAvg != null) return formAvg
  if (intel.h2hScores.length) {
    return avg(intel.h2hScores.map((h) => h.hs + h.as))
  }
  return null
}

function poissonCdfUnder(lambda: number, maxInclusive: number): number {
  // P(X <= maxInclusive)
  let term = Math.exp(-lambda)
  let sum = term
  for (let k = 1; k <= maxInclusive; k++) {
    term *= lambda / k
    sum += term
  }
  return clamp(sum, 0.01, 0.99)
}

function strengthGap(intel: DayIntel): {
  lean: '1' | '2' | 'X'
  gap: number
  homeScore: number
  awayScore: number
} {
  const hp = formPoints(intel.formHome)
  const ap = formPoints(intel.formAway)
  let home = hp + 4 // soft home lean
  let away = ap
  // season attack/defense tilt
  if (intel.goalsForHome != null && intel.goalsAgainstAway != null) {
    home += intel.goalsForHome * 3 - (intel.goalsAgainstHome ?? 1.2)
  }
  if (intel.goalsForAway != null && intel.goalsAgainstHome != null) {
    away += intel.goalsForAway * 3 - (intel.goalsAgainstAway ?? 1.2)
  }
  // injuries dampen
  home -= Math.min(4, intel.injuriesHome.length * 0.6)
  away -= Math.min(4, intel.injuriesAway.length * 0.6)
  const gap = home - away
  if (Math.abs(gap) < 2.2) return { lean: 'X', gap, homeScore: home, awayScore: away }
  return {
    lean: gap > 0 ? '1' : '2',
    gap: Math.abs(gap),
    homeScore: home,
    awayScore: away,
  }
}

function assessMarkets(intel: DayIntel): MatchAnalysis['markets'] {
  const { lean, gap } = strengthGap(intel)
  const spikPct =
    lean === 'X'
      ? null
      : clamp(52 + gap * 3.2, 52, 78)
  const spik: MarketAssessment =
    lean === 'X' || spikPct == null || spikPct < 58
      ? {
          kind: 'spik',
          pick: 'Ej rekommenderad',
          pct: spikPct,
          note:
            lean === 'X'
              ? 'För jämnt för ensam spik.'
              : `Favorit ${lean} men under tröskel för spik.`,
          weak: true,
        }
      : {
          kind: 'spik',
          pick: lean,
          pct: Math.round(spikPct),
          note: `Styrkelut ${lean} (gap ${gap.toFixed(1)}).`,
          weak: spikPct < 64,
        }

  const halvPick =
    lean === '1' ? '1X' : lean === '2' ? 'X2' : null
  const halvPct =
    halvPick == null ? null : clamp(62 + gap * 2.5, 62, 88)
  const halv: MarketAssessment =
    halvPick == null || halvPct == null || halvPct < 66
      ? {
          kind: 'halv',
          pick: 'Ej rekommenderad',
          pct: halvPct,
          note: 'Ingen tydlig sida för 1X/X2.',
          weak: true,
        }
      : {
          kind: 'halv',
          pick: halvPick,
          pct: Math.round(halvPct),
          note: `Dubbelchans ${halvPick}.`,
          weak: halvPct < 72,
        }

  const expG = expectedGoals(intel)
  let u35Pct: number | null = null
  if (expG != null) {
    u35Pct = Math.round(poissonCdfUnder(expG, 3) * 100)
  }
  const maal: MarketAssessment =
    u35Pct == null || u35Pct < 58
      ? {
          kind: 'maal_u35',
          pick: 'Ej rekommenderad',
          pct: u35Pct,
          note:
            expG == null
              ? 'Saknar mål-snitt för U3.5.'
              : `Förväntat mål ~${expG.toFixed(2)} — U3.5 för svagt.`,
          weak: true,
        }
      : {
          kind: 'maal_u35',
          pick: 'U3.5',
          pct: u35Pct,
          note: `Förväntat mål ~${expG!.toFixed(2)} → P(≤3) ≈ ${u35Pct} %.`,
          weak: u35Pct < 65,
        }

  const teamYel =
    (intel.yellowPerMatchHome ?? 1.8) + (intel.yellowPerMatchAway ?? 1.8)
  const refYel = intel.refereeYellowPerMatch
  const blend =
    refYel != null ? teamYel * 0.45 + refYel * 0.55 : teamYel
  const foulBoost =
    ((intel.foulsPerMatchHome ?? 12) + (intel.foulsPerMatchAway ?? 12)) / 24
  const cardExp = blend * clamp(foulBoost, 0.85, 1.2)
  let gulaPick: string
  let gulaPct: number
  let gulaNote: string
  if (cardExp <= 3.2) {
    gulaPick = 'U3.5 totalt'
    gulaPct = clamp(Math.round(55 + (3.2 - cardExp) * 18), 55, 78)
    gulaNote = `Kort-förväntan ~${cardExp.toFixed(2)} (lag+domare).`
  } else if (cardExp >= 4.4) {
    gulaPick = 'Ö3.5 totalt'
    gulaPct = clamp(Math.round(55 + (cardExp - 4.4) * 16), 55, 78)
    gulaNote = `Kort-förväntan ~${cardExp.toFixed(2)}; domare ${intel.referee ?? 'okänd'}.`
  } else {
    gulaPick = 'Ej rekommenderad'
    gulaPct = 50
    gulaNote = `Kort-förväntan ~${cardExp.toFixed(2)} nära linjen.`
  }
  const gula: MarketAssessment = {
    kind: 'gula',
    pick: gulaPick,
    pct: gulaPick === 'Ej rekommenderad' ? null : gulaPct,
    note: gulaNote,
    weak: gulaPick === 'Ej rekommenderad' || gulaPct < 62,
  }

  return { spik, halv, maal, gula }
}

function bestOf(markets: MatchAnalysis['markets']): {
  kind: MatchAnalysis['bestMarket']
  robustness: number
} {
  const opts: { kind: MatchAnalysis['bestMarket']; m: MarketAssessment }[] = [
    { kind: 'spik', m: markets.spik },
    { kind: 'halv', m: markets.halv },
    { kind: 'maal_u35', m: markets.maal },
    { kind: 'gula', m: markets.gula },
  ]
  let best = opts[0]
  let score = -1
  for (const o of opts) {
    if (o.m.pick === 'Ej rekommenderad' || o.m.pct == null) continue
    const s = o.m.pct - (o.m.weak ? 8 : 0)
    if (s > score) {
      score = s
      best = o
    }
  }
  return {
    kind: best.kind,
    robustness: score < 0 ? 0 : score,
  }
}

function deathCondition(intel: DayIntel, markets: MatchAnalysis['markets']): {
  death: string
  reject: boolean
  reason: string | null
} {
  const f = intel.fixture
  if (f.finished) {
    return {
      death: 'Matchen är redan slutspelad.',
      reject: true,
      reason: 'redan spelad',
    }
  }
  if (f.started) {
    return {
      death: 'Matchen har startat — pre-matchanalys underkänns.',
      reject: true,
      reason: 'pågår',
    }
  }
  const allWeak = [markets.spik, markets.halv, markets.maal, markets.gula].every(
    (m) => m.weak || m.pick === 'Ej rekommenderad',
  )
  if (allWeak) {
    return {
      death: 'Alla marknader svaga/ej rekommenderade.',
      reject: true,
      reason: 'inga robusta marknader',
    }
  }
  if (f.priority < 85) {
    return {
      death: 'Utanför topp-Europa (UCL/UEL/UECL/toppligor) — underkänns.',
      reject: true,
      reason: 'låg tävlingsprioritet',
    }
  }
  if (
    /efl trophy|afc champions|\bu19\b|\bu21\b|\bu23\b|women/i.test(
      `${f.leagueName} ${f.home} ${f.away}`,
    )
  ) {
    return {
      death: 'Bannlyst tävling (EFL Trophy/AFC/ungdom/dam).',
      reject: true,
      reason: 'bannlyst tävling',
    }
  }
  return {
    death: '—',
    reject: false,
    reason: null,
  }
}

function challenge(intel: DayIntel, markets: MatchAnalysis['markets']): string[] {
  const notes: string[] = []
  if (intel.injuriesHome.length >= 3) {
    notes.push(
      `Motargument: ${intel.fixture.home} har många frånvarande (${intel.injuriesHome.slice(0, 3).join(', ')}).`,
    )
  }
  if (intel.injuriesAway.length >= 3) {
    notes.push(
      `Motargument: ${intel.fixture.away} har många frånvarande (${intel.injuriesAway.slice(0, 3).join(', ')}).`,
    )
  }
  if (markets.spik.pct != null && markets.spik.pct < 65 && !markets.spik.weak) {
    notes.push('Motargument: spik-% nära tröskel — sänk tillväxt.')
  }
  if (intel.h2hScores.length >= 3) {
    const avgG = avg(intel.h2hScores.slice(0, 5).map((h) => h.hs + h.as))
    if (avgG != null && markets.maal.pick === 'U3.5' && avgG >= 3.2) {
      notes.push(
        `Motargument U3.5: H2H snittar ${avgG.toFixed(1)} mål — sänk %.`,
      )
    }
  }
  if (!notes.length) {
    notes.push('Inget tungt motargument utöver normal osäkerhet.')
  }
  return notes
}

function applyChallenges(a: MatchAnalysis): MatchAnalysis {
  const markets = { ...a.markets }
  for (const note of a.challengeNotes) {
    if (note.includes('sänk tillväxt') && markets.spik.pct != null) {
      markets.spik = {
        ...markets.spik,
        pct: Math.max(50, markets.spik.pct - 4),
        weak: true,
      }
    }
    if (note.includes('Motargument U3.5') && markets.maal.pct != null) {
      const pct = Math.max(50, markets.maal.pct - 6)
      markets.maal = {
        ...markets.maal,
        pct,
        weak: pct < 65,
        pick: pct < 58 ? 'Ej rekommenderad' : markets.maal.pick,
      }
    }
    if (note.includes('frånvarande') && markets.spik.pct != null) {
      markets.spik = {
        ...markets.spik,
        pct: Math.max(50, markets.spik.pct - 3),
      }
    }
  }
  const { kind, robustness } = bestOf(markets)
  return { ...a, markets, bestMarket: kind, robustness }
}

function brief(a: MatchAnalysis): string {
  const f = a.intel.fixture
  const m = a.markets
  const parts = [
    m.spik.pick !== 'Ej rekommenderad'
      ? `spik ${m.spik.pick} (${m.spik.pct} %)`
      : null,
    m.halv.pick !== 'Ej rekommenderad'
      ? `halv ${m.halv.pick} (${m.halv.pct} %)`
      : null,
    m.maal.pick !== 'Ej rekommenderad'
      ? `mål ${m.maal.pick} (${m.maal.pct} %)`
      : null,
    m.gula.pick !== 'Ej rekommenderad'
      ? `kort ${m.gula.pick} (${m.gula.pct} %)`
      : null,
  ].filter(Boolean)
  return `${f.home}–${f.away}: ${parts.join(' · ') || 'inga rekommenderade marknader'}.`
}

function analyzeOne(intel: DayIntel): MatchAnalysis {
  let markets = assessMarkets(intel)
  const challenges = challenge(intel, markets)
  let draft: MatchAnalysis = {
    intel,
    markets,
    bestMarket: 'halv',
    robustness: 0,
    risk: 'medel',
    deathCondition: '—',
    rejected: false,
    rejectReason: null,
    challengeNotes: challenges,
    shortBrief: '',
  }
  draft = applyChallenges(draft)
  markets = draft.markets
  const death = deathCondition(intel, markets)
  const { kind, robustness } = bestOf(markets)
  const risk: MatchAnalysis['risk'] =
    robustness >= 72 ? 'låg' : robustness >= 62 ? 'medel' : 'hög'
  const out: MatchAnalysis = {
    ...draft,
    markets,
    bestMarket: kind,
    robustness,
    risk,
    deathCondition: death.death,
    rejected: death.reject,
    rejectReason: death.reason,
    shortBrief: '',
  }
  out.shortBrief = brief(out)
  return out
}

export async function runDagensAnalysis(
  onProgress?: (msg: string) => void,
): Promise<DagensReport> {
  const ymd = todayYmdStockholm()
  const dateLabel = stockholmDateLabel()
  const generatedAt = new Date().toISOString()
  const log: ProcessLogEntry[] = []

  onProgress?.('Hämtar dagens matcher från LiveScore…')
  const all = await fetchDayFixtures(ymd)
  const candidatesFx = pickCandidateFixtures(all, DAGENS_CANDIDATE_POOL)
  const eliteCount = all.filter((f) => f.priority >= DAGENS_ELITE_MIN).length
  const srcTag = all.every((f) => f.source === 'livescore')
    ? 'LiveScore'
    : `MIXED:${all[0]?.source ?? '?'}`

  log.push({
    step: 'OBSERVERA',
    lines: [
      `BUILD ${DAGENS_BUILD}. Datum ${dateLabel} (${ymd}). LiveScore ${all.length} matcher efter ban-filter; ${eliteCount} elite (UCL/UEL/top-5). Källa=${srcTag} (aldrig FotMob-dagslista).`,
      `Kandidatpool ${candidatesFx.length} (max ${DAGENS_MAX}, hellre färre): ${candidatesFx
        .slice(0, 8)
        .map((f) => `${f.home}–${f.away} (${f.leagueName})`)
        .join('; ') || 'inga'}${candidatesFx.length > 8 ? '…' : ''}.`,
      'Urval: LiveScore-only. UCL/UEL/UECL/top-5 först; EFL Trophy/AFC/ungdom bannlysta. FotMob endast intel efter val — ingen junk-fyllnad.',
    ],
  })

  onProgress?.('Samlar fakta per match (LiveScore-urval + FotMob/LiveScore-intel)…')
  const intels: DayIntel[] = []
  for (const fx of candidatesFx) {
    try {
      intels.push(await fetchDayIntelWithLive(fx, fetchDayIntel))
    } catch (err) {
      onProgress?.(
        `Hoppar ${fx.home}–${fx.away}: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }

  const observeExtra = intels.slice(0, 3).map((i) => {
    const f = i.fixture
    return `${f.home}–${f.away}: form ${i.formHome.join('')}/${i.formAway.join('')}; H2H ${i.h2hScores.length}; domare ${i.referee ?? 'saknas'}; LiveScore ${i.liveNote ?? '–'}.`
  })
  if (observeExtra.length) {
    log[0].lines.push(...observeExtra.slice(0, 2))
  }

  onProgress?.('TOLKA…')
  let analyses = intels.map(analyzeOne)
  log.push({
    step: 'TOLKA',
    lines: [
      `Styrkegap och första % satta för ${analyses.length} matcher (spik/halv/mål/gula var för sig).`,
      analyses
        .slice(0, 3)
        .map(
          (a) =>
            `${a.intel.fixture.home}: spik ${a.markets.spik.pick} ${a.markets.spik.pct ?? '–'} %, U3.5 ${a.markets.maal.pct ?? '–'} %.`,
        )
        .join(' '),
      'Fakta = FotMob + LiveScore (form/lineups/frånvaro); tolkning = gap, Poisson U3.5, kort-blend. Inga odds/folk.',
    ],
  })

  onProgress?.('UTMANA…')
  analyses = analyses.map((a) => {
    const notes = challenge(a.intel, a.markets)
    return applyChallenges({ ...a, challengeNotes: notes })
  })
  log.push({
    step: 'UTMANA',
    lines: [
      'Motargument kring skador, H2H-mål och skör spik har justerat %.',
      analyses
        .slice(0, 2)
        .map((a) => a.challengeNotes[0])
        .filter(Boolean)
        .join(' '),
      'Inga % tvingas till 90.',
    ],
  })

  onProgress?.('PRIORITERA…')
  const ranked = [...analyses].sort((a, b) => b.robustness - a.robustness)
  log.push({
    step: 'PRIORITERA',
    lines: [
      `Rangordning efter robusthet. Topp: ${ranked
        .slice(0, 3)
        .map(
          (a) =>
            `${a.intel.fixture.home}–${a.intel.fixture.away} (${a.robustness})`,
        )
        .join('; ')}.`,
      `Max ${DAGENS_MAX} matcher; bara de som klarar kvalitetskraven. Svaga marknader = Ej rekommenderad / underkänd.`,
      `Bästa marknad per match väljs fristående (inte kombinerat system).`,
    ],
  })

  onProgress?.('UNDERKÄNN…')
  const afterDeath = ranked.map((a) => {
    const d = deathCondition(a.intel, a.markets)
    return {
      ...a,
      deathCondition: d.death,
      rejected: d.reject,
      rejectReason: d.reason,
      shortBrief: brief({
        ...a,
        rejected: d.reject,
        rejectReason: d.reason,
        deathCondition: d.death,
      }),
    }
  })
  const rejected = afterDeath.filter((a) => a.rejected)
  log.push({
    step: 'UNDERKÄNN',
    lines: [
      `Underkända: ${rejected.length ? rejected.map((a) => `${a.intel.fixture.home} (${a.rejectReason})`).join(', ') : 'inga'}.`,
      'Dödsvillkor: redan startad/slut, eller alla marknader svaga.',
      'Överlevande går vidare — ingen utfyllnad med underkända.',
    ],
  })

  onProgress?.('ANPASSA…')
  // Filter-only: survivors that passed kill conditions, hard cap MAX, never pad
  const survivors = afterDeath.filter((a) => !a.rejected)
  const selected = survivors.slice(0, DAGENS_MAX)

  const shortfallNote =
    selected.length < DAGENS_MAX
      ? `${selected.length} av max ${DAGENS_MAX} klarade kvalitetskraven idag — hellre färre än svaga.`
      : null

  log.push({
    step: 'ANPASSA',
    lines: [
      `Slutlista ${selected.length}/${DAGENS_MAX} (endast filter-godkända)${shortfallNote ? ` — ${shortfallNote}` : ''}.`,
      `Kalibrering: Europa-first, marknader redovisas separat, tid ${new Date(generatedAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}.`,
      selected.map((a) => a.shortBrief).join(' ') || 'Inga spelvärda matcher idag.',
    ],
  })

  // LiveScore lines first so they never drop under the display cap.
  const liveLines = selected.map((a) => {
    const f = a.intel.fixture
    const fromSources = a.intel.sources.filter((s) =>
      /^LiveScore/i.test(s.label),
    )
    if (fromSources.length) {
      return fromSources.map(
        (s) =>
          `${s.label} · ${f.home}–${f.away}${s.note ? `: ${s.note}` : ''}`,
      )
    }
    if (a.intel.liveNote) {
      return [`LiveScore · ${f.home}–${f.away}: ${a.intel.liveNote}`]
    }
    return [`LiveScore · ${f.home}–${f.away}: ej anropad`]
  })
  const fotmobLines = selected.flatMap((a) =>
    a.intel.sources
      .filter((s) => !/^LiveScore/i.test(s.label))
      .map((s) => `${s.label} @ ${s.at}${s.note ? ` (${s.note})` : ''}`),
  )
  const sourcesSummary = [
    `LiveScore day feed ${ymd} (BUILD ${DAGENS_BUILD})`,
    ...liveLines.flat(),
    ...fotmobLines,
  ]
  const seen = new Set<string>()
  const uniqSources: string[] = []
  for (const s of sourcesSummary) {
    if (seen.has(s)) continue
    seen.add(s)
    uniqSources.push(s)
    if (uniqSources.length >= 24) break
  }

  return {
    dateYmd: ymd,
    dateLabel,
    generatedAt,
    processLog: log,
    candidates: afterDeath,
    selected,
    targetCount: DAGENS_MAX,
    shortfallNote,
    sourcesSummary: uniqSources,
  }
}
