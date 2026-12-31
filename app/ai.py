"""KI über einen OpenAI-kompatiblen Endpunkt: Erfassen per Text oder Essensfoto, Rezept-Zutaten, Nährwerte vom Foto.

Ablauf: Die KI zerlegt eine freie Beschreibung („2 Brötchen mit Käse und Kaffee mit Milch“)
in Lebensmittel mit geschätzter Menge und einem Suchbegriff in der Sprache einer deutschen
Nährwerttabelle. FitPath sucht jeden Begriff in der eigenen Datenbank und schlägt die
besten Treffer vor. Erfasst wird erst, wenn der Nutzer bestätigt.

Nährwerte vom Foto: Die KI liest die Nährwerttabelle einer Packung ab (je 100 g) und füllt
das Formular „Eigenes Lebensmittel“ vor. Gespeichert wird erst, wenn der Nutzer prüft.
Das Modell muss Bilder verstehen (z. B. Claude Haiku/Sonnet, GPT-4o-mini).

Essen vom Foto (Schalter „ai_photo“, Standard aus): wie beim Text, nur schätzt die KI Lebensmittel und
Mengen vom Bild. Wie groß etwas ist, verrät ein Foto allein nicht: Den Maßstab liefert der Durchmesser
des Tellers (vom Nutzer) oder Besteck im Bild. Je schlechter der Maßstab, desto breiter die Spanne.

Datenschutz: An die KI geht nur der eingegebene Text bzw. das Foto (beim Essen dazu Teller-Durchmesser
und Hinweis), sonst nichts aus der App.
Fotos werden nicht gespeichert.
"""

import json
import math
import os
import re
import sqlite3

import httpx2

from . import db, diary, foods

def _env(*names: str, default: str = "") -> str:
    """Erster gesetzter Wert; die alten Namen (LITELLM_…) gelten weiter."""
    for n in names:
        v = os.environ.get(n, "").strip()
        if v:
            return v
    return default


# KI über einen OpenAI-kompatiblen Endpunkt (LiteLLM, OpenRouter, OpenAI, Ollama …).
# Adresse mit oder ohne /v1. Ohne Key ist die KI aus (Ollama: beliebigen Key eintragen).
AI_URL = _env("AI_BASE_URL", "LITELLM_URL", default="http://litellm:4000").rstrip("/")
AI_KEY = _env("AI_API_KEY", "LITELLM_API_KEY")
CHAT_URL = AI_URL + ("/chat/completions" if AI_URL.endswith("/v1") else "/v1/chat/completions")
MODEL_FAST = _env("AI_MODEL_FAST", "FITPATH_MODEL_FAST", default="claude-haiku-5-5")

HEADERS = {"Content-Type": "application/json",
           # schaltet ein Proxy-Plugin für knappe Antworten ab, andere Anbieter ignorieren den Header
           "x-caveman-style": "off"}
if AI_KEY:
    HEADERS["Authorization"] = f"Bearer {AI_KEY}"
try:  # zusätzliche Header als JSON, z. B. {"HTTP-Referer": "https://…"} für OpenRouter
    HEADERS.update({str(k): str(v) for k, v in json.loads(_env("AI_HEADERS", default="{}")).items()})
except (ValueError, AttributeError):
    print("AI_HEADERS ist kein JSON-Objekt, ignoriert", flush=True)


SEARCH_RULE = """- search: Suchbegriff wie in einer deutschen Nährwerttabelle (Bundeslebensmittelschlüssel):
  Grundform, Einzahl, ohne Mengenangabe, Zubereitung dazu, wenn klar.
  Beispiele: "Weizenbrötchen", "Roggenmischbrot", "Gouda", "Butter", "Vollmilch", "Milch fettarm",
  "Kaffee (Getränk)", "Hühnerei gekocht", "Spiegelei", "Teigwaren eifrei gekocht", "Reis gekocht",
  "Kartoffel gekocht", "Hähnchen Brustfilet gebraten", "Apfel roh", "Banane roh", "Joghurt mild",
  "Pils", "Colagetränk", "Pizza Margherita", "Bratwurst", "Pommes frites",
  "Broccoli gekocht", "Erbse grün gekocht", "Tomatensauce", "Bechamelsauce", "Bratensoße dunkel",
  "Joghurt-Dressing", "Essigmarinade für Salat", "Kräutersauce", "Hähnchenbrustfilet paniert".
  Ausgefallene Namen auf das übliche Gericht zurückführen: Chicken Nuggets → "Hähnchenbrustfilet paniert",
  "cremige Soße mit Kräutern" → "Kräutersauce".
  Bei Markenprodukten die Produktart (z. B. "Nuss-Nougat-Creme" statt Markenname).
- product: nur wenn eine Marke genannt oder auf dem Bild eindeutig zu erkennen ist: Marke und Produkt ohne Menge,
  z. B. "Ferrero Nutella", "Bifi Roll", "Ehrmann High Protein Pudding". Sonst null. Nie eine Marke raten.
"""

PARSE_SYSTEM = """Du zerlegst eine Beschreibung von Essen und Trinken in einzelne Lebensmittel.
Antworte ausschließlich mit JSON, ohne Text davor oder danach:
{"meal": "fruehstueck" | "mittag" | "abend" | "snack" | null,
 "items": [{"label": "...", "search": "...", "product": null, "grams": 123}]}

- label: der Teil der Beschreibung mit Menge, z. B. "2 Brötchen", "Schuss Milch".
""" + SEARCH_RULE + """- grams: geschätzte gegessene Menge in Gramm (Getränke: ml ≈ g). Übliche Mengen:
  Brötchen 60, Scheibe Brot 50, Scheibe Toast 25, Scheibe Käse 25, Scheibe Wurst 15, Ei 55,
  Butter fürs Brot 10, Marmelade/Honig 20, Tasse Kaffee 150, Schuss Milch 15, Glas 200,
  Flasche Bier 500, Teller Nudeln gekocht 250, Portion Reis gekocht 200, Kartoffel 80,
  Apfel 150, Banane 120, EL Öl 10, Riegel 50, Stück Kuchen 120, Kugel Eis 60.
- Zusammengesetzte Gerichte in Hauptzutaten zerlegen, wenn es kein übliches Fertiggericht ist.
- meal nur setzen, wenn die Beschreibung es nennt („zum Frühstück“, „mittags“ …), sonst null.
- Wasser, ungesüßter Tee und Gewürze weglassen."""


INGREDIENT_SYSTEM = """Du bekommst die Zutatenliste eines Rezepts, eine Zutat pro Zeile mit Nummer.
Antworte ausschließlich mit JSON: {"items": [{"i": 0, "search": "...", "grams": 123}]}, ein Eintrag je Zeile, gleiche Reihenfolge.
- search: Suchbegriff wie in einer deutschen Nährwerttabelle (Bundeslebensmittelschlüssel), deutsch, Grundform,
  Einzahl, roh, wenn nicht anders angegeben. Beispiele: "Speisezwiebel roh", "Karotte", "Süßkartoffel roh",
  "Hähnchen Schenkel", "Rapsöl", "Gemüsebrühe", "Schlagsahne", "Butter", "Weizenmehl", "Zucker", "Vollmilch".
  Englische Zutaten übersetzen.
- grams: Menge der Zeile in Gramm (Flüssigkeit ml ≈ g). Spannen: Mittelwert. Ohne Menge: übliche Menge für ein Rezept.
  Stückgewichte: Zwiebel 80, Knoblauchzehe 4, Karotte 70, Ei 55, Kartoffel 80, EL 12, TL 5, Prise 0,5."""


async def parse_ingredients(lines: list) -> list:
    """Je Zutat {search, grams} oder leer, Reihenfolge wie die Eingabe."""
    text = "\n".join(f"{i}: {l}" for i, l in enumerate(lines))
    data = extract_json(await _complete(INGREDIENT_SYSTEM, text, max_tokens=1500))
    out = [{} for _ in lines]
    for it in data.get("items") or []:
        try:
            i = int(it.get("i"))
        except (TypeError, ValueError):
            continue
        if 0 <= i < len(out):
            g = it.get("grams")
            out[i] = {"search": str(it.get("search") or "")[:80],
                      "grams": float(g) if isinstance(g, (int, float)) and 0 < g <= 10000 else None}
    return out


def available() -> bool:
    return bool(AI_KEY)


def _add_cost(headers) -> None:
    """Kosten dieser Anfrage in US-Dollar mitzählen. LiteLLM nennt sie im Header, andere Anbieter nicht."""
    try:
        usd = float(headers.get("x-litellm-response-cost", ""))
    except ValueError:
        return
    if not math.isfinite(usd) or usd < 0:
        return
    try:
        with db.connect() as conn:
            conn.execute("INSERT INTO ai_cost (day, usd, calls) VALUES (?, ?, 1) "
                         "ON CONFLICT(day) DO UPDATE SET usd = usd + excluded.usd, calls = calls + 1", (db.today(), usd))
    except sqlite3.Error as exc:      # Zählen darf die Antwort nicht verhindern
        print(f"KI-Kosten nicht gespeichert: {exc}", flush=True)


def costs(conn) -> dict:
    """Summen für heute, diesen Kalendermonat und gesamt (seit der ersten gezählten Anfrage)."""
    day = db.today()

    def total(where: str, *args) -> dict:
        usd, calls = conn.execute(f"SELECT COALESCE(SUM(usd), 0), COALESCE(SUM(calls), 0) FROM ai_cost {where}", args).fetchone()
        return {"usd": usd, "calls": calls}
    return {"today": total("WHERE day = ?", day), "month": total("WHERE day LIKE ?", day[:7] + "-%"), "total": total(""),
            "since": conn.execute("SELECT MIN(day) FROM ai_cost").fetchone()[0]}


async def _complete(system: str, user, max_tokens: int = 700) -> str:
    """user: Text oder OpenAI-Inhaltsliste (Text und Bilder)."""
    async with httpx2.AsyncClient(timeout=httpx2.Timeout(45, connect=10)) as client:
        resp = await client.post(
            CHAT_URL, headers=HEADERS,
            # keine temperature: claude-sonnet-5-5 lehnt Werte ≠ 1 ab
            json={"model": MODEL_FAST, "max_tokens": max_tokens,
                  "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
    if resp.status_code != 200:
        # nur Status und Fehlertyp ins Log: der Antworttext kann die Eingabe (Essen, Foto) wiederholen
        try:
            err = resp.json().get("error")
        except (ValueError, AttributeError):
            err = None
        kind = str(err.get("type") or err.get("code") or "")[:40] if isinstance(err, dict) else ""
        raise RuntimeError(f"LiteLLM {resp.status_code}{f' ({kind})' if kind else ''}")
    _add_cost(resp.headers)
    content = resp.json()["choices"][0].get("message", {}).get("content")
    if isinstance(content, list):
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    return (content or "").strip()


LABEL_SYSTEM = """Du liest Fotos einer Lebensmittelverpackung ab: Nährwerttabelle und/oder Vorderseite.
Antworte ausschließlich mit JSON, ohne Text davor oder danach:
{"name": "...", "brand": "...", "kcal": 0, "kj": 0, "protein": 0, "fat": 0, "satfat": 0, "carbs": 0,
 "sugar": 0, "fiber": 0, "salt": 0, "alcohol_vol": 0, "serving_g": 0, "note": "..."}

- Nährwerte immer aus der Spalte je 100 g bzw. 100 ml, nie je Portion. Gibt es nur Werte je Portion,
  rechne auf 100 g um, wenn die Portionsgröße angegeben ist, und schreib das in note.
- kcal und kj so, wie sie dastehen (eines darf null sein). Komma als Dezimaltrenner beachten ("3,5" = 3.5).
- satfat = "davon gesättigte Fettsäuren", sugar = "davon Zucker", fiber = "Ballaststoffe".
- "< 0,5 g" oder "Spuren": den Zahlenwert ohne Zeichen (0.5) bzw. 0.
- alcohol_vol: Alkohol in % vol, nur bei Getränken mit Angabe.
- serving_g: Portionsgröße in g oder ml, wenn angegeben ("1 Riegel = 40 g" → 40).
- name: Produktbezeichnung auf Deutsch, kurz, ohne Marke (z. B. "Proteinriegel Schoko-Erdnuss"); brand: Marke.
- Was nicht lesbar oder nicht abgebildet ist: null. Nichts erfinden, nichts schätzen.
- note: kurzer deutscher Hinweis nur bei Unsicherheit (unscharf, abgeschnitten, nur je Portion), sonst null."""

LABEL_LIMITS = {"kcal": 900, "protein": 100, "fat": 100, "satfat": 100, "carbs": 100, "sugar": 100,
                "fiber": 100, "salt": 100}


def _num(v):
    if v in (None, ""):
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    m = re.search(r"\d+(?:[.,]\d+)?", str(v))      # "< 0,5 g", "ca. 12" → Zahl
    return float(m.group(0).replace(",", ".")) if m else None


def clean_label(raw: dict) -> dict:
    """KI-Antwort prüfen: Zahlen in Grenzen, kJ → kcal, Alkohol % vol → g, Plausibilität."""
    out = {"name": str(raw.get("name") or "").strip()[:120] or None,
           "brand": str(raw.get("brand") or "").strip()[:80] or None}
    for k, limit in LABEL_LIMITS.items():
        v = _num(raw.get(k))
        out[k] = round(v, 2) if v is not None and 0 <= v <= limit else None
    kj = _num(raw.get("kj"))
    if out["kcal"] is None and kj and 0 < kj <= 3800:
        out["kcal"] = round(kj / 4.184, 1)
    vol = _num(raw.get("alcohol_vol"))
    out["alcohol"] = round(vol * 0.789, 2) if vol and 0 < vol <= 80 else None
    s = _num(raw.get("serving_g"))
    out["serving_g"] = s if s and 0 < s <= 5000 else None
    for part, whole in (("satfat", "fat"), ("sugar", "carbs")):
        if out[part] is not None and out[whole] is not None and out[part] > out[whole] + 0.1:
            out[part] = None                       # „davon“ größer als das Ganze: verlesen
    warn = []
    note = str(raw.get("note") or "").strip()
    if note and note.lower() not in ("null", "none"):
        warn.append(note[:200])
    if out["kcal"] is not None and None not in (out["protein"], out["fat"], out["carbs"]):
        calc = 4 * out["protein"] + 4 * out["carbs"] + 9 * out["fat"] + 2 * (out["fiber"] or 0) + 7 * (out["alcohol"] or 0)
        if abs(calc - out["kcal"]) > max(25, 0.2 * out["kcal"]):
            warn.append(f"kcal passen nicht zu Eiweiß, Fett und Kohlenhydraten (ergibt etwa {round(calc)} kcal) – bitte prüfen.")
    out["found"] = sum(out[k] is not None for k in LABEL_LIMITS)
    out["warnings"] = warn
    return out


async def read_label(images: list) -> dict:
    content = [{"type": "text", "text": "Lies die Angaben von diesen Fotos ab."}]
    content += [{"type": "image_url", "image_url": {"url": url}} for url in images]
    return clean_label(extract_json(await _complete(LABEL_SYSTEM, content, max_tokens=600)))


PHOTO_SYSTEM = """Du schätzt anhand eines Fotos, welche Lebensmittel in welcher Menge auf dem Teller, in der Schüssel oder im Glas sind.
Antworte ausschließlich mit JSON, ohne Text davor oder danach:
{"scale": "teller" | "objekt" | "keiner", "basis": "...",
 "items": [{"label": "...", "search": "...", "product": null, "grams": 123}]}

Wie groß etwas im Bild wirkt, hängt vom Abstand der Kamera ab. Bestimme deshalb zuerst den Maßstab:
- scale "teller": Der Durchmesser ist angegeben und das Geschirr ist im Bild erkennbar. Rechne alle Größen darauf um.
- scale "objekt": Kein Durchmesser, aber etwas mit bekannter Größe ist im Bild: Gabel oder Messer etwa 20 cm,
  Esslöffel 19 cm, Teelöffel 14 cm, Bankkarte 8,6 cm, Getränkedose 12 cm hoch.
- scale "keiner": nichts davon. Dann übliche Portionsgrößen annehmen.
- basis: ein kurzer deutscher Satz, woran du die Größe festmachst, z. B. "Teller 27 cm, Reis bedeckt ein Drittel, etwa 2 cm hoch".

Dann je Lebensmittel Fläche und Höhe schätzen, daraus Volumen und mit der üblichen Dichte das Gewicht.
- label: kurz auf Deutsch, was zu sehen ist, z. B. "Reis", "Hähnchenbrust mit Panade".
""" + SEARCH_RULE + """- grams: geschätzte essbare Menge in Gramm (Getränke: ml ≈ g), ohne Knochen, Schale und Geschirr.
- Zusammengesetzte Gerichte in Hauptzutaten zerlegen, wenn es kein übliches Fertiggericht ist.
- Soße, Dressing, Käse und Fett als eigene Einträge, auch wenn sie nur am Glanz zu erkennen sind.
  Bratfett nicht doppelt zählen, wenn search schon "gebraten" oder "frittiert" enthält.
- Angaben des Nutzers (Gewicht, Zutaten, "nur die Hälfte gegessen") gehen vor dem, was das Bild zeigt.
- Wasser, ungesüßter Tee und Gewürze weglassen. Ist kein Essen zu sehen: "items": []."""

# shortcut: Faustwerte für die Spanne der Menge, mit gewogenen Tellern nachstellen, sobald es welche gibt
PHOTO_SPREAD = {"teller": 0.25, "objekt": 0.35, "keiner": 0.5}


async def read_meal(conn_factory, image: str, plate_cm: float | None, hint: str) -> dict:
    text = f"Durchmesser des Tellers bzw. der Schüssel: {f'{plate_cm:g} cm' if plate_cm else 'nicht angegeben'}."
    if hint:
        text += f"\nAngaben des Nutzers: {hint}"
    parsed = extract_json(await _complete(PHOTO_SYSTEM, [
        {"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": image}}], max_tokens=1200))
    scale = str(parsed.get("scale"))
    if scale not in PHOTO_SPREAD:
        scale = "keiner"
    if scale == "teller" and not plate_cm:       # Teller gesehen, aber die Größe ist nur geraten
        scale = "keiner"
    with conn_factory() as conn:
        data = match_items(conn, parsed)
    return {**await estimate_missing(data), "spread": PHOTO_SPREAD[scale], "scale": scale,
            "basis": str(parsed.get("basis") or "").strip()[:200]}


def extract_json(text: str) -> dict:
    """Erstes JSON-Objekt aus der Antwort (auch wenn es in ```json … ``` steht)."""
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("keine JSON-Antwort")
    return json.loads(m.group(0))


def _brand_hits(conn, text: str, shorten: bool = False) -> list:
    """Markenprodukte zu einer Bezeichnung, ohne Mengenangabe („2 Bifi Roll“). shorten: Findet der volle Name
    nichts, hinten Wörter weglassen, aber mindestens zwei behalten (nur die Marke wäre beliebig)."""
    words = re.sub(r"\b\d[\d.,]*\s*(?:g|kg|ml|l|x|stk|stück)?\b", " ", text, flags=re.I).split()
    while words:
        hits = foods.search_brands(conn, " ".join(words))
        if hits or not shorten or len(words) <= 2:
            return (hits or [])[:3]
        words.pop()
    return []


def match_items(conn, parsed: dict) -> dict:
    """Vorschläge zu den Begriffen der KI: eigene Datenbank und Markenprodukte."""
    out = []
    for it in list(parsed.get("items") or [])[:15]:
        if not isinstance(it, dict):
            continue
        search = str(it.get("search") or it.get("label") or "").strip()[:80]
        try:
            grams = max(1.0, min(float(it.get("grams") or 100), 3000.0))
        except (TypeError, ValueError):
            grams = 100.0
        label = str(it.get("label") or search)[:80]
        # Findet der Suchbegriff der KI nichts, dann mit der Bezeichnung des Nutzers
        hits = (foods.search(conn, search, 5) or foods.search(conn, label, 5)) if search else []
        # Genanntes Markenprodukt zuerst; sonst Marken nur, wenn die Datenbank die Bezeichnung nicht kennt.
        # Vor den eigenen Treffern stehen sie dann nur, wenn es keine gibt oder der beste bloß geschätzt ist.
        named = _brand_hits(conn, str(it.get("product") or "")[:80], shorten=True)
        guess = not hits or hits[0]["brand"] == ESTIMATE_BRAND
        other = _brand_hits(conn, label) if not named and (guess or not foods.search(conn, label, 1)) else []
        hits = named + other + hits if guess else named + hits + other
        out.append({"label": label, "search": search, "grams": round(grams),
                    "candidates": hits})
    meal = parsed.get("meal") if parsed.get("meal") in diary.MEALS else None
    return {"meal": meal, "items": out}


ESTIMATE_BRAND = "KI-Schätzung"
ESTIMATE_SYSTEM = """Du schätzt Nährwerte je 100 g verzehrfertig für Lebensmittel, die in einer deutschen Nährwerttabelle fehlen.
Du bekommst eins pro Zeile mit Nummer. Nimm typische Werte vergleichbarer Produkte im deutschen Handel.
Antworte ausschließlich mit JSON, ein Eintrag je Zeile:
{"items": [{"i": 0, "kcal": 0, "protein": 0, "fat": 0, "satfat": 0, "carbs": 0, "sugar": 0, "fiber": 0, "salt": 0, "alcohol_vol": 0}]}
- Alle Werte in Gramm, kcal passend zu Eiweiß, Fett und Kohlenhydraten. alcohol_vol: % vol, nur bei alkoholischen Getränken.
- Kennst du das Lebensmittel nicht: Zeile weglassen."""


async def estimate_missing(data: dict) -> dict:
    """Ohne Treffer in der Datenbank: Nährwerte von der KI schätzen lassen, als einziger Vorschlag ohne id.
    Die Oberfläche legt ihn erst beim Erfassen als eigenes Lebensmittel an."""
    missing = [it for it in data["items"] if not it["candidates"] and it["label"]]
    if not missing:
        return data
    try:
        lines = "\n".join(f"{i}: {it['label']} ({it['search']})" for i, it in enumerate(missing))
        parsed = extract_json(await _complete(ESTIMATE_SYSTEM, lines, max_tokens=1200))
        for raw in parsed.get("items") or []:
            i, v = raw.get("i"), clean_label(raw)
            # ohne kcal oder mit unstimmigen Werten lieber kein Vorschlag
            if not isinstance(i, int) or not 0 <= i < len(missing) or v["kcal"] is None or v["warnings"]:
                continue
            food = dict.fromkeys(c.strip() for c in foods.FOOD_COLS.split(","))
            food |= {k: v[k] for k in db.NUTRIENTS}
            food |= {"source": "custom", "name": missing[i]["label"], "brand": ESTIMATE_BRAND}
            missing[i]["candidates"] = [foods.as_dict(food)]
    except Exception as exc:          # Zugabe: die übrigen Vorschläge bleiben auch ohne Schätzung nutzbar
        print(f"KI-Schätzung: {exc}", flush=True)
    return data


async def parse_meal(conn_factory, text: str) -> dict:
    parsed = extract_json(await _complete(PARSE_SYSTEM, text))
    with conn_factory() as conn:
        data = match_items(conn, parsed)
    return await estimate_missing(data)
