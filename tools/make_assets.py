#!/usr/bin/env python3
"""
make_assets.py - generates every visual asset of the app (no external images).

Outputs (to the folder given as argv[1], default ./public/img):
  logo.svg, logo-full.svg          brand mark (+ name)
  icon-192.png, icon-512.png,
  icon-maskable-512.png,
  apple-touch-icon.png             PWA / home-screen icons
  kofta.svg kebab.svg tarb.svg shabaka.svg shish.svg chicken.svg
  hawawshi.svg raw-kofta.svg bread.svg salad.svg tahini.svg placeholder.svg

Run:  python3 tools/make_assets.py public/img
Requires: pip install cairosvg   (only needed for the PNG icons)
"""
import pathlib
import random
import sys

OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("public/img")
OUT.mkdir(parents=True, exist_ok=True)
rnd = random.Random(7)  # deterministic output

DEFS = """<defs>
<radialGradient id="bg" cx="50%" cy="40%" r="80%"><stop offset="0" stop-color="#4a3022"/><stop offset="1" stop-color="#1a110c"/></radialGradient>
<radialGradient id="glow" cx="50%" cy="100%" r="70%"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".5"/><stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></radialGradient>
<linearGradient id="meat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c8663a"/><stop offset=".55" stop-color="#8a3a18"/><stop offset="1" stop-color="#55200c"/></linearGradient>
<linearGradient id="chick" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0b45a"/><stop offset=".6" stop-color="#c47d2c"/><stop offset="1" stop-color="#7d4515"/></linearGradient>
<linearGradient id="crust" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2ad62"/><stop offset="1" stop-color="#a8621e"/></linearGradient>
<linearGradient id="raw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0665a"/><stop offset="1" stop-color="#a23530"/></linearGradient>
<linearGradient id="loaf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0d29a"/><stop offset="1" stop-color="#d1a15c"/></linearGradient>
<pattern id="net" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H10M0 0V10" stroke="#f6e2b6" stroke-opacity=".6" stroke-width="1.5" fill="none"/></pattern>
</defs>"""


def embers():
    s = []
    for _ in range(16):
        x, y = rnd.randint(10, 390), rnd.randint(185, 292)
        s.append(f'<circle cx="{x}" cy="{y}" r="{rnd.choice([1.5, 2, 2.5, 3])}" fill="#ff9d3b" opacity="{rnd.choice([.25, .4, .55])}"/>')
    return "".join(s)


def scene(inner, title):
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" role="img" '
        f'aria-label="{title}">{DEFS}<rect width="400" height="300" fill="url(#bg)"/>'
        f'<rect y="150" width="400" height="150" fill="url(#glow)"/>{embers()}{inner}</svg>'
    )


def skewer(x1, y1, x2, y2):
    return (
        f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#c4cad0" stroke-width="4" stroke-linecap="round"/>'
        f'<circle cx="{x2}" cy="{y2}" r="7" fill="none" stroke="#c4cad0" stroke-width="3"/>'
    )


def grill_marks(x, y, w, h, n=3):
    out = []
    step = w / (n + 1)
    for i in range(1, n + 1):
        cx = x + step * i
        out.append(f'<line x1="{cx-5:.1f}" y1="{y+4}" x2="{cx+5:.1f}" y2="{y+h-4}" stroke="#2a1208" stroke-opacity=".45" stroke-width="3" stroke-linecap="round"/>')
    return "".join(out)


# widths of the pieces that sit on a skewer
PIECE_W = {"m": 46, "f": 42, "p": 26, "t": 34, "o": 30, "c": 44}


def piece(kind, x, cy):
    w = PIECE_W[kind]
    if kind == "m":  # meat cube
        return (f'<rect x="{x}" y="{cy-21}" width="{w}" height="42" rx="9" fill="url(#meat)"/>'
                f'<rect x="{x+6}" y="{cy-16}" width="{w-12}" height="5" rx="2.5" fill="#fff" opacity=".16"/>'
                + grill_marks(x, cy - 21, w, 42, 2))
    if kind == "f":  # fat cube (tarb)
        return (f'<rect x="{x}" y="{cy-21}" width="{w}" height="42" rx="9" fill="#f2e1ba" stroke="#b9772f" stroke-width="3"/>'
                f'<rect x="{x+6}" y="{cy-15}" width="{w-12}" height="5" rx="2.5" fill="#fff" opacity=".5"/>')
    if kind == "p":  # green pepper
        return (f'<rect x="{x}" y="{cy-19}" width="{w}" height="38" rx="8" fill="#4f9a2c"/>'
                f'<rect x="{x+5}" y="{cy-14}" width="5" height="26" rx="2.5" fill="#fff" opacity=".25"/>')
    if kind == "t":  # tomato
        return (f'<circle cx="{x+w/2}" cy="{cy}" r="17" fill="#cf3b2c"/>'
                f'<circle cx="{x+w/2-5}" cy="{cy-6}" r="4.5" fill="#fff" opacity=".28"/>')
    if kind == "o":  # onion
        return (f'<rect x="{x}" y="{cy-20}" width="{w}" height="40" rx="12" fill="#eadcf0" stroke="#b99ad0" stroke-width="2.5"/>'
                f'<path d="M{x+8} {cy-12}Q{x+15} {cy}{x+8} {cy+12}" stroke="#b99ad0" stroke-width="2" fill="none"/>')
    # c: chicken cube
    return (f'<rect x="{x}" y="{cy-20}" width="{w}" height="40" rx="9" fill="#e2a24c"/>'
            f'<rect x="{x+6}" y="{cy-15}" width="{w-12}" height="5" rx="2.5" fill="#fff" opacity=".3"/>'
            + grill_marks(x, cy - 20, w, 40, 2))


def loaded_skewer(cy, seq, x0=58):
    s = [skewer(36, cy, 368, cy)]
    x = x0
    for k in seq:
        s.append(piece(k, x, cy))
        x += PIECE_W[k] + 4
    return "".join(s)


def tilt(inner, deg=-8):
    return f'<g transform="rotate({deg} 200 150)">{inner}</g>'


def write(name, content):
    (OUT / name).write_text(content, encoding="utf-8")


# ---------------------------------------------------------------- dishes
def kofta():
    s = []
    for y in (105, 152, 199):
        s.append(skewer(36, y, 368, y))
        s.append(f'<rect x="62" y="{y-19}" width="262" height="38" rx="19" fill="url(#meat)"/>')
        s.append(f'<rect x="80" y="{y-13}" width="226" height="6" rx="3" fill="#fff" opacity=".15"/>')
        for k in range(10):
            x = 86 + k * 24
            s.append(f'<line x1="{x}" y1="{y-14}" x2="{x+9}" y2="{y+14}" stroke="#2a1208" stroke-opacity=".45" stroke-width="3" stroke-linecap="round"/>')
    return scene(tilt("".join(s)), "كفتة مشوية")


def kebab():
    seqs = [list("mmtmmpm"[:6]), list("mpmmtm")]
    inner = loaded_skewer(120, "mmmmmm") + loaded_skewer(190, "mtmpmm")
    return scene(tilt(inner, -6), "كباب مشوي")


def tarb():
    inner = loaded_skewer(105, "mfmfmf") + loaded_skewer(165, "fmfmfm") + loaded_skewer(225, "mfmfmf")
    return scene(tilt(inner, -6), "طرب مشوي")


def shabaka():
    s = []
    for y in (100, 150, 200):
        s.append(skewer(36, y, 368, y))
        s.append(f'<rect x="62" y="{y-21}" width="262" height="42" rx="21" fill="#b9722f"/>')
        s.append(f'<rect x="62" y="{y-21}" width="262" height="42" rx="21" fill="url(#net)"/>')
        s.append(f'<rect x="80" y="{y-15}" width="226" height="6" rx="3" fill="#fff" opacity=".2"/>')
    return scene(tilt("".join(s)), "مشوية شبكة")


def shish():
    inner = loaded_skewer(120, "cpcocpc"[:6]) + loaded_skewer(190, "ctcpco"[:6])
    return scene(tilt(inner, -6), "شيش طاووق")


def chicken():
    s = ['<ellipse cx="200" cy="215" rx="165" ry="52" fill="#6b4a2e"/>',
         '<ellipse cx="200" cy="208" rx="150" ry="44" fill="#835a37"/>',
         '<defs><clipPath id="bodyclip"><ellipse cx="200" cy="150" rx="100" ry="66"/></clipPath></defs>']
    # legs
    for cx, rot in ((112, -35), (288, 35)):
        s.append(f'<g transform="rotate({rot} {cx} 192)"><ellipse cx="{cx}" cy="192" rx="42" ry="20" fill="url(#chick)"/>'
                 f'<rect x="{cx-62 if rot<0 else cx+36}" y="186" width="26" height="12" rx="6" fill="#f4ecdc"/></g>')
    s.append('<ellipse cx="200" cy="150" rx="100" ry="66" fill="url(#chick)"/>')
    s.append('<g clip-path="url(#bodyclip)">')
    for i in range(-3, 9):
        x = 105 + i * 26
        s.append(f'<line x1="{x}" y1="80" x2="{x+40}" y2="230" stroke="#5c2f0d" stroke-opacity=".28" stroke-width="5"/>')
    s.append('</g>')
    s.append('<ellipse cx="178" cy="128" rx="52" ry="22" fill="#fff" opacity=".16"/>')
    s.append('<ellipse cx="270" cy="145" rx="34" ry="20" fill="#b46d22" transform="rotate(25 270 145)"/>')
    s.append('<circle cx="338" cy="205" r="26" fill="#f2d54a"/><circle cx="338" cy="205" r="19" fill="#f8e57e"/>'
             '<path d="M338 186V224M319 205H357M325 191L351 219M351 191L325 219" stroke="#f2d54a" stroke-width="2"/>')
    return scene("".join(s), "فراخ مشوية")


def hawawshi():
    s = ['<ellipse cx="200" cy="222" rx="165" ry="46" fill="#6b4a2e"/>',
         '<rect x="85" y="100" width="215" height="112" rx="30" fill="url(#crust)"/>',
         '<rect x="100" y="112" width="185" height="8" rx="4" fill="#fff" opacity=".2"/>']
    for x in (130, 175, 220):
        s.append(f'<line x1="{x}" y1="104" x2="{x+34}" y2="208" stroke="#7a4310" stroke-opacity=".55" stroke-width="4" stroke-linecap="round"/>')
    # cut piece showing the filling
    s.append('<g transform="rotate(10 295 175)"><rect x="248" y="135" width="104" height="82" rx="16" fill="#c88a40"/>'
             '<rect x="258" y="145" width="84" height="62" rx="10" fill="#7a3b1e"/>')
    for _ in range(18):
        s.append(f'<circle cx="{rnd.randint(264,336)}" cy="{rnd.randint(152,200)}" r="{rnd.choice([2,2.5,3])}" fill="#3a1608"/>')
    s.append('</g>')
    for cx in (92, 128):
        s.append(f'<circle cx="{cx}" cy="238" r="17" fill="#cf3b2c"/><circle cx="{cx}" cy="238" r="11" fill="#e8685a"/>')
    return scene("".join(s), "حواوشي")


def raw_kofta():
    s = ['<g transform="rotate(-4 200 160)"><rect x="50" y="62" width="300" height="190" rx="12" fill="#efe4d0"/>'
         '<rect x="50" y="62" width="300" height="190" rx="12" fill="none" stroke="#cdbb9a" stroke-width="2"/></g>']
    pos = [(78, 118), (78, 168), (78, 218)]
    for x, y in pos:
        s.append(f'<rect x="{x+10}" y="{y-20}" width="220" height="40" rx="20" fill="url(#raw)" transform="rotate(-4 200 160)"/>')
        for k in range(8):
            xx = x + 34 + k * 24
            s.append(f'<line x1="{xx}" y1="{y-12}" x2="{xx+8}" y2="{y+12}" stroke="#fff" stroke-opacity=".22" stroke-width="2" transform="rotate(-4 200 160)"/>')
    for cx, cy, r in ((318, 102, 16), (338, 126, 13), (304, 128, 12), (330, 98, 10)):
        s.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{r}" ry="{r*0.55}" fill="#4e9a3a" transform="rotate({rnd.randint(-40,40)} {cx} {cy})"/>')
    return scene("".join(s), "كفتة نية")


def bread():
    s = []
    for cx, cy in ((150, 190), (250, 190), (200, 140)):
        s.append(f'<ellipse cx="{cx}" cy="{cy}" rx="88" ry="40" fill="#b9863f"/>'
                 f'<ellipse cx="{cx}" cy="{cy-5}" rx="84" ry="36" fill="url(#loaf)"/>'
                 f'<ellipse cx="{cx}" cy="{cy-8}" rx="62" ry="22" fill="#e9c98f" opacity=".7"/>')
        for _ in range(16):
            s.append(f'<circle cx="{cx+rnd.randint(-65,65)}" cy="{cy-5+rnd.randint(-22,22)}" r="{rnd.choice([1.5,2,2.5])}" fill="#a66f2c" opacity=".7"/>')
    return scene("".join(s), "عيش بلدي")


def salad():
    s = ['<circle cx="200" cy="160" r="112" fill="#f4f1ea" stroke="#d8d2c4" stroke-width="4"/>',
         '<circle cx="200" cy="160" r="92" fill="#ece7db"/>']
    for cx, cy, rot in ((160, 130, -30), (240, 125, 25), (200, 190, 5), (150, 185, 60)):
        s.append(f'<ellipse cx="{cx}" cy="{cy}" rx="38" ry="20" fill="#5a9e3a" transform="rotate({rot} {cx} {cy})"/>')
    for cx, cy in ((175, 150), (232, 165), (205, 120), (140, 160)):
        s.append(f'<circle cx="{cx}" cy="{cy}" r="21" fill="#7fb04a"/><circle cx="{cx}" cy="{cy}" r="16" fill="#d3e8a8"/>'
                 f'<circle cx="{cx-5}" cy="{cy-3}" r="2" fill="#97bf5d"/><circle cx="{cx+5}" cy="{cy+4}" r="2" fill="#97bf5d"/>')
    for cx, cy in ((200, 160), (165, 195), (245, 120), (120, 130)):
        s.append(f'<circle cx="{cx}" cy="{cy}" r="19" fill="#d83a2a"/><circle cx="{cx}" cy="{cy}" r="12" fill="#f1735f"/>')
    for cx, cy in ((225, 195), (185, 105)):
        s.append(f'<circle cx="{cx}" cy="{cy}" r="17" fill="none" stroke="#b27ad0" stroke-width="4"/><circle cx="{cx}" cy="{cy}" r="9" fill="none" stroke="#b27ad0" stroke-width="3"/>')
    return scene("".join(s), "سلطة")


def tahini():
    s = ['<ellipse cx="200" cy="205" rx="130" ry="46" fill="#cfc2a6"/>',
         '<ellipse cx="200" cy="190" rx="130" ry="50" fill="#efe6d3"/>',
         '<ellipse cx="200" cy="184" rx="112" ry="40" fill="#e3cf9f"/>',
         '<ellipse cx="200" cy="184" rx="86" ry="28" fill="#ead9ae"/>',
         '<path d="M130 184Q165 164 200 184T270 184" stroke="#d3a63a" stroke-width="5" fill="none" stroke-linecap="round" opacity=".85"/>']
    for _ in range(26):
        s.append(f'<ellipse cx="{rnd.randint(120,280)}" cy="{rnd.randint(165,200)}" rx="2.6" ry="1.4" fill="#fbf3d6"/>')
    for cx, cy, rot in ((258, 160, 30), (272, 172, -20), (245, 172, 80)):
        s.append(f'<ellipse cx="{cx}" cy="{cy}" rx="11" ry="5.5" fill="#4e9a3a" transform="rotate({rot} {cx} {cy})"/>')
    return scene("".join(s), "طحينة")


def placeholder():
    s = ['<circle cx="200" cy="150" r="96" fill="#f4f1ea" stroke="#d8d2c4" stroke-width="4"/>',
         '<circle cx="200" cy="150" r="70" fill="#ece7db"/>',
         '<path d="M104 70V230M96 70V110Q96 124 104 124Q112 124 112 110V70" stroke="#c4cad0" stroke-width="5" fill="none" stroke-linecap="round"/>',
         '<path d="M300 70Q322 110 300 150V230" stroke="#c4cad0" stroke-width="5" fill="none" stroke-linecap="round"/>']
    return scene("".join(s), "صورة المنتج")


# ---------------------------------------------------------------- logo
FLAME = ('<path d="M256 96C292 160 346 188 338 268C331 332 292 378 256 378C220 378 181 332 174 268'
         'C168 214 206 196 214 150C236 168 242 130 256 96Z" fill="url(#fl)"/>'
         '<path d="M256 214C276 246 306 262 300 304C296 336 276 356 256 356C236 356 216 336 212 304'
         'C208 272 238 262 244 236C250 246 252 228 256 214Z" fill="#ffd45a"/>')


def logo_mark(bg=True):
    parts = ['<defs><linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb02e"/>'
             '<stop offset=".55" stop-color="#ee6a1a"/><stop offset="1" stop-color="#c2310f"/></linearGradient>'
             '<radialGradient id="lb" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#3a2a20"/>'
             '<stop offset="1" stop-color="#150e0a"/></radialGradient></defs>']
    if bg:
        parts.append('<rect width="512" height="512" fill="url(#lb)"/>')
    parts.append('<circle cx="256" cy="256" r="196" fill="none" stroke="#f2b134" stroke-width="10"/>'
                 '<circle cx="256" cy="256" r="178" fill="none" stroke="#f2b134" stroke-width="2.5" stroke-opacity=".6"/>')
    # crossed skewers behind the flame
    for x1, y1, x2, y2 in ((128, 168, 384, 424), (384, 168, 128, 424)):
        parts.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#d6dbe0" stroke-width="12" stroke-linecap="round"/>'
                     f'<circle cx="{x1}" cy="{y1}" r="15" fill="none" stroke="#d6dbe0" stroke-width="9"/>')
    # coals
    parts.append('<ellipse cx="256" cy="402" rx="104" ry="20" fill="#2a1a12"/>'
                 '<circle cx="214" cy="398" r="9" fill="#ff7a1a"/><circle cx="252" cy="404" r="10" fill="#ffae3b"/>'
                 '<circle cx="292" cy="398" r="9" fill="#ff7a1a"/>')
    parts.append(FLAME)
    return "".join(parts)


def logo_svg(bg=True):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="مشويات الرحمة">{logo_mark(bg)}</svg>'


def logo_full():
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 640" role="img" aria-label="مشويات الرحمة">'
            + logo_mark(True).replace('<rect width="512" height="512" fill="url(#lb)"/>', '<rect width="512" height="640" fill="url(#lb)"/>')
            + '<text x="256" y="520" text-anchor="middle" font-family="Tajawal, Cairo, Arial, sans-serif" font-size="78" '
              'font-weight="800" fill="#f2b134">مشويات الرحمة</text>'
              '<text x="256" y="574" text-anchor="middle" font-family="Tajawal, Cairo, Arial, sans-serif" font-size="30" '
              'fill="#f5e6c8">حاتي وكبابجي · على الفحم زي زمان</text></svg>')


ASSETS = {
    "kofta.svg": kofta, "kebab.svg": kebab, "tarb.svg": tarb, "shabaka.svg": shabaka, "shish.svg": shish,
    "chicken.svg": chicken, "hawawshi.svg": hawawshi, "raw-kofta.svg": raw_kofta, "bread.svg": bread,
    "salad.svg": salad, "tahini.svg": tahini, "placeholder.svg": placeholder,
}
for fname, fn in ASSETS.items():
    write(fname, fn())

write("logo.svg", logo_svg(True))
write("logo-full.svg", logo_full())

try:
    import cairosvg
    svg = logo_svg(True).encode()
    for size, name in ((192, "icon-192.png"), (512, "icon-512.png"), (512, "icon-maskable-512.png"), (180, "apple-touch-icon.png")):
        cairosvg.svg2png(bytestring=svg, write_to=str(OUT / name), output_width=size, output_height=size)
    # preview sheet used only for visual QA (not shipped in the app)
    print("PNG icons written")
except ImportError:
    print("cairosvg missing - PNG icons skipped (pip install cairosvg)")

print("assets written to", OUT)
