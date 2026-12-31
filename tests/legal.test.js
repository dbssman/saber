/* Node tests for legal pages, operator placeholders, cookie/storage inventory
   and the consent manager (launch path + future analytics/ads path).
   Run: node tests/legal.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createSaberServer } = require(path.join(__dirname, '..', 'src', 'server.js'));
const { loadConfig, getConsentConfig } = require(path.join(__dirname, '..', 'src', 'config.js'));
const legal = require(path.join(__dirname, '..', 'src', 'legal.js'));
const seo = require(path.join(__dirname, '..', 'src', 'seo.js'));
const consent = require(path.join(__dirname, '..', 'public', 'consent.js'));
const I18N = require(path.join(__dirname, '..', 'public', 'i18n.js'));
const pkg = require(path.join(__dirname, '..', 'package.json'));

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const SITE = 'https://saber.example';
const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };

async function withServer(options, fn) {
  const created = createSaberServer(Object.assign({ logger: silentLogger }, options || {}));
  await new Promise((resolve) => created.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + created.server.address().port;
  try {
    return await fn(base, created);
  } finally {
    await new Promise((resolve) => created.server.close(resolve));
  }
}

function extractJsonLd(html) {
  const m = html.match(/<script\b[^>]*\btype="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(m, 'JSON-LD block present');
  return JSON.parse(m[1]);
}

function metaContent(html, attr, key) {
  const re = new RegExp('<meta\\b[^>]*\\b' + attr + '="' + String(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>');
  const m = html.match(re);
  if (!m) return null;
  const c = m[0].match(/\bcontent="([^"]*)"/);
  return c ? c[1] : null;
}

function linkHref(html, rel, hreflang) {
  const re = /<link\b[^>]*>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const relM = tag.match(/\brel="([^"]*)"/);
    if (!relM || relM[1] !== rel) continue;
    if (hreflang && !new RegExp('\\bhreflang="' + hreflang + '"').test(tag)) continue;
    const href = tag.match(/\bhref="([^"]*)"/);
    if (href) return href[1];
  }
  return null;
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function testConfigAndConsentFlags() {
  const dev = loadConfig({});
  assert.strictEqual(dev.legalOperatorName, '');
  assert.strictEqual(dev.analyticsEnabled, false);
  assert.strictEqual(dev.adsEnabled, false);
  assert.deepStrictEqual(getConsentConfig(dev), { version: '1.0', analytics: false, ads: false });

  const configured = loadConfig({
    LEGAL_OPERATOR_NAME: '  Acme Saber SL  ',
    LEGAL_OPERATOR_NIF: 'B12345678',
    LEGAL_OPERATOR_ADDRESS: 'Calle Mayor 1, 28001 Madrid',
    LEGAL_CONTACT_EMAIL: 'hola@saber.example',
    LEGAL_PRIVACY_EMAIL: 'privacy@saber.example',
    LEGAL_SECURITY_EMAIL: 'security@saber.example',
    LEGAL_DPO_NAME: 'Ada Lovelace',
    LEGAL_DPO_EMAIL: 'dpo@saber.example',
    ANALYTICS_ENABLED: 'true',
    ADS_ENABLED: '1'
  });
  assert.strictEqual(configured.legalOperatorName, 'Acme Saber SL');
  assert.strictEqual(configured.legalOperatorAddress, 'Calle Mayor 1, 28001 Madrid');
  assert.strictEqual(configured.legalContactEmail, 'hola@saber.example');
  assert.deepStrictEqual(getConsentConfig(configured), { version: '1.0', analytics: true, ads: true });
  assert.strictEqual(loadConfig({ ANALYTICS_ENABLED: 'false', ADS_ENABLED: '0' }).analyticsEnabled, false);

  const ops = legal.getOperatorConfig(dev);
  assert.deepStrictEqual(ops.operatorName, { value: '', placeholder: true, env: 'LEGAL_OPERATOR_NAME' });
  assert.strictEqual(legal.PAGE_DEFINITIONS.length, 6);
  console.log('ok config: legal operator env + consent flags off by default');
}

async function testRoutesAndSeo() {
  await withServer({ env: { NODE_ENV: 'test', SITE_URL: SITE } }, async (base) => {
    for (const page of legal.PAGE_DEFINITIONS) {
      for (const lang of ['en', 'es']) {
        const pathname = page.paths[lang];
        const res = await fetch(base + pathname);
        assert.strictEqual(res.status, 200, pathname + ' status');
        assert.ok(res.headers.get('content-type').startsWith('text/html'), pathname + ' html');
        assert.strictEqual(res.headers.get('cache-control'), 'no-cache', pathname + ' revalidates');
        assert.strictEqual(res.headers.get('content-language'), lang, pathname + ' content-language');
        const html = await res.text();
        assert.ok(/^\s*<!doctype html>/i.test(html), pathname + ' doctype');
        assert.ok(html.includes('<html lang="' + lang + '">'), pathname + ' html lang');
        assert.ok(html.includes('<title>' + legal.escapeHtml(page.titles[lang]) + '</title>'), pathname + ' title');
        assert.strictEqual(decodeHtml(metaContent(html, 'name', 'description')), page.descriptions[lang], pathname + ' description');
        assert.strictEqual(metaContent(html, 'name', 'robots'), 'index,follow');
        assert.strictEqual(metaContent(html, 'name', 'theme-color'), '#f5efe3');
        assert.strictEqual(linkHref(html, 'canonical'), SITE + pathname, pathname + ' self canonical');
        assert.strictEqual(linkHref(html, 'alternate', 'en'), SITE + page.paths.en, pathname + ' hreflang en');
        assert.strictEqual(linkHref(html, 'alternate', 'es'), SITE + page.paths.es, pathname + ' hreflang es');
        assert.strictEqual(linkHref(html, 'alternate', 'x-default'), SITE + page.paths.en, pathname + ' hreflang x-default');
        assert.strictEqual(metaContent(html, 'property', 'og:url'), SITE + pathname);
        assert.strictEqual(metaContent(html, 'property', 'og:title'), legal.escapeHtml(page.titles[lang]));
        assert.strictEqual(metaContent(html, 'property', 'og:image'), SITE + '/og-image.png');
        assert.strictEqual(metaContent(html, 'property', 'og:locale'), lang === 'es' ? 'es_ES' : 'en_US');
        assert.strictEqual(metaContent(html, 'name', 'twitter:card'), 'summary');
        assert.ok(html.includes('/legal.css?v=10'), pathname + ' legal stylesheet');
        assert.ok(!html.includes(seo.PLACEHOLDER_SITE_URL), pathname + ' uses runtime site URL');
        const ld = extractJsonLd(html);
        assert.strictEqual(ld['@type'], 'WebPage');
        assert.strictEqual(ld.url, SITE + pathname);
        assert.strictEqual(ld.inLanguage, lang === 'es' ? 'es-ES' : 'en');
        assert.strictEqual(ld.name, page.titles[lang]);
        assert.strictEqual(ld.dateModified, legal.LEGAL_LAST_UPDATED);
        // Every legal page links to all sibling pages in its language + back to game.
        for (const other of legal.PAGE_DEFINITIONS) {
          assert.ok(html.includes('href="' + other.paths[lang] + '"'), pathname + ' footer link ' + other.paths[lang]);
        }
        assert.ok(html.includes('href="' + (lang === 'es' ? '/?lang=es' : '/') + '"'), pathname + ' back to game');
        assert.ok(html.includes('aria-current="page"'), pathname + ' current footer item');
        assert.ok(!/<script\b[^>]*\bsrc=/i.test(html), pathname + ' no external/app scripts needed');
        assert.ok(!/google-analytics|googletagmanager|adsbygoogle|facebook\.net/i.test(html), pathname + ' no trackers');

        // HEAD + trailing slash + method guard.
        const head = await fetch(base + pathname, { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } });
        assert.strictEqual(head.status, 200);
        assert.strictEqual(await head.text(), '');
        assert.strictEqual(Number(head.headers.get('content-length')), Buffer.byteLength(html));
        const slash = await fetch(base + pathname + '/');
        assert.strictEqual(slash.status, 200, pathname + '/ works');
        assert.ok((await slash.text()).includes('<link rel="canonical" href="' + SITE + pathname + '">'));
        const post = await fetch(base + pathname, { method: 'POST' });
        assert.strictEqual(post.status, 405);
        assert.strictEqual(post.headers.get('allow'), 'GET, HEAD');
        await post.text();
      }
    }

    // Unknown routes stay 404.
    const missing = await fetch(base + '/privacy-policy-nope');
    assert.strictEqual(missing.status, 404);
    await missing.text();

    // Static CSS is served and cache-busted; legal pages also carry security headers.
    const css = await fetch(base + '/legal.css');
    assert.strictEqual(css.status, 200);
    assert.ok(css.headers.get('content-type').startsWith('text/css'));
    const cssText = await css.text();
    assert.ok(cssText.includes('.legal-hero') && cssText.includes('--accent: #0f6b4a'));
    const page = await fetch(base + '/privacy');
    assert.ok((page.headers.get('content-security-policy') || '').includes("default-src 'self'"));
    await page.text();

    // Sitemap + robots include all legal URLs.
    const sitemap = await (await fetch(base + '/sitemap.xml')).text();
    const robots = await (await fetch(base + '/robots.txt')).text();
    for (const p of legal.PAGE_DEFINITIONS) {
      for (const lang of ['en', 'es']) {
        assert.ok(sitemap.includes('<loc>' + SITE + p.paths[lang] + '</loc>'), 'sitemap ' + p.paths[lang]);
      }
      assert.ok(robots.includes('Allow: ' + p.paths.en), 'robots ' + p.paths.en);
      assert.ok(robots.includes('Allow: ' + p.paths.es), 'robots ' + p.paths.es);
    }

    // Public config exposes consent flags (both off => no banner needed).
    const cfg = await (await fetch(base + '/api/config')).json();
    assert.deepStrictEqual(cfg.consent, { version: '1.0', analytics: false, ads: false });
  });

  // Enabling flags in env flips /api/config consent and health still works.
  await withServer({ env: { NODE_ENV: 'test', ANALYTICS_ENABLED: 'true' } }, async (base) => {
    const cfg = await (await fetch(base + '/api/config')).json();
    assert.deepStrictEqual(cfg.consent, { version: '1.0', analytics: true, ads: false });
  });
  console.log('ok legal routes: 12 bilingual pages, SEO metadata, hreflang, HEAD/405, sitemap/robots, config');
}

async function testPlaceholdersAndOperatorConfig() {
  await withServer({ env: { NODE_ENV: 'test', SITE_URL: SITE } }, async (base) => {
    for (const [pathname, envs] of [
      ['/legal', ['LEGAL_OPERATOR_NAME', 'LEGAL_OPERATOR_NIF', 'LEGAL_OPERATOR_ADDRESS', 'LEGAL_CONTACT_EMAIL', 'LEGAL_PRIVACY_EMAIL']],
      ['/es/aviso-legal', ['LEGAL_OPERATOR_NAME', 'LEGAL_OPERATOR_NIF', 'LEGAL_OPERATOR_ADDRESS', 'LEGAL_CONTACT_EMAIL']],
      ['/privacy', ['LEGAL_OPERATOR_NAME', 'LEGAL_PRIVACY_EMAIL']],
      ['/es/privacidad', ['LEGAL_OPERATOR_NAME', 'LEGAL_PRIVACY_EMAIL']],
      ['/delete-account', ['LEGAL_OPERATOR_NAME', 'LEGAL_PRIVACY_EMAIL']],
      ['/contact', ['LEGAL_OPERATOR_NAME', 'LEGAL_CONTACT_EMAIL', 'LEGAL_SECURITY_EMAIL']]
    ]) {
      const html = await (await fetch(base + pathname)).text();
      assert.ok(html.includes('class="legal-placeholder"'), pathname + ' has marked placeholders');
      for (const env of envs) {
        assert.ok(html.includes('data-env="' + env + '"'), pathname + ' names placeholder env ' + env);
        assert.ok(html.includes('set ' + env) || html.includes('configura ' + env), pathname + ' shows env hint ' + env);
      }
    }
    const esLegal = await (await fetch(base + '/es/aviso-legal')).text();
    assert.ok(esLegal.includes('[PENDIENTE: nombre legal del operador — configura LEGAL_OPERATOR_NAME]'), 'Spanish placeholder wording');
    const privacy = await (await fetch(base + '/privacy')).text();
    assert.ok(privacy.includes('No Data Protection Officer has been appointed'), 'DPO absent disclosed by default');
  });

  const env = {
    NODE_ENV: 'test',
    SITE_URL: SITE,
    LEGAL_OPERATOR_NAME: 'Acme <Saber> & Co SL',
    LEGAL_OPERATOR_NIF: 'B-12345678',
    LEGAL_OPERATOR_ADDRESS: 'Calle Mayor 1, 28001 Madrid, Spain',
    LEGAL_CONTACT_EMAIL: 'hola@saber.example',
    LEGAL_DPO_NAME: 'Ada Lovelace',
    LEGAL_DPO_EMAIL: 'dpo@saber.example'
  };
  await withServer({ env }, async (base) => {
    const html = await (await fetch(base + '/legal')).text();
    assert.ok(html.includes('Acme &lt;Saber&gt; &amp; Co SL'), 'operator name HTML-escaped');
    assert.ok(!html.includes('Acme <Saber>'), 'no raw HTML injection');
    assert.ok(html.includes('B-12345678') && html.includes('Calle Mayor 1, 28001 Madrid, Spain'));
    assert.ok(html.includes('href="mailto:hola@saber.example"'), 'contact email mailto link');
    assert.ok(html.includes('LEGAL_PRIVACY_EMAIL') === false, 'privacy email falls back to configured contact email');
    assert.ok(!html.includes('LEGAL_OPERATOR_NAME'), 'configured fields remove their placeholders');
    const privacy = await (await fetch(base + '/privacy')).text();
    assert.ok(privacy.includes('Ada Lovelace') && privacy.includes('mailto:dpo@saber.example'), 'DPO configured shown on privacy page');
    const es = await (await fetch(base + '/es/contacto')).text();
    assert.ok(es.includes('mailto:hola@saber.example'));
    assert.ok(es.includes('Ada Lovelace'));
  });
  console.log('ok operator placeholders: clearly marked, env-configurable, escaped, email fallbacks + optional DPO');
}

async function testContentCoverage() {
  await withServer({ env: { NODE_ENV: 'test', SITE_URL: SITE } }, async (base) => {
    const pages = {};
    for (const page of legal.PAGE_DEFINITIONS) {
      pages[page.id] = {
        en: await (await fetch(base + page.paths.en)).text(),
        es: await (await fetch(base + page.paths.es)).text()
      };
    }
    const expect = (id, lang, needles) => {
      for (const needle of needles) {
        assert.ok(pages[id][lang].toLowerCase().includes(needle.toLowerCase()), id + ' ' + lang + ' missing: ' + needle);
      }
    };
    expect('legal', 'en', ['LSSI-CE', 'NIF/CIF', 'Railway', 'Intellectual and industrial property', 'Link policy', 'Spanish law', 'consumer']);
    expect('legal', 'es', ['LSSI-CE', 'NIF/CIF', 'Railway', 'Propiedad intelectual', 'Política de enlaces', 'legislación española', 'consumidor']);
    for (const lang of ['en', 'es']) {
      for (const s of legal.STORAGE_INVENTORY) {
        assert.ok(pages.cookies[lang].includes(s.name), 'cookies ' + lang + ' inventory lists ' + s.name);
      }
      for (const c of legal.COOKIE_INVENTORY) {
        assert.ok(pages.cookies[lang].includes(c.name), 'cookies ' + lang + ' table lists ' + c.name);
      }
    }
    expect('privacy', 'en', ['GDPR', 'LOPDGDD', 'AEPD', '14', 'Railway', 'Google', 'Standard Contractual Clauses', 'outside the EEA', '24 months', '30 days', '30–90 days', 'right to', 'erasure', 'portable', '72 hours']);
    expect('privacy', 'es', ['RGPD', 'LOPDGDD', 'AEPD', '14', 'Railway', 'Google', 'Cláusulas Contractuales Tipo', 'fuera del EEE', '24 meses', '30 días', '30–90 días', 'suprimir', 'portable', 'retirar tu consentimiento', '72 horas']);
    expect('cookies', 'en', ['ePrivacy', 'LSSI-CE', 'saber_session', 'saber_oauth', 'localStorage', 'no cookie banner', 'strictly necessary', 'saber.consent.v1']);
    expect('cookies', 'es', ['ePrivacy', 'LSSI-CE', 'no se muestra un banner', 'estrictamente necesarias', 'localStorage', 'saber_session', 'saber.consent.v1']);
    expect('terms', 'en', ['14', 'LOPDGDD', 'user-generated content', 'withdrawal', 'TRLGDCU', 'Spanish law', 'simulated', 'ADR']);
    expect('terms', 'es', ['14', 'LOPDGDD', 'contenido de usuarios', 'desistimiento', 'TRLGDCU', 'legislación española', 'simulados', 'ADR']);
    expect('delete-account', 'en', ['without installing', '30 days', '30–90 days', 'Export', 'AEPD', 'Delete account', 'group']);
    expect('delete-account', 'es', ['sin instalar', '30 días', '30–90 días', 'Exportar', 'AEPD', 'grupo', 'Google Play']);
    expect('contact', 'en', ['Security', 'Accessibility', 'moderation', 'DSA', 'GDPR', 'legal']);
    expect('contact', 'es', ['Seguridad', 'Accesibilidad', 'moderación', 'DSA', 'RGPD']);
  });
  console.log('ok legal content: GDPR/LOPDGDD/ePrivacy/LSSI/consumer/international sections in EN + ES');
}

function testCookieStorageInventory() {
  // 1) Every sabre.* literal key used in client JS is documented (or a retired legacy key).
  const clientFiles = ['app.js', 'groups.js', 'pwa.js', 'auth.js', 'consent.js'];
  const found = new Set();
  const keyRe = /['"](saber\.[a-zA-Z0-9._-]+)['"]/g;
  for (const file of clientFiles) {
    const src = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
    let m;
    while ((m = keyRe.exec(src))) found.add(m[1]);
  }
  const inventory = new Set(legal.STORAGE_INVENTORY.map((s) => s.name));
  const legacy = new Set(legal.LEGACY_STORAGE_KEYS);
  // The pre-merge backup key is built as STORAGE_KEY + '.premerge' in app.js.
  const appSrc = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8');
  if (appSrc.includes("STORAGE_KEY + '.premerge'")) found.add('saber.v1.premerge');
  for (const key of found) {
    assert.ok(inventory.has(key) || legacy.has(key), 'localStorage key not in cookie policy inventory: ' + key);
  }
  for (const key of inventory) assert.ok(found.has(key), 'inventory key exists in client code: ' + key);
  assert.ok(found.has('saber.v1') && found.has('saber.groups.v1') && found.has('saber.consent.v1'));
  assert.strictEqual(found.size, inventory.size + legacy.size, 'no undocumented sabre.* keys');

  // 2) Server cookie names match the cookie policy inventory.
  const authSrc = fs.readFileSync(path.join(ROOT, 'src', 'auth.js'), 'utf8');
  const cookieNames = new Set();
  const cookieRe = /const\s+(?:SESSION|OAUTH)_COOKIE\s*=\s*'([^']+)'/g;
  let cm;
  while ((cm = cookieRe.exec(authSrc))) cookieNames.add(cm[1]);
  assert.deepStrictEqual([...cookieNames].sort(), legal.COOKIE_INVENTORY.map((c) => c.name).sort());
  assert.ok(!/document\.cookie/.test(authSrc) && !/document\.cookie/.test(fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8')), 'no client document.cookie use');

  // 3) No analytics/ad libraries or third-party script tags in the app shell.
  const indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  assert.ok(!/<script\b[^>]*\bsrc="https?:\/\//i.test(indexHtml), 'no third-party scripts in index.html');
  assert.ok(indexHtml.includes('id="consent-root"') && /consent\.js\?v=\d+/.test(indexHtml), 'consent root + module wired');
  const sw = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8');
  assert.ok(sw.includes("'/consent.js'"), 'service worker precaches consent.js');
  const styles = fs.readFileSync(path.join(PUBLIC, 'styles.css'), 'utf8');
  for (const token of ['.site-footer', '.site-footer-links', '.auth-legal', '.consent-banner', '.consent-panel', '.consent-btn']) {
    assert.ok(styles.includes(token), 'styles.css has ' + token);
  }
  console.log('ok inventory: localStorage keys + server cookies match the bilingual cookie policy tables');
}

function testAppWiringAndI18n() {
  const app = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8');
  for (const token of ['legalFooterPrivacy', 'legalFooterCookies', 'legalFooterTerms', 'legalFooterLegal', 'legalFooterDelete', 'legalFooterContact', 'renderSiteFooter', 'authLegalNoteHtml', 'cookie-settings', 'saber:consent', 'SaberConsent']) {
    assert.ok(app.includes(token), 'app.js legal/consent wiring: ' + token);
  }
  for (const token of ['/privacy', '/es/privacidad', '/es/aviso-legal', '/es/eliminar-cuenta', '/es/contacto', '/es/terminos']) {
    assert.ok(app.includes(token), 'app.js localized legal route: ' + token);
  }
  for (const key of ['legalFooterAria', 'legalFooterPrivacy', 'legalFooterCookies', 'legalFooterTerms', 'legalFooterLegal', 'legalFooterDelete', 'legalFooterContact', 'legalFooterNote', 'cookieSettings', 'authLegalLead', 'authLegalTermsLink', 'authLegalMiddle', 'authLegalPrivacyLink', 'authLegalEnd']) {
    assert.ok(typeof I18N.en[key] === 'string' && I18N.en[key].trim(), 'EN i18n ' + key);
    assert.ok(typeof I18N.es[key] === 'string' && I18N.es[key].trim(), 'ES i18n ' + key);
  }
  assert.deepStrictEqual(Object.keys(I18N.es).sort(), Object.keys(I18N.en).sort(), 'EN/ES i18n parity');
  // Smoke runner covers legal pages.
  const smoke = fs.readFileSync(path.join(ROOT, 'scripts', 'smoke.js'), 'utf8');
  assert.ok(smoke.includes('GET legal pages (EN + ES)') && smoke.includes('/es/eliminar-cuenta'), 'smoke covers legal pages');
  // Package test script includes this suite.
  assert.ok(pkg.scripts.test.includes('tests/legal.test.js'), 'npm test runs legal tests');
  assert.strictEqual(pkg.scripts['test:legal'], 'node tests/legal.test.js');
  console.log('ok app wiring: footer, sign-in links, i18n EN/ES, localized routes, smoke + npm test');
}

async function testConsentManager() {
  function fakeStorage() {
    const map = new Map();
    return {
      map,
      getItem(k) { return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { map.set(k, String(v)); },
      removeItem(k) { map.delete(k); }
    };
  }

  // Launch state: no optional categories => no banner, no storage write, no loaders.
  const launchStorage = fakeStorage();
  const launch = consent.createConsentManager({ storage: launchStorage, now: () => Date.parse('2026-12-31T10:00:00Z'), config: { consent: { version: '1.0', analytics: false, ads: false } } });
  assert.strictEqual(launch.requiresConsent(), false);
  assert.strictEqual(launch.needsBanner(), false);
  assert.strictEqual(launch.isActive(), false);
  assert.strictEqual(launch.acceptAll(), null);
  assert.strictEqual(launch.rejectAll(), null);
  assert.strictEqual(launchStorage.map.size, 0, 'no consent storage written at launch');
  assert.strictEqual(launch.hasConsent('necessary'), true);
  assert.strictEqual(launch.hasConsent('analytics'), false);
  assert.strictEqual(launch.canLoad('analytics'), false);
  assert.strictEqual(launch.canLoad('ads'), false);
  assert.strictEqual(launch.canLoad('necessary'), true);

  // Future analytics enabled: banner + granular choice + proof record.
  const storage = fakeStorage();
  const manager = consent.createConsentManager({
    storage,
    now: () => Date.parse('2026-12-31T10:00:00Z'),
    lang: 'en',
    config: { consent: { version: '1.0', analytics: true, ads: false } }
  });
  assert.strictEqual(manager.requiresConsent(), true);
  assert.strictEqual(manager.needsBanner(), true);
  assert.strictEqual(manager.canLoad('analytics'), false, 'analytics blocked before consent');
  const bannerEn = consent.renderBannerHtml('en', manager.getConfig(), manager.getPreferences());
  assert.ok(bannerEn.includes('Accept all') && bannerEn.includes('Reject all') && bannerEn.includes('Settings'));
  assert.strictEqual((bannerEn.match(/class="btn small consent-btn"/g) || []).length, 2, 'accept + reject share identical prominence class');
  assert.ok(bannerEn.includes('href="/cookies"') && bannerEn.includes('href="/privacy"'));
  const bannerEs = consent.renderBannerHtml('es', manager.getConfig(), manager.getPreferences());
  assert.ok(bannerEs.includes('Aceptar todo') && bannerEs.includes('Rechazar todo') && bannerEs.includes('href="/es/cookies"'));
  const settingsHtml = consent.renderSettingsHtml('en', manager.getConfig(), manager.getPreferences());
  assert.ok(settingsHtml.includes('data-consent-cat="analytics"'));
  assert.ok(!/data-consent-cat="analytics"[^>]*checked/.test(settingsHtml), 'optional boxes unchecked by default');
  assert.ok(!settingsHtml.includes('data-consent-cat="ads"'), 'disabled categories not offered');

  // Fake root renders / clears banner without needing a DOM library.
  const root = { innerHTML: '', addEventListener() {}, querySelectorAll() { return []; } };
  manager.setRoot(root);
  manager.render();
  assert.ok(root.innerHTML.includes('consent-banner'), 'banner mounted when consent required');
  const rejected = manager.rejectAll();
  assert.deepStrictEqual(rejected, {
    version: '1.0',
    timestamp: '2026-12-31T10:00:00.000Z',
    categories: { analytics: false, ads: false },
    source: 'reject_all'
  });
  assert.strictEqual(root.innerHTML, '', 'banner removed after choice');
  assert.strictEqual(manager.needsBanner(), false);
  assert.strictEqual(manager.hasDecision(), true);
  assert.strictEqual(manager.hasConsent('analytics'), false);
  assert.strictEqual(manager.canLoad('analytics'), false);
  assert.strictEqual(JSON.parse(storage.getItem('saber.consent.v1')).categories.analytics, false);

  // Withdraw / granular change via settings.
  assert.strictEqual(manager.openSettings().decided, true);
  assert.ok(root.innerHTML.includes('consent-panel') && root.innerHTML.includes('data-consent-cat="analytics"'));
  manager.savePreferences({ analytics: true, ads: true }, 'preferences');
  assert.strictEqual(manager.canLoad('analytics'), true);
  assert.strictEqual(manager.canLoad('ads'), false, 'ads not enabled on server so never loads');
  assert.strictEqual(manager.getState().consent.analytics, true);
  manager.rejectAll();
  assert.strictEqual(manager.canLoad('analytics'), false, 'withdrawing consent blocks loader again');
  assert.strictEqual(root.innerHTML, '');

  // Consent version change invalidates old record => banner again.
  manager.configure({ version: '2.0', analytics: true, ads: false });
  assert.strictEqual(manager.needsBanner(), true, 'old consent version is not valid for new version');
  assert.strictEqual(manager.canLoad('analytics'), false);
  manager.acceptAll();
  assert.strictEqual(manager.needsBanner(), false);
  assert.strictEqual(JSON.parse(storage.getItem('saber.consent.v1')).version, '2.0');
  manager.resetConsent();
  assert.strictEqual(manager.needsBanner(), true);
  assert.strictEqual(manager.getState().decided, false);

  // Ads-only config + storage failure fallback still honours choice in memory.
  const throwingStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const ads = consent.createConsentManager({ storage: throwingStorage, config: { consent: { version: '1.0', analytics: false, ads: true } } });
  assert.strictEqual(ads.canLoad('ads'), false);
  const settingsAds = consent.renderSettingsHtml('es', ads.getConfig(), ads.getPreferences());
  assert.ok(settingsAds.includes('data-consent-cat="ads"') && !settingsAds.includes('data-consent-cat="analytics"'));
  ads.acceptAll();
  assert.strictEqual(ads.needsBanner(), false);
  assert.strictEqual(ads.canLoad('ads'), true);

  // Async init with supplied config resolves and never writes at launch.
  const initStorage = fakeStorage();
  const initManager = consent.createConsentManager({ storage: initStorage });
  const state = await initManager.init({ config: { consent: { version: '1.0', analytics: false, ads: false } } });
  assert.strictEqual(state.required, false);
  assert.strictEqual(initStorage.map.size, 0);

  // consent.js has no fetch/script injection while categories are off.
  const src = fs.readFileSync(path.join(PUBLIC, 'consent.js'), 'utf8');
  assert.ok(src.includes("STORAGE_KEY = 'saber.consent.v1'") && src.includes('needsBanner'));
  assert.ok(!/createElement\(['"]script['"]\)/.test(src), 'consent manager does not inject scripts');
  console.log('ok consent path: no banner/storage at launch, prior choice + granular settings + withdrawal ready');
}

async function main() {
  testConfigAndConsentFlags();
  await testRoutesAndSeo();
  await testPlaceholdersAndOperatorConfig();
  await testContentCoverage();
  testCookieStorageInventory();
  testAppWiringAndI18n();
  await testConsentManager();
  console.log('LEGAL-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
