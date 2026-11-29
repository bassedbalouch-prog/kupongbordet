/**
 * Cloudflare Worker: static PWA + CORS proxies for SvS & FotMob.
 */
const SVS = 'https://api.spela.svenskaspel.se'
const FOTMOB = 'https://www.fotmob.com'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname.startsWith('/api/svs/')) {
      return proxy(request, SVS + url.pathname.slice('/api/svs'.length) + url.search)
    }
    if (url.pathname.startsWith('/api/fotmob/')) {
      return proxy(
        request,
        FOTMOB + url.pathname.slice('/api/fotmob'.length) + url.search,
      )
    }

    // SPA / static assets via Workers Assets binding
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
      // GET only for draw/intel APIs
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
