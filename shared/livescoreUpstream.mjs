/**
 * LiveScore upstream fetch for Node proxies (Vercel / server.mjs).
 * Tries public CDN then MEV CDN.
 */

const HOSTS = [
  'https://prod-cdn-public-api.livescore.com',
  'https://prod-cdn-mev-api.livescore.com',
  'https://prod-public-api.livescore.com',
]

function liveHeaders() {
  return {
    Accept: 'application/json',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Origin: 'https://www.livescore.com',
    Referer: 'https://www.livescore.com/',
  }
}

/** @param {string} subpath path+query starting with / */
export async function fetchLivescoreUpstream(subpath) {
  const path = subpath.startsWith('/') ? subpath : `/${subpath}`
  const headers = liveHeaders()
  let last = null
  for (const host of HOSTS) {
    try {
      const upstream = await fetch(`${host}${path}`, { headers })
      last = upstream
      if (upstream.status === 200) {
        const buf = Buffer.from(await upstream.arrayBuffer())
        if (buf.length > 0) {
          return {
            status: 200,
            buf,
            contentType: upstream.headers.get('content-type'),
          }
        }
        continue
      }
      if (upstream.status !== 403 && upstream.status !== 429 && upstream.status !== 503) {
        const buf = Buffer.from(await upstream.arrayBuffer())
        return {
          status: upstream.status,
          buf,
          contentType: upstream.headers.get('content-type'),
        }
      }
    } catch {
      /* try next host */
    }
  }
  if (!last) {
    return {
      status: 502,
      buf: Buffer.from(JSON.stringify({ error: 'LiveScore unreachable' })),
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
