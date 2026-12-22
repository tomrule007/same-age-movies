// Shared mutable app state. Modules import this single object instead of
// relying on globals, so assignments in one module are visible in the rest.
export const state = {
  selectedRegion: "US",
  currentRatings: new Set(["G", "PG", "PG-13"]),
  currentDensity: "top",
  windowStart: null,
  windowEnd: null,
  loadedMovies: [],
  kidAgeMonthsNow: null,
  lastFetchRatingsKey: null, // which ratings the current feed was fetched with
  loadGeneration: 0, // bumps on every fresh load so stale responses are ignored
  initialLoadDone: false,
  pendingScrollToClosest: false,
  isLoadingEarlier: false,
  isLoadingLater: false,
  adults: [],
  kids: [],
  selectedAdultId: null,
  selectedKidId: null,
  savedMovies: [],
  storageBroken: false,
};
