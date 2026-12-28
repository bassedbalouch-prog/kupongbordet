import { readEuroTips } from '../shared/euroTips.mjs'

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body)
  }
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw.trim()) return {}
  return JSON.parse(raw)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }
  try {
    const url = new URL(req.url || '/', 'http://localhost')
    let drawNumber = url.searchParams.get('draw') || ''
    let closeTime = url.searchParams.get('close') || ''
    let product = url.searchParams.get('product') || 'europatipset'
    let matches = []
    if (req.method === 'POST') {
      const body = await readBody(req)
      drawNumber = String(body.drawNumber || drawNumber)
      closeTime = String(body.closeTime || closeTime)
      product = String(body.product || product)
      matches = Array.isArray(body.matches) ? body.matches : []
    }
    if (!matches.length) {
      res.statusCode = 400
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: 'matches required' }))
      return
    }
    const result = await readEuroTips({ drawNumber, closeTime, product, matches })
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = 502
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: String(err) }))
  }
}
