// The movie feed: density filter, card rendering, infinite scroll,
// scroll-return, and swipe/tap interactions.

import { state } from "./state.js";
import {
  densityDropdown,
  densityDropdownOptions,
  densityMenuBtn,
  densityToggleEl,
  detailModal,
  feedEl,
  scrollReturnBtn,
  sizeOneBtn,
  sizeTwoBtn,
} from "./dom.js";
import {
  addMonths,
  formatAge,
  formatDiffMonths,
  formatReleaseDate,
  monthIndex,
  spanLabel,
  wasWere,
} from "./dates.js";
import { escapeAttr, escapeHtml, yieldToMain } from "./utils.js";
import { safeSet } from "./storage.js";
import { getCertificationsForRegion, renderRatingToggle, saveRatingsForRegion } from "./regions.js";
import { getSelectedAdult, getSelectedKid } from "./people.js";
import { commitSave, isSavedMovie } from "./saved.js";
import { fetchWindow } from "./tmdb.js";
import { tryStartFresh } from "./wizard.js";
import { openMovieDetail } from "./detail.js";

let bestMatchId = null; // the card closest to the kid's current age

let cachedCardHeight = 0; // measured on render/resize, not per scroll event

// "How many movies to show": keeps only movies with enough TMDB votes to be
// widely remembered. Local picks (a hit in the chosen region only) use a
// tenth of the threshold because they never collect global vote counts.

export const DENSITY_LEVELS = [
  { key: "top", label: "Top hits", minVotes: 3000, hint: "Only the best-known movies" },
  { key: "popular", label: "Popular", minVotes: 800, hint: "Well-known movies" },
  { key: "all", label: "Everything", minVotes: 0, hint: "Every movie, including lesser-known ones" }
];

// ---- Movies-to-show filter ----

function passesDensity(movie) {
  const level = DENSITY_LEVELS.find(l => l.key === state.currentDensity) || DENSITY_LEVELS[0];
  const min = movie.isLocalPick ? Math.round(level.minVotes / 10) : level.minVotes;
  return (movie.voteCount || 0) >= min;
}

export function renderDensityToggle() {
  const currentDensityLabel = document.getElementById("density-current-label");
  const selectedDensity = DENSITY_LEVELS.find(l => l.key === state.currentDensity);
  if (currentDensityLabel && selectedDensity) {
    currentDensityLabel.textContent = selectedDensity.label;
    densityMenuBtn.setAttribute("aria-label", `Movie selection: ${selectedDensity.label}`);
    densityMenuBtn.setAttribute("title", `Movie selection: ${selectedDensity.label}`);
  }
  const optionsHtml = DENSITY_LEVELS.map(l =>
      `<button type="button" role="menuitemradio" aria-checked="${l.key === state.currentDensity}"
        data-density="${l.key}" class="density-option${l.key === state.currentDensity ? " active" : ""}"
      title="${escapeAttr(l.hint)}">
      <span>${escapeHtml(l.label)}</span>
        <span class="density-option-check" aria-hidden="true">${l.key === state.currentDensity ? "✓" : ""}</span>
    </button>`
  ).join("");
  densityDropdownOptions.innerHTML = optionsHtml;

  const settingsHtml = DENSITY_LEVELS.map(l =>
      `<button type="button" data-density="${l.key}" aria-pressed="${l.key === state.currentDensity}"${l.key === state.currentDensity ? ' class="active"' : ""} title="${escapeAttr(l.hint)}">${escapeHtml(l.label)}</button>`
  ).join("");
  densityToggleEl.innerHTML = settingsHtml;
}

async function setDensity(key) {
  if (key === state.currentDensity || !DENSITY_LEVELS.some(l => l.key === key)) return;
  state.currentDensity = key;
  safeSet("density", key);
  renderDensityToggle();
  // Let the tapped chip paint before the heavier feed re-render (INP).
  await yieldToMain();
  // The list changes completely, so land on the closest match again.
  state.pendingScrollToClosest = true;
  fullRenderFeed();
  ensureEnoughCards();
}

function onDensityClick(e) {
  const btn = e.target.closest("button[data-density]");
  if (btn) setDensity(btn.dataset.density);
}

function closeDensityDropdown() {
  densityDropdown.classList.add("hidden");
  densityMenuBtn.setAttribute("aria-expanded", "false");
}

// A strict filter can leave very few cards, which would leave nothing to
// scroll and so never trigger loading more. Load outward until there is.
// (One geometry read after a render is fine; per-scroll-event reads are
// what the IntersectionObserver sentinels below replace.)

export function ensureEnoughCards() {
  if (!state.windowStart || !state.windowEnd) return;
  if (!state.isLoadingEarlier && feedEl.scrollTop < SCROLL_THRESHOLD) loadEarlier();
  const dist = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
  if (!state.isLoadingLater && dist < SCROLL_THRESHOLD) loadLater();
}

// Turns "how many months older was the parent" into something actionable:
// when does the kid reach (or when did they pass) that age?

export function kidTimingInfo(diffMonths) {
  if (diffMonths === null || diffMonths === undefined) return null;
  const kid = getSelectedKid();
  const name = !kid || kid.name === "Kid" ? "your kid" : kid.name;
  const cap = name.charAt(0).toUpperCase() + name.slice(1);
  if (Math.abs(diffMonths) <= 1) return { cls: "now", text: `Same age as ${name} right now` };
  if (diffMonths > 0) return { cls: "soon", text: `${cap} reaches this age in ${spanLabel(diffMonths)}` };
  return { cls: "past", text: `${cap} was this age ${spanLabel(-diffMonths)} ago` };
}

export function setCardsPerScreen(count) {
  feedEl.classList.toggle("single-card", count === 1);
  sizeTwoBtn.classList.toggle("active", count === 2);
  sizeOneBtn.classList.toggle("active", count === 1);
  sizeTwoBtn.setAttribute("aria-pressed", String(count === 2));
  sizeOneBtn.setAttribute("aria-pressed", String(count === 1));
  cachedCardHeight = 0; // card height changes with the per-screen count
  safeSet("cardsPerScreen", String(count));
}

// ---- Infinite scroll ----
//
// Loading more is driven by IntersectionObserver sentinels at both ends of
// the feed (Modern Web Guidance: use IO for discrete visibility triggers),
// not by reading scroll geometry on every scroll event. The scroll
// listener that remains is passive and rAF-throttled, and only updates the
// scroll-return button. rootMargin prefetches the next window before the
// user actually reaches the edge, so scrolling never waits on the network.

const SCROLL_THRESHOLD = 300;

const SCROLL_RETURN_CARD_COUNT = 3; // "a few movies" before the button appears

let feedOriginScrollTop = 0;

let feedOriginSet = false;

const SENTINEL_HTML = {
  earlier: `<div class="feed-sentinel" data-feed-sentinel="earlier" aria-hidden="true"></div>`,
  later: `<div class="feed-sentinel" data-feed-sentinel="later" aria-hidden="true"></div>`,
};

let feedSentinelObserver = null;

function observeFeedSentinels() {
  if (typeof IntersectionObserver !== "function") return;
  if (!feedSentinelObserver) {
    feedSentinelObserver = new IntersectionObserver((entries) => {
      if (!state.windowStart || !state.windowEnd) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        if (entry.target.dataset.feedSentinel === "earlier" && !state.isLoadingEarlier) loadEarlier();
        if (entry.target.dataset.feedSentinel === "later" && !state.isLoadingLater) loadLater();
      }
    }, { root: feedEl, rootMargin: `${SCROLL_THRESHOLD}px 0px`, threshold: 0 });
  }
  // Sentinels are recreated on every full render; re-observe the live pair
  // (observing also fires an initial callback, which covers the
  // "feed shorter than the viewport" case ensureEnoughCards used to).
  feedSentinelObserver.disconnect();
  feedEl.querySelectorAll("[data-feed-sentinel]").forEach((el) => feedSentinelObserver.observe(el));
}

// The feed has scroll-behavior:smooth, which also animates programmatic
// scrollTop assignments. Positioning must be instant, so bypass it.

function setFeedScrollInstant(top) {
  feedEl.style.scrollBehavior = "auto";
  // Mandatory scroll-snap can fight a programmatic jump (especially when
  // several renders land during startup) and leave the feed resting half
  // a card off. Suspend snapping for the jump, restore it next frame.
  feedEl.style.scrollSnapType = "none";
  feedEl.scrollTop = top;
  feedEl.style.scrollBehavior = "";
  requestAnimationFrame(() => { feedEl.style.scrollSnapType = ""; });
}

// A card's scroll position inside the feed (offsetTop is relative to the
// page here, not the feed, so measure with bounding rects instead).

function cardScrollTop(card) {
  return card.getBoundingClientRect().top - feedEl.getBoundingClientRect().top + feedEl.scrollTop;
}

function playFeedFadeIn() {
  feedEl.classList.remove("fade-in");
  void feedEl.offsetWidth; // restart the animation
  feedEl.classList.add("fade-in");
}

function getCardHeight() {
  if (!cachedCardHeight) {
    const perScreen = feedEl.classList.contains("single-card") ? 1 : 2;
    cachedCardHeight = (feedEl.clientHeight / perScreen) || 1;
  }
  return cachedCardHeight;
}

// Mark the card resting at the top of the feed as current, so assistive
// tech can tell where in the (endless) list the user is. Runs on
// scrollend / after renders, never per scroll event.
function updateActiveCard() {
  const feedTop = feedEl.getBoundingClientRect().top;
  let active = null;
  for (const card of feedEl.querySelectorAll(".movie-card[data-movie-id]")) {
    if (card.getBoundingClientRect().bottom > feedTop + 4) { active = card; break; }
  }
  for (const card of feedEl.querySelectorAll(".movie-card[aria-current]")) {
    if (card !== active) card.removeAttribute("aria-current");
  }
  if (active) active.setAttribute("aria-current", "true");
}

// Called once, right after the feed scrolls to the closest-match card on
// load (or reload after a filter/settings change) — that card is the
// "original" position this button returns to.

function setFeedOrigin(scrollTop) {
  feedOriginScrollTop = scrollTop;
  feedOriginSet = true;
  updateScrollReturnBtnVisibility();
}

// Keeps the stored origin correct when older cards are prepended above
// the viewport and the feed shifts scrollTop to hold the visual position.

function shiftFeedOrigin(delta) {
  if (feedOriginSet) feedOriginScrollTop += delta;
}

export function updateScrollReturnBtnVisibility() {
  const modalOpen = !detailModal.classList.contains("hidden");
  if (!feedOriginSet || modalOpen) {
    scrollReturnBtn.classList.remove("visible");
    scrollReturnBtn.classList.add("hidden");
    return;
  }
  const threshold = getCardHeight() * SCROLL_RETURN_CARD_COUNT;
  const delta = feedEl.scrollTop - feedOriginScrollTop;
  if (Math.abs(delta) < threshold) {
    scrollReturnBtn.classList.remove("visible");
    scrollReturnBtn.classList.add("hidden");
    return;
  }
  scrollReturnBtn.classList.toggle("direction-up", delta > 0);
  scrollReturnBtn.classList.remove("hidden");
  requestAnimationFrame(() => scrollReturnBtn.classList.add("visible"));
}

function loadEarlier(chain = 0) {
  if (state.windowStart.getFullYear() <= 1935) return;
  state.isLoadingEarlier = true;
  const newStart = addMonths(state.windowStart, -6);
  const gen = state.loadGeneration;
  fetchWindow(newStart, state.windowStart, "earlier").then((ok) => {
    if (gen !== state.loadGeneration) return;
    if (ok) {
      state.windowStart = newStart;
      state.isLoadingEarlier = false;
      // The filters can leave a window with nothing to show; keep going until there is.
      if (chain < 8 && feedEl.scrollTop < SCROLL_THRESHOLD) loadEarlier(chain + 1);
    } else {
      // After a failure, wait before retrying so scrolling doesn't spam TMDB.
      setTimeout(() => { if (gen === state.loadGeneration) state.isLoadingEarlier = false; }, 5000);
    }
  });
}

function loadLater(chain = 0) {
  if (state.windowEnd > new Date()) return; // nothing has been released after today
  state.isLoadingLater = true;
  const newEnd = addMonths(state.windowEnd, 6);
  const gen = state.loadGeneration;
  fetchWindow(state.windowEnd, newEnd, "later").then((ok) => {
    if (gen !== state.loadGeneration) return;
    if (ok) {
      state.windowEnd = newEnd;
      state.isLoadingLater = false;
      const dist = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
      if (chain < 8 && dist < SCROLL_THRESHOLD) loadLater(chain + 1);
    } else {
      setTimeout(() => { if (gen === state.loadGeneration) state.isLoadingLater = false; }, 5000);
    }
  });
}

// The release date is always TMDB's primary release date (see the guards above).
// It is the movie's original release, never a later re-release, and the tag says so.

function getReleaseDateInfo(movie) {
  return { date: movie.releaseDate || null, tag: movie.releaseDate ? "Original release" : "" };
}

// Kept for the few call sites that only need the raw date string for sorting

function pickReleaseDate(movie) {
  return getReleaseDateInfo(movie).date;
}

export function computeDisplay(movie, myBirthIdx) {
  const { date: dateStr, tag: dateTag } = getReleaseDateInfo(movie);
  const adult = getSelectedAdult();
  const adultName = adult ? adult.name : "You";
  let ageLabel = "";
  let diffLabel = "";
  let diffMonths = null;
  if (dateStr) {
    const ageMonths = monthIndex(dateStr) - myBirthIdx;
    if (ageMonths >= 0) {
      ageLabel = ageMonths === 0
        ? `${wasWere(adultName)} born that month`
        : `${wasWere(adultName)} ${formatAge(ageMonths)}`;
      diffMonths = ageMonths - state.kidAgeMonthsNow;
      diffLabel = formatDiffMonths(diffMonths);
    } else {
      ageLabel = adultName === "You" ? "Before you were born" : `Before ${adultName} was born`;
    }
  }
  return { dateStr, dateTag, ageLabel, diffLabel, diffMonths };
}

function passesRatingFilter(movie) {
  return !!movie.cert && state.currentRatings.has(movie.cert) && passesDensity(movie);
}

function buildCardHtml(movie, myBirth, { priority = false, position = null } = {}) {
  const display = computeDisplay(movie, myBirth);
  const poster = movie.poster_path
    ? `https://image.tmdb.org/t/p/w342${movie.poster_path}`
    : "";
  const saved = isSavedMovie(movie.id);
  const timing = kidTimingInfo(display.diffMonths);

  const chips = [];
  if (movie.id === bestMatchId) chips.push(`<span class="chip chip-solid">★ Closest match</span>`);
  if (movie.cert) chips.push(`<span class="chip">${escapeHtml(movie.cert)}</span>`);
  if (movie.isLocalPick) chips.push(`<span class="chip chip-accent">🌍 Local pick</span>`);

  // The closest-match card is the one the feed opens on, so its poster is
  // the LCP candidate: load it eagerly at high priority. Every other
  // poster stays lazy so scrolling doesn't compete with offscreen images.
  const posterAttrs = priority
    ? `loading="eager" fetchpriority="high"`
    : `loading="lazy" fetchpriority="low"`;
  const positionAttrs = position === null
    ? ""
    : ` aria-posinset="${position}" aria-setsize="-1"`;

  return `
      <div class="movie-card${saved ? " is-saved" : ""}" data-movie-id="${movie.id}" role="article"${positionAttrs}>
        ${poster
        ? `<img src="${escapeAttr(poster)}" alt="${escapeHtml(movie.title)} poster" width="342" height="513" ${posterAttrs} decoding="async" draggable="false">`
        : `<div class="no-poster" aria-hidden="true"><span>🎬</span></div>`}
        <div class="title">${escapeHtml(movie.title)}</div>
        <div class="date" title="Original release date">${display.dateStr ? escapeHtml(formatReleaseDate(display.dateStr)) : "No release date"}</div>
        ${chips.length ? `<div class="chip-row">${chips.join("")}</div>` : ""}
        ${display.ageLabel ? `<div class="age-at-release">${escapeHtml(display.ageLabel)}</div>` : ""}
        ${timing ? `<div class="timing ${timing.cls}"><span class="timing-dot"></span><span>${escapeHtml(timing.text)}</span></div>` : ""}
        <div class="card-actions">
          <button type="button" class="save-btn${saved ? " saved" : ""}" data-action="toggle-save">${saved ? "★ Saved" : "☆ Save"}</button>
          <button type="button" class="details-btn" data-action="open-details">Details</button>
        </div>
      </div>
    `;
}

export function fullRenderFeed() {
  if (!state.loadedMovies.length) {
    if (state.initialLoadDone) {
      feedEl.innerHTML = SENTINEL_HTML.earlier +
        `<div class="status"><div>No movies found for these ratings around that time.<br><br><button type="button" class="menu-btn" data-action="enable-all-ratings">Show all ratings</button></div></div>` +
        SENTINEL_HTML.later;
      observeFeedSentinels();
    }
    return;
  }
  const adult = getSelectedAdult();
  if (!adult) return;
  const myBirth = monthIndex(adult.birthday);

  const visible = state.loadedMovies.filter(passesRatingFilter);

  if (!visible.length) {
    feedEl.innerHTML = SENTINEL_HTML.earlier +
      `<div class="status"><div>No movies match these filters.<br><br><button type="button" class="menu-btn" data-action="show-more">Show more movies</button></div></div>` +
      SENTINEL_HTML.later;
    observeFeedSentinels();
    return;
  }

  const sorted = [...visible].sort((a, b) => {
    const da = pickReleaseDate(a) || "9999-99-99";
    const db = pickReleaseDate(b) || "9999-99-99";
    return da.localeCompare(db);
  });

  let closestId = null;
  let closestDiff = Infinity;
  sorted.forEach(movie => {
    const display = computeDisplay(movie, myBirth);
    if (display.diffMonths !== null && Math.abs(display.diffMonths) < closestDiff) {
      closestDiff = Math.abs(display.diffMonths);
      closestId = movie.id;
    }
  });

  bestMatchId = closestId;

  // Remember which card is at the top so a re-render (ratings toggled,
  // certifications loaded, etc.) doesn't throw the user back to the start.
  let anchorId = null;
  if (!state.pendingScrollToClosest) {
    const feedTop = feedEl.getBoundingClientRect().top;
    const cards = feedEl.querySelectorAll(".movie-card[data-movie-id]");
    for (const card of cards) {
      if (card.getBoundingClientRect().bottom > feedTop + 4) { anchorId = card.dataset.movieId; break; }
    }
  }

  const wasPending = state.pendingScrollToClosest;
  state.pendingScrollToClosest = false;

  feedEl.innerHTML = SENTINEL_HTML.earlier +
    sorted.map((movie, i) => buildCardHtml(movie, myBirth, {
      priority: movie.id === closestId,
      position: i + 1,
    })).join("") +
    SENTINEL_HTML.later;

  const closestCard = closestId !== null ? feedEl.querySelector(`[data-movie-id="${closestId}"]`) : null;
  const anchorCard = anchorId !== null ? feedEl.querySelector(`[data-movie-id="${anchorId}"]`) : null;
  const scrollTarget = (!wasPending && anchorCard) ? anchorCard : closestCard;

  if (scrollTarget) setFeedScrollInstant(cardScrollTop(scrollTarget));
  if (closestCard) setFeedOrigin(cardScrollTop(closestCard));
  observeFeedSentinels();
  updateActiveCard();
  if (wasPending && scrollTarget) {
    // Layout can still settle after this render (navbar/comparison bar
    // sizing, poster aspect boxes), and mandatory scroll-snap would
    // otherwise leave the feed resting half a card off. Re-assert the
    // position once, before the user has a chance to scroll.
    requestAnimationFrame(() => {
      if (!scrollTarget.isConnected) return;
      setFeedScrollInstant(cardScrollTop(scrollTarget));
      if (closestCard && closestCard.isConnected) setFeedOrigin(cardScrollTop(closestCard));
      updateActiveCard();
    });
  }
  // The jump happens before the first paint, so the person never sees the
  // list rushing past; they just see it fade in on the right movie.
  if (wasPending) playFeedFadeIn();
}

export function appendCards(newMovies) {
  const adult = getSelectedAdult();
  if (!adult) return;
  const myBirth = monthIndex(adult.birthday);
  const visible = newMovies.filter(passesRatingFilter);
  if (!visible.length) return;
  // The feed only shows a message so far: rebuild it now that there is something to show.
  if (!feedEl.querySelector(".movie-card[data-movie-id]")) { fullRenderFeed(); return; }
  const sorted = [...visible].sort((a, b) => {
    const da = pickReleaseDate(a) || "9999-99-99";
    const db = pickReleaseDate(b) || "9999-99-99";
    return da.localeCompare(db);
  });
  const html = sorted.map(movie => buildCardHtml(movie, myBirth)).join("");
  const laterSentinel = feedEl.querySelector('[data-feed-sentinel="later"]');
  if (laterSentinel) laterSentinel.insertAdjacentHTML("beforebegin", html);
  else feedEl.insertAdjacentHTML("beforeend", html);
}

export function prependCards(newMovies) {
  const adult = getSelectedAdult();
  if (!adult) return;
  const myBirth = monthIndex(adult.birthday);
  const visible = newMovies.filter(passesRatingFilter);
  if (!visible.length) return;
  if (!feedEl.querySelector(".movie-card[data-movie-id]")) { fullRenderFeed(); return; }
  const sorted = [...visible].sort((a, b) => {
    const da = pickReleaseDate(a) || "9999-99-99";
    const db = pickReleaseDate(b) || "9999-99-99";
    return da.localeCompare(db);
  });
  const html = sorted.map(movie => buildCardHtml(movie, myBirth)).join("");

  const prevScrollHeight = feedEl.scrollHeight;
  const prevScrollTop = feedEl.scrollTop;
  const earlierSentinel = feedEl.querySelector('[data-feed-sentinel="earlier"]');
  if (earlierSentinel) earlierSentinel.insertAdjacentHTML("afterend", html);
  else feedEl.insertAdjacentHTML("afterbegin", html);
  // keep the visual position stable after inserting content above the viewport
  const heightDelta = feedEl.scrollHeight - prevScrollHeight;
  setFeedScrollInstant(prevScrollTop + heightDelta);
  shiftFeedOrigin(heightDelta);
}

// ---- Swipe / tap interactions ----
// Vertical scrolling is 100% native (browser-handled momentum + CSS scroll-snap).
// We only ever intercept a gesture once it's clearly horizontal, to run the
// swipe-to-save/unsave action. If a gesture turns out to be vertical, we let go
// immediately and the browser scrolls normally — no custom physics involved.

const TAP_THRESHOLD = 8;

const SWIPE_THRESHOLD = 90;

const DIRECTION_LOCK_THRESHOLD = 10; // px of movement before we decide horizontal vs vertical

// px of movement before we decide horizontal vs vertical

let dragState = null;

// ---- Deferred tap-to-open (cancelled if the feed actually scrolls right after) ----

let pendingTapTimer = null;

function scheduleTapOpen(movieId) {
  cancelPendingTapOpen();
  const scrollTopAtTap = feedEl.scrollTop;
  pendingTapTimer = setTimeout(() => {
    pendingTapTimer = null;
    // Guard again in case a scroll happened without a caught scroll event in between
    if (Math.abs(feedEl.scrollTop - scrollTopAtTap) < 2) {
      openMovieDetail(movieId);
    }
  }, 150);
}

function cancelPendingTapOpen() {
  if (pendingTapTimer) {
    clearTimeout(pendingTapTimer);
    pendingTapTimer = null;
  }
}

function releasePointer(card, pointerId) {
  try { card.releasePointerCapture(pointerId); } catch (err) { /* ignore */ }
}

function endDrag(e) {
  if (!dragState) return;
  if (e && e.pointerId !== undefined && e.pointerId !== dragState.pointerId) return;
  const { card, startX, startY, currentX, currentY, posterHit, direction, pointerId } = dragState;
  releasePointer(card, pointerId);
  dragState = null;
  const dx = currentX - startX;
  const dy = currentY - startY;
  card.style.transition = "transform 0.22s ease";
  delete card.dataset.swipe;

  if (!direction || (Math.abs(dx) < TAP_THRESHOLD && Math.abs(dy) < TAP_THRESHOLD)) {
    card.style.transform = "";
    scheduleTapOpen(card.dataset.movieId);
    return;
  }

  if (direction === "horizontal" && Math.abs(dx) > SWIPE_THRESHOLD) {
    const movie = state.loadedMovies.find(m => String(m.id) === String(card.dataset.movieId));
    const adult = getSelectedAdult();
    const kid = getSelectedKid();
    if (movie && adult && kid) {
      const display = computeDisplay(movie, monthIndex(adult.birthday));
      commitSave(movie, display, dx > 0);
    }
  }
  card.style.transform = "";
}

export function initFeed() {
  densityToggleEl.addEventListener("click", onDensityClick);

  densityMenuBtn.addEventListener("click", e => {
    e.stopPropagation();
    const opening = densityDropdown.classList.contains("hidden");
    densityDropdown.classList.toggle("hidden", !opening);
    densityMenuBtn.setAttribute("aria-expanded", String(opening));
  });

  densityDropdownOptions.addEventListener("click", e => {
    const option = e.target.closest("button[data-density]");
    if (!option) return;
    setDensity(option.dataset.density);
    closeDensityDropdown();
  });

  document.addEventListener("click", e => {
    if (!e.target.closest(".density-nav-wrap")) closeDensityDropdown();
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeDensityDropdown();
  });

  sizeTwoBtn.addEventListener("click", () => { setCardsPerScreen(2); });

  sizeOneBtn.addEventListener("click", () => { setCardsPerScreen(1); });

  // Passive + rAF-throttled: scrolling itself is never blocked by JS, and
  // the only per-scroll work is toggling the scroll-return button.
  // Loading more is the IntersectionObserver sentinels' job (see above);
  // the geometry fallback only runs where IO doesn't exist.
  let scrollRafPending = false;
  let scrollEndFallbackTimer = null;
  const hasScrollEnd = "onscrollend" in window;
  feedEl.addEventListener("scroll", () => {
    cancelPendingTapOpen();
    if (!scrollRafPending) {
      scrollRafPending = true;
      requestAnimationFrame(() => {
        scrollRafPending = false;
        if (typeof IntersectionObserver !== "function" && state.windowStart && state.windowEnd) {
          if (!state.isLoadingEarlier && feedEl.scrollTop < SCROLL_THRESHOLD) loadEarlier();
          const distanceFromBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
          if (!state.isLoadingLater && distanceFromBottom < SCROLL_THRESHOLD) loadLater();
        }
        updateScrollReturnBtnVisibility();
      });
    }
    if (!hasScrollEnd) {
      // Defer the "which card is current" bookkeeping until scrolling
      // settles (scrollend where supported, debounced scroll otherwise).
      clearTimeout(scrollEndFallbackTimer);
      scrollEndFallbackTimer = setTimeout(updateActiveCard, 150);
    }
  }, { passive: true });

  if (hasScrollEnd) {
    feedEl.addEventListener("scrollend", () => {
      updateActiveCard();
      updateScrollReturnBtnVisibility();
    }, { passive: true });
  }

  // Keep cached scroll metrics honest across rotation/resize without
  // measuring layout inside scroll handlers.
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      cachedCardHeight = 0;
      updateScrollReturnBtnVisibility();
    }).observe(feedEl);
  }

  feedEl.addEventListener("animationend", (e) => {
    if (e.target === feedEl) feedEl.classList.remove("fade-in");
  });

  scrollReturnBtn.addEventListener("click", () => {
    feedEl.scrollTo({ top: feedOriginScrollTop, behavior: "smooth" });
    scrollReturnBtn.classList.remove("visible");
    scrollReturnBtn.classList.add("hidden");
  });

  feedEl.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const card = e.target.closest(".movie-card");
    if (!card) return;
    cancelPendingTapOpen();
    const posterHit = !!e.target.closest("img, .no-poster");
    dragState = {
      card,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      posterHit,
      direction: null // becomes "horizontal" or "vertical" once movement crosses the lock threshold
    };
    card.style.transition = "none";
    try { card.setPointerCapture(e.pointerId); } catch (err) { /* not supported, ignore */ }
  });

  feedEl.addEventListener("pointermove", (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    dragState.currentX = e.clientX;
    dragState.currentY = e.clientY;
    const dx = dragState.currentX - dragState.startX;
    const dy = dragState.currentY - dragState.startY;

    if (!dragState.direction) {
      if (Math.abs(dx) > DIRECTION_LOCK_THRESHOLD || Math.abs(dy) > DIRECTION_LOCK_THRESHOLD) {
        dragState.direction = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
        if (dragState.direction === "vertical") {
          // Not a swipe — hand control straight back to the browser's native scrolling
          releasePointer(dragState.card, dragState.pointerId);
          dragState = null;
          return;
        }
      }
    }

    if (dragState && dragState.direction === "horizontal") {
      e.preventDefault();
      dragState.card.style.transform = `translateX(${dx}px) rotate(${dx / 24}deg)`;
      const cue = dx > 40 ? "save" : dx < -40 ? "remove" : "";
      if (cue) dragState.card.dataset.swipe = cue; else delete dragState.card.dataset.swipe;
    }
  }, { passive: false });

  feedEl.addEventListener("pointerup", endDrag);

  feedEl.addEventListener("pointercancel", endDrag);

  feedEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "retry-load") { tryStartFresh(); return; }
    if (action === "enable-all-ratings") {
      getCertificationsForRegion(state.selectedRegion).forEach(c => state.currentRatings.add(c.certification));
      saveRatingsForRegion(state.selectedRegion);
      renderRatingToggle();
      if (getSelectedAdult() && getSelectedKid()) tryStartFresh();
      return;
    }
    if (action === "show-more") {
      const order = DENSITY_LEVELS.map(l => l.key);
      const i = order.indexOf(state.currentDensity);
      if (i < order.length - 1) { setDensity(order[i + 1]); return; }
      getCertificationsForRegion(state.selectedRegion).forEach(c => state.currentRatings.add(c.certification));
      saveRatingsForRegion(state.selectedRegion);
      renderRatingToggle();
      if (getSelectedAdult() && getSelectedKid()) tryStartFresh();
      return;
    }
    const card = btn.closest(".movie-card");
    if (!card) return;
    if (action === "open-details") { openMovieDetail(card.dataset.movieId); return; }
    if (action === "toggle-save") {
      const movie = state.loadedMovies.find(m => String(m.id) === String(card.dataset.movieId));
      const adult = getSelectedAdult();
      if (!movie || !adult) return;
      const display = computeDisplay(movie, monthIndex(adult.birthday));
      commitSave(movie, display, !isSavedMovie(movie.id));
    }
  });
}
