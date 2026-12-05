// Post-export step for the PWA: Expo 58's web export copies public/*
// into dist/ (so manifest.json + icons land there) and injects the
// favicon link, theme-color and description from app.json web config —
// but it does NOT link the web app manifest or the iOS home-screen
// icon in index.html, and without those links browsers never discover
// them. This script adds the manifest + apple-touch-icon links.
//
// Run via `npm run export:web` (expo export --platform web && this).
// Node built-ins only, no new deps. Idempotent: re-running skips when
// the manifest link is already present. Fails loudly if dist/index.html
// is missing so a broken export is never packaged silently.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const indexPath = join(appRoot, "dist", "index.html");

const PWA_HEAD = [
  '    <link rel="manifest" href="/manifest.json" />',
  '    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
].join("\n");

let html;
try {
  html = readFileSync(indexPath, "utf8");
} catch {
  console.error(`inject-pwa-links: ${indexPath} not found — run expo export first.`);
  process.exit(1);
}

if (html.includes('rel="manifest"')) {
  console.log("inject-pwa-links: manifest link already present, nothing to do.");
  process.exit(0);
}
if (!html.includes("</head>")) {
  console.error("inject-pwa-links: no </head> in dist/index.html, cannot inject.");
  process.exit(1);
}

writeFileSync(indexPath, html.replace("</head>", `${PWA_HEAD}\n  </head>`), "utf8");
console.log("inject-pwa-links: added manifest + apple-touch-icon to dist/index.html.");
