// Minimal static server for the Expo web export (Azure App Service).
// Serves files from this directory; unknown paths fall back to index.html
// (single-page-app routing). Port comes from Azure's PORT env var.
import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const port = Number(process.env.PORT || 8080);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  let path = normalize(join(root, url));
  if (!path.startsWith(root)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!existsSync(path) || statSync(path).isDirectory()) path = join(root, "index.html");
  // The Apple App Site Association file has no extension but must be
  // served as JSON, or iOS ignores it (passkeys / associated domains).
  const contentType =
    path.endsWith("apple-app-site-association")
      ? "application/json; charset=utf-8"
      : TYPES[extname(path)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType });
  createReadStream(path).pipe(res);
});

server.listen(port, () => console.log(`Listening on ${port}`));
