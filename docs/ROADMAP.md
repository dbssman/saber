# Saber — product roadmap (from trends & player evidence, Dec 2026)

> **Status:** PoC v4 ships items 1–6 below in simulated/local form on `main`, plus matcher v2 (accents, word order, articles, abbreviations, plurals, aliases/synonyms, typo tolerance, tappable “did you mean”, rejection of nonsense), EN/ES copy passes and design v4. **Live groups** (rooms with codes/invite links, host-paced synchronized 8-prompt sessions, reveal, final leaderboard + points matrix, rematch, sharing) are merged into `main` and deployed, now with persistent room/match-score storage in the custom PostgreSQL backend on Railway. The custom backend also provides Google OAuth accounts, progress/score sync, presets/tournaments sync and stored suggestions. Remaining: real backend crowd counts/percentiles across devices, live Google OAuth credentials, real ads/IAP, more content.

Evidence: `game-miner/studies/daily-trends/TRENDS_BRIEF.md` (review mining of 3,000 word-trivia reviews + 1,903 reviews of trending daily apps + Wordle / NYT Games / Krillion facts). Tags: `[FACT]` from the data, `[SOURCE]` external, `[H]` hypothesis to test.

## What we're betting on (one line)

A **daily knowledge ritual** where you *know it, estimate it, name it* — respectful monetization, learning built in, and a shareable "how rare was your answer" moment. Fast-follow on the **Krillion-style rarity wave** (store clones appeared within months) and the **Wordle/NYT daily-habit** model.

## Now — keep / polish (PoC already has)

- Daily shared 8-prompt mix: 4 trivia · 2 estimates · 2 name-one; **no timer by default**, no lives, no forced ads. `[FACT: word-trivia — ads in 48.1% of reviews; 1,061 negative vs 184 positive]`
- Explanations after every answer — "learn something" is a stated positive (`"learn new things"`, `"i love the everyday facts"`, `"Having fun while learning"`). `[FACT: word-trivia learn/facts 9.3%; Globle 7.5%]`
- Streak, best, days, emoji share grid, EN/ES, Practice mode.
- Fair-monetisation demo: opt-in rewarded hints, honest remove-ads, optional Club; streak repair via ad (never pay-to-repair).

## Next — build in this order (highest leverage first)

### 1. "Dive log" result screen (percentile + answer distribution) **[needs tiny backend]**
For every *Name one*: show the tier, **% of players who gave your answer**, and the full list of valid answers with frequencies; overall **"you outscored X% of players today"** + score curve.
- Why: Krillion's dive log (% outscored, answer frequency, all answers) is the object players screenshot and stream; "rarity flex" is the shareable emotion. `[SOURCE: Wikipedia Krillion; FACT: Farout rarity/points mentions 12.1%]`
- PoC shortcut: curated weights (already in `public/questions.js` tiers) → simulate distributions locally; then real counts aggregated from the custom backend PostgreSQL store (daily_results/runs/suggestions per day+prompt+answer).
- Success: share rate ↑, D1/D7 of daily players ↑.

### 2. Challenge / compare with a friend
After the result: "Challenge a friend → beat 28/40" link/code; compare grids side by side; friend streaks.
- Why: `"comparing scores with friends"` is the most repeated love in Krillion-style reviews (Farout friends/social 8.1%, 9+ vs 1−; Wordscapes teams/tournaments "met kick-a__ people… incentive to score high"). `[FACT]`
- No accounts needed for v1: result encoded in the URL (base64), friend plays the same daily and gets compared.

### 3. More "Name one" (test a new mix)
Krillion's Daily Dive is **7 prompts, almost all naming**; our 4/2/2 mix is more trivia-heavy. Test **2 trivia · 2 estimate · 4 name-one** (8 prompts) or a 10-prompt daily.
- Why: naming is the can't-Google-it, shareable, low-content-cost format; Krillion's rise to ~6M daily players is the proof. `[SOURCE: Wikipedia Krillion]`
- Measure: completion, fun rating in a 1-tap post-run poll, shares, D7.

### 4. Archive + unlimited extra play
- **Archive:** play previous daily mixes (e.g. free 7 days back, older or "streak-safe" via Club). `"enable us to play all the previous Spelling Bees!"` `[FACT: NYT Games review]`
- **Unlimited practice:** keep daily sacred, but let people keep playing (practice streaks separate). `"shame games are limited to 1 a day"` `[FACT: Krillion-clone review]`
- **Blitz (optional 25 s timer):** a separate streamer-friendly mode; Krillion's 25-second loop produced **1.5M TikTok clips**. `[SOURCE: Wikipedia Krillion]` Default daily stays untimed (timers were 4.8% of Daily Themed Crossword reviews, mostly negative `[FACT]`).

### 5. Answer-quality pipeline (trust moat)
- **Shipped in v4 (matcher v2):** layered matching (diacritics/case/punctuation → word order/articles/plurals → per-token typos on 5+ char tokens, partials and exact context → whole-string edit distance with digit checks → distinctive prefixes), abbreviation expansion, per-answer aliases/synonyms, confidence threshold separating accepts from suggestions, and a tappable “Did you mean …?” card. Nonsense/wrong-domain answers, short-word false friends (`cube` ≠ Cuba), sequels/years (`jaws 2`) and fuzzy context guesses (`french guiana` ≠ Guyana) are rejected by tests.
- **"We didn't have X — suggest it"** is captured locally and persisted server-side in `question_suggestions` (`POST /api/suggestions`); moderation/review tooling is still out-of-band.
- Show **source/fact-check link** for every fact; human edit all content; declare AI content; avoid generic AI art. `"Please don't make AI slop ads!"`, `"probably made over a weekend with AI"` `[FACT: word-trivia AI mentions 1.3%, 30− vs 4+; Farout wrong/ambiguous 11.4%, 13− vs 1+]`
- Bigger bank + rotation (repeat complaints: `"still repeating the same words"`, `"clues are already starting to repeat"`). `[FACT: word-trivia repeat 1.1%, 25− vs 4+]`

### 6. Pricing: add a one-time "Fair Play" bundle
- Remove ads **+** hint pack **+** archive unlock **+** maybe exclusive categories, **€9.99–14.99 one-time** alongside Club €5.99/mo.
- Why: players repeatedly ask to **buy once** and reject subscriptions: `"If it were a one time purchase, I'd have bought premium. But I'm not paying a subscription"`, `"ad free for the year was $6 now it's that a month"`. Subscription/pay mentions: word-trivia 7.6% (168−/32+), Farout 28.2% (23−/12+), NYT Games 20.4% (73−/22+). `[FACT]`
- Never: locked daily, wait timers (`"wait 9 hrs"`), "5 levels then pay", premium upsells mid-game, subscription-only remove-ads. `[FACT: Farout / Krillion-clone reviews]`

### 7. Groups & live trivia sessions — **shipped in PoC v4 on `main`** (merged from the `groups` branch, see `WORKTREES.md`)
- Named group/room with a 6-letter code + invite link (`?group=CODE`); lobby with players and host controls; host picks Classic or Naming and starts a **synchronized 8-prompt session** (same mix/order for everyone).
- Everyone answers the same question; **server-authoritative scoring** (same logic as solo, including matcher v2 and estimate parsing); answers/points stay hidden until the host reveals; reveal shows the correct answer, your result and **every player's answer + points**; host advances. Public room state exposes only separate public player ids (bearer tokens never leak), and a live session cannot be overwritten by a second start.
- **Final leaderboard** with winner headline (ties handled), ranked bars and a question-by-question points matrix; host can *Play again* (same mix) or *New mix*; everyone can share the group result + code/link.
- Bilingual EN/ES, styled with the v4 design; Node `server.js` (static + `/api/groups`, persistent PostgreSQL rooms with 12 h TTL, 40 players/room, completed match score snapshots in `group_matches`), client polls every 1.5 s so it works through the Tailscale HTTPS proxy too.
- Next for this pillar: link group scores to signed-in accounts for device-independent identity, WebSocket/push for instant updates, async duels for friends in different time zones, spectator/chat, and a curated “live pack” of faster questions.

## Later — after retention is proven

- **Party / async duels:** extend v4's live groups with async friend duels, weekly leagues among friends, and 2–4 player party variants (Krillion's "Puffer Party" hot-potato naming, Wordscapes teams).
- **Themed daily packs / niches:** fútbol, cine, música, historia de España — ownable keywords, ES-first + EN (then more languages).
- **Word/trivia hybrid mode** (crossword-style answer grid) reusing the same content bank.
- **Stats profile & badges** — Wordle-style "played / win% / max streak" plus rarity collection (deep-cut answers collected).

## Content needs (from the evidence)
- Daily mix needs **fresh, vetted** prompts: target **60–100 prompt bank per language** before launch so no repeat inside ~3 weeks; 2–3 new name-one prompts and 2–3 estimates per week afterwards.
- Mix ratio (current 4 trivia / 2 estimate / 2 name-one) to be re-tested against 2/2/4 after 2 weeks of live data.

## Experiments (cheap, in order)
| # | Test | Metric |
|---|---|---|
| 1 | Dive-log reveal + "% outscored" on result | share rate, D1/D7 |
| 2 | Mix 4/2/2 vs 2/2/4 | D7, completion, shares |
| 3 | Challenge-a-friend link | installs per share, return rate |
| 4 | Archive free-7-days vs Club-only | Club conversion, D7 |
| 5 | Blitz (25 s) optional mode | % daily players trying it, clips/shares |
| 6 | Fair Play one-time bundle | conversion, revenue vs Club-only |
