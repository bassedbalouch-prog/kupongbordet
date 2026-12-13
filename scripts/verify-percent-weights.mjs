#!/usr/bin/env node
/**
 * Proof: spelvikter follow the user's selected signs.
 * Run: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/verify-percent-weights.mjs
 */
import {
  alignWeightRow,
  setWeight,
  weightInputBounds,
  weightsFromConviction,
  weightsFromFolk,
  weightsFromFrame,
  weightsFromOdds,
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
check('1X weights both selected', w1x['1'] >= 10 && w1x.X >= 10, JSON.stringify(w1x))

const wx2 = weightsFromConviction([match], [['X', '2']], [decision])[0]
check('X2 zeros unselected 1', wx2['1'] === 0, JSON.stringify(wx2))
check('X2 sums to 100', wx2.X + wx2['2'] === 100, JSON.stringify(wx2))
check('X2 selected signs stay at least 10', wx2.X >= 10 && wx2['2'] >= 10, JSON.stringify(wx2))

const blocked = setWeight({ '1': 0, X: 40, '2': 60 }, '1', 1, ['X', '2'])
check('cannot put 1% on unselected 1 for X2', blocked['1'] === 0, JSON.stringify(blocked))
check('X2 stays on selected after blocked edit', blocked.X + blocked['2'] === 100, JSON.stringify(blocked))

const ninety = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 90, ['1', 'X'])
check('1-90 leaves last 10 on 1X', ninety['1'] === 90 && ninety.X === 10 && ninety['2'] === 0, JSON.stringify(ninety))

const one = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 1, ['1', 'X'])
check('1% on selected 1 clamps to 10 and leaves 90 on X', one['1'] === 10 && one.X === 90, JSON.stringify(one))

const two = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 2, ['1', 'X'])
check('2% on selected 1 clamps to 10 and leaves 90 on X', two['1'] === 10 && two.X === 90, JSON.stringify(two))

const over = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 95, ['1', 'X'])
check('95% on halv clamps to 90 and leaves 10', over['1'] === 90 && over.X === 10 && over['2'] === 0, JSON.stringify(over))

const ten = setWeight({ '1': 60, X: 40, '2': 0 }, '1', 10, ['1', 'X'])
check('10% on halv leaves 90 on the other selected sign', ten['1'] === 10 && ten.X === 90, JSON.stringify(ten))

const restEdit = setWeight({ '1': 90, X: 10, '2': 0 }, 'X', 10, ['1', 'X'])
check('editing last selected 10 keeps 90/10', restEdit['1'] === 90 && restEdit.X === 10, JSON.stringify(restEdit))

const aligned = alignWeightRow({ '1': 1, X: 40, '2': 59 }, ['X', '2'])
check(
  'align drops 1% from unselected 1 on X2',
  aligned['1'] === 0 && aligned.X + aligned['2'] === 100 && aligned.X >= 10 && aligned['2'] >= 10,
  JSON.stringify(aligned),
)

const lifted = alignWeightRow({ '1': 2, X: 0, '2': 98 }, ['1', '2'])
check(
  'align lifts selected 2% to at least 10 and keeps sum 100',
  lifted['1'] >= 10 && lifted['2'] >= 10 && lifted.X === 0 && lifted['1'] + lifted['2'] === 100,
  JSON.stringify(lifted),
)

const keep = alignWeightRow({ '1': 90, X: 10, '2': 0 }, ['1', 'X'])
check('align keeps valid 90/10', keep['1'] === 90 && keep.X === 10 && keep['2'] === 0, JSON.stringify(keep))

const lowHel = alignWeightRow({ '1': 1, X: 2, '2': 97 }, ['1', 'X', '2'])
check(
  'align lifts hel signs under 10',
  lowHel['1'] >= 10 && lowHel.X >= 10 && lowHel['2'] >= 10 && lowHel['1'] + lowHel.X + lowHel['2'] === 100,
  JSON.stringify(lowHel),
)

const helLow = setWeight({ '1': 50, X: 30, '2': 20 }, '1', 2, ['1', 'X', '2'])
check(
  '2% on hel clamps to 10 and others stay at least 10',
  helLow['1'] === 10 && helLow.X >= 10 && helLow['2'] >= 10 && helLow['1'] + helLow.X + helLow['2'] === 100,
  JSON.stringify(helLow),
)

const helHigh = setWeight({ '1': 50, X: 30, '2': 20 }, '1', 98, ['1', 'X', '2'])
check(
  '98% on hel clamps to 80 and others stay at least 10',
  helHigh['1'] === 80 && helHigh.X >= 10 && helHigh['2'] >= 10 && helHigh['1'] + helHigh.X + helHigh['2'] === 100,
  JSON.stringify(helHigh),
)

const helMid = setWeight({ '1': 80, X: 10, '2': 10 }, 'X', 80, ['1', 'X', '2'])
check(
  'hel edit of 80 leaves the other selected signs at least 10',
  helMid.X === 80 && helMid['1'] >= 10 && helMid['2'] >= 10 && helMid['1'] + helMid.X + helMid['2'] === 100,
  JSON.stringify(helMid),
)

const boundsHalf = weightInputBounds(['1', 'X'])
check('halv bounds are 10-90', boundsHalf.min === 10 && boundsHalf.max === 90, JSON.stringify(boundsHalf))
const boundsHel = weightInputBounds(['1', 'X', '2'])
check('hel bounds are 10-80', boundsHel.min === 10 && boundsHel.max === 80, JSON.stringify(boundsHel))
const boundsSpik = weightInputBounds(['2'])
check('spik bounds stay 100', boundsSpik.min === 100 && boundsSpik.max === 100, JSON.stringify(boundsSpik))

const evenHel = weightsFromFrame([['1', 'X', '2']])[0]
check(
  'even hel stays at least 10 and sums to 100',
  evenHel['1'] >= 10 && evenHel.X >= 10 && evenHel['2'] >= 10 && evenHel['1'] + evenHel.X + evenHel['2'] === 100,
  JSON.stringify(evenHel),
)

const folk = weightsFromFolk(
  [{ ...match, folkPct: { '1': 1, X: 1, '2': 98 } }],
  [['1', 'X', '2']],
)[0]
check(
  'folk seed keeps every selected sign at least 10',
  folk['1'] >= 10 && folk.X >= 10 && folk['2'] >= 10 && folk['1'] + folk.X + folk['2'] === 100,
  JSON.stringify(folk),
)

const odds = weightsFromOdds(
  [{ ...match, odds: { '1': 1.05, X: 40, '2': 50 } }],
  [['1', 'X']],
)[0]
check(
  'odds seed keeps halv signs at least 10 and unselected at 0',
  odds['1'] >= 10 && odds.X >= 10 && odds['2'] === 0 && odds['1'] + odds.X === 100,
  JSON.stringify(odds),
)

const convHel = weightsFromConviction([match], [['1', 'X', '2']], [decision])[0]
check(
  'conviction hel keeps every sign at least 10',
  convHel['1'] >= 10 && convHel.X >= 10 && convHel['2'] >= 10 && convHel['1'] + convHel.X + convHel['2'] === 100,
  JSON.stringify(convHel),
)

const spikeEdit = setWeight({ '1': 100, X: 0, '2': 0 }, '1', 2, ['1'])
check('spik stays 100 on the single sign', spikeEdit['1'] === 100 && spikeEdit.X === 0 && spikeEdit['2'] === 0, JSON.stringify(spikeEdit))

check(
  'weightsOk rejects selected 2%',
  !weightsOk([{ '1': 2, X: 98, '2': 0 }], [['1', 'X']]),
  '2% should fail',
)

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
