/**
 * Live Europatipset sign tips from Swedish pages.
 * Discovers current articles, reads written 1/X/2 (and garderingar),
 * and never stores a frozen tip row. Odds and folkstreck are ignored.
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const ALLOWED_HOSTS = new Set([
  'www.aftonbladet.se',
  'aftonbladet.se',
  'bettingstugan.se',
  'www.bettingstugan.se',
  'hockeynews.se',
  'www.hockeynews.se',
  'spelkanalen.se',
  'www.spelkanalen.se',
  'www.rekatochklart.com',
  'rekatochklart.com',
  'spelcash.se',
  'www.spelcash.se',
  'liverattning.se',
  'www.liverattning.se',
  'www.fotbollskanalen.se',
  'fotbollskanalen.se',
  'scorelylab.com',
  'www.scorelylab.com',
  'www.expressen.se',
  'expressen.se',
  'hurbra.se',
  'www.hurbra.se',
  'speltips.se',
  'www.speltips.se',
  'www.tvmatchen.nu',
  'tvmatchen.nu',
])

const BLOCKED_HOST = /stryktipsetdata\.se$/i

const ODDS_CALC =
  /räknade från oddsen|räknat från oddsen|sannolikheterna kommer från oddsen|system(?:en|förslagen)? räknas från odds/i

const SIGN_TOKEN = /^(1X2|1X|X2|12|1|X|2)$/i

/** @typedef {{ nr: number, home: string, away: string }} TipMatch */
/** @typedef {{ '1': number, X: number, '2': number }} SignCounts */

function fold(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '')
}

const ALIASES = [
  [/manchester city|man city|mancity/g, 'manchestercity'],
  [/manchester united|man united|man utd|man u\b/g, 'manchesterunited'],
  [/queens park rangers|qpr/g, 'queensparkrangers'],
  [/sheffield united|sheffield u\b/g, 'sheffieldunited'],
  [/nottingham forest|nottingham/g, 'nottingham'],
  [/crystal palace|crystal p\b/g, 'crystalpalace'],
  [/west ham/g, 'westham'],
  [/tottenham|spurs/g, 'tottenham'],
  [/southampton|soton/g, 'southampton'],
  [/bournemouth|bournem/g, 'bournemouth'],
]

function teamKey(name) {
  let s = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
  for (const [re, rep] of ALIASES) s = s.replace(re, rep)
  return fold(s)
}

function textHasTeam(text, team) {
  const key = teamKey(team)
  if (!key) return false
  const hay = teamKey(text)
  if (hay.includes(key)) return true
  // Short coupon names: Man City, Sheffield U, QPR
  const raw = fold(text)
  if (key.length >= 5 && raw.includes(key.slice(0, Math.min(key.length, 8)))) {
    return raw.includes(key.slice(0, 5))
  }
  return false
}

export function htmlToText(raw) {
  let s = String(raw || '')
  s = s.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
  s = s.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
  s = s.replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
  s = s.replace(/<br\s*\/?>/gi, '\n')
  s = s.replace(/<\/(p|div|li|h[1-6]|tr|section|article|header)>/gi, '\n')
  s = s.replace(/<[^>]+>/g, ' ')
  s = s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z]+;/gi, ' ')
  s = s.replace(/[ \t]+/g, ' ')
  s = s.replace(/\n\s*\n+/g, '\n')
  return s
}

function normalizeSign(raw) {
  const t = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^12X]/g, '')
  if (!SIGN_TOKEN.test(t)) return null
  const order = ['1', 'X', '2']
  const signs = order.filter((s) => t.includes(s))
  return signs.length ? signs.join('') : null
}

function signsOf(token) {
  const n = normalizeSign(token)
  return n ? n.split('') : []
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

function allowedUrl(url) {
  const host = hostOf(url)
  if (!host || BLOCKED_HOST.test(host)) return false
  return ALLOWED_HOSTS.has(host)
}

function absolutize(href, base) {
  try {
    return new URL(href, base).href
  } catch {
    return null
  }
}

function extractLinks(html, base) {
  const out = []
  const re = /href\s*=\s*["']([^"']+)["']/gi
  let m
  while ((m = re.exec(html))) {
    const abs = absolutize(m[1], base)
    if (abs && allowedUrl(abs)) out.push(abs.split('#')[0])
  }
  return [...new Set(out)]
}

async function fetchHtml(url, timeoutMs = 8000) {
  if (!allowedUrl(url)) {
    return { ok: false, status: 0, html: '', reason: 'värd utanför listan' }
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'sv-SE,sv;q=0.9,en;q=0.8',
        'User-Agent': UA,
      },
      redirect: 'follow',
      signal: ctrl.signal,
    })
    const html = await res.text()
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        html,
        reason: `HTTP ${res.status}`,
      }
    }
    return { ok: true, status: res.status, html, reason: null }
  } catch (err) {
    const reason = err?.name === 'AbortError' ? 'timeout' : String(err?.message || err)
    return { ok: false, status: 0, html: '', reason }
  } finally {
    clearTimeout(timer)
  }
}

function stockholmParts(iso) {
  const d = iso ? new Date(iso) : new Date()
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(Number.isNaN(d.getTime()) ? new Date() : d)
  const year = parts.find((p) => p.type === 'year')?.value
  const month = parts.find((p) => p.type === 'month')?.value
  const day = parts.find((p) => p.type === 'day')?.value
  return { year, month, day, ymd: `${year}-${month}-${day}` }
}

function dateNeedles(closeIso) {
  const { year, month, day } = stockholmParts(closeIso)
  const d = String(Number(day))
  const m = String(Number(month))
  return {
    year,
    month,
    day,
    ymd: `${year}-${month}-${day}`,
    needles: [
      `${d}/${m}`,
      `${day}/${month}`,
      `${d}-${m}`,
      `${day}-${month}`,
      `${year}-${month}-${day}`,
      `${d} ${monthName(month)}`,
      `${day} ${monthName(month)}`,
      `${d} ${monthName(month).slice(0, 3)}`,
      `${day} ${monthName(month).slice(0, 3)}`,
    ],
  }
}

function monthName(mm) {
  return (
    {
      '01': 'januari',
      '02': 'februari',
      '03': 'mars',
      '04': 'april',
      '05': 'maj',
      '06': 'juni',
      '07': 'juli',
      '08': 'augusti',
      '09': 'september',
      10: 'oktober',
      11: 'november',
      12: 'december',
    }[mm] || ''
  )
}

function pageLooksLikeDraw(html, text, draw) {
  const blob = `${text}\n${html}`.toLowerCase()
  const dates = dateNeedles(draw.closeTime)
  const dateHit = dates.needles.some((n) => n && blob.includes(n.toLowerCase()))
  const drawHit = !!(draw.drawNumber && blob.includes(String(draw.drawNumber)))
  let hits = 0
  for (const m of draw.matches) {
    if (textHasTeam(text, m.home) && textHasTeam(text, m.away)) hits += 1
  }
  // Date or draw number is required. Team names alone repeat across rounds.
  if (dateHit || drawHit) return hits >= 6 || dateHit
  return false
}

function oddsDerived(html, text) {
  return ODDS_CALC.test(text) || ODDS_CALC.test(html)
}

function lineTeamsMatch(line, match) {
  return textHasTeam(line, match.home) && textHasTeam(line, match.away)
}

function findMatchOnLine(line, matches) {
  const numbered = line.match(/^\s*(\d{1,2})[.)]\s+/)
  if (numbered) {
    const nr = Number(numbered[1])
    const hit = matches.find((m) => m.nr === nr)
    if (hit && lineTeamsMatch(line, hit)) return hit
  }
  const hits = matches.filter((m) => lineTeamsMatch(line, m))
  return hits.length === 1 ? hits[0] : null
}

function signAtEnd(line) {
  const m = String(line)
    .trim()
    .match(/(?:^|[\s:–-])(1X2|1X|X2|12|1|X|2)\s*$/i)
  return m ? normalizeSign(m[1]) : null
}

/**
 * First written sign per match wins (match tip before a later system row).
 * @returns {Record<number, string>}
 */
export function parseWrittenSigns(html, matches) {
  /** @type {Record<number, string>} */
  const found = {}
  const text = htmlToText(html)
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  // Fotbollskanalen coupon: selected buttons are marked in HTML.
  const fk = parseFotbollskanalenCoupon(html, matches)
  for (const [nr, sign] of Object.entries(fk)) found[Number(nr)] = sign

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const match = findMatchOnLine(line, matches)
    if (!match || found[match.nr]) continue

    let sign = signAtEnd(line)
    if (!sign) {
      const next = lines[i + 1] || ''
      const after = lines[i + 2] || ''
      // A lone 1/X/2 on the next line is a tip only when it is not a coupon
      // widget that then lists the other two buttons.
      if (SIGN_TOKEN.test(next) && !SIGN_TOKEN.test(after)) {
        sign = normalizeSign(next)
      }
      const tips = next.match(/^tips:\s*(1X2|1X|X2|12|1|X|2)\b/i)
      if (tips) sign = normalizeSign(tips[1])
      const gard = next.match(/gardera\s+(1X2|1X|X2|12|1|X|2)\b/i)
      if (gard) sign = normalizeSign(gard[1])
    }
    if (!sign) {
      const tips = line.match(/tips:\s*(1X2|1X|X2|12|1|X|2)\b/i)
      if (tips) sign = normalizeSign(tips[1])
      const gard = line.match(/gardera\s+(1X2|1X|X2|12|1|X|2)\b/i)
      if (gard) sign = normalizeSign(gard[1])
    }
    if (sign) found[match.nr] = sign
  }

  // ScorelyLab and similar: "Gardera 12" near the fixture, without using percents.
  if (Object.keys(found).length < matches.length) {
    for (const match of matches) {
      if (found[match.nr]) continue
      const re = new RegExp(
        `${escapeRe(match.home)}[\\s\\S]{0,180}${escapeRe(shortAway(match.away))}[\\s\\S]{0,220}Gardera\\s+(1X2|1X|X2|12|1|X|2)`,
        'i',
      )
      const m = text.match(re)
      if (m) found[match.nr] = normalizeSign(m[1])
    }
  }

  return found
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function shortAway(name) {
  const k = teamKey(name)
  if (k.includes('manchesterunited')) return 'Man'
  return name.split(/\s+/)[0]
}

function parseFotbollskanalenCoupon(html, matches) {
  /** @type {Record<number, string>} */
  const found = {}
  if (!/fotbollskanalen|Hundringen/i.test(html)) return found
  const rowRe =
    /background-color:#008733">(\d+)<\/div><div class="text-extra-small[^"]*">([^<]+)<\/div>([\s\S]*?)<\/div><div class="text-extra-small cursor-pointer pb-2 hidden">/g
  let m
  while ((m = rowRe.exec(html))) {
    const nr = Number(m[1])
    const label = m[2]
    const btns = m[3]
    const match = matches.find((x) => x.nr === nr)
    if (!match) continue
    if (!lineTeamsMatch(label.replace('-', ' – '), match) && !lineTeamsMatch(label, match)) {
      continue
    }
    const picked = []
    const btnRe = /<button([^>]*)><div>([12X])<\/div><\/button>/g
    let b
    while ((b = btnRe.exec(btns))) {
      if (/background-color:#008733/.test(b[1])) picked.push(b[2])
    }
    const sign = normalizeSign(picked.join(''))
    if (sign && !found[nr]) found[nr] = sign
  }
  return found
}

function sourceNameFromUrl(baseName, url, html) {
  const title = (html.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || ''
  if (/bettingstugan/i.test(url)) {
    if (/victor/i.test(title) || /victors tips/i.test(html)) {
      return 'Bettingstugan · Victor'
    }
    if (/campione/i.test(html) || /campione/i.test(title)) {
      return 'Bettingstugan · Campione'
    }
    const slug = url.split('/').pop() || url
    return `Bettingstugan · ${slug}`
  }
  return baseName
}

function candidateSources(product) {
  if (product === 'stryktipset') return strykSources()
  return euroSources()
}

function strykSources() {
  return [
    {
      id: 'aftonbladet',
      name: 'Aftonbladet',
      hubs: ['https://www.aftonbladet.se/tagg/stryktipset'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /\/sportbladet\/speltips\//i.test(u) &&
            new RegExp(`stryktipset-0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'bettingstugan',
      name: 'Bettingstugan',
      hubs: [
        'https://bettingstugan.se/speltips/',
        'https://bettingstugan.se/stryktipset',
      ],
      multi: true,
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter((u) =>
          new RegExp(`/speltips/stryktipset-[a-z0-9-]*0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'hockeynews',
      name: 'HockeyNews',
      hubs: ['https://hockeynews.se/speltips/'],
      pick(links) {
        return links.filter((u) => /stryktipset/i.test(u))
      },
    },
    {
      id: 'spelkanalen',
      name: 'Spelkanalen',
      hubs: ['https://spelkanalen.se/speltips/'],
      pick(links, draw) {
        const n = String(draw.drawNumber || '')
        const direct = n
          ? [`https://spelkanalen.se/speltips/stryktipset-omgang-${n}`]
          : []
        return [
          ...direct,
          ...links.filter((u) =>
            n
              ? u.includes(`stryktipset-omgang-${n}`)
              : /stryktipset-omgang-\d+/i.test(u),
          ),
        ]
      },
    },
    {
      id: 'rekatochklart',
      name: 'Rekatochklart',
      hubs: ['https://www.rekatochklart.com/tips/stryktipset/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter((u) =>
          new RegExp(`stryktipset-tips-0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'spelcash',
      name: 'Spelcash',
      hubs: ['https://spelcash.se/stryktipset/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return [
          `https://spelcash.se/stryktipset/stryktipset-${d}-${m}/`,
          ...links.filter((u) =>
            new RegExp(`stryktipset-0?${d}-0?${m}`, 'i').test(u),
          ),
        ]
      },
    },
    {
      id: 'liverattning',
      name: 'Liverättning',
      hubs: ['https://liverattning.se/stryktipset'],
      pick(links, draw) {
        const { ymd } = stockholmParts(draw.closeTime)
        return [
          `https://liverattning.se/stryktipset/tips-${ymd}`,
          ...links.filter((u) => u.includes(`tips-${ymd}`)),
        ]
      },
    },
    {
      id: 'fotbollskanalen',
      name: 'Fotbollskanalen',
      hubs: ['https://www.fotbollskanalen.se/stryktipset/'],
      pick(links) {
        return links
          .filter((u) => /\/artiklar\/stryktipset\//i.test(u))
          .slice(0, 5)
      },
    },
    {
      id: 'scorelylab',
      name: 'ScorelyLab',
      hubs: [],
      pick() {
        return ['https://scorelylab.com/stryktipset']
      },
    },
    {
      id: 'speltips',
      name: 'Speltips.se',
      hubs: ['https://speltips.se/stryktipset', 'https://speltips.se/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) => /stryktipset/i.test(u) && new RegExp(`0?${d}-0?${m}`).test(u),
        )
      },
    },
    {
      id: 'expressen',
      name: 'Expressen',
      hubs: ['https://www.expressen.se/sport/tips/', 'https://www.expressen.se/sport/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /stryktipset/i.test(u) &&
            new RegExp(`0?${d}[-/]0?${m}`).test(u),
        )
      },
    },
    {
      id: 'hurbra',
      name: 'Hurbra',
      hubs: ['https://hurbra.se/stryktipset/', 'https://hurbra.se/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /stryktipset/i.test(u) &&
            !/resultat/i.test(u) &&
            new RegExp(`0?${d}[-/]?0?${m}`).test(u),
        )
      },
    },
  ]
}

function euroSources() {
  return [
    {
      id: 'aftonbladet',
      name: 'Aftonbladet',
      hubs: ['https://www.aftonbladet.se/tagg/europatipset'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /\/sportbladet\/speltips\//i.test(u) &&
            new RegExp(`europatipset-0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'bettingstugan',
      name: 'Bettingstugan',
      hubs: [
        'https://bettingstugan.se/speltips/',
        'https://bettingstugan.se/europatipset',
      ],
      multi: true,
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter((u) =>
          new RegExp(`/speltips/europatipset-[a-z]+-0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'hockeynews',
      name: 'HockeyNews',
      hubs: ['https://hockeynews.se/speltips/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /europatipset/i.test(u) &&
            new RegExp(`0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'spelkanalen',
      name: 'Spelkanalen',
      hubs: ['https://spelkanalen.se/speltips/'],
      pick(links, draw) {
        const n = String(draw.drawNumber || '')
        const direct = n
          ? [`https://spelkanalen.se/speltips/europatipset-omgang-${n}`]
          : []
        return [
          ...direct,
          ...links.filter((u) =>
            n
              ? u.includes(`europatipset-omgang-${n}`)
              : /europatipset-omgang-\d+/i.test(u),
          ),
        ]
      },
    },
    {
      id: 'rekatochklart',
      name: 'Rekatochklart',
      hubs: ['https://www.rekatochklart.com/tips/europatipset/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter((u) =>
          new RegExp(`europatipset-tips-0?${d}-0?${m}`, 'i').test(u),
        )
      },
    },
    {
      id: 'spelcash',
      name: 'Spelcash',
      hubs: ['https://spelcash.se/europatipset/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        const guess = `https://spelcash.se/europatipset/europatipset-${d}-${m}/`
        return [
          guess,
          ...links.filter((u) =>
            new RegExp(`europatipset-0?${d}-0?${m}`, 'i').test(u),
          ),
        ]
      },
    },
    {
      id: 'liverattning',
      name: 'Liverättning',
      hubs: ['https://liverattning.se/europatipset'],
      pick(links, draw) {
        const { ymd } = stockholmParts(draw.closeTime)
        const guess = `https://liverattning.se/europatipset/tips-${ymd}`
        return [
          guess,
          ...links.filter((u) => u.includes(`tips-${ymd}`)),
        ]
      },
    },
    {
      id: 'fotbollskanalen',
      name: 'Fotbollskanalen',
      hubs: ['https://www.fotbollskanalen.se/europatipset/'],
      pick(links) {
        return links
          .filter((u) => /\/artiklar\/europatipset\//i.test(u))
          .slice(0, 5)
      },
    },
    {
      id: 'scorelylab',
      name: 'ScorelyLab',
      hubs: [],
      direct: ['https://scorelylab.com/europatipset'],
      pick() {
        return ['https://scorelylab.com/europatipset']
      },
    },
    {
      id: 'expressen',
      name: 'Expressen',
      hubs: [
        'https://www.expressen.se/sport/tips/',
        'https://www.expressen.se/sport/',
      ],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /europatipset/i.test(u) &&
            (new RegExp(`0?${d}[-/]0?${m}`).test(u) || /speltips/i.test(u)),
        )
      },
    },
    {
      id: 'hurbra',
      name: 'Hurbra',
      hubs: ['https://hurbra.se/', 'https://hurbra.se/europatipset/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /europatipset/i.test(u) && new RegExp(`0?${d}[-/]?0?${m}`).test(u),
        )
      },
    },
    {
      id: 'speltips',
      name: 'Speltips.se',
      hubs: ['https://speltips.se/europatipset', 'https://speltips.se/'],
      pick(links, draw) {
        const { day, month } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /europa/i.test(u) && new RegExp(`0?${d}[-/]0?${m}`).test(u),
        )
      },
    },
    {
      id: 'tvmatchen',
      name: 'TVMatchen',
      hubs: ['https://www.tvmatchen.nu/'],
      pick(links, draw) {
        const { day, month, ymd } = stockholmParts(draw.closeTime)
        const d = String(Number(day))
        const m = String(Number(month))
        return links.filter(
          (u) =>
            /europatipset/i.test(u) &&
            (u.includes(ymd) || new RegExp(`0?${d}[-/]0?${m}`).test(u)),
        )
      },
    },
  ]
}

async function readOneArticle(url, source, draw) {
  const page = await fetchHtml(url)
  if (!page.ok) {
    return {
      id: source.id,
      name: source.name,
      url,
      status: 'skipped',
      reason: page.reason || 'kunde inte läsas',
      signs: {},
    }
  }
  const text = htmlToText(page.html)
  if (oddsDerived(page.html, text) || BLOCKED_HOST.test(hostOf(url))) {
    return {
      id: source.id,
      name: source.name,
      url,
      status: 'skipped',
      reason: 'tecken räknade från odds',
      signs: {},
    }
  }
  if (!pageLooksLikeDraw(page.html, text, draw)) {
    return {
      id: source.id,
      name: source.name,
      url,
      status: 'skipped',
      reason: 'sidan gäller inte öppen omgång',
      signs: {},
    }
  }
  const signs = parseWrittenSigns(page.html, draw.matches)
  const n = Object.keys(signs).length
  if (!n) {
    return {
      id: source.id,
      name: source.name,
      url,
      status: 'skipped',
      reason: 'inga skrivna tecken för kupongen',
      signs: {},
    }
  }
  return {
    id: `${source.id}:${url}`,
    name: sourceNameFromUrl(source.name, url, page.html),
    url,
    status: 'read',
    reason: null,
    signs,
    matchesWithSigns: n,
  }
}

/**
 * @param {{ drawNumber: string|number, closeTime?: string, matches: TipMatch[] }} draw
 */
export async function readEuroTips(draw) {
  const product = draw.product === 'stryktipset' ? 'stryktipset' : 'europatipset'
  const matches = (draw.matches || []).map((m) => ({
    nr: Number(m.nr),
    home: String(m.home || ''),
    away: String(m.away || ''),
  }))
  const ctx = {
    drawNumber: String(draw.drawNumber || ''),
    closeTime: draw.closeTime || '',
    product,
    matches,
  }
  const fetchedAt = new Date().toISOString()
  const sources = candidateSources(product)

  const hubJobs = sources.map(async (source) => {
    const links = []
    const hubErrors = []
    for (const hub of source.hubs || []) {
      const page = await fetchHtml(hub)
      if (!page.ok) {
        hubErrors.push(`${hub}: ${page.reason}`)
        continue
      }
      links.push(...extractLinks(page.html, hub))
    }
    const picked = [...new Set(source.pick(links, ctx).filter(allowedUrl))]
    return { source, picked, hubErrors }
  })

  const hubs = await Promise.all(hubJobs)
  const articleJobs = []
  for (const hub of hubs) {
    const urls = hub.picked.slice(0, hub.source.multi ? 4 : 3)
    if (!urls.length) {
      articleJobs.push(
        Promise.resolve({
          id: hub.source.id,
          name: hub.source.name,
          url: hub.source.hubs[0] || hub.source.direct?.[0] || '',
          status: 'skipped',
          reason: hub.hubErrors[0] || 'ingen aktuell tipsida hittades',
          signs: {},
        }),
      )
      continue
    }
    for (const url of urls) {
      articleJobs.push(readOneArticle(url, hub.source, ctx))
    }
  }

  const articles = await Promise.all(articleJobs)
  const read = []
  const skipped = []
  const seenUrl = new Set()
  for (const art of articles) {
    if (art.status === 'read') {
      if (seenUrl.has(art.url)) continue
      seenUrl.add(art.url)
      read.push(art)
    } else {
      skipped.push({
        name: art.name,
        url: art.url,
        reason: art.reason,
      })
    }
  }

  // One counted source per publisher, except Bettingstugan tipsters.
  // If a publisher has several articles, keep the one with most written signs.
  const best = new Map()
  for (const art of read) {
    const pub = /bettingstugan/i.test(art.name)
      ? art.name.toLowerCase()
      : art.name.split('·')[0].trim().toLowerCase()
    const prev = best.get(pub)
    if (!prev || (art.matchesWithSigns || 0) > (prev.matchesWithSigns || 0)) {
      best.set(pub, art)
    }
  }
  const deduped = [...best.values()]

  const matchRows = matches.map((m) => {
    /** @type {SignCounts} */
    const counts = { '1': 0, X: 0, '2': 0 }
    const tips = []
    for (const src of deduped) {
      const sign = src.signs[m.nr]
      if (!sign) continue
      tips.push({ name: src.name, sign, url: src.url })
      for (const s of signsOf(sign)) counts[s] += 1
    }
    return {
      nr: m.nr,
      home: m.home,
      away: m.away,
      counts,
      sourceCount: tips.length,
      tips,
    }
  })

  return {
    fetchedAt,
    drawNumber: ctx.drawNumber,
    closeTime: ctx.closeTime,
    sourcesRead: deduped.map((s) => ({
      name: s.name,
      url: s.url,
      matchesWithSigns: s.matchesWithSigns,
    })),
    skipped,
    matches: matchRows,
    hardcoded: false,
  }
}
