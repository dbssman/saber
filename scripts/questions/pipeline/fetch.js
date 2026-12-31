/* Saber — safe, auditable source ingestion for the sourced-question pipeline.
   - only registered sources (content/sources/registry.json) may be fetched;
   - HTTPS + allowed-host allowlist, identifying User-Agent, no auth/cookies;
   - robots.txt check for public HTML pages (never for documented APIs);
   - byte limits, timeouts, per-source rate limiting and full response snapshots
     (sha256 + fetchedAt + license) so generation is reproducible offline. */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('../lib');

const ROOT = lib.ROOT;
const REGISTRY_FILE = path.join(ROOT, 'content', 'sources', 'registry.json');
const SNAPSHOT_DIR = path.join(ROOT, 'content', 'sources', 'snapshots');
const USER_AGENT = 'SaberQuestionPipeline/1.0 (+https://github.com/dbssman/saber; sourced editorial question pipeline)';

function loadRegistry(file) {
  const target = file || REGISTRY_FILE;
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

function sourceMeta(sourceId, opts) {
  const registry = (opts && opts.registry) || loadRegistry(opts && opts.registryFile);
  const meta = registry.sources && registry.sources[sourceId];
  if (!meta) throw new Error('source "' + sourceId + '" is not registered in content/sources/registry.json');
  return meta;
}

function hostAllowed(url, meta) {
  let parsed;
  try { parsed = new URL(url); } catch (err) { return false; }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  const allowed = (meta.allowedHosts || []).map((h) => String(h).toLowerCase());
  return allowed.includes(host);
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function parseRobots(txt) {
  const rules = [];
  let agents = [];
  let inRules = false;
  for (const rawLine of String(txt || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (inRules) { agents = []; inRules = false; }
      agents.push(value.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      if (agents.some((a) => a === '*' || USER_AGENT.toLowerCase().includes(a))) {
        rules.push({ allow: key === 'allow', path: value });
      }
    }
  }
  return rules;
}

function robotsAllowsPath(rules, pathname) {
  const applicable = rules.filter((r) => r.path && pathname.startsWith(r.path));
  if (!applicable.length) return true;
  applicable.sort((a, b) => b.path.length - a.path.length || (a.allow ? -1 : 1));
  return applicable[0].allow;
}

/** Check robots.txt before fetching a public HTML page. Conservative on 5xx. */
async function robotsAllows(url, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const parsed = new URL(url);
  const robotsUrl = parsed.origin + '/robots.txt';
  let res;
  try {
    res = await fetchImpl(robotsUrl, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain,*/*;q=0.1' }, redirect: 'follow' });
  } catch (err) {
    return false;
  }
  if (res.status === 404 || res.status === 410) return true;
  if (!res.ok) return false;
  const txt = await res.text();
  return robotsAllowsPath(parseRobots(txt), parsed.pathname + parsed.search);
}

const lastFetchAt = new Map();
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function throttle(host, rateLimitMs) {
  const wait = Math.max(0, (lastFetchAt.get(host) || 0) + (rateLimitMs || 0) - Date.now());
  if (wait > 0) await sleep(wait);
  lastFetchAt.set(host, Date.now());
}

/**
 * Fetch one URL through a registered source and return a cached snapshot envelope.
 * opts: { snapshotName, url?, sourceId, refresh, snapshotDir, registry, registryFile,
 *         fetchImpl, now, timeoutMs, allowNetwork }
 */
async function fetchSnapshot(sourceId, opts) {
  const o = opts || {};
  const meta = sourceMeta(sourceId, o);
  const snapshotDir = path.resolve(o.snapshotDir || SNAPSHOT_DIR);
  const snapshotName = o.snapshotName || sourceId;
  const file = path.join(snapshotDir, snapshotName + '.json');
  const url = o.url || meta.url;
  if (!hostAllowed(url, meta)) {
    throw new Error('refusing to fetch ' + url + ' for source "' + sourceId + '": URL is not https or host is not in allowedHosts');
  }
  if (!o.refresh && fs.existsSync(file)) {
    const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cached && cached.sourceId === sourceId && cached.url === url) return cached;
  }
  if (o.allowNetwork === false) {
    throw new Error('no cached snapshot for ' + snapshotName + ' (' + sourceId + ') and network is disabled');
  }
  if (meta.access === 'curated-reference' || meta.access === 'local-runtime') {
    throw new Error('source "' + sourceId + '" is not fetched over the network (access: ' + meta.access + ')');
  }
  if (meta.access === 'public-page') {
    const ok = await robotsAllows(url, { fetchImpl: o.fetchImpl });
    if (!ok) throw new Error('robots.txt disallows fetching ' + url + ' for source "' + sourceId + '"');
  }
  const fetchImpl = o.fetchImpl || fetch;
  const host = new URL(url).hostname.toLowerCase();
  await throttle(host, meta.rateLimitMs);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), o.timeoutMs || 90000);
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: Object.assign({ 'User-Agent': USER_AGENT, Accept: 'application/json,text/html,text/plain;q=0.9,*/*;q=0.1' }, o.headers || {}),
      redirect: 'follow',
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  if (!res.ok) throw new Error('HTTP ' + res.status + ' fetching ' + url);
  if (res.url && !hostAllowed(res.url, meta)) {
    throw new Error('redirect to non-allowlisted host refused: ' + res.url);
  }
  const contentType = res.headers.get('content-type') || '';
  const maxBytes = o.maxBytes || meta.maxBytes || 5000000;
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared && declared > maxBytes) throw new Error('response exceeds maxBytes (' + declared + ' > ' + maxBytes + ') for ' + sourceId);
  const text = await res.text();
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > maxBytes) throw new Error('response exceeds maxBytes (' + bytes + ' > ' + maxBytes + ') for ' + sourceId);
  const isJson = /json/i.test(contentType) || /\.json(\?|$)/i.test(url) || /format=json/i.test(url) || o.forceJson;
  let data;
  if (isJson) {
    try { data = JSON.parse(text); }
    catch (err) { throw new Error('invalid JSON from ' + url + ': ' + err.message); }
  } else {
    data = text;
  }
  const now = o.now || new Date().toISOString();
  const envelope = {
    version: 1,
    sourceId,
    snapshotName,
    url,
    fetchedAt: now,
    license: meta.license,
    terms: meta.terms,
    contentType,
    bytes,
    sha256: sha256(text),
    data
  };
  fs.mkdirSync(snapshotDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(envelope, null, 2) + '\n');
  return envelope;
}

function loadSnapshot(snapshotName, opts) {
  const snapshotDir = path.resolve((opts && opts.snapshotDir) || SNAPSHOT_DIR);
  const file = path.join(snapshotDir, snapshotName + '.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function requireSnapshot(snapshotName, opts) {
  const snap = loadSnapshot(snapshotName, opts);
  if (!snap) throw new Error('missing committed snapshot ' + snapshotName + '.json — run `npm run questions:pipeline -- --refresh`');
  return snap;
}

/** Wikidata SPARQL query via the registered wikidata source, cached per query name. */
async function wikidataQuery(queryName, query, opts) {
  const o = opts || {};
  const params = new URLSearchParams({ query, format: 'json' });
  const base = sourceMeta('wikidata', o).url;
  const url = base + '?' + params.toString();
  const snap = await fetchSnapshot('wikidata', Object.assign({}, o, {
    snapshotName: 'wikidata-' + queryName,
    url,
    forceJson: true,
    headers: { Accept: 'application/sparql-results+json' }
  }));
  return snap.data;
}

/** MediaWiki API extracts (plain text intro) for EN/ES pages, cached per dataset. */
async function wikipediaExtracts(datasetName, pages, opts) {
  const o = opts || {};
  const snapshotName = 'wikipedia-' + datasetName;
  const existing = o.refresh ? null : loadSnapshot(snapshotName, o);
  const wanted = [];
  const seen = new Set();
  for (const p of pages) {
    if (!p || !p.title) continue;
    const key = (p.lang || 'en') + ':' + p.title;
    if (seen.has(key)) continue;
    seen.add(key);
    if (existing && existing.data && existing.data[key] !== undefined) continue;
    wanted.push({ lang: p.lang || 'en', title: p.title, key });
  }
  if (!o.refresh && existing && wanted.length === 0) return existing.data;
  if (o.allowNetwork === false) {
    if (existing) return existing.data;
    throw new Error('no cached wikipedia snapshot ' + snapshotName);
  }
  const data = Object.assign({}, (existing && existing.data) || {});
  const byLang = { en: [], es: [] };
  for (const w of wanted) (byLang[w.lang] || (byLang[w.lang] = [])).push(w);
  const fetchedAt = o.now || new Date().toISOString();
  for (const lang of Object.keys(byLang)) {
    const list = byLang[lang];
    for (let i = 0; i < list.length; i += 20) {
      const chunk = list.slice(i, i + 20);
      const params = new URLSearchParams({
        action: 'query',
        format: 'json',
        prop: 'extracts',
        explaintext: '1',
        exintro: '1',
        exlimit: 'max',
        redirects: '1',
        titles: chunk.map((c) => c.title).join('|')
      });
      const base = lang === 'es' ? 'https://es.wikipedia.org/w/api.php' : 'https://en.wikipedia.org/w/api.php';
      const snap = await fetchSnapshot('wikipedia', Object.assign({}, o, {
        snapshotName: 'wikipedia-' + datasetName + '-' + lang + '-' + i,
        url: base + '?' + params.toString(),
        forceJson: true
      }));
      const body = snap.data || {};
      const q = body.query || {};
      const normalized = new Map();
      (q.normalized || []).forEach((n) => normalized.set(n.from, n.to));
      (q.redirects || []).forEach((r) => normalized.set(r.from, r.to));
      const pageMap = q.pages || {};
      const byTitle = new Map();
      Object.values(pageMap).forEach((pg) => byTitle.set(pg.title, pg));
      for (const c of chunk) {
        let title = c.title;
        for (let guard = 0; guard < 3 && normalized.has(title); guard++) title = normalized.get(title);
        const pg = byTitle.get(title) || Object.values(pageMap).find((p) => p.title === title);
        data[c.key] = pg && typeof pg.extract === 'string' ? pg.extract : '';
      }
    }
  }
  const envelope = {
    version: 1, sourceId: 'wikipedia', snapshotName, url: 'https://en.wikipedia.org/w/api.php + https://es.wikipedia.org/w/api.php',
    fetchedAt, license: sourceMeta('wikipedia', o).license, bytes: Buffer.byteLength(JSON.stringify(data), 'utf8'), data
  };
  const snapshotDir = path.resolve(o.snapshotDir || SNAPSHOT_DIR);
  fs.mkdirSync(snapshotDir, { recursive: true });
  fs.writeFileSync(path.join(snapshotDir, snapshotName + '.json'), JSON.stringify(envelope, null, 2) + '\n');
  return data;
}

module.exports = {
  ROOT,
  REGISTRY_FILE,
  SNAPSHOT_DIR,
  USER_AGENT,
  loadRegistry,
  sourceMeta,
  hostAllowed,
  sha256,
  parseRobots,
  robotsAllowsPath,
  robotsAllows,
  fetchSnapshot,
  loadSnapshot,
  requireSnapshot,
  wikidataQuery,
  wikipediaExtracts
};
