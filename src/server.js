#!/usr/bin/env node
/* Saber — zero-dependency static server for the solo app.
   Run: node src/server.js   (PORT env or 4173, HOST env or 127.0.0.1)
   Static assets are served from public/ only. Groups & live sessions live on the
   `groups` branch in ~/source/saber-groups — see docs/WORKTREES.md.

   SEO: GET / and /index.html render public/index.html with SITE_URL injected into
   canonical/hreflang/Open Graph/Twitter/JSON-LD (and a Spanish head for ?lang=es),
   caching the template and rendered pages in memory. GET /robots.txt and
   GET /sitemap.xml are generated from the same SITE_URL. See docs/SEO.md. */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const seo = require('./seo');

const PUBLIC_ROOT = path.join(__dirname, '..', 'public');
const INDEX_FILE = path.join(PUBLIC_ROOT, 'index.html');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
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

function sendBody(req, res, status, headers, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, Object.assign({
    'Content-Length': buf.length,
    'X-Content-Type-Options': 'nosniff'
  }, headers));
  if (req.method === 'HEAD') return res.end();
  res.end(buf);
}

function methodNotAllowed(res) {
  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
  res.end('Method not allowed');
}

function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, app: 'saber', now: Date.now() });
  }
  return sendJson(res, 404, { error: 'not_found' });
}

function serveStatic(req, res, url, getIndexHtml) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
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

  // The shell is rendered per language with the runtime SITE_URL (cached in memory).
  if (target === INDEX_FILE) {
    const lang = url.searchParams.get('lang') === 'es' ? 'es' : 'en';
    const html = getIndexHtml(lang);
    if (html == null) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Internal error');
    }
    return sendBody(req, res, 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache'
    }, html);
  }

  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    // HTML/JS/CSS and the web app manifest must revalidate (sw.js updates and
    // new manifest icons are picked up); fonts/images can live longer in HTTP caches.
    const noCache = /\.(html|js|css)$/.test(ext) || ext === '.webmanifest';
    const longCache = /\.(png|svg|ico|woff2?)$/.test(ext);
    const cache = noCache ? 'no-cache' : (longCache ? 'public, max-age=604800' : 'public, max-age=3600');
    const headers = {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    };
    if (pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
  });
}

/* Accepts createSaberServer() (env config), createSaberServer({ config }),
   createSaberServer({ siteUrl }) or a config object — backwards compatible. */
function resolveConfig(options) {
  if (!options) return loadConfig(process.env);
  const base = loadConfig(options.env || process.env);
  if (options.config) return Object.assign({}, base, options.config);
  return Object.assign({}, base, options);
}

function createSaberServer(options) {
  const config = resolveConfig(options);
  const siteUrl = seo.normalizeSiteUrl(config.siteUrl, 'http://localhost:' + (config.port || 4173));

  let indexTemplate = null;
  const htmlCache = new Map();
  function getIndexHtml(lang) {
    const key = lang === 'es' ? 'es' : 'en';
    if (!htmlCache.has(key)) {
      try {
        if (indexTemplate === null) indexTemplate = fs.readFileSync(INDEX_FILE, 'utf8');
        htmlCache.set(key, seo.renderIndexHtml(indexTemplate, { siteUrl, lang: key }));
      } catch (err) {
        return null;
      }
    }
    return htmlCache.get(key);
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) {
      res.writeHead(400); return res.end('Bad request');
    }
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url);
      return;
    }
    if (url.pathname === '/robots.txt') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
      return sendBody(req, res, 200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600'
      }, seo.buildRobotsTxt(siteUrl));
    }
    if (url.pathname === '/sitemap.xml') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
      return sendBody(req, res, 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600'
      }, seo.buildSitemapXml(siteUrl));
    }
    serveStatic(req, res, url, getIndexHtml);
  });
  return { server };
}

if (require.main === module) {
  const config = loadConfig();
  const { server } = createSaberServer({ config });
  server.listen(config.port, config.host, () => {
    console.log('Saber server listening on http://' + config.host + ':' + config.port + ' (static app; live groups: see docs/WORKTREES.md)');
  });
}

module.exports = { createSaberServer };
