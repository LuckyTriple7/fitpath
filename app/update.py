"""Neue Version? Fragt alle 15 Minuten die GitHub-Releases ab. Aktualisiert wird außerhalb der App (z. B. Dockge)."""

import asyncio
import re

import httpx2

from . import __version__

URL = "https://api.github.com/repos/LuckyTriple7/fitpath/releases?per_page=20"
EVERY = 15 * 60               # GitHub erlaubt ohne Anmeldung 60 Anfragen pro Stunde
_releases: list[dict] = []   # nur im Speicher: Nach einem Update startet der Container ohnehin neu


def _key(version) -> tuple | None:
    m = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", str(version or ""))
    return tuple(map(int, m.groups())) if m else None


def newer(releases, current: str = __version__) -> list[dict]:
    """Alle Versionen über der laufenden, neueste zuerst."""
    out = []
    for r in releases if isinstance(releases, list) else []:
        if not isinstance(r, dict) or r.get("draft") or r.get("prerelease"):
            continue
        key = _key(r.get("tag_name"))
        if key and key > _key(current):
            out.append({"version": ".".join(map(str, key)), "notes": str(r.get("body") or "")[:4000]})
    return sorted(out, key=lambda r: _key(r["version"]), reverse=True)


def available() -> list[dict]:
    return _releases


async def check() -> None:
    global _releases
    async with httpx2.AsyncClient(timeout=15) as client:
        resp = await client.get(URL, headers={"User-Agent": "FitPath", "Accept": "application/vnd.github+json"})
    resp.raise_for_status()
    _releases = newer(resp.json())


async def loop() -> None:
    await asyncio.sleep(10)
    while True:
        try:
            await check()
        except Exception as exc:
            print(f"Update-Prüfung: {type(exc).__name__}", flush=True)
        await asyncio.sleep(EVERY)
