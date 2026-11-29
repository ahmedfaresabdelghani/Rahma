/**
 * app.js - customer app (menu -> cart -> WhatsApp order).
 *
 * Flow
 *   1. Load the menu from /api/menu (cached copy used when offline).
 *   2. Customer opens a product, picks meat type / size / weight, adds to cart.
 *   3. In the cart sheet the customer enters name, phone, address and/or GPS
 *      location, payment method, notes.
 *   4. On "send": the cart (ids + quantities only) is posted to /api/order,
 *      the server re-prices it and records anonymous stats, then the formatted
 *      message is opened in WhatsApp (wa.me) addressed to the shop's cashier.
 *
 * Privacy: name / phone / address / location are only placed in the WhatsApp
 * message. They are never sent to our server.
 */
import { h, add, clear, fmt, weightLabel, toast, api, LS, openSheet } from "./dom.js";

// ---------------------------------------------------------------- state
const state = {
  menu: null,
  settings: null,
  cart: LS.get("rahma.cart", []), // [{pid, vid, qty}]
  cust: { type: "delivery", pay: "cash", num: 0, ...LS.get("rahma.cust", {}) },
  loc: null, // {lat, lng} - kept in memory only, never stored
};
const DEMO_NUMBER = "201000000000";
const toLatin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
const saveCart = () => LS.set("rahma.cart", state.cart);
const saveCust = () => LS.set("rahma.cust", { name: state.cust.name, phone: state.cust.phone, address: state.cust.address, type: state.cust.type, pay: state.cust.pay, num: state.cust.num });

// ----------------------------------------------------------- menu helpers
const product = (id) => state.menu.products.find((p) => p.id === id);
const category = (id) => state.menu.categories.find((c) => c.id === id);
const variantText = (p, v) => (p.type === "weight" ? v.label : v.group ? `${v.group} - ${v.label}` : v.label);
const qtyText = (kind, qty) => (kind === "weight" ? weightLabel(qty) : `× ${qty}`);

function minPrice(p) {
  return Math.min(...p.variants.map((v) => v.price));
}
function priceText(p) {
  const min = minPrice(p);
  if (p.type === "weight") return `من ${fmt(min)} ج / كيلو`;
  const same = p.variants.every((v) => v.price === min);
  return same ? `${fmt(min)} ج` : `ابتداءً من ${fmt(min)} ج`;
}

/** Resolve cart entries against the current menu, dropping anything invalid/unavailable. */
function cartLines() {
  const out = [];
  for (const item of state.cart) {
    const p = product(item.pid);
    const v = p && p.variants.find((x) => x.id === item.vid);
    if (!p || !v || !p.available) continue;
    out.push({ item, p, v, total: Math.round(v.price * item.qty * 100) / 100 });
  }
  return out;
}
function pruneCart() {
  const ok = new Set(cartLines().map((l) => l.item));
  const before = state.cart.length;
  state.cart = state.cart.filter((i) => ok.has(i));
  if (state.cart.length !== before) saveCart();
}

function totals(type) {
  const s = state.settings;
  const subtotal = Math.round(cartLines().reduce((a, l) => a + l.total, 0) * 100) / 100;
  const free = s.freeDeliveryOver > 0 && subtotal >= s.freeDeliveryOver;
  const delivery = type === "delivery" ? (free ? 0 : s.deliveryFee) : 0;
  return { subtotal, delivery, total: subtotal + delivery, free };
}

function addToCart(pid, vid, qty) {
  const ex = state.cart.find((i) => i.pid === pid && i.vid === vid);
  if (ex) ex.qty = Math.min(50, ex.qty + qty);
  else state.cart.push({ pid, vid, qty });
  saveCart();
  renderCartBar();
}

// ---------------------------------------------------------------- boot
async function boot() {
  const app = document.getElementById("app");
  const cached = LS.get("rahma.menu", null);
  try {
    const d = await api("/menu");
    LS.set("rahma.menu", d);
    state.menu = d.menu;
    state.settings = d.settings;
  } catch (e) {
    if (cached) {
      state.menu = cached.menu;
      state.settings = cached.settings;
      toast("شغال بنسخة المنيو المحفوظة (مفيش نت)");
    } else {
      add(clear(app), 
        h("div", { class: "splash" }, h("p", {}, "مقدرناش نحمّل المنيو. اتأكد من النت وحاول تاني."), h("button", { class: "cta", onclick: () => location.reload() }, "إعادة المحاولة"))
      );
      return;
    }
  }
  pruneCart();
  renderApp();
  track();
  setupInstall();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

/** Anonymous visit counter: a random id stored on the device, sent at most once a day. */
function track() {
  const day = new Date().toISOString().slice(0, 10);
  if (LS.get("rahma.tracked", "") === day) return;
  let cid = LS.get("rahma.cid", null);
  if (!cid) {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    cid = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    LS.set("rahma.cid", cid);
  }
  api("/track", { method: "POST", body: { cid } }).then(() => LS.set("rahma.tracked", day)).catch(() => {});
}

// ------------------------------------------------------------ main layout
let cartBarEl = null;
let installBtn = null;
let deferredPrompt = null;

function renderApp() {
  const app = clear(document.getElementById("app"));
  const s = state.settings;
  document.title = `${s.shopName} | حاتي وكبابجي`;

  const heroMeta = h("div", { class: "meta" }, s.workingHours && h("span", { class: "chip-info" }, `🕒 ${s.workingHours}`), s.address && h("span", { class: "chip-info" }, `📍 ${s.address}`));
  installBtn = h("button", { class: "install hidden", type: "button", onclick: doInstall }, "📲 ثبّت التطبيق على موبايلك");
  const iosHint = isIos() && !isStandalone() ? h("div", { class: "ios-hint" }, "📲 لتثبيت التطبيق: اضغط زر المشاركة في سفاري ثم «إضافة إلى الشاشة الرئيسية»") : null;

  add(app, 
    h("header", { class: "topbar" },
      h("div", { class: "brand" }, h("img", { src: "/img/logo.svg", alt: "" }), h("b", {}, s.shopName)),
      h("button", { class: "btn-cart", type: "button", onclick: openCart, "aria-label": "فتح السلة" }, "🛒 السلة", h("span", { class: "count", id: "cart-count" }, "0"))
    ),
    !s.isOpen && h("div", { class: "closed-banner" }, `🔒 ${s.closedMessage || "المحل مقفول دلوقتي"}`),
    s.whatsapp[0]?.number === DEMO_NUMBER && h("div", { class: "demo-banner" }, "⚠️ منيو تجريبي: الأسعار وأرقام الواتساب لسه متعدلتش من لوحة التحكم"),
    h("section", { class: "hero" }, h("img", { class: "mark", src: "/img/logo.svg", alt: s.shopName }), h("h1", {}, s.shopName), h("p", { class: "tag" }, s.tagline), heroMeta, installBtn, iosHint),
    buildTabs(),
    h("main", {}, state.menu.categories.map(buildCategory)),
    h("footer", { class: "foot" }, `© ${s.shopName}`)
  );
  cartBarEl = h("div", { id: "cartbar-slot" });
  add(app, cartBarEl);
  renderCartBar();
  observeTabs();
}

function buildTabs() {
  const tabs = state.menu.categories
    .filter((c) => state.menu.products.some((p) => p.cat === c.id))
    .map((c, i) =>
      h("button", {
        class: "tab", type: "button", role: "tab", "data-cat": c.id, "aria-selected": i === 0 ? "true" : "false",
        onclick: () => {
          document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
        },
      }, `${c.icon} ${c.name}`)
    );
  return h("nav", { class: "tabs", role: "tablist", id: "tabs" }, tabs);
}

/** Highlight the tab of the category currently on screen. */
function observeTabs() {
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const id = e.target.dataset.cat;
        document.querySelectorAll("#tabs .tab").forEach((t) => {
          const on = t.dataset.cat === id;
          t.setAttribute("aria-selected", on ? "true" : "false");
          if (on) t.scrollIntoView({ inline: "center", block: "nearest" });
        });
      }
    },
    { rootMargin: "-120px 0px -65% 0px" }
  );
  document.querySelectorAll(".cat-block").forEach((el) => io.observe(el));
}

function buildCategory(c) {
  const items = state.menu.products.filter((p) => p.cat === c.id);
  if (!items.length) return null;
  return h("section", { class: "cat-block", id: `cat-${c.id}`, "data-cat": c.id }, h("h2", { class: "cat-title" }, `${c.icon} ${c.name}`), h("div", { class: "grid" }, items.map(buildCard)));
}

function buildCard(p) {
  return h("article", { class: `card${p.available ? "" : " sold"}`, onclick: () => openProduct(p) },
    h("img", { src: p.img || "/img/placeholder.svg", alt: p.name, loading: "lazy" }),
    !p.available && h("span", { class: "badge-sold" }, "نفذت الكمية"),
    h("div", { class: "body" },
      h("h3", {}, p.name),
      p.desc && h("p", {}, p.desc),
      h("div", { class: "price" }, priceText(p)),
      h("button", { class: "add", type: "button", disabled: !p.available }, p.available ? "اطلب" : "غير متاح")
    )
  );
}

function renderCartBar() {
  const lines = cartLines();
  const count = document.getElementById("cart-count");
  if (count) count.textContent = String(lines.length);
  if (!cartBarEl) return;
  clear(cartBarEl);
  if (!lines.length) return;
  const t = totals("pickup");
  add(cartBarEl, h("button", { class: "cartbar", type: "button", onclick: openCart }, h("span", {}, `🛒 ${lines.length} صنف · ${fmt(t.subtotal)} ج`), h("span", { class: "go" }, "إتمام الطلب ←")));
}

// ------------------------------------------------------- product sheet
function openProduct(p) {
  if (!p.available) return;
  const isW = p.type === "weight";
  const groups = [...new Set(p.variants.map((v) => v.group).filter(Boolean))];
  const sel = { group: groups[0] || "", vid: "", qty: isW ? 0.5 : 1 };
  const inGroup = () => (groups.length ? p.variants.filter((v) => v.group === sel.group) : p.variants);
  sel.vid = inGroup()[0].id;

  const body = h("div");
  const ctl = openSheet(body, { title: p.name });

  const draw = () => {
    clear(body);
    const v = p.variants.find((x) => x.id === sel.vid);
    const step = isW ? 0.25 : 1;
    add(body, 
      h("h2", {}, p.name),
      h("img", { class: "pimg", src: p.img || "/img/placeholder.svg", alt: p.name }),
      p.desc && h("p", { class: "note" }, p.desc)
    );

    if (groups.length) {
      add(body, 
        h("span", { class: "label" }, "نوع اللحمة"),
        h("div", { class: "chips" }, groups.map((g) =>
          h("button", {
            class: "chipbtn", type: "button", "aria-pressed": g === sel.group ? "true" : "false",
            onclick: () => {
              const prevLabel = v.label;
              sel.group = g;
              const same = p.variants.find((x) => x.group === g && x.label === prevLabel);
              sel.vid = (same || inGroup()[0]).id;
              draw();
            },
          }, g)
        ))
      );
    }

    add(body, 
      h("span", { class: "label" }, isW ? "نوع اللحمة (السعر للكيلو)" : "الحجم"),
      h("div", { class: "chips" }, inGroup().map((x) =>
        h("button", { class: "chipbtn", type: "button", "aria-pressed": x.id === sel.vid ? "true" : "false", onclick: () => { sel.vid = x.id; draw(); } }, x.label, h("small", {}, `${fmt(x.price)} ج${isW ? " / كيلو" : ""}`))
      ))
    );

    add(body, h("span", { class: "label" }, isW ? "الوزن" : "الكمية"));
    add(body, 
      h("div", { class: "stepper" },
        h("button", { type: "button", "aria-label": "إنقاص", onclick: () => { sel.qty = Math.max(step, sel.qty - step); draw(); } }, "−"),
        h("output", {}, isW ? weightLabel(sel.qty) : String(sel.qty)),
        h("button", { type: "button", "aria-label": "زيادة", onclick: () => { sel.qty = Math.min(50, sel.qty + step); draw(); } }, "+")
      )
    );
    if (isW) {
      add(body, h("div", { class: "chips" }, [0.25, 0.5, 0.75, 1, 2].map((w) =>
        h("button", { class: "chipbtn", type: "button", "aria-pressed": sel.qty === w ? "true" : "false", onclick: () => { sel.qty = w; draw(); } }, weightLabel(w))
      )));
    }

    add(body, 
      h("button", {
        class: "cta", type: "button",
        onclick: () => {
          addToCart(p.id, sel.vid, sel.qty);
          ctl.close();
          toast("اتضاف للسلة ✓", "ok");
        },
      }, `أضف للسلة · ${fmt(v.price * sel.qty)} ج`)
    );
  };
  draw();
}

// ----------------------------------------------------------- cart sheet
function openCart() {
  if (!cartLines().length) return toast("السلة فاضية");
  const c = state.cust;
  const s = state.settings;
  const itemsBox = h("div");
  const totalsBox = h("div");
  const addrBox = h("div");
  const walletBox = h("div");
  const errBox = h("div", { class: "err", role: "alert" });
  const submitBtn = h("button", { class: "cta wa", type: "button" }, "إرسال الطلب على واتساب 💬");
  const body = h("div");
  const ctl = openSheet(body, { title: "السلة" });

  const bind = (key, el) => el.addEventListener("input", () => { c[key] = el.value; saveCust(); });

  const refresh = () => {
    const lines = cartLines();
    if (!lines.length) { ctl.close(); renderCartBar(); return; }
    add(clear(itemsBox), 
      lines.map(({ item, p, v, total }) => {
        const isW = p.type === "weight";
        const step = isW ? 0.25 : 1;
        return h("div", { class: "line" },
          h("div", {}, h("div", { class: "t" }, p.name), h("div", { class: "s" }, variantText(p, v))),
          h("div", { class: "p" }, `${fmt(total)} ج`),
          h("div", { class: "ctl" },
            h("div", { class: "stepper" },
              h("button", { type: "button", "aria-label": "إنقاص", onclick: () => { item.qty = Math.max(step, item.qty - step); saveCart(); refresh(); } }, "−"),
              h("output", {}, isW ? weightLabel(item.qty) : String(item.qty)),
              h("button", { type: "button", "aria-label": "زيادة", onclick: () => { item.qty = Math.min(50, item.qty + step); saveCart(); refresh(); } }, "+")
            ),
            h("button", { class: "rm", type: "button", onclick: () => { state.cart = state.cart.filter((i) => i !== item); saveCart(); refresh(); } }, "حذف")
          )
        );
      })
    );

    const t = totals(c.type);
    add(clear(totalsBox), 
      h("div", { class: "totals" },
        h("div", {}, h("span", {}, "المجموع"), h("span", {}, `${fmt(t.subtotal)} ج`)),
        c.type === "delivery" && h("div", {}, h("span", {}, "التوصيل"), h("span", {}, t.delivery ? `${fmt(t.delivery)} ج` : "مجاني 🎉")),
        h("div", { class: "grand" }, h("span", {}, "الإجمالي"), h("span", {}, `${fmt(t.total)} ج`))
      ),
      c.type === "delivery" && s.freeDeliveryOver > 0 && !t.free && h("p", { class: "note" }, `🛵 زوّد ${fmt(s.freeDeliveryOver - t.subtotal)} ج والتوصيل ببلاش`),
      s.minOrder > 0 && t.subtotal < s.minOrder && h("div", { class: "warn" }, `أقل قيمة للطلب ${fmt(s.minOrder)} جنيه`)
    );
    submitBtn.disabled = !s.isOpen || (s.minOrder > 0 && t.subtotal < s.minOrder);
    renderCartBar();
  };

  const drawAddress = () => {
    clear(addrBox);
    if (c.type !== "delivery") return;
    const address = h("textarea", { placeholder: "المنطقة، الشارع، رقم العمارة، الدور، علامة مميزة", value: c.address || "" });
    bind("address", address);
    const locStatus = h("span", { class: "note" }, state.loc ? "✅ تم تحديد موقعك" : "");
    const locBtn = h("button", { class: "ghost", type: "button" }, "📍 حدد موقعي الحالي");
    locBtn.addEventListener("click", () => {
      if (!navigator.geolocation) return toast("المتصفح مش بيدعم تحديد الموقع", "bad");
      locBtn.disabled = true;
      locStatus.textContent = "جاري تحديد الموقع...";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          state.loc = { lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6) };
          locStatus.textContent = "✅ تم تحديد موقعك";
          locBtn.disabled = false;
        },
        () => {
          locStatus.textContent = "";
          locBtn.disabled = false;
          toast("مقدرناش نحدد موقعك. اكتب العنوان بإيدك", "bad");
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
      );
    });
    add(addrBox, h("label", { class: "field" }, h("span", {}, "العنوان"), address), h("div", {}, locBtn, locStatus));
  };

  const drawWallet = () => {
    clear(walletBox);
    if (c.pay !== "wallet") return;
    const num = s.walletNumber;
    add(walletBox, 
      h("div", { class: "wallet-box" },
        h("span", {}, `حوّل على ${s.walletLabel}: `, h("b", {}, num || "—")),
        num && h("button", { type: "button", onclick: () => navigator.clipboard?.writeText(num).then(() => toast("اتنسخ الرقم ✓", "ok")).catch(() => {}) }, "نسخ")
      ),
      h("p", { class: "note" }, "بعد التحويل ابعت صورة التحويل على الواتساب مع الطلب.")
    );
  };

  const seg = (key, options, onChange) =>
    h("div", { class: "seg" }, options.map(([val, label]) =>
      h("button", { type: "button", "aria-pressed": c[key] === val ? "true" : "false", onclick: (e) => {
        c[key] = val; saveCust();
        e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
        e.currentTarget.setAttribute("aria-pressed", "true");
        onChange();
      } }, label)
    ));

  const name = h("input", { type: "text", autocomplete: "name", placeholder: "اسمك", value: c.name || "", maxlength: "40" });
  const phone = h("input", { type: "tel", autocomplete: "tel", inputmode: "tel", placeholder: "01xxxxxxxxx", value: c.phone || "", maxlength: "16" });
  const notes = h("textarea", { placeholder: "مثال: من غير بصل، الكفتة ميديوم...", maxlength: "300", value: c.notes || "" });
  bind("name", name); bind("phone", phone); bind("notes", notes);

  const numSelect = s.whatsapp.length > 1
    ? h("label", { class: "field" }, h("span", {}, "ابعت الطلب على"), (() => {
        const sel = h("select", {}, s.whatsapp.map((w, i) => h("option", { value: String(i) }, w.label)));
        sel.value = String(Math.min(c.num || 0, s.whatsapp.length - 1));
        sel.addEventListener("change", () => { c.num = Number(sel.value); saveCust(); });
        return sel;
      })())
    : null;

  add(body, 
    h("h2", {}, "🛒 سلة الطلبات"),
    itemsBox, totalsBox,
    h("span", { class: "label" }, "طريقة الاستلام"),
    seg("type", [["delivery", "🛵 توصيل"], ["pickup", "🏪 استلام من المحل"]], () => { drawAddress(); refresh(); }),
    h("label", { class: "field" }, h("span", {}, "الاسم"), name),
    h("label", { class: "field" }, h("span", {}, "رقم التليفون"), phone),
    addrBox,
    h("span", { class: "label" }, "طريقة الدفع"),
    seg("pay", [["cash", "💵 كاش"], ["wallet", "📱 محفظة إلكترونية"]], drawWallet),
    walletBox,
    h("label", { class: "field" }, h("span", {}, "ملاحظات (اختياري)"), notes),
    numSelect,
    errBox, submitBtn,
    h("p", { class: "note" }, "هيتفتح واتساب برسالة الطلب جاهزة، والكاشير هيأكد معاك التفاصيل.")
  );

  submitBtn.addEventListener("click", () => submitOrder({ submitBtn, errBox, ctl, body }));
  drawAddress(); drawWallet(); refresh();
}

// --------------------------------------------------------------- submit
async function submitOrder({ submitBtn, errBox, ctl, body }) {
  const c = state.cust;
  const s = state.settings;
  const fail = (m) => { errBox.textContent = m; };
  fail("");

  const phoneDigits = toLatin(c.phone || "").replace(/\D/g, "");
  if (!s.isOpen) return fail(s.closedMessage || "المحل مقفول دلوقتي");
  if ((c.name || "").trim().length < 2) return fail("اكتب اسمك من فضلك");
  if (!/^(20|0)?1[0125]\d{8}$/.test(phoneDigits)) return fail("رقم التليفون مش صحيح (مثال: 01012345678)");
  if (c.type === "delivery" && (c.address || "").trim().length < 5 && !state.loc) return fail("اكتب عنوانك أو اضغط «حدد موقعي»");

  submitBtn.disabled = true;
  submitBtn.textContent = "جاري تجهيز الطلب...";
  let order;
  try {
    order = await api("/order", { method: "POST", body: { items: state.cart.map(({ pid, vid, qty }) => ({ pid, vid, qty })), type: c.type, pay: c.pay } });
  } catch (e) {
    if (e.status === 0) {
      order = localOrder(); // offline: still let the customer send the order
    } else {
      fail(e.message);
      submitBtn.disabled = false;
      submitBtn.textContent = "إرسال الطلب على واتساب 💬";
      if (e.status === 400) api("/menu").then((d) => { state.menu = d.menu; state.settings = d.settings; pruneCart(); renderApp(); }).catch(() => {});
      return;
    }
  }

  const number = (s.whatsapp[Math.min(c.num || 0, s.whatsapp.length - 1)] || s.whatsapp[0]).number;
  const url = `https://wa.me/${number}?text=${encodeURIComponent(buildMessage(order, phoneDigits))}`;

  state.cart = [];
  c.notes = "";
  saveCart();
  renderCartBar();

  add(clear(body), 
    h("div", { class: "done" },
      h("div", { class: "big" }, "✅"),
      h("h2", {}, `تم تجهيز طلبك #${order.ref}`),
      h("p", {}, "دوس على الزرار وابعت الرسالة على واتساب عشان الطلب يوصل للمحل."),
      h("a", { class: "cta wa", href: url, rel: "noopener" }, "افتح واتساب وابعت الطلب 💬"),
      h("button", { class: "ghost", type: "button", onclick: ctl.close }, "رجوع للمنيو")
    )
  );
  setTimeout(() => { location.href = url; }, 500);
}

/** Used only when the server cannot be reached; same shape as the /api/order response. */
function localOrder() {
  const c = state.cust;
  const lines = cartLines().map(({ item, p, v, total }) => ({ pid: p.id, vid: v.id, name: p.name, variant: variantText(p, v), kind: p.type, qty: item.qty, unit: v.price, line: total }));
  const t = totals(c.type);
  return { ref: String(1000 + Math.floor(Math.random() * 9000)), lines, subtotal: t.subtotal, delivery: t.delivery, total: t.total, type: c.type, pay: c.pay };
}

// ------------------------------------------------------ WhatsApp message
const NUM = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
const RULE = "━━━━━━━━━━━━━━";

function buildMessage(order, phoneDigits) {
  const c = state.cust;
  const s = state.settings;
  const when = new Date().toLocaleString("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "short", timeStyle: "short" });
  const items = order.lines.map((l, i) => {
    const icon = category(product(l.pid)?.cat)?.icon || "🍽️";
    return `${NUM[i] || "▪️"} ${icon} *${l.name}* (${l.variant})\n      ${qtyText(l.kind, l.qty)} = ${fmt(l.line)} ج`;
  });

  const out = [
    `🔥 *طلب جديد - ${s.shopName}* 🔥`,
    RULE,
    `🧾 *رقم الطلب:* #${order.ref}`,
    `🕒 *الوقت:* ${when}`,
    `👤 *الاسم:* ${c.name.trim()}`,
    `📞 *التليفون:* ${phoneDigits}`,
    `🛵 *الاستلام:* ${order.type === "delivery" ? "توصيل للعنوان" : "استلام من المحل"}`,
  ];
  if (order.type === "delivery") {
    if ((c.address || "").trim()) out.push(`📍 *العنوان:* ${c.address.trim()}`);
    if (state.loc) out.push(`🗺️ *اللوكيشن:* https://www.google.com/maps?q=${state.loc.lat},${state.loc.lng}`);
  }
  out.push(RULE, "🍽️ *الطلبات:*", ...items, RULE, `💵 *المجموع:* ${fmt(order.subtotal)} ج`);
  if (order.type === "delivery") out.push(`🛵 *التوصيل:* ${order.delivery ? fmt(order.delivery) + " ج" : "مجاني 🎉"}`);
  out.push(`💰 *الإجمالي:* ${fmt(order.total)} ج`);
  out.push(order.pay === "wallet" ? `💳 *الدفع:* محفظة إلكترونية (${s.walletLabel}${s.walletNumber ? " - " + s.walletNumber : ""}) 📱` : "💳 *الدفع:* كاش عند الاستلام 💵");
  if ((c.notes || "").trim()) out.push(`📝 *ملاحظات:* ${c.notes.trim()}`);
  out.push(RULE, "✅ برجاء تأكيد الطلب مع العميل. شكرًا 🙏");
  return out.join("\n");
}

// -------------------------------------------------------------- install
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function setupInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn?.classList.remove("hidden");
  });
  window.addEventListener("appinstalled", () => installBtn?.classList.add("hidden"));
}
async function doInstall() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice.catch(() => {});
  deferredPrompt = null;
  installBtn?.classList.add("hidden");
}

boot();
