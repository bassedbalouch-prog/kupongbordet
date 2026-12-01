import {
  fotmobSignPath,
  fotmobUpstreamHeaders,
  noteClockSkewFromResponse,
  refreshFotmobAuthConstants,
} from '../shared/fotmobAuth.mjs'

const UPSTREAM = 'https://www.fotmob.com'

export default async function handler(req, res) {
  try {
    let sub = ''
    if (typeof req.query.path === 'string') sub = req.query.path
    else if (Array.isArray(req.query.path)) sub = req.query.path.join('/')
    else {
      const u = req.url || ''
      const i = u.indexOf('/api/fotmob')
      sub = i >= 0 ? u.slice(i + '/api/fotmob'.length).split('?')[0] : ''
    }
    if (!sub.startsWith('/')) sub = '/' + sub
    const qs = (req.url || '').includes('?')
      ? (req.url || '').slice((req.url || '').indexOf('?'))
      : ''
    const params = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs)
    params.delete('path')
    const cleanQs = params.toString() ? `?${params}` : ''
    const apiPath = fotmobSignPath(`${sub}${cleanQs}`)
    const target = `${UPSTREAM}${apiPath}`

    await refreshFotmobAuthConstants()
    let upstream = await fetch(target, {
      headers: fotmobUpstreamHeaders(apiPath),
    })
    if (upstream.status === 401) {
      noteClockSkewFromResponse(upstream)
      await refreshFotmobAuthConstants()
      upstream = await fetch(target, {
        headers: fotmobUpstreamHeaders(apiPath),
      })
    }

    const buf = Buffer.from(await upstream.arrayBuffer())
    res.statusCode = upstream.status
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || 'application/json',
    )
    res.setHeader('Cache-Control', 'public, max-age=90')
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (upstream.headers.get('x-mas-rejected')) {
      res.setHeader('x-fotmob-mas-rejected', upstream.headers.get('x-mas-rejected'))
    }
    res.end(buf)
  } catch (err) {
    res.statusCode = 502
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: String(err) }))
  }
}
