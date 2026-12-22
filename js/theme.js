// Dark / light theme toggle. The blocking inline script in index.html
// applies the stored theme before first paint; this syncs the toggle UI.

// ---- Dark / light theme toggle ----

const THEME_STORAGE_KEY = "same-age-movies-theme";

const themeToggleBtn = document.getElementById("theme-toggle-btn");

function getCurrentTheme() {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

function updateThemeToggleLabel(theme) {
  if (!themeToggleBtn) return;
  const nextLabel = theme === "light" ? "Switch to dark mode" : "Switch to light mode";
  themeToggleBtn.setAttribute("aria-label", nextLabel);
  themeToggleBtn.setAttribute("title", nextLabel);
  themeToggleBtn.setAttribute("aria-pressed", theme === "light" ? "true" : "false");
  const modeLabel = document.getElementById("theme-mode-label");
  if (modeLabel) modeLabel.textContent = theme === "light" ? "Light mode" : "Dark mode";
}

function setTheme(theme, persist) {
  document.documentElement.setAttribute("data-theme", theme);
  updateThemeToggleLabel(theme);
  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (e) { /* storage unavailable */ }
  }
}

export function initTheme() {
  // Sync label with whatever the blocking head script already applied.

  updateThemeToggleLabel(getCurrentTheme());

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      const next = getCurrentTheme() === "light" ? "dark" : "light";
      setTheme(next, true);
    });
  }

  // If the user has never explicitly chosen a theme, keep following the OS setting live.

  if (window.matchMedia) {
    const colorSchemeQuery = window.matchMedia("(prefers-color-scheme: light)");
    const handleSchemeChange = (e) => {
      let hasStoredPreference = false;
      try { hasStoredPreference = localStorage.getItem(THEME_STORAGE_KEY) !== null; } catch (err) { /* storage unavailable */ }
      if (!hasStoredPreference) setTheme(e.matches ? "light" : "dark", false);
    };
    if (colorSchemeQuery.addEventListener) colorSchemeQuery.addEventListener("change", handleSchemeChange);
  }
}
