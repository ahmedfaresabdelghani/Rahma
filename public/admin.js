/**
 * admin.js - admin panel (/admin).
 *
 * Tabs
 *   1. الإحصائيات  : visitors, orders, revenue, average order, top items, charts
 *   2. المنتجات والأسعار : edit names, prices, sizes, photos, availability
 *   3. الإعدادات  : WhatsApp numbers, wallet, delivery fee, opening state
 *
 * Authentication is a server-side session in an HttpOnly cookie, so this script
 * never sees or stores the password/token. All edits are held in memory and sent
 * together with the "حفظ" button (the server validates everything again).
 */
import { h, add, clear, fmt, weightLabel, toast, api } from "./dom.js";

const root = document.getElementById("app");
const S = {
  config: null, // {menu, settings, updatedAt} - working copy being edited
  saved: null, // last saved copy (for "تجاهل")
  tab: "stats",
  range: "7d",
  stats: null,
  dirty: false,
};

const BUILTIN_IMAGES = [
  ["/img/kofta.svg", "كفتة"], ["/img/kebab.svg", "كباب"], ["/img/tarb.svg", "طرب"], ["/img/shabaka.svg", "شبكة"],
  ["/img/shish.svg", "شيش"], ["/img/chicken.svg", "فراخ"], ["/img/hawawshi.svg", "حواوشي"], ["/img/raw-kofta.svg", "كفتة نية"],
  ["/img/bread.svg", "عيش"], ["/img/salad.svg", "سلطة"], ["/img/tahini.svg", "طحينة"], ["/img/placeholder.svg", "صورة عامة"],
];
const DEMO_NUMBER = "201000000000";
const rid = (p) => p + Math.random().toString(36).slice(2, 9);

// ----------------------------------------------------------------- boot
async function boot() {
  try {
    const me = await api("/admin/me");
    setConfig(me);
    renderMain();
    loadStats();
  } catch (e) {
    renderLogin(e.status === 401 ? "" : e.message);
  }
}

function setConfig(c) {
  S.config = structuredClone({ menu: c.menu, settings: c.settings, updatedAt: c.updatedAt });
  S.saved = structuredClone(S.config);
  S.dirty = false;
}

// ---------------------------------------------------------------- login
function renderLogin(msg = "") {
  const pass = h("input", { type: "password", autocomplete: "current-password", placeholder: "كلمة السر", "aria-label": "كلمة السر" });
  const err = h("div", { class: "err", role: "alert" }, msg);
  const btn = h("button", { class: "cta", type: "button" }, "دخول");
  const go = async () => {
    err.textContent = "";
    btn.disabled = true;
    try {
      await api("/admin/login", { method: "POST", body: { password: pass.value } });
      pass.value = "";
      await boot();
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
    }
  };
  btn.addEventListener("click", go);
  pass.addEventListener("keydown", (e) => e.key === "Enter" && go());
  add(clear(root), h("div", { class: "login" }, h("img", { src: "/img/logo.svg", alt: "" }), h("h2", {}, "لوحة تحكم مشويات الرحمة"), pass, err, btn));
  pass.focus();
}

// ----------------------------------------------------------------- shell
let contentBox, saveSlot;
function renderMain() {
  clear(root);
  const tabs = [["stats", "📊 الإحصائيات"], ["menu", "🍢 المنتجات والأسعار"], ["settings", "⚙️ الإعدادات"]];
  const tabBar = h("div", { class: "a-tabs", role: "tablist" }, tabs.map(([id, label]) =>
    h("button", { type: "button", role: "tab", "aria-selected": S.tab === id ? "true" : "false", onclick: () => switchTab(id) }, label)
  ));
  contentBox = h("div");
  saveSlot = h("div");
  add(root, 
    h("div", { class: "a-top" },
      h("div", { class: "brand" }, h("img", { src: "/img/logo.svg", alt: "" }), h("b", {}, "لوحة التحكم")),
      h("div", {}, h("a", { href: "/", target: "_blank", rel: "noopener", class: "chip-info" }, "فتح الموقع ↗"), " ", h("button", { type: "button", onclick: logout }, "خروج"))
    ),
    h("div", { class: "a-wrap" }, tabBar, contentBox),
    saveSlot
  );
  renderTab();
}

function switchTab(id) {
  S.tab = id;
  document.querySelectorAll(".a-tabs button").forEach((b, i) => b.setAttribute("aria-selected", ["stats", "menu", "settings"][i] === id ? "true" : "false"));
  renderTab();
  if (id === "stats") loadStats();
}

function renderTab() {
  clear(contentBox);
  if (S.config.settings.whatsapp[0]?.number === DEMO_NUMBER) {
    add(contentBox, h("div", { class: "warn" }, "⚠️ رقم الواتساب لسه تجريبي. غيّره من تبويب «الإعدادات» عشان الطلبات توصل للكاشير."));
  }
  if (S.tab === "stats") renderStats();
  else if (S.tab === "menu") renderMenuEditor();
  else renderSettings();
  renderSaveBar();
}

async function logout() {
  if (S.dirty && !confirm("في تعديلات متحفظتش. تخرج برضو؟")) return;
  try { await api("/admin/logout", { method: "POST" }); } catch { /* ignore */ }
  renderLogin();
}

// -------------------------------------------------------------- save bar
function markDirty() {
  if (!S.dirty) { S.dirty = true; renderSaveBar(); }
}
function renderSaveBar() {
  clear(saveSlot);
  if (!S.dirty) return;
  add(saveSlot, h("div", { class: "savebar" },
    h("span", {}, "في تعديلات لسه متحفظتش"),
    h("button", { class: "undo", type: "button", onclick: () => { S.config = structuredClone(S.saved); S.dirty = false; renderTab(); } }, "تجاهل"),
    h("button", { class: "save", type: "button", onclick: save }, "💾 حفظ")
  ));
}

async function save() {
  try {
    const r = await api("/admin/config", { method: "PUT", body: { menu: S.config.menu, settings: S.config.settings, base: S.config.updatedAt } });
    setConfig(r);
    toast("اتحفظ بنجاح ✓", "ok");
    renderTab();
  } catch (e) {
    toast(e.message, "bad");
    if (e.status === 401) renderLogin("الجلسة انتهت، سجّل دخول تاني");
  }
}

// ---------------------------------------------------------------- stats
async function loadStats() {
  try {
    S.stats = await api("/admin/stats");
    if (S.tab === "stats") renderTab();
  } catch (e) {
    if (e.status === 401) return renderLogin("الجلسة انتهت، سجّل دخول تاني");
    toast(e.message, "bad");
  }
}

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hour12: false });
const whenFmt = new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "short", timeStyle: "short" });
const lastDays = (n) => Array.from({ length: n }, (_, i) => dayFmt.format(new Date(Date.now() - (n - 1 - i) * 864e5)));

function aggregate() {
  const st = S.stats;
  const nDays = { today: 1, "7d": 7, "30d": 30, all: 0 }[S.range];
  const from = nDays ? lastDays(nDays)[0] : "0000-00-00";

  const orders = st.orders
    .map((o) => { const d = new Date(o.t); return { ...o, day: dayFmt.format(d), hour: Number(hourFmt.format(d)) % 24 }; })
    .filter((o) => o.day >= from);
  const visits = Object.entries(st.visitors.byDay).filter(([d]) => d >= from).reduce((a, [, n]) => a + n, 0);

  const revenue = orders.reduce((a, o) => a + o.total, 0);
  const itemCount = orders.reduce((a, o) => a + o.items.length, 0);

  const byProduct = new Map();
  const byVariant = new Map();
  for (const o of orders) {
    const seenP = new Set();
    for (const it of o.items) {
      const p = byProduct.get(it.p) || { name: it.n, orders: 0, revenue: 0, pieces: 0, kg: 0 };
      if (!seenP.has(it.p)) { p.orders++; seenP.add(it.p); }
      p.revenue += it.l;
      if (it.k === "weight") p.kg += it.q; else p.pieces += it.q;
      byProduct.set(it.p, p);
      const key = `${it.p}|${it.v}`;
      const v = byVariant.get(key) || { name: `${it.n} (${it.v})`, orders: 0, revenue: 0 };
      v.orders++; v.revenue += it.l;
      byVariant.set(key, v);
    }
  }

  const chartDays = lastDays(S.range === "30d" || S.range === "all" ? 30 : 7);
  const perDay = Object.fromEntries(chartDays.map((d) => [d, { n: 0, rev: 0 }]));
  const perHour = Array.from({ length: 24 }, () => 0);
  for (const o of st.orders) {
    const d = dayFmt.format(new Date(o.t));
    if (perDay[d]) { perDay[d].n++; perDay[d].rev += o.total; }
  }
  for (const o of orders) perHour[o.hour]++;

  return {
    orders, visits, revenue, itemCount, chartDays, perDay, perHour,
    delivery: orders.filter((o) => o.type === "delivery").length,
    wallet: orders.filter((o) => o.pay === "wallet").length,
    biggest: orders.reduce((m, o) => Math.max(m, o.total), 0),
    products: [...byProduct.values()],
    variants: [...byVariant.values()],
  };
}

const kpi = (label, value, sub) => h("div", { class: "kpi" }, h("small", {}, label), h("b", {}, value), sub && h("em", {}, sub));

function barList(rows, valueText) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return h("div", { class: "bars" }, rows.map((r) => {
    const fill = h("span", { class: "fill" });
    fill.style.width = `${Math.max(3, (r.value / max) * 100)}%`; // CSSOM style is allowed by our CSP
    return h("div", { class: "bar" }, h("span", { class: "name", title: r.name }, r.name), h("span", { class: "track" }, fill), h("span", { class: "val" }, valueText(r)));
  }));
}

function columns(items) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return h("div", { class: "cols" }, items.map((i) => {
    const bar = h("i");
    bar.style.height = `${(i.value / max) * 100}%`;
    return h("div", { class: "col", title: i.title || "" }, i.value > 0 && h("b", {}, String(i.value)), bar, h("span", {}, i.label));
  }));
}

function renderStats() {
  const box = contentBox;
  const ranges = [["today", "النهاردة"], ["7d", "7 أيام"], ["30d", "30 يوم"], ["all", "من البداية"]];
  add(box, h("div", { class: "range" }, ranges.map(([id, label]) =>
    h("button", { type: "button", "aria-pressed": S.range === id ? "true" : "false", onclick: () => { S.range = id; renderTab(); } }, label)
  ), h("button", { type: "button", onclick: loadStats }, "🔄 تحديث")));

  if (!S.stats) return add(box, h("p", { class: "empty" }, "جاري تحميل الإحصائيات..."));
  const a = aggregate();
  const n = a.orders.length;

  add(box, h("div", { class: "kpis" },
    kpi("👥 زوار فريدين", fmt(S.stats.visitors.unique), "من أول ما الموقع اشتغل"),
    kpi("👀 زيارات في الفترة", fmt(a.visits), "الزائر بيتحسب مرة في اليوم"),
    kpi("🧾 طلبات اتبعتت واتساب", fmt(n), S.stats.truncated ? "آخر 3000 طلب" : ""),
    kpi("💰 إجمالي المبيعات", `${fmt(a.revenue)} ج`, "شامل التوصيل"),
    kpi("📈 متوسط الطلب", n ? `${fmt(a.revenue / n)} ج` : "—"),
    kpi("🎯 نسبة التحويل", a.visits ? `${Math.min(100, (n / a.visits) * 100).toFixed(1)}%` : "—", "طلبات ÷ زيارات"),
    kpi("🏆 أكبر طلب", n ? `${fmt(a.biggest)} ج` : "—"),
    kpi("🍽️ متوسط الأصناف في الطلب", n ? (a.itemCount / n).toFixed(1) : "—"),
    kpi("🛵 توصيل / استلام", n ? `${a.delivery} / ${n - a.delivery}` : "—"),
  ));

  if (!n) add(box, h("div", { class: "panel" }, h("p", { class: "empty" }, "مفيش طلبات في الفترة دي لسه.")));

  const topBy = (list, key, count = 8) => [...list].sort((x, y) => y[key] - x[key]).slice(0, count);
  if (n) {
    add(box, h("div", { class: "two" },
      h("div", { class: "panel" }, h("h3", {}, "🔥 أكتر صنف عليه طلب"),
        barList(topBy(a.products, "orders").map((p) => ({ name: p.name, value: p.orders, p })), (r) => `${r.value} طلب${r.p.pieces ? ` · ${fmt(r.p.pieces)} وحدة` : ""}${r.p.kg ? ` · ${fmt(r.p.kg)} كجم` : ""}`)),
      h("div", { class: "panel" }, h("h3", {}, "💵 أعلى الأصناف مبيعات"),
        barList(topBy(a.products, "revenue").map((p) => ({ name: p.name, value: p.revenue })), (r) => `${fmt(r.value)} ج`))
    ));
    add(box, h("div", { class: "panel" }, h("h3", {}, "🥩 أكتر نوع/حجم متطلب"), barList(topBy(a.variants, "orders", 10).map((v) => ({ name: v.name, value: v.orders })), (r) => `${r.value} طلب`)));
  }

  add(box, h("div", { class: "two" },
    h("div", { class: "panel" }, h("h3", {}, `📅 الطلبات يوم بيوم (${a.chartDays.length} يوم)`),
      columns(a.chartDays.map((d) => ({ label: d.slice(8), value: a.perDay[d].n, title: `${d}: ${a.perDay[d].n} طلب - ${fmt(a.perDay[d].rev)} ج` })))),
    h("div", { class: "panel" }, h("h3", {}, "⏰ ساعات الذروة (بتوقيت القاهرة)"),
      columns(a.perHour.map((v, hr) => ({ label: String(hr), value: v, title: `${hr}:00 - ${v} طلب` }))))
  ));

  if (n) {
    const peak = a.perHour.indexOf(Math.max(...a.perHour));
    const bestDay = [...a.chartDays].sort((x, y) => a.perDay[y].rev - a.perDay[x].rev)[0];
    add(box, h("div", { class: "panel" }, h("h3", {}, "💡 ملاحظات سريعة"), h("div", { class: "recent" },
      h("div", {}, h("span", {}, "⏰"), h("span", {}, `أكتر وقت بتيجي فيه طلبات: الساعة ${peak}:00`), h("small", {})),
      h("div", {}, h("span", {}, "📅"), h("span", {}, `أحسن يوم مبيعات في الفترة: ${bestDay} (${fmt(a.perDay[bestDay].rev)} ج)`), h("small", {})),
      h("div", {}, h("span", {}, "💳"), h("span", {}, `الدفع بمحفظة إلكترونية: ${a.wallet} من ${n} طلب (${Math.round((a.wallet / n) * 100)}%)`), h("small", {})),
      h("div", {}, h("span", {}, "🛵"), h("span", {}, `التوصيل: ${Math.round((a.delivery / n) * 100)}% من الطلبات`), h("small", {}))
    )));
  }

  const recent = [...S.stats.orders].sort((x, y) => (x.t < y.t ? 1 : -1)).slice(0, 15);
  add(box, h("div", { class: "panel" }, h("h3", {}, "🧾 آخر الطلبات"),
    recent.length
      ? h("div", { class: "recent" }, recent.map((o) =>
          h("div", {}, h("span", {}, o.type === "delivery" ? "🛵" : "🏪"),
            h("span", {}, h("b", {}, `#${o.ref} `), o.items.map((i) => `${i.n} ${i.k === "weight" ? weightLabel(i.q) : "×" + i.q}`).join("، ")),
            h("span", {}, h("b", {}, `${fmt(o.total)} ج`), h("br"), h("small", {}, whenFmt.format(new Date(o.t))))))
        )
      : h("p", { class: "empty" }, "لسه مفيش طلبات."),
    h("p", { class: "hint" }, "الطلب بيتحسب لما العميل يضغط «إرسال» (قبل ما الكاشير يأكده). مفيش أي بيانات شخصية للعملاء بتتخزن هنا.")
  ));

  add(box, h("div", { class: "panel" }, h("h3", {}, "🧹 تصفير الإحصائيات"),
    h("p", { class: "hint" }, "استخدمها بعد ما تخلص تجارب الطلبات قبل ما تفتح للعملاء. مبتمسحش المنيو ولا الأسعار."),
    h("button", { class: "danger", type: "button", onclick: resetStats }, "مسح كل الإحصائيات")));
}

async function resetStats() {
  if (prompt("ده هيمسح كل الطلبات والزيارات نهائيًا. اكتب كلمة: مسح") !== "مسح") return;
  try {
    await api("/admin/reset-stats", { method: "POST", body: { confirm: "RESET" } });
    toast("اتمسحت الإحصائيات", "ok");
    loadStats();
  } catch (e) { toast(e.message, "bad"); }
}

// ------------------------------------------------------------ menu editor
function renderMenuEditor() {
  const m = S.config.menu;
  add(contentBox, h("p", { class: "hint" }, "عدّل الاسم أو السعر أو الصورة، وبعدين اضغط «حفظ» تحت. التعديل بيظهر للعملاء فورًا."));
  for (const cat of m.categories) {
    const list = m.products.filter((p) => p.cat === cat.id);
    add(contentBox, 
      h("div", { class: "cat-edit" }, h("span", {}, cat.icon), h("input", { type: "text", value: cat.name, maxlength: "40", "aria-label": "اسم القسم", oninput: (e) => { cat.name = e.target.value; markDirty(); } })),
      list.map((p, i) => productEditor(p, list, i)),
      h("div", { class: "tools" },
        h("button", { class: "mini", type: "button", onclick: () => addProduct(cat, "fixed") }, "＋ منتج جديد"),
        h("button", { class: "mini", type: "button", onclick: () => addProduct(cat, "weight") }, "＋ منتج بالوزن (سعر الكيلو)")
      )
    );
  }
}

function addProduct(cat, type) {
  const v = type === "weight" ? { id: rid("v"), label: "كندوز", price: 0 } : { id: rid("v"), group: "", label: "ربع كيلو", price: 0 };
  S.config.menu.products.push({ id: rid("p"), cat: cat.id, type, name: "منتج جديد", desc: "", img: "/img/placeholder.svg", available: true, variants: [v] });
  markDirty();
  renderTab();
}

function moveProduct(p, list, i, dir) {
  const other = list[i + dir];
  if (!other) return;
  const arr = S.config.menu.products;
  const a = arr.indexOf(p), b = arr.indexOf(other);
  [arr[a], arr[b]] = [arr[b], arr[a]];
  markDirty();
  renderTab();
}

function productEditor(p, list, i) {
  const isW = p.type === "weight";
  const thumb = h("img", { class: "thumb", src: p.img || "/img/placeholder.svg", alt: "" });
  const file = h("input", { type: "file", accept: "image/*", class: "hidden" });
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    try {
      toast("جاري رفع الصورة...");
      p.img = await uploadImage(file.files[0]);
      thumb.src = p.img;
      markDirty();
    } catch (e) { toast(e.message || "فشل رفع الصورة", "bad"); }
  });
  const builtin = h("select", { "aria-label": "صورة جاهزة" }, h("option", { value: "" }, "صورة جاهزة..."), BUILTIN_IMAGES.map(([v, l]) => h("option", { value: v }, l)));
  builtin.addEventListener("change", () => { if (builtin.value) { p.img = builtin.value; thumb.src = p.img; markDirty(); } });

  const variantRows = p.variants.map((v) => {
    const label = h("input", { type: "text", value: v.label, maxlength: "40", placeholder: isW ? "نوع اللحمة" : "الحجم (ربع كيلو)", "aria-label": "الاسم", oninput: (e) => { v.label = e.target.value; markDirty(); } });
    const price = h("input", { type: "number", min: "0", step: "0.5", inputmode: "decimal", value: String(v.price), "aria-label": isW ? "سعر الكيلو" : "السعر", oninput: (e) => { v.price = e.target.value === "" ? 0 : Number(e.target.value); markDirty(); } });
    const del = h("button", { class: "del", type: "button", "aria-label": "حذف", onclick: () => {
      if (p.variants.length === 1) return toast("لازم سعر واحد على الأقل", "bad");
      p.variants = p.variants.filter((x) => x !== v); markDirty(); renderTab();
    } }, "🗑");
    if (isW) return h("div", { class: "vrow w" }, label, price, del);
    const group = h("input", { type: "text", value: v.group || "", maxlength: "30", placeholder: "النوع (كندوز/ضاني) - اختياري", "aria-label": "المجموعة", oninput: (e) => { v.group = e.target.value; markDirty(); } });
    return h("div", { class: "vrow" }, group, label, price, del);
  });

  return h("div", { class: `prod${p.available ? "" : " off"}` },
    h("div", { class: "head" }, thumb,
      h("div", { class: "row" },
        h("input", { type: "text", value: p.name, maxlength: "60", "aria-label": "اسم المنتج", oninput: (e) => { p.name = e.target.value; markDirty(); } }),
        h("input", { type: "text", value: p.desc || "", maxlength: "200", placeholder: "وصف قصير", "aria-label": "الوصف", oninput: (e) => { p.desc = e.target.value; markDirty(); } })
      )
    ),
    h("div", { class: "tools" },
      h("label", { class: "switch" }, h("input", { type: "checkbox", checked: p.available, onchange: (e) => { p.available = e.target.checked; markDirty(); renderTab(); } }), p.available ? "متاح" : "نفذت الكمية"),
      h("button", { class: "mini", type: "button", onclick: () => file.click() }, "📷 رفع صورة"), file, builtin,
      h("button", { class: "mini", type: "button", disabled: i === 0, onclick: () => moveProduct(p, list, i, -1), "aria-label": "فوق" }, "↑"),
      h("button", { class: "mini", type: "button", disabled: i === list.length - 1, onclick: () => moveProduct(p, list, i, 1), "aria-label": "تحت" }, "↓"),
      h("button", { class: "mini del", type: "button", onclick: () => { if (confirm(`حذف "${p.name}" نهائيًا؟`)) { S.config.menu.products = S.config.menu.products.filter((x) => x !== p); markDirty(); renderTab(); } } }, "حذف المنتج")
    ),
    h("p", { class: "hint" }, isW ? "الأسعار هنا للكيلو الواحد. العميل بيختار الوزن بالربع كيلو." : "كل صف = حجم بسعره. لو عايز نوعين لحمة اكتب نفس اسم النوع في عمود «النوع» لكل أحجامه."),
    variantRows,
    h("button", { class: "mini", type: "button", onclick: () => {
      p.variants.push(isW ? { id: rid("v"), label: "", price: 0 } : { id: rid("v"), group: p.variants[p.variants.length - 1]?.group || "", label: "", price: 0 });
      markDirty(); renderTab();
    } }, isW ? "＋ نوع لحمة" : "＋ حجم / سعر")
  );
}

/** Resize on the phone first (max 900px JPEG) so uploads stay small and fast. */
async function uploadImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.82));
  if (!blob) throw new Error("مقدرناش نجهز الصورة");
  const r = await api("/admin/image", { method: "POST", raw: blob, headers: { "content-type": "image/jpeg" } });
  return r.url;
}

// --------------------------------------------------------------- settings
function renderSettings() {
  const s = S.config.settings;
  const text = (label, key, opts = {}) =>
    h("label", { class: "field" }, h("span", {}, label),
      h("input", { type: opts.type || "text", value: s[key] ?? "", maxlength: opts.max || "100", inputmode: opts.inputmode, step: opts.step, min: opts.min, oninput: (e) => { s[key] = opts.num ? (e.target.value === "" ? 0 : Number(e.target.value)) : e.target.value; markDirty(); } }));

  const waList = h("div");
  const drawWa = () => {
    clear(waList);
    s.whatsapp.forEach((w, idx) => {
      add(waList, h("div", { class: "vrow w" },
        h("input", { type: "text", value: w.label, maxlength: "30", placeholder: "الاسم (كاشير)", "aria-label": "اسم الرقم", oninput: (e) => { w.label = e.target.value; markDirty(); } }),
        h("input", { type: "tel", value: w.number, maxlength: "18", inputmode: "tel", placeholder: "01xxxxxxxxx", "aria-label": "رقم الواتساب", oninput: (e) => { w.number = e.target.value; markDirty(); } }),
        h("button", { class: "del", type: "button", "aria-label": "حذف", onclick: () => { if (s.whatsapp.length === 1) return toast("لازم رقم واحد على الأقل", "bad"); s.whatsapp.splice(idx, 1); markDirty(); drawWa(); } }, "🗑")
      ));
    });
  };
  drawWa();

  add(contentBox, 
    h("div", { class: "panel" }, h("h3", {}, "🏪 حالة المحل"),
      h("label", { class: "switch" }, h("input", { type: "checkbox", checked: s.isOpen, onchange: (e) => { s.isOpen = e.target.checked; markDirty(); } }), "المحل مفتوح ويستقبل طلبات"),
      text("رسالة لما المحل يكون مقفول", "closedMessage", { max: 120 })),
    h("div", { class: "panel" }, h("h3", {}, "💬 أرقام الواتساب اللي بتستقبل الطلبات"),
      h("p", { class: "hint" }, "اكتب الرقم زي ما هو (010...). لو حطيت أكتر من رقم، العميل بيختار يبعت لأنهي واحد."),
      waList,
      h("button", { class: "mini", type: "button", onclick: () => { if (s.whatsapp.length >= 5) return toast("أقصى حاجة 5 أرقام", "bad"); s.whatsapp.push({ label: "", number: "" }); markDirty(); drawWa(); } }, "＋ إضافة رقم")),
    h("div", { class: "panel" }, h("h3", {}, "📱 المحفظة الإلكترونية"), h("div", { class: "row" }, text("اسم المحفظة", "walletLabel", { max: 30 }), text("رقم المحفظة", "walletNumber", { max: 20, type: "tel", inputmode: "tel" }))),
    h("div", { class: "panel" }, h("h3", {}, "🛵 التوصيل"),
      h("div", { class: "row" },
        text("سعر التوصيل (جنيه)", "deliveryFee", { type: "number", num: true, min: "0", step: "1" }),
        text("توصيل مجاني لو الطلب أكبر من (0 = مقفول)", "freeDeliveryOver", { type: "number", num: true, min: "0", step: "1" }),
        text("أقل قيمة للطلب (0 = بدون حد)", "minOrder", { type: "number", num: true, min: "0", step: "1" }))),
    h("div", { class: "panel" }, h("h3", {}, "🧾 بيانات المحل"),
      text("اسم المحل", "shopName", { max: 40 }), text("الشعار الفرعي", "tagline", { max: 80 }), text("مواعيد العمل", "workingHours", { max: 100 }), text("عنوان المحل", "address", { max: 160 })),
    h("div", { class: "panel" }, h("h3", {}, "🔐 الأمان"),
      h("p", { class: "hint" }, "كلمة سر الأدمن محفوظة على السيرفر (متغير ADMIN_PASSWORD في إعدادات Netlify). لتغييرها: Netlify ← Site configuration ← Environment variables ← ADMIN_PASSWORD ← ثم Deploy تاني. الجلسة بتنتهي بعد 8 ساعات، وبعد 5 محاولات غلط الدخول بيتقفل 15 دقيقة."))
  );
}

boot();
