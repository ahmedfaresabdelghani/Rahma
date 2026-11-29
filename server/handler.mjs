/**
 * handler.mjs - the whole backend, written once and shared by both hosts:
 *   - Vercel : api/[...path].mjs         (store = Upstash Redis, server/store-upstash.mjs)
 *   - Netlify: netlify/functions/api.mjs (store = Netlify Blobs)
 * It only uses the web-standard Request/Response and a tiny key/value "store"
 * interface (get / getWithMetadata / set / setJSON / delete / list / getMany),
 * so it contains no host-specific code.
 *
 * Keys used in the store:
 *   config          {menu, settings, updatedAt}   menu + shop settings
 *   o/<iso>-<rnd>   one record per order (items + totals ONLY - no personal data)
 *   u/<cid>         first-seen marker of a unique visitor (anonymous random id)
 *   v/<day>/<cid>   "this visitor came on this day" marker (idempotent)
 *   img/<id>        product images uploaded from the admin panel
 *   lock/<ipHash>   failed-login counter for brute-force lockout
 *
 * Public routes
 *   GET  /api/menu            menu + public settings
 *   POST /api/order           re-prices the cart on the server, records stats
 *   POST /api/track           anonymous visit counter
 *   GET  /api/img/:id         uploaded product image
 * Admin routes (cookie session)
 *   POST /api/admin/login | /logout      GET /api/admin/me
 *   GET  /api/admin/stats                PUT /api/admin/config
 *   POST /api/admin/image                POST /api/admin/reset-stats
 *
 * Customer name / phone / address / location are NEVER sent to this server.
 * They go only into the WhatsApp message the customer sends from their phone.
 */
import crypto from "node:crypto";
import { DEFAULT_MENU, DEFAULT_SETTINGS } from "./defaults.mjs";
import { ValidationError, sanitizeMenu, sanitizeSettings, priceOrder } from "./logic.mjs";

// ------------------------------------------------------------------ constants
const COOKIE = "rahma_admin";
const SESSION_SECONDS = 8 * 3600; // admin session length
const MAX_PUBLIC_BODY = 20_000; // bytes accepted on public POST routes
const MAX_ADMIN_BODY = 600_000; // bytes accepted on PUT /admin/config
const MAX_IMAGE = 700_000; // bytes per uploaded image (the admin page shrinks photos first)
const MAX_ORDERS_IN_STATS = 3000;
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ------------------------------------------------------------------- helpers
const baseHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...baseHeaders, ...extra } });

const sha256 = (s) => crypto.createHash("sha256").update(s).digest();
const safeEq = (a, b) => {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

/** Client IP as set by the hosting platform (Vercel / Netlify overwrite these headers, clients cannot forge them). */
function clientIp(req, context) {
  const fwd = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return context?.ip || req.headers.get("x-real-ip") || req.headers.get("x-nf-client-connection-ip") || fwd || "unknown";
}

/** Day string YYYY-MM-DD in Cairo time (stats are for an Egyptian shop). */
const cairoDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);

/** Best-effort in-memory rate limiter (per function instance; defence in depth). */
const hits = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  if (arr.length > limit) throw new HttpError(429, "طلبات كتير، استنى شوية وحاول تاني");
}

async function readJson(req, max) {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > max) throw new HttpError(413, "الطلب كبير أوي");
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, "الطلب كبير أوي");
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new HttpError(400, "صيغة الطلب غير صالحة");
  }
}

/** CSRF defence for every state-changing request (in addition to SameSite=Strict). */
function assertSameOrigin(req, url) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (origin) {
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {
      /* fallthrough */
    }
    if (host !== url.host) throw new HttpError(403, "مرفوض");
  }
  if (req.headers.get("x-requested-with") !== "rahma") throw new HttpError(403, "مرفوض");
}

// ------------------------------------------------------------------ admin auth
function sessionSecret() {
  const s = process.env.ADMIN_SECRET;
  if (s && s.length >= 16) return s;
  // Fallback so the app works with only ADMIN_PASSWORD set. Setting ADMIN_SECRET is recommended.
  return sha256("rahma-session::" + (process.env.ADMIN_PASSWORD || "")).toString("hex");
}
const sign = (payload) => crypto.createHmac("sha256", sessionSecret()).update(payload).digest("base64url");

function makeToken() {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = `${exp}.${crypto.randomBytes(8).toString("hex")}`;
  return `${payload}.${sign(payload)}`;
}

function verifyToken(token) {
  if (typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [exp, nonce, sig] = parts;
  if (!/^\d{1,12}$/.test(exp) || !/^[a-f0-9]{16}$/.test(nonce)) return false;
  if (Number(exp) < Date.now() / 1000) return false;
  return safeEq(sig, sign(`${exp}.${nonce}`));
}

function readCookie(req, name) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const isAdmin = (req) => verifyToken(readCookie(req, COOKIE));
function requireAdmin(req) {
  if (!isAdmin(req)) throw new HttpError(401, "لازم تسجل دخول");
}

function sessionCookie(value, maxAge, req, url) {
  const https = url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const secure = https ? "; Secure" : ""; // plain http only happens in local dev
  return `${COOKIE}=${value}; HttpOnly${secure}; SameSite=Strict; Path=/api; Max-Age=${maxAge}`;
}

// -------------------------------------------------------------------- storage
async function loadConfig(s) {
  const c = await s.get("config", { type: "json" });
  if (c && c.menu && c.settings) return c;
  return { menu: DEFAULT_MENU, settings: DEFAULT_SETTINGS, updatedAt: 0 };
}

async function listKeys(s, prefix, cap = 50000) {
  const keys = [];
  for await (const page of s.list({ prefix, paginate: true })) {
    for (const b of page.blobs) {
      keys.push(b.key);
      if (keys.length >= cap) return keys;
    }
  }
  return keys;
}

const isImage = (buf) => {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return null;
};

// -------------------------------------------------------------------- handler
export function createHandler(getStoreFn) {
  return async function handler(req, context) {
    const url = new URL(req.url);
    // On Vercel, vercel.json rewrites /api/<x> to /api/index?__p=<x>; elsewhere the real path is used.
    const rewritten = url.searchParams.get("__p");
    const path = (rewritten !== null ? rewritten : url.pathname.replace(/^\/api\/?/, "")).replace(/^\/+|\/+$/g, "");
    const method = req.method.toUpperCase();
    const ip = clientIp(req, context);

    try {
      const s = getStoreFn();
      assertSameOrigin(req, url);

      // ---------------------------------------------------------- public
      if (method === "GET" && path === "menu") {
        const c = await loadConfig(s);
        return json({ menu: c.menu, settings: c.settings, v: c.updatedAt });
      }

      if (method === "GET" && path.startsWith("img/")) {
        const id = path.slice(4);
        if (!/^[a-f0-9]{16}$/.test(id)) throw new HttpError(404, "مش موجود");
        const r = await s.getWithMetadata(`img/${id}`, { type: "arrayBuffer" });
        if (!r) throw new HttpError(404, "مش موجود");
        return new Response(r.data, {
          headers: {
            "content-type": r.metadata?.contentType || "image/jpeg",
            "cache-control": "public, max-age=31536000, immutable", // id changes on every upload
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'",
          },
        });
      }

      if (method === "POST" && path === "track") {
        rateLimit(`track:${ip}`, 60, 10 * 60_000);
        const body = await readJson(req, MAX_PUBLIC_BODY);
        if (!/^[a-f0-9]{16,32}$/.test(body?.cid ?? "")) throw new ValidationError("cid");
        const day = cairoDay();
        if (!(await s.get(`u/${body.cid}`))) await s.set(`u/${body.cid}`, day);
        await s.set(`v/${day}/${body.cid}`, "1");
        return json({ ok: true });
      }

      if (method === "POST" && path === "order") {
        rateLimit(`order:${ip}`, 20, 10 * 60_000);
        const body = await readJson(req, MAX_PUBLIC_BODY);
        const { menu, settings } = await loadConfig(s);
        if (!settings.isOpen) throw new HttpError(403, settings.closedMessage || "المحل مقفول دلوقتي");

        const priced = priceOrder(menu, settings, body);
        const ref = String(crypto.randomInt(1000, 10000));
        const now = new Date().toISOString();
        await s.setJSON(`o/${now}-${crypto.randomBytes(3).toString("hex")}`, {
          t: now,
          ref,
          type: priced.type,
          pay: priced.pay,
          subtotal: priced.subtotal,
          delivery: priced.delivery,
          total: priced.total,
          items: priced.lines.map((l) => ({ p: l.pid, n: l.name, v: l.variant, k: l.kind, q: l.qty, l: l.line })),
        });
        return json({ ref, ...priced });
      }

      // ----------------------------------------------------------- admin
      if (path === "admin/login" && method === "POST") {
        const password = process.env.ADMIN_PASSWORD;
        if (!password || password.length < 8) throw new HttpError(503, "كلمة سر الأدمن لسه متضبطتش على السيرفر");

        const lockKey = `lock/${sha256(ip).toString("hex").slice(0, 32)}`;
        const lock = (await s.get(lockKey, { type: "json" })) || { n: 0, until: 0 };
        if (lock.until > Date.now()) throw new HttpError(429, "محاولات كتير غلط. جرّب تاني بعد شوية");

        const body = await readJson(req, MAX_PUBLIC_BODY);
        const ok = typeof body?.password === "string" && crypto.timingSafeEqual(sha256(body.password), sha256(password));
        if (!ok) {
          const n = lock.n + 1;
          await s.setJSON(lockKey, { n: n >= LOGIN_MAX_FAILS ? 0 : n, until: n >= LOGIN_MAX_FAILS ? Date.now() + LOGIN_LOCK_MS : 0 });
          await new Promise((r) => setTimeout(r, 400)); // slow down guessing
          throw new HttpError(401, "كلمة السر غلط");
        }
        await s.delete(lockKey);
        return json({ ok: true }, 200, { "set-cookie": sessionCookie(makeToken(), SESSION_SECONDS, req, url) });
      }

      if (path === "admin/logout" && method === "POST") {
        return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0, req, url) });
      }

      if (path.startsWith("admin/")) requireAdmin(req);

      if (path === "admin/me" && method === "GET") {
        const c = await loadConfig(s);
        return json({ ok: true, menu: c.menu, settings: c.settings, updatedAt: c.updatedAt });
      }

      if (path === "admin/config" && method === "PUT") {
        const body = await readJson(req, MAX_ADMIN_BODY);
        const current = await loadConfig(s);
        // optimistic lock: refuse to overwrite a newer version made from another device
        if (Number(body.base) !== current.updatedAt) throw new HttpError(409, "المنيو اتعدل من جهاز تاني. حدّث الصفحة وجرّب تاني");
        const menu = sanitizeMenu(body.menu);
        const settings = sanitizeSettings(body.settings);
        const next = { menu, settings, updatedAt: Date.now() };
        await s.setJSON("config", next);
        return json({ ok: true, ...next });
      }

      if (path === "admin/image" && method === "POST") {
        const buf = await req.arrayBuffer();
        if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE) throw new ValidationError("حجم الصورة غير مناسب (أقصى حاجة 700 كيلوبايت)");
        const type = isImage(buf);
        if (!type) throw new ValidationError("الملف مش صورة صالحة (JPG / PNG / WEBP)");
        const id = crypto.randomBytes(8).toString("hex");
        await s.set(`img/${id}`, buf, { metadata: { contentType: type } });
        return json({ ok: true, url: `/api/img/${id}` });
      }

      if (path === "admin/stats" && method === "GET") {
        const uKeys = await listKeys(s, "u/");
        const vKeys = await listKeys(s, "v/");
        const byDay = {};
        for (const k of vKeys) {
          const day = k.slice(2, 12); // v/YYYY-MM-DD/<cid>
          byDay[day] = (byDay[day] || 0) + 1;
        }
        const oKeys = (await listKeys(s, "o/")).sort();
        const take = oKeys.slice(-MAX_ORDERS_IN_STATS);
        const orders = [];
        for (let i = 0; i < take.length; i += 40) {
          const keys40 = take.slice(i, i + 40);
          const chunk = s.getMany ? await s.getMany(keys40) : await Promise.all(keys40.map((k) => s.get(k, { type: "json" })));
          for (const o of chunk) if (o) orders.push(o);
        }
        return json({
          visitors: { unique: uKeys.length, byDay },
          orders,
          ordersTotal: oKeys.length,
          truncated: oKeys.length > MAX_ORDERS_IN_STATS,
        });
      }

      if (path === "admin/reset-stats" && method === "POST") {
        const body = await readJson(req, MAX_PUBLIC_BODY);
        if (body?.confirm !== "RESET") throw new ValidationError("التأكيد ناقص");
        for (const prefix of ["o/", "u/", "v/"]) {
          const keys = await listKeys(s, prefix);
          for (let i = 0; i < keys.length; i += 40) await Promise.all(keys.slice(i, i + 40).map((k) => s.delete(k)));
        }
        return json({ ok: true });
      }

      throw new HttpError(404, "مش موجود");
    } catch (e) {
      if (e instanceof ValidationError) return json({ error: e.message }, 400);
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error("api error:", e?.message); // never leak internals to the client
      return json({ error: "حصل خطأ في السيرفر" }, 500);
    }
  };
}

