# Saber — web/PWA vs packaged app vs rebuild

**Recommendation: stay web-first (PWA), and package the same code with Capacitor only when app-store distribution, rewarded ads or in-app purchases justify it. Do not rebuild Saber in a game engine or a separate native codebase.**

## Why this app does not need a different engine

- **Tiny, text-and-UI product:** the app is ~180 KB of dependency-free HTML/CSS/vanilla JS (~52 KB gzipped) on main, ~230 KB with the groups client on the groups branch plus ~280 KB of self-hosted fonts; no build step, no npm dependencies, no canvas/WebGL/audio/physics, no device sensors. The heavy lifting is content, the matcher in `logic.js`, and DOM/CSS animation — all ideal for the browser.
- **One codebase, instant iteration:** the same files serve desktop and mobile, EN/ES, share links and challenge links. A fix ships on refresh; testing on the phone is just opening the Tailscale URL or a local port. A Unity/Godot/native rebuild would mean rewriting the game, content bank, matcher, stats and groups client, then maintaining 2–3 codebases for a 3-minute daily quiz.
- **Server side already fits:** groups live on a zero-dependency Node server (`/api/groups`, in-memory PoC, polling every 1.5 s). That is a normal web API the PWA and a Capacitor WebView both use unchanged; it does not need a native backend.
- **Sharing and challenges are URL-native:** `?ch=…` challenge links and group invite links (`?group=CODE`) are core growth loops. On the web they open in any browser without an install; inside a packaged app you would still need a universal/app link or a web fallback.

## Option A — stay web / PWA (recommended base)

**What it gives you:** one codebase, no store fees/review, instant updates, cheap hosting (any static host; `server.js` for groups), share links work everywhere, Tailscale preview unchanged.

**What to add to make it a real PWA:** the repo currently has *no* manifest or service worker, so "installable" is mostly the browser's Add to Home Screen shortcut. Cheap next step: add `manifest.webmanifest` (name, icons, `display: standalone`, theme colour), a tiny service worker that caches the shell/fonts/content for offline solo play (cache-first, versioned; groups still needs network), and an install prompt on Android. That keeps the dependency-free design (~1 small extra file) and turns "add to home screen" into a proper installed app.

**Limits:** rewarded video/interstitials on mobile web are unreliable and lower-yield than native SDKs; AdSense banners work but are weaker; there is no Play/App Store discovery; iOS PWA push/background support is improving but more limited than native; in-app purchases need a web payment provider (which actually avoids the 15–30% store fee, but adds tax/entitlement handling).

## Option B — Capacitor wrapper of the same web app (recommended when stores/ads matter)

Capacitor bundles the existing `index.html` + JS/CSS in a native shell; almost all code is reused. It is the cheapest route to the App Store/Play Store.

**Gains:** AdMob rewarded video (great fit for opt-in hints/streak repair), reliable banner ads, Play Billing/StoreKit for the one-time "Remove ads"/Fair Play bundle and Club (already described in the shop copy), native share sheet, push notifications for streak/group invites, home-screen icon and store discovery.

**Costs:** Xcode/Android Studio build chain, Apple Developer €99/year + Google Play €25 one-time, store review cycles and privacy/data-safety declarations, ATT consent on iOS (lowers personalised-ad opt-in), WebView quirks and plugin maintenance, two release channels to keep in sync. The app would need a **production HTTPS origin** for groups and live sessions (and ATS/cleartext config for local dev). App size stays small (a few MB wrapper + assets vs tens/hundreds of MB for an engine build).

## Option C — rebuild in a different engine (Unity, Godot, React Native, Flutter, native Swift/Kotlin)

**Gains:** none that Saber currently needs; native UI/animations are already achievable with CSS, and the game has no real-time 2D/3D, heavy audio or device-hardware requirements. React Native/Flutter would still be a rewrite of DOM/CSS and would not make ads or billing easier than Capacitor.

**Costs:** rewrite of all screens, content rendering/RTL-like text layout, matcher and share encoding (risk of behavioural drift from the tested `logic.js`), a second release pipeline, larger binary, slower editorial/copy updates, and no benefit for SEO/share links unless a web version is maintained too.

## Ads, sharing and groups at a glance

| Need | Web/PWA | Capacitor + web code | Rebuild in engine |
|---|---|---|---|
| Daily/archive/practice/copy updates | Instant | Instant (JS bundle) or ship review for shell changes | Full rebuild/review |
| Challenge & share links | Native URLs, no install | Needs deep links/app links + web fallback | Needs deep links + web fallback |
| Groups & live sessions | Same origin `/api/groups` | WebView + production HTTPS API; push via plugin | Rewrite client, reuse API |
| Result banner ads | AdSense/Ad Manager (weaker) | AdMob (better fill/eCPM) | Native ad SDK |
| Rewarded video | Unreliable on mobile web | AdMob rewarded (reliable) | AdMob rewarded |
| Remove-ads / Club | Web payments (Stripe etc.), no store fee | Play Billing/StoreKit, 15–30% fee | Store billing |
| Maintenance cost | Lowest | Low–medium (builds/store releases) | Highest |

## Suggested path

1. **Now:** keep `main` as the web app (solo) and `groups` as the deployable groups branch; both are the same web codebase. Add manifest + service worker if offline/install polish is wanted.
2. **Later, if retention and monetisation warrant it:** add a `capacitor/` shell (or a separate branch/worktree) that wraps the web build, adds AdMob rewarded + banner (per `ADS_ASSESSMENT.md`) and Play Billing for Remove ads/Club, and uses the production HTTPS groups server. Keep the PWA live in parallel — same code, no fork in game logic.
3. **Only revisit an engine** if Saber evolves into something genuinely real-time/graphical (e.g. animated multiplayer party game with physics/audio) — and even then keep the content, matcher and API in this repo.
