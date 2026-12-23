// Sharing a movie (text, shareable card image), sharing the app,
// and the "Remind me" calendar download.

import { state } from "./state.js";
import { shareAppBtn } from "./dom.js";
import { formatDiffMonths, monthIndex, nowMonthIndex } from "./dates.js";
import { genId } from "./storage.js";
import { showToast } from "./overlay.js";
import { getSelectedAdult, getSelectedKid } from "./people.js";

// ---- Share the app (button in Settings) ----
// The www form is used so iOS (Messages, Notes, etc.) reliably turns the link into a tappable one.
// The URL is passed only in `url`, never repeated in the text.

const SHARE_URL = "https://www.same-age.com";
const SHARE_TITLE = "Same Age Movies";
const SHARE_TEXT = "Find the movies that came out when you were your kid's age, and watch them together.";

// ---- Share a single movie ----
// The link carries only the TMDB movie id and the sender's age (in months)
// when it was released. It never contains birthdays or names.

export function getAdultAgeMonthsAtRelease(releaseDate, adult) {
  adult = adult || getSelectedAdult();
  if (!releaseDate || !adult) return null;
  const months = monthIndex(releaseDate) - monthIndex(adult.birthday);
  return months >= 0 ? months : null;
}

function formatAgeLong(totalMonths) {
  const y = Math.floor(totalMonths / 12);
  const m = totalMonths % 12;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (!y) return plural(m, "month");
  return m ? `${plural(y, "year")}, ${plural(m, "month")}` : plural(y, "year");
}

// Everything that leaves the app (share text, link, image) uses only the DIFFERENCE
// between the two ages, never either age itself.

function getDiffMonthsFromAge(ageMonths) {
  if (ageMonths === null || ageMonths === undefined || state.kidAgeMonthsNow === null) return null;
  return ageMonths - state.kidAgeMonthsNow;
}

function kidLabel(name) {
  return name && name !== "Kid" ? name : "my kid";
}

// "I was the same age as Maya." / "I was 12 months older than Maya is now."

function buildDifferenceClause(diffMonths, kidName) {
  const kid = kidLabel(kidName);
  if (Math.abs(diffMonths) <= 1) return `I was the same age as ${kid}.`;
  return `I was ${formatDiffMonths(diffMonths)} than ${kid} is now.`;
}

function buildShareUrl(movieId, diffMonths) {
  let url = `${SHARE_URL}/?m=${encodeURIComponent(movieId)}`;
  if (diffMonths !== null && diffMonths !== undefined) url += `&d=${diffMonths}`;
  return url;
}

function buildShareText(title, diffMonths) {
  if (diffMonths === null || diffMonths === undefined) {
    return `Check out ${title}, found on Same Age Movies.`;
  }
  const kid = getSelectedKid();
  return `When ${title} came out, ${buildDifferenceClause(diffMonths, kid ? kid.name : null)} Find the movies from when you were your kid's age:`;
}

let shareFlashTimer = null;

function flashButtonLabel(btn, label) {
  if (!btn) return;
  if (btn.classList.contains("icon-btn")) { showToast(label); return; }
  if (btn.dataset.origHtml === undefined) btn.dataset.origHtml = btn.innerHTML;
  btn.textContent = label;
  clearTimeout(shareFlashTimer);
  shareFlashTimer = setTimeout(() => { btn.innerHTML = btn.dataset.origHtml; delete btn.dataset.origHtml; }, 1800);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fall through to the legacy path */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch (err) { return false; }
}

// ---- Shareable card image ----
// Drawn entirely in the browser with <canvas>; no server involved. The poster
// is requested with CORS so the canvas stays exportable. If the poster can't
// be loaded that way, the card is drawn with a placeholder instead.

const cardPosterCache = new Map(); // posterPath -> { img, status: "loading" | "ready" | "failed", promise }

// posterPath -> { img, status: "loading" | "ready" | "failed", promise }

export function preloadCardPoster(path) {
  if (!path) return null;
  let entry = cardPosterCache.get(path);
  if (entry) return entry;
  entry = { img: new Image(), status: "loading", promise: null };
  entry.promise = new Promise((resolve) => {
    entry.img.onload = () => { entry.status = "ready"; resolve(); };
    entry.img.onerror = () => { entry.status = "failed"; resolve(); };
  });
  entry.img.crossOrigin = "anonymous";
  entry.img.src = `https://image.tmdb.org/t/p/w780${path}`;
  cardPosterCache.set(path, entry);
  return entry;
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  words.forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(test).width <= maxWidth) line = test;
    else { lines.push(line); line = word; }
  });
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

function canvasRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Headline wording uses only the DIFFERENCE between the two ages (never either age itself).
// The poster sits in a rounded frame, and the text sits on gradients over it.

function drawMovieCard(canvas, { title, year, ageMonths, kidName, kidAgeMonths, posterImg }) {
  const W = 1080, H = 1350;
  const FONT = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const GOLD = "#e0b954";
  const M = 54;                       // margin around the poster frame
  const FX = M, FY = M, FW = W - M * 2, FH = H - M * 2;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Card background with a soft gold glow behind the frame
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#23262e");
  bg.addColorStop(1, "#14161a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, 800);
  glow.addColorStop(0, "rgba(224,185,84,0.20)");
  glow.addColorStop(1, "rgba(224,185,84,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Poster frame
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = "#1e2126";
  canvasRoundRect(ctx, FX, FY, FW, FH, 40);
  ctx.fill();
  ctx.restore();

  ctx.save();
  canvasRoundRect(ctx, FX, FY, FW, FH, 40);
  ctx.clip();
  if (posterImg) {
    const iw = posterImg.naturalWidth || posterImg.width;
    const ih = posterImg.naturalHeight || posterImg.height;
    const scale = Math.max(FW / iw, FH / ih);
    const dw = iw * scale, dh = ih * scale;
    ctx.drawImage(posterImg, FX + (FW - dw) / 2, FY + (FH - dh) / 2, dw, dh);
  } else {
    ctx.font = `200px ${FONT}`;
    ctx.fillStyle = GOLD;
    ctx.fillText("🎬", W / 2, H / 2 + 70);
  }
  // Dark fades at the top and bottom of the frame so text is readable on any poster
  const top = ctx.createLinearGradient(0, FY, 0, FY + 560);
  top.addColorStop(0, "rgba(14,16,20,0.94)");
  top.addColorStop(0.65, "rgba(14,16,20,0.70)");
  top.addColorStop(1, "rgba(14,16,20,0)");
  ctx.fillStyle = top;
  ctx.fillRect(FX, FY, FW, 560);
  const bottom = ctx.createLinearGradient(0, 790, 0, FY + FH);
  bottom.addColorStop(0, "rgba(14,16,20,0)");
  bottom.addColorStop(0.45, "rgba(14,16,20,0.80)");
  bottom.addColorStop(1, "rgba(14,16,20,0.96)");
  ctx.fillStyle = bottom;
  ctx.fillRect(FX, 790, FW, FY + FH - 790);
  ctx.restore();

  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 14;
  const TEXT_W = 880;

  // Brand line
  ctx.fillStyle = GOLD;
  ctx.font = `700 30px ${FONT}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "6px";
  ctx.fillText("SAME AGE MOVIES", W / 2, 124);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  // Headline, using the kid's name and only the age difference:
  //   "When this came out, / I was the same age as Maya."
  //   "When this came out, / I was 12 months older than Maya is now."
  const kid = kidName && kidName !== "Kid" ? kidName : "my kid";
  ctx.font = `800 58px ${FONT}`;
  let y = 212;
  const white = (text) => { ctx.fillStyle = "#ffffff"; ctx.fillText(text, W / 2, y); y += 68; };
  const gold = (text) => {
    ctx.fillStyle = GOLD;
    let lines = wrapCanvasText(ctx, text, TEXT_W, 2);
    if (lines.length === 2) {
      // Balance the two lines so a single word isn't left alone on the second one.
      const words = text.split(/\s+/);
      let bestWidth = Infinity;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(" ");
        const b = words.slice(i).join(" ");
        const widest = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
        if (widest < bestWidth) { bestWidth = widest; lines = [a, b]; }
      }
    }
    lines.forEach((l) => { ctx.fillText(l, W / 2, y); y += 68; });
  };
  if (ageMonths === null || ageMonths === undefined || kidAgeMonths === null || kidAgeMonths === undefined) {
    white("Movie night idea");
    gold(`for ${kid}:`);
  } else {
    white("When this came out,");
    gold(buildDifferenceClause(ageMonths - kidAgeMonths, kidName));
  }

  // Title + year
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 58px ${FONT}`;
  const titleLines = wrapCanvasText(ctx, title, TEXT_W, 2);
  const ty = 1068;
  titleLines.forEach((l, i) => { ctx.fillText(l, W / 2, ty + i * 68); });
  if (year) {
    ctx.fillStyle = "#c3c8d0";
    ctx.font = `400 36px ${FONT}`;
    ctx.fillText(`(${year})`, W / 2, ty + (titleLines.length - 1) * 68 + 56);
  }

  // Footer
  ctx.fillStyle = GOLD;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText("same-age.com", W / 2, 1258);
  ctx.shadowBlur = 0;
}

function slugify(text, fallback) {
  const s = String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || fallback;
}

function dataUrlToFile(dataUrl, filename) {
  const b64 = dataUrl.split(",")[1];
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], filename, { type: "image/png" });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function shareMovieCard(movie, btn) {
  const entry = movie.posterPath ? preloadCardPoster(movie.posterPath) : null;
  if (entry && entry.status === "loading") {
    flashButtonLabel(btn, "Making card…");
    await entry.promise;
  }
  const posterImg = entry && entry.status === "ready" ? entry.img : null;
  const canvas = document.createElement("canvas");
  let file;
  try {
    const kid = getSelectedKid();
    drawMovieCard(canvas, {
      title: movie.title,
      year: movie.year,
      ageMonths: movie.ageMonths,
      kidName: kid ? kid.name : null,
      kidAgeMonths: kid ? state.kidAgeMonthsNow : null,
      posterImg
    });
    file = dataUrlToFile(canvas.toDataURL("image/png"), `same-age-movies-${slugify(movie.title, "movie")}.png`);
  } catch (err) {
    window.alert("Sorry, this device couldn't make the image.");
    return;
  }
  const diff = getDiffMonthsFromAge(movie.ageMonths);
  const url = buildShareUrl(movie.id, diff);
  const text = buildShareText(movie.title, diff);
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${movie.title} · Same Age Movies`, text: `${text} ${url}` });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return; // they closed the share sheet
      // Anything else (e.g. the tap expired while the poster loaded): save the image instead.
    }
  }
  downloadBlob(file, file.name);
  flashButtonLabel(btn, "✓ Image saved");
}

// ---- "Remind me" on a movie (.ics download) ----
// For a movie where the adult was OLDER than the kid is now (e.g. 1 year
// older), this sets a reminder for when the kid reaches the age the adult was
// at release. Only birth months are stored, so it is an all-day event on the
// 1st of that month.

function icsEscape(text) {
  return String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsFold(line) {
  const LIMIT = 70;
  const out = [];
  let rest = line;
  while (rest.length > LIMIT) {
    let cut = LIMIT;
    const code = rest.charCodeAt(cut - 1);
    if (code >= 0xD800 && code <= 0xDBFF) cut--; // don't split an emoji in half
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

// Month the kid reaches the age the adult was at release, or null if that has already happened.

function getReminderMonthIdx(kid, adultAgeMonths) {
  if (!kid || adultAgeMonths === null || adultAgeMonths === undefined) return null;
  const idx = monthIndex(kid.birthday) + adultAgeMonths;
  return idx > nowMonthIndex() ? idx : null;
}

// Everything a calendar needs for the reminder, or null if the kid is already past that age.

function getMovieReminderData(adult, kid, movie) {
  const idx = getReminderMonthIdx(kid, movie.ageMonths);
  if (idx === null) return null;
  const pad = (n) => String(n).padStart(2, "0");
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  const adultRef = adult.name === "You" ? "you" : adult.name;
  const releaseYear = movie.releaseDate ? movie.releaseDate.slice(0, 4) : "";
  const url = buildShareUrl(movie.id, null);
  return {
    start: `${year}${pad(month)}01`,
    end: `${year}${pad(month)}02`, // all-day events end on the following day
    url,
    summary: `Movie night: ${movie.title}`,
    description: `${kid.name} is now about the same age ${adultRef} ${adultRef === "you" ? "were" : "was"} when ${movie.title}${releaseYear ? ` (${releaseYear})` : ""} came out. ` +
      `See it here: ${url}\n\n` +
      `This reminder is set for the 1st of the month because only birth months are saved. Move it if you like.`
  };
}

function buildMovieReminderIcs(data) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Same Age Movies//Movie Reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${genId()}@same-age.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${data.start}`,
    `DTEND;VALUE=DATE:${data.end}`,
    `SUMMARY:${icsEscape(data.summary)}`,
    `DESCRIPTION:${icsEscape(data.description)}`,
    `URL:${data.url}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(data.summary)}`,
    "TRIGGER;RELATED=START:PT9H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR"
  ];
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

// Opens Google Calendar with the event already filled in (Android, desktop, anywhere).

function buildGoogleCalendarUrl(data) {
  return "https://calendar.google.com/calendar/render?action=TEMPLATE" +
    `&text=${encodeURIComponent(data.summary)}` +
    `&dates=${data.start}/${data.end}` +
    `&details=${encodeURIComponent(data.description)}`;
}

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isMacDevice() {
  return !isIosDevice() && /Mac/.test(navigator.platform || navigator.userAgent);
}

// A web page can't launch a calendar app directly, so each platform gets the
// closest thing it supports:
//  - iPhone/iPad: open the .ics, which shows Safari's own "Add to Calendar" sheet.
//  - Mac: download the .ics; Safari hands it straight to Calendar, other browsers
//    save it for a double-click.
//  - Everything else (Android, Windows, ChromeOS): Google Calendar with the event pre-filled.

export function addMovieReminder(movie, btn) {
  const adult = getSelectedAdult();
  const kid = getSelectedKid();
  if (!adult || !kid) return;
  const data = getMovieReminderData(adult, kid, movie);
  if (!data) { flashButtonLabel(btn, "Already that age"); return; }
  const icsBlob = new Blob([buildMovieReminderIcs(data)], { type: "text/calendar;charset=utf-8" });
  const filename = `same-age-${slugify(movie.title, "movie")}-reminder.ics`;
  if (isIosDevice()) {
    const blobUrl = URL.createObjectURL(icsBlob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    flashButtonLabel(btn, "✓ Opening Calendar");
    return;
  }
  if (isMacDevice()) {
    downloadBlob(icsBlob, filename);
    flashButtonLabel(btn, "✓ Opening Calendar");
    return;
  }
  const win = window.open(buildGoogleCalendarUrl(data), "_blank", "noopener");
  if (win) flashButtonLabel(btn, "✓ Opening Calendar");
  else { downloadBlob(icsBlob, filename); flashButtonLabel(btn, "✓ File saved"); } // popup blocked
}

// Months until the kid reaches the age the adult was at release, or null when that has
// already happened (the kid is at or past that age, so a reminder makes no sense).

export function reminderDiffMonths(adultAgeMonths) {
  if (adultAgeMonths === null || adultAgeMonths === undefined || state.kidAgeMonthsNow === null) return null;
  const diff = adultAgeMonths - state.kidAgeMonthsNow;
  return diff > 1 ? diff : null;
}

export function initShare() {
  // "Share Same Age Movies" in Settings: native share sheet, or copy the link where that isn't available.

  if (shareAppBtn) {
    shareAppBtn.addEventListener("click", () => {
      if (navigator.share) {
        navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: SHARE_URL }).catch(() => { /* cancelled */ });
        return;
      }
      copyText(`${SHARE_TEXT} ${SHARE_URL}`).then((ok) => {
        if (ok) flashButtonLabel(shareAppBtn, "✓ Link copied");
        else window.prompt("Copy this link to share:", SHARE_URL);
      });
    });
  }
}
