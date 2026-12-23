// Movie detail sheet, streaming providers, and its drag-to-close UI.

import { state } from "./state.js";
import {
  detailBody,
  detailClose,
  detailContent,
  detailHandle,
  detailHead,
  detailModal,
  detailScroll,
} from "./dom.js";
import { formatAge, formatRuntime, monthIndex, wasWere } from "./dates.js";
import { escapeAttr, escapeHtml } from "./utils.js";
import { getLanguage, getUserRegion, regionInfo } from "./regions.js";
import { dismissHint, overlayClose, overlayOpen } from "./overlay.js";
import { ICONS } from "./icons.js";
import { getSelectedAdult, getSelectedKid } from "./people.js";
import { commitSave, isSavedMovie } from "./saved.js";
import { computeDisplay, kidTimingInfo, updateScrollReturnBtnVisibility } from "./feed.js";
import { getApiToken } from "./tmdb.js";
import {
  addMovieReminder,
  getAdultAgeMonthsAtRelease,
  preloadCardPoster,
  reminderDiffMonths,
  shareMovieCard,
} from "./share.js";

// the card closest to the kid's current age

let currentDetail = null; // movie shown in the detail sheet

// movie shown in the detail sheet

let detailRequestId = 0;

export const detailCache = new Map();

export function updateDetailSaveButton() {
  const btn = detailBody.querySelector(".detail-save-btn");
  if (!btn || !currentDetail) return;
  const saved = isSavedMovie(currentDetail.movie.id);
  btn.classList.toggle("saved", saved);
  btn.setAttribute("aria-pressed", saved ? "true" : "false");
  btn.setAttribute("aria-label", saved ? "Remove from saved" : "Save movie");
}

let detailDrag = null;

let lastFocusBeforeDetail = null;

const DETAIL_CLOSE_THRESHOLD = 100;

export function hideDetailNow() {
  detailModal.classList.add("hidden");
  detailContent.style.transition = "none";
  detailContent.style.transform = "";
  detailContent.style.opacity = "";
  detailRequestId++;
  updateScrollReturnBtnVisibility();
  if (lastFocusBeforeDetail && lastFocusBeforeDetail.focus) {
    try { lastFocusBeforeDetail.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  }
  lastFocusBeforeDetail = null;
}

function endDetailDrag(e) {
  if (!detailDrag) return;
  if (e && e.pointerId !== undefined && e.pointerId !== detailDrag.pointerId) return;
  const { pointerId, dy } = detailDrag;
  try { detailHead.releasePointerCapture(pointerId); } catch (err) { /* ignore */ }
  detailDrag = null;
  detailContent.style.transition = "transform 0.2s ease, opacity 0.2s ease";
  if (dy > DETAIL_CLOSE_THRESHOLD) {
    detailContent.style.transform = "translateY(100%)";
    detailContent.style.opacity = "0";
    setTimeout(() => overlayClose("detail"), 180);
  } else if (dy < 6) {
    // A plain tap on the handle closes too.
    detailContent.style.transform = "";
    detailContent.style.opacity = "";
    if (dy === 0) overlayClose("detail");
  } else {
    detailContent.style.transform = "";
    detailContent.style.opacity = "";
  }
}

function buildDetailLoadingHtml(known) {
  const posterPath = known && known.poster_path;
  const title = known && known.title;
  return `
      <div class="detail-hero">
        ${posterPath
        ? `<img class="detail-hero-poster" src="https://image.tmdb.org/t/p/w342${escapeAttr(posterPath)}" alt="" width="342" height="513" fetchpriority="high" decoding="async">`
        : `<div class="detail-hero-poster skel-box"></div>`}
        <div class="detail-hero-info">
          ${title ? `<div class="detail-title">${escapeHtml(title)}</div>` : `<div class="skel-line skel-title" style="margin-left:0"></div>`}
          <div class="skel-line skel-subline" style="margin-left:0;margin-top:10px"></div>
          <div class="skel-row" style="justify-content:flex-start"><div class="skel-pill"></div><div class="skel-pill"></div></div>
        </div>
      </div>
      <div class="skel-line" style="width:100%;height:56px;border-radius:12px;margin-top:16px"></div>
      <div class="skel-line" style="width:100%;height:44px;border-radius:10px;margin-top:14px"></div>
      <div class="skel-line" style="width:90%;margin-top:18px"></div>
      <div class="skel-line" style="width:95%"></div>
      <div class="skel-line" style="width:70%"></div>
    `;
}

export async function openMovieDetail(movieId) {
  dismissHint();
  if (detailModal.classList.contains("hidden")) lastFocusBeforeDetail = document.activeElement;
  detailModal.classList.remove("hidden");
  overlayOpen("detail");
  detailScroll.scrollTop = 0;
  updateScrollReturnBtnVisibility();
  currentDetail = null;
  const reqId = ++detailRequestId;
  const knownMovie = state.loadedMovies.find(m => String(m.id) === String(movieId))
    || (() => {
      const s = state.savedMovies.find(m => String(m.tmdbId) === String(movieId));
      return s ? { id: s.tmdbId, title: s.title, poster_path: s.poster_path } : null;
    })();
  detailBody.innerHTML = buildDetailLoadingHtml(knownMovie);
  try { detailClose.focus({ preventScroll: true }); } catch (err) { /* ignore */ }

  const token = getApiToken();
  if (!token) {
    detailBody.innerHTML = `<div class="status">A TMDB Read Access Token is required.</div>`;
    return;
  }

  try {
    let details = detailCache.get(movieId);
    if (!details) {
      const res = await fetch(`https://api.themoviedb.org/3/movie/${movieId}?append_to_response=credits,videos,watch/providers&language=${getLanguage()}`, {
        headers: { Authorization: `Bearer ${token}`, accept: "application/json" }
      });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      details = await res.json();
      detailCache.set(movieId, details);
    }
    // The sheet may have been closed or switched to another movie while loading.
    if (reqId !== detailRequestId || detailModal.classList.contains("hidden")) return;
    renderMovieDetail(details, movieId);
  } catch (err) {
    if (reqId !== detailRequestId) return;
    detailBody.innerHTML = `<div class="status"><div>Couldn't load details. Check your connection and try again.<br><br><button type="button" class="menu-btn" data-retry-detail="${escapeAttr(movieId)}">Try again</button></div></div>`;
  }
}

// ---- Skeleton loading placeholder (shown while movie details load) ----

export const DETAIL_SKELETON_HTML = `
    <div class="skel-poster"></div>
    <div class="skel-line skel-title"></div>
    <div class="skel-line skel-subline"></div>
    <div class="skel-row">
      <div class="skel-pill"></div>
      <div class="skel-pill"></div>
      <div class="skel-pill"></div>
    </div>
    <div class="skel-line" style="width:90%"></div>
    <div class="skel-line" style="width:95%"></div>
    <div class="skel-line" style="width:70%"></div>
`;

// Direct in-app/site search URLs for the most common providers. Anything
// not listed here falls back to a general web search for that provider.

const PROVIDER_SEARCH_URLS = {
  "netflix": (q) => `https://www.netflix.com/search?q=${q}`,
  "amazon prime video": (q) => `https://www.amazon.com/s?k=${q}&i=instant-video`,
  "amazon video": (q) => `https://www.amazon.com/s?k=${q}&i=instant-video`,
  "apple tv": (q) => `https://tv.apple.com/search?term=${q}`,
  "apple tv+": (q) => `https://tv.apple.com/search?term=${q}`,
  "prime video": (q) => `https://www.amazon.com/s?k=${q}&i=instant-video`,
  "google play": (q) => `https://play.google.com/store/search?q=${q}&c=movies`,
  "disney plus": (q) => `https://www.disneyplus.com/search?q=${q}`,
  "disney+": (q) => `https://www.disneyplus.com/search?q=${q}`,
  "hulu": (q) => `https://www.hulu.com/search?q=${q}`,
  "max": (q) => `https://www.max.com/search?q=${q}`,
  "hbo max": (q) => `https://www.max.com/search?q=${q}`,
  "peacock": (q) => `https://www.peacocktv.com/search?q=${q}`,
  "peacock premium": (q) => `https://www.peacocktv.com/search?q=${q}`,
  "paramount plus": (q) => `https://www.paramountplus.com/search?q=${q}`,
  "paramount+": (q) => `https://www.paramountplus.com/search?q=${q}`,
  "youtube": (q) => `https://www.youtube.com/results?search_query=${q}`,
  "google play movies": (q) => `https://play.google.com/store/search?q=${q}&c=movies`,
  "fandango at home": (q) => `https://www.fandangoathome.com/search/${q}`,
  "vudu": (q) => `https://www.fandangoathome.com/search/${q}`,
  "microsoft store": (q) => `https://www.microsoft.com/en-us/search?q=${q}`
};

function getProviderSearchUrl(providerName, movieTitle, brandKey) {
  const q = encodeURIComponent(movieTitle);
  const builder = PROVIDER_SEARCH_URLS[providerName.trim().toLowerCase()]
    || (brandKey && PROVIDER_SEARCH_URLS[brandKey]);
  if (builder) return builder(q);
  return `https://www.google.com/search?q=${encodeURIComponent(`watch ${movieTitle} on ${providerName}`)}`;
}

// ---- Collapsing provider variants ----
// TMDB lists many tiers of the same service (Peacock / Peacock Premium /
// Peacock Premium Plus, Prime Video / "with Ads", ...). To the viewer
// those are one place to watch, so fold them into a single tile.

const PROVIDER_ALIASES = {
  "amazon prime video": "prime video",
  "amazon video": "prime video",
  "apple tv plus": "apple tv",
  "apple tv+": "apple tv",
  "disney+": "disney plus",
  "paramount+": "paramount plus",
  "hbo max": "max",
  "google play movies": "google play",
  "google play": "google play",
  "fandango at home": "fandango at home",
  "vudu": "fandango at home"
};

const PROVIDER_LABELS = {
  "prime video": "Prime Video",
  "apple tv": "Apple TV",
  "disney plus": "Disney+",
  "paramount plus": "Paramount+",
  "max": "Max",
  "google play": "Google Play",
  "fandango at home": "Fandango at Home",
  "youtube": "YouTube",
  "peacock": "Peacock",
  "netflix": "Netflix",
  "hulu": "Hulu"
};

const PROVIDER_CHANNEL_RE = /\s+(amazon|apple tv|roku premium|roku|youtube primetime)\s+channels?$/i;

const PROVIDER_TIER_RE = /\s+(premium plus|premium|basic with ads|standard with ads|with ads|essential|ad[- ]supported|ads)$/i;

function providerBrand(name) {
  let n = String(name || "").trim().toLowerCase();
  const isChannel = PROVIDER_CHANNEL_RE.test(n);
  n = n.replace(PROVIDER_CHANNEL_RE, "");
  let prev;
  do { prev = n; n = n.replace(PROVIDER_TIER_RE, ""); } while (n !== prev);
  n = n.trim();
  const key = PROVIDER_ALIASES[n] || n;
  return { key, isChannel, isVariant: key !== String(name || "").trim().toLowerCase() && !PROVIDER_ALIASES[String(name || "").trim().toLowerCase()] };
}

// Returns one entry per brand, in TMDB's original order.

function collapseProviders(list) {
  const groups = new Map();
  (list || []).forEach((p, i) => {
    const b = providerBrand(p.provider_name);
    if (!groups.has(b.key)) groups.set(b.key, { key: b.key, order: i, members: [] });
    groups.get(b.key).members.push({ p, b, i });
  });
  const out = [];
  groups.forEach(g => {
    // "Paramount+ Amazon Channel" is folded away only when the service itself is listed.
    const direct = g.members.filter(m => !m.b.isChannel);
    const pool = direct.length ? direct : g.members;
    // Prefer the plain service name (e.g. "Peacock") over a tier, then TMDB's own priority.
    pool.sort((a, c) => (a.b.isVariant - c.b.isVariant) || (a.b.isChannel - c.b.isChannel) || (a.i - c.i));
    const rep = pool[0];
    const base = PROVIDER_LABELS[g.key] || rep.p.provider_name.replace(PROVIDER_CHANNEL_RE, "");
    const via = (rep.p.provider_name.match(PROVIDER_CHANNEL_RE) || [])[1];
    const label = direct.length || !via ? (PROVIDER_LABELS[g.key] || rep.p.provider_name) : `${base} via ${via.replace(/\b\w/g, c => c.toUpperCase())}`;
    out.push({ provider: rep.p, key: g.key, label, order: g.order });
  });
  return out.sort((a, c) => a.order - c.order);
}

function buildProviderGroup(label, list, movieTitle) {
  const items = collapseProviders(list);
  if (!items.length) return "";
  const tiles = items.map(it => {
    const url = getProviderSearchUrl(it.provider.provider_name, movieTitle, it.key);
    const logo = it.provider.logo_path
      ? `<img class="provider-logo" src="https://image.tmdb.org/t/p/w92${escapeAttr(it.provider.logo_path)}" alt="" width="44" height="44" loading="lazy" decoding="async" data-provider-logo>`
      : `<span class="watch-tile-fallback">${ICONS.tv}</span>`;
    return `<a class="watch-tile" href="${escapeAttr(url)}" target="_blank" rel="noopener" title="Find ${escapeAttr(it.label)}">${logo}<span class="watch-tile-name">${escapeHtml(it.label)}</span></a>`;
  }).join("");
  return `<div class="watch-group"><div class="watch-group-label">${label}</div><div class="watch-tiles">${tiles}</div></div>`;
}

export function buildWatchProvidersHtml(details) {
  const heading = `<h3 class="watch-heading">Where to watch</h3>`;
  const allRegions = details["watch/providers"] && details["watch/providers"].results;
  const wanted = state.selectedRegion || getUserRegion();
  const usedCode = allRegions ? (allRegions[wanted] ? wanted : (allRegions.US ? "US" : null)) : null;
  const data = usedCode ? allRegions[usedCode] : null;
  const wantedName = regionInfo(wanted).name;
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(`watch ${details.title} online`)}`;
  const empty = `<div class="watch-section">${heading}<div class="providers-empty">No streaming info for ${escapeHtml(wantedName)} yet. <a href="${searchUrl}" target="_blank" rel="noopener">Search the web</a></div></div>`;
  if (!data) return empty;

  // Rent and buy overlap heavily (same provider offers both); merge into
  // one de-duplicated list rather than showing the same logo twice.
  const rentBuyMap = new Map();
  (data.rent || []).forEach(p => rentBuyMap.set(p.provider_id, p));
  (data.buy || []).forEach(p => rentBuyMap.set(p.provider_id, p));
  const rentBuy = Array.from(rentBuyMap.values()).sort((a, b) => (a.display_priority || 0) - (b.display_priority || 0));

  const groups = buildProviderGroup("Stream", data.flatrate, details.title) +
    buildProviderGroup("Rent or buy", rentBuy, details.title);
  if (!groups) return empty;
  const note = usedCode !== wanted
      ? `<div class="providers-note">Not listed for ${escapeHtml(wantedName)}. Showing ${escapeHtml(regionInfo(usedCode).name)} availability.</div>`
    : "";
  const attributionLink = data.link || "https://www.justwatch.com/";
    return `
      <div class="watch-section">
      ${heading}
      ${note}
      ${groups}
        <div class="justwatch-attribution">Data by <a href="${escapeAttr(attributionLink)}" target="_blank" rel="noopener">JustWatch</a></div>
      </div>
  `;
}

function renderMovieDetail(details, movieId) {
  const adult = getSelectedAdult();
  const kid = getSelectedKid();
  const movieRecord = state.loadedMovies.find(m => String(m.id) === String(movieId));
  const releaseDate = (movieRecord && movieRecord.releaseDate) || details.release_date || "";
  const movieForSave = movieRecord || {
    id: details.id,
    title: details.title,
    poster_path: details.poster_path || null,
    releaseDate: releaseDate || null
  };
  currentDetail = { movie: movieForSave };

  const shareAgeMonths = getAdultAgeMonthsAtRelease(releaseDate, adult);

  // The point of the app, stated plainly: how old were you, and when does your kid get there?
  // The age itself sits big in the hero; this row carries the kid-timing line + reminder.
  const remindDiff = reminderDiffMonths(shareAgeMonths);
  const remindAttrs = `data-remind-id="${escapeAttr(details.id)}" data-remind-title="${escapeAttr(details.title)}" data-remind-date="${escapeAttr(details.release_date || "")}" data-remind-age="${shareAgeMonths}"`;
  let ageHeroHtml = "";
  let calloutHtml = "";
  if (adult && releaseDate) {
    if (shareAgeMonths === null) {
      const who = adult.name === "You" ? "you were" : `${adult.name} was`;
      calloutHtml = `<div class="age-callout"><div class="age-callout-text"><div class="age-callout-main">This came out before ${escapeHtml(who)} born.</div></div></div>`;
    } else {
      const timing = kidTimingInfo(state.kidAgeMonthsNow === null ? null : shareAgeMonths - state.kidAgeMonthsNow);
      ageHeroHtml = `<div class="detail-age"><div class="detail-age-label">${escapeHtml(wasWere(adult.name))}</div><div class="detail-age-value">${escapeHtml(formatAge(shareAgeMonths))}</div></div>`;
      if (timing) {
        calloutHtml = `
            <div class="age-callout ${timing.cls}">
              <div class="age-callout-text"><div class="age-callout-sub"><span class="timing-dot"></span><span>${escapeHtml(timing.text)}</span></div></div>
            ${remindDiff !== null ? `<button type="button" class="detail-remind-btn" ${remindAttrs}>${ICONS.bell}<span>Remind me</span></button>` : ""}
          </div>`;
      }
    }
  }

  // Same size as the feed cards (w342) so the browser reuses the cached image.
  const poster = details.poster_path ? `https://image.tmdb.org/t/p/w342${details.poster_path}` : "";
  const cert = movieRecord ? movieRecord.cert : null;
  const rating = details.vote_average ? details.vote_average.toFixed(1) : null;
  const votes = details.vote_count ? details.vote_count.toLocaleString() : "0";
  const runtime = formatRuntime(details.runtime);
  const genres = (details.genres || []).slice(0, 3).map(g => g.name).join(" · ");
  const cast = (details.credits && details.credits.cast || []).slice(0, 6).map(c => c.name).join(", ");
  const trailer = (details.videos && details.videos.results || []).find(v => v.site === "YouTube" && v.type === "Trailer")
    || (details.videos && details.videos.results || []).find(v => v.site === "YouTube");
  const watchProvidersHtml = buildWatchProvidersHtml(details);
  const saved = isSavedMovie(movieForSave.id);
  const metaLine = [releaseDate ? releaseDate.slice(0, 4) : "", cert || "", runtime || ""].filter(Boolean).join(" \u00b7 ");
  const fullOverview = details.overview || "";
  const longOverview = fullOverview.length > 120;
  const shortOverview = longOverview ? fullOverview.slice(0, 100).replace(/\s+\S*$/, "").replace(/[\s,.;:\u2013-]+$/, "") + "\u2026" : fullOverview;
  // Start fetching the poster for the share-as-image card now, so it's ready by the time they tap.
  if (details.poster_path) preloadCardPoster(details.poster_path);

  detailBody.innerHTML = `
      <div class="detail-hero">
      ${poster
          ? `<img class="detail-hero-poster" src="${escapeAttr(poster)}" alt="${escapeHtml(details.title)} poster" width="342" height="513" fetchpriority="high" decoding="async">`
          : `<div class="detail-hero-poster no-poster-lg" aria-hidden="true">🎬</div>`}
        <div class="detail-hero-info">
          <div class="detail-title">${escapeHtml(details.title)}</div>
        ${metaLine ? `<div class="detail-meta">${escapeHtml(metaLine)}</div>` : ""}
        ${rating ? `<div class="detail-rating" title="${escapeAttr(votes)} votes">${ICONS.star}<span>${escapeHtml(rating)}</span></div>` : ""}
        ${ageHeroHtml}
        </div>
      </div>
    ${calloutHtml}
      <div class="detail-action-row">
      ${trailer ? `<a class="detail-trailer-link" href="https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}" target="_blank" rel="noopener">${ICONS.play}<span>Trailer</span></a>` : ""}
        <button type="button" class="icon-btn detail-save-btn${saved ? " saved" : ""}" aria-pressed="${saved ? "true" : "false"}" aria-label="${saved ? "Remove from saved" : "Save movie"}">${ICONS.heart}</button>
        <button type="button" class="icon-btn detail-card-btn" aria-label="Share" data-share-id="${escapeAttr(details.id)}" data-share-title="${escapeAttr(details.title)}" data-share-age="${shareAgeMonths === null ? "" : shareAgeMonths}" data-share-poster="${escapeAttr(details.poster_path || "")}" data-share-year="${escapeAttr((details.release_date || "").slice(0, 4))}">${ICONS.share}</button>
      </div>
    ${watchProvidersHtml}
    ${genres ? `<div class="detail-genres-line">${escapeHtml(genres)}</div>` : ""}
    ${fullOverview ? `
        <div class="detail-overview-wrap" data-full="${escapeAttr(fullOverview)}" data-short="${escapeAttr(shortOverview)}" data-expanded="false"><span class="overview-text">${escapeHtml(shortOverview)}</span>${longOverview ? ` <button type="button" class="overview-more" aria-expanded="false">More</button>` : ""}</div>
      ` : ""}
      ${cast ? `
        <div class="detail-section-label">Cast</div>
        <div class="detail-cast">${escapeHtml(cast)}</div>
    ` : ""}
  `;
}

export function initDetail() {
  // ---- Movie detail modal ----

  detailClose.addEventListener("click", () => {
    overlayClose("detail");
  });

  if (detailHandle) {
    detailHandle.addEventListener("click", () => overlayClose("detail"));
    detailHandle.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        overlayClose("detail");
      }
    });
  }

  // Provider logos that fail to load fall back to the TV icon. Delegated
  // (capture phase, since error events don't bubble) instead of an inline
  // onerror attribute, so the page needs no inline event handlers.
  detailBody.addEventListener("error", (e) => {
    const img = e.target.closest && e.target.closest("img[data-provider-logo]");
    if (img) img.outerHTML = `<span class="watch-tile-fallback">${ICONS.tv}</span>`;
  }, true);

  detailBody.addEventListener("click", (e) => {
    const retryBtn = e.target.closest("button[data-retry-detail]");
    if (retryBtn) { openMovieDetail(retryBtn.dataset.retryDetail); return; }
    const saveBtn = e.target.closest("button.detail-save-btn");
    if (saveBtn) {
      const adult = getSelectedAdult();
      if (currentDetail && adult) {
        const display = computeDisplay(currentDetail.movie, monthIndex(adult.birthday));
        commitSave(currentDetail.movie, display, !isSavedMovie(currentDetail.movie.id));
      }
      return;
    }
    const moreBtn = e.target.closest("button.overview-more");
    if (moreBtn) {
      const wrap = moreBtn.closest(".detail-overview-wrap");
      const expanded = wrap.dataset.expanded !== "true";
      wrap.dataset.expanded = expanded ? "true" : "false";
      wrap.querySelector(".overview-text").textContent = expanded ? wrap.dataset.full : wrap.dataset.short;
      moreBtn.textContent = expanded ? "Less" : "More";
      moreBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
      return;
    }
    const movieFromRemindBtn = (b) => ({
      id: b.dataset.remindId,
      title: b.dataset.remindTitle,
      releaseDate: b.dataset.remindDate,
      ageMonths: parseInt(b.dataset.remindAge, 10)
    });
    const remindBtn = e.target.closest("button.detail-remind-btn");
    if (remindBtn) { addMovieReminder(movieFromRemindBtn(remindBtn), remindBtn); return; }
    const cardBtn = e.target.closest("button.detail-card-btn");
    if (cardBtn) {
      const ageAttr = cardBtn.dataset.shareAge;
      shareMovieCard({
        id: cardBtn.dataset.shareId,
        title: cardBtn.dataset.shareTitle,
        posterPath: cardBtn.dataset.sharePoster || "",
        year: cardBtn.dataset.shareYear || "",
        ageMonths: ageAttr === "" || ageAttr === undefined ? null : parseInt(ageAttr, 10)
      }, cardBtn);
    }
  });

  detailModal.addEventListener("click", (e) => {
    if (e.target === detailModal) overlayClose("detail");
  });

  detailHead.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    detailDrag = { startY: e.clientY, dy: 0, pointerId: e.pointerId };
    detailContent.style.transition = "none";
    try { detailHead.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  detailHead.addEventListener("pointermove", (e) => {
    if (!detailDrag || e.pointerId !== detailDrag.pointerId) return;
    detailDrag.dy = Math.max(0, e.clientY - detailDrag.startY);
    detailContent.style.transform = `translateY(${detailDrag.dy}px)`;
    detailContent.style.opacity = String(Math.max(1 - detailDrag.dy / 500, 0.4));
  });

  detailHead.addEventListener("pointerup", endDetailDrag);

  detailHead.addEventListener("pointercancel", endDetailDrag);
}
