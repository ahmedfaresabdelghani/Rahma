/**
 * dom.js - tiny shared helpers used by the customer app and the admin panel.
 *
 * SECURITY: the whole UI is built with h() which only ever uses
 * document.createElement / textContent / setAttribute. There is NO innerHTML
 * anywhere in the project, so data coming from the server (product names,
 * descriptions, ...) can never be interpreted as HTML (no XSS).
 */

/** Create an element. h("div", {class:"x", onclick: fn}, "text", childEl, [more]) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "value" || k === "checked" || k === "disabled" || k === "selected") continue; // set after children
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  if (props) {
    if (props.value != null) el.value = props.value;
    if (props.checked) el.checked = true;
    if (props.disabled) el.disabled = true;
  }
  return el;
}

/** Append children to el, flattening arrays and skipping null/false (native append() would print them as text). */
export function add(el, ...children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = (el) => {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
};

/** Number formatting: 1250 -> "1,250" (max 2 decimals). */
export const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** 0.25 -> "ربع كيلو", 0.75 -> "كيلو إلا ربع", 1.5 -> "كيلو ونص", 2 -> "2 كيلو" ... */
export function weightLabel(kg) {
  const whole = Math.floor(kg + 1e-9);
  const frac = Math.round((kg - whole) * 4) / 4;
  const kilo = (n) => (n === 1 ? "كيلو" : `${n} كيلو`);
  if (frac === 0) return kilo(whole);
  if (frac === 0.75) return `${kilo(whole + 1)} إلا ربع`;
  const part = frac === 0.25 ? "ربع" : "نص";
  return whole === 0 ? `${part} كيلو` : `${kilo(whole)} و${part}`;
}

/** Small non-blocking message at the bottom of the screen. */
export function toast(msg, kind = "") {
  let box = document.getElementById("toasts");
  if (!box) {
    box = h("div", { id: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(box);
  }
  const t = h("div", { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.remove(), 3200);
}

/** JSON fetch helper for /api. Throws Error(message) with .status on failure. */
export async function api(path, { method = "GET", body, raw, headers = {} } = {}) {
  const opts = { method, headers: { ...headers }, credentials: "same-origin" };
  if (body !== undefined) {
    opts.headers["content-type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  if (raw !== undefined) opts.body = raw;
  if (method !== "GET") opts.headers["x-requested-with"] = "rahma"; // CSRF marker checked by the server
  let r;
  try {
    r = await fetch("/api" + path, opts);
  } catch {
    const e = new Error("مفيش اتصال بالإنترنت");
    e.status = 0;
    throw e;
  }
  let data = null;
  try {
    data = await r.json();
  } catch {
    /* empty body */
  }
  if (!r.ok) {
    const e = new Error(data?.error || `خطأ ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

/** localStorage wrapper that never throws (private mode, quota, disabled storage). */
export const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  },
};

/** Bottom sheet / modal. Returns {close}. */
export function openSheet(content, { onClose, title } = {}) {
  const prevFocus = document.activeElement;
  const overlay = h("div", { class: "overlay" });
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": title || "نافذة" });
  const closeBtn = h("button", { class: "sheet-close", "aria-label": "إغلاق", type: "button" }, "✕");
  sheet.append(closeBtn, content);
  overlay.append(sheet);
  document.body.append(overlay);
  document.body.classList.add("noscroll");
  requestAnimationFrame(() => overlay.classList.add("show"));

  const close = () => {
    document.removeEventListener("keydown", onKey);
    overlay.classList.remove("show");
    document.body.classList.remove("noscroll");
    setTimeout(() => overlay.remove(), 200);
    if (prevFocus && prevFocus.focus) prevFocus.focus();
    if (onClose) onClose();
  };
  const onKey = (e) => e.key === "Escape" && close();
  document.addEventListener("keydown", onKey);
  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => e.target === overlay && close());
  closeBtn.focus();
  return { close, sheet };
}
