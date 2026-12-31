"""Beide Stile (Lebendig, Sachlich) bleiben vollständig: jedes Emoji hat ein Linien-Icon oder ist bewusst
ausgenommen, jedes Icon steckt in icons.svg, Radien laufen über die Variablen in styles.css."""

import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATIC = ROOT / "app" / "static"
APP_JS = (STATIC / "app.js").read_text(encoding="utf-8")
CSS = (STATIC / "styles.css").read_text(encoding="utf-8")
EMOJI = re.compile("[ℹ←-⇿⌀-⏿☀-➿⬀-⯿\U0001F000-\U0001FAFF]")


def emoji_icon() -> dict:
    block = re.search(r"const EMOJI_ICON = \{(.*?)\n\};", APP_JS, re.S).group(1)
    return {k: v for k, v in re.findall(r'"([^"]+)":\s*(?:"([a-z0-9-]+)"|null)', block)}


def emoji_keep() -> set:
    return set(json.loads(re.search(r"const EMOJI_KEEP = new Set\((\[.*?\])\)", APP_JS).group(1)))


def test_every_emoji_has_icon_or_is_kept():
    known = set(emoji_icon()) | emoji_keep()
    files = [STATIC / "app.js", STATIC / "index.html", *sorted((ROOT / "app").glob("*.py"))]
    missing = {}
    for f in files:
        for ch in EMOJI.findall(f.read_text(encoding="utf-8")):
            if ch not in known:
                missing.setdefault(ch, f.name)
    assert not missing, f"Emoji ohne Eintrag in EMOJI_ICON (app.js), Stil „Sachlich“ bedenken: {missing}"


def test_icons_exist_in_sprite():
    sprite = set(re.findall(r'<symbol id="([a-z0-9-]+)"', (STATIC / "icons.svg").read_text(encoding="utf-8")))
    names = {v for v in emoji_icon().values() if v} | set(re.findall(r'icons\.svg#([a-z0-9-]+)"', APP_JS))
    assert names <= sprite, f"fehlen in icons.svg, python tools/icons.py ausführen: {sorted(names - sprite)}"


def palettes() -> dict:
    def tokens(selector):
        return dict(re.findall(r"(--[a-z0-9-]+):\s*(#[0-9a-f]{6})", re.search(re.escape(selector) + r" \{(.*?)\n\}", CSS, re.S).group(1)))
    dark, light = tokens("\n:root"), tokens('\n:root[data-theme="light"]')
    plain, plain_light = tokens('\n:root[data-style="sachlich"]'), tokens('\n:root[data-style="sachlich"][data-theme="light"]')
    return {"lebendig dunkel": dark, "lebendig hell": {**dark, **light}, "sachlich dunkel": {**dark, **plain},
            "sachlich hell": {**dark, **light, **plain, **plain_light}}


def test_text_and_field_contrast():
    """WCAG 2.2 AA: Schrift 4,5:1, Feldränder 3:1, in allen vier Farbwelten."""
    def rgb(h):
        return [int(h[i:i + 2], 16) for i in (1, 3, 5)]

    def mix(a, b, part):
        return [x * part + y * (1 - part) for x, y in zip(a, b)]

    def lum(c):
        return sum(w * (v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for w, v in zip((.2126, .7152, .0722), (x / 255 for x in c)))

    def ratio(a, b):
        hi, lo = sorted((lum(a), lum(b)), reverse=True)
        return (hi + .05) / (lo + .05)

    weak = []
    for name, hexes in palettes().items():
        c = {k[2:]: rgb(v) for k, v in hexes.items()}
        pairs = [("accent-ink", "accent")] + [(k, bg) for k in ("accent", "good", "warn", "bad", "muted") for bg in ("card", "card-2", "bg")] + [("muted", "bg-2")]
        weak += [f"{name}: {a} auf {b} {ratio(c[a], c[b]):.2f}" for a, b in pairs if ratio(c[a], c[b]) < 4.5]
        weak += [f"{name}: Abzeichen {k}" for k in ("good", "warn", "bad") if ratio(c[k], mix(c[k], c["card"], .15)) < 4.5]
        field = mix(c["muted"], c["card"], .75 if "hell" in name else .65)
        if ratio(field, c["card"]) < 3:
            weak.append(f"{name}: Feldrand")
    assert not weak, weak


def test_both_styles_define_same_light_tokens():
    blocks = re.findall(r':root\[data-style="sachlich"\][^{]*\{([^}]*)\}', CSS)
    tokens = [set(re.findall(r"(--[a-z0-9-]+):", b)) for b in blocks]
    dark, light_sys, light = tokens
    assert light_sys == light
    assert light <= dark


def test_radii_use_variables():
    # Feste Radien nur für kleine Details (Legenden, Punkte); alles andere über --radius/--r-md/--r-sm/--r-pill,
    # damit der Stil „Sachlich“ sie zentral umstellen kann
    allowed = {"0", "50%", "2px", "3px", "4px", "8px", "12px"}
    bad = []
    for val in re.findall(r"border-radius:\s*([^;]+);", CSS):
        while re.search(r"\w+\([^()]*\)", val):          # var(...) und calc(...) von innen nach außen entfernen
            val = re.sub(r"\w+\([^()]*\)", "", val)
        parts = val.split()
        bad += [p for p in parts if p not in allowed]
    assert not bad, f"feste Radien, bitte Variablen nehmen: {bad}"


def test_style_assets_are_served():
    from tests.test_api import client
    c = client()
    r = c.get("/icons.svg")
    assert r.status_code == 200 and r.headers["content-type"].startswith("image/svg+xml") and "<symbol" in r.text
    r = c.get("/vendor/inter-latin-wght-5.1.0.woff2")
    assert r.status_code == 200 and r.headers["content-type"] == "font/woff2"
    sw = (STATIC / "sw.js").read_text(encoding="utf-8")
    assert '"/icons.svg"' in sw and '"/vendor/inter-latin-wght-5.1.0.woff2"' in sw     # offline verfügbar
    c.__exit__(None, None, None)
