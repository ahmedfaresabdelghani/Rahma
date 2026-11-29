/**
 * dev-server.mjs - run the whole app locally with ZERO dependencies:
 *
 *     ADMIN_PASSWORD=test-pass-1234 node tools/dev-server.mjs
 *     open http://localhost:8888          (customer app)
 *     open http://localhost:8888/admin    (admin panel)
 *
 * It serves ./public and routes /api/* to the same handler that runs on
 * Netlify, but with an in-memory store (data is lost when you stop it).
 * LOCAL TESTING ONLY - production uses Netlify Blobs.
 */
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHandler } from "../server/handler.mjs";
import { createMockStore } from "./mock-store.mjs";
import fsSync from "node:fs";

// Apply the SAME Content-Security-Policy as production (read from netlify.toml) so CSP
// violations show up during local testing instead of only after deploy.
const CSP = (fsSync.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "netlify.toml"), "utf8").match(/Content-Security-Policy = "(.*)"/) || [])[1];

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const PORT = Number(process.env.PORT || 8888);
const store = createMockStore();
const api = createHandler(() => store);

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json",
};

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname.startsWith("/api/")) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
        const r = await api(request, { ip: req.socket.remoteAddress });
        const headers = {};
        r.headers.forEach((v, k) => (headers[k] = v));
        res.writeHead(r.status, headers);
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      let p = url.pathname === "/" ? "/index.html" : url.pathname === "/admin" ? "/admin.html" : url.pathname;
      const file = path.normalize(path.join(ROOT, p));
      if (!file.startsWith(ROOT)) throw new Error("path traversal blocked");
      const buf = await fs.readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", ...(CSP ? { "content-security-policy": CSP } : {}) });
      res.end(buf);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  })
  .listen(PORT, () => console.log(`dev server: http://localhost:${PORT}  (admin: /admin, password from ADMIN_PASSWORD)`));
