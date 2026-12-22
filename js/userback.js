// Userback feedback widget (third-party; kept separate from the app
// modules so a feedback-widget failure can't affect the app).
// Userback feedback widget. Userback adds its own floating feedback button, which
// is the only feedback entry point. It stays hidden for the first two minutes so
// it doesn't distract new visitors, then appears.
//
// Readiness: Userback's documented `on_load` hook is the primary signal; a short
// poll after the script loads is a backup in case the hook is overwritten.
window.Userback = window.Userback || {};
Userback.access_token = "A-ITMJ9uqaecvrIqkdgoYCFdyvC";
(function(d) {
  var LAUNCHER_DELAY_MS = 2 * 60 * 1000; // 2 minutes
  var handled = false;
  var pollTimer = null;

  function widgetReady() {
    return !!(window.Userback && typeof window.Userback.hideLauncher === "function");
  }

  function delayFloatingLauncher() {
    if (handled) return;
    handled = true;
    clearInterval(pollTimer);
    try {
      window.Userback.hideLauncher();
    } catch (e) { return; }
    setTimeout(function () {
      try {
        if (typeof window.Userback.showLauncher === "function") window.Userback.showLauncher();
      } catch (e) { /* ignore */ }
      // The launcher paints a moment after showLauncher(); re-place it a few times.
      [0, 150, 600, 1500].forEach(function (ms) { setTimeout(placeLauncher, ms); });
    }, LAUNCHER_DELAY_MS);
  }

  // Userback docks its tab near the vertical middle of the right edge (right over
  // the detail sheet's "Remind me" and Share buttons). Shift it down to 84% of
  // viewport height while keeping at least 76px clear of the bottom edge so it
  // never collides with the scroll-return button.
  var LAUNCHER_CENTER_Y = 0.84;
  var placingLauncher = false;
  function placeLauncher() {
    if (placingLauncher) return;
    var btn = d.querySelector(".userback-button, [class*='userback-button']");
    if (!btn) return;
    var box = d.querySelector(".userback-button-container") || btn;
    placingLauncher = true;
    try {
      box.style.removeProperty("translate");
      var r = btn.getBoundingClientRect();
      if (!r.height) return; // still hidden
      var vh = window.innerHeight || d.documentElement.clientHeight;
      var maxCenterY = vh - 76 - r.height / 2;
      var targetCenterY = Math.min(vh * LAUNCHER_CENTER_Y, maxCenterY);
      var delta = Math.round(targetCenterY - (r.top + r.height / 2));
      if (delta) box.style.setProperty("translate", "0 " + delta + "px", "important");
    } finally {
      placingLauncher = false;
    }
  }
  if (window.MutationObserver && d.body) {
    new MutationObserver(function () { placeLauncher(); }).observe(d.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"]
    });
  }
  window.addEventListener("resize", placeLauncher);
  window.addEventListener("orientationchange", function () { setTimeout(placeLauncher, 300); });

  Userback.on_load = delayFloatingLauncher;

  var s = d.createElement('script');
  s.async = true;
  s.src = 'https://static.userback.io/widget/v1.js';
  s.onerror = function () {
    if (window.console) console.warn("Feedback widget could not load (blocked by a content blocker, offline, or a domain not added in Userback).");
  };
  s.onload = function () {
    if (widgetReady()) { delayFloatingLauncher(); return; }
    var tries = 0;
    pollTimer = setInterval(function () {
      tries++;
      if (widgetReady()) delayFloatingLauncher();
      else if (tries >= 120) clearInterval(pollTimer); // give up after ~30s
    }, 250);
  };
  (d.head || d.body).appendChild(s);
})(document);
