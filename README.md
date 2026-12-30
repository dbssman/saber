# Saber — PoC (daily knowledge mix + live trivia groups)

A small, testable **web PoC** of the trivia concept picked from the 13-genre scan (`game-miner/studies/word-trivia/CONCEPTS.md`, concept #1) — mixing three formats in one 3-minute daily ritual, now with **live group sessions**:

| Format | Count/day | Reference feel | Scoring |
|---|---|---|---|
| **Trivia** (multiple choice) | 4 | Preguntados / Trivia Crack questions, without lives, duels or ad spam | +5 correct |
| **Estimate** (Fermi / magnitude) | 2 | Magnitudle-style daily estimation games | 0–5 by how close (within 1.15× = 5, 1.5× = 4, 2.5× = 3, 5× = 2, 10× = 1) |
| **Name one** (rarity) | 2 | Krillion / Pointless-style open prompts | 2–5 pts by answer rarity tier (common → deep cut) |

Max 40 points per day. Bilingual **EN / ES**, mobile-first, self-contained (self-hosted fonts, no external requests), **no build step, zero npm dependencies**.

## Branch & worktree (groups work lives here)

**This checkout is the `groups` branch**, checked out in its own worktree at `~/source/saber-groups`. The `main` branch at `~/source/saber` is the playable solo app and no longer carries groups code, so restyling/copy work on main and groups work here cannot collide. See [WORKTREES.md](WORKTREES.md) for the full rules.

```bash
cd ~/source/saber-groups
PORT=4180 node server.js    # http://127.0.0.1:4180 — static app + Groups API
npm test                    # logic + static/Groups API integration tests
```

Use a different port from main's server (main usually runs on `4173`). Share links use whatever origin you open the app on, so create/join from the URL your testers will use (`?group=CODE` joins a room).

## Run it

```bash
cd ~/source/saber-groups
node server.js            # http://localhost:4173 (or PORT=4180) — static app + Groups API
# or: npm start
```

- `server.js` is a zero-dependency Node server (built-ins only) that serves the folder **and** the `/api/groups` endpoints. It is required for **Groups & live sessions**.
- Static-only still works for the solo game (`python3 -m http.server 4173` or `file://`): the Groups screen then shows a friendly “server unreachable” message and everything else keeps working.
- The existing Tailscale proxy (`https://…:4174 → http://127.0.0.1:4173`) serves both static files and `/api` unchanged. Share links use whatever origin you opened the app on, so create/join from the Tailscale URL when playing across devices.

Dev helpers: `?date=2026-12-31` (another day's mix), `?lang=es|en`, `?reset=1` (wipe solo local state), `?group=CODE` (join a group; the app also adds it to the URL when you create/open one), `?ads=1|banner|native` (layout-only ad-slot mock on the result screen; default stays ad-free).

### Tests

```bash
node tests/logic.test.js    # pure logic + content integrity + matcher v2
node tests/server.test.js   # static server + Groups API end-to-end (ephemeral port, global fetch)
npm test                    # both
```

`server.test.js` needs Node 18+ (global `fetch`); the app server itself has no version-specific dependency.

## Follow-up pass (Dec 30, 2026)

- **Smooth rendering (no flicker):** `#app` is now updated by morphing the existing DOM in place (`paintApp` in `app.js`, used by `groups.js` via `window.SaberUI.morph`) instead of replacing `innerHTML` on every state change. Entrance animations are gated behind `#app.enter` (real screen/question transitions) and `#app.answered` (answer → feedback), so hint reveal, validation errors, fun votes, language switches and 1.5 s group poll updates no longer replay the card/option/topbar animations or reset focus/scroll. The simulated rewarded-ad countdown updates its number/button in place instead of rebuilding the modal each second (the modal used to re-slide every tick). Group errors are stored as i18n keys and re-translated on language switch.
- **Copy pass 2:** EN/ES strings polished again (natural Spain Spanish, “6-character code” instead of “6-letter” since codes can contain digits, “question” instead of “prompt”, `Mi amigo el gigante` for the Spain title of *The BFG*, tense/grammar fixes, clearer “Pulp Fiction” question, share copy). See commit `copy: natural EN/ES pass…`.
- **Ads & platform assessments:** [ADS_ASSESSMENT.md](ADS_ASSESSMENT.md) and [WEB_VS_NATIVE.md](WEB_VS_NATIVE.md). Layout-only ad placeholder mock is available on the result screen with `?ads=1` (or `?ads=banner` / `?ads=native`); default experience is ad-free and no network is contacted.

## What's new in v4

### 1. Look & feel — stronger, warmer editorial identity
- **Self-hosted Fraunces** variable serif (regular + italic, latin + latin-ext, ~280 KB in `fonts/`, two `@font-face` subsets). No external requests or CDN dependency. Body stays on the system UI stack.
- **Espresso “cover” cards:** the home hero, result, Dive Log and group-final screens are deep espresso gradients with warm glows, cream text and an orange italic accent line (“Know it. *Estimate it.* Name it.” / “Sábelo. *Estímalo.* Nómbralo.”); the **Groups CTA** on home is a forest-green cover with a live pulse.
- **Persimmon primary CTAs**, richer layered cards, unified stats strip, kind-coloured question cards (blue trivia / amber estimate / emerald name-one) with a top accent bar, tactile option rows, animated feedback badges, conic score rings, inline SVG icon set.
- **Motion:** staggered title lines, card entrances, option stagger, button sheen, badge pop, trophy pop, floaty hero glows, pulsing live dot, waiting dots — all disabled under `prefers-reduced-motion`.
- **Desktop:** ambient mesh backdrop + wider 520 px stage + pointer-hover states (lift, borders, shadows). **Mobile:** safe-area padding, tuned layouts down to 320–380 px, matrix/table overflow contained.
- Verified with scripted screenshots at **390×844** and **1440×900** (plus 320 px small-phone checks) on every surface (home EN/ES, play, feedback, suggestion, result EN/ES, Dive Log, stats, Blitz, modals, groups menu/lobby/live/reveal/final/rematch/error, including long group/player names) — zero console errors, zero page overflow. Local QA screenshots live in `shots/` (`50-v4…` to `94-v4…`), which is **git-ignored** (not part of a clean checkout).

### 2. Copy — rewritten in both languages (one warm, sharp, playful voice)
- All in-app UI copy now lives in **`i18n.js`** (`window.SABER_I18N`, EN + ES), including category names and aria/title labels (the static `<title>`/meta description in `index.html` stay English). Every string was rewritten: onboarding, hero, buttons, hints, feedback, results, share, Dive Log, stats, shop/ad demo, challenges, empty states, errors + the new groups strings. Spanish is idiomatic peninsular Spanish, not a translation (e.g. rank “Sabelotodo / Espabilado / Curioso / Novato”, tier 5 “Joya oculta”, “Tengo un código”).
- Every question, explanation, estimate hint, name-one prompt/hint and option in **`questions.js`** was rewritten with voice while keeping facts, IDs, answers, tiers and correct indices intact.
- **Share text** (`logic.shareText` + `app.js`): emoji grid + score + streak + a score-aware quip + call to action + app URL (EN/ES).
- Content integrity checks still pass (bilingual fields, unique IDs/answers, `>= 5` answers per prompt, tier bounds, exact counts).

### 3. “Name one” matcher v2 (`logic.js`)
A layered matcher with an explicit confidence threshold (accept ≥ 68, suggest ≥ 48), returning the best answer across EN, ES, `aliases` (and optional `synonyms`):

| Layer | Handles | Score |
|---|---|---|
| exact normalised | case, accents/diacritics, punctuation, special Latin (`ø ł đ æ œ ß þ …`) | 100 |
| compact exact | punctuation/spacing (`E.T.` = `ET`, `u.s.a.` = `usa`) | 99 |
| token set | **word order**, **articles/filler** (`the`, `a`, `el`, `la`, `de`, `of`, `and`…), **plurals/stems** (`guitars→guitar`, `boxes→box`) | 96 |
| token alignment | partial titles (`artificial intelligence` → *A.I. Artificial Intelligence*), exact extra context words (`munich film`), per-token typos on 5+ char tokens (1 edit; 2 on ≥8-char tokens) | 70–88 |
| whole-string edit | typos on compact forms (1 edit for ≥5 chars; 2 edits for ≥8 chars at ≤25%); digits must match, so `jaws 2` ≠ *Jaws* | 86 / 72 |
| distinctive prefix | `argentin` → Argentina (≥6 chars, ≥70% of the word) | 70 |

- **Abbreviations:** per-answer aliases (chemical symbols `He … Og`, `sax`, `uke`, `didge`, `RD`/`DR`, `BFG`, `AI`, `ET`, `Tintin`, `Raiders`, `Private Ryan`…) plus a small generic expansion map (`st→saint`, `mt→mount`, `usa→united states…`, `eeuu→estados unidos`, `ave`, `blvd`, `rd`, `dr`…).
- **Aliases/synonyms added** (~38): `Valencia`, `Rioja`, `Catalunya`, `Euskadi`, `Columbia`, `British Guiana`, `Fiddle`, `Mouth organ`, `Terra`, `Red Planet`, `Schindler`, `Artificial Intelligence`, `Violoncello`, chemical symbols, etc. Optional `synonyms` arrays are supported and included in integrity checks.
- **Suggestions:** `closestRarityName()` reuses the scorer plus a loose typo net (distance-2/3 guesses must share the first letter, so `banana` doesn't suggest Panama). The feedback card is now a **tappable “Did you mean X?” button** that accepts that answer.
- **Nonsense / wrong-domain rejected:** `Narnia`, `xyz`, `qqqqqq`, `asdfgh`, `banana`, `pokemon`, `pizza`, `qwerty`, `moon`/`sun`/`star` (not planets), `united states`/`puerto rico` (not on the official-Spanish list), `spain`/`france` (not communities), `star wars`/`nolan`, `oxygen`/`hydrogen` (not noble gases), plus short-word false friends (`cube` ≠ Cuba), sequels/years (`jaws 2`, `munich 2005`), and fuzzy context guesses (`french guiana` ≠ Guyana).
- **Tests added** to `tests/logic.test.js`: 323 canonical names round-trip (every EN/ES/alias/synonym maps back to its own answer) + assertions covering accents, word order, articles, abbreviations (domain + synthetic), plurals/stems, typos, aliases/synonyms, suggestions, rejection, match metadata, and EN/ES i18n key/placeholder parity.

### 4. Groups & live sessions (new feature)
Create a named room, share a **6-character code** or **invite link** (`?group=CODE`), and play a **host-paced live session** where everyone answers the **same 8 prompts** at the same time.

- **Create / join:** name + your name → room lobby. Copy code / copy invite link. Recent groups are remembered per device and reconnect automatically. Joining mid-session drops you into the current question; you can still answer it.
- **Lobby:** player list with host star, host picks the mix (**Classic 4·2·2** or **Naming 2·2·4**) and starts; non-hosts see a waiting state.
- **Live question:** identical mix and order for everyone (server-generated once). Trivia options, estimate input with unit, or name-one input with skip — same scoring as solo. After answering you see “Locked in” + who has answered; the host can reveal at any time. **Answers and points stay hidden until reveal.**
- **Reveal:** correct answer, your points and result row, every player's answer + points for that question, plus valid-name-one chips. Host advances to the next question (or sees the leaderboard on the last).
- **Final leaderboard:** winner headline (ties → “It’s a tie!”), ranked rows with score bars, a **question-by-question points matrix**, host actions **Play again** (same mix, new session) and **New mix**, and **Share group result** (your score + group + code + invite link).
- **Errors & resilience:** invalid/expired codes, name validation, group full (40), server unreachable (retry card), reconnect banner, a stale poll can’t overwrite newer state, optimistic locked state after answering.
- **Bilingual & styled** matching the rest of the app; verified with two isolated browser contexts (host + guest): create → join via link → start → both answer → reveal → finish 8 questions → leaderboard → share → rematch, plus the bad-code path.

#### Groups API (JSON, same origin)
| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/groups` `{name, hostName, preset?}` | anyone | create room → `{code, playerId, group}` |
| `POST /api/groups/:code/join` `{name, playerId?}` | anyone | join or reconnect → `{code, playerId, group}` |
| `GET /api/groups/:code?pid=` | anyone | poll public state (no unrevealed answers/points) |
| `POST /api/groups/:code/start` `{playerId, preset?, rematch?}` | host | new session (fresh mix or same mix for rematch) |
| `POST /api/groups/:code/answer` `{playerId, sessionId, qIndex, raw}` | player | submit one answer (server scores it) |
| `POST /api/groups/:code/reveal` `{playerId}` | host | reveal current question for everyone |
| `POST /api/groups/:code/next` `{playerId}` | host | next question, or finish → final leaderboard |
| `GET /api/health` | anyone | `{ok, app:'saber', groups, now}` |

#### Architecture (and honest tradeoffs)
- **`server.js`** (zero deps): static files + JSON API, **in-memory** `Map` of groups, 12 h inactivity TTL (polling refreshes it), max 40 players/group, 64 KB body cap with a proper 413 JSON response, hostile/malformed inputs rejected with 400/409. Host actions are checked against the creator's secret player ID, which is a 96-bit random bearer token stored only in `localStorage`; public room payloads expose a separate random **public player id** (`selfId` + `players[].id`) and never include bearer tokens, so reading the room state cannot be used to impersonate the host. A host cannot start a new session while one is still live (`session_active`). Scoring is **authoritative on the server** using the same `logic.js` / `questions.js` (including the new matcher and `parseNumber`).
- **`groups.js`** (client module): polls every 1.5 s (no WebSocket dependency, works through the Tailscale proxy), morphs state updates into `#app` in place via `window.SaberUI.morph` (same-view poll updates touch only changed chips/counts — no re-animation, focus/scroll preserved), toggles `#app.enter` only on screen/question/phase transitions, resets scroll only on those transitions, delegates its own events (`data-g`), and talks to `app.js` through a tiny `window.SaberUI` bridge so the solo game’s code paths are untouched. Network failures show the friendly “server unreachable” message for create/join/host actions; the reconnect banner clears as soon as polling recovers. `i18n.js` holds all strings.
- **Tradeoffs / limits:** rooms live in memory (they disappear if the server restarts), no accounts/auth beyond the host bearer token, no server-side leave/kick or host reassignment (leaving locally forgets the room and its recents entry; the player row stays until TTL/restart), no chat, no per-question timer (the host paces), and polling gives ~1.5 s worst-case latency instead of push. A production version would swap the store for SQLite/Postgres/Redis, add accounts + push, and add reconnect/presence cleanly — the API surface is small enough to keep.

## Existing features (kept working)
- **Daily mix** — 8 deterministic prompts from the local date; same for everyone; **Practice** random mix; **Blitz** 25 s/prompt timed practice; **Archive** replays the last 7 classic dailies without touching the streak.
- **Dive Log** — simulated crowd percentile (floored so ties never read 100%), score histogram, per-prompt crowd stats and name-one answer distributions; labelled simulated.
- **Mix Lab** — Classic 4·2·2 vs Naming 2·2·4; streak counts once per day either way; stats per mix.
- **Challenge a friend** — `?ch=28&chdate=…&chmix=…&chitems=…&chn=…` links; same exact mix for daily, archive, practice and Blitz (prompt ids encoded in the link, old links still fall back to the daily mix), win/lose/tie banner; copy falls back to a visible-link modal if the clipboard is blocked.
- **Streaks / repair / stats** — streak, best, days; streak repair via simulated rewarded ad; fun votes; local experiment stats + JSON export; simulated fair-monetisation shop and rewarded-ad hint flow.
- **Content** — 14 trivia · 12 estimate · 7 name-one prompts · **128 curated name-one answers** (plus ~38 added aliases/synonyms, 67 alias/synonym entries total), all bilingual. Facts remain PoC-curated (second editorial pass + sources before production).

## Architecture (files)

```
index.html   shell (one #app root, cache-busted script tags, inline SVG favicon)
styles.css   design system v4 (Fraunces @font-face, tokens, components, groups, motion, responsive)
i18n.js      EN/ES UI copy (window.SABER_I18N) — loaded before app.js
questions.js content bank (EN/ES) — SABER_DATA
logic.js     PURE logic: seeded mixes, number parsing, Fermi scoring, matcher v2, share text, Dive Log simulation
app.js       solo game: state + rendering + events (localStorage) + window.SaberUI bridge
groups.js    Groups & live sessions client (rooms, lobby, live session, leaderboard, polling)
server.js    zero-dependency Node static + Groups API server (npm start)
fonts/       self-hosted Fraunces woff2 (latin + latin-ext, regular + italic)
tests/       logic.test.js (logic + content + matcher + i18n parity) · server.test.js (static + API + public-id security integration)
shots/       iteration screenshots (v4 = 50-v4…94-v4)
```

## Known PoC limits (on purpose)
- Local-only solo state (localStorage); **groups are in-memory** on the server and reset on restart. No service worker/offline cache — the app is self-contained (no external requests) but still needs the server (or any static file host for solo) to load.
- Groups have no server-side leave/kick/host-transfer: leaving forgets the room locally but the player row remains in the room until the 12 h TTL/restart.
- Curated name-one lists: missing valid answers still score 0 → the suggestion button + tappable “Did you mean” + “Suggest this answer” mitigate it; production needs a validation/rarity pipeline. Partial tokens like `castilla` that match two communities (Castile and León / Castilla-La Mancha) resolve to the first list entry — deterministic, but ambiguous.
- Facts and funny copy are curated for the PoC; verify sources before production.
- Two languages, 33 prompts; daily mix repeats after roughly a week and groups always use 8 prompts from the same bank.
- No sound/haptics; accessibility basics only (big targets, `focus-visible`, reduced-motion, aria-live root, localized labels). The bright persimmon primary buttons are still below 4.5:1 white-text contrast on their top gradient stop.
- `shots/` QA screenshots are git-ignored, so a fresh clone has code/tests only.

## Product direction

See [ROADMAP.md](ROADMAP.md) for the evidence-based backlog. v4 ships **live groups**, matcher v2, the copy pass and design v4; next up are persistence/accounts for groups, more content per language, and real (non-simulated) crowd data.
