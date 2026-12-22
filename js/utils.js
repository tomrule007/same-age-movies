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
