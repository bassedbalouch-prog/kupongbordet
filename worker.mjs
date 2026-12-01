/**
 * Cloudflare Worker: static PWA + CORS proxies for SvS, FotMob (x-mas), LiveScore.
 */
const SVS = 'https://api.spela.svenskaspel.se'
const FOTMOB = 'https://www.fotmob.com'
// LiveScore hosts resolved inside proxyLive

// FotMob x-mas fallbacks (refreshed from live _app when possible)
let FOO = 'production:209cc7cf6914ff1861d761c688b4e41373288c51'
let BUILD_TIME = '1796135052330'
let SECRET = '78857cb2c2a2f49ae6a2fdb7e4046c4099caa8e06da4950a30da923a85ac247e'
let clockSkewMs = 0

function md5(str) {
  // Minimal MD5 for Workers (no node:crypto)
  function cmn(q, a, b, x, s, t) {
    a = (a + q + x + t) | 0
    return (((a << s) | (a >>> (32 - s))) + b) | 0
  }
  function ff(a, b, c, d, x, s, t) {
    return cmn((b & c) | (~b & d), a, b, x, s, t)
  }
  function gg(a, b, c, d, x, s, t) {
    return cmn((b & d) | (c & ~d), a, b, x, s, t)
  }
  function hh(a, b, c, d, x, s, t) {
    return cmn(b ^ c ^ d, a, b, x, s, t)
  }
  function ii(a, b, c, d, x, s, t) {
    return cmn(c ^ (b | ~d), a, b, x, s, t)
  }
  function md5cycle(x, k) {
    let [a, b, c, d] = x
    a = ff(a, b, c, d, k[0], 7, -680876936)
    d = ff(d, a, b, c, k[1], 12, -389564586)
    c = ff(c, d, a, b, k[2], 17, 606105819)
    b = ff(b, c, d, a, k[3], 22, -1044525330)
    a = ff(a, b, c, d, k[4], 7, -176418897)
    d = ff(d, a, b, c, k[5], 12, 1200080426)
    c = ff(c, d, a, b, k[6], 17, -1473231341)
    b = ff(b, c, d, a, k[7], 22, -45705983)
    a = ff(a, b, c, d, k[8], 7, 1770035416)
    d = ff(d, a, b, c, k[9], 12, -1958414417)
    c = ff(c, d, a, b, k[10], 17, -42063)
    b = ff(b, c, d, a, k[11], 22, -1990404162)
    a = ff(a, b, c, d, k[12], 7, 1804603682)
    d = ff(d, a, b, c, k[13], 12, -40341101)
    c = ff(c, d, a, b, k[14], 17, -1502002290)
    b = ff(b, c, d, a, k[15], 22, 1236535329)
    a = gg(a, b, c, d, k[1], 5, -165796510)
    d = gg(d, a, b, c, k[6], 9, -1069501632)
    c = gg(c, d, a, b, k[11], 14, 643717713)
    b = gg(b, c, d, a, k[0], 20, -373897302)
    a = gg(a, b, c, d, k[5], 5, -701558691)
    d = gg(d, a, b, c, k[10], 9, 38016083)
    c = gg(c, d, a, b, k[15], 14, -660478335)
    b = gg(b, c, d, a, k[4], 20, -405537848)
    a = gg(a, b, c, d, k[9], 5, 568446438)
    d = gg(d, a, b, c, k[14], 9, -1019803690)
    c = gg(c, d, a, b, k[3], 14, -187363961)
    b = gg(b, c, d, a, k[8], 20, 1163531501)
    a = gg(a, b, c, d, k[13], 5, -1444681467)
    d = gg(d, a, b, c, k[2], 9, -51403784)
    c = gg(c, d, a, b, k[7], 14, 1735328473)
    b = gg(b, c, d, a, k[12], 20, -1926607734)
    a = hh(a, b, c, d, k[5], 4, -378558)
    d = hh(d, a, b, c, k[8], 11, -2022574463)
    c = hh(c, d, a, b, k[11], 16, 1839030562)
    b = hh(b, c, d, a, k[14], 23, -35309556)
    a = hh(a, b, c, d, k[1], 4, -1530992060)
    d = hh(d, a, b, c, k[4], 11, 1272893353)
    c = hh(c, d, a, b, k[7], 16, -155497632)
    b = hh(b, c, d, a, k[10], 23, -1094730640)
    a = hh(a, b, c, d, k[13], 4, 681279174)
    d = hh(d, a, b, c, k[0], 11, -358537222)
    c = hh(c, d, a, b, k[3], 16, -722521979)
    b = hh(b, c, d, a, k[6], 23, 76029189)
    a = hh(a, b, c, d, k[9], 4, -640364487)
    d = hh(d, a, b, c, k[12], 11, -421815835)
    c = hh(c, d, a, b, k[15], 16, 530742520)
    b = hh(b, c, d, a, k[2], 23, -995338651)
    a = ii(a, b, c, d, k[0], 6, -198630844)
    d = ii(d, a, b, c, k[7], 10, 1126891415)
    c = ii(c, d, a, b, k[14], 15, -1416354905)
    b = ii(b, c, d, a, k[5], 21, -57434055)
    a = ii(a, b, c, d, k[12], 6, 1700485571)
    d = ii(d, a, b, c, k[3], 10, -1894986606)
    c = ii(c, d, a, b, k[10], 15, -1051523)
    b = ii(b, c, d, a, k[1], 21, -2054922799)
    a = ii(a, b, c, d, k[8], 6, 1873313359)
    d = ii(d, a, b, c, k[15], 10, -30611744)
    c = ii(c, d, a, b, k[6], 15, -1560198380)
    b = ii(b, c, d, a, k[13], 21, 1309151649)
    a = ii(a, b, c, d, k[4], 6, -145523070)
    d = ii(d, a, b, c, k[11], 10, -1120210379)
    c = ii(c, d, a, b, k[2], 15, 718787259)
    b = ii(b, c, d, a, k[9], 21, -343485551)
    x[0] = (a + x[0]) | 0
    x[1] = (b + x[1]) | 0
    x[2] = (c + x[2]) | 0
    x[3] = (d + x[3]) | 0
  }
  function md5blk(s) {
    const md5blks = []
    for (let i = 0; i < 64; i += 4) {
      md5blks[i >> 2] =
        s.charCodeAt(i) +
        (s.charCodeAt(i + 1) << 8) +
        (s.charCodeAt(i + 2) << 16) +
        (s.charCodeAt(i + 3) << 24)
    }
    return md5blks
  }
  function rhex(n) {
    const hex = '0123456789abcdef'
    let s = ''
    for (let j = 0; j < 4; j++)
      s += hex.charAt((n >> (j * 8 + 4)) & 0x0f) + hex.charAt((n >> (j * 8)) & 0x0f)
    return s
  }
  const utf8 = unescape(encodeURIComponent(str))
  const n = utf8.length
  const state = [1732584193, -271733879, -1732584194, 271733878]
  let i
  for (i = 64; i <= n; i += 64) md5cycle(state, md5blk(utf8.substring(i - 64, i)))
  const rem = utf8.substring(i - 64)
  const tail = new Array(16).fill(0)
  for (i = 0; i < rem.length; i++) tail[i >> 2] |= rem.charCodeAt(i) << ((i % 4) * 8)
  tail[i >> 2] |= 0x80 << ((i % 4) * 8)
  if (i > 55) {
    md5cycle(state, tail)
    for (i = 0; i < 16; i++) tail[i] = 0
  }
  tail[14] = n * 8
  md5cycle(state, tail)
  return (rhex(state[0]) + rhex(state[1]) + rhex(state[2]) + rhex(state[3])).toUpperCase()
}

function generateXMas(apiPath) {
  const body = {
    url: apiPath,
    code: Date.now() + clockSkewMs,
    foo: FOO,
    buildTime: BUILD_TIME,
  }
  const raw = JSON.stringify(body)
  const signature = md5(raw + SECRET)
  const payload = JSON.stringify({ body, signature })
  return btoa(payload)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname.startsWith('/api/svs/')) {
      return proxy(request, SVS + url.pathname.slice('/api/svs'.length) + url.search)
    }
    if (url.pathname.startsWith('/api/fotmob/')) {
      const sub = url.pathname.slice('/api/fotmob'.length) + url.search
      return proxyFotmob(request, sub)
    }
    if (url.pathname.startsWith('/api/livescore/')) {
      const sub =
        url.pathname.slice('/api/livescore'.length) + url.search
      return proxyLive(request, sub)
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request)
    }
    return new Response('Kupongbordet worker — ASSETS missing', { status: 500 })
  },
}

async function proxy(request, target) {
  try {
    const upstream = await fetch(target, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; KupongbordetPersonal/1.0)',
      },
      method: 'GET',
      redirect: 'follow',
    })
    const buf = await upstream.arrayBuffer()
    return new Response(buf, {
      status: upstream.status,
      headers: {
        'Content-Type':
          upstream.headers.get('content-type') || 'application/json',
        'Cache-Control': 'public, max-age=90',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

async function proxyFotmob(request, sub) {
  const apiPath = sub.startsWith('/') ? sub : `/${sub}`
  const target = FOTMOB + apiPath
  try {
    let upstream = await fetch(target, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Referer: 'https://www.fotmob.com/',
        Origin: 'https://www.fotmob.com',
        'x-mas': generateXMas(apiPath),
      },
      method: 'GET',
      redirect: 'follow',
    })
    if (upstream.status === 401) {
      const rejected = upstream.headers.get('x-mas-rejected')
      if (rejected === 'code-expired') {
        const dateHdr = upstream.headers.get('date')
        const server = dateHdr ? Date.parse(dateHdr) : NaN
        if (!Number.isNaN(server)) clockSkewMs = server - Date.now()
      }
      upstream = await fetch(target, {
        headers: {
          Accept: 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Referer: 'https://www.fotmob.com/',
          Origin: 'https://www.fotmob.com',
          'x-mas': generateXMas(apiPath),
        },
        method: 'GET',
        redirect: 'follow',
      })
    }
    const buf = await upstream.arrayBuffer()
    return new Response(buf, {
      status: upstream.status,
      headers: {
        'Content-Type':
          upstream.headers.get('content-type') || 'application/json',
        'Cache-Control': 'public, max-age=90',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

async function proxyLive(request, sub) {
  const path = sub.startsWith('/') ? sub : `/${sub}`
  const hosts = [
    'https://prod-cdn-public-api.livescore.com',
    'https://prod-cdn-mev-api.livescore.com',
    'https://prod-public-api.livescore.com',
  ]
  const headers = {
    Accept: 'application/json',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Origin: 'https://www.livescore.com',
    Referer: 'https://www.livescore.com/',
  }
  try {
    let last = null
    let buf = null
    for (const host of hosts) {
      const upstream = await fetch(host + path, {
        headers,
        method: 'GET',
        redirect: 'follow',
      })
      last = upstream
      buf = await upstream.arrayBuffer()
      if (upstream.status === 200 && buf.byteLength > 0) break
      if (upstream.status !== 403 && upstream.status !== 429 && upstream.status !== 503) break
    }
    const status = last?.status ?? 502
    return new Response(buf ?? JSON.stringify({ error: 'LiveScore unreachable' }), {
      status,
      headers: {
        'Content-Type':
          last?.headers.get('content-type') || 'application/json',
        'Cache-Control': 'public, max-age=90',
        'Access-Control-Allow-Origin': '*',
        ...(status === 403 || status === 429
          ? { 'x-livescore-blocked': '1' }
          : {}),
      },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
