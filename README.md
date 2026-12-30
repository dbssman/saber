# Saber — PoC (daily knowledge mix)

A small, testable **web PoC** of the trivia concept picked from the 13-genre scan (`game-miner/studies/word-trivia/CONCEPTS.md`, concept #1) — with a twist: it mixes three formats in one 3-minute daily ritual:

| Format | Count/day | Reference feel | Scoring |
|---|---|---|---|
| **Trivia** (multiple choice) | 4 | Preguntados / Trivia Crack questions, without lives, duels or ad spam | +5 correct |
| **Estimate** (Fermi / magnitude) | 2 | Magnitudle-style daily estimation games | 0–5 by how close (within 1.15× = 5, 1.5× = 4, 2.5× = 3, 5× = 2, 10× = 1) |
| **Name one** (rarity) | 2 | Krillion / Pointless-style open prompts | 2–5 pts by answer rarity tier (common → deep cut) |

Max 40 points per day. Bilingual **EN / ES**, mobile-first, offline-capable, no dependencies, no build step.

## Run it

```bash
cd ~/source/saber
python3 -m http.server 4173
# open http://localhost:4173
```

(`file://` also works, but `localhost` enables clipboard/share and is the right way to test.)
Dev helpers: `?date=2026-12-31` (test another day's mix), `?lang=es|en`, `?reset=1` (wipe local state).

Tests (pure logic + content integrity): `node tests/logic.test.js`

## Look & feel (design v3)

- Warm "paper" palette, serif display headings (Iowan/Palatino/Georgia), layered card shadows, soft ambient glows.
- Hand-drawn-style inline **SVG icon set** (no font-dependent glyphs) shared across chips, buttons, stats, hints and feedback.
- **Play:** segmented 8-step progress bar, score pill, option letter keys with correct/wrong fills, focused input with inline unit chip, amber hint callout, gold Blitz timer that turns red under 10 s.
- **Result:** animated conic-gradient **score ring**; Dive Log gets a matching green percentile ring, highlighted histogram bucket and share bars.
- **Home:** two-line Mix Lab selector (`Classic 4·2·2` / `Naming 2·2·4`), icon stat tiles, archive day badges, bottom-sheet modals with drag handle.
- Subtle staggered entrance motion, tactile press states, `focus-visible` rings and `prefers-reduced-motion` support.
- Fixed display edge cases: simulated crowd shares now read `5.2%` / `<1%` (never a misleading `0%`), percentile is floored so ties never show `100%`.

## PoC v2 — what's new (implemented from the trends brief)

- **Dive Log** (`Open dive log →` on any result): simulated percentile ("you outscored X% of simulated players"), score histogram, and per-prompt crowd stats — % who got each trivia question right, % who came within 2× on estimates, and the **answer distribution for every Name-one prompt** (your answer highlighted, top answers with shares). The crowd is **simulated client-side** from seeded assumptions + curated rarity weights (no server yet; labelled as simulated).
- **Mix Lab (A/B):** switch the daily between **Classic 4 trivia · 2 estimate · 2 name-one** and **Naming 2 trivia · 2 estimate · 4 name-one**; both count for the streak once per day and results are tracked per mix.
- **Challenge a friend:** creates a link like `?ch=28&chdate=2026-12-30&chmix=naming&chn=Dani`; the friend plays the same mix (even from a past date) and sees "You win by X / lose by X".
- **Archive:** replay the last 7 daily mixes (Classic) without touching the streak.
- **Blitz · 25 s:** optional timed practice — countdown bar per prompt, auto-submit with "Time's up" at zero.
- **Answer quality:** tolerant Name-one matching (accents, aliases, whole-word containment, one-character typos), "Did you mean…?" hints, **Suggest this answer** (stored locally for review).
- **Fun vote** after each run (👍/👎) and a **Stats & data** screen (runs, dailies, shares, challenges sent/won, hints, dive logs, suggestions, daily scores & fun rate per mix, recent runs, **export JSON**) so the experiment is objectively measurable.
- **Fair Play bundle** (€12.99 one-time: remove ads + 10 hints + full archive) added to the simulated store next to Remove-ads and Club.

Navigation: home → Mix Lab / Daily / Practice / Blitz / Archive / Stats; result → Dive log / Challenge / Share / Fun vote.

## What's in the PoC

- **Daily mix** — 8 prompts (4 trivia · 2 estimates · 2 name-one), deterministic from the local date; same mix for everyone; **Practice** mode gives a random mix.
- **No lives, no timers, no forced ads.** You can stop and come back (state is saved per question while the tab lives; completed daily result is persisted in `localStorage`).
- **Streak + best + days** stats, saved locally. Missed yesterday with a streak of 2+? The results screen offers a **streak repair via a simulated rewarded ad**.
- **Feedback** after every prompt: correct answer, explanation, your guess vs actual with error factor, rarity tier + valid-answers cloud.
- **Share** result as an emoji grid (`🟩🟨⬜`) + score + streak.
- **Fair-monetisation demo** (clearly labelled *simulated* — no real payments/ads):
  - opt-in **rewarded ad** for a hint (3 s countdown) — trivia: 50/50; estimate: range hint; name-one: rare-answer hint;
  - **Remove ads · €4.99 one-time** and **Saber Club · €5.99/mo** offers (simulated purchases → "PoC demo only" sheet).
- **Language toggle** EN ↔ ES (all questions, prompts, UI and share text are bilingual).

## Content

- **14 quiz questions** (geography, science, Spain, film & TV, music, sport, history, space) with explanations.
- **12 estimate questions** (space, biology, Spain, time, everyday, landmark) with real values, sources-in-text and hint ranges.
- **7 name-one prompts** with **140 curated valid answers**, each with a rarity tier (South America countries, Spanish autonomous communities, noble gases, Spielberg films, musical instruments, Spanish-speaking countries, planets/dwarf planets).
- Content lives in `questions.js` as plain data (`SABER_DATA`) — the port to a mobile engine can export the same JSON to a content DB/remote config.

## Why these three formats

From the `word-trivia` study (heuristic-baseline, directional): incumbents are weakly loved (avg ★ 2.71, 52.6% negative) and the #1 complaint is **ads** (`ad_frequency` 14.1%; Trivia Crack 24.2%), followed by popups and subscription creep. Our wedge is **trust**: few, opt-in ads; honest one-time remove-ads; no lives/paywalls; short sessions. Adding **estimation** (low-content, very replayable, "you can't Google it") and **rarity naming** (Krillion-style virality; open-ended, shareable) gives two hooks the classic quiz apps don't have, while keeping the daily habit + shareable result of Wordle-style games.

## Architecture (meant to port)

```
index.html   shell (one #app root)
styles.css   mobile-first design system (CSS variables)
logic.js     PURE logic: seeded daily mix, number parsing, Fermi scoring, rarity matching, share text (browser + Node)
questions.js content bank (EN/ES) — SABER_DATA
app.js       state + rendering + events (localStorage), no framework
tests/       node tests/logic.test.js
```

For the mobile engine (Godot / Unity / Phaser — my suggestion: **Godot 4**, small 2D UI-heavy game, exports to Android/iOS/Web):
- `logic.js` functions map 1:1 to engine utility functions; `questions.js` → JSON resource/remote config.
- Port order: Daily Mix screen → quiz flow (3 prompt widgets) → result/share → streak/repair → store + rewarded-ad SDK (AdMob/Unity LevelPlay) → Play Billing (remove-ads product + subscription) → analytics events (`session_start`, `prompt_shown`, `prompt_answered`, `hint_granted`, `ad_rewarded`, `purchase`, `share_clicked`, `streak_broken`).
- Before publishing: Google Play closed test 12 testers × 14 days (personal account) or org account (D-U-N-S), privacy policy, Data safety form, content rating (Teen/13+ to keep Families ad rules out), Billing Library 8+, target API 36, odds-free deterministic IAP.

## Known PoC limits (on purpose)

- Local-only state (localStorage); no accounts, no backend, no analytics, no real payments/ads.
- Curated answer lists for name-one prompts (a missing valid answer scores 0 and shows "not in our list" — production needs a generation/validation pipeline or loose acceptance + rarity estimate).
- Facts are curated for the PoC and should get a second editorial pass + sources before production (Spanish INE population 2025, etc.).
- Only two languages, ~33 prompts total; the daily mix repeats after ~8 days (trivia bank cycles).
- No sound/haptics yet; accessibility basics only (big targets, contrast, aria-live on root).

## Product direction

See [ROADMAP.md](ROADMAP.md) for the evidence-based backlog (dive log, friend challenge, more name-one, archive/blitz, answer quality, Fair Play bundle) derived from `../game-miner/studies/daily-trends/TRENDS_BRIEF.md`.
