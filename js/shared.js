// Landing view for people who open a shared link (?m=<id>&d=<months>).

import { state } from "./state.js";
import { sharedBody, sharedOverlay, splashOverlay } from "./dom.js";
import { formatDiffMonths } from "./dates.js";
import { escapeAttr, escapeHtml } from "./utils.js";
import { getLanguage } from "./regions.js";
import { getApiToken } from "./tmdb.js";
import { openWizard } from "./wizard.js";
import { DETAIL_SKELETON_HTML, buildWatchProvidersHtml, detailCache } from "./detail.js";

export function parseSharedParams() {
  const p = new URLSearchParams(window.location.search);
  const m = p.get("m");
  if (!m || !/^\d{1,9}$/.test(m)) return null;
  const d = p.get("d");
  return { movieId: m, diffMonths: d && /^-?\d{1,4}$/.test(d) ? parseInt(d, 10) : null };
}

function clearSharedParams() {
  try { history.replaceState(null, "", window.location.pathname + window.location.hash); } catch (e) { /* ignore */ }
}

function closeSharedMovie(startSetup) {
  sharedOverlay.classList.add("hidden");
  clearSharedParams();
  if (startSetup && (state.adults.length === 0 || state.kids.length === 0)) {
    splashOverlay.classList.add("hidden");
    openWizard();
  }
}

export async function openSharedMovie(shared) {
  const hasSetup = state.adults.length > 0 && state.kids.length > 0;
  const ctaLabel = hasSetup ? "Back to my movies" : "Find movies from my childhood →";
  sharedBody.innerHTML = DETAIL_SKELETON_HTML;
  sharedOverlay.classList.remove("hidden");

  let details = null;
  try {
    details = detailCache.get(shared.movieId);
    if (!details) {
      const res = await fetch(`https://api.themoviedb.org/3/movie/${shared.movieId}?append_to_response=videos,watch/providers&language=${getLanguage()}`, {
        headers: { Authorization: `Bearer ${getApiToken()}`, accept: "application/json" }
      });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      details = await res.json();
      detailCache.set(shared.movieId, details);
    }
  } catch (err) {
    details = null;
  }

    const cta = `<button type="button" class="splash-btn shared-cta" id="shared-cta-btn">${ctaLabel}</button>`;
  if (!details || !details.title) {
    sharedBody.innerHTML = `
        <div class="detail-title">We couldn't load that movie</div>
        <div class="detail-subline">The link may be out of date, or you may be offline.</div>
        <div class="shared-cta-wrap">${cta}</div>`;
    document.getElementById("shared-cta-btn").addEventListener("click", () => closeSharedMovie(true));
    return;
  }

  const poster = details.poster_path ? `https://image.tmdb.org/t/p/w342${details.poster_path}` : "";
  const year = details.release_date ? details.release_date.slice(0, 4) : "";
  let sentLine = "";
  if (shared.diffMonths !== null) {
    sentLine = Math.abs(shared.diffMonths) <= 1
      ? "When this came out, the sender was the same age as their kid is now."
        : `When this came out, the sender was ${formatDiffMonths(shared.diffMonths)} than their kid is now.`;
  }
  const trailer = (details.videos && details.videos.results || []).find(v => v.site === "YouTube" && v.type === "Trailer")
    || (details.videos && details.videos.results || []).find(v => v.site === "YouTube");
  const rating = details.vote_average ? `${details.vote_average.toFixed(1)}/10` : null;

  sharedBody.innerHTML = `
      <div class="shared-kicker">🎬 A movie shared with you</div>
      ${poster ? `<img class="detail-poster" src="${escapeAttr(poster)}" alt="${escapeHtml(details.title)} poster" width="342" height="513" fetchpriority="high" decoding="async">` : ""}
      <div class="detail-title">${escapeHtml(details.title)}${year ? ` <span class="shared-year">(${escapeHtml(year)})</span>` : ""}</div>
    ${sentLine ? `<div class="detail-subline">${escapeHtml(sentLine)}</div>` : ""}
      <div class="detail-meta-row">
      ${rating ? `<span class="pill">⭐ ${escapeHtml(rating)}</span>` : ""}
      ${details.runtime ? `<span class="pill">${details.runtime} min</span>` : ""}
      </div>
      <div class="shared-cta-wrap">${cta}</div>
    ${hasSetup ? "" : `<div class="shared-cta-note">Add the month and year you and your kid were born to see the movies from when you were their age.</div>`}
    ${buildWatchProvidersHtml(details)}
    ${trailer ? `<div class="detail-actions"><a class="detail-trailer-link" href="https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}" target="_blank" rel="noopener">▶ Watch Trailer</a></div>` : ""}
    ${details.overview ? `
        <div class="detail-section-label">Overview</div>
        <div class="detail-overview">${escapeHtml(details.overview)}</div>
    ` : ""}
  `;
  document.getElementById("shared-cta-btn").addEventListener("click", () => closeSharedMovie(true));
}

export function initShared() {
  document.getElementById("shared-close").addEventListener("click", () => closeSharedMovie(false));
}
