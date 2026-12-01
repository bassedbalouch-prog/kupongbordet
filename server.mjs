#!/usr/bin/env node
/**
 * Static + API proxies (CORS):
 *  /api/svs/*       → api.spela.svenskaspel.se/*
 *  /api/fotmob/*    → www.fotmob.com/*
 *  /api/sofascore/* → api.sofascore.com/*
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  fotmobSignPath,
  fotmobUpstreamHeaders,
  noteClockSkewFromResponse,
  refreshFotmobAuthConstants,
} from './shared/fotmobAuth.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(__dirname, 'dist')
const PORT = Number(process.env.PORT || 4173)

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

async function proxy(req, res, upstreamBase, subpath) {
  const url = `${upstreamBase}${subpath}`
  try {
    const upstream = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (compatible; KupongbordetPersonal/1.0)',
      },
    })
    const buf = Buffer.from(await upstream.arrayBuffer())
    send(res, upstream.status, buf, {
      'Content-Type':
        upstream.headers.get('content-type') || 'application/json',
      'Cache-Control': 'public, max-age=90',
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

async function proxyFotmob(req, res, subpath) {
  const apiPath = fotmobSignPath(subpath)
  const url = `https://www.fotmob.com${apiPath}`
  try {
    await refreshFotmobAuthConstants()
    let upstream = await fetch(url, {
      headers: fotmobUpstreamHeaders(apiPath),
    })
    if (upstream.status === 401) {
      noteClockSkewFromResponse(upstream)
      await refreshFotmobAuthConstants()
      upstream = await fetch(url, {
        headers: fotmobUpstreamHeaders(apiPath),
      })
    }
    const buf = Buffer.from(await upstream.arrayBuffer())
    send(res, upstream.status, buf, {
      'Content-Type':
        upstream.headers.get('content-type') || 'application/json',
      'Cache-Control': 'public, max-age=90',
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
    proxy(req, res, 'https://api.spela.svenskaspel.se', url.slice('/api/svs'.length))
    return
  }
  if (url.startsWith('/api/fotmob/') || url.startsWith('/api/fotmob?')) {
    const sub = url.startsWith('/api/fotmob/')
      ? url.slice('/api/fotmob'.length)
      : url.slice('/api/fotmob'.length)
    proxyFotmob(req, res, sub)
    return
  }
  if (url.startsWith('/api/sofascore/')) {
    proxySofa(req, res, url.slice('/api/sofascore'.length))
    return
  }
  serveStatic(req, res)
})

async function proxySofa(req, res, subpath) {
  const url = `https://api.sofascore.com${subpath}`
  try {
    const upstream = await fetch(url, {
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
    send(res, upstream.status, buf, {
      'Content-Type':
        upstream.headers.get('content-type') || 'application/json',
      'Cache-Control': 'public, max-age=90',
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

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Kupongbordet on http://127.0.0.1:${PORT}`)
})
