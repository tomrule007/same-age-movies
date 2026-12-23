#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = process.cwd();
const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

// 1. Required public files
const requiredFiles = [
  "index.html",
  "robots.txt",
  "sitemap.xml",
  "og-image.png",
  "apple-touch-icon.png",
  "manifest.webmanifest",
  "icon.svg",
];
for (const file of requiredFiles) {
  check(existsSync(path.join(root, file)), `Missing required file: ${file}`);
}

// 2. Validate index.html inline scripts and local references
const indexPath = path.join(root, "index.html");
if (existsSync(indexPath)) {
  const html = readFileSync(indexPath, "utf8");
  check(/<!DOCTYPE html>/i.test(html), "index.html is missing <!DOCTYPE html>");
  check(/<title>[^<]+<\/title>/i.test(html), "index.html is missing <title>");
  check(/<meta\s+name=["']viewport["']/i.test(html), "index.html is missing viewport meta tag");

  const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let inlineIndex = 0;
  while ((match = scriptRegex.exec(html)) !== null) {
    inlineIndex++;
    const attrs = match[1] || "";
    const body = match[2] || "";
    const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
    const typeMatch = attrs.match(/\btype=["']([^"']+)["']/i);
    const scriptType = typeMatch ? typeMatch[1].toLowerCase() : "text/javascript";

    if (srcMatch) {
      const src = srcMatch[1];
      if (!/^https?:\/\//i.test(src) && !src.startsWith("//")) {
        const cleanSrc = src.split("?")[0].split("#")[0].replace(/^\.\//, "");
        const resolved = path.join(root, cleanSrc);
        check(existsSync(resolved), `Local script not found: ${src}`);
        // Root-relative local asset URLs break when served from /dev/.
        check(
          !src.startsWith("/"),
          `Script src "${src}" is root-relative; use a relative path (e.g. "./${src.slice(1)}") so /dev/ works.`
        );
      }
      continue;
    }

    if (!body.trim()) continue;

    if (scriptType === "application/ld+json") {
      try {
        JSON.parse(body);
      } catch (err) {
        errors.push(`Invalid JSON-LD in inline <script> #${inlineIndex}: ${err.message}`);
      }
    } else if (scriptType === "module") {
      try {
        execFileSync(process.execPath, ["--check", "--input-type=module"], {
          input: body,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (err) {
        errors.push(`Syntax error in inline module <script> #${inlineIndex}: ${err.stderr?.toString() || err.message}`);
      }
    } else {
      try {
        new vm.Script(body, { filename: `index.html#script-${inlineIndex}` });
      } catch (err) {
        errors.push(`Syntax error in inline <script> #${inlineIndex}: ${err.message}`);
      }
    }
  }
}

// 4. Syntax-check any future ES module files under js/ or src/
function walkJs(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkJs(full));
    else if (/\.(mjs|js)$/.test(entry.name)) results.push(full);
  }
  return results;
}

for (const jsDir of ["js", "src"]) {
  for (const file of walkJs(path.join(root, jsDir))) {
    try {
      execFileSync(process.execPath, ["--check", file], { stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      errors.push(`Syntax error in ${path.relative(root, file)}: ${err.stderr?.toString() || err.message}`);
    }
  }
}

// 4b. Manifest parses; modulepreload list stays in sync with js/ modules
const manifestPath = path.join(root, "manifest.webmanifest");
if (existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    check(!!manifest.name && !!manifest.start_url, "manifest.webmanifest is missing name/start_url");
    for (const icon of manifest.icons || []) {
      const iconPath = path.join(root, String(icon.src || "").replace(/^\.\//, ""));
      check(existsSync(iconPath), `Manifest icon not found: ${icon.src}`);
    }
  } catch (err) {
    errors.push(`Invalid manifest.webmanifest: ${err.message}`);
  }
}
if (existsSync(indexPath)) {
  const html = readFileSync(indexPath, "utf8");
  const preloaded = [...html.matchAll(/rel="modulepreload" href="\.\/js\/([^"]+)"/g)].map((m) => m[1]);
  const jsDir = path.join(root, "js");
  const modules = existsSync(jsDir)
    ? readdirSync(jsDir).filter((f) => f.endsWith(".js") && f !== "userback.js")
    : [];
  for (const mod of modules) {
    check(preloaded.includes(mod), `index.html is missing <link rel="modulepreload"> for js/${mod}`);
  }
  for (const mod of preloaded) {
    check(existsSync(path.join(jsDir, mod)), `modulepreload points at missing js/${mod}`);
  }
}

// 5. Verify staging script produces clean prod and dev artifacts without leaking tooling
const tmpStage = path.join(root, ".cache", "validate-stage");
try {
  rmSync(tmpStage, { recursive: true, force: true });
  execFileSync(process.execPath, [path.join(root, "scripts", "stage-site.mjs"), root, tmpStage], {
    stdio: "pipe",
  });
  execFileSync(
    process.execPath,
    [path.join(root, "scripts", "stage-site.mjs"), root, path.join(tmpStage, "dev"), "--dev"],
    { stdio: "pipe" }
  );

  check(existsSync(path.join(tmpStage, "index.html")), "Staged prod site missing index.html");
  check(existsSync(path.join(tmpStage, "manifest.webmanifest")), "Staged prod site missing manifest.webmanifest");
  check(!existsSync(path.join(tmpStage, "package.json")), "Staged prod site leaked package.json");
  check(!existsSync(path.join(tmpStage, "tests")), "Staged prod site leaked tests/");
  check(!existsSync(path.join(tmpStage, ".github")), "Staged prod site leaked .github/");

  // Cache-busting: staged CSS/JS references carry a shared ?v=<hash>, and
  // staged module imports are versioned to match (see stage-site.mjs).
  const prodIndex = readFileSync(path.join(tmpStage, "index.html"), "utf8");
  const versionMatch = prodIndex.match(/\.\/css\/styles\.css\?v=([0-9a-f]{10})"/);
  check(versionMatch, "Staged index.html stylesheet link is missing ?v=<hash> cache-busting");
  if (versionMatch) {
    const version = versionMatch[1];
    check(
      prodIndex.includes(`./js/main.js?v=${version}"`),
      "Staged index.html main.js reference does not carry the asset version"
    );
    check(
      !/(?:href|src)="\.\/(?:css|js)\/[^"?]+\.(?:css|js)"/.test(prodIndex),
      "Staged index.html still has unversioned CSS/JS references"
    );
    const stagedMain = readFileSync(path.join(tmpStage, "js", "main.js"), "utf8");
    check(
      stagedMain.includes(`from "./state.js?v=${version}"`),
      "Staged js/main.js imports are not versioned to match index.html"
    );
  }

  const devIndex = readFileSync(path.join(tmpStage, "dev", "index.html"), "utf8");
  check(
    /\.\/css\/styles\.css\?v=[0-9a-f]{10}"/.test(devIndex),
    "Staged /dev/index.html stylesheet link is missing ?v=<hash> cache-busting"
  );
  check(
    /<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']/i.test(devIndex),
    "Staged /dev/index.html is missing noindex, nofollow meta tag"
  );
  const prodRobots = readFileSync(path.join(tmpStage, "robots.txt"), "utf8");
  check(/^Disallow:\s*\/dev\/?/m.test(prodRobots), "Staged prod robots.txt missing Disallow: /dev/");
} finally {
  rmSync(tmpStage, { recursive: true, force: true });
}

if (errors.length > 0) {
  console.error("Validation failed:");
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log("All site validation checks passed.");
