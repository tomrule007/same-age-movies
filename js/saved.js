// Saved movies, the save/undo path, and searching the loaded feed.

import { state } from "./state.js";
import { feedEl, savedBtn, savedCountEl, savedListEl, searchInput, searchResults } from "./dom.js";
import { formatReleaseDate } from "./dates.js";
import { escapeAttr, escapeHtml } from "./utils.js";
import { genId, safeGet, safeSet } from "./storage.js";
import { dismissHint, haptic, showToast } from "./overlay.js";
import { getSelectedAdult, getSelectedKid } from "./people.js";
import { openMovieDetail, updateDetailSaveButton } from "./detail.js";

let searchRenderPending = false;

// Coalesce rapid typing into one render per frame so input stays
// responsive even with hundreds of loaded movies to filter.
export function runMovieSearch() {
  if (searchRenderPending) return;
  searchRenderPending = true;
  requestAnimationFrame(() => {
    searchRenderPending = false;
    const q = searchInput.value.trim().toLocaleLowerCase();
    const matches = q ? state.loadedMovies.filter(m => (m.title || "").toLocaleLowerCase().includes(q)).slice(0,30) : [];
    searchResults.innerHTML = matches.length ? matches.map(m => `<button type="button" class="search-result" data-search-movie="${m.id}">${m.poster_path ? `<img src="https://image.tmdb.org/t/p/w92${escapeAttr(m.poster_path)}" alt="" width="42" height="62" loading="lazy" decoding="async">` : '<span class="saved-thumb" aria-hidden="true"></span>'}<span><strong>${escapeHtml(m.title)}</strong><small>${m.release_date ? escapeHtml(formatReleaseDate(m.release_date)) : "Movie"}</small></span></button>`).join("") : (q ? '<div class="comparison-summary">No matching movies in the loaded feed.</div>' : '<div class="comparison-summary">Type a title to search your movie feed.</div>');
  });
}

// ---- Saving (one path for swipe, card button, detail button, and Undo) ----

export function commitSave(movie, display, wantSaved) {
  const adult = getSelectedAdult();
  const kid = getSelectedKid();
  if (!adult || !kid) return;
  if (isSavedMovie(movie.id) === wantSaved) return;
  const adultId = state.selectedAdultId;
  const kidId = state.selectedKidId;
  setSavedState(movie, display, adult, kid, wantSaved);
  updateCardSavedVisualsForAllVisible();
  updateDetailSaveButton();
  dismissHint();
  haptic();
  savedBtn.classList.remove("bump");
  void savedBtn.offsetWidth;
  savedBtn.classList.add("bump");
  showToast(wantSaved ? `Saved ${movie.title}` : `Removed ${movie.title}`, "Undo", () => {
    if (state.selectedAdultId !== adultId || state.selectedKidId !== kidId) return;
    setSavedState(movie, display, adult, kid, !wantSaved);
    updateCardSavedVisualsForAllVisible();
    updateDetailSaveButton();
  });
}

// ---- Saved movies ----

export function loadSavedMoviesFromStorage() {
  try { state.savedMovies = JSON.parse(safeGet("savedMovies") || "[]"); } catch (e) { state.savedMovies = []; }
  updateSavedCount();
}

function saveSavedMoviesToStorage() {
  safeSet("savedMovies", JSON.stringify(state.savedMovies));
  updateSavedCount();
}

function updateSavedCount() {
  savedCountEl.textContent = state.savedMovies.length;
  const favoritesCount = document.getElementById("favorites-count");
  if (favoritesCount) {
    favoritesCount.textContent = state.savedMovies.length ? String(state.savedMovies.length) : "";
    favoritesCount.classList.toggle("is-empty", state.savedMovies.length === 0);
  }
}

export function isSavedMovie(tmdbId) {
  return state.savedMovies.some(m => String(m.tmdbId) === String(tmdbId) && m.adultId === state.selectedAdultId && m.kidId === state.selectedKidId);
}

export function renderSavedList() {
  if (!state.savedMovies.length) {
    savedListEl.innerHTML = `<div class="comparison-summary">No saved movies yet. Swipe right or tap the star on a movie to add it here.</div>`;
    return;
  }
  savedListEl.innerHTML = state.savedMovies.slice().reverse().map(item => {
    let ageLine = item.ageLabel || "";
    // Entries saved by older versions always said "You were ..."
    if (/^You were/i.test(ageLine) && item.adultName && item.adultName !== "You") {
      ageLine = ageLine.replace(/^You were/i, `${item.adultName} was`);
    }
    const sameAge = item.diffLabel && !/(older|younger)$/.test(item.diffLabel);
    const diffLine = item.diffLabel
      ? `${item.diffLabel} ${sameAge ? "as" : "than"} ${item.kidName} is now`
      : "";
      return `
      <div class="saved-row">
        <button type="button" class="saved-open" data-open-saved="${item.tmdbId}" aria-label="Open details for ${escapeAttr(item.title)}">
      ${item.poster_path
          ? `<img class="saved-thumb" src="https://image.tmdb.org/t/p/w92${escapeAttr(item.poster_path)}" alt="" width="36" height="54" loading="lazy" decoding="async">`
          : `<span class="saved-thumb" aria-hidden="true"></span>`}
        <span class="person-info">
        <strong>${escapeHtml(item.title)}</strong> <span>${item.dateStr ? escapeHtml(formatReleaseDate(item.dateStr)) : ""}</span><br>
        ${ageLine ? `<span>${escapeHtml(ageLine)}</span><br>` : ""}
        <span>${escapeHtml(diffLine || `${item.adultName} vs ${item.kidName}`)}</span>
        </span>
        </button>
        <button type="button" class="saved-remove" data-remove-saved="${item.savedId}" aria-label="Remove ${escapeAttr(item.title)} from saved">×</button>
    </div>
  `;
  }).join("");
}

function setSavedState(movie, display, adult, kid, saved) {
  const exists = state.savedMovies.findIndex(m => String(m.tmdbId) === String(movie.id) && m.adultId === state.selectedAdultId && m.kidId === state.selectedKidId);
  if (saved && exists === -1) {
    state.savedMovies.push({
      savedId: genId(),
      tmdbId: movie.id,
      title: movie.title,
      poster_path: movie.poster_path,
      dateStr: display.dateStr,
      dateTag: display.dateTag,
      ageLabel: display.ageLabel,
      diffLabel: display.diffLabel,
      adultId: state.selectedAdultId,
      kidId: state.selectedKidId,
      adultName: adult.name,
      kidName: kid.name,
      savedAt: new Date().toISOString()
    });
    saveSavedMoviesToStorage();
  } else if (!saved && exists !== -1) {
    state.savedMovies.splice(exists, 1);
    saveSavedMoviesToStorage();
  }
}

function toggleSaveMovie(movie, display) {
  const adult = getSelectedAdult();
  const kid = getSelectedKid();
  if (!adult || !kid) return false;
  const currentlySaved = isSavedMovie(movie.id);
  setSavedState(movie, display, adult, kid, !currentlySaved);
  return !currentlySaved;
}

function updateCardSavedVisualsForAllVisible() {
  feedEl.querySelectorAll(".movie-card[data-movie-id]").forEach(card => {
    const saved = isSavedMovie(card.dataset.movieId);
    applyCardSavedState(card, saved);
  });
}

function applyCardSavedState(card, saved) {
  card.classList.toggle("is-saved", saved);
  const btn = card.querySelector(".save-btn");
  if (btn) {
    btn.textContent = saved ? "★ Saved" : "☆ Save";
    btn.classList.toggle("saved", saved);
  }
}

export function initSaved() {
  savedListEl.addEventListener("click", (e) => {
    const removeBtn = e.target.closest("button[data-remove-saved]");
    if (removeBtn) {
      const id = removeBtn.dataset.removeSaved;
      const index = state.savedMovies.findIndex(m => m.savedId === id);
      const removed = index === -1 ? null : state.savedMovies[index];
      state.savedMovies = state.savedMovies.filter(m => m.savedId !== id);
      saveSavedMoviesToStorage();
      renderSavedList();
      updateCardSavedVisualsForAllVisible();
      if (removed) {
        showToast(`Removed ${removed.title}`, "Undo", () => {
          state.savedMovies.splice(Math.min(index, state.savedMovies.length), 0, removed);
          saveSavedMoviesToStorage();
          renderSavedList();
          updateCardSavedVisualsForAllVisible();
        });
      }
      return;
    }
    const row = e.target.closest("[data-open-saved]");
    if (row) {
      openMovieDetail(row.dataset.openSaved);
    }
  });
}
