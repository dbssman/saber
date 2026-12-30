#!/usr/bin/env node
/* Saber — zero-dependency static server for the solo app.
   Run: node src/server.js   (PORT env or 4173, HOST env or 127.0.0.1)
   Static assets are served from public/ only. Groups & live sessions live on the
   `groups` branch in ~/source/saber-groups — see docs/WORKTREES.md. */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');

const PUBLIC_ROOT = path.join(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(payload);
}

function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, app: 'saber', now: Date.now() });
  }
  return sendJson(res, 404, { error: 'not_found' });
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (e) { pathname = '/'; }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.indexOf('\0') !== -1) { res.writeHead(400); return res.end('Bad request'); }

  const target = path.normalize(path.join(PUBLIC_ROOT, pathname));
  const within = target === PUBLIC_ROOT || target.startsWith(PUBLIC_ROOT + path.sep);
  const hidden = pathname.split('/').some((seg) => seg.startsWith('.'));
  if (!within || hidden) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = /\.(html|js|css)$/.test(ext) ? 'no-cache' : 'public, max-age=3600';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
  });
}

function createSaberServer() {
  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) {
      res.writeHead(400); return res.end('Bad request');
    }
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url);
  });
  return { server };
}

if (require.main === module) {
  const config = loadConfig();
  const { server } = createSaberServer();
  server.listen(config.port, config.host, () => {
    console.log('Saber server listening on http://' + config.host + ':' + config.port + ' (static app; live groups: see docs/WORKTREES.md)');
  });
}

module.exports = { createSaberServer };
