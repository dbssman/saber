/* Saber — SEO copy, structured data and HTML head rendering (zero dependencies).
   Shared by:
   - src/server.js: runtime SITE_URL injection into public/index.html and ?lang=es
     head localization (crawlers do not run JavaScript), plus /robots.txt and
     /sitemap.xml.
   - scripts/build-seo.js: static fallback robots.txt / sitemap.xml files.

   public/index.html embeds the English tags and JSON-LD (with PLACEHOLDER_SITE_URL
   as origin) so it is still a valid page when served raw from a static host; the
   Node server replaces that origin with SITE_URL at serve time. Keep the English
   metadata in index.html in sync with META below — tests/seo.test.js checks it. */
'use strict';

const legal = require('./legal');

const PLACEHOLDER_SITE_URL = 'https://saber.up.railway.app';
const LAST_MOD = '2026-12-31'; // Fixed release date for sitemap <lastmod>; bump on releases.
const OG_IMAGE = { path: '/og-image.png', width: 1200, height: 630 };

const META = {
  en: {
    htmlLang: 'en',
    title: 'Saber — Daily Trivia, Estimates and Name One',
    description: 'Play Saber’s free daily mix of eight prompts: trivia, numbers, estimates and name-one. Three minutes a day in English and Spanish, no sign-up.',
    imageAlt: 'Saber — Know it. Estimate it. Name it. Daily trivia, estimates and name-one prompts in English and Spanish.',
    ogLocale: 'en_US',
    ogLocaleAlternate: 'es_ES',
    features: [
      'Daily mix of 8 trivia, estimation and name-one prompts',
      'Free practice, 25-second Blitz mode and a 7-day archive',
      'Bilingual English and Spanish game',
      'Streaks, stats, Dive Log and shareable friend challenges',
      'No sign-up, no downloads and no ads in the core game'
    ],
    faq: [
      {
        q: 'What is Saber?',
        a: 'Saber is a free daily browser game that combines trivia, number estimates and name-one prompts into a three-minute round.'
      },
      {
        q: 'How is Saber scored?',
        a: 'Each daily round has eight prompts worth up to 40 points: 4 trivia questions (+5 each), 2 estimates scored 0–5 by closeness (within 1.5× earns 4 or 5 points, and even 10× off earns 1) and 2 name-one prompts scored 2–5 by how rare the answer is.'
      },
      {
        q: 'Is Saber free and available in Spanish?',
        a: 'Yes. Saber is free to play in the browser with no sign-up, and every round and prompt is available in English and Spanish. You can also play free practice, a 25-second Blitz mode, replay the last 7 daily mixes and challenge friends with a link.'
      }
    ]
  },
  es: {
    htmlLang: 'es',
    title: 'Saber — Trivia diaria, estimaciones y «nombra uno»',
    description: 'Juega gratis a la ronda diaria de Saber: trivia, cifras, estimaciones y «nombra uno». Tres minutos al día, en español e inglés y sin registro.',
    imageAlt: 'Saber — Sábelo. Estímalo. Nómbralo. Trivia diaria, estimaciones y «nombra uno» en español e inglés.',
    ogLocale: 'es_ES',
    ogLocaleAlternate: 'en_US',
    features: [
      'Ronda diaria de 8 preguntas: trivia, estimación y «nombra uno»',
      'Práctica libre, modo Blitz de 25 segundos y archivo de 7 días',
      'Juego bilingüe en español e inglés',
      'Rachas, estadísticas, análisis de rondas y retos con enlace para amigos',
      'Sin registro, sin descargas y sin anuncios en el juego principal'
    ],
    faq: [
      {
        q: '¿Qué es Saber?',
        a: 'Saber es un juego diario gratuito en el navegador que combina trivia, estimaciones numéricas y «nombra uno» en una ronda de tres minutos.'
      },
      {
        q: '¿Cómo se puntúa en Saber?',
        a: 'Cada ronda diaria tiene ocho preguntas y un máximo de 40 puntos: 4 de trivia (+5 cada una), 2 estimaciones puntuadas de 0 a 5 según lo cerca que te quedes (a menos de 1,5× se suman 4 o 5 puntos, y hasta un error de 10× suma 1) y 2 de «nombra uno» puntuadas de 2 a 5 según lo poco común que sea la respuesta.'
      },
      {
        q: '¿Saber es gratis y se puede jugar en español?',
        a: 'Sí. Saber se juega gratis en el navegador y sin registro, y todas las rondas y preguntas están disponibles en español e inglés. También puedes jugar en práctica libre, en el modo Blitz de 25 segundos, repetir las rondas de los últimos 7 días y retar a amigos con un enlace.'
      }
    ]
  }
};

function stripTrailingSlash(value) {
  return String(value == null ? '' : value).replace(/\/+$/, '');
}

/* Normalizes SITE_URL to an origin (+ optional base path) without a trailing slash.
   Returns the fallback (placeholder by default) if the value is empty/invalid. */
function normalizeSiteUrl(value, fallback) {
  const fb = stripTrailingSlash(fallback || PLACEHOLDER_SITE_URL);
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return fb;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fb;
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return parsed.origin + pathname;
  } catch (err) {
    return fb;
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* JSON-LD graph: WebSite + WebApplication + Organization + FAQPage.
   Copy is static and bilingual; no user input is ever embedded. */
function buildJsonLd(siteUrl, lang) {
  const site = normalizeSiteUrl(siteUrl);
  const meta = META[lang === 'es' ? 'es' : 'en'];
  const home = site + '/';
  const orgId = site + '/#organization';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': site + '/#website',
        name: 'Saber',
        url: home,
        description: meta.description,
        inLanguage: ['en', 'es'],
        publisher: { '@id': orgId }
      },
      {
        '@type': 'WebApplication',
        '@id': site + '/#webapp',
        name: 'Saber',
        url: home,
        description: meta.description,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript. Requires HTML5.',
        inLanguage: ['en', 'es'],
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
        featureList: meta.features.slice(),
        publisher: { '@id': orgId }
      },
      {
        '@type': 'Organization',
        '@id': orgId,
        name: 'Saber',
        url: home,
        logo: {
          '@type': 'ImageObject',
          url: site + '/apple-touch-icon.png',
          width: 180,
          height: 180
        }
      },
      {
        '@type': 'FAQPage',
        '@id': site + '/#faq',
        mainEntity: meta.faq.map(function (item) {
          return {
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a }
          };
        })
      }
    ]
  };
}

/* Serializes JSON-LD so it is safe inside <script> (escapes "<" so "</script>" can never appear). */
function serializeJsonLd(data) {
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
}

function setMetaContent(html, attr, key, value) {
  const re = new RegExp('<meta\\b[^>]*\\b' + attr + '="' + escapeRegExp(key) + '"[^>]*>');
  return html.replace(re, function (tag) {
    return tag.replace(/\bcontent="[^"]*"/, 'content="' + escapeHtml(value) + '"');
  });
}

function setLinkHref(html, rel, value) {
  const re = new RegExp('<link\\b[^>]*\\brel="' + escapeRegExp(rel) + '"[^>]*>');
  return html.replace(re, function (tag) {
    return tag.replace(/\bhref="[^"]*"/, 'href="' + escapeHtml(value) + '"');
  });
}

/* Renders public/index.html for a runtime site URL and language.
   - Replaces PLACEHOLDER_SITE_URL with the normalized site URL (HTML-escaped in
     attributes/text, JSON-escaped inside the ld+json block).
   - lang=es swaps <html lang>, title, description, OG/Twitter copy and locale,
     switches canonical/og:url to /?lang=es and rebuilds the JSON-LD graph in Spanish. */
function renderIndexHtml(template, options) {
  options = options || {};
  const lang = options.lang === 'es' ? 'es' : 'en';
  const siteUrl = normalizeSiteUrl(options.siteUrl, PLACEHOLDER_SITE_URL);
  const meta = META[lang];
  const pageUrl = lang === 'es' ? siteUrl + '/?lang=es' : siteUrl + '/';

  // 1) JSON-LD is raw JSON text, so handle it before HTML-escaping the site URL.
  const jsonLdRe = /(<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>)([\s\S]*?)(<\/script>)/i;
  const jsonEscapedSite = JSON.stringify(siteUrl).slice(1, -1).replace(/</g, '\\u003c');
  let html = String(template).replace(jsonLdRe, function (match, open, body, close) {
    if (lang === 'es') return open + '\n' + serializeJsonLd(buildJsonLd(siteUrl, 'es')) + '\n  ' + close;
    return open + body.split(PLACEHOLDER_SITE_URL).join(jsonEscapedSite) + close;
  });

  // 2) Replace the placeholder origin everywhere else (canonical, hreflang, OG,
  //    Twitter, data-site-url) with the HTML-escaped runtime origin.
  html = html.split(PLACEHOLDER_SITE_URL).join(escapeHtml(siteUrl));

  // 3) Canonical + og:url are self-referential for each language URL.
  html = setLinkHref(html, 'canonical', pageUrl);
  html = setMetaContent(html, 'property', 'og:url', pageUrl);

  // 4) Spanish head for ?lang=es (server-side so crawlers see it without JS).
  if (lang === 'es') {
    html = html.replace(/<html\b([^>]*)>/, function (tag, attrs) {
      const next = /\blang="[^"]*"/.test(attrs)
        ? attrs.replace(/\blang="[^"]*"/, 'lang="es"')
        : attrs + ' lang="es"';
      return '<html' + next + '>';
    });
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + escapeHtml(meta.title) + '</title>');
    html = setMetaContent(html, 'name', 'description', meta.description);
    html = setMetaContent(html, 'property', 'og:title', meta.title);
    html = setMetaContent(html, 'property', 'og:description', meta.description);
    html = setMetaContent(html, 'property', 'og:locale', meta.ogLocale);
    html = setMetaContent(html, 'property', 'og:locale:alternate', meta.ogLocaleAlternate);
    html = setMetaContent(html, 'property', 'og:image:alt', meta.imageAlt);
    html = setMetaContent(html, 'name', 'twitter:title', meta.title);
    html = setMetaContent(html, 'name', 'twitter:description', meta.description);
    html = setMetaContent(html, 'name', 'twitter:image:alt', meta.imageAlt);
  }

  return html;
}

function buildRobotsTxt(siteUrl) {
  const site = normalizeSiteUrl(siteUrl);
  const legalPaths = [];
  for (const page of legal.PAGE_DEFINITIONS) {
    legalPaths.push(page.paths.en, page.paths.es);
  }
  return [
    '# Saber — allow crawlers everywhere; see docs/SEO.md',
    '# Public legal pages (EN/ES): ' + legalPaths.join(', '),
    'User-agent: *',
    'Allow: /',
    'Allow: ' + legalPaths.join('\nAllow: '),
    '',
    'Sitemap: ' + site + '/sitemap.xml',
    ''
  ].join('\n');
}

function buildSitemapXml(siteUrl, lastmod) {
  const site = normalizeSiteUrl(siteUrl);
  const last = /^\d{4}-\d{2}-\d{2}$/.test(String(lastmod || '')) ? String(lastmod) : LAST_MOD;
  const en = site + '/';
  const es = site + '/?lang=es';
  function alternatesFor(enUrl, esUrl) {
    return [
      '    <xhtml:link rel="alternate" hreflang="en" href="' + escapeXml(enUrl) + '"/>',
      '    <xhtml:link rel="alternate" hreflang="es" href="' + escapeXml(esUrl) + '"/>',
      '    <xhtml:link rel="alternate" hreflang="x-default" href="' + escapeXml(enUrl) + '"/>'
    ].join('\n');
  }
  function urlEntry(loc, priority, changefreq, alternates) {
    return [
      '  <url>',
      '    <loc>' + escapeXml(loc) + '</loc>',
      '    <lastmod>' + last + '</lastmod>',
      '    <changefreq>' + changefreq + '</changefreq>',
      '    <priority>' + priority + '</priority>',
      alternates,
      '  </url>'
    ].join('\n');
  }
  const homeAlternates = alternatesFor(en, es);
  const entries = [
    urlEntry(en, '1.0', 'daily', homeAlternates),
    urlEntry(es, '0.9', 'daily', homeAlternates)
  ];
  for (const page of legal.PAGE_DEFINITIONS) {
    const pageEn = site + page.paths.en;
    const pageEs = site + page.paths.es;
    const pageAlternates = alternatesFor(pageEn, pageEs);
    entries.push(urlEntry(pageEn, '0.3', 'yearly', pageAlternates));
    entries.push(urlEntry(pageEs, '0.3', 'yearly', pageAlternates));
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    entries.join('\n') + '\n' +
    '</urlset>\n';
}

module.exports = {
  PLACEHOLDER_SITE_URL,
  LAST_MOD,
  OG_IMAGE,
  META,
  normalizeSiteUrl,
  escapeHtml,
  buildJsonLd,
  serializeJsonLd,
  renderIndexHtml,
  buildRobotsTxt,
  buildSitemapXml
};
