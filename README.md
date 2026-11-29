# مشويات الرحمة - Ordering PWA

Customer web app (installable on Android and iPhone) that sends formatted orders to the
cashier's WhatsApp, plus an admin panel (`/admin`) to edit prices, photos, phone numbers
and view statistics.

## 1. Structure

```
public/            static site (served as-is)
  index.html app.js dom.js style.css sw.js manifest.webmanifest   customer app
  admin.html admin.js admin.css                                    admin panel
  img/                                                             logo, icons, product art
api/[...path].mjs  Vercel entry: serves every /api/* route (thin wrapper)
server/
  handler.mjs      the whole backend: routes, auth, validation wiring (host-neutral)
  logic.mjs        pure validation + server-side pricing (unit-testable)
  defaults.mjs     first-run menu (placeholder prices/numbers)
  store-upstash.mjs  storage on Upstash Redis (used on Vercel)
netlify/functions/api.mjs   OPTIONAL Netlify entry (storage = Netlify Blobs)
vercel.json        output folder, /admin rewrite, security headers (CSP, HSTS, ...)
netlify.toml       same headers, only needed if you deploy on Netlify
tools/             make_assets.py (art), dev-server.mjs, mock-store.mjs, fake-redis.mjs
tests/run-tests.mjs  backend tests (npm test)
```

Keep the folder structure exactly as is when uploading to GitHub (Vercel looks for `api/` and `public/`).

## 2. Deploy on Vercel (free Hobby plan)

1. Push this folder to GitHub (so `vercel.json`, `package.json`, `api/`, `server/`, `public/` are at the repo root).
2. Vercel -> Add New -> Project -> import the repo. Leave build settings as they are (vercel.json sets them) and deploy.
3. In the project: **Storage -> Marketplace -> Upstash Redis -> create (free plan)** and connect it to this project.
   This adds the variables `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_*`) automatically.
4. Settings -> Environment Variables, add:
   - `ADMIN_PASSWORD`  : at least 8 characters, ideally 16+ (required)
   - `ADMIN_SECRET`    : 32+ random characters, signs the admin session (recommended)
5. **Redeploy** (Deployments -> ... -> Redeploy) so the new variables are picked up.
6. Open `/admin`, log in, put the real WhatsApp number(s) in *Settings* and real prices in *Products*, press **Save**.
7. Place a few test orders, then Admin -> Stats -> **Clear statistics** before opening to customers.

Vercel's Hobby plan is meant for personal / non-commercial use. A shop that takes real orders is commercial, so check
Vercel's current terms and consider the Pro plan (or Netlify, which this project also supports).

### Netlify (alternative)
Deploy the same repo on Netlify, set `ADMIN_PASSWORD` / `ADMIN_SECRET`. No database setup is needed (Netlify Blobs is built in).

## 3. Local run / tests

```
npm install
npm test                                              # backend tests (memory store + Redis store)
ADMIN_PASSWORD=test-pass-1234 npm run dev             # http://localhost:8888 and /admin
```

## 4. How an order works

1. Customer picks items (meat type, size, or weight in 0.25 kg steps for raw kofta).
2. Customer enters name, phone, address and/or GPS location, payment method.
3. The app POSTs **only product ids, variant ids and quantities** to `/api/order`.
   The server re-prices from the current menu, stores an anonymous record, returns totals.
4. The app opens `wa.me/<cashier number>` with the formatted message. The cashier confirms
   the details with the customer on WhatsApp.

An order counts in the statistics when the customer presses send (before the cashier confirms).

## 5. Security notes (for review)

| Area | Control |
|---|---|
| Prices | Never trusted from the client; recomputed in `logic.mjs priceOrder()` |
| Personal data | Name, phone, address, location are **not sent to the server**; they exist only in the WhatsApp message. Stored order = items + totals only. Visitor id is a random 128-bit value, no IP stored |
| XSS | No `innerHTML` anywhere; UI built with `createElement/textContent`. CSP `script-src 'self'` (no inline script), inputs stripped of `<>` and control chars server side |
| Images | Admin uploads checked by magic bytes (JPG/PNG/WEBP only), max 1.2 MB, served with `nosniff` and `default-src 'none'`. Product image URLs must be local paths |
| Admin auth | Password only on server (env var); constant-time compare; HMAC-signed session token in `HttpOnly; Secure; SameSite=Strict` cookie, 8 h expiry; lockout 15 min after 5 failures per IP |
| CSRF | SameSite=Strict + Origin check + required `X-Requested-With` header on all non-GET |
| Abuse | Body size limits, per-IP rate limits on order/track, order limits (50 qty, 40 lines) |
| Concurrency | Admin save uses a version check (409 if edited from another device) |
| Errors | Internal errors logged server side, generic message to client |
| Headers | HSTS, CSP, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy (vercel.json / netlify.toml) |
| Dependencies | `@upstash/redis` (Vercel) and `@netlify/blobs` (Netlify only, not loaded on Vercel) |
| Secrets | Only in environment variables (`ADMIN_PASSWORD`, `ADMIN_SECRET`, Redis token); none in the code or the browser |

Known limits (be transparent with the security team):
- Rate limiting is per function instance (best effort); the platform's own protection (Vercel / Netlify) is the real
  backstop. The login lockout, however, is stored in Blobs.
- Google Fonts (Tajawal) is the only third-party resource; remove the two `<link>` tags to go fully self-hosted.
- Statistics are anonymous counters; unique visitors are per browser/device.

## 6. Daily use (admin)

- **Price / name / photo**: Products tab, edit, press Save. Customers see it immediately.
- **Item sold out**: untick "available".
- **WhatsApp numbers, wallet, delivery fee, open/closed**: Settings tab.
- **Statistics**: visitors, orders, revenue, average order, best sellers, peak hours, daily chart.
