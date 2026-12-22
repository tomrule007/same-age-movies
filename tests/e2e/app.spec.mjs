import { expect, test } from "@playwright/test";
import { getRelativeTestDates, mockTmdb, seedPeopleAndRegion } from "./fixtures/tmdb.mjs";

const dates = getRelativeTestDates();

test.describe("Same Age Movies E2E", () => {
  test("first-time splash and 3-step onboarding wizard populate the feed", async ({ page }) => {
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

    // Step 2: Kid birthday
    await page.locator("#wizard-kid-name").fill("Maya");
    await page.locator("#wizard-kid-birthday select[aria-label='Month']").selectOption(dates.kidMonth);
    await page.locator("#wizard-kid-birthday select[aria-label='Year']").selectOption(dates.kidYear);
    await page.locator("#wizard-next-btn").click();

    // Step 3: Region selection (defaults to US) and finish
    await expect(page.locator("#wizard-region-list")).toBeVisible();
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

    // Switch to "Popular" (minVotes 800)
    await page.locator("#density-menu-btn").click();
    await page.locator("#density-dropdown button[data-density='popular']").click();
    await expect(page.locator(".movie-card", { hasText: "Little Comet" })).toBeVisible();
    await expect(page.locator(".movie-card", { hasText: "Quiet Lanterns" })).toHaveCount(0);

    // Switch to "Everything" (minVotes 0)
    await page.locator("#density-menu-btn").click();
    await page.locator("#density-dropdown button[data-density='all']").click();
    await expect(page.locator(".movie-card", { hasText: "Quiet Lanterns" })).toBeVisible();

    // Toggle PG-13 rating off in Settings > Display & filters
    await expect(page.locator(".movie-card", { hasText: "Midnight Compass" })).toBeVisible();
    await page.locator("#menu-btn").click();
    await page.locator("details.advanced-settings summary").click();
    await page.locator("#rating-toggle button[data-rating='PG-13']").click();
    await page.locator("#menu-save-btn").click();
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
});
