/**
 * run-tests.mjs - backend test-suite (no test framework needed):  npm test
 * Drives the real request handler against an in-memory store and checks
 * pricing, validation, auth, CSRF, lockout, uploads and stats.
 */
import assert from "node:assert/strict";
import { createHandler } from "../server/handler.mjs";
import { createMockStore } from "../tools/mock-store.mjs";
import { createRedisStore } from "../server/store-upstash.mjs";
import { FakeRedis } from "../tools/fake-redis.mjs";

process.env.ADMIN_PASSWORD = "correct-horse-1234";
process.env.ADMIN_SECRET = "x".repeat(32);

// `npm test` runs the suite twice: against the in-memory store, then against the
// Redis store implementation (with a fake Redis client) that production on Vercel uses.
const useRedis = process.argv.includes("--redis");
const store = useRedis ? createRedisStore(new FakeRedis()) : createMockStore();
const handler = createHandler(() => store);
const BASE = "https://shop.test";
let cookie = "";
let ipCounter = 0;

async function call(method, path, { body, raw, headers = {}, auth = true, ip } = {}) {
  const h = { "x-requested-with": "rahma", origin: BASE, ...headers };
  if (auth && cookie) h.cookie = cookie;
  if (body !== undefined) h["content-type"] = "application/json";
  const payload = method === "GET" ? undefined : raw ?? (body !== undefined ? JSON.stringify(body) : undefined);
  const req = new Request(BASE + path, { method, headers: h, body: payload });
  const res = await handler(req, { ip: ip || `10.0.0.${++ipCounter}` });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, res };
}

let passed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log("  ok  -", name);
  } catch (e) {
    console.error("  FAIL -", name, "\n       ", e.message);
    process.exitCode = 1;
  }
};

console.log(`backend tests (${useRedis ? "redis store" : "memory store"})`);

await test("GET /menu returns default menu + settings", async () => {
  const r = await call("GET", "/api/menu");
  assert.equal(r.status, 200);
  assert.ok(r.data.menu.products.length >= 10);
  assert.equal(r.data.settings.shopName, "مشويات الرحمة");
});

await test("order is re-priced on the server (kofta dani half kilo x2 + delivery)", async () => {
  const r = await call("POST", "/api/order", { body: { items: [{ pid: "kofta", vid: "v5", qty: 2 }], type: "delivery", pay: "cash" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.subtotal, 820); // dani half kilo = 410
  assert.equal(r.data.delivery, 25);
  assert.equal(r.data.total, 845);
  assert.match(r.data.ref, /^\d{4}$/);
});

await test("weight product: 1.75 kg raw kofta kandouz", async () => {
  const r = await call("POST", "/api/order", { body: { items: [{ pid: "raw-kofta", vid: "v1", qty: 1.75 }], type: "pickup", pay: "wallet" } });
  assert.equal(r.status, 200);
  assert.equal(r.data.subtotal, 735); // 420 * 1.75
  assert.equal(r.data.delivery, 0);
});

await test("client-sent prices are ignored", async () => {
  const r = await call("POST", "/api/order", { body: { items: [{ pid: "salad", vid: "v1", qty: 1, price: 1, unit: 1, total: 1 }], type: "pickup" } });
  assert.equal(r.data.total, 15);
});

await test("rejects bad input (unknown product, bad qty, bad weight, empty cart)", async () => {
  const bad = [
    { items: [{ pid: "nope", vid: "v1", qty: 1 }] },
    { items: [{ pid: "salad", vid: "v1", qty: 0 }] },
    { items: [{ pid: "salad", vid: "v1", qty: 1.5 }] },
    { items: [{ pid: "raw-kofta", vid: "v1", qty: 0.3 }] },
    { items: [{ pid: "salad", vid: "v1", qty: 999 }] },
    { items: [] },
    { items: "x" },
  ];
  for (const b of bad) assert.equal((await call("POST", "/api/order", { body: b })).status, 400, JSON.stringify(b));
});

await test("oversized body is refused (413)", async () => {
  const r = await call("POST", "/api/order", { raw: JSON.stringify({ items: [], pad: "a".repeat(30000) }), headers: { "content-type": "application/json" } });
  assert.equal(r.status, 413);
});

await test("CSRF: wrong origin and missing header are refused", async () => {
  assert.equal((await call("POST", "/api/order", { body: { items: [] }, headers: { origin: "https://evil.test" } })).status, 403);
  const req = new Request(BASE + "/api/order", { method: "POST", body: "{}" });
  assert.equal((await handler(req, { ip: "9.9.9.9" })).status, 403);
});

await test("track is idempotent per visitor per day", async () => {
  const cid = "a".repeat(32);
  for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/track", { body: { cid } })).status, 200);
  assert.equal((await call("POST", "/api/track", { body: { cid: "<script>" } })).status, 400);
  await call("POST", "/api/track", { body: { cid: "b".repeat(32) } });
});

await test("admin routes need a session", async () => {
  for (const [m, p] of [["GET", "/api/admin/me"], ["GET", "/api/admin/stats"], ["PUT", "/api/admin/config"], ["POST", "/api/admin/image"], ["POST", "/api/admin/reset-stats"]]) {
    assert.equal((await call(m, p, { auth: false, body: {} })).status, 401, p);
  }
  assert.equal((await call("GET", "/api/admin/stats", { headers: { cookie: "rahma_admin=1.abcdabcdabcdabcd.zzz" }, auth: false })).status, 401);
});

await test("login: wrong password -> 401, right password -> cookie flags", async () => {
  assert.equal((await call("POST", "/api/admin/login", { body: { password: "wrong" } })).status, 401);
  const r = await call("POST", "/api/admin/login", { body: { password: process.env.ADMIN_PASSWORD } });
  assert.equal(r.status, 200);
  const sc = r.res.headers.get("set-cookie");
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /Secure/);
  assert.match(sc, /SameSite=Strict/);
  cookie = sc.split(";")[0];
});

await test("brute force lockout after 5 wrong passwords from one IP", async () => {
  const ip = "66.66.66.66";
  for (let i = 0; i < 5; i++) await call("POST", "/api/admin/login", { body: { password: "bad" + i }, ip, auth: false });
  const r = await call("POST", "/api/admin/login", { body: { password: process.env.ADMIN_PASSWORD }, ip, auth: false });
  assert.equal(r.status, 429); // even the right password is refused while locked
});

let cfg;
await test("admin can load config", async () => {
  const r = await call("GET", "/api/admin/me");
  assert.equal(r.status, 200);
  cfg = r.data;
});

await test("admin edits a price + phone number; new price is used by orders", async () => {
  const menu = structuredClone(cfg.menu);
  menu.products.find((p) => p.id === "salad").variants[0].price = 20;
  const settings = structuredClone(cfg.settings);
  settings.whatsapp = [{ label: "كاشير", number: "01012345678" }, { label: "فرع 2", number: "+20 111 222 3334" }];
  const r = await call("PUT", "/api/admin/config", { body: { menu, settings, base: cfg.updatedAt } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.settings.whatsapp[0].number, "201012345678");
  assert.equal(r.data.settings.whatsapp[1].number, "201112223334");
  cfg = r.data;
  const o = await call("POST", "/api/order", { body: { items: [{ pid: "salad", vid: "v1", qty: 1 }], type: "pickup" } });
  assert.equal(o.data.total, 20);
});

await test("stale save is refused (409) and bad data is refused (400)", async () => {
  const stale = await call("PUT", "/api/admin/config", { body: { menu: cfg.menu, settings: cfg.settings, base: 1 } });
  assert.equal(stale.status, 409);
  const m = structuredClone(cfg.menu);
  m.products[0].variants[0].price = -5;
  assert.equal((await call("PUT", "/api/admin/config", { body: { menu: m, settings: cfg.settings, base: cfg.updatedAt } })).status, 400);
  const m2 = structuredClone(cfg.menu);
  m2.products[0].name = "<img src=x onerror=alert(1)>";
  const ok = await call("PUT", "/api/admin/config", { body: { menu: m2, settings: cfg.settings, base: cfg.updatedAt } });
  assert.equal(ok.status, 200);
  assert.ok(!/[<>]/.test(ok.data.menu.products[0].name), "angle brackets must be stripped");
  cfg = ok.data;
  const m3 = structuredClone(cfg.menu);
  m3.products[0].img = "https://evil.test/x.png";
  const ok3 = await call("PUT", "/api/admin/config", { body: { menu: m3, settings: cfg.settings, base: cfg.updatedAt } });
  assert.equal(ok3.data.menu.products[0].img, "/img/placeholder.svg", "external image URLs must be rejected");
  cfg = ok3.data;
});

await test("closed shop refuses orders", async () => {
  const settings = { ...cfg.settings, isOpen: false };
  const r = await call("PUT", "/api/admin/config", { body: { menu: cfg.menu, settings, base: cfg.updatedAt } });
  assert.equal(r.status, 200);
  assert.equal((await call("POST", "/api/order", { body: { items: [{ pid: "salad", vid: "v1", qty: 1 }] } })).status, 403);
  const r2 = await call("PUT", "/api/admin/config", { body: { menu: cfg.menu, settings: { ...settings, isOpen: true }, base: r.data.updatedAt } });
  cfg = r2.data;
});

await test("image upload: rejects non-images, accepts PNG, serves it with safe headers", async () => {
  const bad = await call("POST", "/api/admin/image", { raw: new TextEncoder().encode("<svg onload=alert(1)>"), headers: { "content-type": "image/png" } });
  assert.equal(bad.status, 400);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const up = await call("POST", "/api/admin/image", { raw: png, headers: { "content-type": "image/png" } });
  assert.equal(up.status, 200);
  const got = await call("GET", up.data.url, { auth: false });
  assert.equal(got.status, 200);
  assert.equal(got.res.headers.get("content-type"), "image/png");
  assert.equal(got.res.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await call("GET", "/api/img/../../config", { auth: false })).status, 404);
});

await test("stats: visitors + orders aggregated, no personal data stored", async () => {
  const r = await call("GET", "/api/admin/stats");
  assert.equal(r.status, 200);
  assert.equal(r.data.visitors.unique, 2);
  assert.ok(r.data.orders.length >= 3);
  const json = JSON.stringify(r.data.orders);
  assert.ok(!/phone|address|name":"أحمد|lat|lng/.test(json.replace(/"n":"[^"]*"/g, "")), "orders must hold no customer data");
  for (const o of r.data.orders) assert.ok(o.total > 0 && Array.isArray(o.items));
});

await test("reset-stats needs explicit confirmation", async () => {
  assert.equal((await call("POST", "/api/admin/reset-stats", { body: {} })).status, 400);
  assert.equal((await call("POST", "/api/admin/reset-stats", { body: { confirm: "RESET" } })).status, 200);
  const r = await call("GET", "/api/admin/stats");
  assert.equal(r.data.orders.length, 0);
  assert.equal(r.data.visitors.unique, 0);
});

await test("logout clears the cookie", async () => {
  const r = await call("POST", "/api/admin/logout");
  assert.match(r.res.headers.get("set-cookie"), /Max-Age=0/);
});

console.log(`\n${passed} passed${process.exitCode ? ", SOME FAILED" : ", 0 failed"}`);
