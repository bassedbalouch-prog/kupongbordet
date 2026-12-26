#!/usr/bin/env node
/**
 * Tips look back at saved facit, check injuries, and fall back to H2H.
 * Run: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/verify-tips-history-injuries.mjs
 */
import { teamRecentForm } from '../src/lib/memory.ts'
import { liveNeedsFotmob } from '../src/lib/livescore.ts'
import { decideTip } from '../src/lib/tips.ts'

const fails = []
function check(name, cond, detail) {
  if (!cond) fails.push(`${name}: ${detail}`)
  else console.log('ok', name)
}

function mem(partial) {
  return {
    product: 'europatipset',
    folkSign: null,
    folkPct: {},
    ...partial,
  }
}

const memory = [
  mem({
    id: 'e-2635-4',
    drawNumber: '2635',
    ymd: '2026-12-20',
    home: 'Sunderland',
    away: 'Crystal Palace',
    result: '2',
    score: '0–2',
  }),
  mem({
    id: 'e-2635-1',
    drawNumber: '2635',
    ymd: '2026-12-20',
    home: 'Arsenal',
    away: 'Manchester United',
    result: '1',
    score: '2–0',
  }),
  mem({
    id: 's-4984-2',
    product: 'stryktipset',
    drawNumber: '4984',
    ymd: '2026-12-19',
    home: 'Manchester City',
    away: 'Crystal Palace',
    result: '1',
    score: '3–1',
  }),
  mem({
    id: 'h2h-1',
    drawNumber: '2501',
    ymd: '2025-04-12',
    home: 'Crystal Palace',
    away: 'Arsenal',
    result: '2',
    score: '0–2',
  }),
  mem({
    id: 'h2h-2',
    drawNumber: '2440',
    ymd: '2024-12-21',
    home: 'Arsenal',
    away: 'Crystal Palace',
    result: '1',
    score: '3–1',
  }),
]

const palaceForm = teamRecentForm(memory, 'Crystal Palace')
check(
  'saved form for Palace is newest first',
  palaceForm.form[0] === 'W' && palaceForm.form.includes('L'),
  JSON.stringify(palaceForm),
)

const openMatch = {
  nr: 1,
  home: 'Crystal Palace',
  away: 'Arsenal',
  league: 'Premier League',
  kickoff: 'sön 27 dec 20:00',
  odds: { '1': 4.2, X: 3.6, '2': 1.8 },
  folkPct: { '1': 18, X: 22, '2': 60 },
  status: 'open',
}

const intelWithInjuries = {
  source: 'LiveScore',
  sourceNote: 'LiveScore event 1793711: form 6+6, frånvaro 11.',
  injuriesChecked: true,
  injuries: [
    {
      team: 'Crystal Palace',
      name: 'Jean-Philippe Mateta',
      detail: 'LiveScore Hamstring strain',
      severity: 'out',
      side: 'home',
    },
    {
      team: 'Arsenal',
      name: 'Bukayo Saka',
      detail: 'LiveScore Thigh injury',
      severity: 'out',
      side: 'away',
    },
  ],
  formHome: ['W', 'L', 'W', 'D', 'L', 'W'],
  formAway: ['W', 'W', 'D', 'W', 'W', 'L'],
  formScoreHome: 0.4,
  formScoreAway: 2.1,
  lastMatchIsoHome: '2026-12-20T15:00:00Z',
  lastMatchIsoAway: '2026-12-20T16:30:00Z',
  h2h: [],
  formationHome: null,
  formationAway: null,
  fotmobMatchId: null,
  liveEventId: '1793711',
}

const withInjuries = decideTip({ ...openMatch, intel: intelWithInjuries }, memory)
check(
  'tip cites saved Palace result',
  withInjuries.steps.some((s) => /Crystal Palace senast i minnet/.test(s) && /0–2|3–1/.test(s)),
  withInjuries.steps.join(' | '),
)
check(
  'tip cites saved Palace form',
  withInjuries.steps.some((s) => /Crystal Palace sparad form:/.test(s)),
  withInjuries.steps.join(' | '),
)
check(
  'tip cites LiveScore injuries',
  withInjuries.steps.some((s) => /Frånvaro \(LiveScore\):/.test(s) && /Mateta/.test(s) && /Saka/.test(s)),
  withInjuries.steps.join(' | '),
)
check(
  'card shows memory lookup',
  (withInjuries.cardLines ?? []).some((s) => /senast i minnet/.test(s)),
  JSON.stringify(withInjuries.cardLines),
)
check(
  'card shows injuries',
  (withInjuries.cardLines ?? []).some((s) => /Frånvaro \(LiveScore\)/.test(s)),
  JSON.stringify(withInjuries.cardLines),
)
check(
  'odds are not used for the pick',
  withInjuries.steps.every((s) => !/odds\s*[:=]/i.test(s) && !/folkstreck/i.test(s)),
  withInjuries.steps.join(' | '),
)
check(
  'spik X still banned',
  !(withInjuries.kind === 'spik' && withInjuries.frame.join('') === 'X'),
  withInjuries.frame.join(''),
)

const missingAbsences = decideTip(
  {
    ...openMatch,
    intel: {
      ...intelWithInjuries,
      injuries: [],
      injuriesChecked: false,
      liveEventId: '1793711',
      sourceNote: 'LiveScore event 1793711: frånvaro okänd.',
    },
  },
  memory,
)
check(
  'missing injuries still produces a tip',
  missingAbsences.frame.length >= 1,
  JSON.stringify(missingAbsences.frame),
)
check(
  'missing injuries falls back to app H2H',
  missingAbsences.steps.some((s) => /frånvarodata saknas/.test(s) && /H2H/.test(s)),
  missingAbsences.steps.join(' | '),
)
check(
  'missing injuries does not force a blocked/empty frame',
  missingAbsences.kind === 'halvgardering' ||
    missingAbsences.kind === 'helgardering' ||
    missingAbsences.kind === 'spik',
  missingAbsences.kind,
)
check(
  'H2H fallback still bans spik X',
  !(missingAbsences.kind === 'spik' && missingAbsences.frame.join('') === 'X'),
  missingAbsences.frame.join(''),
)

const noIntel = decideTip(openMatch, memory)
check(
  'no intel still reads saved facit',
  noIntel.steps.some((s) => /senast i minnet/.test(s)),
  noIntel.steps.join(' | '),
)
check(
  'no intel uses H2H fallback',
  noIntel.steps.some((s) => /frånvarodata saknas/.test(s) && /appminnet/.test(s)),
  noIntel.steps.join(' | '),
)

check(
  'FotMob only if LiveScore injuries unchecked',
  liveNeedsFotmob({
    ok: true,
    note: 'x',
    formHome: ['W', 'W', 'D'],
    formAway: ['L', 'W', 'W'],
    formScoreHome: 1,
    formScoreAway: 1,
    lastMatchIsoHome: null,
    lastMatchIsoAway: null,
    h2h: [],
    injuries: [{ team: 'A', name: 'X', detail: 'skada', severity: 'out', side: 'home' }],
    formationHome: '4-3-3',
    formationAway: '4-2-3-1',
    liveEventId: '1',
    liveHomeId: '1',
    liveAwayId: '2',
    injuriesChecked: true,
  }) === false,
  'solid LiveScore should skip FotMob',
)
check(
  'FotMob needed when LiveScore injuries unchecked',
  liveNeedsFotmob({
    ok: true,
    note: 'x',
    formHome: ['W', 'W', 'D'],
    formAway: ['L', 'W', 'W'],
    formScoreHome: 1,
    formScoreAway: 1,
    lastMatchIsoHome: null,
    lastMatchIsoAway: null,
    h2h: [],
    injuries: [],
    formationHome: '4-3-3',
    formationAway: '4-2-3-1',
    liveEventId: '1',
    liveHomeId: '1',
    liveAwayId: '2',
    injuriesChecked: false,
  }) === true,
  'unchecked injuries should call FotMob',
)

if (fails.length) {
  console.error('FAIL verify-tips-history-injuries:')
  for (const f of fails) console.error(' -', f)
  process.exit(1)
}
console.log('OK verify-tips-history-injuries')
console.log('EXAMPLE injuries', withInjuries.kind, withInjuries.frame.join(''), withInjuries.cardLines)
console.log('EXAMPLE fallback', missingAbsences.kind, missingAbsences.frame.join(''), missingAbsences.cardLines)
