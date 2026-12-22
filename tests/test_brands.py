"""Markenprodukte: Auszug bauen, laden, durchsuchen, beim Auswählen übernehmen."""

import gzip
import os

import httpx2
import pytest

from app import brands, db
from tests.test_recipes_ai import client
from tools import marken


def row(code, name, brand="Testmarke", kcal=250, protein=14, fat=13, carbs=19, **kw):
    return {**dict.fromkeys(marken.FIELDS), "code": code, "de": name, "lang": "de", "brands": brand,
            "kcal": kcal, "protein": protein, "fat": fat, "carbs": carbs, "scans": 1, **kw}


ROWS = [
    row("4000000000101", "Dino-Nuggets", scans=50, package="250", unit="g"),
    row("4000000000102", "Dino-Nuggets", scans=2),                                     # Dublette, weniger bekannt
    row("3000000000103", None, main="Nuggets de Dino", lang="fr", scans=9000),         # kein deutscher Name: weiter hinten
    row("4000000000104", "Kräutersoße", kcal=100, protein=1, fat=8, carbs=6),
    row("4000000000105", "Nuggetsriegel", kcal=400, protein=8, fat=16, carbs=56, scans=90000),
    row("4000000000106", "Nuggets in kJ", kcal=930),                                   # kJ statt kcal
    row("4000000000107", "Nuggets ohne Fett", fat=None),
    row("4000000000108", "Bonbon zuckerfrei Nuggets", kcal=240, protein=0, fat=0, carbs=97),   # Süßstoffe: weniger kcal ist echt
]


@pytest.fixture
def packed(tmp_path, monkeypatch):
    path = tmp_path / "bau.db"
    assert marken.build(ROWS, str(path), minimum=1) == 5
    for name in ("PATH", "ETAG"):
        monkeypatch.setattr(brands, name, str(tmp_path / f"marken.{name}"))
    return gzip.compress(path.read_bytes())


def serve(monkeypatch, *answers):
    answers, asked = list(answers), []

    def handler(req):
        asked.append(req.headers.get("if-none-match"))
        return answers.pop(0)
    real = httpx2.Client
    monkeypatch.setattr(httpx2, "stream", lambda method, url, **kw: real(
        transport=httpx2.MockTransport(handler)).stream(method, url, headers=kw["headers"]))
    return asked


def names(q):
    return [r["name"] for r in brands.search(q)]


def test_build_load_search(packed, monkeypatch):
    assert brands.search("nuggets") == [] and brands.info() is None      # noch nichts geladen
    asked = serve(monkeypatch, httpx2.Response(200, content=iter([packed]), headers={"etag": '"a"'}), httpx2.Response(304))
    assert brands.load() is True and brands.load() is False
    assert asked == [None, '"a"']
    assert brands.info()["count"] == 5
    # ganze Wörter vor Wortanfängen, deutsche Namen vor fremdsprachigen, Dublette und unglaubwürdige Werte weg
    assert names("nuggets") == ["Dino-Nuggets", "Bonbon zuckerfrei Nuggets", "Nuggets de Dino", "Nuggetsriegel"]
    assert names("testm dino nug") == ["Dino-Nuggets", "Nuggets de Dino"]
    assert names("krautersauce") == ["Kräutersoße"]                       # „Sauce“ findet „Soße“
    assert names('"') == names("n") == names("nuggets OR gibtsnicht") == []


@pytest.mark.parametrize("damage", ["cut", "schema", "status"])
def test_bad_download_keeps_old_file(packed, monkeypatch, damage):
    bad = {"cut": httpx2.Response(200, content=iter([packed[:-200]])), "schema": httpx2.Response(200, content=iter([gzip.compress(b"x" * 5000)])),
           "status": httpx2.Response(404)}[damage]
    serve(monkeypatch, httpx2.Response(200, content=iter([packed])), bad)
    brands.load()
    with pytest.raises(Exception):
        brands.load()
    assert brands.info()["count"] == 5 and not os.path.exists(brands.PATH + ".tmp")


def test_pick_saves_without_asking_online(packed, monkeypatch):
    c = client()
    assert c.get("/api/foods/brands", params={"q": "dino"}).json() is None       # noch nicht geladen: die App sagt es
    serve(monkeypatch, httpx2.Response(200, content=iter([packed])))
    brands.load()
    monkeypatch.setattr(httpx2, "get", lambda *a, **kw: (_ for _ in ()).throw(AssertionError("nicht online fragen")))
    with db.connect() as conn:
        conn.execute("DELETE FROM foods WHERE source = 'off'")
    assert c.get("/api/foods/brands", params={"q": "Nuggets de dino"}).json()[0]["name"] == "Nuggets de Dino"
    assert c.get("/api/foods/brands", params={"q": "nuggetsriegel"}).json()[0]["name"] == "Nuggetsriegel"
    hit = c.get("/api/foods/brands", params={"q": "Dino Nuggets"}).json()[0]
    assert hit["code"] == "4000000000101" and "id" not in hit and hit["points_100"] > 0
    food = c.get(f"/api/foods/barcode/{hit['code']}").json()["food"]
    assert food["id"] and food["brand"] == "Testmarke" and food["package_g"] == 250
    # danach in der normalen Suche, nicht mehr doppelt unter den Marken
    assert food["id"] in [f["id"] for f in c.get("/api/foods/search", params={"q": "dino nuggets"}).json()]
    assert hit["code"] not in [f["code"] for f in c.get("/api/foods/brands", params={"q": "dino nuggets"}).json()]
    assert c.get("/api/state").json()["brands"]["count"] == 5
    with db.connect() as conn:
        conn.execute("DELETE FROM foods WHERE source = 'off'")
    c.__exit__(None, None, None)


def test_ai_and_recipe_import_use_brands(packed, monkeypatch):
    from app import ai, recipe_import
    serve(monkeypatch, httpx2.Response(200, content=iter([packed])))
    c = client()
    with db.connect() as conn:
        def first(**it):
            got = ai.match_items(conn, {"items": [{"grams": 90, **it}]})["items"][0]["candidates"]
            return [(f["name"], f["brand"]) for f in got]
        assert first(label="Dino-Nuggets", search="Xyznuggets") == []              # Auszug fehlt: wie bisher
        brands.load()
        # Datenbank kennt es nicht: echtes Produkt statt Schätzung, Menge im Text stört nicht
        assert first(label="2 Dino-Nuggets", search="Xyznuggets")[0] == ("Dino-Nuggets", "Testmarke")
        # genannte Marke zuerst (auch wenn der Name nicht ganz stimmt), BLS-Treffer dahinter
        named = first(label="Reis", search="Reis gekocht", product="Testmarke Dino Nuggets classic")
        assert named[0] == ("Dino-Nuggets", "Testmarke") and any(n.startswith("Reis") for n, _ in named)
        # ohne Marke bleibt BLS vorn, bekannte Bezeichnungen bekommen keine Marken dazu
        assert all(b is None for _, b in first(label="Reis", search="Reis gekocht"))
        assert first(label="Dino-Nuggets", search="Reis gekocht")[0][1] is None
        assert ("Dino-Nuggets", "Testmarke") in first(label="Dino-Nuggets", search="Reis gekocht")
        # eigene, früher geschätzte Werte: echtes Produkt davor
        fid = db_food(conn, "Dino-Nuggets", ai.ESTIMATE_BRAND)
        assert [b for _, b in first(label="Dino-Nuggets", search="Dino-Nuggets")] == ["Testmarke", "Testmarke", ai.ESTIMATE_BRAND]
        conn.execute("DELETE FROM foods WHERE id = ?", (fid,))
        hit = recipe_import.match(conn, "200 g Dino-Nuggets")
        assert hit["use"] and hit["candidates"][0]["code"] == "4000000000101" and hit["grams"] == 200
    c.__exit__(None, None, None)


def db_food(conn, name, brand):
    from app import foods
    return foods.create_custom(conn, {"name": name, "brand": brand, "kcal": 250, "protein": 14, "fat": 13, "carbs": 19})
