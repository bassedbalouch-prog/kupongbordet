/**
 * Cloudflare Worker: static PWA + CORS proxies for SvS, FotMob, SofaScore.
 */
const SVS = 'https://api.spela.svenskaspel.se'
const FOTMOB = 'https://www.fotmob.com'
const SOFASCORE = 'https://api.sofascore.com'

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
    if (url.pathname.startsWith('/api/sofascore/')) {
      return proxySofa(
        request,
        SOFASCORE + url.pathname.slice('/api/sofascore'.length) + url.search,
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

async function proxySofa(request, target) {
  try {
    const upstream = await fetch(target, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://www.sofascore.com',
        Referer: 'https://www.sofascore.com/',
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
