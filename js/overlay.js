// Overlay history (Back gesture closes the top sheet), toast, and hints.

import {
  appMainEl,
  menuPanel,
  navbarEl,
  savedPanel,
  scrollHintEl,
  scrollReturnBtn,
  searchPanel,
  toastActionEl,
  toastEl,
  toastMsgEl,
} from "./dom.js";
import { safeGet, safeSet } from "./storage.js";
import { hideDetailNow } from "./detail.js";

// ---- UX helpers: overlay history, toast, tip, saving ----
// Each sheet/panel pushes a history entry so the phone's Back gesture closes
// the top sheet instead of leaving the app.

const overlayStack = [];

const overlayHiders = {};

// Generation counter so a close's fallback timer can't close an overlay
// that was reopened in the meantime (rapid close -> reopen).
let overlayGeneration = 0;

// While a sheet/panel is open, the app behind it is inert: not clickable,
// not focusable, and hidden from assistive tech, so keyboard and screen
// reader users stay inside the open overlay (Modern Web Guidance:
// keyboard focus and inert management for dialogs/panels).
const backgroundEls = [navbarEl, appMainEl, scrollReturnBtn].filter(Boolean);
let lastFocusBeforeOverlay = null;

const overlayFocusTargets = {
  menu: () => document.getElementById("menu-close"),
  saved: () => document.getElementById("saved-close"),
  search: () => document.getElementById("movie-search-input"),
  region: () => document.getElementById("region-panel-close"),
  // Detail focuses its own close button in openMovieDetail().
};

function syncBackgroundInert() {
  const open = overlayStack.length > 0;
  for (const el of backgroundEls) {
    if ("inert" in el) el.inert = open;
  }
  if (!open && lastFocusBeforeOverlay) {
    const target = lastFocusBeforeOverlay;
    lastFocusBeforeOverlay = null;
    if (target.isConnected && typeof target.focus === "function") {
      try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }
}

function focusOverlay(key) {
  const getTarget = overlayFocusTargets[key];
  const target = getTarget && getTarget();
  if (target) {
    try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
}

export function overlayOpen(key) {
  overlayGeneration++;
  if (overlayStack[overlayStack.length - 1] === key) return;
  if (overlayStack.length === 0) lastFocusBeforeOverlay = document.activeElement;
  overlayStack.push(key);
  syncBackgroundInert();
  focusOverlay(key);
  try { history.pushState({ overlay: key }, ""); } catch (e) { /* ignore */ }
}

export function overlayClose(key) {
  const hide = overlayHiders[key];
  const i = overlayStack.lastIndexOf(key);
  if (i === -1) { if (hide) hide(); syncBackgroundInert(); return; }
  if (i === overlayStack.length - 1) {
    const depth = overlayStack.length;
    try { history.back(); } catch (e) {
      overlayStack.pop();
      if (hide) hide();
      syncBackgroundInert();
      return;
    }
    // If the browser never reports the pop, close anyway — unless the
    // overlay was reopened since (generation changed).
    const generation = overlayGeneration;
    setTimeout(() => {
      if (generation === overlayGeneration && overlayStack.length === depth && overlayStack[depth - 1] === key) {
        overlayStack.pop();
        if (hide) hide();
        syncBackgroundInert();
      }
    }, 350);
    return;
  }
  overlayStack.splice(i, 1);
  if (hide) hide();
  syncBackgroundInert();
}

// Menu and Saved are siblings: opening one replaces the other instead of stacking.

export function openPanel(key) {
  const el = key === "menu" ? menuPanel : savedPanel;
  const otherKey = key === "menu" ? "saved" : "menu";
  const other = key === "menu" ? savedPanel : menuPanel;
  if (!other.classList.contains("hidden")) {
    other.classList.add("hidden");
    const i = overlayStack.lastIndexOf(otherKey);
    if (i !== -1) {
      overlayStack[i] = key;
      try { history.replaceState({ overlay: key }, ""); } catch (e) { /* ignore */ }
      el.classList.remove("hidden");
      syncBackgroundInert();
      focusOverlay(key);
      return;
    }
  }
  el.classList.remove("hidden");
  overlayOpen(key);
}

let toastTimer = null;

let toastUndo = null;

export function showToast(message, actionLabel, onAction) {
  toastMsgEl.textContent = message;
  toastUndo = onAction || null;
  toastActionEl.textContent = actionLabel || "";
  toastActionEl.style.display = actionLabel ? "" : "none";
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, actionLabel ? 4500 : 2200);
}

function hideToast() { toastEl.classList.remove("show"); }

export function haptic() {
  try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) { /* ignore */ }
}

// ---- First-run tip: shown until dismissed or the first save/open ----

export function showHintIfNeeded() {
  scrollHintEl.style.display = safeGet("hintSeen") === "1" ? "none" : "flex";
}

export function dismissHint() {
  scrollHintEl.style.display = "none";
  safeSet("hintSeen", "1");
}

export function initOverlay() {
  window.addEventListener("popstate", () => {
    overlayGeneration++;
    const key = overlayStack.pop();
    if (key && overlayHiders[key]) overlayHiders[key]();
    syncBackgroundInert();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlayStack.length) overlayClose(overlayStack[overlayStack.length - 1]);
  });

  overlayHiders.menu = () => menuPanel.classList.add("hidden");

  overlayHiders.saved = () => savedPanel.classList.add("hidden");

  overlayHiders.search = () => searchPanel.classList.add("hidden");

  overlayHiders.region = () => document.getElementById("region-panel").classList.add("hidden");

  overlayHiders.detail = () => hideDetailNow();

  toastActionEl.addEventListener("click", () => {
    const fn = toastUndo;
    toastUndo = null;
    hideToast();
    if (fn) fn();
  });

  document.getElementById("scroll-hint-close").addEventListener("click", dismissHint);
}
