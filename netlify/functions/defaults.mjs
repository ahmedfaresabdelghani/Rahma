/**
 * defaults.mjs - the menu and shop settings used the FIRST time the app runs
 * (before the admin saves anything). After the first save from the admin
 * panel, the saved copy in the database wins and this file is ignored.
 *
 * ALL PRICES AND PHONE NUMBERS BELOW ARE PLACEHOLDERS (EGP).
 * Change them from the admin panel (/admin), not from here.
 *
 * Product model
 *   type "fixed"  : customer picks one variant (optionally inside a group such
 *                   as meat type) and a whole-number quantity.
 *   type "weight" : each variant is a meat type with a price PER KG; the
 *                   customer picks a weight in 0.25 kg steps (quarter, half,
 *                   kilo-minus-quarter, kilo and up).
 */
export const DEFAULT_SETTINGS = {
  shopName: "مشويات الرحمة",
  tagline: "حاتي وكبابجي .. على الفحم زي زمان",
  isOpen: true,
  closedMessage: "المحل مقفول دلوقتي، هنفتح قريب إن شاء الله",
  workingHours: "يوميًا من 12 ظهرًا حتى 2 بعد منتصف الليل",
  address: "اكتب عنوان المحل من لوحة التحكم",
  // WhatsApp numbers that receive orders (international format, no +).
  whatsapp: [{ label: "الكاشير", number: "201000000000" }],
  walletLabel: "فودافون كاش",
  walletNumber: "01000000000",
  deliveryFee: 25,
  freeDeliveryOver: 0, // 0 = free delivery disabled
  minOrder: 0, // 0 = no minimum
};

const sizes = (a, b, c) => [
  { label: "ربع كيلو", price: a },
  { label: "نص كيلو", price: b },
  { label: "كيلو", price: c },
];

/** Build variants like  كندوز - ربع كيلو  for products that have meat types. */
const grouped = (groups) => {
  const out = [];
  let n = 1;
  for (const [group, [a, b, c]] of Object.entries(groups)) {
    for (const s of sizes(a, b, c)) out.push({ id: `v${n++}`, group, label: s.label, price: s.price });
  }
  return out;
};

const plain = (rows) => rows.map(([label, price], i) => ({ id: `v${i + 1}`, label, price }));

export const DEFAULT_MENU = {
  categories: [
    { id: "grills", name: "المشويات", icon: "🍢" },
    { id: "chicken", name: "الفراخ", icon: "🍗" },
    { id: "hawawshi", name: "الحواوشي", icon: "🥙" },
    { id: "raw", name: "كفتة نية", icon: "🥩" },
    { id: "sides", name: "الإضافات", icon: "🥗" },
  ],
  products: [
    {
      id: "kofta", cat: "grills", type: "fixed", available: true, img: "/img/kofta.svg",
      name: "كفتة مشوية", desc: "كفتة متبلة على الفحم، اختار نوع اللحمة والحجم",
      variants: grouped({ "كندوز": [150, 290, 560], "ضاني": [210, 410, 800] }),
    },
    {
      id: "kebab", cat: "grills", type: "fixed", available: true, img: "/img/kebab.svg",
      name: "كباب", desc: "مكعبات لحم طازجة مشوية على الفحم",
      variants: plain([["ربع كيلو", 230], ["نص كيلو", 450], ["كيلو", 880]]),
    },
    {
      id: "tarb", cat: "grills", type: "fixed", available: true, img: "/img/tarb.svg",
      name: "طرب", desc: "لحم بالدهن على السيخ، اختار كندوز أو ضاني",
      variants: grouped({ "كندوز": [200, 390, 760], "ضاني": [260, 510, 1000] }),
    },
    {
      id: "shabaka", cat: "grills", type: "fixed", available: true, img: "/img/shabaka.svg",
      name: "مشوية شبكة", desc: "كفتة ملفوفة بالشبكة ومشوية على الفحم",
      variants: plain([["ربع كيلو", 190], ["نص كيلو", 370], ["كيلو", 720]]),
    },
    {
      id: "shish", cat: "grills", type: "fixed", available: true, img: "/img/shish.svg",
      name: "شيش طاووق", desc: "قطع فراخ متبلة مشوية على الفحم مع الخضار",
      variants: plain([["ربع كيلو", 110], ["نص كيلو", 210], ["كيلو", 400]]),
    },
    {
      id: "grilled-chicken", cat: "chicken", type: "fixed", available: true, img: "/img/chicken.svg",
      name: "فراخ مشوية", desc: "فرخة متبلة ومشوية على الفحم لحد ما تدهب",
      variants: plain([["ربع فرخة", 85], ["نص فرخة", 160], ["فرخة كاملة", 300]]),
    },
    {
      id: "hawawshi", cat: "hawawshi", type: "fixed", available: true, img: "/img/hawawshi.svg",
      name: "حواوشي", desc: "عيش مقرمش محشي لحمة مفرومة متبلة",
      variants: plain([["رغيف صغير", 60], ["رغيف كبير", 95]]),
    },
    {
      id: "raw-kofta", cat: "raw", type: "weight", available: true, img: "/img/raw-kofta.svg",
      name: "كفتة نية", desc: "كفتة نية متبلة جاهزة للشوي في البيت، من ربع كيلو وطالع",
      // price per KG
      variants: [{ id: "v1", label: "كندوز", price: 420 }, { id: "v2", label: "ضاني", price: 600 }],
    },
    {
      id: "bread", cat: "sides", type: "fixed", available: true, img: "/img/bread.svg",
      name: "عيش", desc: "عيش بلدي سخن",
      variants: plain([["ربطة (5 أرغفة)", 10]]),
    },
    {
      id: "salad", cat: "sides", type: "fixed", available: true, img: "/img/salad.svg",
      name: "سلطة", desc: "سلطة خضراء طازجة",
      variants: plain([["طبق", 15]]),
    },
    {
      id: "tahini", cat: "sides", type: "fixed", available: true, img: "/img/tahini.svg",
      name: "طحينة", desc: "طحينة بيتي",
      variants: plain([["طبق", 15]]),
    },
  ],
};
