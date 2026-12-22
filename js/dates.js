// Month/year birthday math, date formatting, and the month-year picker.

// ---- Month + year entry ----
// Birthdays are only ever stored and used at month granularity ("YYYY-MM"),
// so nobody has to enter an exact date.

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthIndex(ym) {
  return parseInt(ym.slice(0, 4), 10) * 12 + parseInt(ym.slice(5, 7), 10) - 1;
}

export function nowMonthIndex() {
  const d = new Date();
  return d.getFullYear() * 12 + d.getMonth();
}

export function formatMonthYear(idxOrYm) {
  const idx = typeof idxOrYm === "string" ? monthIndex(idxOrYm) : idxOrYm;
  return `${MONTH_NAMES[idx % 12]} ${Math.floor(idx / 12)}`;
}

export function formatAge(totalMonths) {
  const y = Math.floor(totalMonths / 12);
  const m = totalMonths % 12;
  const parts = [];
  if (y) parts.push(`${y}y`);
  if (m || !y) parts.push(`${m}m`);
  return parts.join(" ");
}

export function wasWere(name) {
  return name === "You" ? "You were" : `${name} was`;
}

// Normalises anything stored from older versions ("YYYY-MM-DD") to "YYYY-MM".

export function normalizeBirthday(value) {
  return /^\d{4}-\d{2}/.test(value || "") ? value.slice(0, 7) : "";
}

export function createMonthYearPicker(root, { yearsBack }) {
  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth() + 1;
  const monthSel = document.createElement("select");
  const yearSel = document.createElement("select");
  monthSel.setAttribute("aria-label", "Month");
  yearSel.setAttribute("aria-label", "Year");
  monthSel.innerHTML = `<option value="">Month</option>` +
    MONTH_NAMES.map((n, i) => `<option value="${String(i + 1).padStart(2, "0")}">${n}</option>`).join("");
  let years = `<option value="">Year</option>`;
  for (let y = thisYear; y >= thisYear - yearsBack; y--) years += `<option value="${y}">${y}</option>`;
  yearSel.innerHTML = years;
  root.append(monthSel, yearSel);

  const listeners = [];
  function refresh() {
    // Months later than this month can't be a birth month in the current year.
    Array.from(monthSel.options).forEach(opt => {
      opt.disabled = !!opt.value && parseInt(yearSel.value, 10) === thisYear && parseInt(opt.value, 10) > thisMonth;
    });
    if (monthSel.selectedOptions[0] && monthSel.selectedOptions[0].disabled) monthSel.value = "";
    monthSel.classList.toggle("is-empty", !monthSel.value);
    yearSel.classList.toggle("is-empty", !yearSel.value);
    listeners.forEach(fn => fn());
  }
  monthSel.addEventListener("change", refresh);
  yearSel.addEventListener("change", refresh);
  refresh();

  return {
    getValue: () => (monthSel.value && yearSel.value ? `${yearSel.value}-${monthSel.value}` : ""),
    clear: () => { monthSel.value = ""; yearSel.value = ""; refresh(); },
    onChange: (fn) => listeners.push(fn)
  };
}

// ---- Wording helpers ----

export function formatReleaseDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || "");
  if (!m) return dateStr || "";
  return `${MONTH_NAMES[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}`;
}

export function spanLabel(abs) {
  if (abs < 24) return `${abs} month${abs === 1 ? "" : "s"}`;
  return `${(abs / 12).toFixed(1).replace(/\.0$/, "")} years`;
}

export function formatRuntime(min) {
  if (!min) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

// ---- Date helpers ----
// Adds whole months, clamping the day so e.g. Jan 31 + 1 month is Feb 28, not Mar 3.

export function addMonths(date, months) {
  const d = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(date.getDate(), lastDay));
  return d;
}

export function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Ages are only known to the month, so a difference of 0 or 1 months is
// indistinguishable from "the same age" and is presented that way.

export function formatDiffMonths(diffMonths) {
  const abs = Math.abs(diffMonths);
  if (abs <= 1) return "About the same age";
  let magnitude;
  if (abs < 24) {
    magnitude = `${abs} months`;
  } else {
    magnitude = `${(abs / 12).toFixed(1).replace(/\.0$/, "")} years`;
  }
  return diffMonths > 0 ? `${magnitude} older` : `${magnitude} younger`;
}

function diffArrow(diffMonths) {
  if (Math.abs(diffMonths) <= 1) return `<span style="color:var(--accent)">●</span>`;
  return diffMonths > 0 ? `<span class="arrow-up">▲</span>` : `<span class="arrow-down">▼</span>`;
}
