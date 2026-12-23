// Small shared helpers with no app dependencies.

export function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = String(str);
  // textContent->innerHTML leaves quotes alone, so a title like
  // "Crocodile" Dundee would break out of alt="..." / title="..." attributes.
  return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Like escapeHtml but also safe to drop inside a double-quoted HTML
// attribute (e.g. value="..."), since escapeHtml alone leaves literal
// quote characters untouched.

export function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, "&quot;");
}

// Yield to the browser so a tap/click can paint (e.g. a chip toggling)
// before heavier follow-up work like re-rendering the feed runs. This keeps
// Interaction to Next Paint low; scheduler.yield() is the modern API, with
// a macrotask fallback for browsers that don't have it yet.
export function yieldToMain() {
  if (window.scheduler && typeof window.scheduler.yield === "function") {
    return window.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// Run non-urgent work (cache writes, bookkeeping) when the main thread is
// idle, with a timeout so it still happens on a busy page.
export function scheduleIdleWork(fn, timeout = 2000) {
  if (typeof window.requestIdleCallback === "function") {
    return window.requestIdleCallback(fn, { timeout });
  }
  return setTimeout(fn, 0);
}
