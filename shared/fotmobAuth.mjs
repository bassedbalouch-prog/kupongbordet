/**
 * FotMob x-mas request signing (client recipe from their _app bundle).
 * body = { url, code, foo, buildTime }; signature = MD5(JSON+secret).upper()
 */
import crypto from 'node:crypto'

/** Fallback constants scraped from FotMob production bundle; refreshed when possible. */
let FOO = 'production:209cc7cf6914ff1861d761c688b4e41373288c51'
let BUILD_TIME = '1796135052330'
let SECRET = '78857cb2c2a2f49ae6a2fdb7e4046c4099caa8e06da4950a30da923a85ac247e'
let clockSkewMs = 0
let lastRefresh = 0

function md5Upper(s) {
  return crypto.createHash('md5').update(s, 'utf8').digest('hex').toUpperCase()
}

/** Normalize to path used in signature, e.g. /api/data/matches?date=... */
export function fotmobSignPath(fullUrlOrPath) {
  try {
    if (fullUrlOrPath.startsWith('http://') || fullUrlOrPath.startsWith('https://')) {
      const u = new URL(fullUrlOrPath)
      return u.pathname + u.search
    }
  } catch {
    /* fall through */
  }
  return fullUrlOrPath.startsWith('/') ? fullUrlOrPath : `/${fullUrlOrPath}`
}

export function generateXMas(apiPath, nowMs = Date.now() + clockSkewMs) {
  const path = fotmobSignPath(apiPath)
  const body = {
    url: path,
    code: nowMs,
    foo: FOO,
    buildTime: BUILD_TIME,
  }
  const raw = JSON.stringify(body)
  const signature = md5Upper(raw + SECRET)
  const payload = JSON.stringify({ body, signature })
  return Buffer.from(payload, 'utf8').toString('base64')
}

export function fotmobUpstreamHeaders(apiPath) {
  return {
    Accept: 'application/json',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    Referer: 'https://www.fotmob.com/',
    Origin: 'https://www.fotmob.com',
    'x-mas': generateXMas(apiPath),
  }
}

/** Best-effort refresh of foo/buildTime/secret from live FotMob _app chunk. */
export async function refreshFotmobAuthConstants() {
  if (Date.now() - lastRefresh < 10 * 60 * 1000) return
  lastRefresh = Date.now()
  try {
    const home = await fetch('https://www.fotmob.com/', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      },
    })
    const html = await home.text()
    const m = html.match(
      /src="(https:\/\/static\.fotmob\.com\/_next\/static\/chunks\/pages\/_app-[^"]+)"/,
    )
    if (!m) return
    const jsRes = await fetch(m[1], {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    const js = await jsRes.text()
    const foo = js.match(/foo:"(production:[a-f0-9]{40})"/)
    const build = js.match(/buildTime:"(\d{10,})"/)
    const secret = js.match(
      /JSON\.stringify\(n\)}([a-f0-9]{64})`/,
    )
    if (foo) FOO = foo[1]
    if (build) BUILD_TIME = build[1]
    if (secret) SECRET = secret[1]
  } catch {
    /* keep fallbacks */
  }
}

export function noteClockSkewFromResponse(res) {
  const rejected = res.headers.get('x-mas-rejected')
  if (rejected !== 'code-expired') return
  const dateHdr = res.headers.get('date')
  if (!dateHdr) return
  const server = Date.parse(dateHdr)
  if (Number.isNaN(server)) return
  clockSkewMs = server - Date.now()
}
