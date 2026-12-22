// Adults/kids: storage, rendering, add/rename/delete, and the menu panel.

import { state } from "./state.js";
import {
  adultSelect,
  adultsListEl,
  comparisonDoneBtn,
  comparisonSummary,
  kidSelect,
  kidsListEl,
  menuBtn,
  menuClose,
  menuError,
  menuPanel,
  menuSaveBtn,
  navbarEl,
  newAdultAdd,
  newAdultName,
  newKidAdd,
  newKidName,
  savedBtn,
  savedClose,
  savedPanel,
  searchInput,
  searchPanel,
  searchResults,
} from "./dom.js";
import { createMonthYearPicker, formatMonthYear, normalizeBirthday } from "./dates.js";
import { escapeAttr, escapeHtml } from "./utils.js";
import { genId, safeGet, safeSet } from "./storage.js";
import { openPanel, overlayClose, overlayOpen } from "./overlay.js";
import { renderSavedList, runMovieSearch } from "./saved.js";
import { tryStartFresh } from "./wizard.js";
import { openMovieDetail } from "./detail.js";

const newAdultPicker = createMonthYearPicker(document.getElementById("new-adult-birthday"), { yearsBack: 100 });

const newKidPicker = createMonthYearPicker(document.getElementById("new-kid-birthday"), { yearsBack: 30 });

export function loadPeopleFromStorage() {
  try { state.adults = JSON.parse(safeGet("people:adults") || "[]"); } catch (e) { state.adults = []; }
  try { state.kids = JSON.parse(safeGet("people:kids") || "[]"); } catch (e) { state.kids = []; }

  if (state.adults.length === 0 && safeGet("myBirthday")) {
    state.adults.push({ id: genId(), name: "You", birthday: normalizeBirthday(safeGet("myBirthday")) });
  }
  if (state.kids.length === 0 && safeGet("kidBirthday")) {
    state.kids.push({ id: genId(), name: "Kid", birthday: normalizeBirthday(safeGet("kidBirthday")) });
  }
  // Older versions stored full birthdays: trim them to month + year and
  // drop anything unusable. Re-saving below overwrites the old full dates.
  state.adults = state.adults.map(a => ({ ...a, birthday: normalizeBirthday(a.birthday) })).filter(a => a.birthday);
  state.kids = state.kids.map(k => ({ ...k, birthday: normalizeBirthday(k.birthday) })).filter(k => k.birthday);
  try { localStorage.removeItem("myBirthday"); localStorage.removeItem("kidBirthday"); } catch (e) { /* ignore */ }
  savePeopleToStorage();

  state.selectedAdultId = safeGet("selectedAdultId") || (state.adults[0] && state.adults[0].id) || null;
  state.selectedKidId = safeGet("selectedKidId") || (state.kids[0] && state.kids[0].id) || null;
}

export function savePeopleToStorage() {
  safeSet("people:adults", JSON.stringify(state.adults));
  safeSet("people:kids", JSON.stringify(state.kids));
}

export function saveSelection() {
  if (state.selectedAdultId) safeSet("selectedAdultId", state.selectedAdultId);
  if (state.selectedKidId) safeSet("selectedKidId", state.selectedKidId);
}

export function getSelectedAdult() { return state.adults.find(a => a.id === state.selectedAdultId) || null; }

export function getSelectedKid() { return state.kids.find(k => k.id === state.selectedKidId) || null; }

export function renderPeopleUI(justAddedId) {
  adultSelect.innerHTML = state.adults.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("") +
      `<option value="__add_adult__">+ Add adult…</option>`;
  kidSelect.innerHTML = state.kids.map(k => `<option value="${k.id}">${escapeHtml(k.name)}</option>`).join("") +
      `<option value="__add_kid__">+ Add kid…</option>`;

  if (!state.adults.find(a => a.id === state.selectedAdultId)) state.selectedAdultId = state.adults[0] ? state.adults[0].id : null;
  if (!state.kids.find(k => k.id === state.selectedKidId)) state.selectedKidId = state.kids[0] ? state.kids[0].id : null;

  if (state.selectedAdultId) adultSelect.value = state.selectedAdultId;
  if (state.selectedKidId) kidSelect.value = state.selectedKidId;

  adultsListEl.innerHTML = state.adults.map(a => `
      <div class="person-row${a.id === justAddedId ? " just-added" : ""}">
      <div class="person-info">
        <input type="text" class="person-name-input" value="${escapeAttr(a.name)}" data-rename-adult="${a.id}" aria-label="Rename ${escapeHtml(a.name)}" autocomplete="off">
          <span>${formatMonthYear(a.birthday)}</span>
        </div>
      <button type="button" class="delete-btn" data-remove-adult="${a.id}" aria-label="Delete ${escapeHtml(a.name)}">🗑</button>
    </div>
  `).join("") || `<div class="comparison-summary">No adults added yet.</div>`;

  kidsListEl.innerHTML = state.kids.map(k => `
      <div class="person-row${k.id === justAddedId ? " just-added" : ""}">
      <div class="person-info">
          <input type="text" class="person-name-input" value="${escapeAttr(k.name)}" data-rename-kid="${k.id}" aria-label="Rename ${escapeHtml(k.name)}" autocomplete="off">
          <span>${formatMonthYear(k.birthday)}</span>
      </div>
      <button type="button" class="delete-btn" data-remove-kid="${k.id}" aria-label="Delete ${escapeHtml(k.name)}">🗑</button>
    </div>
  `).join("") || `<div class="comparison-summary">No kids added yet.</div>`;
}

// ---- Add: an explicit "Add" button commits the new person. We used to
// add automatically on the birthday field's "change" event, but on iOS
// the native date-wheel picker fires "change" once per wheel (year, then
// month, then day) instead of once when the whole date is finalized, so
// picking year+month first could add a person before the day was ever
// chosen - and again when the day was picked. Requiring a tap on Add
// means edits to the wheel never trigger a save by themselves. ----

function wireAddButton({ nameInput, picker, addButton, getList, setList, defaultNamePrefix, onAdded }) {
  const syncState = () => { addButton.disabled = !picker.getValue(); };
  picker.onChange(syncState);

  const commit = () => {
    const birthday = picker.getValue();
    if (!birthday) return;
    const list = getList();
    const name = nameInput.value.trim() || `${defaultNamePrefix} ${list.length + 1}`;
    const person = { id: genId(), name, birthday };
    list.push(person);
    setList(list);
    nameInput.value = "";
    picker.clear();
    onAdded(person);
  };

  addButton.addEventListener("click", commit);
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !addButton.disabled) commit();
  });

  syncState();
}

// ---- Delete (with confirm, so a stray tap can't wipe someone out) ----
// ---- Rename (saves on blur / Enter; empty name reverts to what it was) ----

function wireRename(listEl, list, attr) {
  listEl.addEventListener("focusin", (e) => {
    const input = e.target.closest("input[" + attr + "]");
    if (input) input.dataset.prevValue = input.value;
  });
  listEl.addEventListener("keydown", (e) => {
    const input = e.target.closest("input[" + attr + "]");
    if (!input) return;
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") { input.value = input.dataset.prevValue || input.value; input.blur(); }
  });
  listEl.addEventListener("focusout", (e) => {
    const input = e.target.closest("input[" + attr + "]");
    if (!input) return;
    const id = input.dataset[attr === "data-rename-adult" ? "renameAdult" : "renameKid"];
    const person = list().find(p => p.id === id);
    if (!person) return;
    const newName = input.value.trim();
    if (!newName) { input.value = person.name; return; }
    if (newName === person.name) return;
    person.name = newName;
    savePeopleToStorage();
    renderPeopleUI();
  });
}

function openMenuFocusAdd(nameInput) {
  openPanel("menu");
  // Wait a beat for the panel's open transition before scrolling/focusing,
  // otherwise scrollIntoView can measure the pre-transition layout.
  setTimeout(() => {
    nameInput.scrollIntoView({ behavior: "smooth", block: "center" });
    nameInput.focus();
  }, 150);
}

function setComparisonEditorOpen(open) {
  navbarEl.classList.toggle("comparison-edit-open", open);
  const editButton = comparisonSummary.querySelector("[data-edit-comparison]");
  if (editButton) editButton.setAttribute("aria-expanded", String(open));
}

export function initPeople() {
  wireAddButton({
    nameInput: newAdultName,
    picker: newAdultPicker,
    addButton: newAdultAdd,
    getList: () => state.adults,
    setList: (list) => { state.adults = list; },
    defaultNamePrefix: "Adult",
    onAdded: (person) => {
      state.selectedAdultId = person.id;
      savePeopleToStorage();
      saveSelection();
      renderPeopleUI(person.id);
      tryStartFresh();
    }
  });

  wireAddButton({
    nameInput: newKidName,
    picker: newKidPicker,
    addButton: newKidAdd,
    getList: () => state.kids,
    setList: (list) => { state.kids = list; },
    defaultNamePrefix: "Kid",
    onAdded: (person) => {
      state.selectedKidId = person.id;
      savePeopleToStorage();
      saveSelection();
      renderPeopleUI(person.id);
      tryStartFresh();
    }
  });

  wireRename(adultsListEl, () => state.adults, "data-rename-adult");

  wireRename(kidsListEl, () => state.kids, "data-rename-kid");

  adultsListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-remove-adult]");
    if (!btn) return;
    const id = btn.dataset.removeAdult;
    const person = state.adults.find(a => a.id === id);
    if (!window.confirm(`Delete ${person ? person.name : "this adult"}? This can't be undone.`)) return;
    state.adults = state.adults.filter(a => a.id !== id);
    if (state.selectedAdultId === id) state.selectedAdultId = state.adults[0] ? state.adults[0].id : null;
    savePeopleToStorage();
    saveSelection();
    renderPeopleUI();
    tryStartFresh();
  });

  kidsListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-remove-kid]");
    if (!btn) return;
    const id = btn.dataset.removeKid;
    const person = state.kids.find(k => k.id === id);
    if (!window.confirm(`Delete ${person ? person.name : "this kid"}? This can't be undone.`)) return;
    state.kids = state.kids.filter(k => k.id !== id);
    if (state.selectedKidId === id) state.selectedKidId = state.kids[0] ? state.kids[0].id : null;
    savePeopleToStorage();
    saveSelection();
    renderPeopleUI();
    tryStartFresh();
  });

  adultSelect.addEventListener("change", () => {
    if (adultSelect.value === "__add_adult__") {
      adultSelect.value = state.selectedAdultId || "";
      openMenuFocusAdd(newAdultName);
      return;
    }
    state.selectedAdultId = adultSelect.value;
    saveSelection();
    tryStartFresh();
  });

  kidSelect.addEventListener("change", () => {
    if (kidSelect.value === "__add_kid__") {
      kidSelect.value = state.selectedKidId || "";
      openMenuFocusAdd(newKidName);
      return;
    }
    state.selectedKidId = kidSelect.value;
    saveSelection();
    tryStartFresh();
  });

  comparisonSummary.addEventListener("click", (event) => {
    if (!event.target.closest("[data-edit-comparison]")) return;
    setComparisonEditorOpen(!navbarEl.classList.contains("comparison-edit-open"));
  });

  comparisonDoneBtn.addEventListener("click", () => setComparisonEditorOpen(false));

  menuBtn.addEventListener("click", () => {
    if (!menuPanel.classList.contains("hidden")) { overlayClose("menu"); return; }
    openPanel("menu");
  });

  menuClose.addEventListener("click", () => {
    overlayClose("menu");
  });

  menuSaveBtn.addEventListener("click", () => {
    if (state.adults.length === 0 || state.kids.length === 0) {
      menuError.classList.remove("hidden");
      return;
    }
    menuError.classList.add("hidden");
    overlayClose("menu");
  });

  savedBtn.addEventListener("click", () => {
    if (!savedPanel.classList.contains("hidden")) { overlayClose("saved"); return; }
    renderSavedList();
    openPanel("saved");
  });

  savedClose.addEventListener("click", () => {
    overlayClose("saved");
  });

  document.getElementById("search-btn").addEventListener("click", () => {
    searchPanel.classList.remove("hidden"); searchInput.value = ""; runMovieSearch(); overlayOpen("search"); setTimeout(() => searchInput.focus(), 80);
  });

  document.getElementById("search-close").addEventListener("click", () => overlayClose("search"));

  searchInput.addEventListener("input", runMovieSearch);

  searchResults.addEventListener("click", e => { const row=e.target.closest("[data-search-movie]"); if(row){ overlayClose("search"); openMovieDetail(row.dataset.searchMovie); } });

  document.getElementById("favorites-btn").addEventListener("click", () => savedBtn.click());
}
