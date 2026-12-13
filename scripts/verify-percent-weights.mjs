#!/usr/bin/env node
/**
 * Proof: spelvikter follow the user's selected signs.
 * Run: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/verify-percent-weights.mjs
 */
import {
  alignWeightRow,
  setWeight,
  weightsFromConviction,
  weightsOk,
} from '../src/lib/reduce.ts'
import { EUROPATIPSET } from '../src/data/sample.ts'
import { decideTip } from '../src/lib/tips.ts'

const fails = []
function check(name, cond, detail) {
  if (!cond) fails.push(`${name}: ${detail}`)
  else console.log('ok', name)
}

const base = EUROPATIPSET.matches[1]
const match = {
  ...base,
  intel: {
    source: 'LiveScore',
    sourceNote: '',
    injuries: [],
    formHome: ['D', 'D', 'W', 'L', 'D'],
    formAway: ['D', 'W', 'D', 'L', 'D'],
    formScoreHome: 0,
    formScoreAway: 0,
    lastMatchIsoHome: null,
    lastMatchIsoAway: null,
    h2h: [
      { ymd: '2025-01-01', home: 'Liverpool', away: 'Chelsea', score: '1-1', result: 'X' },
      { ymd: '2024-06-01', home: 'Chelsea', away: 'Liverpool', score: '0-0', result: 'X' },
      { ymd: '2024-01-01', home: 'Liverpool', away: 'Chelsea', score: '2-2', result: 'X' },
      { ymd: '2023-06-01', home: 'Chelsea', away: 'Liverpool', score: '1-1', result: 'X' },
    ],
    formationHome: null,
    formationAway: null,
    fotmobMatchId: null,
  },
}

const decision = decideTip(match, [])
const w1x = weightsFromConviction([match], [['1', 'X']], [decision])[0]
check('1X zeros unselected 2', w1x['2'] === 0, JSON.stringify(w1x))
check('1X sums to 100', w1x['1'] + w1x.X + w1x['2'] === 100, JSON.stringify(w1x))
check('1X does not dump ~90 on X', w1x.X < 85 && w1x['1'] >= 15, JSON.stringify(w1x))
check('1X weights both selected', w1x['1'] > 0 && w1x.X > 0, JSON.stringify(w1x))

const wx2 = weightsFromConviction([match], [['X', '2']], [decision])[0]
check('X2 zeros unselected 1', wx2['1'] === 0, JSON.stringify(wx2))
check('X2 sums to 100', wx2.X + wx2['2'] === 100, JSON.stringify(wx2))

const blocked = setWeight({ '1': 0, X: 40, '2': 60 }, '1', 1, ['X', '2'])
check('cannot put 1% on unselected 1 for X2', blocked['1'] === 0, JSON.stringify(blocked))
check('X2 stays on selected after blocked edit', blocked.X + blocked['2'] === 100, JSON.stringify(blocked))

const ninety = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 90, ['1', 'X'])
check('1-90 leaves last 10 on 1X', ninety['1'] === 90 && ninety.X === 10 && ninety['2'] === 0, JSON.stringify(ninety))

const one = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 1, ['1', 'X'])
check('1% on selected 1 leaves 99 on X', one['1'] === 1 && one.X === 99, JSON.stringify(one))

const restEdit = setWeight({ '1': 90, X: 10, '2': 0 }, 'X', 10, ['1', 'X'])
check('editing last selected 10 keeps 90/10', restEdit['1'] === 90 && restEdit.X === 10, JSON.stringify(restEdit))

const aligned = alignWeightRow({ '1': 1, X: 40, '2': 59 }, ['X', '2'])
check('align drops 1% from unselected 1 on X2', aligned['1'] === 0 && aligned.X + aligned['2'] === 100, JSON.stringify(aligned))

check(
  'weightsOk for aligned 1X',
  weightsOk([w1x], [['1', 'X']]),
  JSON.stringify(w1x),
)

const spike = weightsFromConviction([match], [['1']], [decision])[0]
check('spike 100 on selected 1', spike['1'] === 100 && spike.X === 0 && spike['2'] === 0, JSON.stringify(spike))

if (fails.length) {
  console.error(fails.join('\n'))
  process.exit(1)
}
console.log('all percent-weight checks passed')
