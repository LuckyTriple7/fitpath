"""Life Dashboard Protocol: die MUST-Fälle der offiziellen Testvektoren gegen /api/ingest/health.

Vektoren: github.com/owen282000/life-dashboard-protocol, Tag 1.3.0, vectors/payloads.json
(sha256 260597414a214170ddde4e4b44b23bcf678642f543e7aa8a31e975e6e27edb1c).
Neue Version: Datei ersetzen und VECTORS anpassen.
shortcut: prüft nur die Statuscodes, nicht was FitPath speichert (eigenes DB-Format statt `state`),
bei Bedarf einen Mapper DB → `state` ergänzen.
"""

import base64
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db, ingest, main

VECTORS = Path(__file__).parent / "vectors" / "ldp-1.3.0-payloads.json"
CASES = [c for c in json.loads(VECTORS.read_text(encoding="utf-8"))["cases"] if c["level"] == "must"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_must_case(case):
    db.init()
    with db.connect() as conn:
        for table in ("body", "activity", "ingest_log", "workouts"):
            conn.execute(f"DELETE FROM {table}")
        db.set_setting(conn, "ingest_secret", case["secret"])
    client = TestClient(main.app)
    for i, req in enumerate(case["requests"]):
        ingest._denied.clear()  # die Bremse nach Fehlversuchen soll die Fälle nicht verfälschen
        body = req["body"].encode() if "body" in req else base64.b64decode(req["body_base64"])
        headers = {"Content-Type": "application/json; charset=utf-8"}
        if req["signature"] is not None:
            headers["X-Signature"] = req["signature"]
        status = client.post("/api/ingest/health", content=body, headers=headers).status_code
        want = req["expect"]["status"]
        if req["expect"].get("status_level") == "should":
            continue  # bei MUST zählt hier nur, was gespeichert wird
        ok = 200 <= status < 300 if want == 200 else status == want
        assert ok, f"Anfrage {i}: {status}, erwartet {want} ({case['about']})"
