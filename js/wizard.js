// First-run splash, guided setup wizard, and starting a fresh feed.

import { state } from "./state.js";
import {
  comparisonSummary,
  feedEl,
  menuError,
  navbarEl,
  scrollHintEl,
  splashOverlay,
  splashStartBtn,
  splashStartBtnBottom,
  wizardBackBtn,
  wizardDots,
  wizardLines,
  wizardNextBtn,
  wizardOverlay,
  wizardPanels,
  wizardRegionList,
  wizardRegionSearch,
} from "./dom.js";
import {
  createMonthYearPicker,
  formatAge,
  formatMonthYear,
  monthIndex,
  nowMonthIndex,
  wasWere,
} from "./dates.js";
import { escapeHtml } from "./utils.js";
import { genId } from "./storage.js";
import {
  loadRegion,
  ratingsKey,
  refreshAllRegionChipLists,
  renderRegionChipList,
  setRegion,
  updateRegionDisplay,
} from "./regions.js";
import { showHintIfNeeded } from "./overlay.js";
import {
  getSelectedAdult,
  getSelectedKid,
  renderPeopleUI,
  savePeopleToStorage,
  saveSelection,
} from "./people.js";
import { ensureEnoughCards } from "./feed.js";
import { fetchWindow } from "./tmdb.js";

// ---- Core flow ----

export function tryStartFresh() {
  renderPeopleUI();
  const adult = getSelectedAdult();
  const kid = getSelectedKid();

  if (!adult || !kid) {
    comparisonSummary.textContent = "Add an adult and a kid in the menu (☰) to get started.";
    feedEl.innerHTML = `<div class="status">Add an adult and a kid in the menu (☰) to get started.</div>`;
    scrollHintEl.style.display = "none";
    return;
  }
  menuError.classList.add("hidden");
  splashOverlay.classList.add("hidden");
  if (navbarEl) navbarEl.classList.remove("hidden");
  startFresh(adult, kid);
}

function handleSplashStart() {
  splashOverlay.classList.add("hidden");
  openWizard();
}

// ---- Guided setup wizard (adult birthday -> kid birthday) ----
// Names default to "You" / "Kid" so first-time setup is just two taps.
// Steps are data-driven so a future "region" step can be appended here.

const WIZARD_STEPS = [
  { key: "adult", type: "date", input: "wizard-adult-birthday", error: "wizard-adult-error", nameInput: "wizard-adult-name", defaultName: "You" },
  { key: "kid", type: "date", input: "wizard-kid-birthday", error: "wizard-kid-error", nameInput: "wizard-kid-name", defaultName: "Kid" },
  { key: "region", type: "region" }
];

let wizardStepIndex = 0;

const wizardPickers = {
  adult: createMonthYearPicker(document.getElementById("wizard-adult-birthday"), { yearsBack: 100 }),
  kid: createMonthYearPicker(document.getElementById("wizard-kid-birthday"), { yearsBack: 30 })
};

export function openWizard() {
  wizardStepIndex = 0;
  WIZARD_STEPS.forEach(step => {
    if (step.type !== "date") return;
    wizardPickers[step.key].clear();
    document.getElementById(step.error).classList.add("hidden");
    if (step.nameInput) document.getElementById(step.nameInput).value = "";
  });
  // First-run default: auto-detect from the browser locale rather than
  // whatever may already be stored, since this is a fresh setup.
  loadRegion();
  wizardRegionSearch.value = "";
  renderRegionChipList(wizardRegionList, "");
  updateRegionDisplay();
  renderWizardStep();
  wizardOverlay.classList.remove("hidden");
}

function renderWizardStep() {
  wizardPanels.forEach((panel, i) => {
    panel.classList.toggle("hidden", i !== wizardStepIndex);
  });
  wizardDots.forEach((dot, i) => {
    dot.classList.toggle("active", i === wizardStepIndex);
    dot.classList.toggle("done", i < wizardStepIndex);
  });
  wizardLines.forEach((line, i) => {
    line.classList.toggle("done", i < wizardStepIndex);
  });
  wizardBackBtn.classList.toggle("hidden", wizardStepIndex === 0);
  wizardNextBtn.textContent = wizardStepIndex === WIZARD_STEPS.length - 1 ? "Let's go →" : "Next →";
  // Fires whenever a step becomes visible (open, next, or back) so funnel
  // drop-off can be seen even when a user never taps a button on a step.
}

export function selectRegionChip(code) {
  setRegion(code);
  refreshAllRegionChipLists();
}

function finishWizard() {
  const adultBirthday = wizardPickers.adult.getValue();
  const kidBirthday = wizardPickers.kid.getValue();
  const adultName = document.getElementById("wizard-adult-name").value.trim() || "You";
  const kidName = document.getElementById("wizard-kid-name").value.trim() || "Kid";

  const adultPerson = { id: genId(), name: adultName, birthday: adultBirthday };
  const kidPerson = { id: genId(), name: kidName, birthday: kidBirthday };
  state.adults.push(adultPerson);
  state.kids.push(kidPerson);
  state.selectedAdultId = adultPerson.id;
  state.selectedKidId = kidPerson.id;
  savePeopleToStorage();
  saveSelection();
  renderPeopleUI();

  wizardOverlay.classList.add("hidden");
  tryStartFresh();
}

function startFresh(adult, kid) {
  const gen = ++state.loadGeneration;
  state.lastFetchRatingsKey = ratingsKey();
  state.initialLoadDone = false;
  state.isLoadingEarlier = false;
  state.isLoadingLater = false;

  state.kidAgeMonthsNow = Math.max(0, nowMonthIndex() - monthIndex(kid.birthday));
  const targetIdx = monthIndex(adult.birthday) + state.kidAgeMonthsNow;
  const ty = Math.floor(targetIdx / 12);
  const tm = targetIdx % 12;

  // Window covers the target month plus six months either side.
  state.windowStart = new Date(ty, tm - 6, 1);
  state.windowEnd = new Date(ty, tm + 7, 0);
  state.loadedMovies = [];

    comparisonSummary.innerHTML = `
      <div class="comparison-bar-content">
        <span class="comparison-family-icon" aria-hidden="true">
          <svg viewBox="0 0 48 36" fill="none">
            <circle cx="15" cy="10" r="7" fill="currentColor"/>
            <circle cx="33" cy="10" r="7" fill="currentColor"/>
            <path d="M2 32c0-8 5-13 13-13s13 5 13 13v2H2v-2Z" fill="currentColor"/>
            <path d="M20 34v-2c0-7 5-12 13-12s13 5 13 12v2H20Z" fill="currentColor" opacity=".82"/>
          </svg>
        </span>
        <span class="comparison-family-meta">
        <span class="comparison-family-names">${escapeHtml(adult.name)} <span aria-hidden="true">•</span> ${escapeHtml(kid.name)}</span>
        <span class="comparison-when">${escapeHtml(wasWere(adult.name))} that age in <strong>${escapeHtml(formatMonthYear(targetIdx))}</strong></span>
      </span>
      <span class="comparison-age">${formatAge(state.kidAgeMonthsNow)}</span>
        <button type="button" class="comparison-edit-btn" data-edit-comparison aria-expanded="false" aria-controls="comparison-selector-row">Edit</button>
    </div>`;

  // Mirrors buildCardHtml(): full-bleed poster area, then title / date / chip /
  // age pill / timing / action buttons stacked at the bottom of the card.
    feedEl.innerHTML = `<div class="movie-card skeleton-card" aria-busy="true" aria-label="Loading movies">
      <div class="skel-bg"></div>
      <div class="skel-on skel-c-title"></div>
      <div class="skel-on skel-c-date"></div>
      <div class="skel-c-row skel-c-chips"><span class="skel-on"></span></div>
      <div class="skel-on skel-c-age"></div>
      <div class="skel-on skel-c-timing"></div>
      <div class="skel-c-row skel-c-actions"><span class="skel-on"></span><span class="skel-on"></span></div>
  </div>`;
  scrollHintEl.style.display = "none";

  state.pendingScrollToClosest = true;
  fetchWindow(state.windowStart, state.windowEnd, "initial").then(() => {
    if (gen !== state.loadGeneration) return;
    showHintIfNeeded();
    ensureEnoughCards();
  });
}

export function initWizard() {
  splashStartBtn.addEventListener("click", handleSplashStart);

  if (splashStartBtnBottom) splashStartBtnBottom.addEventListener("click", handleSplashStart);

  wizardNextBtn.addEventListener("click", () => {
    const step = WIZARD_STEPS[wizardStepIndex];

    if (step.type === "date") {
      const errorEl = document.getElementById(step.error);
      if (!wizardPickers[step.key].getValue()) {
        errorEl.classList.remove("hidden");
        return;
      }
      errorEl.classList.add("hidden");
    }
    // Region always has a value (auto-detected or user-picked default), so
    // no validation is needed for that step.

    if (wizardStepIndex < WIZARD_STEPS.length - 1) {
      wizardStepIndex++;
      renderWizardStep();
    } else {
      finishWizard();
    }
  });

  wizardRegionSearch.addEventListener("input", () => renderRegionChipList(wizardRegionList, wizardRegionSearch.value));

  wizardRegionList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-region]");
    if (!btn) return;
    selectRegionChip(btn.dataset.region);
  });

  wizardBackBtn.addEventListener("click", () => {
    if (wizardStepIndex > 0) {
      wizardStepIndex--;
      renderWizardStep();
    }
  });
}
