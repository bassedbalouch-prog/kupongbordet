#!/usr/bin/env node
/**
 * Proof: spelvikter follow the user's selected signs.
 * Run: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/verify-percent-weights.mjs
 */
import {
  alignWeightRow,
  alignWeightsToFrame,
  enforceWeightRow,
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

const lincoln = alignWeightRow({ '1': 40, X: 58, '2': 2 }, ['1', 'X', '2'])
check(
  'Lincoln 40/58/2 lifts the 2% sign to at least 10 and sums to 100',
  lincoln['1'] >= 10 &&
    lincoln.X >= 10 &&
    lincoln['2'] >= 10 &&
    lincoln['1'] + lincoln.X + lincoln['2'] === 100 &&
    lincoln['2'] !== 2,
  JSON.stringify(lincoln),
)

const enforcedLow = enforceWeightRow({ '1': 40, X: 58, '2': 2 }, ['1', 'X', '2'])
check(
  'enforce lifts hel 2% and keeps unselected at 0',
  enforcedLow['1'] >= 10 &&
    enforcedLow.X >= 10 &&
    enforcedLow['2'] >= 10 &&
    enforcedLow['1'] + enforcedLow.X + enforcedLow['2'] === 100,
  JSON.stringify(enforcedLow),
)

for (const cell of [['X', '2'], ['1', 'X'], ['1', '2']]) {
  const collapsed = alignWeightRow(
    cell[0] === 'X'
      ? { '1': 0, X: 100, '2': 0 }
      : cell[1] === 'X'
        ? { '1': 0, X: 100, '2': 0 }
        : { '1': 100, X: 0, '2': 0 },
    cell,
  )
  const selected = cell.map((s) => collapsed[s])
  const unselectedZero = ['1', 'X', '2']
    .filter((s) => !cell.includes(s))
    .every((s) => collapsed[s] === 0)
  check(
    `halv ${cell.join('')} never collapses to 100/0`,
    selected.every((v) => v >= 10 && v <= 90) &&
      selected[0] + selected[1] === 100 &&
      unselectedZero &&
      !selected.includes(100) &&
      !selected.includes(0),
    JSON.stringify(collapsed),
  )
}

const parma = alignWeightRow({ '1': 0, X: 100, '2': 0 }, ['X', '2'])
check(
  'Parma X2 with X 100 and 2 at 0 becomes a real halv split',
  parma['1'] === 0 &&
    parma.X >= 10 &&
    parma.X <= 90 &&
    parma['2'] >= 10 &&
    parma['2'] <= 90 &&
    parma.X + parma['2'] === 100 &&
    parma.X !== 100 &&
    parma['2'] !== 0,
  JSON.stringify(parma),
)

const parmaFlip = alignWeightRow({ '1': 0, X: 0, '2': 100 }, ['X', '2'])
check(
  'X2 with 2 at 100 and X at 0 keeps both selected signs at least 10',
  parmaFlip.X >= 10 &&
    parmaFlip['2'] >= 10 &&
    parmaFlip.X < 100 &&
    parmaFlip['2'] < 100 &&
    parmaFlip['1'] === 0 &&
    parmaFlip.X + parmaFlip['2'] === 100,
  JSON.stringify(parmaFlip),
)

const loaded = alignWeightsToFrame(
  [
    { '1': 40, X: 58, '2': 2 },
    { '1': 0, X: 100, '2': 0 },
  ],
  [
    ['1', 'X', '2'],
    ['X', '2'],
  ],
)
check(
  'load align enforces floor on stored 40/58/2 and X2 100/0',
  loaded[0]['2'] >= 10 &&
    loaded[0]['1'] + loaded[0].X + loaded[0]['2'] === 100 &&
    loaded[1].X >= 10 &&
    loaded[1]['2'] >= 10 &&
    loaded[1].X !== 100 &&
    loaded[1]['2'] !== 0 &&
    loaded[1]['1'] === 0,
  JSON.stringify(loaded),
)

const seeded = weightsFromConviction(
  [match, match],
  [
    ['1', 'X', '2'],
    ['X', '2'],
  ],
  [decision, { ...decision, favorite: 'X' }],
)
const seededAligned = alignWeightsToFrame(seeded, [
  ['1', 'X', '2'],
  ['X', '2'],
])
check(
  'conviction seed stays floored after align',
  seededAligned[0]['1'] >= 10 &&
    seededAligned[0].X >= 10 &&
    seededAligned[0]['2'] >= 10 &&
    seededAligned[0]['1'] + seededAligned[0].X + seededAligned[0]['2'] === 100 &&
    seededAligned[1].X >= 10 &&
    seededAligned[1]['2'] >= 10 &&
    seededAligned[1]['1'] === 0 &&
    seededAligned[1].X + seededAligned[1]['2'] === 100 &&
    seededAligned[1].X !== 100 &&
    seededAligned[1]['2'] !== 0,
  JSON.stringify(seededAligned),
)

check(
  'weightsOk rejects halv 100/0',
  !weightsOk([{ '1': 0, X: 100, '2': 0 }], [['X', '2']]),
  '100/0 should fail',
)

check(
  'weightsOk rejects hel 40/58/2',
  !weightsOk([{ '1': 40, X: 58, '2': 2 }], [['1', 'X', '2']]),
  '2% should fail',
)

if (fails.length) {
  console.error(fails.join('\n'))
  process.exit(1)
}
console.log('all percent-weight checks passed')
