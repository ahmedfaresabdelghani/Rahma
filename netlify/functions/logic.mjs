/**
 * logic.mjs - pure functions (no I/O): input validation/sanitising and order
 * pricing. Kept separate from api.mjs so it can be unit-tested and reviewed on
 * its own.
 *
 * Security rule applied everywhere in this file:
 *   NEVER trust the client. Every value is type-checked, length-limited and
 *   range-checked; unknown fields are dropped (allow-list approach).
 */

export class ValidationError extends Error {}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
// Product images may only be files shipped with the app or uploaded through
// the admin panel. External URLs are refused (also enforced by the CSP).
const IMG_RE = /^\/(img|api\/img)\/[A-Za-z0-9._-]{1,60}$/;
const CTRL_RE = /[\u0000-\u001f\u007f<>]/g;
const AR_DIGITS = /[٠-٩]/g;

/** Trim, collapse whitespace, strip control chars and angle brackets, cap length. */
export const clean = (v, max) =>
  typeof v === "string" ? v.replace(CTRL_RE, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

const toLatin = (s) => String(s ?? "").replace(AR_DIGITS, (d) => String(d.charCodeAt(0) - 0x660));

const num = (v, { min = 0, max = 100000, label = "القيمة" } = {}) => {
  const n = typeof v === "string" ? Number(toLatin(v).replace(",", ".")) : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new ValidationError(`${label} غير صالحة`);
  return Math.round(n * 100) / 100;
};

const bool = (v) => v === true || v === "true";
const round2 = (n) => Math.round(n * 100) / 100;

/** Normalise an Egyptian/international number to digits only (wa.me format). */
export function normalizePhone(v) {
  let d = toLatin(v).replace(/[^\d]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^01\d{9}$/.test(d)) d = "2" + d; // 010xxxxxxxx -> 2010xxxxxxxx
  else if (/^1\d{9}$/.test(d)) d = "20" + d; // 10xxxxxxxx  -> 2010xxxxxxxx
  if (!/^\d{10,15}$/.test(d)) throw new ValidationError("رقم التليفون غير صالح");
  return d;
}

// ------------------------------------------------------------------ menu
export function sanitizeMenu(input) {
  if (!input || typeof input !== "object") throw new ValidationError("المنيو غير صالح");

  const rawCats = Array.isArray(input.categories) ? input.categories.slice(0, 12) : [];
  const catIds = new Set();
  const categories = rawCats.map((c) => {
    if (!ID_RE.test(c?.id ?? "")) throw new ValidationError("كود قسم غير صالح");
    if (catIds.has(c.id)) throw new ValidationError("كود قسم مكرر");
    catIds.add(c.id);
    return { id: c.id, name: clean(c.name, 40) || "قسم", icon: clean(c.icon, 8) };
  });
  if (!categories.length) throw new ValidationError("لازم يكون في قسم واحد على الأقل");

  const rawProducts = Array.isArray(input.products) ? input.products.slice(0, 200) : [];
  const productIds = new Set();
  const products = rawProducts.map((p) => {
    if (!ID_RE.test(p?.id ?? "")) throw new ValidationError("كود منتج غير صالح");
    if (productIds.has(p.id)) throw new ValidationError("كود منتج مكرر");
    productIds.add(p.id);
    if (!catIds.has(p.cat)) throw new ValidationError("المنتج مربوط بقسم مش موجود");

    const type = p.type === "weight" ? "weight" : "fixed";
    const name = clean(p.name, 60);
    if (!name) throw new ValidationError("اسم المنتج مطلوب");

    const seen = new Set();
    const variants = (Array.isArray(p.variants) ? p.variants.slice(0, 20) : []).map((v, i) => {
      let id = ID_RE.test(v?.id ?? "") ? v.id : `v${i + 1}`;
      while (seen.has(id)) id += "x";
      seen.add(id);
      const label = clean(v?.label, 40);
      if (!label) throw new ValidationError(`اكتب اسم الحجم/النوع للمنتج "${name}"`);
      return {
        id,
        group: type === "weight" ? "" : clean(v?.group, 30),
        label,
        price: num(v?.price, { label: `سعر "${name}"` }),
      };
    });
    if (!variants.length) throw new ValidationError(`المنتج "${name}" محتاج سعر واحد على الأقل`);

    return {
      id: p.id,
      cat: p.cat,
      type,
      name,
      desc: clean(p.desc, 200),
      img: typeof p.img === "string" && IMG_RE.test(p.img) ? p.img : "/img/placeholder.svg",
      available: p.available !== false,
      variants,
    };
  });

  return { categories, products };
}

// -------------------------------------------------------------- settings
export function sanitizeSettings(input) {
  if (!input || typeof input !== "object") throw new ValidationError("الإعدادات غير صالحة");

  const rawNumbers = Array.isArray(input.whatsapp) ? input.whatsapp.slice(0, 5) : [];
  const whatsapp = rawNumbers
    .filter((w) => String(w?.number ?? "").trim() !== "")
    .map((w) => ({ label: clean(w.label, 30) || "الكاشير", number: normalizePhone(w.number) }));
  if (!whatsapp.length) throw new ValidationError("لازم رقم واتساب واحد على الأقل");

  const walletNumber = toLatin(input.walletNumber).replace(/[^\d+\s-]/g, "").trim().slice(0, 20);

  return {
    shopName: clean(input.shopName, 40) || "مشويات الرحمة",
    tagline: clean(input.tagline, 80),
    isOpen: bool(input.isOpen),
    closedMessage: clean(input.closedMessage, 120),
    workingHours: clean(input.workingHours, 100),
    address: clean(input.address, 160),
    whatsapp,
    walletLabel: clean(input.walletLabel, 30) || "محفظة إلكترونية",
    walletNumber,
    deliveryFee: num(input.deliveryFee, { max: 1000, label: "سعر التوصيل" }),
    freeDeliveryOver: num(input.freeDeliveryOver, { max: 100000, label: "حد التوصيل المجاني" }),
    minOrder: num(input.minOrder, { max: 100000, label: "أقل قيمة للطلب" }),
  };
}

// ----------------------------------------------------------------- order
/**
 * Re-price an order on the server from the CURRENT menu. The client only sends
 * product ids / variant ids / quantities - never prices - so a tampered client
 * cannot change what is recorded.
 */
export function priceOrder(menu, settings, input) {
  if (!input || typeof input !== "object") throw new ValidationError("طلب غير صالح");
  if (!Array.isArray(input.items) || input.items.length === 0) throw new ValidationError("السلة فاضية");
  if (input.items.length > 40) throw new ValidationError("عدد الأصناف كبير");

  const type = input.type === "pickup" ? "pickup" : "delivery";
  const pay = input.pay === "wallet" ? "wallet" : "cash";

  const lines = input.items.map((it) => {
    const p = menu.products.find((x) => x.id === it?.pid);
    if (!p || !p.available) throw new ValidationError("في صنف في السلة مش متاح دلوقتي");
    const v = p.variants.find((x) => x.id === it?.vid);
    if (!v) throw new ValidationError(`الحجم المختار لـ "${p.name}" مش موجود`);

    const q = Number(it.qty);
    if (p.type === "weight") {
      if (!Number.isFinite(q) || q < 0.25 || q > 50 || Math.round(q * 4) !== q * 4)
        throw new ValidationError("الوزن غير صالح (بنحسب بالربع كيلو)");
    } else if (!Number.isInteger(q) || q < 1 || q > 50) {
      throw new ValidationError("الكمية غير صالحة");
    }

    return {
      pid: p.id,
      vid: v.id,
      name: p.name,
      variant: p.type === "weight" ? v.label : v.group ? `${v.group} - ${v.label}` : v.label,
      kind: p.type,
      qty: q,
      unit: v.price,
      line: round2(v.price * q),
    };
  });

  const subtotal = round2(lines.reduce((s, l) => s + l.line, 0));
  if (settings.minOrder > 0 && subtotal < settings.minOrder)
    throw new ValidationError(`أقل قيمة للطلب ${settings.minOrder} جنيه`);

  const freeOver = settings.freeDeliveryOver;
  const delivery = type === "delivery" ? (freeOver > 0 && subtotal >= freeOver ? 0 : settings.deliveryFee) : 0;

  return { lines, subtotal, delivery, total: round2(subtotal + delivery), type, pay };
}
