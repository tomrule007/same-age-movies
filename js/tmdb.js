// TMDB API access: token, response cache, discover queries, and
// fetching a window of movies into the feed.

import { state } from "./state.js";
import { feedEl } from "./dom.js";
import { fmtDate } from "./dates.js";
import {
  ADULT_ONLY_CERTS,
  getCertificationsForRegion,
  getLanguage,
  isAdultOnlyCert,
} from "./regions.js";
import { appendCards, fullRenderFeed, prependCards } from "./feed.js";
import { scheduleIdleWork } from "./utils.js";

const TMDB_READ_ACCESS_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI4ZDFkZWM5NWYzZjMxZjZlOGNhYzc3NzU1YjU4YzUyZiIsIm5iZiI6MTc4MzEzMTQyMC45OTUwMDAxLCJzdWIiOiI2YTQ4NmQxYzIyNDYzN2YwYTYyZDNhMmQiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.H6hvJutjc5ohX7xntXaZMRRjEbuaoxNgSYz66LBp0yc";

export function getApiToken() {
  return TMDB_READ_ACCESS_TOKEN;
}

// ---- Movie fetching ----
//
// Bump this whenever the fetching, date, or rating logic changes. Cached
// results from any other version are discarded on the next load, so a
// logic fix can never be hidden behind stale cached data.

const FETCH_LOGIC_VERSION = "2026-11-15.1";

// Cache bounds: it can never grow without limit. Old entries expire, the
// entry count and total size are capped (oldest evicted first), and it all
// lives in a single localStorage key that is replaced on a version change.

const CACHE_KEY = "samFetchCache";

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CACHE_MAX_ENTRIES = 150;

const CACHE_MAX_BYTES = 600 * 1024;

let cacheStore = null;

function cacheLoad() {
  if (cacheStore) return cacheStore;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.v === FETCH_LOGIC_VERSION && parsed.e && typeof parsed.e === "object") cacheStore = parsed;
  } catch (e) { /* unavailable or corrupt: start empty */ }
  if (!cacheStore) cacheStore = { v: FETCH_LOGIC_VERSION, e: {} };
  return cacheStore;
}

function cacheGet(key) {
  const entry = cacheLoad().e[key];
  if (!entry) return null;
  if (Date.now() - entry.t > CACHE_TTL_MS) { delete cacheStore.e[key]; return null; }
  return entry.d;
}

function cachePut(key, data) {
  cacheLoad().e[key] = { t: Date.now(), d: data };
}

function cacheFlush() {
  const store = cacheLoad();
  const now = Date.now();
  Object.keys(store.e).forEach(k => { if (now - store.e[k].t > CACHE_TTL_MS) delete store.e[k]; });
  const evictOldest = () => {
    const keys = Object.keys(store.e);
    if (!keys.length) return false;
    delete store.e[keys.reduce((a, b) => (store.e[a].t <= store.e[b].t ? a : b))];
    return true;
  };
  while (Object.keys(store.e).length > CACHE_MAX_ENTRIES) evictOldest();
  let json = JSON.stringify(store);
  while (json.length > CACHE_MAX_BYTES && evictOldest()) json = JSON.stringify(store);
  // Written directly (not via safeSet) so a full or blocked cache never
  // triggers the "storage unavailable" warning meant for people's settings.
  for (let attempt = 0; attempt < 3; attempt++) {
    try { window.localStorage.setItem(CACHE_KEY, json); return; }
    catch (e) {
      // Quota hit: drop the older half and retry, then give up (memory only).
      const keys = Object.keys(store.e).sort((a, b) => store.e[a].t - store.e[b].t);
      keys.slice(0, Math.ceil(keys.length / 2)).forEach(k => delete store.e[k]);
      json = JSON.stringify(store);
    }
  }
}

// Persisting the cache (JSON stringify + localStorage write) is not
// urgent and shouldn't compete with rendering the movies that just
// arrived, so it runs at idle time. A pending flush is forced when the
// page is hidden/unloaded so the cache still survives navigation.
let cacheFlushPending = false;

function scheduleCacheFlush() {
  if (cacheFlushPending) return;
  cacheFlushPending = true;
  scheduleIdleWork(() => {
    cacheFlushPending = false;
    cacheFlush();
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && cacheFlushPending) {
      cacheFlushPending = false;
      cacheFlush();
    }
  });
}

const TMDB_DISCOVER_URL = "https://api.themoviedb.org/3/discover/movie";

// REGRESSION GUARDS: wrong release dates (e.g. a 2022 reissue date on a 1993
// film) came from region-adjusted dates. So discover requests must NEVER send
// `region=`, `release_date.gte/lte` or `with_release_type`; only the movie's
// own primary_release_date is used, and any result whose date falls outside
// the requested window is discarded below (see cachedDiscover).
// Ratings come from `certification_country` + `certification` in the search
// itself, so no per-movie /release_dates request is needed.

async function discoverPages(params, maxPages) {
  const token = getApiToken();
  const results = [];
  let page = 1;
  let totalPages = 1;
  while (page <= Math.min(maxPages, totalPages)) {
    const res = await fetch(`${TMDB_DISCOVER_URL}?${params}&page=${page}`, {
      headers: { Authorization: `Bearer ${token}`, accept: "application/json" }
    });
    if (res.status === 401) throw new Error("TMDB rejected the API token. Check the hardcoded token in the script.");
    if (!res.ok) throw new Error(`TMDB request failed: ${res.status}`);
    const data = await res.json();
    (data.results || []).forEach(m => results.push(m));
    totalPages = data.total_pages || 1;
    page++;
  }
  return results;
}

async function cachedDiscover({ kind, cert, region, lang, startStr, endStr, local, maxPages }) {
  const key = [region, lang, kind, cert, startStr, endStr, maxPages].join("|");
  const hit = cacheGet(key);
  if (hit) return hit;
  // include_adult=false is intentionally always hardcoded here — adult
  // content exclusion is not a user-configurable setting.
  let params = `sort_by=vote_count.desc&include_adult=false&language=${lang}` +
    `&primary_release_date.gte=${startStr}&primary_release_date.lte=${endStr}` +
    `&certification_country=${region}&certification=${encodeURIComponent(cert)}` +
    `&vote_count.gte=${local ? 5 : 20}`;
  // A movie that was only a hit locally (e.g. a French film in France) won't
  // rank globally, so local picks are a separate query by origin country.
  if (local) params += `&with_origin_country=${region}`;
  const raw = await discoverPages(params, maxPages);
  const data = raw
    .map(m => ({ id: m.id, title: m.title, poster_path: m.poster_path || null, releaseDate: m.release_date || null, voteCount: m.vote_count || 0 }))
    .filter(m => m.releaseDate && m.releaseDate >= startStr && m.releaseDate <= endStr);
  cachePut(key, data);
  return data;
}

export async function fetchWindow(startDate, endDate, direction) {
  const gen = state.loadGeneration;
  const token = getApiToken();
  if (!token) {
    feedEl.innerHTML = `<div class="status">A TMDB Read Access Token is required to load movies.</div>`;
    return false;
  }
  try {
    const region = state.selectedRegion;
    const lang = getLanguage();
    const startStr = fmtDate(startDate);
    const endStr = fmtDate(endDate);
    // The first window gets two pages per rating (top ~40 by votes); the
    // 6-month scroll windows get one page.
    const maxPages = direction === "initial" ? 2 : 1;
    const base = { region, lang, startStr, endStr, maxPages };

    const certOrder = new Map(getCertificationsForRegion(region).map(c => [c.certification, c.order]));
    const ratings = getCertificationsForRegion(region).map(c => c.certification).filter(c => state.currentRatings.has(c));
    const adultCerts = ADULT_ONLY_CERTS[region] || ADULT_ONLY_CERTS.US || [];

    const jobs = [];
    ratings.forEach(cert => {
      jobs.push({ ...base, kind: "g", cert, local: false, essential: true });
      if (region !== "US") jobs.push({ ...base, kind: "l", cert, local: true, essential: false });
    });
    // Safety net: movies carrying an adult-only certification in this region
    // are excluded even if they also appear under a milder rating.
    adultCerts.forEach(cert => jobs.push({ ...base, kind: "a", cert, local: false, essential: true, maxPages: 1 }));

    const settled = await Promise.allSettled(jobs.map(cachedDiscover));
    scheduleCacheFlush();
    const failed = settled.find((r, i) => r.status === "rejected" && jobs[i].essential);
    if (failed) throw failed.reason;

    const byId = new Map();
    const adultIds = new Set();
    settled.forEach((r, i) => {
      if (r.status !== "fulfilled") return; // only optional local queries can get here
      const job = jobs[i];
      if (job.kind === "a") { r.value.forEach(m => adultIds.add(m.id)); return; }
      r.value.forEach(m => {
        const prev = byId.get(m.id);
        if (!prev) {
          byId.set(m.id, { ...m, cert: job.cert, isLocalPick: job.local });
        } else {
          if (!job.local) prev.isLocalPick = false;
          // If a movie shows up under several ratings, keep the most restrictive.
          if ((certOrder.get(job.cert) || 0) > (certOrder.get(prev.cert) || 0)) prev.cert = job.cert;
        }
      });
    });

    // The person may have switched adult/kid/region while this was in flight.
    if (gen !== state.loadGeneration) return false;

    const existingIds = new Set(state.loadedMovies.map(m => m.id));
    const filtered = Array.from(byId.values())
      .filter(m => !adultIds.has(m.id) && !isAdultOnlyCert(region, m.cert) && !existingIds.has(m.id));

    if (direction === "earlier") {
      state.loadedMovies = filtered.concat(state.loadedMovies);
      prependCards(filtered);
    } else if (direction === "later") {
      state.loadedMovies = state.loadedMovies.concat(filtered);
      appendCards(filtered);
    } else {
      state.loadedMovies = state.loadedMovies.concat(filtered);
      state.initialLoadDone = true;
      fullRenderFeed();
    }
    return true;
  } catch (err) {
    if (direction === "initial" && gen === state.loadGeneration) {
        feedEl.innerHTML = `<div class="status"><div>Couldn't load movies.<br><br><button type="button" class="menu-btn" data-action="retry-load">Try again</button></div></div>`;
    }
    return false;
  }
}
