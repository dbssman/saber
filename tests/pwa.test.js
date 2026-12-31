/* Node tests for PWA (Goal 4): web app manifest, generated icon set, index.html
   wiring, service worker precache/handlers + behaviour (VM harness), server
   MIME/cache headers, PWA client module and EN/ES copy.
   Run: node tests/pwa.test.js   (Node 18+ built-ins only) */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createSaberServer } = require(path.join(__dirname, '..', 'src', 'server.js'));
const I18N = require(path.join(__dirname, '..', 'public', 'i18n.js'));

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PNG_SIGNATURE = '89504e470d0a1a0a';

const PWA_I18N_KEYS = [
  'pwaInstall', 'pwaInstallAria', 'pwaInstallIos', 'pwaDismiss', 'pwaClose',
  'pwaUpdate', 'pwaUpdateNow', 'pwaUpdateLater', 'pwaOffline'
];

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
      href: (tag.match(/\bhref="([^"]*)"/) || [])[1] || null,
      sizes: (tag.match(/\bsizes="([^"]*)"/) || [])[1] || null,
      type: (tag.match(/\btype="([^"]*)"/) || [])[1] || null
    });
  }
  return out;
}

function scriptSrcs(html) {
  const out = [];
  const re = /<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

function readPngInfo(file) {
  const buf = fs.readFileSync(file);
  assert.ok(buf.length > 24, file + ' is non-trivial');
  assert.strictEqual(buf.slice(0, 8).toString('hex'), PNG_SIGNATURE, file + ' has PNG signature');
  assert.strictEqual(buf.slice(12, 16).toString('ascii'), 'IHDR', file + ' has IHDR first');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length, buf };
}

function parsePrecache(swSource) {
  const block = swSource.match(/const PRECACHE = \[([\s\S]*?)\];/);
  assert.ok(block, 'sw.js declares a PRECACHE array');
  const urls = [];
  const re = /'([^']+)'/g;
  let m;
  while ((m = re.exec(block[1]))) urls.push(m[1]);
  return urls;
}

function publicPathForUrl(url) {
  const pathname = url.split('#')[0].split('?')[0];
  assert.ok(pathname.startsWith('/'), 'precache URL is root-relative: ' + url);
  if (pathname === '/') return path.join(PUBLIC, 'index.html');
  return path.join(PUBLIC, pathname.replace(/^\/+/, ''));
}

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };

async function withServer(fn) {
  const { server } = createSaberServer({ logger: silentLogger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/* ---------------- static manifest + icons ---------------- */
function checkManifestAndIcons() {
  const manifestRaw = fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  assert.strictEqual(manifest.name, 'Saber — daily trivia & estimates');
  assert.strictEqual(manifest.short_name, 'Saber');
  assert.ok(typeof manifest.description === 'string' && manifest.description.length > 30, 'EN description');
  assert.strictEqual(manifest.id, '/');
  assert.ok(manifest.start_url === '/?source=pwa' || manifest.start_url === '/', 'start_url');
  assert.strictEqual(manifest.scope, '/');
  assert.strictEqual(manifest.display, 'standalone');
  assert.ok(typeof manifest.orientation === 'string' && manifest.orientation.length > 0, 'orientation');
  assert.strictEqual(manifest.background_color, '#f5efe3');
  assert.strictEqual(manifest.theme_color, '#f5efe3');
  assert.strictEqual(manifest.lang, 'en');
  assert.strictEqual(manifest.dir, 'ltr');
  assert.deepStrictEqual(manifest.categories, ['games', 'education']);

  assert.ok(Array.isArray(manifest.icons), 'icons array');
  const validPurpose = /^(any|maskable|monochrome)$/;
  const seen = { 192: false, 512: false, maskable192: false, maskable512: false };
  for (const icon of manifest.icons) {
    assert.ok(icon.src && icon.type === 'image/png', 'manifest icon has src + png type');
    assert.match(icon.sizes, /^\d+x\d+$/, 'icon sizes format: ' + icon.sizes);
    assert.ok(validPurpose.test(icon.purpose || 'any'), 'icon purpose: ' + icon.purpose);
    const file = path.join(PUBLIC, icon.src.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(file), 'icon exists on disk: ' + icon.src);
    const info = readPngInfo(file);
    const [w, h] = icon.sizes.split('x').map(Number);
    assert.strictEqual(w, h, 'square icon ' + icon.src);
    assert.strictEqual(info.width, w, icon.src + ' PNG width matches manifest');
    assert.strictEqual(info.height, h, icon.src + ' PNG height matches manifest');
    if (icon.sizes === '192x192' && (icon.purpose || 'any') === 'any') seen[192] = true;
    if (icon.sizes === '512x512' && (icon.purpose || 'any') === 'any') seen[512] = true;
    if (icon.sizes === '192x192' && icon.purpose === 'maskable') seen.maskable192 = true;
    if (icon.sizes === '512x512' && icon.purpose === 'maskable') seen.maskable512 = true;
  }
  assert.ok(seen[192], '192x192 any icon listed');
  assert.ok(seen[512], '512x512 any icon listed');
  assert.ok(seen.maskable192, '192x192 maskable icon listed');
  assert.ok(seen.maskable512, '512x512 maskable icon listed');

  // The 1024 icon exists too (listed in the manifest) and the maskable file is
  // a distinct, full-bleed-safe rendering of the brand mark.
  const icon1024 = readPngInfo(path.join(PUBLIC, 'icons', 'icon-1024.png'));
  assert.strictEqual(icon1024.width, 1024);
  assert.strictEqual(icon1024.height, 1024);
  assert.ok(manifest.icons.some((i) => i.sizes === '1024x1024' && i.src === 'icons/icon-1024.png'), '1024 icon listed');
  const icon512 = fs.readFileSync(path.join(PUBLIC, 'icons', 'icon-512.png'));
  const maskable512 = fs.readFileSync(path.join(PUBLIC, 'icons', 'icon-maskable-512.png'));
  assert.ok(!icon512.equals(maskable512), 'maskable icon has its own padded artwork');

  // Shortcuts are wired to app.js (?start=daily | ?start=practice).
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 2, 'shortcuts');
  assert.ok(manifest.shortcuts.some((s) => s.url === '/?start=daily'), 'daily shortcut');
  assert.ok(manifest.shortcuts.some((s) => s.url === '/?start=practice'), 'practice shortcut');

  // Icon sources + build script. The mark is vector-drawn (no <text>) and comes
  // from the VectorCraft master in assets/logo/saber-logo.vectorcraft.
  const iconSvg = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8');
  assert.ok(iconSvg.includes('<svg') && iconSvg.includes('#1b1510') && iconSvg.includes('#ff8a55') && iconSvg.includes('#d4431f') && iconSvg.includes('#fbf4e6'),
    'assets/icon.svg carries the Saber brand colours');
  assert.ok(iconSvg.includes('id="Saber_S"') && iconSvg.includes('id="Saber_slash"') && iconSvg.includes('id="Spark"'),
    'assets/icon.svg carries the VectorCraft S/slash/spark mark');
  assert.ok(!iconSvg.includes('<text'), 'logo is pure vector paths (no font-dependent text)');
  const maskableSvg = fs.readFileSync(path.join(ROOT, 'assets', 'icon-maskable.svg'), 'utf8');
  assert.ok(maskableSvg.includes('Full-bleed_tile__maskable_') && !maskableSvg.includes('rx='), 'maskable SVG is full-bleed (no rounded corners)');
  const nativeLogo = path.join(ROOT, 'assets', 'logo', 'saber-logo.vectorcraft');
  assert.ok(fs.existsSync(nativeLogo) && fs.statSync(nativeLogo).size > 5000, 'VectorCraft master source committed');
  const buildScript = fs.readFileSync(path.join(ROOT, 'scripts', 'build-icons.js'), 'utf8');
  assert.ok(buildScript.includes('rsvg-convert') && buildScript.includes('icon-maskable-512.png') && buildScript.includes('IHDR'),
    'scripts/build-icons.js renders + validates all PWA icons');
  assert.ok(buildScript.includes('favicon-16.png') && buildScript.includes('favicon-16.png') && buildScript.includes('favicon.ico') &&
    buildScript.includes('apple-touch-icon.png') && buildScript.includes('icon-maskable-192.png'),
    'build-icons covers the full favicon + icon set');

  console.log('ok PWA manifest: fields, icons (192/512/maskable 192+512/1024), shortcuts, VectorCraft SVG sources');
}

/* ---------------- favicon set + ICO container ---------------- */
function readIcoEntries(buf) {
  assert.strictEqual(buf.readUInt16LE(0), 0, 'ICO reserved');
  assert.strictEqual(buf.readUInt16LE(2), 1, 'ICO type is icon');
  const count = buf.readUInt16LE(4);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16;
    const size = buf.readUInt8(o) || 256;
    const sizeH = buf.readUInt8(o + 1) || 256;
    const bytes = buf.readUInt32LE(o + 8);
    const offset = buf.readUInt32LE(o + 12);
    entries.push({ size, sizeH, bytes, offset, sig: buf.slice(offset, offset + 8).toString('hex') });
  }
  return entries;
}

function checkFaviconSet() {
  const sizes = { 'favicon-16.png': 16, 'favicon-32.png': 32, 'favicon-48.png': 48, 'apple-touch-icon.png': 180 };
  for (const [name, size] of Object.entries(sizes)) {
    const info = readPngInfo(path.join(PUBLIC, name));
    assert.strictEqual(info.width, size, name + ' width');
    assert.strictEqual(info.height, size, name + ' height');
  }
  const ico = fs.readFileSync(path.join(PUBLIC, 'favicon.ico'));
  const entries = readIcoEntries(ico);
  assert.strictEqual(entries.length, 3, 'ICO contains 3 entries');
  assert.deepStrictEqual(entries.map((e) => e.size), [16, 32, 48], 'ICO entries are 16, 32, 48');
  for (const e of entries) {
    assert.strictEqual(e.size, e.sizeH, 'ICO entry square');
    assert.strictEqual(e.sig, PNG_SIGNATURE, 'ICO entry embeds a PNG');
    assert.ok(e.offset + e.bytes <= ico.length, 'ICO entry within file bounds');
  }
  const favSvg = fs.readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8');
  assert.ok(favSvg.includes('<title>Saber</title>') && favSvg.includes('role="img"') && favSvg.includes('viewBox="0 0 512 512"'), 'favicon.svg has accessible title/role/viewBox');
  assert.strictEqual(favSvg, fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8'), 'public/favicon.svg mirrors assets/icon.svg');
  console.log('ok favicon set: 16/32/48 ICO, SVG favicon, apple-touch-icon 180, maskable icons');
}

/* ---------------- index.html + i18n + module wiring ---------------- */
function checkHtmlAndClient() {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const manifestLinks = linkTags(html, 'manifest');
  assert.strictEqual(manifestLinks.length, 1, 'one manifest link');
  assert.strictEqual(manifestLinks[0].href, 'manifest.webmanifest');
  assert.strictEqual(metaContent(html, 'name', 'theme-color'), '#f5efe3');
  assert.strictEqual(metaContent(html, 'name', 'apple-mobile-web-app-capable'), 'yes');
  assert.strictEqual(metaContent(html, 'name', 'mobile-web-app-capable'), 'yes');
  assert.strictEqual(metaContent(html, 'name', 'apple-mobile-web-app-status-bar-style'), 'default');
  assert.ok(linkTags(html, 'apple-touch-icon').some((i) => i.sizes === '180x180' && i.href === 'apple-touch-icon.png'), 'apple touch icon');
  assert.ok(linkTags(html, 'icon').some((i) => i.type === 'image/svg+xml' && i.href === 'favicon.svg'), 'svg favicon kept');
  assert.ok(linkTags(html, 'icon').some((i) => i.type === 'image/png' && i.sizes === '32x32' && i.href === 'favicon-32.png'), 'png favicon kept');
  assert.ok(linkTags(html, 'icon').some((i) => i.type === 'image/png' && i.sizes === '16x16' && i.href === 'favicon-16.png'), '16px png favicon linked');
  assert.ok(linkTags(html, 'icon').some((i) => i.href === 'favicon.ico' && i.sizes === 'any'), 'multi-size favicon.ico linked');

  const scripts = scriptSrcs(html);
  const names = scripts.map((s) => s.split('?')[0]);
  assert.deepStrictEqual(names, ['questions.js', 'questions-legacy.js', 'schedule.js', 'logic.js', 'i18n.js', 'auth.js', 'consent.js', 'app.js', 'groups.js', 'pwa.js'], 'script order (auth.js/consent.js before app.js, groups.js after app.js, pwa.js last)');
  for (const src of scripts) assert.match(src, /\?v=\d+$/, 'cache-busted script: ' + src);
  const css = linkTags(html, 'stylesheet');
  assert.match(css[0].href, /\?v=\d+$/, 'cache-busted stylesheet');

  // pwa.js: secure-context guarded registration, install/update/offline flow.
  const pwa = fs.readFileSync(path.join(PUBLIC, 'pwa.js'), 'utf8');
  assert.ok(pwa.includes("'serviceWorker' in navigator") && pwa.includes('isSecureContext'), 'SW registration guarded for secure contexts');
  assert.ok(/if \(!\('serviceWorker' in navigator\) \|\| !isSecure\(\)\) return;/.test(pwa), 'registerServiceWorker exits when unsupported/insecure');
  assert.ok(pwa.includes("navigator.serviceWorker") || pwa.includes("sw.register('/sw.js')") || pwa.includes("register('/sw.js')"), 'registers /sw.js');
  assert.ok(pwa.includes("register('/sw.js')"), 'registers /sw.js path');
  for (const token of ['beforeinstallprompt', 'appinstalled', 'controllerchange', 'updatefound', 'SKIP_WAITING', 'pwa-ios-hint', 'display-mode: standalone', 'online', 'offline', 'saber.pwa.installDismissed', 'navigator.onLine']) {
    assert.ok(pwa.includes(token), 'pwa.js handles ' + token);
  }
  assert.ok(pwa.includes("appendChild(ui)") && pwa.includes("id = 'pwa-ui'"), 'PWA UI is appended outside #app');
  const app = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(PUBLIC, 'styles.css'), 'utf8');
  // Unobtrusive update flow: never over a run/modal, snooze on "Not now", fallback reload.
  for (const token of ['data-view', 'isBusyView', 'isModalOpen', 'saber:ui', 'saber.pwa.updateSnoozedUntil', 'UPDATE_SNOOZE_MS', 'snoozeUpdate', 'syncUpdate', 'pwaUpdateLater', 'pwaUpdating', 'updateFallbackTimer']) {
    assert.ok(pwa.includes(token), 'pwa.js update flow handles ' + token);
  }
  assert.ok(pwa.includes("v === 'play' || v === 'groups'"), 'update/install prompts stay hidden during active play/group sessions');
  assert.ok(pwa.includes("action === 'later'") && pwa.includes('snoozeUpdate()'), '"Not now" snoozes the update prompt');
  assert.ok(app.includes('saber:ui') && app.includes('data-view'), 'app.js publishes view/modal changes to the PWA UI');
  // PWA surfaces use high-contrast light tokens (WCAG AA) instead of the old dark/orange gradient.
  const pwaUpdateBlock = stylesCss.match(/\.pwa-update \{[\s\S]*?\n\}/);
  assert.ok(pwaUpdateBlock && pwaUpdateBlock[0].includes('#fffefa') && pwaUpdateBlock[0].includes('color: var(--ink)'), 'update card is light with ink text');
  assert.ok(!pwaUpdateBlock[0].includes('rgba(255, 138, 85'), 'old orange glow removed from update card');
  const primaryBlock = stylesCss.match(/\.pwa-btn-primary \{[\s\S]*?\n\}/);
  assert.ok(primaryBlock && primaryBlock[0].includes('background: #0f5c41') && primaryBlock[0].includes('color: #fffaf4'), 'update primary button uses solid deep forest green + cream');
  assert.ok(pwa.includes('querySelector(\'[data-pwa-action="update"]\')'), 'pwa.js targets the real data-pwa-action="update" button');
  function luminance(hex) {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }
  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  assert.ok(contrast('#0f5c41', '#fffaf4') >= 4.5, 'update button contrast ≥ 4.5:1');
  assert.ok(contrast('#171d19', '#fffdf9') >= 7, 'update card text contrast ≥ 7:1');
  assert.ok(contrast('#2f3832', '#fffdf9') >= 7, 'update ghost button contrast ≥ 7:1');
  assert.ok(contrast('#0b5239', '#e2f2eb') >= 4.5, 'update icon contrast ≥ 4.5:1');
  for (const key of ['pwaUpdating']) {
    assert.ok(typeof I18N.en[key] === 'string' && I18N.en[key].trim().length > 0, 'EN PWA string: ' + key);
    assert.ok(typeof I18N.es[key] === 'string' && I18N.es[key].trim().length > 0, 'ES PWA string: ' + key);
  }

  // app.js handles manifest shortcuts safely.
  assert.ok(app.includes("PARAMS.get('start')") && app.includes("searchParams.delete('start')"), 'app.js handles ?start=daily|practice once and cleans URL');

  // i18n keys exist in both EN and ES (logic.test.js also checks full parity).
  for (const key of PWA_I18N_KEYS) {
    assert.ok(typeof I18N.en[key] === 'string' && I18N.en[key].trim().length > 0, 'EN PWA string: ' + key);
    assert.ok(typeof I18N.es[key] === 'string' && I18N.es[key].trim().length > 0, 'ES PWA string: ' + key);
  }
  assert.ok(I18N.es.pwaInstallIos.includes('Compartir') && I18N.es.pwaInstallIos.includes('pantalla de inicio'), 'ES iOS install hint');
  assert.ok(I18N.en.pwaInstallIos.includes('Add to Home Screen'), 'EN iOS install hint');

  // Always-visible sign-in entry point + explicit EN/ES switch.
  assert.ok(app.includes('acct-pill sign-in'), 'topbar renders a labelled sign-in pill');
  assert.ok(!app.includes("if (!authReady || !AUTH || !AUTH.isConfigured()) return '';"), 'sign-in pill is not hidden when auth is unconfigured');
  assert.ok(app.includes('authUnavailableBody') && app.includes('authUnavailableBadge'), 'unconfigured auth modal explains availability');
  assert.ok(app.includes('auth-unavailable-note') && app.includes('aria-disabled="true"'), 'unconfigured Google button is visibly disabled');
  assert.ok(app.includes('function langSwitch()') && app.includes("opt('en', 'langEn', 'EN', 'English')") && app.includes("opt('es', 'langEs', 'ES', 'Español')"), 'language switch renders both EN and ES options');
  assert.ok(app.includes('aria-pressed=') && app.includes('data-lang="'), 'language switch exposes active state + explicit language values');
  assert.ok(stylesCss.includes('.lang-switch') && stylesCss.includes('.lang-opt.active'), 'language switch styling exists');
  for (const key of ['langEn', 'langEs', 'signInCta', 'signInAria', 'signInTitle', 'authUnavailableBody', 'authUnavailableBadge']) {
    assert.ok(typeof I18N.en[key] === 'string' && I18N.en[key].trim().length > 0, 'EN UX string: ' + key);
    assert.ok(typeof I18N.es[key] === 'string' && I18N.es[key].trim().length > 0, 'ES UX string: ' + key);
  }

  console.log('ok PWA wiring: manifest link, pwa.js script, client guards, i18n keys EN/ES, sign-in + language switch');
}

/* ---------------- service worker static checks ---------------- */
function readSw() {
  const sw = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8');
  const versionMatch = sw.match(/const SW_VERSION = '([^']+)';/);
  assert.ok(versionMatch, 'sw.js declares SW_VERSION');
  const version = versionMatch[1];
  const cacheName = 'saber-shell-' + version;
  assert.ok(sw.includes("const CACHE_NAME = 'saber-shell-' + SW_VERSION;"), 'versioned cache name');
  return { sw, version, cacheName };
}

function checkServiceWorkerStatic() {
  const { sw, version, cacheName } = readSw();
  assert.ok(cacheName.length > 'saber-shell-'.length);

  for (const type of ['install', 'activate', 'fetch', 'message']) {
    assert.ok(new RegExp("self\\.addEventListener\\('" + type + "'").test(sw), 'sw.js has ' + type + ' handler');
  }
  assert.ok(sw.includes('cache.addAll(PRECACHE)'), 'install precaches shell via cache.addAll');
  assert.ok(!/skipWaiting\(\)/.test(sw.split("self.addEventListener('install'")[1].split("self.addEventListener('activate'")[0]), 'install does not auto skipWaiting');
  assert.ok(sw.includes("data.type === 'SKIP_WAITING'") && sw.includes('self.skipWaiting()'), 'message handler supports SKIP_WAITING');
  assert.ok(sw.includes('caches.keys()') && sw.includes('caches.delete(key)'), 'activate deletes old caches');
  assert.ok(sw.includes('self.clients.claim()'), 'activate claims clients');
  assert.ok(sw.includes("request.method !== 'GET'"), 'fetch ignores non-GET');
  assert.ok(sw.includes("url.origin !== self.location.origin"), 'fetch ignores cross-origin');
  assert.ok(sw.includes("has('range')"), 'fetch ignores range requests');
  assert.ok(sw.includes("url.pathname.indexOf('/api/') === 0"), 'fetch special-cases /api/');
  assert.ok(sw.includes("url.pathname === '/api/health'"), '/api/health handled');
  assert.ok(sw.includes('{ ok: false, offline: true }'), '/api/health offline JSON fallback');
  assert.ok(sw.includes("request.mode === 'navigate'"), 'navigation requests handled');
  assert.ok(sw.includes('staleWhileRevalidate'), 'static assets use stale-while-revalidate');
  assert.ok(sw.includes("response.type !== 'opaque'"), 'opaque responses never cached');

  const precache = parsePrecache(sw);
  assert.ok(precache.length >= 12, 'precache has the app shell + fonts + icons');
  assert.strictEqual(new Set(precache).size, precache.length, 'precache list has no duplicates');
  const required = [
    '/', '/index.html', '/styles.css', '/app.js', '/groups.js', '/logic.js', '/questions.js', '/questions-legacy.js', '/schedule.js', '/i18n.js',
    '/auth.js', '/consent.js', '/pwa.js', '/manifest.webmanifest',
    '/fonts/fraunces-normal-latin.woff2', '/fonts/fraunces-normal-latin-ext.woff2',
    '/fonts/fraunces-italic-latin.woff2', '/fonts/fraunces-italic-latin-ext.woff2',
    '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-192.png', '/icons/icon-maskable-512.png',
    '/favicon.ico', '/favicon.svg', '/favicon-16.png', '/favicon-32.png', '/apple-touch-icon.png'
  ];
  for (const url of required) assert.ok(precache.includes(url), 'precache includes ' + url);
  for (const url of precache) {
    const file = publicPathForUrl(url);
    assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), 'precache URL maps to public/ file: ' + url);
  }
  const totalBytes = precache.reduce((sum, url) => sum + fs.statSync(publicPathForUrl(url)).size, 0);
  // Expanded sourced bank (3,000+ items) + frozen schedule raise the uncompressed shell;
  // gzip transfer is much smaller. Keep a hard ceiling so accidental bloat is still caught.
  assert.ok(totalBytes < 8 * 1024 * 1024, 'precache payload stays bounded (< 8 MB uncompressed, got ' + Math.round(totalBytes / 1024) + ' KB)');

  console.log('ok sw static: handlers, guards, ' + precache.length + ' precache files (' + Math.round(totalBytes / 1024) + ' KB), cache ' + cacheName + ' (' + version + ')');
}

/* ---------------- service worker behaviour (VM harness) ---------------- */
function createSwHarness(swSource) {
  const origin = 'https://saber.test';
  const stores = new Map();
  const listeners = {};
  const requests = [];
  let networkHandler = null;

  function ensureStore(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  }

  function keyFor(key) {
    return new URL(String(key), origin).href;
  }

  function cacheApi(name) {
    const store = ensureStore(name);
    return {
      addAll: async (urls) => {
        for (const url of urls) {
          const response = await rawFetch(url);
          if (!response || !response.ok) throw new Error('precache failed for ' + url);
          store.set(keyFor(url), response);
        }
      },
      put: async (key, response) => { store.set(keyFor(key), response); },
      match: async (key) => {
        const hit = store.get(keyFor(key));
        return hit ? hit.clone() : undefined;
      }
    };
  }

  const caches = {
    open: async (name) => cacheApi(name),
    keys: async () => Array.from(stores.keys()),
    delete: async (name) => stores.delete(name)
  };

  function defaultResponse(input) {
    const rawUrl = typeof input === 'string' ? input : input.url;
    const pathname = new URL(rawUrl, origin).pathname;
    let type = 'text/plain; charset=utf-8';
    if (pathname === '/' || pathname === '/index.html') type = 'text/html; charset=utf-8';
    else if (pathname.endsWith('.js')) type = 'text/javascript; charset=utf-8';
    else if (pathname.endsWith('.css')) type = 'text/css; charset=utf-8';
    else if (pathname.endsWith('.webmanifest') || pathname.endsWith('.json')) type = 'application/json; charset=utf-8';
    else if (pathname.endsWith('.png')) type = 'image/png';
    else if (pathname.endsWith('.svg')) type = 'image/svg+xml';
    else if (pathname.endsWith('.woff2')) type = 'font/woff2';
    return new Response('precache:' + pathname, { status: 200, headers: { 'Content-Type': type } });
  }

  async function rawFetch(input) {
    const url = typeof input === 'string' ? input : input.url;
    requests.push(url);
    if (networkHandler) return networkHandler(input, url);
    return defaultResponse(input);
  }

  const postedByWorker = [];
  const self = {
    location: { origin },
    clients: { claimed: 0, claim() { this.claimed += 1; return Promise.resolve(); } },
    skipped: 0,
    skipWaiting() { this.skipped += 1; return Promise.resolve(); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  };

  const sandbox = {
    self,
    caches,
    fetch: (input) => rawFetch(input),
    Response,
    URL,
    console,
    Promise,
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(swSource, sandbox, { filename: 'public/sw.js' });

  function makeRequest(pathname, opts) {
    opts = opts || {};
    const url = /^https?:\/\//.test(pathname) ? pathname : origin + pathname;
    return {
      method: opts.method || 'GET',
      url,
      mode: opts.mode || 'cors',
      destination: opts.destination || '',
      headers: { has: (name) => name.toLowerCase() === 'range' && !!opts.range }
    };
  }

  async function fireLifecycle(type) {
    let waitPromise = null;
    const event = { waitUntil(p) { waitPromise = p; } };
    for (const fn of listeners[type] || []) fn(event);
    assert.ok(waitPromise, type + ' handler called waitUntil');
    await waitPromise;
  }

  function fireMessage(data, port) {
    const event = { data, ports: port ? [port] : [] };
    for (const fn of listeners.message || []) fn(event);
  }

  function fireFetch(pathname, opts) {
    const request = makeRequest(pathname, opts);
    let responsePromise = null;
    const waits = [];
    const event = {
      request,
      respondWith(p) { responsePromise = p; },
      waitUntil(p) { waits.push(p); }
    };
    for (const fn of listeners.fetch || []) fn(event);
    return { request, responsePromise, waits };
  }

  return {
    origin,
    stores,
    requests,
    self,
    caches,
    setNetwork(handler) { networkHandler = handler; },
    store(name) { return stores.get(name); },
    fireLifecycle,
    fireMessage,
    fireFetch,
    keyFor,
    defaultResponse,
    listeners
  };
}

async function checkServiceWorkerBehaviour() {
  const { sw, version, cacheName } = readSw();
  const harness = createSwHarness(sw);

  // Old cache from a previous SW version should be removed on activate.
  harness.stores.set('saber-shell-v0', new Map([[harness.keyFor('/old.js'), harness.defaultResponse('/old.js')]]));

  // install: precaches every URL, no automatic skipWaiting.
  await harness.fireLifecycle('install');
  assert.strictEqual(harness.self.skipped, 0, 'install does not skipWaiting automatically');
  const installed = harness.store(cacheName);
  assert.ok(installed, 'install opened ' + cacheName);
  for (const url of parsePrecache(sw)) {
    assert.ok(installed.has(harness.keyFor(url)), 'precached ' + url);
  }

  // message: SKIP_WAITING + GET_VERSION.
  harness.fireMessage({ type: 'SKIP_WAITING' });
  assert.strictEqual(harness.self.skipped, 1, 'SKIP_WAITING message activates new worker');
  let versionReply = null;
  harness.fireMessage({ type: 'GET_VERSION' }, { postMessage(msg) { versionReply = msg; } });
  assert.strictEqual(versionReply.version, version);
  assert.strictEqual(versionReply.cache, cacheName);

  // activate: old cache deleted, clients claimed.
  await harness.fireLifecycle('activate');
  assert.deepStrictEqual(Array.from(harness.stores.keys()), [cacheName], 'old caches removed');
  assert.strictEqual(harness.self.clients.claimed, 1, 'clients.claim() called');

  // fetch: non-GET, cross-origin, range and other /api/* are not intercepted.
  let f = harness.fireFetch('/api/health', { method: 'POST' });
  assert.strictEqual(f.responsePromise, null, 'POST not intercepted');
  f = harness.fireFetch('https://cdn.example/app.js', { destination: 'script' });
  assert.strictEqual(f.responsePromise, null, 'cross-origin not intercepted');
  f = harness.fireFetch('/styles.css', { destination: 'style', range: true });
  assert.strictEqual(f.responsePromise, null, 'range request not intercepted');
  f = harness.fireFetch('/api/groups');
  assert.strictEqual(f.responsePromise, null, 'other API is network-only');
  f = harness.fireFetch('/sw.js', { destination: 'script' });
  assert.strictEqual(f.responsePromise, null, 'sw.js itself is not intercepted');

  // navigation online: network-first returns fresh HTML and refreshes /index.html.
  const freshHtml = '<!doctype html><html><body>fresh deploy</body></html>';
  harness.setNetwork(async (input) => new Response(freshHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  f = harness.fireFetch('/?source=pwa', { mode: 'navigate' });
  let res = await f.responsePromise;
  assert.strictEqual(res.status, 200);
  assert.strictEqual(await res.text(), freshHtml, 'online navigation uses network response');
  const cachedIndex = await (await harness.caches.open(cacheName)).match('/index.html');
  assert.strictEqual(await cachedIndex.text(), freshHtml, 'successful navigation refreshes cached index.html');

  // navigation offline: falls back to cached /index.html (also for ?lang=es).
  harness.setNetwork(async () => { throw new Error('offline'); });
  f = harness.fireFetch('/?lang=es', { mode: 'navigate' });
  res = await f.responsePromise;
  assert.strictEqual(res.status, 200);
  assert.ok((await res.text()).includes('fresh deploy'), 'offline ?lang=es navigation falls back to cached index.html');

  // /api/health offline: JSON fallback { ok:false, offline:true }.
  f = harness.fireFetch('/api/health');
  res = await f.responsePromise;
  assert.strictEqual(res.status, 503);
  assert.ok((res.headers.get('content-type') || '').includes('application/json'));
  assert.deepStrictEqual(await res.json(), { ok: false, offline: true });

  // static assets: cached shell served offline, query string ignored (?v=).
  f = harness.fireFetch('/styles.css?v=99', { destination: 'style' });
  res = await f.responsePromise;
  assert.strictEqual(res.status, 200);
  assert.strictEqual(await res.text(), 'precache:/styles.css', 'cache hit ignores ?v= query');
  await Promise.all(f.waits);

  // static assets: cache miss fetches and stores under query-less key; cached
  // assets are served immediately and revalidated in the background.
  harness.setNetwork(async (input) => {
    const u = new URL(typeof input === 'string' ? input : input.url);
    return new Response('network:' + u.pathname, { status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
  });
  f = harness.fireFetch('/icons/icon-1024.png', { destination: 'image' });
  res = await f.responsePromise;
  assert.strictEqual(await res.text(), 'network:/icons/icon-1024.png', 'cache miss hits network');
  assert.ok(harness.store(cacheName).has(harness.keyFor('/icons/icon-1024.png')), 'cache miss stored');

  f = harness.fireFetch('/app.js?v=12', { destination: 'script' });
  res = await f.responsePromise;
  assert.strictEqual(await res.text(), 'precache:/app.js', 'cached asset served first (stale)');
  await Promise.all(f.waits);
  const revalidated = await (await harness.caches.open(cacheName)).match('/app.js');
  assert.strictEqual(await revalidated.text(), 'network:/app.js', 'background revalidation updates cache');

  // Cross-origin opaque responses are never cached.
  const before = harness.requests.length;
  f = harness.fireFetch('https://fonts.example/x.woff2', { destination: 'font' });
  assert.strictEqual(f.responsePromise, null);
  assert.strictEqual(harness.requests.length, before, 'cross-origin fetch untouched');

  console.log('ok sw behaviour: precache, activate cleanup, nav fallback, api fallback, SWR, guards');
}

/* ---------------- server headers/routes ---------------- */
async function checkServer() {
  await withServer(async (base) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8'));

    let r = await fetch(base + '/manifest.webmanifest');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').startsWith('application/manifest+json'), 'manifest MIME: ' + r.headers.get('content-type'));
    assert.strictEqual(r.headers.get('cache-control'), 'no-cache');
    assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
    assert.deepStrictEqual(await r.json(), manifest);

    r = await fetch(base + '/manifest.webmanifest', { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(await r.text(), '');
    assert.strictEqual(Number(r.headers.get('content-length')), fs.statSync(path.join(PUBLIC, 'manifest.webmanifest')).size);

    r = await fetch(base + '/manifest.webmanifest', { method: 'POST' });
    assert.strictEqual(r.status, 405, 'manifest rejects POST');

    r = await fetch(base + '/sw.js');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('javascript'), 'sw.js JS MIME: ' + r.headers.get('content-type'));
    assert.strictEqual(r.headers.get('cache-control'), 'no-cache');
    assert.strictEqual(r.headers.get('service-worker-allowed'), '/');
    assert.strictEqual(await r.text(), fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8'));

    r = await fetch(base + '/pwa.js');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('javascript'));
    assert.strictEqual(r.headers.get('cache-control'), 'no-cache');
    assert.ok((await r.text()).includes('SKIP_WAITING'));

    for (const [asset, w, h] of [
      ['/icons/icon-192.png', 192, 192],
      ['/icons/icon-512.png', 512, 512],
      ['/icons/icon-maskable-192.png', 192, 192],
      ['/icons/icon-maskable-512.png', 512, 512],
      ['/icons/icon-1024.png', 1024, 1024],
      ['/favicon-16.png', 16, 16],
      ['/favicon-32.png', 32, 32],
      ['/favicon-48.png', 48, 48],
      ['/apple-touch-icon.png', 180, 180]
    ]) {
      r = await fetch(base + asset);
      assert.strictEqual(r.status, 200, asset + ' served');
      assert.strictEqual(r.headers.get('content-type'), 'image/png', asset + ' MIME');
      const cache = r.headers.get('cache-control') || '';
      assert.ok(/max-age=(\d+)/.test(cache) && Number(cache.match(/max-age=(\d+)/)[1]) >= 86400, asset + ' has long cache: ' + cache);
      const buf = Buffer.from(await r.arrayBuffer());
      assert.strictEqual(buf.slice(0, 8).toString('hex'), PNG_SIGNATURE);
      assert.strictEqual(buf.readUInt32BE(16), w);
      assert.strictEqual(buf.readUInt32BE(20), h);
    }

    r = await fetch(base + '/fonts/fraunces-normal-latin.woff2');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('content-type'), 'font/woff2');
    const fontCache = r.headers.get('cache-control') || '';
    assert.ok(/max-age=(\d+)/.test(fontCache) && Number(fontCache.match(/max-age=(\d+)/)[1]) >= 86400, 'font long cache: ' + fontCache);
    await r.arrayBuffer();

    // Rendered pages (?lang=es too) keep the manifest link + pwa.js.
    for (const page of ['/?lang=es', '/?lang=en', '/index.html']) {
      r = await fetch(base + page);
      assert.strictEqual(r.status, 200);
      const html = await r.text();
      assert.ok(html.includes('rel="manifest" href="manifest.webmanifest"'), page + ' has manifest link');
      assert.ok(/<script src="pwa\.js\?v=\d+"><\/script>/.test(html), page + ' loads pwa.js');
      assert.strictEqual(metaContent(html, 'name', 'theme-color'), '#f5efe3');
    }
  });

  console.log('ok server PWA: manifest + sw MIME/cache headers, icons/fonts long cache, pages keep manifest+pwa.js');
}

async function main() {
  checkManifestAndIcons();
  checkFaviconSet();
  checkHtmlAndClient();
  checkServiceWorkerStatic();
  await checkServiceWorkerBehaviour();
  await checkServer();
  console.log('PWA-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
