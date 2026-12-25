import { expect, test } from "@playwright/test";
import { getRelativeTestDates, mockTmdb, seedPeopleAndRegion } from "./fixtures/tmdb.mjs";

const dates = getRelativeTestDates();

test.describe("Same Age Movies E2E", () => {
  test("first-time splash and 2-step onboarding wizard populate the feed", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await mockTmdb(page, dates);
    await page.goto("/");

    // Splash screen appears for new users
    await expect(page.locator("#splash-overlay")).toBeVisible();
    await page.locator("#splash-start-btn").click();

    // Step 1: Adult birthday
    await expect(page.locator("#wizard-overlay")).toBeVisible();
    await page.locator("#wizard-adult-name").fill("Alex");
    await page.locator("#wizard-adult-birthday select[aria-label='Month']").selectOption(dates.adultMonth);
    await page.locator("#wizard-adult-birthday select[aria-label='Year']").selectOption(dates.adultYear);
    await page.locator("#wizard-next-btn").click();

    // Step 2: Kid birthday — final step (region is auto-detected, no step 3)
    await expect(page.locator(".wizard-step-dot")).toHaveCount(2);
    await expect(page.locator("#wizard-region-list")).toHaveCount(0);
    await page.locator("#wizard-kid-name").fill("Maya");
    await page.locator("#wizard-kid-birthday select[aria-label='Month']").selectOption(dates.kidMonth);
    await page.locator("#wizard-kid-birthday select[aria-label='Year']").selectOption(dates.kidYear);
    await expect(page.locator("#wizard-next-btn")).toHaveText("Let's go →");
    await page.locator("#wizard-next-btn").click();

    // Wizard closes, navbar & feed load
    await expect(page.locator("#wizard-overlay")).toBeHidden();
    await expect(page.locator("#navbar")).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Skybridge Adventures" })).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Midnight Compass" })).toBeVisible();

    // Reload preserves onboarding state
    await page.reload();
    await expect(page.locator("#splash-overlay")).toBeHidden();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("enforces TMDB discover regression guards and excludes adult/out-of-window movies", async ({ page }) => {
    const { discoverRequests } = await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();

    // Verify at least one discover call was made and all satisfy regression guards
    expect(discoverRequests.length).toBeGreaterThan(0);
    for (const url of discoverRequests) {
      expect(url.searchParams.get("include_adult")).toBe("false");
      expect(url.searchParams.has("region")).toBe(false);
      expect(url.searchParams.has("release_date.gte")).toBe(false);
      expect(url.searchParams.has("release_date.lte")).toBe(false);
      expect(url.searchParams.has("with_release_type")).toBe(false);
      expect(url.searchParams.get("primary_release_date.gte")).toBeTruthy();
      expect(url.searchParams.get("primary_release_date.lte")).toBeTruthy();
    }

    // Adult-only and mislabeled crossover movies must never appear
    await expect(page.locator(".movie-card", { hasText: "Adult Only Film" })).toHaveCount(0);
    await expect(page.locator(".movie-card", { hasText: "Mislabeled Adult Crossover" })).toHaveCount(0);

    // Movie outside requested primary release window must be discarded
    await expect(page.locator(".movie-card", { hasText: "Out Of Window Reissue" })).toHaveCount(0);
  });

  test("saves and removes movies with persistence and undo toast", async ({ page }) => {
    await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    const card = page.locator(".movie-card", { hasText: "Starlight Meadow" });
    await expect(card).toBeVisible();

    // Save movie
    await card.locator("[data-action='toggle-save']").click();
    await expect(card).toHaveClass(/is-saved/);
    await expect(page.locator("#favorites-count")).toHaveText("1");

    // Reload keeps saved state
    await page.reload();
    await expect(page.locator("#favorites-count")).toHaveText("1");

    // Open saved movies panel & verify entry
    await page.locator("#favorites-btn").click();
    await expect(page.locator("#saved-panel")).toBeVisible();
    await expect(page.locator("#saved-list")).toContainText("Starlight Meadow");

    // The open-details button must not inherit the remove (×) button's
    // red, larger text styling.
    await expect.poll(async () => page.locator(".saved-open").first().evaluate((open) => {
      const row = open.closest(".saved-row");
      const remove = row.querySelector(".saved-remove");
      return getComputedStyle(open).color === getComputedStyle(row).color
        && getComputedStyle(open).color !== getComputedStyle(remove).color
        && getComputedStyle(open).fontSize === "13px";
    })).toBe(true);

    // Remove and Undo via toast
    await page.locator("#saved-list button[data-remove-saved]").first().click();
    await expect(page.locator("#favorites-count")).toHaveClass(/is-empty/);
    await expect(page.locator("#favorites-count")).toHaveText("");
    await expect(page.locator("#toast")).toHaveClass(/show/);
    await page.locator("#toast-action").click();
    await expect(page.locator("#favorites-count")).toHaveText("1");
    await expect(page.locator("#saved-list")).toContainText("Starlight Meadow");
  });

  test("opens movie detail modal with mocked metadata and closes cleanly", async ({ page }) => {
    await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    const card = page.locator(".movie-card", { hasText: "Starlight Meadow" });
    await expect(card).toBeVisible();

    await card.locator("[data-action='open-details']").click();
    await expect(page.locator("#detail-modal")).toBeVisible();
    await expect(page.locator("#detail-body")).toContainText("Starlight Meadow");
    await expect(page.locator("#detail-body")).toContainText("Two friends discover a glowing shortcut");
    await expect(page.locator("#detail-body")).toContainText("8.4");
    await expect(page.locator("#detail-body")).toContainText("1h 36m");
    await expect(page.locator("#detail-body")).toContainText("SampleStream");

    // Poster keeps its 2:3 aspect: width/height attributes are hints, and
    // the height attribute must not stretch it to a fixed 513px tall.
    const posterBox = await page.locator(".detail-hero-poster").boundingBox();
    expect(posterBox).not.toBeNull();
    expect(Math.abs(posterBox.width / posterBox.height - 2 / 3)).toBeLessThan(0.05);
    expect(posterBox.height).toBeLessThan(300);

    await page.locator("#detail-close").click();
    await expect(page.locator("#detail-modal")).toBeHidden();
  });

  test("filters feed by density (movie selection) and rating chips", async ({ page }) => {
    await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    // Default density is "Top hits" (minVotes 3000)
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Little Comet" })).toHaveCount(0);
    await expect(page.locator(".movie-card", { hasText: "Quiet Lanterns" })).toHaveCount(0);

    // No navbar density selector or quick rating chips anymore
    await expect(page.locator("#density-menu-btn")).toHaveCount(0);
    await expect(page.locator("#quick-rating-toggle")).toHaveCount(0);

    // Switch to "Popular" (minVotes 800) in Settings > Display & filters
    await page.locator("#menu-btn").click();
    await expect(page.locator("#menu-panel")).toBeVisible();
    await page.locator("details.advanced-settings summary").click();
    await page.locator("#density-toggle button[data-density='popular']").click();
    await page.locator("#menu-save-btn").click();
    await expect(page.locator("#menu-panel")).toBeHidden();
    await expect(page.locator(".movie-card", { hasText: "Little Comet" })).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Quiet Lanterns" })).toHaveCount(0);

    // Switch to "Everything" (minVotes 0)
    await page.locator("#menu-btn").click();
    await expect(page.locator("#menu-panel")).toBeVisible();
    await page.locator("#density-toggle button[data-density='all']").click();
    await page.locator("#menu-save-btn").click();
    await expect(page.locator("#menu-panel")).toBeHidden();
    await expect(page.locator(".movie-card", { hasText: "Quiet Lanterns" })).toBeVisible();

    // Toggle PG-13 rating off in Settings > Display & filters
    await expect(page.locator(".movie-card", { hasText: "Midnight Compass" })).toBeVisible();
    await page.locator("#menu-btn").click();
    await expect(page.locator("#menu-panel")).toBeVisible();
    await page.locator("#rating-toggle button[data-rating='PG-13']").click();
    await page.locator("#menu-save-btn").click();
    await expect(page.locator("#menu-panel")).toBeHidden();
    await expect(page.locator(".movie-card", { hasText: "Midnight Compass" })).toHaveCount(0);
  });

  test("searches loaded feed and toggles theme with persistence", async ({ page }) => {
    await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();

    // Search loaded movies
    await page.locator("#search-btn").click();
    await expect(page.locator("#search-panel")).toBeVisible();
    await page.locator("#movie-search-input").fill("skybridge");
    await expect(page.locator("#search-results")).toContainText("Skybridge Adventures");
    await page.locator("#search-close").click();
    await expect(page.locator("#search-panel")).toBeHidden();

    // Theme toggle persists across reload
    await page.locator("#menu-btn").click();
    await expect(page.locator("#menu-panel")).toBeVisible();
    const initialTheme = await page.locator("html").getAttribute("data-theme");
    await page.locator("#theme-toggle-btn").click();
    const toggledTheme = await page.locator("html").getAttribute("data-theme");
    expect(toggledTheme).not.toBe(initialTheme);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", toggledTheme);
  });

  test("opens shared movie overlay from query parameters and cleans URL", async ({ page }) => {
    await mockTmdb(page, dates);

    await page.goto("/?m=1001&d=0");
    await expect(page.locator("#shared-overlay")).toBeVisible();
    await expect(page.locator("#shared-body")).toContainText("Starlight Meadow");
    await expect(page.locator("#shared-body")).toContainText("A movie shared with you");
    await expect(page.locator("#shared-body")).toContainText("same age as their kid is now");

    // Closing cleans the query string
    await page.locator("#shared-close").click();
    await expect(page.locator("#shared-overlay")).toBeHidden();
    expect(page.url()).not.toContain("m=1001");
  });

  test("wizard validates dates, supports Back, auto-detects region, and default names", async ({ page }) => {
    const { discoverRequests } = await mockTmdb(page, dates);
    await page.goto("/");

    await page.locator("#splash-start-btn").click();
    await expect(page.locator("#wizard-overlay")).toBeVisible();
    await expect(page.locator("#wizard-back-btn")).toBeHidden();

    // Next with no adult birthday shows the error and stays on step 1
    await page.locator("#wizard-next-btn").click();
    await expect(page.locator("#wizard-adult-error")).toBeVisible();
    await expect(page.locator(".wizard-panel[data-panel='0']")).toBeVisible();

    // Leave the name blank (defaults to "You") and pick a birthday
    await page.locator("#wizard-adult-birthday select[aria-label='Month']").selectOption(dates.adultMonth);
    await page.locator("#wizard-adult-birthday select[aria-label='Year']").selectOption(dates.adultYear);
    await page.locator("#wizard-next-btn").click();
    await expect(page.locator(".wizard-panel[data-panel='1']")).toBeVisible();
    await expect(page.locator("#wizard-adult-error")).toBeHidden();

    // Back returns to step 1 with the birthday retained, then forward again
    await page.locator("#wizard-back-btn").click();
    await expect(page.locator(".wizard-panel[data-panel='0']")).toBeVisible();
    await expect(page.locator("#wizard-adult-birthday select[aria-label='Month']")).toHaveValue(dates.adultMonth);
    await expect(page.locator("#wizard-adult-birthday select[aria-label='Year']")).toHaveValue(dates.adultYear);
    await page.locator("#wizard-next-btn").click();
    await expect(page.locator(".wizard-panel[data-panel='1']")).toBeVisible();

    // Kid step validates too; name left blank defaults to "Kid"
    await page.locator("#wizard-next-btn").click();
    await expect(page.locator("#wizard-kid-error")).toBeVisible();
    await page.locator("#wizard-kid-birthday select[aria-label='Month']").selectOption(dates.kidMonth);
    await page.locator("#wizard-kid-birthday select[aria-label='Year']").selectOption(dates.kidYear);
    // Kid step is the final step — no region step
    await expect(page.locator(".wizard-step-dot")).toHaveCount(2);
    await expect(page.locator("#wizard-next-btn")).toHaveText("Let's go →");
    await page.locator("#wizard-next-btn").click();
    await expect(page.locator("#wizard-overlay")).toBeHidden();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await expect(page.locator("#comparison-summary")).toContainText("You");
    await expect(page.locator("#comparison-summary")).toContainText("Kid");
    // Region auto-detected from locale (en-US in the test browser)
    expect(
      discoverRequests.some((url) => url.searchParams.get("certification_country") === "US")
    ).toBe(true);

    // Region can still be changed in Settings, with search
    await page.locator("#menu-btn").click();
    await page.locator("details.advanced-settings summary").click();
    await expect(page.locator("#region-row-current")).toContainText("United States");
    await page.locator("#region-row").click();
    await page.locator("#region-modal-search").fill("united king");
    await expect(page.locator("#region-modal-list button[data-region='GB']")).toBeVisible();
    await expect(page.locator("#region-modal-list button[data-region='US']")).toHaveCount(0);
    const requestsBeforeRegionChange = discoverRequests.length;
    await page.locator("#region-modal-list button[data-region='GB']").click();
    await expect(page.locator("#region-panel")).toBeHidden();
    await expect(page.locator("#region-row-current")).toContainText("United Kingdom");
    expect(await page.evaluate(() => localStorage.getItem("region"))).toBe("GB");
    await expect
      .poll(() =>
        discoverRequests
          .slice(requestsBeforeRegionChange)
          .some((url) => url.searchParams.get("certification_country") === "GB")
      )
      .toBe(true);
  });

  test("settings manages people: add, rename, switch selection, delete, and menu error", async ({ page }) => {
    await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);
    page.on("dialog", (dialog) => dialog.accept());

    await page.goto("/");
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();

    await page.locator("#menu-btn").click();
    await expect(page.locator("#menu-panel")).toBeVisible();
    await expect(page.locator("#adults-list .person-name-input")).toHaveCount(1);
    await expect(page.locator("#kids-list .person-name-input")).toHaveCount(1);

    // Add stays disabled until a birthday is picked; same birthdays as the
    // seeded people so the feed window (and fixture movies) don't change
    await expect(page.locator("#new-adult-add")).toBeDisabled();
    await page.locator("#new-adult-name").fill("Sam");
    await page.locator("#new-adult-birthday select[aria-label='Month']").selectOption(dates.adultMonth);
    await page.locator("#new-adult-birthday select[aria-label='Year']").selectOption(dates.adultYear);
    await expect(page.locator("#new-adult-add")).toBeEnabled();
    await page.locator("#new-adult-add").click();
    await expect(page.locator("#adults-list .person-name-input")).toHaveCount(2);
    await expect(page.locator("#comparison-summary")).toContainText("Sam");

    await page.locator("#new-kid-name").fill("Maya");
    await page.locator("#new-kid-birthday select[aria-label='Month']").selectOption(dates.kidMonth);
    await page.locator("#new-kid-birthday select[aria-label='Year']").selectOption(dates.kidYear);
    await page.locator("#new-kid-add").click();
    await expect(page.locator("#kids-list .person-name-input")).toHaveCount(2);
    await expect(page.locator("#comparison-summary")).toContainText("Maya");

    // Rename Sam -> Samuel (Enter commits on blur); empty rename reverts
    const samInput = page.locator("#adults-list .person-name-input").nth(1);
    await samInput.fill("Samuel");
    await samInput.press("Enter");
    await expect(page.locator("#adults-list .person-name-input").nth(1)).toHaveValue("Samuel");
    const parentInput = page.locator("#adults-list .person-name-input").nth(0);
    await parentInput.fill("");
    await parentInput.press("Enter");
    await expect(page.locator("#adults-list .person-name-input").nth(0)).toHaveValue("Parent");

    // Close with the ✕, then switch the selected adult/kid back via the
    // comparison editor in the navbar
    await page.locator("#menu-close").click();
    await expect(page.locator("#menu-panel")).toBeHidden();
    await page.locator("[data-edit-comparison]").click();
    await page.locator("#adult-select").selectOption({ label: "Parent" });
    await page.locator("#kid-select").selectOption({ label: "Kiddo" });
    await expect(page.locator("#comparison-summary")).toContainText("Parent");
    await expect(page.locator("#comparison-summary")).toContainText("Kiddo");
    await page.locator("#comparison-done-btn").click();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();

    // Delete the added people (confirm dialog auto-accepted above)
    await page.locator("#menu-btn").click();
    await page.locator("#kids-list button[aria-label='Delete Maya']").click();
    await expect(page.locator("#kids-list .person-name-input")).toHaveCount(1);
    await page.locator("#adults-list button[aria-label='Delete Samuel']").click();
    await expect(page.locator("#adults-list .person-name-input")).toHaveCount(1);

    // Deletions and selection persist across reload
    await page.reload();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await page.locator("#menu-btn").click();
    await expect(page.locator("#adults-list .person-name-input")).toHaveCount(1);
    await expect(page.locator("#adults-list .person-name-input").nth(0)).toHaveValue("Parent");
    await expect(page.locator("#kids-list .person-name-input")).toHaveCount(1);
    await expect(page.locator("#kids-list .person-name-input").nth(0)).toHaveValue("Kiddo");

    // Deleting everyone makes Save & Close show the menu error instead
    await page.locator("#adults-list button[aria-label='Delete Parent']").click();
    await page.locator("#kids-list button[aria-label='Delete Kiddo']").click();
    await expect(page.locator("#adults-list")).toContainText("No adults added yet.");
    await expect(page.locator("#kids-list")).toContainText("No kids added yet.");
    await page.locator("#menu-save-btn").click();
    await expect(page.locator("#menu-error")).toBeVisible();
    await expect(page.locator("#menu-panel")).toBeVisible();
  });

  test("settings display options: single-card feed, density, region change, and share app", async ({ page }) => {
    const { discoverRequests } = await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await expect(page.locator("#feed")).toHaveClass(/single-card/);

    // A stored 2-card preference from older versions is overridden:
    // feed stays single-card and the preference is migrated to "1"
    await page.evaluate(() => localStorage.setItem("cardsPerScreen", "2"));
    await page.reload();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await expect(page.locator("#feed")).toHaveClass(/single-card/);
    expect(await page.evaluate(() => localStorage.getItem("cardsPerScreen"))).toBe("1");
    await expect(page.locator("#size-two")).toHaveCount(0);
    await expect(page.locator("#size-one")).toHaveCount(0);

    await page.locator("#menu-btn").click();
    await page.locator("details.advanced-settings summary").click();

    // Settings density toggle
    await expect(page.locator(".movie-card", { hasText: "Quiet Lanterns" })).toHaveCount(0);
    await page.locator("#density-toggle button[data-density='all']").click();
    await expect(page.locator("#density-toggle button[data-density='all']")).toHaveClass(/active/);
    expect(await page.evaluate(() => localStorage.getItem("density"))).toBe("all");
    await page.locator("#density-toggle button[data-density='top']").click();
    expect(await page.evaluate(() => localStorage.getItem("density"))).toBe("top");

    // Region change through the settings region panel, with search
    await expect(page.locator("#region-row-current")).toContainText("United States");
    await page.locator("#region-row").click();
    await expect(page.locator("#region-panel")).toBeVisible();
    await page.locator("#region-modal-search").fill("canada");
    await expect(page.locator("#region-modal-list button[data-region='CA']")).toBeVisible();
    await expect(page.locator("#region-modal-list button[data-region='US']")).toHaveCount(0);
    const requestsBeforeRegionChange = discoverRequests.length;
    await page.locator("#region-modal-list button[data-region='CA']").click();
    await expect(page.locator("#region-panel")).toBeHidden();
    await expect(page.locator("#region-row-current")).toContainText("Canada");
    expect(await page.evaluate(() => localStorage.getItem("region"))).toBe("CA");
    await expect
      .poll(() =>
        discoverRequests
          .slice(requestsBeforeRegionChange)
          .some((url) => url.searchParams.get("certification_country") === "CA")
      )
      .toBe(true);

    // Share app uses navigator.share when available
    await page.evaluate(() => {
      window.__sharedApp = null;
      Object.defineProperty(window.navigator, "share", {
        configurable: true,
        value: (data) => {
          window.__sharedApp = data;
          return Promise.resolve();
        },
      });
    });
    await page.locator("#share-app-btn").click();
    await expect
      .poll(() => page.evaluate(() => window.__sharedApp && window.__sharedApp.url))
      .toBe("https://www.same-age.com");

    await page.locator("#menu-save-btn").click();
    await expect(page.locator("#menu-panel")).toBeHidden();
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
  });

  test("feed infinite-scrolls to load later and earlier windows, with scroll-return", async ({ page }) => {
    const { discoverRequests } = await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Earlier In Window" })).toHaveCount(1);
    await expect(page.locator(".movie-card", { hasText: "Later In Window" })).toHaveCount(1);

    // Movies 9 months either side of the target are outside the initial
    // ±6-month window, so they aren't loaded yet
    await expect(page.locator(".movie-card", { hasText: "Earlier Window Gem" })).toHaveCount(0);
    await expect(page.locator(".movie-card", { hasText: "Later Window Gem" })).toHaveCount(0);
    const initialCardCount = await page.locator(".movie-card[data-movie-id]").count();
    const requestsBeforeScroll = discoverRequests.length;
    // The feed opens scrolled to the closest-match card; that's the origin
    // the scroll-return button should bring us back to
    const originScrollTop = await page.locator("#feed").evaluate((el) => el.scrollTop);

    const feed = page.locator("#feed");
    const scrollFeedTo = (where) =>
      feed.evaluate((el, pos) => {
        el.style.scrollBehavior = "auto";
        el.scrollTop = pos === "bottom" ? el.scrollHeight : 0;
        el.dispatchEvent(new Event("scroll"));
      }, where);

    // Scroll to the bottom until the next window's movies are appended
    await scrollFeedTo("bottom");
    await expect(page.locator(".movie-card", { hasText: "Later Window Gem" })).toHaveCount(1);
    expect(await page.locator(".movie-card[data-movie-id]").count()).toBeGreaterThan(initialCardCount);
    expect(discoverRequests.length).toBeGreaterThan(requestsBeforeScroll);

    // Scroll-return button appears far from the origin card and returns to it
    await scrollFeedTo("bottom");
    await expect(page.locator("#scroll-return-btn")).toBeVisible();
    await page.locator("#scroll-return-btn").click();
    // Smooth scroll over taller single cards can take a while on slow CI
    // runners; give it room to settle on the origin card.
    await expect
      .poll(
        async () => Math.abs((await feed.evaluate((el) => el.scrollTop)) - originScrollTop),
        { timeout: 15000 }
      )
      .toBeLessThan(50);

    // Scroll to the top until the previous window's movies are prepended
    await scrollFeedTo("top");
    await expect(page.locator(".movie-card", { hasText: "Earlier Window Gem" })).toHaveCount(1);
    await page.locator(".movie-card", { hasText: "Earlier Window Gem" }).scrollIntoViewIfNeeded();
    await expect(page.locator(".movie-card", { hasText: "Earlier Window Gem" })).toBeVisible();
  });

  test("modern web platform: sentinels, inert overlays, focus, pressed states, manifest", async ({ page }) => {
    await mockTmdb(page, dates);
    await seedPeopleAndRegion(page, dates);

    await page.goto("/");
    await expect(page.locator(".movie-card", { hasText: "Starlight Meadow" })).toBeVisible();

    // Feed semantics + IntersectionObserver sentinels at both ends
    await expect(page.locator("#feed")).toHaveAttribute("role", "feed");
    await expect(page.locator('[data-feed-sentinel="earlier"]')).toHaveCount(1);
    await expect(page.locator('[data-feed-sentinel="later"]')).toHaveCount(1);
    await expect(page.locator('.movie-card[aria-current="true"]')).toHaveCount(1);
    await expect(page.locator(".movie-card[data-movie-id]").first()).toHaveAttribute("aria-posinset", "1");

    // Closest-match poster is prioritized; the rest stay lazy
    await expect(page.locator('.movie-card img[fetchpriority="high"]')).toHaveCount(1);
    expect(await page.locator('.movie-card img[loading="lazy"]').count()).toBeGreaterThan(0);

    // Head: manifest, viewport-fit, preconnect, modulepreload
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "./manifest.webmanifest");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
    await expect(page.locator('link[rel="preconnect"][href="https://api.themoviedb.org"]')).toHaveCount(1);
    expect(await page.locator('link[rel="modulepreload"]').count()).toBeGreaterThan(10);
    const manifest = await page.evaluate(async () => {
      const res = await fetch("./manifest.webmanifest");
      return res.ok ? res.json() : null;
    });
    expect(manifest && manifest.short_name).toBe("Same Age");
    expect(manifest.icons.some((icon) => icon.type === "image/svg+xml" && icon.sizes === "any")).toBe(true);

    // Opening settings inerts the background and moves focus into the panel
    await page.locator("#menu-btn").click();
    await expect(page.locator("#menu-panel")).toBeVisible();
    await expect(page.locator("#app-main")).toHaveJSProperty("inert", true);
    await expect(page.locator("#navbar")).toHaveJSProperty("inert", true);
    await expect(page.locator("#menu-close")).toBeFocused();

    // Toggle buttons expose pressed state
    await page.locator("details.advanced-settings summary").click();
    await expect(page.locator("#density-toggle button[data-density='top']")).toHaveAttribute("aria-pressed", "true");
    await page.locator("#density-toggle button[data-density='popular']").click();
    await expect(page.locator("#density-toggle button[data-density='popular']")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#density-toggle button[data-density='top']")).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#rating-toggle button[data-rating='G']")).toHaveAttribute("aria-pressed", "true");
    // Simplified chrome: no navbar density selector or quick rating chips
    await expect(page.locator("#density-menu-btn")).toHaveCount(0);
    await expect(page.locator("#quick-rating-toggle")).toHaveCount(0);

    // Closing removes inert and restores focus to the opener
    await page.locator("#menu-close").click();
    await expect(page.locator("#menu-panel")).toBeHidden();
    await expect(page.locator("#app-main")).toHaveJSProperty("inert", false);
    await expect(page.locator("#menu-btn")).toBeFocused();
  });
});
