# Saber — ads assessment (Dec 2026)

**Status:** assessment only. No ad network is integrated, no third-party script is loaded, and the default app stays ad-free. A layout-only mock is available behind an explicit query flag: `?ads=1` (both slots), `?ads=banner` or `?ads=native` on the result screen. It renders labelled placeholder boxes with no network requests.

## 1. Guardrails (non-negotiable)

Saber's position is a 3-minute daily ritual with **no forced ads, no lives, no ad spam** — the review evidence in `ROADMAP.md` is blunt: ads appear in ~48% of word-trivia reviews and skew heavily negative (1,061 negative vs 184 positive mentions). Monetisation must stay respectful:

- **Never during a question or a timed Blitz round.** No banner over options/inputs, no interstitials before/inside the daily, no audio that plays without a tap.
- **Nothing blocks Share or the result.** The result screen is the growth loop; an ad must not sit between the player and sharing/challenging.
- **Rewarded = opt-in, never bait-and-switch.** If there is no fill, say so and do not take away the hint/repair the player was promised.
- **Honest labels:** "Anuncio" / "Patrocinado" on every unit, including sponsored questions. No fake close buttons, no accidental-tap layouts, no sticky bottom banner eating the mobile viewport.
- **No layout shift:** reserve the exact slot height before the ad loads (CLS = 0 target).
- **Privacy first (EU/Spain):** a Google-certified CMP/TCF consent flow is required before any personalised ad loads in the EEA/UK; no ad SDK before consent; ATT prompt on iOS if packaged; update the privacy policy and store data-safety forms. Keep a consent-free, ad-free path for everyone who declines.

## 2. Where ads could sit, and which formats make sense

| Format | Placement | Fit for Saber | Notes |
|---|---|---|---|
| **Rewarded video** (15–30 s) | Already-demoed flows: unlock a hint, repair a streak (one extra in the future: replay an archive day) | **High** — opt-in, positive value exchange, matches the existing "fair-play demo" UI | Cap ~2–3 per day; never required to finish a daily; show a clear confirm before playing. Native SDK (AdMob) gives much better fill/UX than mobile web rewarded video. |
| **Banner** (responsive 320×100 mobile / 468×60 desktop) | **Result screen only**, at the very bottom after Share / Play again, or between the breakdown/fun-vote and the footer — never above the primary CTA | **Medium** — low revenue but low friction if below the fold and height-reserved | ~1 impression per completed run. No home-screen banner (keeps the hero cover clean), no sticky anchor banner. |
| **Interstitial** (full-screen, skippable) | Only after a result, before *starting another* practice/Blitz run; never before the daily, never on share | **Low for v1** — high churn risk for a 3-minute habit | If ever tested: hard frequency cap (e.g. 1 per 3 runs and ≥3 min apart), 5 s skip, no interstitials on the daily or on rematch. Expect negative review mentions. |
| **Native / sponsored question** | Clearly labelled card on the result screen (`?ads=native` mock), or a branded bonus question inside **Practice** | **High upside, brand-safe** — matches editorial identity and can be sold direct (turismo, cine, museos, libros, marcas españolas) | Keep the scored daily mix editorially independent: sponsored questions should not count toward streak/leaderboards, or must be explicitly labelled and editorially controlled. Better CPM than display and no third-party tracker if sold direct. |
| **Home / play screen** | — | **No** | Would undercut the "no ad spam" positioning and hurt first-session retention. |

**Recommended first test (when there is traffic):** one rewarded video (hint) + one height-reserved banner at the bottom of the result screen, with a one-time "Remove ads" purchase. Add direct-sold native/sponsored cards as a second step; leave interstitials off unless data shows a huge practice-mode repeat rate.

## 3. Impact on page weight, performance and privacy

Today the app is **self-contained and dependency-free on the client**: ~180 KB of JS/CSS/HTML/question data on the solo app, ~280 KB of self-hosted fonts, no external requests, no analytics/tracking cookies (only an optional same-origin HttpOnly auth session cookie when Google sign-in is enabled), no build step. That is a real differentiator and part of the brand promise ("no ad spam", no tracking).

A real ad integration changes that picture:

- **JavaScript weight:** a display/rewarded ad SDK plus consent tooling typically adds **150–500 KB+** of third-party JS and several network requests; header bidding/mediation multiplies this. On a mid-range phone on 4G this can rival or exceed the whole game payload. Mitigation: load the SDK lazily **only on the result screen / after tapping "watch" for rewarded**, never before first paint; one network first (AdSense/Ad Manager on web, AdMob in a Capacitor app), no header bidding initially.
- **Cookies/identifiers:** ad networks set cookies/local storage and collect device identifiers; EU consent (TCF v2.2 CMP), a consent banner, `ads.txt`, privacy-policy and cookie-policy updates are needed. If we use a consent-free contextual-only setup, revenue drops but privacy stays close to today's promise. Analytics (if added) should be privacy-friendly and separate from ad tracking.
- **Performance/UX risks:** layout shift (reserve fixed slot), main-thread work/Jank on mobile, ad-blocker breakage, blank white boxes when there is no fill, and lower perceived quality. Ads must never appear in the play view or delay the question card.
- **Revenue reality check:** at low DAU, display ads are pennies. Rough formula (validate with real quotes): monthly revenue ≈ DAU × impressions per DAU ÷ 1000 × eCPM. One result banner per daily run at a €1–3 eCPM in Spain is roughly **€0.001–0.003 per run**; a completed rewarded video at €8–15 eCPM is roughly **€0.01–0.02 per view**. Meaningful revenue needs either scale (tens of thousands of DAU) or higher-value direct-sold sponsored questions/Club/one-time unlock. Ads should be an experiment with kill criteria, not the business model.

## 4. Static web/PWA vs packaged app

| | Static web / PWA | Packaged app (Capacitor wrapper) |
|---|---|---|
| Display banners | AdSense / Google Ad Manager works, but eCPM/fill are lower and ad blockers hit harder | AdMob banner: better fill/eCPM, native rendering |
| Rewarded video | Awkward on mobile web: autoplay policies, IMA SDK, patchy fill, especially iOS Safari/PWA; some networks restrict web rewarded | AdMob rewarded video: the standard, reliable opt-in flow; best fit for hints/streak repair |
| Interstitials | Possible but poor UX | Native interstitial if ever needed |
| Remove-ads / Club | Needs external payment (Stripe/Paddle) and entitlement storage; web can't use store IAP | Play Billing / StoreKit; already referenced in the shop copy; 15% platform fee under small-developer terms |
| Consent/privacy | CMP needed; no app-store data-safety forms; no ATT | CMP + ATT (iOS) + Play/App Store data-safety declarations; store review |
| Distribution & cost | One URL, instant updates, no store fees/review, share links work everywhere, Tailscale preview trivial | App Store €99/yr + Play €25 one-time, store review, build pipelines, WebView quirks, two release channels |
| Groups | Same-origin `/api/groups` works directly | WebView loads the same app + API (needs production HTTPS host, ATS/cleartext config); push notifications/instant updates need extra native work |

**Implication:** rewarded video and IAP are materially better in a packaged app, while result-screen banners and direct-sold sponsored cards work on both. The web app stays the source of truth; a Capacitor shell can be added later without rewriting game logic.

## 5. Suggested rollout

1. **Now (done):** keep default ad-free; judge layout with `?ads=1|banner|native`; measure baseline retention/share; no SDK in the bundle.
2. **If retention holds and ads are green-lit:** add consent + privacy policy, then one result-screen banner on web (lazy-loaded) and measure eCPM, fill, CLS/LCP, completion, D1/D7, share rate and ad-block rate. Kill criteria: any drop in completion/share/D7 or CLS > 0.1.
3. **If rewarded ads / remove-ads become a priority:** ship the Capacitor wrapper with AdMob rewarded (hints/repair) + Play Billing remove-ads. Keep no forced interstitials.
4. **Editorial sponsorship:** sell a small number of clearly labelled native/sponsored question cards (direct sales, no tracker) — highest brand fit and best revenue per impression without degrading the daily ritual.
