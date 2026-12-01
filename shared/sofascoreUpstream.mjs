/**
 * SofaScore upstream fetch for Node proxies (Vercel / server.mjs).
 * Tries www first (same-origin path the site uses), then api host.
 * Optional SOFASCORE_COOKIE / SOFA_CAPTCHA env for sofa_captcha JWT.
 */

const HOSTS = [
  'https://www.sofascore.com',
  'https://api.sofascore.com',
]

function sofaHeaders() {
  const headers = {
    Accept: 'application/json',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    // Site uses a short build token in X-Requested-With; XMLHttpRequest also accepted when IP is clean.
    'X-Requested-With': 'XMLHttpRequest',
    Origin: 'https://www.sofascore.com',
    Referer: 'https://www.sofascore.com/',
  }
  const raw =
    process.env.SOFASCORE_COOKIE ||
    process.env.SOFA_CAPTCHA ||
    process.env.SOFASCORE_CAPTCHA ||
    ''
  if (raw) {
    headers.Cookie = raw.includes('=') ? raw : `sofa_captcha=${raw}`
  }
  return headers
}

/** @param {string} subpath path+query starting with / */
export async function fetchSofascoreUpstream(subpath) {
  const path = subpath.startsWith('/') ? subpath : `/${subpath}`
  const headers = sofaHeaders()
  let last = null
  for (const host of HOSTS) {
    const upstream = await fetch(`${host}${path}`, { headers })
    last = upstream
    // Soft-empty 200 from some mirrors — try next host
    if (upstream.status === 200) {
      const buf = Buffer.from(await upstream.arrayBuffer())
      if (buf.length > 0) {
        return { status: 200, buf, contentType: upstream.headers.get('content-type') }
      }
      continue
    }
    if (upstream.status !== 403 && upstream.status !== 429) {
      const buf = Buffer.from(await upstream.arrayBuffer())
      return {
        status: upstream.status,
        buf,
        contentType: upstream.headers.get('content-type'),
      }
    }
  }
  if (!last) {
    return {
      status: 502,
      buf: Buffer.from(JSON.stringify({ error: 'SofaScore unreachable' })),
      contentType: 'application/json',
    }
  }
  const buf = Buffer.from(await last.arrayBuffer())
  return {
    status: last.status,
    buf,
    contentType: last.headers.get('content-type'),
  }
}
