// Entry point. Native ES modules with relative imports, so the site
// runs as-is on GitHub Pages (including the /dev/ preview) with no
// build step. Each module registers its own listeners in its init
// function; main calls them in a fixed order, then runs startup.

import { state } from "./state.js";
import { navbarEl, splashOverlay } from "./dom.js";
import { safeGet, testStorage } from "./storage.js";
import {
  loadCertifications,
  loadRatingsForRegion,
  loadRegion,
  renderRatingToggle,
  updateRegionDisplay,
} from "./regions.js";
import { loadPeopleFromStorage, renderPeopleUI } from "./people.js";
import { loadSavedMoviesFromStorage } from "./saved.js";
import { DENSITY_LEVELS, renderDensityToggle, setCardsPerScreen } from "./feed.js";
import { tryStartFresh } from "./wizard.js";
import { openSharedMovie, parseSharedParams } from "./shared.js";

import { initTheme } from "./theme.js";
import { initRegions } from "./regions.js";
import { initOverlay } from "./overlay.js";
import { initPeople } from "./people.js";
import { initSaved } from "./saved.js";
import { initFeed } from "./feed.js";
import { initWizard } from "./wizard.js";
import { initDetail } from "./detail.js";
import { initShare } from "./share.js";
import { initShared } from "./shared.js";

initTheme();
initRegions();
initOverlay();
initPeople();
initSaved();
initFeed();
initWizard();
initDetail();
initShare();
initShared();

// ---- Init ----

window.addEventListener("DOMContentLoaded", () => {
  testStorage();
  loadPeopleFromStorage();
  loadSavedMoviesFromStorage();
  renderPeopleUI();
  loadRegion();
  updateRegionDisplay();
  state.currentRatings = loadRatingsForRegion(state.selectedRegion);
  renderRatingToggle(); // re-rendered again once live TMDB certs arrive
  loadCertifications();
  const storedDensity = safeGet("density");
  if (DENSITY_LEVELS.some(l => l.key === storedDensity)) state.currentDensity = storedDensity;
  renderDensityToggle();
  const savedCardCount = parseInt(safeGet("cardsPerScreen") || "1", 10);
  setCardsPerScreen(savedCardCount === 1 ? 1 : 2);
  if (state.storageBroken) {
    document.getElementById("storage-warning").classList.remove("hidden");
  }
  if (state.adults.length === 0 || state.kids.length === 0) {
    if (navbarEl) navbarEl.classList.add("hidden");
    splashOverlay.classList.remove("hidden");
  } else {
    if (navbarEl) navbarEl.classList.remove("hidden");
  }
  tryStartFresh();
  // Opened from a shared link: show that movie on top of everything else.
  const sharedLink = parseSharedParams();
  if (sharedLink) openSharedMovie(sharedLink);
});
