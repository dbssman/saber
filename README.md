# Saber — PoC (daily knowledge mix)

A small, testable **web PoC** of the trivia concept picked from the 13-genre scan (`game-miner/studies/word-trivia/CONCEPTS.md`, concept #1) — mixing three formats in one 3-minute daily ritual:

| Format | Count/day | Reference feel | Scoring |
|---|---|---|---|
| **Trivia** (multiple choice) | 4 | Preguntados / Trivia Crack questions, without lives, duels or ad spam | +5 correct |
| **Estimate** (Fermi / magnitude) | 2 | Magnitudle-style daily estimation games | 0–5 by how close (within 1.15× = 5, 1.5× = 4, 2.5× = 3, 5× = 2, 10× = 1) |
| **Name one** (rarity) | 2 | Krillion / Pointless-style open prompts | 2–5 pts by answer rarity tier (common → deep cut) |

Max 40 points per day. Bilingual **EN / ES**, mobile-first, self-contained (self-hosted fonts, no external requests), **no build step, zero npm dependencies**.

> **Branches / worktrees:** this checkout (`main`, `~/source/saber`) is the playable solo app. The live **Groups** work lives on the `groups` branch in its own worktree at `~/source/saber-groups` so copy/UI work here and groups work cannot collide. See [WORKTREES.md](WORKTREES.md) for how to run/preview each branch and the rules for porting shared fixes.

## Run it

```bash
cd ~/source/saber
node server.js            # http://localhost:4173 — static app (+ /api/health)
# or: npm start
```

- `server.js` is a zero-dependency Node static server (built-ins only). Any static host works too.
- Groups & live sessions are not part of `main` — run the `groups` branch worktree for `/api/groups` and `groups.js` (`cd ~/source/saber-groups && PORT=4180 node server.js`; see [WORKTREES.md](WORKTREES.md)).

Dev helpers: `?date=2026-12-31` (another day's mix), `?lang=es|en`, `?reset=1` (wipe local state), `?ads=1|banner|native` (layout-only ad-slot mock on the result screen; the default app has no ads and makes no external requests).

### Tests

```bash
node tests/logic.test.js    # pure logic + content integrity + matcher v2 + i18n parity
node tests/server.test.js   # static server + /api/health (solo main)
npm test                    # both
```

`server.test.js` needs Node 18+ (global `fetch`).

## Follow-up pass (Dec 30, 2026)

### 1. Smooth rendering — odd re-renders/flicker fixed
- **Cause found live (Playwright, 390×844) + in code:** `render()` replaced the whole `#app` with `innerHTML` on every state change, and every entrance animation was unconditional (`#app > *`, `.opt`, `.fb`, `.score-ring`, …). So hint reveal, a validation error while typing, a fun vote, or a language switch replayed the card/option/topbar animations and rebuilt the DOM. The simulated rewarded-ad modal was also rebuilt from scratch every second of its countdown, replaying its fade/slide each tick. (On the `groups` branch, the 1.5 s poll repainted the entire room on any state change, so another player joining/answering replayed every animation too.)
- **Fix:** `app.js` now morphs the existing DOM in place (`paintApp` + `morphChildren`) and only touches changed nodes — inputs keep focus/value/selection, scroll stays put, and running animations don't restart. CSS entrance animations are scoped to `#app.enter` (real screen/question transitions) and `#app.answered` (the answer→feedback step); the topbar no longer re-enters on every question. The ad countdown updates only its number/button text. `formError` stores an i18n key so language switches re-translate it.
- **Verified at 390×844:** hint flow → only 15 changed nodes, 0 app animations (was 52 nodes / 8 animations); invalid estimate → 0 animations, value + focus preserved (was 8 animations / 94 nodes); answer → only feedback badge/box animate; next question → only question area animates; language switch + fun vote → 0 animations / 0 DOM replacements; modal countdown → one fade/slide total. Zero console errors.

### 2. Copy & spelling pass 2 (EN + ES)
Reviewed every UI string (`i18n.js`), the content bank (`questions.js`), share copy (`logic.js`) and `index.html`; fixed grammar, literal translations, facts and consistency:
- ES: natural Spain phrasing (“De media…”, “lo bordas”, “Ni idea — pasar”, “Tu estimación”, “Esta vez no”, “¿Mantienes tu racha… con un anuncio demo?”, “la comunidad” instead of literal “la multitud”, “Respuestas más repetidas”, “comodines para no perder la racha”, “Ya hay una sesión en vivo activa…”), unified “pregunta” (not “reto/prompt”), mode name “Nombra uno”.
- EN/ES facts & clarity: “6-character code” (codes can contain digits, not just letters), trivia categories no longer claim “six” (13 categories exist), “Who directed Pulp Fiction?” instead of the ambiguous “behind the camera”, clearer egg etymology, “how many Earths would it take to match it?”, Spain title *Mi amigo el gigante* for *The BFG* (old title kept as alias), “Only for the demo” etc.
- Share text ES mid-tier quip rewritten; “Monetisation demo” → “Shop & ads demo” / “Demo de tienda y anuncios”; tie → “¡Empate!”; fun yes → “👍 Guay”.
- Existing content-integrity, matcher and i18n parity tests still pass (216 solo keys EN/ES).

### 3. Ads assessment + flag-gated layout mock
See [ADS_ASSESSMENT.md](ADS_ASSESSMENT.md) for the full assessment (formats, placements, page-weight/privacy impact, web/PWA vs packaged app, rollout + kill criteria). Short version: keep the default ad-free; best first formats are opt-in rewarded video (hint/streak repair) and a height-reserved banner at the bottom of the result screen; direct-sold “sponsored question” cards are the best brand fit; avoid interstitials and never interrupt a question/Blitz; real ad SDKs add 150–500 KB+ JS + consent/tracking obligations.

Layout-only mock (no network, no SDK) is available for judging on the result screen:
- `?ads=1` — both slots · `?ads=banner` — banner between rounds · `?ads=native` — sponsored question card. Omit the flag for the normal ad-free experience.
- Strings are in `i18n.js` (`adSlot*`), styles in `styles.css` (`.ad-slot*`), markup in `renderResult()` (`app.js`).

### 4. Web/PWA vs packaged app vs rebuild
See [WEB_VS_NATIVE.md](WEB_VS_NATIVE.md). Recommendation: **stay web-first (PWA)** and, when store distribution/rewarded ads/IAP justify it, wrap the same code with **Capacitor** (AdMob + Play Billing); do **not** rebuild in a game engine/native stack. The app is ~180 KB of dependency-free code + ~280 KB self-hosted fonts, DOM/CSS is ideal, share/challenge links are URL-native, and groups already use a plain same-origin JSON API.

## Existing features (kept working)
- **Daily mix** — 8 deterministic prompts from the local date; same for everyone; **Practice** random mix; **Blitz** 25 s/prompt timed practice; **Archive** replays the last 7 classic dailies without touching the streak.
- **Dive Log** — simulated crowd percentile (floored so ties never read 100%), score histogram, per-prompt crowd stats and name-one answer distributions; labelled simulated.
- **Mix Lab** — Classic 4·2·2 vs Naming 2·2·4; streak counts once per day either way; stats per mix.
- **Challenge a friend** — `?ch=28&chdate=…&chmix=…&chitems=…&chn=…` links; same exact mix for daily, archive, practice and Blitz (prompt ids encoded in the link, old links still fall back to the daily mix), win/lose/tie banner; copy falls back to a visible-link modal if the clipboard is blocked.
- **Streaks / repair / stats** — streak, best, days; streak repair via simulated rewarded ad; fun votes; local experiment stats + JSON export; simulated fair-monetisation shop and rewarded-ad hint flow.
- **Content** — 14 trivia · 12 estimate · 7 name-one prompts · 128 curated name-one answers (plus aliases/synonyms), all bilingual. Facts remain PoC-curated (second editorial pass + sources before production).

## Architecture (files)

```
index.html   shell (one #app root, cache-busted script tags, inline SVG favicon)
styles.css   design system v4 (Fraunces @font-face, tokens, components, motion, responsive, ad-slot mock)
i18n.js      EN/ES UI copy (window.SABER_I18N) — loaded before app.js
questions.js content bank (EN/ES) — SABER_DATA
logic.js     PURE logic: seeded mixes, number parsing, Fermi scoring, matcher v2, share text, Dive Log simulation
app.js       solo game: state + morphing renderer + events (localStorage)
server.js    zero-dependency Node static server (+ /api/health)
fonts/       self-hosted Fraunces woff2 (latin + latin-ext, regular + italic)
tests/       logic.test.js (logic + content + matcher + i18n parity) · server.test.js (static + health)
ADS_ASSESSMENT.md · WEB_VS_NATIVE.md · WORKTREES.md
```

Groups client/server/API/tests are on the `groups` branch (`~/source/saber-groups`).

## Known PoC limits (on purpose)
- Local-only state (localStorage). No service worker/offline cache yet — the app is self-contained (no external requests) but needs a static server to load; adding `manifest.webmanifest` + a tiny cache-first service worker is the cheap PWA next step.
- Curated name-one lists: missing valid answers still score 0 → the suggestion button + tappable “Did you mean” + “Suggest this answer” mitigate it; production needs a validation/rarity pipeline. Partial tokens like `castilla` that match two communities resolve to the first list entry — deterministic, but ambiguous.
- Facts and funny copy are curated for the PoC; verify sources before production.
- Two languages, 33 prompts; daily mix repeats after roughly a week.
- No sound/haptics; accessibility basics only (big targets, `focus-visible`, reduced-motion, aria-live root, localized labels). The bright persimmon primary buttons are still below 4.5:1 white-text contrast on their top gradient stop.

## Product direction

See [ROADMAP.md](ROADMAP.md) for the evidence-based backlog. v4 shipped matcher v2, the copy passes and design v4; live groups are developed on the `groups` branch. Next up: persistence/accounts and real (non-simulated) crowd data for the solo app, more content per language, and PWA polish.
