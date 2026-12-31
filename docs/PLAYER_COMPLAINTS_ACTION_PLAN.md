# Saber — player complaints review, Saber mapping & action plan

**Status:** review + action plan, 2026-12-31 · **Baseline:** `main` @ `f06d69a` (v1.5.0)
**Research briefs:** [`docs/research/`](research/README.md) · **Architecture:** [`ARCHITECTURE.md`](ARCHITECTURE.md) · **Decisions:** [`DECISIONS.md`](DECISIONS.md)

This document answers three questions: what players of trivia and knowledge games
actually complain about, where Saber's current code/content/design stands against
each complaint, and what we will do about it — with priorities, owners, acceptance
criteria and guardrails so the same mistakes do not ship.

---

## 1. Executive summary

Saber starts from a strong position: a deterministic untimed daily ritual, explanations,
EN/ES parity, offline PWA, server-authoritative live groups and a sourced 254-item
bilingual bank. The category's wedge, however, is **trust**, and the audit found several
places where Saber currently breaks its own promise or would repeat known mistakes:

**Top findings that change the plan**

1. **Answer/scoring bugs that players will notice on day one.** `parseNumber` reads
   `"42.195"` and `"42,195"` as `42,195`, so the exact marathon answer scores **0/5**
   (`public/logic.js:585-627`; item `num-draft-e1e9477f`). The sizing slider starts at
   the geometric mean, so submitting untouched averages **4.14/5** across the 22 sizing
   items (17/22 score 4–5, 9 score 5; `public/app.js:1129-1131`).
2. **Rarity matching both rejects valid answers and accepts wrong ones.** `rar-05`
   ("Name a musical instrument") rejects *triangle*, *recorder* and *tuba* but accepts
   **"organ" as Harmonica** via the alias *Mouth organ*. Four published facts are
   duplicated with conflicting rarity tiers (`rar-12`/`rar-draft-50b319ff`), seven rarity
   prompts cannot reach the advertised 5 points, and several answer lists are sparse.
3. **The daily rotation repeats and is retroactively mutable.** Classic uses only
   153/254 items; a 365-day simulation gives **960 ≤7-day repeat pairs, 159 consecutive-day
   repeats**; across all four presets **283/365 days** contain a cross-preset duplicate;
   adding one item rewrites all 8 slots of historical daily mixes.
4. **Copy and behaviour contradict each other.** The hero promises "no ads" / "sin
   anuncios" while every hint and streak repair opens a 3-second **"simulated rewarded
   ad"** modal and increments `adsToday` (`public/app.js:2172-2270`), and the result screen
   permanently shows a priced **demo shop** (€4.99 / €5.99/mo / €12.99) whose features do
   not exist (`public/app.js:1778-1789`).
5. **Sources are invisible and feedback is one-sided.** All 254 items carry `source` /
   `sourceTitle`, but the UI never renders them (`public/app.js:1281`); only rarity has
   a suggestion path, and there is no "report this question" action for any kind.
   Reviewers call the lack of a report channel a trust breaker.
6. **Provenance is nominal.** All 254 items were bulk-stamped `reviewedBy: "Saber
   Editorial"` on the same date; only 4/254 have `asOf`/`reviewAfter`; Wikipedia supplies
   47% of sources overall (81% of `mc`, 63% of `magnitude`).
7. **Sync can lose progress.** A repaired streak is undone by `recomputeProgress` on the
   next remote merge (`public/app.js:2384-2415`); replaying the daily can locally
   overwrite a higher same-day score; `dailyResults` is keyed by date only.
8. **Localisation is strong in copy but leaks at the edges.** 469/469 EN/ES keys match
   and ES is idiomatic Spain Spanish, but the manifest is static `lang:"en"`, the offline
   shell serves an English head, and the SEO FAQ still describes only the old 4·2·2 mix.
9. **Accessibility and legal/ops are not launch-complete.** Modals lack `role="dialog"`,
   focus trap and Escape; `#app` is entirely `aria-live="polite"`; legal pages, retention
   cleanup, backups/restore drill and live Google OAuth are still pending; rate limiting
   exists only on suggestions.
10. **Research evidence is consistent across all four areas.** Valid-answer rejection
    (24.2% of Farout reviews; 9.3% of the Play clone sample), ambiguous scope/units/dimension
    (Wits & Wagers, How Many, size apps), asymmetric/unexplained scoring (Magnitudle's
    2026 scoring rewrite), ads/paywalls (ads in ~48% of word-trivia reviews; clone
    paywall complaints in 36.9% of Farout reviews), timer stress, AI-slop perception
    (16.7% of the Play clone sample), repeats, US-centric prompts and stale facts recur
    everywhere. Players reward learning, sharing, rarity flex and fair one-time pricing.

**Plan shape:** 9 P0 launch blockers, 12 P1 trust/quality workstreams, 8 P2
post-retention experiments — 29 actions with role-based owners (current solo team:
Dennis is interim DRI for every role), effort estimates, acceptance criteria and a
traceability matrix. Nothing in this document was implemented by this review; the
only commits are documentation.

---

## 2. Method and evidence base

| Input | What it is | Limits |
|---|---|---|
| [`research/trivial-pursuit.md`](research/trivial-pursuit.md) | Trivial Pursuit + adjacent Trivia Crack evidence (4,947 App Store and 13,544 Play review samples, press, local 1,000-review dataset) | No current official Trivial Pursuit mobile app; Trivia Crack is labelled adjacent; review slices skew negative |
| [`research/fermi-estimation.md`](research/fermi-estimation.md) | Fermi/estimation games, Wits & Wagers, How Many, 1% Club, HN Fermi game, case-prep and pedagogy | Dedicated Fermi apps have 0–5 ratings; evidence is adjacent; Reddit snapshot cut by rate limits |
| [`research/magnitudes-scales.md`](research/magnitudes-scales.md) | Magnitudle/Size It Up, Universe in a Nutshell, Scale apps, Higher or Lower (~1,580 App Store + ~2,375 Play reviews) | Daily size cohort is new (16 written App Store reviews); Magnitudle has no Play review text |
| [`research/krillion.md`](research/krillion.md) | Krillion + Farout and other clones (coded Farout n=149, Play clone n=54, live RSS, 281 Reddit comments, press, krillion.io FAQ) | Clone RSS thin; Reddit only Oct 6–10 2026; no TikTok/YouTube mining |
| Code/content audit (read-only, at `f06d69a`) | File:line map + computed bank/scoring/rotation stats over `content/bank/*.json`, `public/questions.json`, `public/logic.js`, `public/app.js`, `scripts/questions/*` | Static audit; live deployment state taken from docs/repo, not production access |

**Verification performed for this review (numbers reproduced):** bank = **254**
published items (`mc 62 · multi 57 · numeric 22 · magnitude 35 · sizing 22 · rarity 56`,
all 13 categories represented, 122 originals + 132 promoted drafts); `parseNumber("42.195")
= 42195`; untouched sizing average **4.14/5** (9×5, 8×4, 4×3, 1×2); `rar-05` `organ` →
Harmonica while triangle/recorder/tuba → null; Classic 365-day simulation: 153 distinct,
2,920 appearances, 960 ≤7-day repeat pairs, 159 consecutive-day repeats; all four presets
overlap on 283/365 days; 7 rarity prompts never reach 5 points; published duplicate facts
`mag-18`↔`mag-draft-870cfd03`, `mul-07`↔`mul-draft-1498389b`,
`rar-14`↔`rar-draft-2665344d` (Arabic tier 3 vs 4), `rar-12`↔`rar-draft-50b319ff`
(Lanzarote 3 vs 2, La Palma 4 vs 3, El Hierro 5 vs 4; extra La Graciosa).

**Reading counts:** review samples are self-selected and mostly recent/most-helpful;
percentages describe complaint vocabulary, not prevalence. Where a count is a manual
coding of a small dataset (e.g. Farout n=149), treat it as directional.

---

## 3. What players complain about across the category

### 3.1 Recurring complaints (synthesised across all four briefs)

| # | Complaint | How it shows up | Severity | Strongest evidence |
|---|---|---|---|---|
| C1 | **Wrong, ambiguous, outdated answers** | Inaccurate facts, multiple defensible readings, missing timeframe/scope, stale figures; no report path | **High** | Trivial Pursuit 2024 Family Edition NATO error + Hasbro "errors can slip through" (TP brief §3.1); TP Infinite "suspicious question/answer pairing"; Trivia Crack 99/2,665 iOS reviews match error patterns (12% of Premium sample); How Many 51/397 reviews match wrong-answer wording; Magnitudle/Scale stale-figure reviews (UY Scuti, 2022 data) |
| C2 | **Valid answers rejected / narrow answer banks** | Correct-but-unlisted answers score 0; answers judged by hidden, inconsistent definitions; sparse vocabulary | **High** | Farout **36/149 (24.2%)**, Play clone **5/54 (9.3%)**; ~14/200 r/Krillion comments; Krillion FAQ admits "because I didn't find it, sorry"; How Many accepts "5" for basketball team; Wits & Wagers missing units/scope |
| C3 | **Ambiguous prompts: missing scope, units, dimension** | "basketball team" roster vs court; "how many times bigger" 2× vs 3×; "size" means height vs length vs mass; global vs US vs Spain | **High** | Wits & Wagers thread quotes; How Many symphony orchestra 50–80 vs 50; Magnitudle/How Big DE review "Größe meint immer Höhe"; StackExchange on "three times bigger" |
| C4 | **Scoring opacity & unfairness** | Unexplained tolerance bands, asymmetric percentage error, near-free points, luck > skill, wild guesses winning | **High** | Magnitudle 22 Oct 2026 rewrite: 5 m vs 10 m = 45 pts while 20 m = 21 → symmetric multiplicative 33; Show HN Fermi game changed ±10% → ±20% mid-launch and players objected; How Many "closest guess vs bots"; Hidden bands |
| C5 | **Locale/number/unit input failures** | Decimal vs thousands separators, spaces truncating numbers, `mil millones` vs `billón`, missing metric/imperial toggle, unreadable notation | **High** | Show HN: Spanish keyboard `99999` → `99.999` → `99`, space separator truncated `1 000` → `1`; How Many `12` → `2`, `316` → `3164`; Scale apps request ft/mi/AU/ly |
| C6 | **Repeats & thin pools** | Same question within days/same round, "unlimited" that runs out, small banks per kind/category | Med–High | TP Live! 2 "STILL are repeat questions"; Trivia Crack "same question four times in one round"; Show HN Fermi game repeated five times in a row after ~10 plays; Know-it-all repeats by game 2; Krillio "repeats almost every game" |
| C7 | **Ads, upsell, paywalls, subscription creep** | Ads after answers, forced ads, mid-round ads, waits/lives, high-priced subscriptions, paying users still nagged, pay-to-win | **High** | Word-trivia ads in **48.1%** of reviews (1,061 negative vs 184 positive); Trivia Crack "Wrong answer? Ads. Right answer? Ads."; Farout **55/149 (36.9%)** monetisation complaints (24/40 one-star), $40/yr; Play clone "If it were a one time purchase…"; Krillion "wait 9 hrs" clone |
| C8 | **Timers & pressure** | Timer starts before long prompts are readable; 25 s stress; rejected answers burn the clock; tiny fonts | Medium | Daily Themed Crossword timer mentions 4.8% (24 negative); 1% Club "Timer shouldn't start when question populates"; Reddit "scramble to delete it"; Farout "only give me 2 seconds added" |
| C9 | **AI-sounding copy, AI art, lazy content** | "AI slop" perception kills trust; generated questions without review; generic art | Med–High | Play clone **9/54 (16.7%, 7×1★)** AI-slop/AI-art; Farout 7/149 (4.7%); Trivia Crack "packed to the brim with ai slop"; TP Infinite AI mode + flagging plea; one player wants AI used to *filter* repeats, not author |
| C10 | **Difficulty swings & unlabeled difficulty** | "Impossible or kindergarten"; opaque rarity tiers; free points on easy widgets; unused difficulty metadata | Medium | Trivia Crack "either impossible or geared towards a kindergartener"; TP Master Edition WIRED "some obscure, others very easy"; Brillion rarity "rank is not good at all" |
| C11 | **Localisation & regional bias** | US-centric facts, Spain vs LatAm, English leaking into Spanish mode, untranslated film titles/object names, no Spanish option | **High** (EN/ES) | GameSpew Live! 2 "geared more towards an American audience"; Trivia Crack ES "preguntas sobre personajes que no se conocen en España… inglés en los retos"; Storyboard18 Krillion "how American-centric"; Size It Up ES "sólo en inglés, necesitamos español"; magnitudle.com lacks Spanish |
| C12 | **Stale / undated facts** | Changing figures (population, records, seasons, "largest star") age silently | **High** | How Many NFL 17-game season, Apollo 17; Higher or Lower "data from at least 2022"; Scale "UY Scuti no longer largest"; fermi.gg key "1.3× out" |
| C13 | **Thin explanations / hidden rules** | Only a number, explanation vanishes, no working/chain, no first-run how-to-play | Med–High | How Many/1% Club "throws away the answer before you can figure out why"; Universe in a Nutshell "very little information about the objects"; Show HN "automatically showing How to Play" |
| C14 | **No report channel / weak provenance** | Can't report a bad question; no sources; reviewer label nominal; suggestions unmoderated | Med–High | Trivia Crack "doesn't give me a way to report the question"; TP "Can not report wrong answers or bad questions"; Krillion relies on suggestion emails; Saber audit: sources never rendered, no report action |
| C15 | **Multiplayer/social bugs, bots, sync loss** | Broken online play, fake opponents/bots, wrong-winner, progress lost on sync, no friends/leaderboard | Med–High (social) | TP Live! "online feature does not work 99% of the time"; Trivia Crack "playing bots 75% of the time"; Brillion bots farming; Reddit "lost all mine and can't sync"; Krillion Trivia "scores not being recorded" |
| C16 | **Accessibility gaps** | Sliders imprecise/unusable with AT; no screen-reader support; accidental edits; keyboard traps | Medium (under-measured) | NN/g & W3C slider warnings; Universe in a Nutshell "lacks any real accessibility options"; Perfect Size! "size changed on check"; audit: modals lack dialog semantics/focus trap |

### 3.2 What players love (preserve and amplify)

- **Learning something every day** — explanations and facts are a stated positive
  (Globle "everyday facts", word-trivia learn/facts 9.3%; Krillion "super fun and
  educational").
- **A shared daily ritual + comparing scores** — Wordle/NYT daily habit; Farout 13/149
  reviews mention competing with family/friends; "comparing scores with friends" is the
  most repeated love in Krillion-style reviews.
- **Rarity flex & dive log** — percentiles, score curve, answer distributions and
  deep-cut status are the screenshot moment (Krillion 1.5M+ TikTok clips; Farout 12.1%
  rarity/points mentions).
- **No default timer, no lives, no forced ads** — Saber already matches this; it is a
  differentiator against Trivia Crack/DTC/crossword apps.
- **Fair one-time pricing** — reviewers say they would buy a one-time unlock but reject
  subscriptions and waits.
- **Couch/family play and good localisation** — Live! 2 Castilian dub praised; family
  and adult/family splits loved.

---

## 4. How Saber maps today (verified against code & content)

### 4.1 Where Saber is already strong

| Strength | Evidence |
|---|---|
| Untimed daily by default; Blitz is opt-in 25 s practice only | No timer in daily/practice/archive/groups; `app.js:15,1331-1358` |
| Explanations on every non-rarity item, bilingual, human-edited | 198/254 items have `explain`; copy rewrite commits `f1323e3`, `741d9ff`; `app.js:1281` |
| Six kinds with distinct scoring and 0–40 fixed scale across client/sync/DB | `lib/logic.js` scoring functions; `src/sync.js`; `daily_results` CHECK 0–40 |
| Factor-symmetric multiplicative bands for magnitude (1.15×/1.5×/2.5×/5×/10×) | `logic.js:702-711`; `magFactor = max(g/a, a/g)` |
| Locale-aware number grammar and unit conversions (EN/ES separators, suffixes, fractions, sci notation, 6 dimensions) | `logic.js:533-697,1013-1058`; `docs/ANSWER_UNITS.md` |
| 469/469 EN/ES i18n key parity; idiomatic Spain Spanish; no emoji UI icons | `public/i18n.js`; audit |
| Source metadata on all 254 items; 23 domains; 222 URLs; 132 factKeys; strict validator/rework/build | `scripts/questions/*`; `content/bank/*.json` |
| Offline-first PWA with app-shell precache, update/install UX, offline solo play | `public/sw.js`, `public/pwa.js`, `docs/PWA.md` |
| Server-authoritative groups with secret/public id split, 12 h TTL, match snapshots | `src/groups.js`, `public/groups.js`; `groups.test.js` |
| Security posture: strict self-only CSP, hashed HttpOnly sessions, no tokens in JS, body caps, pathname-only logs, Docker/Railway healthcheck/CI | `src/server.js`, `src/auth.js`; `production.test.js` |
| Optional accounts + deterministic sync merge + export/delete | `src/sync.js`, `src/auth.js`; `backend.test.js` |

### 4.2 Complaint → Saber implementation → verdict

Status legend: **Strong** = already prevents the mistake; **Partial** = mostly there
with material gaps; **Gap** = not addressed; **Bug** = verified defective behaviour.

| Complaint | Saber today (file:line / verified fact) | Status |
|---|---|---|
| C1 Wrong/ambiguous/outdated answers | Validator enforces schema/bilingual/answer bounds/within-kind near-dupes, but **no factual check or source reachability**; published duplicates `mag-18`↔`mag-draft-870cfd03`, `mul-07`↔`mul-draft-1498389b`, `rar-14`↔`rar-draft-2665344d`, `rar-12`↔`rar-draft-50b319ff` with conflicting tiers; `difficulty` unused at runtime | **Gap** |
| C2 Valid answers rejected / narrow banks | Matcher v2 handles accents, word order, typos, aliases; but `rar-05` rejects triangle/recorder/tuba and accepts **organ → Harmonica** via "Mouth organ"; 14 rarity prompts have <10 answers; 7 cannot score 5 (cap 3–4); `rar-draft-dc28ba6a` lacks Cape Town; suggestions like ruble→Rupee/dinar→Dólar | **Bug/Gap** |
| C3 Scope, units, dimension | Units/dimensions exist for estimates (23 dimensioned of 35 magnitude; 12 count-like); prompts like "Roughly how many people live in Brazil?" have no `asOf` in runtime; sizing prompt wording not audited for "how many times bigger" ambiguity; `siz-03`/`siz-08` print both values; several prompts lack `asOf` | **Partial/Bug** |
| C4 Scoring fairness | Magnitude/numeric/sizing use multiplicative/reasonably banded scoring; **numeric parser bug** makes exact `42.195` score 0; **sizing starts at geometric mean → 4.14/5 untouched**; multi is all-or-nothing and 72% of items are "pick 3 of 4"; year numeric uses ±2% (±30–38 years) for 5 pts; bands not shown in UI | **Bug/Gap** |
| C5 Locale/number/unit input | Strong parser grammar + unit selector + live conversion + ES/EN formats; **3-decimal separator rule breaks `42.195`/`42,195`**; `num-01` Brazil 203M stale vs 2024 ~212M | **Partial/Bug** |
| C6 Repeats & rotation | 254 items, same-round dedupe by id/factKey; **no cross-day cooldown**; Classic uses 153/254 (ignores 101 multi/numeric/sizing items); 365-day Classic: 960 ≤7-day repeat pairs, 159 consecutive; cross-preset overlap 283/365 days; adding one item changes 8/8 historical slots; archive/challenges recompute from current bank; `?date` live in prod | **Gap** |
| C7 Ads / upsell / pricing | Default has no ad SDK/network and `?ads=` is layout-only; **but every hint and streak repair opens a 3 s simulated rewarded-ad modal** (`app.js:2172-2270`) while hero says "no ads"; demo shop always shows 3 priced offers (€4.99/€5.99/€12.99) not implemented; Club/Fair Play perks don't exist | **Partial/Bug** |
| C8 Timers | Daily/practice/archive/groups untimed; Blitz 25 s opt-in, timeout → 0 and waits for Next; no time refund on rejected rarity answer; hero "three minutes" is framing only | **Strong/Partial** |
| C9 AI-sounding copy/art | EN/ES copy rewritten (`f1323e3`), no emoji icons (`741d9ff`), human-edited bank, VectorCraft logo; but 30/54 Play clone reviews reacted to AI slop and Saber has no explicit AI-use disclosure or copy lint; "up to 5" contradicts 7 rarity prompts | **Partial** |
| C10 Difficulty | Metadata d1/d2/d3 = 101/128/25 but **unused at runtime**; no difficulty picker/balance; sizing free points; category-scoped Classic/Naming silently substitute kinds on thin categories | **Gap** |
| C11 Localisation | 469/469 parity, Spain Spanish, server-rendered Spanish SEO head, ES formats; **but manifest `lang:"en"` static, English shortcuts, SW caches one English `index.html` head offline, SEO FAQ stale (4·2·2 only), 27 dead keys**, sourceTitle never shown; prompts mostly US/Western references not systematically reviewed | **Partial** |
| C12 Stale facts | `asOf`/`reviewAfter` only 4/254 in bank (and not projected to runtime); `num-01` population undated; year answers with wide relative bands; bulk review date 2026-12-31 | **Gap** |
| C13 Explanations/rules | `explain` shown for non-rarity kinds; hints show after simulated ad; sources never shown; rarity has no explanation/source; no first-run how-to-play for six kinds/bands | **Partial** |
| C14 Report/provenance | Suggestion button only for rarity; no report-question action; suggestions stored `pending` with no moderation UI/SLA, text retained after account deletion; `reviewedBy` all "Saber Editorial"; sources not rendered | **Gap** |
| C15 Multiplayer/social/sync | Groups server-authoritative, 1.5 s polling, hidden unrevealed answers, match snapshots; **but** no origin check/rate limit on groups, cache-first whole-state upsert unsafe multi-replica, no kick/transfer/report/chat, only Classic/Naming 3 kinds; challenge score trusted from URL; **streak repair lost on sync** (`app.js:2384-2415`), daily replay overwrites higher score, date-only daily key | **Partial/Bug** |
| C16 Accessibility | Focus-visible, reduced motion, native range slider with `aria-valuetext`, toggles; **no dialog/aria-modal/focus trap/Escape, whole `#app` aria-live, no skip link, old focus shadow colour, no audit/statement** | **Partial** |
| Ops/legal (context) | Strict CSP, gzip, logs, caps, graceful shutdown, Docker healthcheck, CI; **no legal pages/operator identity, no backups/restore drill, auth disabled live, no retention cleanup, only suggestions rate-limited (spoofable XFF)** | **Gap** |

### 4.3 Verified defects ranked (must-fix shortlist)

| Rank | Defect | Impact | Evidence |
|---:|---|---|---|
| 1 | Numeric separator parser: `42.195` / `42,195` → `42,195` | Exact correct marathon answer scores 0; undermines numeric/dates | `public/logic.js:585-627`; reproduced |
| 2 | Sizing slider starts at geometric mean | 4.14/5 average untouched (9/22 score 5); mode loses meaning | `public/app.js:1129-1131`; reproduced |
| 3 | Rarity matcher false positive/missing answers | Valid answers rejected and wrong answers credited — the category's #1 trust complaint | `rar-05` organ→Harmonica; triangle/recorder/tuba→null |
| 4 | Duplicate published facts/conflicting tiers | Contradictory scoring and visible repetition | four duplicate pairs reproduced |
| 5 | Daily rotation repeats & mutates history | 960 ≤7-day Classic repeat pairs; archive/challenge rewrite; 101 items unused in Classic | simulation reproduced |
| 6 | Simulated ad modals + priced demo shop vs "no ads" | Directly repeats the ad/upsell complaint Saber claims to avoid | `app.js:2172-2270`, `1778-1789`, `i18n.js:12` |
| 7 | Sources/report channel absent | Players cannot verify or flag errors; trust leaks | `app.js:1281`; only rarity suggestion |
| 8 | Streak repair undone on sync; daily overwrite | Loss of progress is a 1★ trigger in Krillion-style reviews | `app.js:2384-2415`, `1004-1015` |
| 9 | Provenance nominal (`Saber Editorial`, 4/254 dated) | Cannot audit freshness of changing facts | bank metadata counts |
| 10 | Localisation edges (manifest/offline/SEO) | Spanish players see English shell/metadata offline, stale FAQ | manifest, `sw.js`, `seo.js` |
| 11 | A11y modal/status gaps | Keyboard/screen-reader blockage; EAA risk | `index.html:154`; no dialog/Escape |
| 12 | Ops/legal launch gaps | Legal exposure, data loss risk, abuse | `LAUNCH_READINESS.md`, `LAUNCH_GAPS.md`, `LEGAL_PRIVACY.md` |

---

## 5. Owners, priorities and effort scale

The team is currently solo (Dennis), so every DRI defaults to Dennis unless delegated.
Role labels make hand-offs explicit when contractors/editors join.

| Code | Owner role | Remit |
|---|---|---|
| **PROD** | Product & founding lead | priorities, pricing, claims/copy voice, launch gates |
| **FE** | Frontend / design / PWA | `public/*`, UX, localisation UI, accessibility |
| **BE** | Backend / platform | `src/*`, PostgreSQL, auth/sync/groups, Railway, security |
| **ED** | Content & editorial | `content/*`, question writing, sources, EN/ES QA, moderation queue owner |
| **QA/OPS** | QA, release & ops | tests/CI, smoke, backups, analytics, legal/ops checklists |

**Priorities:** **P0** = must be fixed before public launch (trust/legal/broken promise);
**P1** = next 2–4 weeks, high retention/trust leverage; **P2** = post-retention or
strategic bets. **Effort:** S < ½ day · M 1–2 days · L 3–5 days · XL > 1 week/multi-sprint.

---

## 6. Action plan

### 6.1 P0 — Launch blockers (do first)

| ID | Action | Owner | Effort | What to change & acceptance criteria |
|---|---|---|---|---|
| **A1** | Fix numeric separator parsing | FE (QA support) | S | Change `parsePlainNumber`/`resolveMagnitudeGuess` in `public/logic.js:585-627` so 3-decimal inputs are not silently read as thousands (e.g. disambiguate against the item's answer/unit, accept both candidate meanings, echo the parsed value before submit). Add tests: `42.195` and `42,195` exact marathon = 5/5; `1.500`, `1,500`, `1 500`, `2,5 millones`, `1.5 × 10^6` still parse correctly; EN/ES regression suite passes. |
| **A2** | Deduplicate published facts & fix conflicting tiers | ED (QA support) | M | Retire/merge duplicate items via `content/rework-log.json` (`mag-18`/`mag-draft-870cfd03`, `mul-07`/`mul-draft-1498389b`, `rar-14`/`rar-draft-2665344d`, `rar-12`/`rar-draft-50b319ff`; review cross-kind factKey pairs Treaty of Tordesillas & 1896 Olympics); align tiers or keep one item; strengthen `validate.js` to catch legacy items without `factKey` and conflicting duplicate prompts across bank + drafts; run `questions:build` and strict validate/rework. **Accept:** zero duplicate published facts at exact/normalized prompt or factKey level; no conflicting tier definitions; tests pass. |
| **A3** | Fix rarity matcher precision and false positives | FE + ED | M | Remove/constrain ambiguous aliases ("organ" must not resolve to Harmonica; alias matching requires full tokens and unambiguous sense); review fuzzy acceptance threshold and context guesses so wrong answers cannot receive tier points; restrict fuzzy/autocorrect matches from top tiers and log them; add golden tests of accepted valid answers (including ES equivalents) and rejected traps. **Accept:** golden suite passes; no known false-positive alias; tier scoring test for `organ`/`mouth organ`/`harmonica`. |
| **A4** | Remove sizing free points & disambiguate prompts | FE + ED | M | Do not pre-fill slider at geometric mean (`app.js:1129-1131`); start neutral (e.g. 1× / min) and require user interaction; add numeric entry/keyboard steps/ticks at 1×/2×/5×/10× with live `×` readout; ask "How many times **as long/heavy as**…" with named dimension in EN and ES; never rescale guess on submit; fix `siz-03`/`siz-08` leaking both values. **Accept:** untouched submit scores ≤1 on every sizing item (test); average untouched score <1; wording unambiguous; slider accessible via keyboard and numeric input. |
| **A5** | Remove fake ad modals & priced demo shop from default path | PROD + FE | S–M | Gate demo shop and simulated rewarded-ad modals behind an explicit dev/demo flag (`?demo=1`) or remove before launch; make hints/streak repair honest (free limited hint/repair during beta, no fake 3 s "ad", no `adsToday` increment in default flow); ensure hero "no ads / sin anuncios" is literally true; align README/legal copy. **Accept:** default production build shows zero simulated-ad UI and zero priced offers; hint/repair flows work honestly; tests assert absence without demo flag. |
| **A6** | Fix sync/streak/daily record integrity | FE + BE | M | Persist repaired-streak credit through `recomputeProgress`/remote merge (store repair marker or explicit effective streak); stop local daily replays overwriting a higher same-day score; decide and enforce one daily record per date (preset/category handling) in client + `sync.js` + DB semantics; add round-trip tests (repair survives sync; replay keeps max; two presets/category). **Accept:** backend + logic tests cover repair round-trip and replay; no progress loss in manual E2E. |
| **A7** | Close legal/privacy/ops launch gates | BE + PROD + QA/OPS | L/XL | Per `LEGAL_PRIVACY.md`/`LAUNCH_GAPS.md`: publish privacy/cookie/terms/legal notice/account-deletion/support pages (EN/ES) with operator identity; retention/deletion jobs for `group_matches`, `question_suggestions`, inactive accounts; Postgres backup schedule + restore drill; configure live Google OAuth + E2E login/sync/export/delete; add rate limits to auth/sync/groups (not just suggestions) with trusted-proxy handling; origin checks on group writes. **Accept:** pages live and linked; cleanup jobs tested; restore drill recorded; OAuth E2E passes; limiter tests; launch checklist signed. |
| **A8** | Fix localisation edges & stale user-facing copy | FE | S–M | Make manifest language/shortcuts sensible for ES (or dynamic per locale); serve localised offline shell/head or document/patch SW fallback; regenerate `seo.js`/`index.html` FAQ and metadata to describe all six kinds/presets (not only 4·2·2); remove 27 dead i18n keys; fix stale "three minutes"/"up to 5" claims where untrue. **Accept:** ES offline/head not English; no stale FAQ/claims; tests updated. |
| **A9** | Add source/as-of display + report-an-issue on every question | FE + BE + ED | M | Render `source`/`sourceTitle` link + source-accessed date and `asOf`/`reviewAfter` on reveal for all kinds (including rarity explanation/source); add one-tap "Report this question" with reason picker (wrong answer, ambiguous, outdated, typo, other) and optional suggestion; new validated/rate-limited endpoint storing reports; moderation queue view + SLA; preserve suggestion flow. **Accept:** every reveal shows a working source link; report action available on all six kinds; endpoint + limits tested; report queue documented. |

### 6.2 P1 — Trust, quality and retention (next 2–4 weeks)

| ID | Action | Owner | Effort | What to change & acceptance criteria |
|---|---|---|---|---|
| **B1** | Freeze daily schedules, add cooldown & cross-preset dedupe | BE + FE + ED | L | Implement the `DAILY_ROTATION.md` proposal: frozen 60–90-day manifests (`schedule-v1`) with a legacy manifest map for archive/challenges; 14-day cooldown (28-day target); exclude same-day cross-preset duplicates; decide whether Classic includes all six kinds (currently ignores 101 items) and make category shortfalls explicit; restrict `?date`/`?reset` to non-production; add CI repeat simulation gate. **Accept:** 90-day sim: 0 within-14-day repeats, 0 cross-preset same-day duplicates, archive/challenge recompute stable, all presets show intended counts. |
| **B2** | Make scoring transparent, fair and difficulty-aware | PROD + FE + ED | M | Show tolerance bands before entry and distance after ("1.4× off — inside 2×: 3/5"; numeric % error; sizing factor); use year-appropriate absolute tolerances for year answers (not ±2% = ±30 yrs); refresh/date stale numeric facts (`num-01` Brazil 203M); display rarity tier meaning and "up to 5" truthfully (fix items or copy); surface `difficulty` in selection/balancing or stop collecting it; test 2× over = 2× under for all estimate/sizing items. **Accept:** reveal explains score + band for numeric/magnitude/sizing; year answers use year tolerance; no undated changing facts; tests. |
| **B3** | Enforce provenance and freshness in the pipeline | ED + QA/OPS | M | Require named human reviewer + dated sign-off (replace generic "Saber Editorial" bulk stamp); require `asOf` + `reviewAfter` for every time-varying fact; project them to runtime and show in UI; diversify sources (target <50% Wikipedia per kind; Wikipedia is 81% of mc and 63% of magnitude today); wire `content/seeds/promoted` into the generator or document the actual workflow; add scheduled re-verification queue + optional CI link check; require `factKey` on new items. **Accept:** validator fails missing reviewer/asOf/reviewAfter on time-varying items; ≥90% items have factKey; per-kind source caps enforced; re-verification report generated. |
| **B4** | Expand rarity answer banks & close the suggestion loop | ED + FE + BE | M | Bring all rarity prompts to a minimum answer count and ≥1 tier-5 answer (currently 7 can't score 5; 14 have <10 answers); add EN/ES aliases and common valid answers (e.g. instrument list, Best Picture winners, world currencies, Cape Town); make "We didn't have X — suggest it" available wherever a valid answer may be missing; show users what happened after review; credit players/time in timed modes when a suggestion is accepted; moderation queue + SLA. **Accept:** every rarity prompt ≥12 answers (or documented exception) and tier-5 present; suggestion acceptance loop tested; queue SLA tracked. |
| **B5** | Copy/AI-slop guardrails & claims lint | PROD + ED + FE | S–M | Add an automated copy lint (EN/ES parity, placeholders, no unverified claims like "no ads" when ad UI exists, no stale counts, no emoji icons except share grid, banned AI-ish filler patterns) and a human editorial checklist; publish an About/FAQ note on how questions are written/reviewed and AI use; avoid AI-generated art (use VectorCraft/editorial); re-audit share copy/taglines for authenticity. **Accept:** copy lint runs in CI; checklist in `content/README`; About/FAQ live EN/ES. |
| **B6** | Accessibility pass | FE | M | Add `role="dialog"`/`aria-modal`, focus trap, focus restore, Escape close and backdrop handling to modals; replace whole-`#app aria-live` with a scoped announcer; add skip link; fix focus ring tokens to current green accent; improve slider AT (Home/End/PageUp/Down, visible ticks, numeric input, no rescale); run axe/Lighthouse on home/play/reveal/result/groups in EN/ES; publish accessibility statement. **Accept:** axe critical/serious = 0 on core views; keyboard-only complete daily + group flow; screen-reader labels check; statement live. |
| **B7** | Blitz timer fairness | FE | S | Keep daily untimed; in Blitz: show/announce timer clearly, pause when tab hidden? (define), refund time when an answer is rejected due to matcher/suggestion uncertainty, ensure prompts fit 25 s (reading-time check), keep suggestions/time-refund visible. **Accept:** no daily timer; Blitz tests for refund; readability check for all items. |
| **B8** | Harden live groups | BE + FE | L | Add per-IP/player rate limits + origin checks to group create/join/answer/poll; make room state safe across replicas (DB row lock/versioning or document + enforce single replica with readiness check); add host transfer, kick, report/moderation, chat-free clarity; apply retention policy to `group_matches`; render numeric/multi/sizing kinds in rooms or state support explicitly; test limits/TTL/rematch. **Accept:** groups security/retention tests; documented scaling guarantee; live room supports all advertised kinds or copy matches. |
| **B9** | Privacy-friendly analytics & error monitoring | BE + QA/OPS | M | Add first-party aggregate events or EU cookieless analytics (e.g. Plausible/Umami) and error monitoring (EU-hosted Sentry/GlitchTip): track completion, hint/report/suggestion rates, share, groups, Blitz, D1/D7 (without PII); define dashboards + alerting. **Accept:** consent-compatible deployment, event taxonomy documented, dashboard live, retention measured. |
| **B10** | CI/test hardening | QA/OPS + BE + FE | M | Add real-Postgres CI job running migrations + backend tests; browser E2E (Playwright) for daily EN/ES, PWA offline/update, groups two-player, auth mock; rotation repeat simulation gate; matcher golden tests; content duplicate/freshness/source-count gates; axe checks. **Accept:** all jobs green on PR; regressions block merge. |
| **B11** | Documentation drift cleanup | PROD + QA/OPS | S | Refresh stale 122/90-item counts and old pipeline/rotation/PWA claims across `README.md`, `PLAN.md`, `FEATURE_EXPANSION.md`, `QUESTION_BANK_EXPANSION.md`, `DAILY_ROTATION.md`, `LAUNCH_READINESS.md`, `LAUNCH_GAPS.md`, `PWA.md`, `QUESTIONS_PIPELINE.md`, `content/README.md`, tests comments; add "superseded by" notes; correct multi-replica claim and placeholder origin; document 254-item six-kind reality. **Accept:** single source of truth for counts; no contradictory launch claims. |
| **B12** | First-run onboarding & scoring explainer | FE + PROD | S–M | Add a short, skippable first-run "how to play" covering the six kinds, bands (factor vs relative error), units, rarity tiers, and no-timer promise; accessible from help; example item per kind; embedded in challenge/group invite flows. **Accept:** first-run help in EN/ES; comprehension check in usability session; skip remembered. |

### 6.3 P2 — Post-retention / strategic bets

| ID | Action | Owner | Effort | What to change & acceptance criteria |
|---|---|---|---|---|
| **C1** | Real payments: Fair Play bundle + archive unlock (no banner-first) | PROD + BE | L/XL | After retention evidence and legal/A7: implement web payments via MoR (Paddle/Lemon Squeezy) or Stripe+tax, account-bound entitlements, receipts, refunds/withdrawal terms, restore/manage; one-time Fair Play €12.99 + archive €3.99 entry per `MONETIZATION_INVESTIGATION.md`; hide demo shop until real. **Accept:** retention gate met; webhook/idempotency/entitlement tests; terms/privacy updated; no subscription-first. |
| **C2** | Replace simulated Dive Log with real anonymous crowd stats | BE + FE + PROD | L | Implement `CROWD_STATS.md` aggregate-on-write tables/API (no PII/free text, k-anonymity K_min, bucket thresholds, rate limits, retention); until then label **every** simulated percentile/share consistently (headline percentile and `crowdMc` currently not labelled). **Accept:** real counts displayed only above thresholds; labels honest; legal copy; tests. |
| **C3** | Difficulty system & content depth | ED + PROD | L (ongoing) | Use `difficulty` d1/d2/d3 to balance mixes and offer difficulty choice; close Gate C (target 448 items for 28-day rotation; currently 254, 194 short); sustain 2–3 new prompts/week; track per-kind/category coverage and source diversity. **Accept:** no difficulty cliff complaints in reviews; 14-day cooldown met now, 28-day by Gate C; cadence calendar. |
| **C4** | Social: verified challenges, async duels, leagues | PROD + BE + FE | L/XL | Sign/verify challenge payloads server-side (score/name/date currently trusted from URL); add async friend duels/leagues with real-player labels (never fake bots); consider WebSockets/push for groups if polling latency hurts; keep spoiler-free sharing. **Accept:** challenge integrity tests; no bot opponents; privacy review. |
| **C5** | Brand, domain, clone watch & packaging decision | PROD + QA/OPS | M | Complete "Saber" trademark clearance, custom domain + email (SPF/DKIM/DMARC), canonical `SITE_URL`, security.txt, official About/FAQ, store clone/lookalike monitoring (Krillion lesson); stay PWA-first; Capacitor only if store discovery/rewarded/IAP payback proven. **Accept:** clearance memo; domain/email live; no placeholder origins. |
| **C6** | Further locales / regional variants | PROD + ED | L | If expanding beyond EN/ES-ES: treat each locale as a separate product with native writers/testers; add UK/US/ES variant tags where facts differ; no English leaks; localise object names/units. **Accept:** locale QA checklist; native review sign-off. |
| **C7** | Scoring experiments: multi partial credit & mix ratios | PROD + FE | M | Evaluate partial credit for `multi` (all-or-nothing now; 72% are pick-3-of-4), numeric-vs-magnitude boundaries, and 4·2·2 vs 2·2·4/full mix retention; A/B behind flags after analytics. **Accept:** experiment pre-registered with success/kill metrics. |
| **C8** | Ads/sponsorship go-no-go | PROD | S | Only if ever: opt-in rewarded + result-screen banner below the fold with CMP/TCF/kill criteria, or direct-sold labelled native cards; reject interstitials and mid-round ads; hold the "no ads" promise by default. **Accept:** written go/no-go with payback threshold; never ships without CMP/consent/legal update. |

---

## 7. Guardrails: what Saber must never repeat

Each rule should be enforced by a test, lint, checklist or product constraint — not
just documented. Proposed enforcement in brackets.

1. **Never ship an unreviewed or unsourced fact.** Named human review + source link
   visible in reveal. [B3, A9, validator gate]
2. **Never author facts with AI.** Use AI only to draft/organise/flag duplicates and
   ambiguity; humans write, verify and sign off. [B5, B3]
3. **Never reject a valid answer silently.** Every name-one/numeric rejection offers
   "should this count?"; accepted corrections publish and credit. [A3, B4, A9]
4. **Never let a wrong rejection cost points or clock time.** Timed modes refund time;
   suggestions never auto-substitute a different answer for full points. [B7, A3]
5. **Never ship an ambiguous prompt.** Name scope, timeframe, unit and dimension
   (length vs height vs area vs mass); ask "How many times as long as…", not "bigger".
   [A4, B3, editorial checklist]
6. **Score order-of-magnitude questions in factor space, symmetric under ×2 / ÷2.**
   Show the band and the distance after submission. [B2; existing magnitude bands]
7. **Never pre-fill a slider at the midpoint or reward untouched input.** [A4]
8. **No timer by default, no lives, no energy, no forced ads, no mid-round ads, no
   "wait 9 hours" gates, no paywalled daily.** [B7, A5, C8]
9. **No priced fake offers and no "no ads" claim while ad-like UI exists.** [A5, B5]
10. **No subscription-only unlock; keep a one-time purchase path; never weaken paying
    players.** [C1]
11. **Label every simulated statistic as simulated** — percentile, share, distribution.
    [C2]
12. **Repeats are a defect.** Enforce cooldown, cross-preset exclusion and immutable
    schedules; archive/challenges must never change when the bank changes. [B1]
13. **Freshness has a date.** Every changing fact carries `asOf` + `reviewAfter` and a
    source; old facts get re-verified or retired. [B3, B2]
14. **Never let fuzzy matching or autocorrect become a cheat** (cap alias matching,
    exclude fuzzy accepts from top tiers, log them). [A3]
15. **No fake opponents or bots; multiplayer results must be real and server-authoritative.**
    [C4; existing groups design]
16. **Treat EN and ES as two products:** native review, no English leaks, no US-centric
    defaults without a variant, no untranslated film titles/objects. [B5, B6, C6]
17. **One report channel everywhere, with a moderation queue and visible fixes.**
    [A9, B4]
18. **No AI-looking art or flash-card copy; disclose how content is made.** [B5]
19. **Accessibility and progress safety are launch requirements, not polish.** [B6, A6]
20. **Don't let docs, SEO or metadata describe a different product than the code ships.**
    [A8, B11]

---

## 8. Sequencing, exit criteria and metrics

### Phase 0 — "Safe to launch" (P0, target 1–2 weeks)

- Ship **A1–A6, A8, A9** (answer correctness, scoring fairness, honesty of ads/shop,
  sync integrity, trust surface, localisation edges) and finish **A7** legal/ops gates.
- **Exit criteria:** all P0 acceptance criteria met; `npm test` + strict question
  validation/rework pass; a 30-question internal trust audit (exact answers, aliases,
  sizing untouched, duplicate scan) is clean; zero priced/simulated-ad UI on default
  production path; legal pages + backup restore + OAuth E2E recorded.
- **Do not launch** while `42.195` scores 0, untouched sizing averages >1, hints show
  fake ad modals, or "no ads" is untrue.

### Phase 1 — "Trust moat" (P1, weeks 2–6)

- Ship **B1–B4, B6, B7, B10, B11**, then **B5, B8, B9, B12**.
- **Exit criteria:** frozen rotation manifest + 14-day cooldown; sources/as-of visible;
  report + suggestion queue with SLA; provenance gate enforced; axe clean; real-Postgres
  CI + Playwright E2E green; analytics dashboard live.
- **Weekly trust review (PROD + ED):** top reported questions, rejected-answer
  suggestions, resolution time, repeat-exposure rate, localisation bug count.

### Phase 2 — "Prove retention, then monetise" (P2)

- Gate for **C1/C2/C4**: 4+ weeks of stable retention data (D1/D7, completion, share,
  suggestion acceptance), legal/ops P0 closed, backups verified.
- Reassess **C3, C5–C8** quarterly; kill any experiment failing pre-registered metrics.

### Metrics to watch (instrument in B9)

| Metric | Target / signal |
|---|---|
| Correct-answer disputes / reports per 1,000 answers | Falling; 100% triaged within SLA |
| Valid-answer suggestion acceptance rate & time-to-fix | Rising; added answers published |
| Repeat exposure (same item within 14 days per player) | 0 |
| Sizing untouched-score rate / average | <5% of sessions; average ≤1 |
| Completion rate (daily), D1/D7, share rate, group creation/join | Baseline then trend up |
| Hint/streak repair usage & funnel | Honest flow, no fake-ad dependencies |
| Store/feedback themes (ads, wrong answers, AI slop, repeats, translation) | Zero ads/upsell complaints; bug themes trending to 0 |
| Accessibility (axe critical/serious, keyboard-only completion) | 0 critical/serious; keyboard complete |
| Localisation defects (EN/ES parity, offline shell, metadata) | 0 leaks |

---

## 9. Monitoring and research cadence

- **Quarterly:** re-run this complaint review against fresh store reviews, Reddit,
  press and the four game areas; update the briefs and action statuses.
- **Continuous:** tag incoming reports/suggestions/feedback with the taxonomy C1–C16;
  review monthly with PROD + ED.
- **Post-launch:** track Saber's own review themes (App Store/Play if packaged, web
  feedback), time-to-answer for reported errors and publish errata/rework-log summaries
  to show players fixes happen.
- **Open questions to decide:** cooldown 14 vs 28 days; whether Classic includes all
  six kinds; whether category dailies are practice-only; `K_min` for crowd stats;
  operator identity/retention periods; MoR vs Stripe; whether/when to package with
  Capacitor (see [`DECISIONS.md`](DECISIONS.md) §5 and [`ARCHITECTURE.md`](ARCHITECTURE.md) §13).

---

## 10. Traceability matrix (complaint → evidence → actions)

| Complaint | Research evidence | Saber gap | Actions |
|---|---|---|---|
| C1 Wrong/ambiguous/outdated | TP §3.1; Fermi §2.1, §2.4; Magnitudes §3.2; Krillion §3.1–3.2 | duplicates, no factual/source gate, unused difficulty, stale facts | A2, A9, B2, B3, B12, C3 |
| C2 Valid answers rejected | Krillion §3.1 (36/149, 5/54); Fermi §2.1 | `rar-05`, sparse lists, matcher false positive | A3, B4, C7 |
| C3 Scope/units/dimension | Fermi §2.1, §2.3; Magnitudes §3.1, §3.3; Krillion §3.2 | sizing wording, missing scope/asOf, leaks | A1, A4, B2, B3 |
| C4 Scoring fairness/opacity | Fermi §2.2; Magnitudes §3.3 | sizing midpoint, parser, hidden bands, year tolerance | A1, A4, B2, B12 |
| C5 Locale/number input | Fermi §2.3; Magnitudes §3.4 | 3-decimal parser bug; stale `num-01` | A1, B2, B5 |
| C6 Repeats & rotations | TP §3.3; Fermi §2.5; Krillion §3.8 | no cooldown, mutable schedule, 101 unused items | B1, B11, C3 |
| C7 Ads/paywalls/upsell | TP §3.5; Krillion §3.3; Magnitudes §3.8; Fermi §2.5 | fake ad modal, priced demo shop, "no ads" claim | A5, B5, C1, C8 |
| C8 Timers | Fermi §2.5; Krillion §3.6; TP §3.5 | Blitz no refund, readability, timer copy | B7, B12 |
| C9 AI-sounding copy/art | Krillion §3.4; TP §3.7 | no disclosure/lint, "up to 5" copy | B5, B3 |
| C10 Difficulty | TP §3.4; Fermi §2.2; Krillion §3.5 | difficulty unused, sizing free points, rarity tiers | A4, B2, C3 |
| C11 Localisation | TP §3.2; Krillion §3.7; Magnitudes §3.9 | manifest/offline/SEO drift, US-centric audit | A8, B5, B6, C6 |
| C12 Stale facts | Fermi §2.4; Magnitudes §3.2 | 4/254 asOf, undated `num-01` | A9, B2, B3 |
| C13 Explanations/rules | Fermi §2.5–2.7; Magnitudes §3.7 | sources hidden, no rarity explain, no onboarding | A9, B2, B12 |
| C14 Report/provenance | TP §3.7; Krillion §3.1, §4; Fermi §2.5 | no report action, nominal reviewer, queue unowned | A9, B3, B4 |
| C15 Multiplayer/sync | TP §3.6; Krillion §3.10–3.11; Fermi §2.2 | groups hardening, challenge trust, streak bug | A6, B8, B10, C4 |
| C16 Accessibility | Magnitudes §3.5, §3.9; Fermi §2.3 | dialogs/aria-live/focus/slider AT | B6, B10 |
| Ops/legal | TP §3.5; Krillion §3.11; launch docs | legal, retention, backups, OAuth, rate limits | A7, B8, B9, B10 |
