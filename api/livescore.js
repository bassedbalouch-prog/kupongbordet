import { fetchLivescoreUpstream } from '../shared/livescoreUpstream.mjs'

export default async function handler(req, res) {
  try {
    let sub = ''
    if (typeof req.query.path === 'string') sub = req.query.path
    else if (Array.isArray(req.query.path)) sub = req.query.path.join('/')
    else {
      const u = req.url || ''
      const i = u.indexOf('/api/livescore')
      sub = i >= 0 ? u.slice(i + '/api/livescore'.length).split('?')[0] : ''
    }
    if (!sub.startsWith('/')) sub = '/' + sub
    const qs = (req.url || '').includes('?')
      ? (req.url || '').slice((req.url || '').indexOf('?'))
      : ''
    const params = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs)
    params.delete('path')
    const cleanQs = params.toString() ? `?${params}` : ''
    const { status, buf, contentType } = await fetchLivescoreUpstream(
      `${sub}${cleanQs}`,
    )
    res.statusCode = status
    res.setHeader('Content-Type', contentType || 'application/json')
    res.setHeader('Cache-Control', 'public, max-age=90')
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (status === 403 || status === 429) {
      res.setHeader('x-livescore-blocked', '1')
    }
    res.end(buf)
  } catch (err) {
    res.statusCode = 502
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: String(err) }))
  }
}
