"""Markenprodukte für die Suche: Auszug aus Open Food Facts (Deutschland, ODbL) als eigene SQLite-Datei.

Gebaut wird die Datei wöchentlich auf GitHub (tools/marken.py, .github/workflows/marken.yml), weil der volle
Export mehrere GB groß ist. Hier wird sie nur geladen (Prüfung einmal am Tag) und durchsucht, sie liegt
getrennt von den eigenen Daten. In `foods` landet ein Produkt erst, wenn es ausgewählt wird (foods.barcode).
"""

import asyncio
import os
import re
import sqlite3
import zlib
from contextlib import closing

import httpx2

from . import db

SCHEMA = 1            # Aufbau der Datei; steht auch im Dateinamen, damit ältere Versionen ihre behalten
URL = f"https://github.com/LuckyTriple7/fitpath/releases/download/marken/marken-v{SCHEMA}.db.gz"
PATH = os.path.join(db.DATA_DIR, "marken.db")
ETAG = PATH + ".etag"
MAX_BYTES = 300_000_000
EVERY, RETRY = 24 * 3600, 5 * 60
COLS = "code, name, brand, kcal, protein, fat, satfat, carbs, sugar, fiber, alcohol, salt, serving_g, package_g"


def _open(path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def _query(sql: str, args=()) -> list[dict]:
    """Leere Liste, solange die Datei fehlt oder nicht lesbar ist: Die normale Suche läuft ohne sie weiter."""
    if not os.path.exists(PATH):
        return []
    try:
        with closing(_open(PATH)) as conn:
            return [dict(r) for r in conn.execute(sql, args)]
    except sqlite3.Error as exc:
        print(f"Markenprodukte nicht lesbar: {exc}", flush=True)
        return []


def info() -> dict | None:
    rows = _query("SELECT count, date FROM info")
    return rows[0] if rows else None


def by_code(code: str) -> dict | None:
    rows = _query(f"SELECT {COLS} FROM p WHERE code = ?", (code,))
    return rows[0] if rows else None


def search(text: str, limit: int = 15) -> list[dict]:
    """text: schon vereinheitlicht (foods._norm). Alle Wörter müssen vorkommen, ganze Wörter vor Wortanfängen.
    Die Reihenfolge steckt in der Zeilennummer (deutscher Name, oft gescannt), siehe tools/marken.py.
    shortcut: findet keine Wortteile („müsli“ in „Knuspermüsli“), bei Bedarf den Tokenizer „trigram“ nehmen."""
    words = re.findall(r"[^\W_]+", text)[:6]
    if len("".join(words)) < 2:
        return []
    # „Soße“ und „Sauce“ wie in der normalen Suche gleich behandeln
    groups = [{w, w.replace("sosse", "sauce"), w.replace("sauce", "sosse")} for w in words]
    out: dict[str, dict] = {}
    for star in ("", "*"):
        match = " AND ".join("(" + " OR ".join(f'"{w}"{star}' for w in sorted(g)) + ")" for g in groups)
        for row in _query(f"SELECT {COLS} FROM p WHERE id IN (SELECT rowid FROM s WHERE s MATCH ? ORDER BY rowid LIMIT ?) "
                          "ORDER BY id", (match, limit)):
            out.setdefault(row["code"], row)
        if len(out) >= limit:
            break
    return list(out.values())[:limit]


def load() -> bool:
    """Neue Datei holen, wenn es eine gibt. Erst prüfen, dann in einem Schritt austauschen."""
    headers = {"User-Agent": "FitPath"}
    if os.path.exists(PATH) and os.path.exists(ETAG):
        with open(ETAG, encoding="utf-8") as fh:
            headers["If-None-Match"] = fh.read().strip()
    tmp = PATH + ".tmp"
    try:
        with httpx2.stream("GET", URL, headers=headers, timeout=60, follow_redirects=True) as resp:
            if resp.status_code == 304:
                return False
            resp.raise_for_status()
            unzip, size = zlib.decompressobj(31), 0
            with open(tmp, "wb") as out:
                for chunk in resp.iter_raw(256 * 1024):
                    while chunk:                      # stückweise: der Container hat wenig Speicher
                        data = unzip.decompress(chunk, 1024 * 1024)
                        chunk = unzip.unconsumed_tail
                        size += len(data)
                        if size > MAX_BYTES:
                            raise ValueError("Datei zu groß")
                        out.write(data)
                out.write(unzip.flush())
            if not unzip.eof:
                raise ValueError("Datei unvollständig")
            etag = resp.headers.get("etag", "")
        with closing(_open(tmp)) as conn:
            if conn.execute("PRAGMA user_version").fetchone()[0] != SCHEMA or not conn.execute("SELECT count FROM info").fetchone()[0]:
                raise ValueError("falscher Aufbau")
        os.replace(tmp, PATH)
        with open(ETAG, "w", encoding="utf-8") as fh:
            fh.write(etag)
        return True
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


async def loop() -> None:
    await asyncio.sleep(3)
    while True:
        try:
            if await asyncio.to_thread(load):
                print(f"Markenprodukte geladen: {info()}", flush=True)
            wait = EVERY
        except Exception as exc:
            print(f"Markenprodukte nicht geladen, neuer Versuch in 5 Minuten: {type(exc).__name__}: {str(exc)[:200]}", flush=True)
            wait = RETRY
        await asyncio.sleep(wait)
