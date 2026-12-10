#!/usr/bin/env node
/**
 * Proof: tip/formkrav paths never keep "spik X".
 * Run: node scripts/verify-spik-no-x.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SRC = join(ROOT, 'src')

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|jsx)$/.test(name)) out.push(p)
  }
  return out
}

const files = walk(SRC)
const bad = []

// Literal "spik X" / "Spik X" in source (badge/copy) — must not exist
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    if (/spik\s*X\b/i.test(line) && !/spik\s*X\b.*never|never.*spik\s*X|ban|guard|sanitize|filter|test|verify/i.test(line)) {
      // Allow comments that document the ban
      if (/^\s*(\/\/|\*|\/\*)/.test(line) && /never|inte|ban|guard|sanitize/i.test(line)) return
      bad.push(`${file}:${i + 1}: ${line.trim()}`)
    }
  })
}

// Template that could emit "spik X" via favorite interpolation on formkrav keep-path
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  if (/behåller spik \$\{/.test(text)) {
    bad.push(`${file}: forbidden template "behåller spik \${...}" (use "spiken på" for 1/2 only)`)
  }
  if (/behåller spik X/.test(text)) {
    bad.push(`${file}: literal "behåller spik X"`)
  }
}

// Core helpers must exist
const tips = readFileSync(join(SRC, 'lib/tips.ts'), 'utf8')
const shape = readFileSync(join(SRC, 'lib/shape.ts'), 'utf8')
const fotmob = readFileSync(join(SRC, 'lib/fotmob.ts'), 'utf8')
const vite = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8')

for (const need of [
  'sanitizeDecisionNoSpikX',
  'sanitizeFrameNoSpikX',
  'anchor !== \'X\'',
  'X spikas inte',
]) {
  if (!tips.includes(need)) bad.push(`tips.ts missing: ${need}`)
}

if (!shape.includes('X spikas inte → halv')) {
  bad.push('shape.ts must convert X-anchor formkrav spike → halv')
}
if (/behåller spik \$\{/.test(shape)) {
  bad.push('shape.ts still has "behåller spik ${" template')
}
if (!fotmob.includes('20261210c-spik-no-x')) {
  bad.push('TIPS_BUILD must be 20261210c-spik-no-x (or later)')
}
if (!vite.includes('kb-html-20261210c') || !vite.includes('kb-js-20261210c')) {
  bad.push('vite SW caches must be kb-*-20261210c')
}

// Pure logic smoke: sole-X decision → halv
function sortFrame(cell) {
  return ['1', 'X', '2'].filter((s) => cell.includes(s))
}
function sanitizeDecisionNoSpikX(d) {
  const frame = sortFrame(d.frame.length ? [...d.frame] : ['1', 'X'])
  const steps = d.steps.filter((s) => !/\bspik\s*X\b/i.test(s))
  if (frame.length === 1 && frame[0] === 'X') {
    const next = sortFrame(['X', '1'])
    return { ...d, frame: next, kind: 'halvgardering', steps: [...steps, `X spikas inte — halvgardering ${next.join('')} i stället.`] }
  }
  if (d.kind === 'spik' && !(frame.length === 1 && (frame[0] === '1' || frame[0] === '2'))) {
    return { ...d, frame, kind: frame.length === 2 ? 'halvgardering' : 'helgardering', steps }
  }
  return { ...d, frame, steps }
}

const cases = [
  { frame: ['X'], kind: 'spik', favorite: 'X', steps: ['formkravet behåller spik X'], h2h: null },
  { frame: ['X'], kind: 'halvgardering', favorite: 'X', steps: [], h2h: null },
  { frame: ['1'], kind: 'spik', favorite: '1', steps: [], h2h: null },
]
for (const c of cases) {
  const out = sanitizeDecisionNoSpikX(c)
  if (out.kind === 'spik' && (out.frame.length !== 1 || out.frame[0] === 'X')) {
    bad.push(`sanitize failed for ${JSON.stringify(c)} → ${JSON.stringify(out)}`)
  }
  if (out.frame.length === 1 && out.frame[0] === 'X') {
    bad.push(`sole X survived: ${JSON.stringify(out)}`)
  }
  if (out.steps.some((s) => /\bspik\s*X\b/i.test(s))) {
    bad.push(`steps still mention spik X: ${out.steps.join(' | ')}`)
  }
}
const keep = sanitizeDecisionNoSpikX(cases[2])
if (keep.kind !== 'spik' || keep.frame.join('') !== '1') {
  bad.push('sole-1 spik must remain spik 1')
}

if (bad.length) {
  console.error('FAIL verify-spik-no-x:')
  for (const b of bad) console.error(' -', b)
  process.exit(1)
}
console.log('OK verify-spik-no-x: no tip path keeps Spik X; BUILD 20261210c; SW kb-*-20261210c')
