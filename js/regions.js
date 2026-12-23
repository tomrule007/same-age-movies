// Regions, TMDB certification systems, and rating-filter settings.

import { state } from "./state.js";
import {
  quickRatingEl,
  ratingToggleEl,
  regionModalList,
  regionModalSearch,
  regionPanel,
  regionPanelClose,
  regionRow,
} from "./dom.js";
import { escapeHtml, yieldToMain } from "./utils.js";
import { safeGet, safeSet } from "./storage.js";
import { overlayClose, overlayOpen } from "./overlay.js";
import { getSelectedAdult, getSelectedKid } from "./people.js";
import { fullRenderFeed } from "./feed.js";
import { getApiToken } from "./tmdb.js";
import { selectRegionChip, tryStartFresh } from "./wizard.js";

// ---- Regions ----
// Countries the region picker supports. Certification systems for each are
// fetched live from TMDB (see loadCertifications) rather than hardcoded,
// since TMDB maintains the authoritative, up-to-date list per country.
// TMDB locale used for translated titles/overviews/certification meanings.
// Countries with multiple official languages use the most common one on
// TMDB; this can be swapped per-region if a different one is preferred.

const REGION_LOCALE = {
  US: "en-US", GB: "en-GB", CA: "en-CA", AU: "en-AU", NZ: "en-NZ", IE: "en-IE", IN: "en-IN",
  BR: "pt-BR", KR: "ko-KR", CN: "zh-CN", JP: "ja-JP", FR: "fr-FR", DE: "de-DE",
  MX: "es-MX", IT: "it-IT", ES: "es-ES", SE: "sv-SE", NO: "no-NO", DK: "da-DK",
  FI: "fi-FI", NL: "nl-NL", BE: "nl-BE", AR: "es-AR", CL: "es-CL"
};

export function getLanguage() {
  return REGION_LOCALE[state.selectedRegion] || "en-US";
}

const REGIONS = [
  { code: "US", flag: "🇺🇸", name: "United States" },
  { code: "BR", flag: "🇧🇷", name: "Brazil" },
  { code: "KR", flag: "🇰🇷", name: "South Korea" },
  { code: "CN", flag: "🇨🇳", name: "China" },
  { code: "JP", flag: "🇯🇵", name: "Japan" },
  { code: "GB", flag: "🇬🇧", name: "United Kingdom" },
  { code: "FR", flag: "🇫🇷", name: "France" },
  { code: "DE", flag: "🇩🇪", name: "Germany" },
  { code: "CA", flag: "🇨🇦", name: "Canada" },
  { code: "AU", flag: "🇦🇺", name: "Australia" },
  { code: "IN", flag: "🇮🇳", name: "India" },
  { code: "MX", flag: "🇲🇽", name: "Mexico" },
  { code: "IT", flag: "🇮🇹", name: "Italy" },
  { code: "ES", flag: "🇪🇸", name: "Spain" },
  { code: "SE", flag: "🇸🇪", name: "Sweden" },
  { code: "NO", flag: "🇳🇴", name: "Norway" },
  { code: "DK", flag: "🇩🇰", name: "Denmark" },
  { code: "FI", flag: "🇫🇮", name: "Finland" },
  { code: "NL", flag: "🇳🇱", name: "Netherlands" },
  { code: "BE", flag: "🇧🇪", name: "Belgium" },
  { code: "AR", flag: "🇦🇷", name: "Argentina" },
  { code: "CL", flag: "🇨🇱", name: "Chile" },
  { code: "NZ", flag: "🇳🇿", name: "New Zealand" },
  { code: "IE", flag: "🇮🇪", name: "Ireland" }
];

// Certification tiers that are reserved for adult-only content in a given
// country's ratings system (e.g. US NC-17, UK R18). Content in these tiers
// is ALWAYS excluded and this is intentionally not exposed as a user
// setting anywhere in the UI. This is in addition to — not instead of —
// the hardcoded include_adult=false on every TMDB request below.

export const ADULT_ONLY_CERTS = {
  US: ["NC-17"],
  GB: ["R18"],
  AU: ["R18+", "X18+"],
  NZ: ["R18"],
  IE: ["18"]
};

// Used before the live TMDB certification list has loaded, and as a
// fallback for any region TMDB has no certification data for.

const FALLBACK_CERTS_US = [
  { certification: "G", meaning: "General Audiences", order: 1 },
  { certification: "PG", meaning: "Parental Guidance Suggested", order: 2 },
  { certification: "PG-13", meaning: "Parents Strongly Cautioned", order: 3 },
  { certification: "R", meaning: "Restricted", order: 4 },
  { certification: "NC-17", meaning: "Adults Only", order: 5 }
];

let certificationsByCountry = null; // populated by loadCertifications()

// populated by loadCertifications()

export function isAdultOnlyCert(region, cert) {
  if (!cert) return false;
  return (ADULT_ONLY_CERTS[region] || []).includes(cert) || (ADULT_ONLY_CERTS.US || []).includes(cert);
}

function isUnratedCert(certification) {
  // "NR" (and equivalents like "Not Rated"/"UR") aren't a real ratings-board
  // tier — TMDB just uses them to mean "no rating info," same as no
  // certification at all. That case is already represented by the separate
  // "Unrated" toggle, so we fold it in here rather than showing it as its
  // own chip. This also sidesteps an ordering bug: TMDB's `order` field is
  // alphabetical, not severity-based, so "NR" doesn't reliably sort last
  // and was getting defaulted on alongside genuinely mild ratings.
  const normalized = (certification || "").trim().toUpperCase();
  return normalized === "NR" || normalized === "UR" || normalized === "NOT RATED" || normalized === "UNRATED";
}

export function getCertificationsForRegion(region) {
  const all = certificationsByCountry || {};
  const list = all[region] || all.US || FALLBACK_CERTS_US;
  return list.filter(c => !isAdultOnlyCert(region, c.certification) && !isUnratedCert(c.certification));
}

export function ratingsKey() {
  return getCertificationsForRegion(state.selectedRegion).map(c => c.certification).filter(c => state.currentRatings.has(c)).join(",");
}

export async function loadCertifications() {
  const cached = safeGet("tmdbCertifications");
  if (cached) {
    try { certificationsByCountry = JSON.parse(cached); } catch (e) { certificationsByCountry = null; }
  }
  try {
    const token = getApiToken();
    const res = await fetch(`https://api.themoviedb.org/3/certification/movie/list?language=${getLanguage()}`, {
      headers: { Authorization: `Bearer ${token}`, accept: "application/json" }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.certifications) {
        certificationsByCountry = data.certifications;
        safeSet("tmdbCertifications", JSON.stringify(data.certifications));
      }
    }
  } catch (e) { /* offline or blocked — fall back to cached/default certs */ }
  // The fallback cert list used before this resolved may not match the
  // real system for non-US regions — recompute so defaults/labels are
  // accurate now that real data (or a same-shaped cache) is in.
  state.currentRatings = loadRatingsForRegion(state.selectedRegion);
  renderRatingToggle();
  // The feed was fetched with whatever ratings were known at the time; refetch if the real list differs.
  if (state.lastFetchRatingsKey !== null && ratingsKey() !== state.lastFetchRatingsKey && getSelectedAdult() && getSelectedKid()) tryStartFresh();
  else fullRenderFeed();
}

export function loadRegion() {
  const stored = safeGet("region");
  if (stored && REGIONS.find(r => r.code === stored)) {
    state.selectedRegion = stored;
  } else {
    const detected = getUserRegion();
    state.selectedRegion = REGIONS.find(r => r.code === detected) ? detected : "US";
  }
}

export function setRegion(code) {
  if (code === state.selectedRegion) return;
  state.selectedRegion = code;
  safeSet("region", code);
  updateRegionDisplay();
  state.currentRatings = loadRatingsForRegion(state.selectedRegion);
  renderRatingToggle();
  // A region change affects language (titles/overviews) and which movies
  // are pulled in as local picks, so re-fetch rather than just re-render.
  if (getSelectedAdult() && getSelectedKid()) {
    tryStartFresh();
  }
}

export function regionInfo(code) {
  return REGIONS.find(r => r.code === code) || REGIONS[0];
}

export function updateRegionDisplay() {
  const info = regionInfo(state.selectedRegion);
  const label = `${info.flag} ${info.name}`;
  const rowEl = document.getElementById("region-row-current");
  if (rowEl) rowEl.textContent = label;
}

export function renderRegionChipList(listEl, query) {
  const t = (query || "").toLowerCase();
  const filtered = REGIONS.filter(c => c.name.toLowerCase().includes(t) || c.code.toLowerCase().includes(t));
  listEl.innerHTML = filtered.map(c => `
      <button type="button" class="region-chip${c.code === state.selectedRegion ? " active" : ""}" data-region="${c.code}" aria-pressed="${c.code === state.selectedRegion}">${c.flag} ${escapeHtml(c.name)}</button>
  `).join("") || `<div class="region-chip-empty">No countries match.</div>`;
}

export function refreshAllRegionChipLists() {
  const wizardList = document.getElementById("wizard-region-list");
  const modalList = document.getElementById("region-modal-list");
  if (wizardList) renderRegionChipList(wizardList, document.getElementById("wizard-region-search").value);
  if (modalList) renderRegionChipList(modalList, document.getElementById("region-modal-search").value);
}

function defaultRatingsForRegion(region) {
  const certs = getCertificationsForRegion(region).slice().sort((a, b) => a.order - b.order);
  // Mirrors the original US default (everything but the most restrictive
  // tier, e.g. R, is on by default). Unrated stays off by default.
  const defaults = certs.slice(0, Math.max(certs.length - 1, 0)).map(c => c.certification);
  return new Set(defaults);
}

export function loadRatingsForRegion(region) {
  const stored = safeGet(`ratings:${region}`);
  if (stored) {
    // "Unrated" was an option in older versions; it's no longer offered.
    try { return new Set(JSON.parse(stored).filter(r => r !== "Unrated")); } catch (e) { /* fall through to default */ }
  }
  return defaultRatingsForRegion(region);
}

export function saveRatingsForRegion(region) {
  safeSet(`ratings:${region}`, JSON.stringify(Array.from(state.currentRatings)));
}

export function renderRatingToggle() {
  const certs = getCertificationsForRegion(state.selectedRegion).slice().sort((a, b) => a.order - b.order);
  const chips = certs.map(c => `<button type="button" data-rating="${escapeHtml(c.certification)}" aria-pressed="${state.currentRatings.has(c.certification)}"${state.currentRatings.has(c.certification) ? ' class="active"' : ""} title="${escapeHtml(c.meaning || "")}">${escapeHtml(c.certification)}</button>`);
  ratingToggleEl.innerHTML = chips.join("");
  quickRatingEl.innerHTML = chips.join("");
}

function openRegionPanel() {
  regionModalSearch.value = "";
  renderRegionChipList(regionModalList, "");
  regionPanel.classList.remove("hidden");
  overlayOpen("region");
}

// Header chips and the Settings chips share one handler and stay in sync.

async function onRatingChipClick(e) {
  const btn = e.target.closest("button[data-rating]");
  if (!btn) return;
  const rating = btn.dataset.rating;
  const turningOn = !state.currentRatings.has(rating);
  if (turningOn) state.currentRatings.add(rating); else state.currentRatings.delete(rating);
  saveRatingsForRegion(state.selectedRegion);
  renderRatingToggle();
  // Let the chip paint before re-rendering/refetching the feed (INP).
  await yieldToMain();
  // A newly enabled rating hasn't been fetched yet; disabling only needs a re-render.
  if (turningOn) { if (getSelectedAdult() && getSelectedKid()) tryStartFresh(); }
  else fullRenderFeed();
}

// ---- Streaming availability (TMDB watch/providers, sourced from JustWatch) ----

export function getUserRegion() {
  try {
    const locale = (navigator.languages && navigator.languages[0]) || navigator.language || "en-US";
    // Pick the 2-letter region subtag (handles "zh-Hans-CN" as well as "en-GB").
    const regionPart = locale.split("-").slice(1).find(p => /^[A-Za-z]{2}$/.test(p));
    if (regionPart) return regionPart.toUpperCase();
  } catch (err) { /* ignore, fall through to default */ }
  return "US";
}

export function initRegions() {
  regionRow.addEventListener("click", openRegionPanel);

  regionRow.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openRegionPanel(); }
  });

  regionPanelClose.addEventListener("click", () => {
    overlayClose("region");
  });

  regionModalSearch.addEventListener("input", () => renderRegionChipList(regionModalList, regionModalSearch.value));

  regionModalList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-region]");
    if (!btn) return;
    selectRegionChip(btn.dataset.region);
    overlayClose("region");
  });

  ratingToggleEl.addEventListener("click", onRatingChipClick);

  quickRatingEl.addEventListener("click", onRatingChipClick);
}
