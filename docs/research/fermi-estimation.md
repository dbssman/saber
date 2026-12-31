# What players and learners complain about in Fermi / estimation questions and games

**Research brief for Saber · 2026-12-31.** Quotes are verbatim from sources fetched 2026-12-31; bracketed numbers refer to §7. Translations are marked.

## TL;DR

1. **The Fermi-game category is nascent.** 2026 "daily Fermi" apps have 0–5 ratings each ([6]); the largest relevant corpus is **How Many – Trivia Game** (3,040 US ratings, 4.50★), whose 397 most-recent US reviews are 33% ≤3★ and centre on **wrong "correct" answers, ambiguous questions and misread digits** ([1]).
2. **Ambiguity is the top complaint where answers are argued over:** missing units, scope and timeframes turn deduction into guessing ([8]); roster-vs-court and orchestra-size conventions split reviewers ([1]).
3. **Scoring is the trust fault line.** A Show HN Fermi game moved its win band from ±10% to ±20% mid-launch; players objected that 20% is too loose, that error should be symmetric in factors (2× over = 2× under), and that bisection replaces estimation ([10]). Stated bands (exact 100 / 2× 85 / 10× 50) are advertised as a feature ([6]).
4. **Number entry and locale handling break games:** a Spanish keyboard turned `99999` into `99.999` → `99`; spaces truncated `1 000` to `1` ([10]); handwriting games misread `12` as `2`, `316` as `3164` ([1]).
5. **Stale or repeated content kills retention:** "data from at least 2022" cost a Higher-or-Lower player a correct answer ([3]); reviews cite NFL's 17-game season, Apollo 17 and two different "planets" answers ([1]); repeats by game 2 are a one-star theme ([5], [10]).
6. **What works:** reasoning credit ([14]), factor chains and hints ([10]), stated bands, log-scale partial credit, napkin math with source and reference year ([6]), no default timer ([2]). **What to avoid:** §5.

## 1. Summary table

| # | Complaint | Severity | Evidence | Sources |
|---|---|---|---|---|
| 1 | Ambiguous scope/assumptions | High | Strong | [1] [2] [8] [11] [13] |
| 2 | Unexplained ranges; unfair scoring | High | Strong | [10] [1] [5] |
| 3 | Luck vs skill (bisection, weak bots) | High | Mod–strong | [10] [1] [4] [11] |
| 4 | Units, formats, locale separators | High (EN/ES) | Strong | [8] [10] [2] [1] |
| 5 | Obscure facts as estimates; stale data | High | Strong | [1] [3] [5] [8] |
| 6 | No explanation, or it vanishes | Med–High | Moderate | [2] [10] [6] |
| 7 | Repeat questions / thin pool | Medium | Strong | [10] [1] [5] [4] |
| 8 | Timer pressure, unreadable prompts | Medium | Strong | [2] |
| 9 | Input UI: numbers, notes, arrows | Medium | Moderate | [10] [1] [6] |
| 10 | Precision theater; fake opponents/leaderboards | Low–Med | Moderate | [1] [2] [4] [14] |

## 2. Evidence by theme

### 2.1 Ambiguity — "no single right answer"

**Wits & Wagers.** The r/boardgames thread "Wits and Wagers better questions" (2024-08-28) opens: *"The questions are terrible, completely lacking in anything fun or interesting."* ([8]) A commenter:

> "the ambiguity is horrible because it takes it from a game about guessing answers based on deduction to a game about guessing randomly. […] one question was asking for a weight, but didn't give us the units the weight would be in. […] the answer didn't have the units either lol." — `lke5zx2` ([8])

Also quoted there: *"The questions are often missing a lot of context. It's often not clear if they are global or US-specific and there are timeframes missing."* ([8]); a defender replies *"It's a betting game more than a trivia game."* (`nvztjbb`) ([8]).

**How Many** ([1]): *"I was just asked 'how many players are on a basketball team?' NOT the court, but on a team. […] Your answer was 5."* ("Spncrs mum", 2★, 2021-12-25); *"how many instruments in a symphony orchestra" ITS SAID 50. When it says 50-80.* ("Macî", 2★, 2023-02-10). **The 1% Club**: *"Almost all of the questions could be argued for multiple answers wording wise."* (1★) ([2]). **Physics Q&A**: on the Caesar's-breath problem, *"I'm not sure whether this question is meaningful physically…"* (Physics SE 604541) ([13]); the stars-vs-sand question asks for *"the assumptions the approximation is based and the rough error"* ([13]).

### 2.2 Scoring, ranges and fairness

**Show HN Fermi game** (fermiquestions.org, 2025-08-02, 42 comments) ([10]):

> "Initially the win criteria was within ±10% of the correct answer, but 15 minutes ago I changed it to ±20%." — author, `44770554`

> "No, if anything I was disappointed to read within 20% was correct!" — `44770496`

> "I think that symmetrical error bounds are appropriate in this case - the factor by which the answer is wrong. so 2 times too big, is as good as 2 times too small." — `44775408`

> "I like the concept but it's basically a bisect / binary search simulator." — `44770075`

**How Many** ([1]): *"it isn't really fair because you can say an answer that is completely off to the correct answer yet somehow be in first place."* ("the-best-reviewer-known-to-men", 3★, 2021-11-02); *"the only way you can win is by pure luck…"* ("SJsweetness", 3★); *"It's too easy to win even if I try to lose i still win"* (". :$)/&", 3★, 2025-04-26); *"literally all the bots chose like 42 or 53."* ("Tara wickiched", 2★). **Know-it-all** (DE), 1★: *"Richtig geratenen Sachen werden mit null Punkten bewertet … Macht dann keinen Spaß."* ("Correctly guessed things are scored zero points … That's no fun." — translation) ([5]).

**Transparent bands exist** in store copy: Fermi (Turkey) — 100 exact, 85 double/half, 50 ten-times, *"Guessing too much or too little counts the same."*; Guesstimate: Daily Five — *"Exact earns the full 1,000. Half or double the answer earns 500."* ([6], marketing claims).

### 2.3 Units, formats and locale

Show HN Fermi ([10]): *"when I enter 99999 it formats it as 99.999 and when I submit it, it shows as 99, because it uses the dot as decimal separator … it is unplayable for me."* (`44770436`, Spanish keyboard); *"My local use space ' ' as a hundred separator. So, I any guess above 1 000 is truncated."* (`44772414`); players asked for scientific notation and found arrows *"misleading"* (`44770040`, `44770690`).

**How Many**: *"I CLEARLY wrote 12, and then it didn't read the 1!!!!!!!!!!! So it said I answered 2."* ("HEARTS4REMY", 3★, 2024-02-14); *"i put 316 … it put down 3164"* ("willow🌳", 3★, 2024-09-23) ([1]). Keyword screen: 30 of 397 reviews matched input/visibility wording (17 ≤3★; directional). **The 1% Club** served a number pad where the answer was "X": *"no keyboard option was available for me to give the answer of X!"* ([2]).

### 2.4 Obscure facts as estimates; stale data

**How Many** ([1]): *"NFL has 17 games not 16 for regular season for example."* ("aka_mc3", 3★, 2025-04-30); *"I got a question how many teams are there in the AFC conference in the nfl I put 16 they said it was 32. […] also the last Apollo mission number is 17 uou guys had the answer at 16."* ("Googs67", 1★, 2022-02-10); *"It asked 'how many planets are in the solar system' … 6. Then asked the same question on a different round and said the answer was 8."* ("anonymous1134556", 2★, 2022-02-14). 51 of 397 reviews matched wrong/inaccurate-answer wording (30 ≤3★). **The Higher or Lower Game**: *"Most of the categories seem to be using data from at least 2022 … I'll choose an artist that I KNOW has more current listeners, but will get it wrong…"* ("JacobBee98", 3★, 2023-05-05) ([3]). PrepLounge's 2026 guide still lists "US population = 330 million" ([15]).

### 2.5 Repeats, timers, interface

- **Repeats.** Show HN: *"After about ~10 questions … I started getting the same question every time. Like five times in a row."* (`44770077`) ([10]). Know-it-all: *"Leider wiederholen sich die Fragen teils schon im 2. Spiel."* ("…questions partly repeat already in the 2nd game.", "julz_224", 3★) ([5]).
- **Timers/readability.** The 1% Club (423 ratings, 3.85★; 93 reviews fetched, 48 are 1★, mostly ads): *"Timer shouldn't start when question populates some of the questions are 3 plus sentences."* ("CodyLoveday", 3★); *"The questions on the screen are so tiny. […] the time runs out."* ([2]).
- **Vanishing feedback / hidden rules.** *"Have to watch a video to see the answer, then it throws away the answer before you can figure out how you got it wrong!"* ([2]); *"I would think about automatically showing the 'How to Play' screen on a user's first visit…"* (`44770525`) ([10]).
- **Luck / leaderboards.** The Impossible Guessing Game: *"Seriously no instructions? Dumbest game ever!!"*; *"it's jus a random guess the dot game with no pattern at all."*; *"The highscore board top three scores are hacked."* ([4]). A Turkish Fermi review notes the notes box hides typed text ([6]).

### 2.6 Case-interview guesstimates

r/consulting (`l2vwimp`, 2024): *"I hate guesstimate market sizing so fucking much … forced me to waste hours of my life preparing for that garbage lol"* ([9]). "Interview was today." (2018): *"The interview went perfect … except for the part where he threw a guesstimate question at me."* ([9]) PrepLounge: *"There's no right or wrong answer … less concerned about the specific number … than the approach you took"*; target *"not deviate more than 20%"*; *"A stumbling block … is the starting figure."* ([15]).

### 2.7 What works well

1. **Credit reasoning over the number.** UMD: *"(In this problem, the answer is only worth 2 points. Almost all of the credit is given for your showing correct reasoning clearly.)"* ([14]); CourseSource (2023): assumptions, explicit unit conversion, clear communication ([16]); ESM (2023, n=224 prospective teachers): flexibility across multiple solutions correlates with fewer and less severe errors ([16]).
2. **Show the chain and napkin math.** Fermi Quiz: *"See the answer, how to work it out and a fun fact"*; Fynal: *"an explanation and the napkin math"*; Fermi (Turkey): napkin calculation, source, guess distribution ([6]). HN: *"I really liked seeing the chain instead of having to mush all the factors in my head."* (`44774484`) ([10]).
3. **Hints and second chances.** Fermi Quiz: *"Hints never cost points."* ([6]); the HN game added a hint after the second miss.
4. **Date and source answers.** Guesstimate: Daily Five: *"Changing facts name their reference year."* ([6]).
5. **Calibration and comparison.** Intuii's 90% range: *"Too narrow and you'll miss. Too wide and you'll pay for playing it safe."* ([6]); Fynal flags systematic underestimation ([6]).
6. **No default timer.** Guesstimate: Daily Five *"No timer."*; Strange Measures *"No penalty timers"* ([6]).

## 3. Notes for Saber

Saber's `magnitude`/`sizing` contract already has `hint`, `explain`, canonical units, optional `dimension` conversion, tolerance bands and `asOf` (`docs/QUESTION_BANK_EXPANSION.md`, `docs/ANSWER_UNITS.md`, `docs/CROWD_STATS.md`). Gaps and validations:

- **Put scope in the prompt text**, not only metadata: population, place, year ("in Spain in 2024", "worldwide", "per day").
- **Make bands visible and factor-symmetric:** `CROWD_STATS.md` already uses log-normal error (σ≈0.65) and within-2×; show it ("1.4× off — inside 2×: +X").
- **EN/ES parsing is a feature:** accept `1.234,5`, `1,2 millones`, spaces, scientific notation; consider a magnitude keypad (`×1.000 / ×1.000.000 / 10^n`) as Fermi Quiz and Fermi (Turkey) do.
- **Ban convention-dependent items**; keep explanations short, persistent, with source/year.

## 4. Press and secondary coverage

No mainstream press review of a daily Fermi game was found: search engines blocked automated queries (DDG/Brave/Mojeek captchas; Bing unusable), so coverage relies on Hacker News ([10] [11] [12]), Wikipedia ([17] [18]), stores, Reddit, Stack Exchange and abstracts. Wikipedia: estimates are usually order-of-magnitude and *"while the estimate is almost certainly incorrect, it is also a simple calculation that allows for easy error checking"* ([17]).

## 5. Mistakes Saber must not repeat

1. **Unstated scope** — court vs roster, global vs Spain vs US, "now" vs a year.
2. **Hidden scoring bands** — explain "within 2×" before entry and in the reveal.
3. **Linear ±% tolerances on order-of-magnitude quantities** — use factor bands (≤1.5×, ≤2×, ≤5×, ≤10×) and log-distance so ×2 over = ×2 under.
4. **Zero credit for near misses** — continuous partial credit plus "1.8× too high".
5. **Wild guesses winning** — score absolute closeness on a factor scale; never "closest among bots"; no fake opponents or hackable leaderboards.
6. **Exact-recall trivia as estimation** (Messi goals, NFL schedule) — drop, date/source, or make it reasoning.
7. **Undefined conventions** ("instruments in an orchestra") — specify or avoid.
8. **Silently ageing facts** — every changing figure needs `asOf`, source and scheduled re-verification.
9. **False precision / number-only reveals** — round to 1–2 significant figures; show napkin math/factor chain, source and year; keep the explanation visible.
10. **Locale traps** — accept comma/dot/space separators, `mil millones` vs `billón`, scientific notation; echo the parsed number before submit.
11. **Default timers** — never start a timer before the prompt is readable; no ads mid-round.
12. **Repeats** — track served items per player, hide played ones, keep a deep archive.
13. **Ambiguous widgets** — "too high/too low" in words, sliders with visible values, working notes fields, a first-run "how to play" example.
14. **Store naming** — "estimation game" on the App Store is dominated by the trick-taking card game "Estimation" (Pocket Estimation, 1,918 ratings, 4.65★) ([7]); say "Fermi", "estimation quiz" or "guess the number" in store copy.

## 6. Method and limitations

**Done (2026-12-31):** iTunes lookup (~60 apps, 23 descriptions) and reviews RSS (most-recent pages 1–10): How Many n=397/3,040 ratings, 1% Club n=93/423, Higher or Lower n=28/793, Impossible Guessing Game n=19/27, Know-it-all DE n=15, Guesstimate Game n=3/35, Fermi (TR) n=4, Pocket Estimation n=50. Google Play search + `tr.fermi.app` page (reviews need JS). Pullpush Reddit before HTTP 429: r/boardgames Wits & Wagers thread (submission + 25 comments), r/consulting guesstimate submissions (36) and comments (25); direct Reddit blocked; BoardGameGeek 403/401. HN Algolia (3 threads: 42/115/3 comments). Stack Exchange API (physics; matheducators/academia gave nothing usable). OpenAlex abstracts (5 papers); PrepLounge, UMD PERG, Wikipedia; local `game-miner` for Magnitudle metadata only ([19]).

**Limitations:** dedicated Fermi-game reviews are essentially absent (0–5 ratings per 2026 app), so evidence comes from adjacent products and consulting/teaching sources; store descriptions are claims, not verified behaviour. Review samples are non-random partial slices (most-recent RSS, US unless noted); counts (51/397 wrong-answer, 30/397 input) are keyword matches, directional only. Reddit is a non-random snapshot cut short by rate limits; removed threads are unreadable. Search engines were unavailable (press/blogs may exist); no app was play-tested.

## 7. Sources (accessed 2026-12-31)

1. App Store — *How Many – Trivia Game* (id 1588853290; 4.50★, 3,040 ratings; 397 RSS reviews). https://apps.apple.com/us/app/how-many-trivia-game/id1588853290
2. App Store — *The 1% Club TV Show Quiz Game* (id 6499320352; 3.85★, 423 ratings; 93 RSS reviews). https://apps.apple.com/us/app/the-1-club-tv-show-quiz-game/id6499320352
3. App Store — *The Higher or Lower Game* (id 1643398769; 4.63★, 793 ratings; 28 RSS reviews). https://apps.apple.com/us/app/the-higher-or-lower-game/id1643398769
4. App Store — *The Guesstimate Game* (id 1054816504; 4.69★, 35 ratings; 3 reviews) https://apps.apple.com/us/app/the-guesstimate-game/id1054816504 ; *The Impossible Guessing Game* (id 862782928; 3.96★, 27 ratings; 19 reviews) https://apps.apple.com/us/app/the-impossible-guessing-game/id862782928
5. App Store — *Know-it-all – A guessing game* (id 1522005194; 4.44★, 9 US ratings; 15 German-store reviews). https://apps.apple.com/us/app/know-it-all-a-guessing-game/id1522005194
6. iTunes lookup API (`itunes.apple.com/lookup?id=<ID>&country=us`) descriptions: Fermi: Daily Estimation Quiz, Fermi Quiz, Intuii, Fynal, Ballpark, Alidade, Magnitudle, Big Numbers, Guesstimate It!, Guesstimate: Not Trivia!, Guesstimate: Daily Five, Strange Measures, Squeeze, Wits & Bets, Bets & Guesses, Fermi, Fermi Practice Drill with AI; Google Play *Fermi: Günlük Bilgi Yarışması* https://play.google.com/store/apps/details?id=tr.fermi.app
7. App Store — *Pocket Estimation* (id 1070436562; 4.65★, 1,918 ratings; 50 reviews). https://apps.apple.com/us/app/pocket-estimation/id1070436562
8. Reddit r/boardgames — "Wits and Wagers better questions" (`1f2zryy`, 2024-08-28) + comments via pullpush.io. https://www.reddit.com/r/boardgames/comments/1f2zryy/wits_and_wagers_better_questions/
9. Reddit r/consulting — pullpush guesstimate queries (`8xhguf`, `2ykqyc`, `l2vwimp`). https://www.reddit.com/r/consulting/comments/8xhguf/ ; https://www.reddit.com/r/consulting/comments/2ykqyc/ ; https://www.reddit.com/r/consulting/comments/1cljdmh/best_mckinsey_roast_ive_seen_so_far/l2vwimp/
10. Hacker News — "Show HN: Wordle-style game for Fermi questions" (item 44769338, 2025-08-02, 42 comments; via `hn.algolia.com/api/v1/items/44769338`). https://news.ycombinator.com/item?id=44769338 ; https://www.fermiquestions.org/
11. Hacker News — "Why I ask 'how many golf balls fit on a bus?' in job interviews" (item 3963920, 2012-05-12, 115 comments). https://news.ycombinator.com/item?id=3963920
12. Hacker News — "Show HN: Estimatle, a daily number guessing game" (item 49097154, 2026-07-29). https://news.ycombinator.com/item?id=49097154
13. Physics Stack Exchange — q. 604541 https://physics.stackexchange.com/questions/604541/ ; q. 25739 https://physics.stackexchange.com/questions/25739/ ; q. 136138 https://physics.stackexchange.com/questions/136138/ (Stack Exchange API 2.3).
14. University of Maryland PERG — *Fermi Problems Site* (last modified 2002-06-21). https://www.physics.umd.edu/perg/fermi/fermi.htm
15. PrepLounge — *Market Sizing*, Case Interview Basics. https://www.preplounge.com/en/case-interview-basics/market-sizing
16. OpenAlex (`api.openalex.org/works/https://doi.org/<DOI>`): "Pre-service teachers' flexibility and performance in solving Fermi problems", *Educational Studies in Mathematics* (2023) https://doi.org/10.1007/s10649-023-10220-5 ; "Learning How to Make 'Good Enough' Estimations", *CourseSource* (2023) https://doi.org/10.24918/cs.2023.23 ; "The use and potential of Fermi problems in the STEM disciplines…", *ZDM* (2019) https://doi.org/10.1007/s11858-019-01075-3 ; "Fermi problems in standardized assessment in grade 8", *Quadrante* (2021) https://doi.org/10.48489/quadrante.23587 ; "Fermi problems as a hub for task design…", *Teaching Mathematics and its Applications* (2023) https://doi.org/10.1093/teamat/hrad002 ; "Fermi questions", *The Physics Teacher* (1999) https://doi.org/10.1119/1.880277
17. Wikipedia — "Fermi problem" (oldid 1391421484). https://en.wikipedia.org/wiki/Fermi_problem
18. Wikipedia — "Wits and Wagers" (oldid 1374338681). https://en.wikipedia.org/wiki/Wits_and_Wagers
19. Local files: `~/source/game-miner/studies/daily-trends/TRENDS_BRIEF.md`, `…/data/magnitudle-size-it-up/` (collected 2026-12-30).
