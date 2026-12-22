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

## Local commands

```bash
npm ci
npx playwright install --with-deps chromium
npm run validate    # Check HTML, scripts, ES modules, and staging output
npm run test:e2e    # Run Playwright E2E tests against local static server
```

> **Note for the ES6 module refactor:** keep all local asset/script/style references relative (`./css/...`, `./js/...`) rather than root-relative (`/js/...`) so both `same-age.com/` and `same-age.com/dev/` resolve correctly.
