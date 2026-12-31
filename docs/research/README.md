# Saber player-complaint research briefs

Research compiled **2026-12-31** to keep Saber from repeating the mistakes of trivia,
estimation, magnitude/scale and rarity-naming games. Each brief was produced by a
separate research pass with live sources (App Store reviews via iTunes Search/RSS,
Google Play where reachable, Reddit via PullPush, forums, Hacker News, press and
official sites) plus the local read-only `game-miner` review datasets in
`~/source/game-miner/studies/` (collected Dec 2026). Quotes are verbatim; translations
are marked. Sources are numbered in each brief.

| Brief | Scope | Primary evidence |
|---|---|---|
| [`trivial-pursuit.md`](trivial-pursuit.md) | Hasbro Trivial Pursuit (board, console, former mobile, Trivial Pursuit Infinite) + clearly labelled adjacent Trivia Crack evidence | 30 sources; 4,947 App Store and 13,544 Google Play review samples from 9 trivia apps; press (Newsweek, Polygon, WIRED, Slate, GameSpew); local Trivia Crack dataset (1,000 reviews) |
| [`fermi-estimation.md`](fermi-estimation.md) | Fermi / estimation questions and games: daily Fermi apps, Wits & Wagers, How Many, The 1% Club, case-interview guesstimates, teaching literature | App Store RSS, Reddit (r/boardgames, r/consulting), Hacker News threads, Stack Exchange, OpenAlex papers, PrepLounge, UMD PERG |
| [`magnitudes-scales.md`](magnitudes-scales.md) | Magnitude and scale games: Magnitudle / Size It Up, Universe in a Nutshell, Scale – Size Comparison, TrueSize, Higher or Lower, daily size apps | ~1,580 App Store reviews across 43 app IDs, ~2,150 EN + ~225 ES Play reviews, Reddit, magnitudle.com blog/FAQ, W3C APG, NN/g |
| [`krillion.md`](krillion.md) | Krillion (browser daily naming game, launched Jul 2026) and its app-store clones (Farout, Krillion Trivia, Brillion, Krillio, etc.) | Local game-miner Farout dataset (n=149) and Play clone dataset (n=54) manually coded; live App Store RSS; PushPull Reddit (281 unique comments); Wikipedia, krillion.io FAQ, press (Mashable, TribLIVE, Teen Vogue, Storyboard18, Beebom) |

## Cross-cutting takeaways

1. **Trust in answers is the product.** Wrong/ambiguous facts, valid answers rejected
   (24.2% of Farout reviews; 9.3% of the Play clone sample), unclear scope/units/dimension
   and missing accepted answers dominate negative reviews far more than "not fun".
2. **Monetisation is the second fault line.** Ads are the most-mentioned complaint in
   word-trivia (~48% of reviews); clone players resent subscription-only unlocks, waits
   and mid-round ads and repeatedly ask for a one-time purchase.
3. **Scoring must be transparent and symmetric.** Estimation players object to unexplained
   or linear tolerance bands; Magnitudle publicly replaced percentage-error scoring with
   symmetric multiplicative error because 5 m vs 10 m scored 45 while 20 m scored 21.
4. **Untimed daily play is a differentiator; timed modes are a separate product.** Timers
   in daily play draw mostly negative mentions; Krillion-style 25 s rounds create stress
   when rejections consume the clock.
5. **Copy and art authenticity matters.** "AI slop" is a trust penalty (16.7% of the Play
   clone sample), alongside stale facts, repeats and untranslated or US-centric prompts.
6. **Players love:** learning something, sharing/comparing scores, rarity flex and dive-log
   percentiles, streaks/archives, playing with family/friends, and fair one-time pricing.

## Method caveats (read before citing counts)

- App Store RSS feeds are non-random slices (recent/most-helpful) and review samples skew
  negative; counts show **complaint vocabulary and salience, not population prevalence**.
- **No official Trivial Pursuit mobile app exists** (2026-12-31), so reviews come from
  console/web products and clearly labelled adjacent trivia apps.
- The **dedicated Fermi-game category is nascent** (2026 daily Fermi apps have 0–5 ratings),
  so evidence leans on adjacent estimation games, case prep and teaching sources.
- The **daily size-game cohort is new**; most Magnitudle-specific evidence comes from its
  own site/blog and adjacent scale apps.
- **Krillion clone RSS samples are thin** and early Reddit data only covers Oct 6–10, 2026;
  the strongest counts are the manual coding of the two local datasets.
- Accessibility and privacy are largely **evidence gaps**, not clean bills of health.
- Search engines, BoardGameGeek, Google Play review feeds and some press bodies were
  blocked in places; each brief documents what could not be accessed.

For the synthesis, Saber mapping and prioritised action plan, see
[`../PLAYER_COMPLAINTS_ACTION_PLAN.md`](../PLAYER_COMPLAINTS_ACTION_PLAN.md).
