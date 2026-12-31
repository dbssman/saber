# SEO — metadata, structured data, sitemap and share previews

Status: implemented on `main` (Goal 3 of [PLAN.md](PLAN.md)). Zero runtime
dependencies: everything is plain HTML plus Node 18+ built-ins (`http`, `fs`,
`path`, `child_process` only in the build script).

## What ships

| Area | Where | Notes |
|---|---|---|
| Title, description, robots, author, theme-color, canonical, hreflang | `public/index.html` | English defaults for static hosting; server swaps the head for `?lang=es` |
| Open Graph + Twitter card | `public/index.html` | `og:type=website`, `og:site_name=Saber`, image 1200×630 with width/height/alt, `og:locale` + alternate, `twitter:card=summary_large_image` |
| Icons / Apple web-app basics | `public/favicon.ico`, `public/favicon.svg`, `public/favicon-16.png`, `public/favicon-32.png`, `public/apple-touch-icon.png` | VectorCraft-designed Saber logo mark (see `docs/PWA.md`); ICO (16/32/48) + SVG + 16/32 PNG favicons + opaque 180×180 apple-touch-icon; `apple-mobile-web-app-*` meta tags |
| JSON-LD graph | `public/index.html` + `src/seo.js` | `WebSite` + `WebApplication` + `Organization` + `FAQPage` (3 Q&A pairs from real app facts); rebuilt in Spanish for `?lang=es`; `</script>` cannot appear in serialized output |
| Share image | `assets/og-image.svg` → `public/og-image.png` | 1200×630 warm editorial card including the VectorCraft logo mark, rendered by `scripts/build-og.js` (~108 KB) |
| Runtime `SITE_URL` injection | `src/server.js` + `src/seo.js` | `GET /` and `GET /index.html` replace the placeholder origin, set canonical/`og:url`, and localize `?lang=es`; template and rendered pages cached in memory |
| `robots.txt` | `GET /robots.txt` (dynamic), `public/robots.txt` (static fallback) | `Allow: /` for all agents, explicit `Allow` lines for the EN/ES legal routes + absolute `Sitemap:` URL |
| `sitemap.xml` | `GET /sitemap.xml` (dynamic), `public/sitemap.xml` (static fallback) | `/` (en, priority 1.0) and `/?lang=es` (es, priority 0.9) with `changefreq=daily`, plus the six legal pages in EN/ES (priority 0.3, `changefreq=yearly`), each with `xhtml:link` hreflang alternates and fixed `lastmod` |
| Legal pages | `src/legal.js` + `public/legal.css` | Server-rendered crawlable EN/ES pages (`/legal` ↔ `/es/aviso-legal`, `/privacy` ↔ `/es/privacidad`, `/cookies` ↔ `/es/cookies`, `/terms` ↔ `/es/terminos`, `/delete-account` ↔ `/es/eliminar-cuenta`, `/contact` ↔ `/es/contacto`) with self-canonical, hreflang, OG/Twitter, WebPage JSON-LD and runtime `SITE_URL`; operator placeholders from `LEGAL_*` env vars |

Copy and the structured-data builder live in `src/seo.js` (`META`, `buildJsonLd`,
`renderIndexHtml`, `buildRobotsTxt`, `buildSitemapXml`). `public/index.html`
mirrors the English tags and JSON-LD so it is still a valid page when served raw;
`tests/seo.test.js` fails if the raw JSON-LD or English title/description drift
from `src/seo.js`.

## Language URLs

- English: `/` (`<html lang="en">`, `og:locale=en_US`)
- Spanish: `/?lang=es` (`<html lang="es">`, `og:locale=es_ES`, Spanish title,
  description, image alt text, Twitter/OG copy and JSON-LD/FAQ)
- `hreflang`: `en` → `/`, `es` → `/?lang=es`, `x-default` → `/`
- Each language page is self-canonical: `/` points to `/`, `/?lang=es` points to
  `/?lang=es`; both carry the same three `hreflang` alternates.
- The Spanish head is produced **server-side** because search and social crawlers
  do not run JavaScript. The client app still switches language from
  `?lang=es`/`?lang=en` or its own toggle exactly as before.

The game itself is a single-page app at `/` and `/?lang=es` (hash/query
parameters used by the app such as `?date=`, `?ch=`, `?ads=` are not separate
pages). The sitemap also lists the six server-rendered legal pages in both
languages, each with its own `en`/`es`/`x-default` hreflang alternates.

## How `SITE_URL` works

`src/config.js` reads `SITE_URL` (default `http://localhost:<PORT>`).
`createSaberServer()` uses it as the only source of absolute URLs:

- **Dynamic server routes always take precedence over the static fallback files.**
  `GET /`, `/index.html`, `/robots.txt` and `/sitemap.xml` are generated from the
  normalized `SITE_URL` (trailing slashes stripped, non-http(s)/invalid values
  fall back safely). With the default config the output uses
  `http://localhost:4173` URLs — no production domain is ever hard-coded in the
  rendered page.
- **`public/index.html`** is a template: canonical, hreflang, `og:url`,
  `og:image`, `twitter:image`, `data-site-url` and the JSON-LD `@id`/`url`/`logo`
  fields use the documented placeholder origin **`https://saber.up.railway.app`**
  declared in `data-site-url`. At request time the server replaces that origin
  with the runtime `SITE_URL` (HTML-escaped in attributes, JSON-escaped inside the
  `ld+json` script), then swaps the head for `?lang=es` if requested. The template
  is read once and both English/Spanish pages are cached in memory per server
  instance.
- **Static fallback files** (`public/robots.txt`, `public/sitemap.xml`) are
  generated for plain static hosting by `scripts/build-seo.js`. Without
  `SITE_URL` they use the same `https://saber.up.railway.app` placeholder; set
  `SITE_URL` to regenerate them for a real origin:

  ```bash
  SITE_URL=https://your.domain npm run seo:build   # rewrites public/robots.txt + public/sitemap.xml
  npm run seo:build                                 # placeholder origin (https://saber.up.railway.app)
  ```

  On a static host that serves `public/` directly, raw `index.html` keeps the
  placeholder origin; either rewrite `data-site-url`/URLs at deploy time, set
  `SITE_URL` before building, or deploy behind `src/server.js` so injection runs.

API surface stays backwards compatible: `createSaberServer()` reads the
environment as before; tests can pass `createSaberServer({ config })`,
`createSaberServer({ env })` or `createSaberServer({ siteUrl })`.

## Regenerating assets

```bash
npm run og:build                              # assets/og-image.svg → public/og-image.png (1200×630)
SITE_URL=https://your.domain npm run seo:build  # public/robots.txt + public/sitemap.xml
```

`scripts/build-og.js` needs `rsvg-convert` (librsvg). It checks `RSVG_CONVERT`,
`PATH` and `/opt/homebrew/bin/rsvg-convert`. The committed PNG is under 400 KB.

The whole favicon + PWA icon set is regenerated from the VectorCraft logo SVGs
(`assets/icon.svg`, `assets/icon-maskable.svg`) with:

```bash
npm run icons:build   # favicon-16/32/48, favicon.ico, favicon.svg, apple-touch-icon, PWA icons
```

`apple-touch-icon.png` uses the full-bleed maskable artboard so iOS does not
fill rounded corners with black. See `docs/PWA.md` for the full output table and
VectorCraft provenance.

## How to verify

Run locally with the URL you want crawlers to see:

```bash
SITE_URL=https://saber.example npm start
# then in another shell:
curl -s http://127.0.0.1:4173/ | grep -E 'canonical|hreflang|og:|twitter:'
curl -s 'http://127.0.0.1:4173/?lang=es' | grep -E '<html|<title>|og:locale|canonical'
curl -si http://127.0.0.1:4173/robots.txt
curl -si http://127.0.0.1:4173/sitemap.xml
```

Checks to expect:

- `View Source` (not DevTools Elements) on `/` shows absolute canonical/OG URLs
  with your `SITE_URL`, `lang="en"`; on `/?lang=es` shows `lang="es"`, the Spanish
  title/description, `og:locale=es_ES` and canonical `…/?lang=es`.
- JSON-LD parses as valid JSON and contains `WebSite`, `WebApplication`
  (`applicationCategory: GameApplication`, `operatingSystem: Any`, `offers.price:
  0`, `inLanguage: ["en","es"]`), `Organization` and `FAQPage`.
- `robots.txt` returns `200 text/plain` with `Sitemap: <SITE_URL>/sitemap.xml`;
  `sitemap.xml` returns `200 application/xml` with both language URLs and
  `xhtml:link` alternates.
- `/og-image.png` returns `200 image/png`, 1200×630.
- Automated coverage: `npm run test:seo` (also part of `npm test`).

External validators after deploy:

1. **Google Rich Results Test** — <https://search.google.com/test/rich-results>
   (check `WebApplication`/`FAQPage`; the Schema Markup Validator at
   <https://validator.schema.org/> is a good second opinion for the graph).
2. **Facebook Sharing Debugger** — <https://developers.facebook.com/tools/debug/>
   (paste the URL, then *Scrape Again* after changing metadata; confirm image
   1200×630, title, description and `og:locale`).
3. **LinkedIn Post Inspector** — <https://www.linkedin.com/post-inspector/>
   (refreshes LinkedIn's cache).
4. **X/Twitter card** — <https://cards-dev.twitter.com/validator> if available, or
   inspect with a card preview tool; the card uses `twitter:card=summary_large_image`.
5. **Google Search Console** — add the domain property, submit
   `https://<domain>/sitemap.xml`, then check Pages → URL inspection for `/` and
   `/?lang=es`. Google retired the old sitemap ping endpoint; Search Console
   submission (or robots.txt discovery) is the reliable path. Bing Webmaster
   Tools can also submit the sitemap (or ping
   `https://www.bing.com/ping?sitemap=<encoded-sitemap-url>`).
6. **Slack / Discord / Telegram** — paste the URL into a test channel and confirm
   the large share card renders from `og:image`.

## Future custom domain

When production gets its own domain (or a `*.up.railway.app` domain):

1. Point DNS/HTTPS at the host and set `SITE_URL=https://your.domain` in the
   deploy environment (Railway/host env vars, never committed). The Node server
   immediately emits canonical, hreflang, OG/Twitter, JSON-LD, `robots.txt` and
   `sitemap.xml` URLs for that origin.
2. For static hosting, run `SITE_URL=https://your.domain npm run seo:build` and
   commit or deploy the regenerated `public/robots.txt` + `public/sitemap.xml`;
   rewrite the `data-site-url` placeholder origin in the static `index.html` copy
   (or serve through `src/server.js`).
3. Re-scrape previews with the social debuggers above and submit the new sitemap
   in Search Console/Bing Webmaster Tools. Update the placeholder constant in
   `src/seo.js` only if the project's canonical fallback domain changes for good.
4. If the language URLs ever move from `?lang=es` to path prefixes (`/es/`), add
   301 redirects from the old query URLs, update `hreflang` + sitemap in
   `src/seo.js` / `public/index.html`, and keep `x-default` pointing at `/`.
