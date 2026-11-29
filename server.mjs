#!/usr/bin/env node
/**
 * Static + Svenska Spel API proxy (CORS).
 * Serves dist/ and forwards /api/svs/* → api.spela.svenskaspel.se/*
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(__dirname, 'dist')
const PORT = Number(process.env.PORT || 4173)
const UPSTREAM = 'https://api.spela.svenskaspel.se'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, headers)
  res.end(body)
}

async function proxySvs(req, res, subpath) {
  const url = `${UPSTREAM}${subpath}`
  try {
    const upstream = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KupongbordetPersonal/1.0',
      },
    })
    const buf = Buffer.from(await upstream.arrayBuffer())
    send(res, upstream.status, buf, {
      'Content-Type':
        upstream.headers.get('content-type') || 'application/json',
      'Cache-Control': 'public, max-age=60',
    })
  } catch (err) {
    send(
      res,
      502,
      JSON.stringify({ error: String(err) }),
      { 'Content-Type': 'application/json' },
    )
  }
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let filePath = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath)
  if (!filePath.startsWith(DIST)) {
    send(res, 403, 'Forbidden')
    return
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST, 'index.html')
  }
  const ext = path.extname(filePath)
  const data = fs.readFileSync(filePath)
  send(res, 200, data, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
  })
}

const server = http.createServer((req, res) => {
  const url = req.url || '/'
  if (url.startsWith('/api/svs/')) {
    const sub = url.slice('/api/svs'.length)
    proxySvs(req, res, sub)
    return
  }
  serveStatic(req, res)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Kupongbordet on http://127.0.0.1:${PORT}`)
})
