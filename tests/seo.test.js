/* Node tests for SEO (Goal 3): static metadata/icons/share image, JSON-LD,
   runtime SITE_URL head injection, ?lang=es localization, robots.txt and sitemap.xml.
   Run: node tests/seo.test.js   (Node 18+ built-ins: global fetch, fs, assert) */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createSaberServer } = require(path.join(__dirname, '..', 'src', 'server.js'));
const { loadConfig } = require(path.join(__dirname, '..', 'src', 'config.js'));
const seo = require(path.join(__dirname, '..', 'src', 'seo.js'));

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const SITE = 'https://saber.example';
const PLACEHOLDER = seo.PLACEHOLDER_SITE_URL;
const PNG_SIGNATURE = '89504e470d0a1a0a';

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function titleOf(html) {
  const m = html.match(/<title>([\s\S]*?)<\/title>/i);
  return m ? m[1] : null;
}

function metaContent(html, attr, key) {
  const re = new RegExp('<meta\\b[^>]*\\b' + attr + '="' + escapeRegExp(key) + '"[^>]*>');
  const m = html.match(re);
  if (!m) return null;
  const content = m[0].match(/\bcontent="([^"]*)"/);
  return content ? content[1] : null;
}

function linkTags(html, rel) {
  const out = [];
  const re = /<link\b[^>]*>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const relMatch = tag.match(/\brel="([^"]*)"/);
    if (!relMatch || relMatch[1] !== rel) continue;
    out.push({
      rel: relMatch[1],
      hreflang: (tag.match(/\bhreflang="([^"]*)"/) || [])[1] || null,
      href: (tag.match(/\bhref="([^"]*)"/) || [])[1] || null,
      type: (tag.match(/\btype="([^"]*)"/) || [])[1] || null,
      sizes: (tag.match(/\bsizes="([^"]*)"/) || [])[1] || null
    });
  }
  return out;
}

function hreflangMap(html) {
  const map = {};
  for (const tag of linkTags(html, 'alternate')) {
    if (tag.hreflang) map[tag.hreflang] = tag.href;
  }
  return map;
}

function extractJsonLd(html) {
  const m = html.match(/<script\b[^>]*\btype="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(m, 'JSON-LD script block exists');
  return { raw: m[1], data: JSON.parse(m[1]) };
}

function graphNode(data, type) {
  const graph = data && data['@graph'];
  assert.ok(Array.isArray(graph), 'JSON-LD has @graph array');
  const node = graph.find((item) => item && item['@type'] === type);
  assert.ok(node, 'JSON-LD graph contains ' + type);
  return node;
}

function readPngInfo(file) {
  const buf = fs.readFileSync(file);
  assert.ok(buf.length > 24, file + ' is non-trivial');
  assert.strictEqual(buf.slice(0, 8).toString('hex'), PNG_SIGNATURE, file + ' has PNG signature');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

function parseSitemap(xml) {
  const urls = [];
  const urlRe = /<url>([\s\S]*?)<\/url>/g;
  let m;
  while ((m = urlRe.exec(xml))) {
    const block = m[1];
    const links = [];
    const linkRe = /<xhtml:link\b[^>]*\/>/g;
    let lm;
    while ((lm = linkRe.exec(block))) {
      links.push({
        rel: (lm[0].match(/\brel="([^"]*)"/) || [])[1],
        hreflang: (lm[0].match(/\bhreflang="([^"]*)"/) || [])[1],
        href: (lm[0].match(/\bhref="([^"]*)"/) || [])[1]
      });
    }
    urls.push({
      loc: (block.match(/<loc>([^<]+)<\/loc>/) || [])[1],
      lastmod: (block.match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1],
      changefreq: (block.match(/<changefreq>([^<]+)<\/changefreq>/) || [])[1],
      priority: (block.match(/<priority>([^<]+)<\/priority>/) || [])[1],
      links
    });
  }
  return urls;
}

function assertSitemap(xml, site) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'sitemap has XML declaration');
  assert.ok(xml.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'), 'sitemap default namespace');
  assert.ok(xml.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'), 'sitemap xhtml namespace');
  assert.ok(!xml.includes(PLACEHOLDER) || site === PLACEHOLDER, 'sitemap uses configured site URL');
  const urls = parseSitemap(xml);
  assert.strictEqual(urls.length, 14, 'sitemap has home + 6 legal pages in EN and ES');
  const en = urls.find((u) => u.loc === site + '/');
  const es = urls.find((u) => u.loc === site + '/?lang=es');
  assert.ok(en, 'sitemap has EN URL');
  assert.ok(es, 'sitemap has ES URL');
  assert.strictEqual(en.priority, '1.0');
  assert.strictEqual(es.priority, '0.9');
  for (const entry of [en, es]) {
    assert.strictEqual(entry.changefreq, 'daily');
    assert.match(entry.lastmod, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepStrictEqual(entry.links, [
      { rel: 'alternate', hreflang: 'en', href: site + '/' },
      { rel: 'alternate', hreflang: 'es', href: site + '/?lang=es' },
      { rel: 'alternate', hreflang: 'x-default', href: site + '/' }
    ]);
  }
  const legalPairs = [
    ['/legal', '/es/aviso-legal'],
    ['/privacy', '/es/privacidad'],
    ['/cookies', '/es/cookies'],
    ['/terms', '/es/terminos'],
    ['/delete-account', '/es/eliminar-cuenta'],
    ['/contact', '/es/contacto']
  ];
  for (const [enPath, esPath] of legalPairs) {
    const legalEn = urls.find((u) => u.loc === site + enPath);
    const legalEs = urls.find((u) => u.loc === site + esPath);
    assert.ok(legalEn && legalEs, 'sitemap has legal pair ' + enPath + ' / ' + esPath);
    for (const entry of [legalEn, legalEs]) {
      assert.strictEqual(entry.changefreq, 'yearly');
      assert.strictEqual(entry.priority, '0.3');
      assert.match(entry.lastmod, /^\d{4}-\d{2}-\d{2}$/);
      assert.deepStrictEqual(entry.links, [
        { rel: 'alternate', hreflang: 'en', href: site + enPath },
        { rel: 'alternate', hreflang: 'es', href: site + esPath },
        { rel: 'alternate', hreflang: 'x-default', href: site + enPath }
      ]);
    }
  }
}

function checkHelpers() {
  assert.strictEqual(seo.normalizeSiteUrl('https://saber.example/'), 'https://saber.example');
  assert.strictEqual(seo.normalizeSiteUrl('https://saber.example///'), 'https://saber.example');
  assert.strictEqual(seo.normalizeSiteUrl(' https://saber.example/app/ '), 'https://saber.example/app');
  assert.strictEqual(seo.normalizeSiteUrl('http://localhost:4173/'), 'http://localhost:4173');
  assert.strictEqual(seo.normalizeSiteUrl('', 'https://fallback.test'), 'https://fallback.test');
  assert.strictEqual(seo.normalizeSiteUrl('javascript:alert(1)', 'https://fallback.test'), 'https://fallback.test');
  assert.strictEqual(seo.normalizeSiteUrl('not a url', 'https://fallback.test'), 'https://fallback.test');

  const robots = seo.buildRobotsTxt(SITE + '/');
  assert.ok(robots.includes('User-agent: *'));
  assert.ok(robots.includes('Allow: /'));
  assert.ok(robots.includes('Sitemap: ' + SITE + '/sitemap.xml'));

  const sitemap = seo.buildSitemapXml(SITE + '/', seo.LAST_MOD);
  assertSitemap(sitemap, SITE);
  console.log('ok seo helpers: URL normalization + robots/sitemap generation');
}

function checkStaticIndexAndAssets() {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');

  // Raw static-host page stays valid and uses the documented placeholder origin.
  assert.ok(/<html\b[^>]*\blang="en"/.test(html), 'raw index is lang=en');
  assert.ok(html.includes('data-site-url="' + PLACEHOLDER + '"'), 'raw index declares placeholder origin');
  assert.strictEqual(titleOf(html), seo.escapeHtml(seo.META.en.title));
  assert.strictEqual(metaContent(html, 'name', 'description'), seo.escapeHtml(seo.META.en.description));
  assert.strictEqual(metaContent(html, 'name', 'robots'), 'index,follow');
  assert.strictEqual(metaContent(html, 'name', 'author'), 'Saber');
  assert.strictEqual(metaContent(html, 'name', 'theme-color'), '#f5efe3');
  assert.strictEqual(metaContent(html, 'name', 'keywords'), null, 'no keywords meta');
  assert.strictEqual(metaContent(html, 'name', 'apple-mobile-web-app-capable'), 'yes');
  assert.strictEqual(metaContent(html, 'name', 'apple-mobile-web-app-status-bar-style'), 'default');
  assert.strictEqual(metaContent(html, 'name', 'apple-mobile-web-app-title'), 'Saber');
  assert.strictEqual(metaContent(html, 'name', 'mobile-web-app-capable'), 'yes');

  // Canonical + hreflang (static placeholders).
  assert.strictEqual(linkTags(html, 'canonical')[0].href, PLACEHOLDER + '/');
  assert.deepStrictEqual(hreflangMap(html), {
    en: PLACEHOLDER + '/',
    es: PLACEHOLDER + '/?lang=es',
    'x-default': PLACEHOLDER + '/'
  });

  // Open Graph.
  assert.strictEqual(metaContent(html, 'property', 'og:type'), 'website');
  assert.strictEqual(metaContent(html, 'property', 'og:site_name'), 'Saber');
  assert.strictEqual(metaContent(html, 'property', 'og:title'), seo.escapeHtml(seo.META.en.title));
  assert.strictEqual(metaContent(html, 'property', 'og:description'), seo.escapeHtml(seo.META.en.description));
  assert.strictEqual(metaContent(html, 'property', 'og:url'), PLACEHOLDER + '/');
  assert.strictEqual(metaContent(html, 'property', 'og:image'), PLACEHOLDER + '/og-image.png');
  assert.strictEqual(metaContent(html, 'property', 'og:image:type'), 'image/png');
  assert.strictEqual(metaContent(html, 'property', 'og:image:width'), '1200');
  assert.strictEqual(metaContent(html, 'property', 'og:image:height'), '630');
  assert.strictEqual(metaContent(html, 'property', 'og:image:alt'), seo.escapeHtml(seo.META.en.imageAlt));
  assert.strictEqual(metaContent(html, 'property', 'og:locale'), 'en_US');
  assert.strictEqual(metaContent(html, 'property', 'og:locale:alternate'), 'es_ES');

  // Twitter card.
  assert.strictEqual(metaContent(html, 'name', 'twitter:card'), 'summary_large_image');
  assert.strictEqual(metaContent(html, 'name', 'twitter:title'), seo.escapeHtml(seo.META.en.title));
  assert.strictEqual(metaContent(html, 'name', 'twitter:description'), seo.escapeHtml(seo.META.en.description));
  assert.strictEqual(metaContent(html, 'name', 'twitter:image'), PLACEHOLDER + '/og-image.png');
  assert.strictEqual(metaContent(html, 'name', 'twitter:image:alt'), seo.escapeHtml(seo.META.en.imageAlt));

  // Icons.
  const icons = linkTags(html, 'icon');
  assert.ok(icons.some((i) => i.type === 'image/svg+xml' && i.href === 'favicon.svg'), 'SVG favicon link');
  assert.ok(icons.some((i) => i.type === 'image/png' && i.sizes === '32x32' && i.href === 'favicon-32.png'), 'PNG favicon link');
  assert.ok(icons.some((i) => i.type === 'image/png' && i.sizes === '16x16' && i.href === 'favicon-16.png'), '16px PNG favicon link');
  assert.ok(icons.some((i) => i.href === 'favicon.ico' && i.sizes === 'any'), 'ICO favicon link');
  const apple = linkTags(html, 'apple-touch-icon');
  assert.ok(apple.some((i) => i.sizes === '180x180' && i.href === 'apple-touch-icon.png'), 'apple touch icon link');

  // JSON-LD embedded in raw index (parses as JSON, matches shared builder).
  const ld = extractJsonLd(html);
  assert.deepStrictEqual(ld.data, seo.buildJsonLd(PLACEHOLDER, 'en'), 'raw index JSON-LD matches src/seo.js');
  assert.strictEqual(ld.data['@context'], 'https://schema.org');
  const website = graphNode(ld.data, 'WebSite');
  const webapp = graphNode(ld.data, 'WebApplication');
  const org = graphNode(ld.data, 'Organization');
  const faq = graphNode(ld.data, 'FAQPage');
  assert.strictEqual(website.name, 'Saber');
  assert.strictEqual(website.url, PLACEHOLDER + '/');
  assert.deepStrictEqual(website.inLanguage, ['en', 'es']);
  assert.strictEqual(webapp.name, 'Saber');
  assert.strictEqual(webapp.applicationCategory, 'GameApplication');
  assert.strictEqual(webapp.operatingSystem, 'Any');
  assert.deepStrictEqual(webapp.inLanguage, ['en', 'es']);
  assert.strictEqual(webapp.offers.price, 0);
  assert.ok(Array.isArray(webapp.featureList) && webapp.featureList.length >= 3);
  assert.strictEqual(org.name, 'Saber');
  assert.strictEqual(org.url, PLACEHOLDER + '/');
  assert.strictEqual(org.logo.url, PLACEHOLDER + '/apple-touch-icon.png');
  assert.strictEqual(faq.mainEntity.length, 3, 'FAQ has 3 Q&A pairs');
  for (const q of faq.mainEntity) {
    assert.strictEqual(q['@type'], 'Question');
    assert.ok(q.name && q.acceptedAnswer && q.acceptedAnswer['@type'] === 'Answer' && q.acceptedAnswer.text);
  }

  // Icons and share image files.
  const favSvg = fs.readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8');
  assert.ok(favSvg.includes('<svg') && favSvg.includes('#ff8a55') && favSvg.includes('#1b1510'));
  assert.deepStrictEqual(
    (() => { const p = readPngInfo(path.join(PUBLIC, 'favicon-32.png')); return { width: p.width, height: p.height }; })(),
    { width: 32, height: 32 }
  );
  assert.deepStrictEqual(
    (() => { const p = readPngInfo(path.join(PUBLIC, 'apple-touch-icon.png')); return { width: p.width, height: p.height }; })(),
    { width: 180, height: 180 }
  );
  assert.deepStrictEqual(
    (() => { const p = readPngInfo(path.join(PUBLIC, 'favicon-16.png')); return { width: p.width, height: p.height }; })(),
    { width: 16, height: 16 }
  );
  assert.ok(fs.existsSync(path.join(PUBLIC, 'favicon.ico')) && fs.readFileSync(path.join(PUBLIC, 'favicon.ico')).readUInt16LE(2) === 1, 'favicon.ico is an ICO container');
  const og = readPngInfo(path.join(PUBLIC, 'og-image.png'));
  assert.strictEqual(og.width, 1200);
  assert.strictEqual(og.height, 630);
  assert.ok(og.bytes > 10 * 1024, 'og-image.png is non-trivial (>10 KB)');
  assert.ok(og.bytes < 400 * 1024, 'og-image.png stays under 400 KB');
  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'og-image.svg')), 'share image SVG source exists');
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'build-og.js')), 'share image build script exists');

  // Static fallback crawler files generated by scripts/build-seo.js.
  assert.strictEqual(
    fs.readFileSync(path.join(PUBLIC, 'robots.txt'), 'utf8'),
    seo.buildRobotsTxt(PLACEHOLDER),
    'public/robots.txt matches generator'
  );
  const staticSitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
  assert.strictEqual(staticSitemap, seo.buildSitemapXml(PLACEHOLDER, seo.LAST_MOD), 'public/sitemap.xml matches generator');
  assertSitemap(staticSitemap, PLACEHOLDER);

  console.log('ok static SEO: meta tags, icons, JSON-LD, og-image and fallback files');
}

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };

async function withServer(options, fn) {
  const { server } = createSaberServer(Object.assign({ logger: silentLogger }, options));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function checkServer() {
  const customConfig = Object.assign(loadConfig({}), { siteUrl: SITE + '/' }); // trailing slash exercises normalization

  await withServer({ config: customConfig }, async (base) => {
    // ---- English home page ----
    let r = await fetch(base + '/');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('text/html'));
    assert.strictEqual(r.headers.get('cache-control'), 'no-cache');
    assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
    const enHtml = await r.text();
    assert.ok(!enHtml.includes(PLACEHOLDER), 'placeholder replaced with SITE_URL in EN page');
    assert.ok(/<html\b[^>]*\blang="en"/.test(enHtml));
    assert.ok(enHtml.includes('data-site-url="' + SITE + '"'));
    assert.strictEqual(titleOf(enHtml), seo.escapeHtml(seo.META.en.title));
    assert.strictEqual(metaContent(enHtml, 'name', 'description'), seo.escapeHtml(seo.META.en.description));
    assert.strictEqual(linkTags(enHtml, 'canonical')[0].href, SITE + '/');
    assert.deepStrictEqual(hreflangMap(enHtml), {
      en: SITE + '/',
      es: SITE + '/?lang=es',
      'x-default': SITE + '/'
    });
    assert.strictEqual(metaContent(enHtml, 'property', 'og:url'), SITE + '/');
    assert.strictEqual(metaContent(enHtml, 'property', 'og:image'), SITE + '/og-image.png');
    assert.strictEqual(metaContent(enHtml, 'name', 'twitter:image'), SITE + '/og-image.png');
    assert.strictEqual(metaContent(enHtml, 'property', 'og:locale'), 'en_US');
    assert.strictEqual(metaContent(enHtml, 'property', 'og:locale:alternate'), 'es_ES');
    const enLd = extractJsonLd(enHtml);
    assert.deepStrictEqual(enLd.data, seo.buildJsonLd(SITE, 'en'), 'EN JSON-LD uses configured site URL');
    assert.ok(!enLd.raw.includes(PLACEHOLDER), 'JSON-LD has no placeholder origin');

    // HEAD on the page works and advertises the rendered length (identity
    // encoding so Content-Length reflects the uncompressed HTML; gzip HEAD is
    // covered in tests/production.test.js).
    r = await fetch(base + '/', { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(await r.text(), '');
    assert.strictEqual(Number(r.headers.get('content-length')), Buffer.byteLength(enHtml));

    // ---- Spanish home page (?lang=es) ----
    r = await fetch(base + '/?lang=es');
    assert.strictEqual(r.status, 200);
    const esHtml = await r.text();
    assert.ok(!esHtml.includes(PLACEHOLDER), 'placeholder replaced with SITE_URL in ES page');
    assert.ok(/<html\b[^>]*\blang="es"/.test(esHtml), 'lang=es on html element');
    assert.strictEqual(titleOf(esHtml), seo.escapeHtml(seo.META.es.title));
    assert.strictEqual(metaContent(esHtml, 'name', 'description'), seo.escapeHtml(seo.META.es.description));
    assert.strictEqual(metaContent(esHtml, 'property', 'og:title'), seo.escapeHtml(seo.META.es.title));
    assert.strictEqual(metaContent(esHtml, 'property', 'og:description'), seo.escapeHtml(seo.META.es.description));
    assert.strictEqual(metaContent(esHtml, 'property', 'og:locale'), 'es_ES');
    assert.strictEqual(metaContent(esHtml, 'property', 'og:locale:alternate'), 'en_US');
    assert.strictEqual(metaContent(esHtml, 'property', 'og:image:alt'), seo.escapeHtml(seo.META.es.imageAlt));
    assert.strictEqual(metaContent(esHtml, 'name', 'twitter:title'), seo.escapeHtml(seo.META.es.title));
    assert.strictEqual(metaContent(esHtml, 'name', 'twitter:description'), seo.escapeHtml(seo.META.es.description));
    assert.strictEqual(metaContent(esHtml, 'name', 'twitter:image:alt'), seo.escapeHtml(seo.META.es.imageAlt));
    assert.strictEqual(metaContent(esHtml, 'name', 'robots'), 'index,follow');
    assert.strictEqual(linkTags(esHtml, 'canonical')[0].href, SITE + '/?lang=es', 'ES canonical is self-referential');
    assert.strictEqual(metaContent(esHtml, 'property', 'og:url'), SITE + '/?lang=es');
    assert.deepStrictEqual(hreflangMap(esHtml), {
      en: SITE + '/',
      es: SITE + '/?lang=es',
      'x-default': SITE + '/'
    });
    assert.strictEqual(metaContent(esHtml, 'property', 'og:image'), SITE + '/og-image.png');
    const esLd = extractJsonLd(esHtml);
    assert.deepStrictEqual(esLd.data, seo.buildJsonLd(SITE, 'es'), 'ES JSON-LD uses configured site URL + Spanish copy');
    assert.ok(!esLd.raw.includes(PLACEHOLDER));
    assert.ok(graphNode(esLd.data, 'FAQPage').mainEntity[0].name.includes('¿Qué es Saber?'));
    assert.ok(graphNode(esLd.data, 'WebApplication').description.includes('ronda diaria'));
    assert.ok(!seo.META.es.description.toLowerCase().includes('mezcla'), 'ES meta description uses natural ronda wording');
    assert.ok(seo.META.es.title.includes('«nombra uno»'), 'ES title labels the mode naturally');
    assert.strictEqual(graphNode(esLd.data, 'WebApplication').offers.price, 0);
    // Same rendering through /index.html?lang=es.
    r = await fetch(base + '/index.html?lang=es');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(await r.text(), esHtml, '/index.html?lang=es matches /?lang=es');
    // Other lang values fall back to English.
    r = await fetch(base + '/?lang=en');
    assert.ok(/<html\b[^>]*\blang="en"/.test(await r.text()));

    // ---- robots.txt ----
    r = await fetch(base + '/robots.txt');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').startsWith('text/plain'), 'robots content-type');
    const robots = await r.text();
    assert.strictEqual(robots, seo.buildRobotsTxt(SITE));
    assert.ok(robots.includes('User-agent: *'));
    assert.ok(robots.includes('Allow: /'));
    assert.ok(robots.includes('Sitemap: ' + SITE + '/sitemap.xml'));

    // ---- sitemap.xml ----
    r = await fetch(base + '/sitemap.xml');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('application/xml'), 'sitemap content-type');
    const sitemap = await r.text();
    assert.strictEqual(sitemap, seo.buildSitemapXml(SITE, seo.LAST_MOD));
    assertSitemap(sitemap, SITE);

    // ---- static assets ----
    r = await fetch(base + '/og-image.png');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('content-type'), 'image/png');
    const ogBuf = Buffer.from(await r.arrayBuffer());
    assert.strictEqual(ogBuf.slice(0, 8).toString('hex'), PNG_SIGNATURE);
    assert.ok(ogBuf.length > 10 * 1024 && ogBuf.length < 400 * 1024, 'served og-image.png reasonable size');
    assert.strictEqual(ogBuf.readUInt32BE(16), 1200);
    assert.strictEqual(ogBuf.readUInt32BE(20), 630);

    for (const [asset, type] of [
      ['/favicon.svg', 'image/svg+xml'],
      ['/favicon-32.png', 'image/png'],
      ['/apple-touch-icon.png', 'image/png']
    ]) {
      r = await fetch(base + asset);
      assert.strictEqual(r.status, 200, asset + ' served');
      assert.strictEqual(r.headers.get('content-type'), type, asset + ' content-type');
      await r.arrayBuffer();
    }

    // Non-GET/HEAD crawler routes are rejected cleanly.
    r = await fetch(base + '/robots.txt', { method: 'POST' });
    assert.strictEqual(r.status, 405);
    r = await fetch(base + '/sitemap.xml', { method: 'POST' });
    assert.strictEqual(r.status, 405);
  });

  // Default config: no SITE_URL => localhost URLs are emitted, not the placeholder.
  await withServer({ config: loadConfig({}) }, async (base) => {
    let r = await fetch(base + '/');
    const html = await r.text();
    assert.strictEqual(linkTags(html, 'canonical')[0].href, 'http://localhost:4173/');
    assert.strictEqual(metaContent(html, 'property', 'og:image'), 'http://localhost:4173/og-image.png');
    assert.ok(!html.includes(PLACEHOLDER));
    r = await fetch(base + '/robots.txt');
    assert.ok((await r.text()).includes('Sitemap: http://localhost:4173/sitemap.xml'));
    r = await fetch(base + '/sitemap.xml');
    assertSitemap(await r.text(), 'http://localhost:4173');
  });

  // Env injection + shorthand config also work (createSaberServer stays backwards compatible).
  await withServer({ env: { SITE_URL: 'https://env.example/', PORT: '4173' } }, async (base) => {
    const r = await fetch(base + '/');
    const html = await r.text();
    assert.strictEqual(linkTags(html, 'canonical')[0].href, 'https://env.example/');
    assert.ok(!html.includes(PLACEHOLDER));
  });
  await withServer({ siteUrl: 'https://shorthand.example' }, async (base) => {
    const r = await fetch(base + '/?lang=es');
    const html = await r.text();
    assert.strictEqual(linkTags(html, 'canonical')[0].href, 'https://shorthand.example/?lang=es');
  });

  console.log('ok server SEO: SITE_URL injection, ?lang=es head, robots.txt, sitemap.xml, og-image');
}

async function main() {
  checkHelpers();
  checkStaticIndexAndAssets();
  await checkServer();
  console.log('SEO-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
