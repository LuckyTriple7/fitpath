"""Markenprodukte bauen: deutsche Produkte aus dem Open-Food-Facts-Export als kleine SQLite-Datei mit Volltextsuche.

    python tools/marken.py marken-v1.db [quelle.parquet]

Läuft wöchentlich auf GitHub (.github/workflows/marken.yml), braucht `duckdb`. DuckDB liest aus der Ferne nur die
benötigten Spalten (rund 500 MB statt 8 GB). Aufbau der Datei: app/brands.py. Daten: Open Food Facts, ODbL.
"""

import math
import os
import sqlite3
import sys
import urllib.request
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import brands, foods  # noqa: E402

SOURCE = "https://huggingface.co/datasets/openfoodfacts/product-database/resolve/main/food.parquet"
MIN_PRODUCTS = 150_000       # weniger heißt: Export kaputt oder Format geändert, dann nichts veröffentlichen
NUTRIENTS = {"kcal": "energy-kcal", "protein": "proteins", "fat": "fat", "satfat": "saturated-fat", "carbs": "carbohydrates",
             "sugar": "sugars", "fiber": "fiber", "alcohol": "alcohol", "salt": "salt"}
FIELDS = ["code", "de", "main", "lang", "brands", "serving", "package", "unit", "scans", *NUTRIENTS]


def direct(url: str) -> str:
    """Weiterleitung einmal auflösen. DuckDB liest in vielen Stücken; ginge jedes über Hugging Face, käme 429."""
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Range": "bytes=0-3", "User-Agent": "FitPath"}), timeout=60) as r:
        if r.read(4) != b"PAR1":
            raise SystemExit("Quelle ist keine Parquet-Datei")
        return r.url


def read(source: str):
    import duckdb
    if source.startswith("https://"):
        source = direct(source)
    name = "list_filter(product_name, lambda x: x.lang = '{}')[1].text"
    cols = ", ".join(f"list_filter(nutriments, lambda x: x.name = '{off}')[1].\"100g\" AS {own}" for own, off in NUTRIENTS.items())
    conn = duckdb.connect()
    if source.startswith("https://"):
        conn.execute("SET allow_asterisks_in_http_paths = true")      # die direkte Adresse enthält ein * in der Signatur
    cur = conn.execute(
        f"SELECT code, {name.format('de')} AS de, {name.format('main')} AS main, lang, brands, serving_quantity, "
        f"product_quantity, product_quantity_unit, unique_scans_n, {cols} FROM read_parquet(?) "
        "WHERE list_contains(countries_tags, 'en:germany') AND obsolete IS NOT TRUE", [source])
    while rows := cur.fetchmany(20_000):
        for r in rows:
            yield dict(zip(FIELDS, r))


def product(r: dict) -> dict | None:
    """Zeile prüfen und auf die Spalten von FitPath bringen. None: unvollständig oder unglaubwürdig."""
    code, german = str(r["code"] or ""), (r["de"] or "").strip()
    if not german and r["lang"] == "de":
        german = (r["main"] or "").strip()
    if not code.isdigit() or not 8 <= len(code) <= 14 or not (german or (r["main"] or "").strip()):
        return None
    if any(r[k] is None for k in ("kcal", "protein", "fat", "carbs")):
        return None
    out = foods.off_map({"product_name": german or r["main"], "brands": r["brands"], "serving_quantity": r["serving"],
                         "product_quantity": r["package"], "product_quantity_unit": r["unit"],
                         "nutriments": {f"{off}_100g": r[own] for own, off in NUTRIENTS.items()}})
    if not all(math.isfinite(out[k]) and out[k] >= 0 for k in NUTRIENTS if out[k] is not None):
        return None
    if out["kcal"] > 950 or out["protein"] + out["fat"] + out["carbs"] > 105:
        return None
    # kcal gegen die Nährwerte: fängt kJ statt kcal, Kommafehler und Werte je Portion ab. Nach unten mehr Luft (Süßstoffe).
    calc = 4 * (out["protein"] + out["carbs"]) + 9 * out["fat"] + 7 * (out["alcohol"] or 0)
    if not .55 * calc - 25 <= out["kcal"] <= 1.25 * calc + 25:
        return None
    for k in NUTRIENTS:
        if out[k] is not None:
            out[k] = round(out[k], 2)
    # Reihenfolge der Treffer: deutscher Name, deutscher Barcode, oft gescannt (weltweit gezählt)
    score = 5 * bool(german) + code.startswith(("40", "41", "42", "43", "44")) + math.log10(1 + max(0, r["scans"] or 0))
    return {**out, "name": " ".join(out["name"].split()), "code": code, "score": score}


def build(rows, path: str, minimum: int = MIN_PRODUCTS) -> int:
    best = {}
    for p in filter(None, map(product, rows)):
        text = foods._norm(f"{p['name']} {p['brand'] or ''}")
        key = (text, round(p["kcal"]))           # dasselbe Produkt in mehreren Packungen: nur das bekannteste
        if key not in best or p["score"] > best[key][0]["score"]:
            best[key] = (p, text)
    items = sorted(best.values(), key=lambda x: (-x[0]["score"], len(x[1]), x[0]["code"]))
    if len(items) < minimum:
        raise SystemExit(f"nur {len(items)} Produkte, erwartet mindestens {minimum}")
    if os.path.exists(path):
        raise SystemExit(f"{path} gibt es schon")
    conn = sqlite3.connect(path)
    names = [c.strip() for c in brands.COLS.split(",")]
    conn.execute("CREATE TABLE p (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, brand TEXT, "
                 + ", ".join(f"{c} REAL" for c in names[3:]) + ")")
    conn.execute("CREATE TABLE info (count INTEGER NOT NULL, date TEXT NOT NULL)")
    conn.execute("CREATE VIRTUAL TABLE s USING fts5(t, content='', detail=none, prefix='2 3', tokenize='unicode61 remove_diacritics 2')")
    seen, n = set(), 0
    for p, text in items:
        if p["code"] in seen:
            continue
        seen.add(p["code"])
        n += 1
        conn.execute(f"INSERT INTO p (id, {brands.COLS}) VALUES (?{', ?' * len(names)})", (n, *(p[c] for c in names)))
        conn.execute("INSERT INTO s (rowid, t) VALUES (?, ?)", (n, text))
    conn.execute("INSERT INTO info VALUES (?, ?)", (n, datetime.now(timezone.utc).date().isoformat()))
    conn.execute("INSERT INTO s (s) VALUES ('optimize')")
    conn.execute(f"PRAGMA user_version = {brands.SCHEMA}")
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    return n


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    print(build(read(sys.argv[2] if len(sys.argv) > 2 else SOURCE), sys.argv[1]), "Produkte")
