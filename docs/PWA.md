# PWA — installable app, offline shell and update flow

Status: implemented (Goal 4 of [PLAN.md](PLAN.md)). Zero runtime dependencies:
plain HTML/CSS/JS, Node 18+ built-ins in the server and tests, and a single
build-time `rsvg-convert` call for the icon PNGs.

## What ships

| Area | Where | Notes |
|---|---|---|
| Web app manifest | `public/manifest.webmanifest` | `id`/`scope` `/`, `start_url` `/?source=pwa`, `display: standalone`, `orientation: portrait-primary`, cream `#f5efe3` theme/background, `lang: en`, `dir: ltr`, `categories: ["games","education"]`, 5 icons (192, 512, maskable 192, maskable 512, 1024) and 2 shortcuts (`?start=daily`, `?start=practice`) |
| Logo master | `assets/logo/saber-logo.vectorcraft` | Native VectorCraft document with two artboards (rounded app tile + full-bleed maskable); the Saber mark is a custom cream `S`, a persimmon slash and a 4-point spark, drawn as pure vector paths (no font dependency) |
| Icon sources | `assets/icon.svg`, `assets/icon-maskable.svg` | Exported from the VectorCraft master: espresso `#1b1510` tile, cream `#fbf4e6` S, persimmon gradients `#ff8a55 → #d4431f`; the maskable source is full-bleed with the glyph scaled inside the 80 % safe circle |
| Generated icons | `public/icons/icon-192.png`, `icon-512.png`, `icon-1024.png`, `icon-maskable-192.png`, `icon-maskable-512.png`, `public/apple-touch-icon.png`, `public/favicon-16.png`, `favicon-32.png`, `favicon-48.png`, `favicon.ico`, `favicon.svg` | PNGs exported from VectorCraft (and reproducible via `scripts/build-icons.js` / `npm run icons:build`, which also packs the 16/32/48 PNGs into `favicon.ico` and mirrors `favicon.svg`) |
| Head wiring | `public/index.html` | `<link rel="icon" href="favicon.ico" sizes="any">`, SVG favicon, 16/32 PNG favicons, `apple-touch-icon` 180×180 (opaque full-bleed), manifest link |
| Service worker | `public/sw.js` | Versioned precache (`saber-shell-v9`), network-first navigation with cached `index.html` fallback, stale-while-revalidate static assets, `/api/health` offline JSON, UI-controlled `SKIP_WAITING`; bilingual EN/ES offline fallback page |
| Client PWA module | `public/pwa.js` | Secure-context SW registration, unobtrusive update card (hidden during runs/modals, 12 h "Not now" snooze), install pill (`beforeinstallprompt` + iOS Share hint), offline pill; owns `#pwa-ui` outside `#app` |
| Copy | `public/i18n.js` | `pwa*` keys in EN + ES (parity-checked by `tests/logic.test.js`) |
| Styles | `public/styles.css` | Light high-contrast `.pwa-*` surfaces (ink on warm paper, WCAG AA/AAA text and solid deep-persimmon primary button), safe-area insets, below modal z-index, reduced-motion friendly |
| HTML wiring | `public/index.html` | `<link rel="manifest" href="manifest.webmanifest">`, existing apple/mobile web-app meta tags, `<script src="pwa.js?v=19">` after `app.js` |
| Server | `src/server.js` | `.webmanifest` → `application/manifest+json; charset=utf-8`; `no-cache` for HTML/JS/CSS/manifest (incl. `sw.js`); 7-day cache for PNG/SVG/ICO/woff2; `Service-Worker-Allowed: /` on `/sw.js` |
| Shortcuts | `public/app.js` | `?start=daily` / `?start=practice` auto-start once at boot, then strip the `start` param with `history.replaceState` |
| Tests | `tests/pwa.test.js` | Manifest/icon/HTML/SW static checks, a VM harness exercising the SW fetch strategies, server header checks |

## Installability criteria

Chrome/Edge/Android (and Lighthouse) require:

- served over **HTTPS** (or `http://localhost` / `127.0.0.1` for development) —
  `public/pwa.js` only registers the worker when `window.isSecureContext` and
  `serviceWorker` exist;
- a linked web app manifest with `name`/`short_name`, `start_url`, `display`
  (`standalone`/`fullscreen`/`minimal-ui`), and 192×192 + 512×512 icons;
- a service worker with a `fetch` handler (`public/sw.js`);
- in practice: a `maskable` icon and an `id` for stable identity (both shipped).

iOS Safari does not use `beforeinstallprompt`: the app shows an install pill in
mobile Safari and, when tapped, an in-page hint ("Share → Add to Home Screen" /
"Compartir → Añadir a pantalla de inicio"). The manifest is not required for
iOS Add to Home Screen, but iOS reads `apple-touch-icon`, `apple-mobile-web-app-*`
meta tags and the manifest `display`/`name`/`theme_color` when present.

Manifest shortcuts appear on long-press of the installed icon (Android/Chrome
and desktop): "Play today's mix" opens `/?start=daily`, "Free practice" opens
`/?start=practice`. Both launch the matching mode and remove `start` from the
URL so reloading/back does not restart it. Challenge links (`?ch=…`) take
precedence over `start`.

## Service worker: caching and update strategy

`public/sw.js` is a classic worker script (no modules, no build step).

| Request | Strategy |
|---|---|
| `install` | `cache.addAll(PRECACHE)` into `saber-shell-<SW_VERSION>`: `/`, `/index.html`, `/styles.css`, `/app.js`, `/groups.js`, `/logic.js`, `/questions.js`, `/i18n.js`, `/pwa.js`, `/manifest.webmanifest`, all 4 Fraunces woff2 files, icons 192/512/maskable 192+512, `favicon.ico`, `favicon.svg`, `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png`. **No `skipWaiting()`** — a new version waits for the UI prompt. |
| `activate` | Delete every cache whose name is not the current `CACHE_NAME`, then `self.clients.claim()`. |
| Navigation (`request.mode === 'navigate'`) | **Network-first**: a successful HTML response is returned and copied into the cache under `/index.html` (so online visitors pick up a deploy immediately). On network failure, fall back to cached `/index.html` (then `/`), then a minimal offline HTML page (503). `/?lang=es` and `/?start=…` are served by the same cached shell; `app.js` handles language/start client-side. |
| `/api/health` | **Network-first**; when offline returns `503` JSON `{ "ok": false, "offline": true }` (`application/json`, `no-store`). |
| Other `/api/*` | **Network-only** — the worker does not call `respondWith`, so requests behave exactly as without a SW (auth, groups and suggestions endpoints are never served stale). |
| Static assets (JS, CSS, fonts, images, manifest, JSON; by `destination` or extension) | **Stale-while-revalidate**: cache hit returns immediately and refreshes in the background; a miss fetches from the network, stores successful same-origin non-opaque responses, and returns them. Cache keys ignore the query string, so `/styles.css?v=14` matches the precached `/styles.css`. |
| Everything else | Not intercepted: non-`GET`, cross-origin requests, `Range` requests, and `/sw.js` itself. Opaque (`response.type === 'opaque'`) responses are never cached. |

Cache misses for non-precached static files while offline return `504`.

### Updating the app

1. Change code.
2. **Bump `SW_VERSION` in `public/sw.js`** (for example `'v1'` → `'v2'`)
   whenever the precache list or caching logic changes. `CACHE_NAME` is derived
   from it (`saber-shell-v2`), so `activate` removes the old cache.
3. If a static asset changed, bump the `?v=` cache-busting query in
   `public/index.html` (currently `?v=19`) so browsers and the SW refresh it
   even before the new worker activates.
4. Run `npm test` (checks every `PRECACHE` URL maps to a file in `public/`).

Flow for an open tab (clean and unobtrusive — never nags or blocks play):

- The browser fetches `/sw.js` (served `no-cache`). When a new worker reaches
  `installed` while a controller exists, `pwa.js` marks an update ready.
- The light, high-contrast bottom update card ("A new version is ready." ·
  **Not now** / **Update now**) only appears in idle views. `app.js` mirrors
  `body[data-view]` and emits `saber:ui`, so the card is hidden during play,
  group sessions and open modals; it appears when the player returns home or to
  a result. Install/update prompts never change layout while hidden.
- **Update now** posts `{ type: 'SKIP_WAITING' }` to the waiting worker (button
  switches to "Updating…"); the worker calls `self.skipWaiting()`, activates,
  claims clients; `pwa.js` reloads once on `controllerchange` with a short
  fallback reload if needed (`reloading` guard, no reload loop).
- **Not now** snoozes the prompt for 12 hours in
  `localStorage['saber.pwa.updateSnoozedUntil']`; the waiting worker is kept,
  so the update still applies at the next accepted prompt without nagging on
  every reload.
- `pwa.js` also calls `registration.update()` when the tab becomes visible
  again while online.
- First-ever visit: there is no controller yet, so the worker installs and
  activates normally without showing the update card; `controllerchange` from
  the initial `clients.claim()` does not trigger a reload.

## Offline behaviour

After one online visit that completes SW install, the following work offline:

- Home, daily mix, practice, Blitz, 7-day archive, Mix Lab, challenges, Dive
  Log, stats and the shop demo — all logic and 90 prompts ship in the cached
  `questions.js`/`logic.js`/`app.js`;
- localStorage progress/streaks/settings and challenge links (built from
  `location`);
- self-hosted Fraunces fonts and app icons (precached).

Still network-dependent (by design):

- `/api/health` (returns `{ ok: false, offline: true }` offline) and future
  `/api/*` routes (auth, groups, suggestions) — network-only;
- challenge/share links only work for the recipient when they can load the app;
- anything not precached (e.g. `og-image.png`, `icon-1024.png`) is cached at
  runtime after first request or returns 504 offline.

The bottom offline pill ("Offline — playing from saved cache" / "Sin conexión:
juegas desde la caché") appears while `navigator.onLine === false` and hides
on the `online` event.

## Install UX details

- `#pwa-ui` is appended to `<body>` outside `#app` because `app.js` morphs
  `#app` in place; the portal is never wiped by renders. It sits at `z-index:
  46`, below modals (`50`) and the toast (`60`), respects safe-area insets and
  wraps on narrow phones.
- Install pill: shown when `beforeinstallprompt` fires (after `preventDefault()`
  and storing the event) or, on iOS/iPadOS Safari outside standalone mode. On
  Android/desktop clicking calls `prompt()`; on iOS it toggles the Share hint.
  The dismiss `×` stores `saber.pwa.installDismissed = '1'` in `localStorage`
  (cleared with `?reset=1` only for `saber.v1`, so clear site data or remove
  the key to see it again). Hidden automatically in `display-mode: standalone`
  (`matchMedia`) and `navigator.standalone`.
- Update bar replaces the install pill while visible (no stacking).
- Offline pill is part of the same bottom stack.
- Copy is read from `window.SABER_I18N`; language resolves from `?lang`,
  `localStorage['saber.v1'].lang`, `<html lang>`, then `navigator.language`.
  A `MutationObserver` on `<html lang>` re-translates the PWA UI when the app's
  language toggle fires.

## Icons: regeneration

```bash
npm run icons:build   # scripts/build-icons.js → favicons, apple touch icon, PWA icons, favicon.ico, favicon.svg
```

The logo was designed in **VectorCraft** (the `vectorcraft` MCP server) and
exported from its two artboards: `assets/logo/saber-logo.vectorcraft` → SVG
sources `assets/icon.svg` / `assets/icon-maskable.svg` plus the PNG sizes below.
The build script needs `rsvg-convert` (librsvg) on `PATH`, at
`/opt/homebrew/bin/rsvg-convert` or `/usr/bin/rsvg-convert`, or set
`RSVG_CONVERT=/path/to/rsvg-convert`. It renders:

| Output | Source | Size |
|---|---|---|
| `public/favicon-16.png` | `assets/icon.svg` | 16×16 |
| `public/favicon-32.png` | `assets/icon.svg` | 32×32 |
| `public/favicon-48.png` | `assets/icon.svg` | 48×48 |
| `public/apple-touch-icon.png` | `assets/icon-maskable.svg` (full-bleed) | 180×180 |
| `public/icons/icon-192.png` | `assets/icon.svg` | 192×192 |
| `public/icons/icon-512.png` | `assets/icon.svg` | 512×512 |
| `public/icons/icon-1024.png` | `assets/icon.svg` | 1024×1024 |
| `public/icons/icon-maskable-192.png` | `assets/icon-maskable.svg` | 192×192 |
| `public/icons/icon-maskable-512.png` | `assets/icon-maskable.svg` | 512×512 |
| `public/favicon.ico` | PNG favicons 16/32/48 | multi-size ICO |
| `public/favicon.svg` | `assets/icon.svg` (copy) | vector |

Each PNG output is checked for the PNG signature (`89504e47…`) and IHDR
dimensions; the script exits non-zero on a mismatch. The committed PNGs are
the direct VectorCraft exports (visually identical to `rsvg-convert` renders of
the exported SVGs; running the script regenerates them from the SVG sources and
rebuilds `favicon.ico`). `tests/pwa.test.js` independently parses the PNG IHDR
of every manifest icon and favicon, validates the ICO directory (16/32/48 PNG
entries), and checks the VectorCraft source/SVG structure.

## How to verify

Automated:

```bash
npm run test:pwa    # node tests/pwa.test.js
npm test            # includes PWA suite, SEO, logic parity, questions, server
```

`tests/pwa.test.js` checks manifest fields/icons, index wiring, SW handlers and
precache file existence, server MIME/cache headers, and runs `public/sw.js` in
a Node `vm` harness with mocked `caches`/`fetch` to assert precaching,
old-cache cleanup, `SKIP_WAITING`, navigation network-first + offline fallback
(including `?lang=es`), `/api/health` offline JSON, network-only APIs, SWR
query-insensitive cache keys and non-interception of cross-origin/range/POST.

Manual (Chrome/Edge DevTools):

1. `npm start`, open `http://localhost:4173`.
2. **Application → Manifest**: no errors, name "Saber — daily knowledge mix",
   icons 192/512/maskable/1024 render, shortcuts listed.
3. **Application → Service Workers**: `/sw.js` is `activated and is running`;
   **Cache Storage** shows `saber-shell-v1` with the precached shell.
4. **Application → Storage → Offline** (or DevTools Network → Offline) and
   reload: the app renders and a full daily mix is playable; the offline pill
   shows; `/?lang=es` reload still renders Spanish.
5. In the console offline: `fetch('/api/health').then(r => r.json())` →
   `{ ok: false, offline: true }` (status 503).
6. Update flow: edit `SW_VERSION` to `v2` (and bump `?v=`), restart/reload
   online. The update card appears on home (not mid-round); **Not now** snoozes
   it for 12 h; **Update now** reloads once into the new version and the old
   cache is removed.
7. **Lighthouse → Progressive Web App / Installability** (or Chrome's
   install icon in the address bar): installable, no manifest/SW errors.
8. iOS: open in Safari (or responsive mode with an iOS UA) → install pill →
   hint text; in standalone (Add to Home Screen) the pill is hidden.

Playwright smoke (headless Chromium, 390×844):

- load `/` → wait for `navigator.serviceWorker.ready`, confirm cache
  `saber-shell-v1` contains `/index.html`, `/app.js`, `/questions.js`, fonts;
- `context.setOffline(true)` → `page.reload()` succeeds from the SW and the
  home hero renders; `page.goto('/?lang=es')` renders Spanish copy from cache;
- console has zero errors; `/api/health` offline returns the JSON fallback.
