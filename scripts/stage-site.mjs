#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));

const srcDir = path.resolve(positional[0] || ".");
const outDir = path.resolve(positional[1] || "_site");
const isDev = flags.has("--dev");
const keepExistingOut = flags.has("--keep");

// Explicit allowlist so tests, workflows, scripts, and node_modules are never deployed.
const PUBLIC_FILES = [
  "index.html",
  "og-image.png",
  "apple-touch-icon.png",
  "manifest.webmanifest",
  "icon.svg",
  "robots.txt",
  "sitemap.xml",
];

// Optional asset/module directories (included automatically when created during ES6 refactor).
const PUBLIC_DIRS = ["css", "js", "src", "assets", "icons", "images"];

if (!existsSync(path.join(srcDir, "index.html"))) {
  console.error(`Missing index.html in source directory: ${srcDir}`);
  process.exit(1);
}

if (!keepExistingOut) {
  rmSync(outDir, { recursive: true, force: true });
}
mkdirSync(outDir, { recursive: true });

for (const file of PUBLIC_FILES) {
  const from = path.join(srcDir, file);
  if (existsSync(from)) {
    cpSync(from, path.join(outDir, file));
  }
}

for (const dir of PUBLIC_DIRS) {
  const from = path.join(srcDir, dir);
  if (existsSync(from)) {
    cpSync(from, path.join(outDir, dir), { recursive: true });
  }
}

// Cache-busting: CSS/JS are served with a long Cache-Control (4h via the
// CDN in front of GitHub Pages) while index.html gets 10 minutes, so an
// unversioned styles.css can stay stale long after a deploy. Append a
// content hash (?v=...) to every CSS/JS reference in the staged output:
// the stylesheet link, modulepreload/script tags in index.html, and the
// relative import specifiers inside staged JS modules. One shared version
// for all assets (hash of every CSS/JS file) so a change to any module
// also busts the modules that import it. Source files stay unversioned,
// so local dev/E2E serving the repo directly is unaffected.
{
  const assetFiles = [];
  for (const dir of ["css", "js"]) {
    const stagedDir = path.join(outDir, dir);
    if (!existsSync(stagedDir)) continue;
    for (const file of readdirSync(stagedDir).sort()) {
      if (file.endsWith(".css") || file.endsWith(".js")) assetFiles.push(path.join(dir, file));
    }
  }
  if (assetFiles.length > 0) {
    const hash = createHash("sha256");
    for (const file of assetFiles) {
      hash.update(file);
      hash.update(readFileSync(path.join(outDir, file)));
    }
    const version = hash.digest("hex").slice(0, 10);

    const indexPath = path.join(outDir, "index.html");
    let html = readFileSync(indexPath, "utf8");
    html = html.replace(
      /(\b(?:href|src)="\.\/(?:css|js)\/[^"?]+\.(?:css|js))"/g,
      `$1?v=${version}"`
    );
    writeFileSync(indexPath, html, "utf8");

    for (const file of assetFiles.filter((f) => f.endsWith(".js"))) {
      const jsPath = path.join(outDir, file);
      const source = readFileSync(jsPath, "utf8");
      const rewritten = source.replace(
        /(\bfrom\s*["']\.\/[^"']+\.js)(["'])/g,
        `$1?v=${version}$2`
      );
      if (rewritten !== source) writeFileSync(jsPath, rewritten, "utf8");
    }
    console.log(`Asset version: ${version} (${assetFiles.length} CSS/JS files)`);
  }
}

if (isDev) {
  const indexPath = path.join(outDir, "index.html");
  let html = readFileSync(indexPath, "utf8");

  // Ensure search engines never index the /dev/ preview deployment.
  if (/<meta\s+name=["']robots["'][^>]*>/i.test(html)) {
    html = html.replace(
      /<meta\s+name=["']robots["'][^>]*>/i,
      '<meta name="robots" content="noindex, nofollow">'
    );
  } else {
    html = html.replace(
      /<head([^>]*)>/i,
      '<head$1>\n<meta name="robots" content="noindex, nofollow">'
    );
  }

  // Add subtle [DEV] title prefix so tabs are immediately distinguishable.
  html = html.replace(/<title>(?!\[DEV\])/i, "<title>[DEV] ");

  writeFileSync(indexPath, html, "utf8");

  // Remove sitemap.xml from /dev/ so crawlers do not treat it as canonical.
  rmSync(path.join(outDir, "sitemap.xml"), { force: true });
  writeFileSync(
    path.join(outDir, "robots.txt"),
    "User-agent: *\nDisallow: /\n",
    "utf8"
  );
} else {
  // Ensure robots.txt disallows crawling /dev/ in production root.
  const robotsPath = path.join(outDir, "robots.txt");
  if (existsSync(robotsPath)) {
    const robots = readFileSync(robotsPath, "utf8");
    if (!/^Disallow:\s*\/dev\/?/m.test(robots)) {
      const updated = robots.trimEnd() + "\nDisallow: /dev/\n";
      writeFileSync(robotsPath, updated, "utf8");
    }
  }
}

console.log(`Staged ${isDev ? "dev" : "production"} site from ${srcDir} -> ${outDir}`);
