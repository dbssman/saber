#!/usr/bin/env node
/* Saber — zero-dependency live smoke test (Node 18+ built-in fetch).
   Usage: node scripts/smoke.js <baseUrl>
          npm run smoke -- https://saber.up.railway.app

   Verifies a running deployment: health, home SEO/PWA wiring, robots, sitemap,
   manifest, service worker, share image, public config, gzip and security
   headers. Prints one line per check and exits 1 if any check fails. */
'use strict';

const assert = require('assert');

function normalizeBaseUrl(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) throw new Error('missing base URL (usage: node scripts/smoke.js <baseUrl>)');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (err) {
    throw new Error('invalid base URL: ' + raw);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('base URL must be http(s): ' + raw);
  }
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return parsed.origin + pathname;
}

function headerIncludes(value, needle) {
  return String(value || '').toLowerCase().includes(String(needle).toLowerCase());
}

async function runSmoke(baseUrl, options) {
  const opts = options || {};
  const base = normalizeBaseUrl(baseUrl);
  const fetchImpl = opts.fetchImpl || ((url, init) => fetch(url, init));
  const log = typeof opts.log === 'function' ? opts.log : (line) => console.log(line);

  const checks = [];
  async function check(name, fn) {
    try {
      const detail = await fn();
      checks.push({ name, ok: true, detail: detail || '' });
      log('ok   ' + name + (detail ? ' — ' + detail : ''));
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      checks.push({ name, ok: false, detail: message });
      log('FAIL ' + name + ' — ' + message);
    }
  }

  await check('GET /api/health', async () => {
    const res = await fetchImpl(base + '/api/health', { headers: { Accept: 'application/json' } });
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'application/json'), 'JSON content-type');
    assert.ok(headerIncludes(res.headers.get('cache-control'), 'no-store'), 'no-store cache');
    const body = await res.json();
    assert.strictEqual(body.ok, true, 'ok:true');
    assert.strictEqual(body.app, 'saber', 'app:saber');
    assert.ok(typeof body.version === 'string' && body.version.length > 0, 'version string');
    assert.strictEqual(typeof body.now, 'number', 'now number');
    assert.ok(typeof body.uptime === 'number' && body.uptime >= 0, 'uptime seconds');
    assert.ok(body.features && typeof body.features.auth === 'boolean' && typeof body.features.suggestions === 'boolean', 'features booleans');
    return 'v' + body.version + ' auth=' + body.features.auth + ' uptime=' + body.uptime + 's';
  });

  await check('GET / (SEO + PWA shell)', async () => {
    const res = await fetchImpl(base + '/');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'text/html'), 'HTML content-type');
    const html = await res.text();
    assert.ok(/^\s*<!doctype html>/i.test(html), 'doctype present');
    assert.ok(/<meta\b[^>]*\bname="description"[^>]*\bcontent="[^"]+"/i.test(html), 'meta description present');
    assert.ok(/<link\b[^>]*\brel="canonical"[^>]*\bhref="[^"]+"/i.test(html), 'canonical link present');
    const ldMatch = html.match(/<script\b[^>]*\btype="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
    assert.ok(ldMatch, 'JSON-LD script present');
    const ld = JSON.parse(ldMatch[1]);
    assert.ok(ld && ld['@context'], 'JSON-LD parses with @context');
    assert.ok(/<link\b[^>]*\brel="manifest"[^>]*\bhref="[^"]*manifest\.webmanifest"/i.test(html), 'manifest link present');
    assert.ok(/<script\b[^>]*\bsrc="[^"]*pwa\.js(?:\?[^"]*)?"/i.test(html), 'pwa.js script tag present');
    const pwaRes = await fetchImpl(base + '/pwa.js');
    assert.strictEqual(pwaRes.status, 200, '/pwa.js status ' + pwaRes.status);
    const pwa = await pwaRes.text();
    assert.ok(pwa.includes('serviceWorker') && pwa.includes("register('/sw.js')"), 'service worker registration present');
    return html.length + ' bytes';
  });

  await check('GET /robots.txt', async () => {
    const res = await fetchImpl(base + '/robots.txt');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'text/plain'), 'text/plain content-type');
    const text = await res.text();
    assert.ok(text.includes('User-agent: *'), 'User-agent rule present');
    assert.ok(text.includes('Sitemap: ' + base + '/sitemap.xml'), 'absolute sitemap URL for base URL');
    return 'sitemap ' + base + '/sitemap.xml';
  });

  await check('GET /sitemap.xml', async () => {
    const res = await fetchImpl(base + '/sitemap.xml');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'xml'), 'XML content-type');
    const xml = await res.text();
    assert.ok(xml.includes('<loc>' + base + '/</loc>'), 'EN URL present');
    assert.ok(xml.includes('<loc>' + base + '/?lang=es</loc>'), 'ES URL present');
    for (const p of ['/legal', '/es/aviso-legal', '/privacy', '/es/privacidad', '/cookies', '/es/cookies', '/terms', '/es/terminos', '/delete-account', '/es/eliminar-cuenta', '/contact', '/es/contacto']) {
      assert.ok(xml.includes('<loc>' + base + p + '</loc>'), 'legal URL present: ' + p);
    }
    return 'EN + ES home + legal URLs';
  });

  await check('GET legal pages (EN + ES)', async () => {
    const pages = [
      ['/legal', 'en'], ['/es/aviso-legal', 'es'],
      ['/privacy', 'en'], ['/es/privacidad', 'es'],
      ['/cookies', 'en'], ['/es/cookies', 'es'],
      ['/terms', 'en'], ['/es/terminos', 'es'],
      ['/delete-account', 'en'], ['/es/eliminar-cuenta', 'es'],
      ['/contact', 'en'], ['/es/contacto', 'es']
    ];
    for (const [pathname, lang] of pages) {
      const res = await fetchImpl(base + pathname);
      assert.strictEqual(res.status, 200, pathname + ' status ' + res.status);
      assert.ok(headerIncludes(res.headers.get('content-type'), 'text/html'), pathname + ' HTML content-type');
      const html = await res.text();
      assert.ok(html.includes('<html lang="' + lang + '">'), pathname + ' html lang ' + lang);
      assert.ok(/<link\b[^>]*\brel="canonical"[^>]*\bhref="[^"]+"/i.test(html), pathname + ' canonical');
      assert.ok(/<h1>[^<]+<\/h1>/.test(html), pathname + ' heading');
      assert.ok(!/<script\b[^>]*\bsrc="https?:/i.test(html), pathname + ' no third-party scripts');
    }
    return pages.length + ' bilingual legal pages';
  });

  await check('GET /manifest.webmanifest', async () => {
    const res = await fetchImpl(base + '/manifest.webmanifest');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'application/manifest+json'), 'manifest content-type');
    const manifest = await res.json();
    assert.ok(manifest && typeof manifest.name === 'string' && manifest.name.length > 0, 'manifest name');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'manifest icons');
    for (const icon of manifest.icons) {
      assert.ok(icon && typeof icon.src === 'string' && icon.src.length > 0, 'icon src');
      assert.ok(typeof icon.sizes === 'string' && icon.sizes.length > 0, 'icon sizes');
    }
    return manifest.icons.length + ' icons';
  });

  await check('GET /schedule.json (frozen daily manifest)', async () => {
    const res = await fetchImpl(base + '/schedule.json');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'application/json'), 'JSON content-type');
    const manifest = await res.json();
    assert.strictEqual(manifest.version, 1, 'schedule version 1');
    assert.ok(Array.isArray(manifest.presets) && manifest.presets.length >= 4, 'presets present');
    assert.ok(manifest.days && typeof manifest.days === 'object' && Object.keys(manifest.days).length >= 28, '30+ days queued');
    assert.ok(Number.isInteger(manifest.cooldownDays) && manifest.cooldownDays >= 14, 'cooldownDays >= 14');
    assert.ok(Number.isInteger(manifest.bufferTargetDays) && manifest.bufferTargetDays >= 28, 'buffer target >= 28 days');
    assert.ok(manifest.futureDaysQueued >= manifest.bufferTargetDays, 'buffer target met');
    assert.strictEqual(manifest.meetsBufferTarget, true, 'meetsBufferTarget true');
    const firstDay = Object.keys(manifest.days).sort()[0];
    const firstPreset = manifest.presets[0];
    const slots = manifest.days[firstDay] && manifest.days[firstDay][firstPreset] && manifest.days[firstDay][firstPreset].all;
    assert.ok(Array.isArray(slots) && slots.length === 8, '8 frozen slots on first day');
    return manifest.horizonDays + ' days, ' + manifest.futureDaysQueued + '/' + manifest.bufferTargetDays + ' buffer, cooldown ' + manifest.cooldownDays + 'd';
  });

  await check('GET /logic.js (simulated crowd)', async () => {
    const res = await fetchImpl(base + '/logic.js');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'javascript'), 'JS content-type');
    const js = await res.text();
    assert.ok(js.includes('resolveCrowd') && js.includes('CROWD_LIVE_MIN_PLAYERS'), 'live crowd threshold seam present');
    assert.ok(js.includes('CROWD_SIM_TARGET_PLAYERS') && js.includes('CROWD_PROFILES'), 'simulated crowd daily profile present');
    return '~1,000/day simulated crowd + live threshold seam';
  });

  await check('GET /sw.js', async () => {
    const res = await fetchImpl(base + '/sw.js');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'javascript'), 'JS content-type');
    assert.ok(headerIncludes(res.headers.get('cache-control'), 'no-cache'), 'no-cache header');
    const sw = await res.text();
    assert.ok(sw.includes('CACHE_NAME') && sw.includes("addEventListener('fetch'"), 'service worker handlers');
    return 'no-cache';
  });

  await check('GET /og-image.png', async () => {
    const res = await fetchImpl(base + '/og-image.png');
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'image/png'), 'image/png content-type');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.length > 24, 'PNG non-trivial');
    assert.strictEqual(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.strictEqual(width, 1200, 'width 1200');
    assert.strictEqual(height, 630, 'height 630');
    return width + 'x' + height + ', ' + buf.length + ' bytes';
  });

  await check('GET /api/config', async () => {
    const res = await fetchImpl(base + '/api/config', { headers: { Accept: 'application/json' } });
    assert.strictEqual(res.status, 200, 'status ' + res.status);
    assert.ok(headerIncludes(res.headers.get('content-type'), 'application/json'), 'JSON content-type');
    assert.ok(headerIncludes(res.headers.get('cache-control'), 'no-store'), 'no-store cache');
    const raw = await res.text();
    assert.ok(!/service[_-]?role|sb_secret_/i.test(raw), 'no service-role/secret fields');
    const body = JSON.parse(raw);
    assert.strictEqual(body.ok, true, 'ok:true');
    assert.strictEqual(typeof body.authEnabled, 'boolean', 'authEnabled boolean');
    assert.strictEqual(body.provider, 'google', 'provider google');
    for (const key of Object.keys(body)) {
      assert.ok(!/service|secret/i.test(key), 'no service/secret config key: ' + key);
    }
    return 'authEnabled=' + body.authEnabled;
  });

  await check('gzip compression', async () => {
    const identity = await fetchImpl(base + '/', { headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(identity.status, 200, 'identity status ' + identity.status);
    assert.ok(!identity.headers.get('content-encoding'), 'identity response not encoded');
    const expected = await identity.text();
    const gz = await fetchImpl(base + '/', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(gz.status, 200, 'gzip status ' + gz.status);
    assert.strictEqual(String(gz.headers.get('content-encoding') || '').toLowerCase(), 'gzip', 'content-encoding gzip');
    assert.ok(headerIncludes(gz.headers.get('vary'), 'accept-encoding'), 'Vary: Accept-Encoding');
    const decoded = await gz.text();
    assert.ok(decoded.length > 1024, 'decoded HTML non-trivial');
    assert.strictEqual(decoded, expected, 'gzip content decodes to identity HTML');
    return 'Vary + gzip, ' + String(gz.headers.get('content-length') || '?') + ' compressed bytes';
  });

  await check('security headers', async () => {
    for (const pathname of ['/', '/api/health']) {
      const res = await fetchImpl(base + pathname);
      assert.strictEqual(res.status, 200, pathname + ' status ' + res.status);
      const csp = res.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("default-src 'self'"), pathname + ' CSP default-src');
      assert.ok(csp.includes("frame-ancestors 'none'"), pathname + ' CSP frame-ancestors');
      assert.ok(csp.includes("object-src 'none'"), pathname + ' CSP object-src');
      assert.ok(csp.includes("base-uri 'self'"), pathname + ' CSP base-uri');
      assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff', pathname + ' nosniff');
      assert.strictEqual(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', pathname + ' referrer-policy');
      const permissions = res.headers.get('permissions-policy') || '';
      for (const feature of ['camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()']) {
        assert.ok(permissions.includes(feature), pathname + ' permissions-policy ' + feature);
      }
      const frameDeny = String(res.headers.get('x-frame-options') || '').toUpperCase() === 'DENY';
      assert.ok(frameDeny || csp.includes("frame-ancestors 'none'"), pathname + ' frame protection');
      assert.ok(!res.headers.get('x-powered-by'), pathname + ' no x-powered-by');
      if (base.startsWith('https://')) {
        assert.ok(/max-age=\d+/.test(res.headers.get('strict-transport-security') || ''), pathname + ' HSTS on https');
      }
    }
    return 'CSP, nosniff, referrer, permissions, frame protection';
  });

  const failed = checks.filter((c) => !c.ok).length;
  return {
    ok: failed === 0,
    baseUrl: base,
    checks,
    passed: checks.length - failed,
    failed
  };
}

if (require.main === module) {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: node scripts/smoke.js <baseUrl>');
    process.exit(1);
  }
  runSmoke(arg).then((result) => {
    if (result.ok) {
      console.log('SMOKE-OK ' + result.baseUrl + ' (' + result.passed + ' checks)');
      process.exit(0);
    }
    console.log('SMOKE-FAILED ' + result.baseUrl + ' (' + result.failed + ' of ' + result.checks.length + ' checks failed)');
    process.exit(1);
  }).catch((err) => {
    console.error('smoke: ' + (err && err.message ? err.message : err));
    process.exit(1);
  });
}

module.exports = { runSmoke, normalizeBaseUrl };
