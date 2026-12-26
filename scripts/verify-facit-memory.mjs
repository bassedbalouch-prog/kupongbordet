#!/usr/bin/env node
/**
 * Facit memory: persist sign+score, review rounds, feed last team/fixture.
 * Run: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/verify-facit-memory.mjs
 */
import {
  lastTeamMatch,
  lookupH2H,
  roundsFromMemory,
  upsertRounds,
} from '../src/lib/memory.ts'
import { persistFinishedDraw, isRoundReadyToLearn } from '../src/lib/learn.ts'
import { decideTip } from '../src/lib/tips.ts'

const fails = []
function check(name, cond, detail) {
  if (!cond) fails.push(`${name}: ${detail}`)
  else console.log('ok', name)
}

const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}

const draw = {
  product: 'stryktipset',
  drawNumber: '4985',
  label: 'Stryktipset v 52',
  closeTime: '2026-12-26T15:59:00+01:00',
  drawState: 'Closed',
  matches: [
    {
      nr: 1,
      home: 'Newcastle',
      away: 'Manchester City',
      league: 'Premier League',
      kickoff: '',
      odds: { '1': null, X: null, '2': null },
      folkPct: { '1': 0, X: 0, '2': 0 },
      status: 'open',
    },
    {
      nr: 2,
      home: 'Hull',
      away: 'Liverpool',
      league: 'Premier League',
      kickoff: '',
      odds: { '1': null, X: null, '2': null },
      folkPct: { '1': 0, X: 0, '2': 0 },
      result: 'X',
      score: '1–1',
      status: 'finished',
    },
    {
      nr: 10,
      home: 'Lincoln',
      away: 'West Bromwich',
      league: 'Championship',
      kickoff: '',
      odds: { '1': null, X: null, '2': null },
      folkPct: { '1': 0, X: 0, '2': 0 },
      result: 'X',
      score: '0–0',
      status: 'finished',
    },
    {
      nr: 13,
      home: 'West Ham',
      away: 'Norwich',
      league: 'Championship',
      kickoff: '',
      odds: { '1': null, X: null, '2': null },
      folkPct: { '1': 0, X: 0, '2': 0 },
      result: 'X',
      score: '1–1',
      status: 'finished',
    },
  ],
}

check(
  'partial round is not locked as fully learned',
  isRoundReadyToLearn(draw) === false,
  'Closed 3/4 should wait for last match',
)

const persisted = persistFinishedDraw(draw, [])
check('stores finished count', persisted.memory.length === 3, String(persisted.memory.length))
check(
  'stores Hull score and sign',
  persisted.memory.some((m) => m.home === 'Hull' && m.result === 'X' && m.score === '1–1'),
  JSON.stringify(persisted.memory),
)
check(
  'does not store unfinished Newcastle',
  !persisted.memory.some((m) => m.home === 'Newcastle'),
  'Newcastle should wait',
)

const rounds = JSON.parse(localStorage.getItem('kb2:rounds:v1') || '[]')
const r4985 = rounds.find((r) => r.drawNumber === '4985')
check('round snapshot saved', !!r4985, JSON.stringify(rounds))
check(
  'round keeps unfinished match for review',
  r4985?.matches?.some((m) => m.nr === 1 && !m.result),
  JSON.stringify(r4985),
)

const later = persistFinishedDraw(
  {
    ...draw,
    matches: draw.matches.map((m) =>
      m.nr === 1
        ? { ...m, result: '2', score: '0–2', status: 'finished' }
        : m,
    ),
  },
  persisted.memory,
)
check('late match is added after first persist', later.memory.length === 4, String(later.memory.length))

const lastHull = lastTeamMatch(later.memory, 'Hull')
check('last team result for Hull', lastHull?.row.score === '1–1', JSON.stringify(lastHull))

const h2h = lookupH2H(later.memory, 'Hull', 'Liverpool')
check('same-fixture history', h2h.meetings === 1 && h2h.recent[0]?.score === '1–1', JSON.stringify(h2h))

const grouped = upsertRounds([], roundsFromMemory(later.memory))
check('review groups by draw', grouped.some((r) => r.drawNumber === '4985'), JSON.stringify(grouped))

const nextTip = decideTip(
  {
    nr: 1,
    home: 'Hull',
    away: 'Liverpool',
    league: 'Premier League',
    kickoff: '',
    odds: { '1': 2, X: 3, '2': 4 },
    folkPct: { '1': 40, X: 30, '2': 30 },
    status: 'open',
  },
  later.memory,
)
check(
  'next tip cites last saved meeting',
  nextTip.steps.some((s) => /Senaste sparade mötet: Hull/.test(s) && /1–1/.test(s)),
  nextTip.steps.join(' | '),
)
check(
  'next tip cites last team result',
  nextTip.steps.some((s) => /Hull senast i minnet/.test(s)),
  nextTip.steps.join(' | '),
)
check('spik X still banned', !(nextTip.kind === 'spik' && nextTip.frame.join('') === 'X'), nextTip.frame.join(''))

if (fails.length) {
  console.error('FAIL verify-facit-memory:')
  for (const f of fails) console.error(' -', f)
  process.exit(1)
}
console.log('OK verify-facit-memory')
