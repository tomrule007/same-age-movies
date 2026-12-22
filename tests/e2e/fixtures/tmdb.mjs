// Deterministic TMDB API mock fixtures and route interception helpers.

// Minimal valid 1x1 PNG buffer for mocked poster/logo images.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

export const US_CERTIFICATIONS = {
  certifications: {
    US: [
      { certification: "G", meaning: "All ages admitted.", order: 1 },
      { certification: "PG", meaning: "Some material may not be suitable for children.", order: 2 },
      { certification: "PG-13", meaning: "Some material may be inappropriate for children under 13.", order: 3 },
      { certification: "R", meaning: "Under 17 requires accompanying parent.", order: 4 },
      { certification: "NC-17", meaning: "No one 17 and under admitted.", order: 5 },
    ],
  },
};

function pad2(n) {
  return String(n).padStart(2, "0");
}

/**
 * Compute stable birthdates relative to today so the adult was ~8 years old
 * in `targetYear`, keeping tests immune to calendar drift.
 */
export function getRelativeTestDates() {
  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth() + 1;
  // Use a month safely in the past inside the current year if Jan, pick Dec prev year.
  const kidBirthYear = thisYear - 8;
  const kidBirthMonth = thisMonth;
  const adultBirthYear = thisYear - 40;
  const adultBirthMonth = thisMonth;
  const targetYear = adultBirthYear + 8;

  return {
    adultBirthday: `${adultBirthYear}-${pad2(adultBirthMonth)}`,
    adultYear: String(adultBirthYear),
    adultMonth: pad2(adultBirthMonth),
    kidBirthday: `${kidBirthYear}-${pad2(kidBirthMonth)}`,
    kidYear: String(kidBirthYear),
    kidMonth: pad2(kidBirthMonth),
    targetYear,
    targetMonth: pad2(adultBirthMonth),
    targetDate: `${targetYear}-${pad2(adultBirthMonth)}-15`,
  };
}

export function buildFixtureMovies(targetYear, targetMonth) {
  // Release date `deltaMonths` away from the target month (mid-month).
  const shifted = (deltaMonths) => {
    const idx = targetYear * 12 + (Number(targetMonth) - 1) + deltaMonths;
    return `${Math.floor(idx / 12)}-${pad2((idx % 12) + 1)}-15`;
  };
  return {
    G: [
      {
        // Inside the initial ±6-month window, before the target month, so the
        // closest-match card isn't the first card (keeps ensureEnoughCards
        // from auto-loading the earlier window before a scroll test runs).
        id: 1012,
        title: "Earlier In Window",
        release_date: shifted(-3),
        poster_path: "/earlier-in-window.jpg",
        vote_count: 6000,
      },
      {
        id: 1013,
        title: "Later In Window",
        release_date: shifted(3),
        poster_path: "/later-in-window.jpg",
        vote_count: 6000,
      },
      {
        // Outside the initial window: only reachable by infinite-scrolling
        // up into the previous 6-month window.
        id: 1010,
        title: "Earlier Window Gem",
        release_date: shifted(-9),
        poster_path: "/earlier-gem.jpg",
        vote_count: 6000,
      },
      {
        // Outside the initial window: only reachable by infinite-scrolling
        // down into the next 6-month window.
        id: 1011,
        title: "Later Window Gem",
        release_date: shifted(9),
        poster_path: "/later-gem.jpg",
        vote_count: 6000,
      },
      {
        id: 1001,
        title: "Starlight Meadow",
        release_date: `${targetYear}-${targetMonth}-12`,
        poster_path: "/starlight.jpg",
        vote_count: 5400,
      },
      {
        id: 1002,
        title: "Little Comet",
        release_date: `${targetYear}-${targetMonth}-20`,
        poster_path: "/comet.jpg",
        vote_count: 1200, // passes "Popular" (800), filtered out by "Top hits" (3000)
      },
      {
        id: 1003,
        title: "Quiet Lanterns",
        release_date: `${targetYear}-${targetMonth}-03`,
        poster_path: null,
        vote_count: 150, // only visible on "Everything" (0)
      },
      {
        id: 1009,
        title: "Out Of Window Reissue",
        release_date: `${targetYear + 5}-01-01`, // must be discarded by date guard
        poster_path: "/reissue.jpg",
        vote_count: 9000,
      },
    ],
    PG: [
      {
        id: 2001,
        title: "Skybridge Adventures",
        release_date: `${targetYear}-${targetMonth}-10`,
        poster_path: "/skybridge.jpg",
        vote_count: 6200,
      },
      {
        id: 9001,
        title: "Mislabeled Adult Crossover", // also in R; must be excluded!
        release_date: `${targetYear}-${targetMonth}-11`,
        poster_path: "/crossover.jpg",
        vote_count: 8500,
      },
    ],
    "PG-13": [
      {
        id: 3001,
        title: "Midnight Compass",
        release_date: `${targetYear}-${targetMonth}-18`,
        poster_path: "/compass.jpg",
        vote_count: 4500,
      },
    ],
    R: [
      {
        id: 9002,
        title: "Adult Only Film",
        release_date: `${targetYear}-${targetMonth}-14`,
        poster_path: "/adult.jpg",
        vote_count: 9000,
      },
    ],
    "NC-17": [
      {
        id: 9001,
        title: "Mislabeled Adult Crossover",
        release_date: `${targetYear}-${targetMonth}-11`,
        poster_path: "/crossover.jpg",
        vote_count: 8500,
      },
    ],
  };
}

export function buildMovieDetails(id, targetDate) {
  const catalog = {
    "1001": {
      id: 1001,
      title: "Starlight Meadow",
      release_date: targetDate,
      poster_path: "/starlight.jpg",
      vote_average: 8.4,
      runtime: 96,
      tagline: "Every backyard hides a universe.",
      overview: "Two friends discover a glowing shortcut behind an old cinema.",
      genres: [{ id: 16, name: "Animation" }, { id: 10751, name: "Family" }],
      credits: { cast: [{ name: "Alex Rivera", character: "Sam" }] },
      videos: { results: [{ site: "YouTube", type: "Trailer", key: "dQw4w9WgXcQ" }] },
      "watch/providers": {
        results: {
          US: {
            flatrate: [{ provider_id: 8, provider_name: "SampleStream", logo_path: "/stream.png" }],
          },
        },
      },
    },
    "2001": {
      id: 2001,
      title: "Skybridge Adventures",
      release_date: targetDate,
      poster_path: "/skybridge.jpg",
      vote_average: 7.9,
      runtime: 108,
      overview: "A crew of kids builds a glider across the valley.",
      genres: [{ id: 12, name: "Adventure" }],
      credits: { cast: [{ name: "Jamie Chen", character: "Kai" }] },
      videos: { results: [] },
      "watch/providers": { results: { US: {} } },
    },
  };

  return (
    catalog[String(id)] || {
      id: Number(id),
      title: "Fallback Fixture Movie",
      release_date: targetDate,
      poster_path: null,
      vote_average: 7.2,
      runtime: 95,
      overview: "Mock movie detail response.",
      genres: [],
      credits: { cast: [] },
      videos: { results: [] },
      "watch/providers": { results: {} },
    }
  );
}

/**
 * Installs deterministic route mocks for TMDB API/images and blocks third-party
 * feedback scripts. Returns an array recording all discover requests for assertions.
 */
export async function mockTmdb(page, { targetYear, targetMonth, targetDate }) {
  const fixtureMovies = buildFixtureMovies(targetYear, targetMonth);
  const discoverRequests = [];

  await page.route("https://static.userback.io/**", (route) => route.abort());
  await page.route("https://image.tmdb.org/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG })
  );

  await page.route("https://api.themoviedb.org/**", async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname.endsWith("/certification/movie/list")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(US_CERTIFICATIONS),
      });
      return;
    }

    if (url.pathname.endsWith("/discover/movie")) {
      discoverRequests.push(url);
      const cert = url.searchParams.get("certification") || "";
      const pageNum = Number(url.searchParams.get("page") || "1");
      const startStr = url.searchParams.get("primary_release_date.gte") || "";
      const endStr = url.searchParams.get("primary_release_date.lte") || "";

      // Return fixture movies only for page 1 so pagination stays bounded.
      // Intentionally include the out-of-window movie for G to verify client guard discards it.
      const candidates = pageNum === 1 ? fixtureMovies[cert] || [] : [];
      const results = candidates.filter((m) => {
        if (m.id === 1009) return true; // let client regression guard reject this
        return !startStr || !endStr || (m.release_date >= startStr && m.release_date <= endStr);
      });

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ page: pageNum, total_pages: 1, results }),
      });
      return;
    }

    const movieMatch = url.pathname.match(/\/movie\/(\d+)$/);
    if (movieMatch) {
      const details = buildMovieDetails(movieMatch[1], targetDate);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(details),
      });
      return;
    }

    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });

  return { discoverRequests };
}

/**
 * Seeds localStorage so tests that don't test the wizard can jump straight into the feed.
 */
export async function seedPeopleAndRegion(page, { adultBirthday, kidBirthday, region = "US" }) {
  await page.addInitScript(
    ({ adultBirthday, kidBirthday, region }) => {
      localStorage.setItem(
        "people:adults",
        JSON.stringify([{ id: "adult-1", name: "Parent", birthday: adultBirthday }])
      );
      localStorage.setItem(
        "people:kids",
        JSON.stringify([{ id: "kid-1", name: "Kiddo", birthday: kidBirthday }])
      );
      localStorage.setItem("selectedAdultId", "adult-1");
      localStorage.setItem("selectedKidId", "kid-1");
      localStorage.setItem("region", region);
      localStorage.setItem("hintSeen", "1");
    },
    { adultBirthday, kidBirthday, region }
  );
}
