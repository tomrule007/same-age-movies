# Same Age Movies

A simple web app that helps you find movies that were released when you were the same age your kids are now. Relive your childhood by sharing your favorite classics with the next generation.

## How to use

1. Enter your birthday (month and year).
2. Enter your child's birthday (month and year).
3. The app calculates the time period when you were that age and suggests movies from then!

* Birthdays and aliases are only stored locally and never leave your device.

## Development & Release Workflow

This repo uses a two-branch workflow with automated GitHub Actions CI/CD and GitHub Pages:

1. **Feature/fix branch → PR to `dev`**
   - Runs `Validate Site` and `E2E Tests` (Playwright Chromium with mocked TMDB fixtures).
   - Merging into `dev` deploys a preview build to **https://same-age.com/dev/** (`noindex, nofollow`).
2. **Test on `same-age.com/dev/`**
3. **Release PR from `dev` → `main`**
   - Runs `Validate Site`, `E2E Tests`, and generates a `Release PR Preview` changelog summary.
   - Merging into `main` deploys production to **https://same-age.com/** and publishes a CalVer GitHub Release (`vYYYY.MM.DD`).

Deploys are cache-busted automatically: `scripts/stage-site.mjs` appends a
shared content hash (`?v=<hash>`) to every CSS/JS reference in the staged
output (stylesheet, modulepreload/script tags, and relative module imports),
because CSS/JS are served with a multi-hour `Cache-Control` while
`index.html` gets 10 minutes. Any CSS/JS change produces a new hash, so
browsers pick up new assets on their next page load after a deploy.

## Local commands

```bash
npm ci
npx playwright install --with-deps chromium
npm run validate    # Check HTML, scripts, ES modules, and staging output
npm run test:e2e    # Run Playwright E2E tests against local static server
```

## Project structure

No build step: the browser loads native ES modules directly.

- `index.html` — markup only, plus a tiny inline script that applies the
  stored theme before first paint (to avoid a flash of the wrong theme).
- `css/styles.css` — all styles.
- `js/main.js` — entry point; calls each module's `init…()` function, then
  runs startup on `DOMContentLoaded`.
- `js/state.js` — the single shared mutable state object.
- `js/dom.js` — cached DOM element references.
- Domain modules: `theme.js`, `dates.js`, `storage.js`, `regions.js`,
  `overlay.js`, `people.js`, `saved.js`, `feed.js`, `tmdb.js`, `wizard.js`,
  `detail.js`, `share.js`, and `shared.js` (shared-link landing view).
  `js/userback.js` is the third-party feedback widget, kept separate.

> Keep all local asset/script/style references relative (`./css/...`,
> `./js/...`, and relative `import` paths) rather than root-relative
> (`/js/...`) so both `same-age.com/` and `same-age.com/dev/` resolve
> correctly.

## Modern web platform notes

The app follows [Google's Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance)
where it fits a no-build-step static site:

- **Scrolling** — the feed is a native CSS scroll-snap scroller
  (`mandatory` in single-card mode, `proximity` in two-card mode) with
  `overscroll-behavior-y: contain`. Infinite loading in both directions is
  triggered by `IntersectionObserver` sentinels with a 300px prefetch
  margin, not by scroll-event geometry reads; the remaining scroll
  listener is passive and rAF-throttled, and "current card" bookkeeping
  runs on `scrollend`. Smooth scrolling is gated on
  `prefers-reduced-motion: no-preference`.
- **Rendering** — offscreen cards use `content-visibility: auto` with
  `contain-intrinsic-size`, posters reserve their 2:3 box, the
  closest-match poster is `fetchpriority="high"` (all others lazy), TMDB
  origins are `preconnect`ed, and every ES module is `modulepreload`ed
  (validate checks the list stays in sync with `js/`).
- **Responsiveness (INP)** — density/rating changes yield via
  `scheduler.yield()` so the tapped control paints before the feed
  re-renders; the TMDB cache persists at idle time
  (`requestIdleCallback`), forced on page hide.
- **Accessibility** — overlays make the background `inert`, move focus
  into the panel, and restore it on close; toggles expose
  `aria-pressed`; the feed is a `role="feed"` with `aria-posinset` /
  `aria-current` on cards; saved/search rows are native `<button>`s.
- **Installability** — `manifest.webmanifest` + SVG/180px icons,
  `viewport-fit=cover` for safe-area insets, `color-scheme` meta.

Deliberately not adopted yet: native `<dialog>`/Popover for the sheets
and density menu, View Transitions, and a strict CSP (the inline theme
script and the Userback widget need auditing first). These are good
follow-up PRs.
