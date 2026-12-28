#!/usr/bin/env node
/**
 * Past-round history: 90-day window, full-time signs, no invented results.
 * Run: node --experimental-strip-types --experimental-loader ./scripts/ts-loader.mjs scripts/verify-past-rounds.mjs
 */
import { readFileSync } from 'node:fs'
import { HISTORY_DAYS, mapSvsDraw } from '../src/lib/svs.ts'

const fails = []
function check(name, cond, detail) {
  if (!cond) fails.push(`${name}: ${detail}`)
  else console.log('ok', name)
}

const svs = readFileSync(new URL('../src/lib/svs.ts', import.meta.url), 'utf8')
const fotmob = readFileSync(new URL('../src/lib/fotmob.ts', import.meta.url), 'utf8')
const vite = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

check('history window is at least 90 days', HISTORY_DAYS >= 90, String(HISTORY_DAYS))
check('old 8-draw window is gone', !/base - 7/.test(svs), 'svs.ts still stops at base-7')
check('BUILD stamp', /TIPS_BUILD = '20261228c-free-choice-tips'/.test(fotmob), fotmob.match(/TIPS_BUILD = '[^']+'/)?.[0])
check('HTML cache bust', /kb-html-20261228c/.test(vite) && /kb-js-20261228c/.test(vite), 'vite caches')
check('HTML build meta', /20261228c-free-choice-tips/.test(html), 'index.html')

const extraTime = mapSvsDraw('stryktipset', {
  drawNumber: 4965,
  drawState: 'Finalized',
  regCloseTime: '2026-08-08T15:59:00+02:00',
  drawEvents: [
    {
      eventNumber: 3,
      match: {
        sportEventStatus: 'Ended',
        status: 'Slut',
        participants: [
          { type: 'home', name: 'IK Start' },
          { type: 'away', name: 'Fredrikstad FK' },
        ],
        result: [
          { sportEventResultType: 'Current', home: '0', away: '0' },
          { sportEventResultType: 'Fulltime', home: '0', away: '1' },
        ],
      },
    },
    {
      eventNumber: 6,
      match: {
        sportEventStatus: 'EndedAfterPenalties',
        status: 'Slut efter straffläggning',
        participants: [
          { type: 'home', name: 'Barnsley' },
          { type: 'away', name: 'Wigan' },
        ],
        result: [
          { sportEventResultType: 'Current', home: '1', away: '1' },
          { sportEventResultType: 'Fulltime', home: '1', away: '1' },
          { sportEventResultType: 'Penalties', home: '6', away: '5' },
        ],
      },
    },
    {
      eventNumber: 1,
      match: {
        sportEventStatus: 'NotStarted',
        status: 'Ej startad',
        participants: [
          { type: 'home', name: 'Hemma' },
          { type: 'away', name: 'Borta' },
        ],
      },
    },
  ],
})

const start = extraTime.matches.find((m) => m.nr === 3)
const pens = extraTime.matches.find((m) => m.nr === 6)
const open = extraTime.matches.find((m) => m.nr === 1)
check(
  'full time beats extra-time current score',
  start?.score === '0–1' && start?.result === '2',
  JSON.stringify(start),
)
check(
  'penalty match keeps 90-minute draw',
  pens?.score === '1–1' && pens?.result === 'X',
  JSON.stringify(pens),
)
check('unplayed match has no invented sign', !open?.result && !open?.score, JSON.stringify(open))

if (fails.length) {
  console.error('FAIL verify-past-rounds:')
  for (const f of fails) console.error(' -', f)
  process.exit(1)
}
console.log('OK verify-past-rounds')
