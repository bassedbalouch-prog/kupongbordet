const UPSTREAM = 'https://api.sofascore.com'

export default async function handler(req, res) {
  try {
    let sub = ''
    if (typeof req.query.path === 'string') sub = req.query.path
    else if (Array.isArray(req.query.path)) sub = req.query.path.join('/')
    else {
      const u = req.url || ''
      const i = u.indexOf('/api/sofascore')
      sub = i >= 0 ? u.slice(i + '/api/sofascore'.length).split('?')[0] : ''
    }
    if (!sub.startsWith('/')) sub = '/' + sub
    const qs = (req.url || '').includes('?')
      ? (req.url || '').slice((req.url || '').indexOf('?'))
      : ''
    const params = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs)
    params.delete('path')
    const cleanQs = params.toString() ? `?${params}` : ''
    const target = `${UPSTREAM}${sub}${cleanQs}`
    const upstream = await fetch(target, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://www.sofascore.com',
        Referer: 'https://www.sofascore.com/',
      },
    })
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.statusCode = upstream.status
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || 'application/json',
    )
    res.setHeader('Cache-Control', 'public, max-age=90')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.end(buf)
  } catch (err) {
    res.statusCode = 502
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: String(err) }))
  }
}
