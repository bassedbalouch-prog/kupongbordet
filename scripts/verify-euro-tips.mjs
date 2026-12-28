#!/usr/bin/env node
/**
 * Parser checks on saved HTML snippets. No frozen live tip row in app code.
 */
import { readFileSync } from 'node:fs'
import { parseWrittenSigns, htmlToText } from '../shared/euroTips.mjs'

const fails = []
function check(name, cond, detail) {
  if (!cond) fails.push(`${name}: ${detail}`)
  else console.log('ok', name)
}

const matches = [
  { nr: 1, home: 'Everton', away: 'Manchester City' },
  { nr: 2, home: 'Tottenham', away: 'Brighton' },
  { nr: 3, home: 'Hull', away: 'Leeds' },
]

const afton = `
<p>1. Everton - Manchester City 2</p>
<p>2. Tottenham - Brighton 2</p>
<p>3. Hull - Leeds 2</p>
`
const parsed = parseWrittenSigns(afton, matches)
check('afton m1', parsed[1] === '2', JSON.stringify(parsed))
check('gardering 1X2', parseWrittenSigns('<p>1. Everton - Manchester City 1X2</p>', matches)[1] === '1X2', '1X2')

const live = `
<p>1. Everton - Manchester City</p>
<p>1X2</p>
<p>Din rad:</p>
`
check('sign on next line', parseWrittenSigns(live, matches)[1] === '1X2', JSON.stringify(parseWrittenSigns(live, matches)))

const spel = `
<p>1. Everton – Manchester City (Premier League)</p>
<p>Tips: 2 · 75 % konfidens</p>
`
check('tips label', parseWrittenSigns(spel, matches)[1] === '2', JSON.stringify(parseWrittenSigns(spel, matches)))

const score = `
<p>Everton – Manchester City</p>
<p>Manchester City vinner · 52 % chans · Gardera 12</p>
<p>ScorelyLab 1X2 %: 1: 24,7% · X: 23,3% · 2: 52%</p>
`
check('gardera not percent', parseWrittenSigns(score, matches)[1] === '12', JSON.stringify(parseWrittenSigns(score, matches)))

const src = readFileSync(new URL('../shared/euroTips.mjs', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/lib/tips.ts', import.meta.url), 'utf8')
check('no frozen afton row', !/2 2 2 1 X 2 2 1 X 2 2 2 2/.test(src + app), 'hardcoded row')
check('stryktipsetdata excluded', /stryktipsetdata/.test(src), 'block missing')
check('odds not a weight', !/svenskaFolket|favouriteOdds/.test(src), 'odds fields')
check('text helper', htmlToText('<b>X2</b>').includes('X2'), 'html')

if (fails.length) {
  console.error(fails.join('\n'))
  process.exit(1)
}
console.log('OK verify-euro-tips')
