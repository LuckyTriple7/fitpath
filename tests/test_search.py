"""Suche: Alltagsbegriffe finden die BLS-Bezeichnung."""

from app import db, foods


def setup_module():
    db.init()
    with db.connect() as conn:
        foods.ensure_seed(conn)


def top(q):
    with db.connect() as conn:
        return foods.search(conn, q, 3)[0]


def test_everyday_terms():
    assert top("brezel")["name"] == "Laugengebäck mit Hagelsalz"
    assert top("brezel")["portions"][0]["name"] == "1 Brezel"
    assert top("hüttenkäse")["name"].startswith("Körniger Frischkäse")
    assert top("nudeln")["name"] == "Teigwaren eifrei, gekocht"
    assert top("reis")["name"] == "Reis gekocht"
    assert top("hamburger")["name"] == "Hamburger"
    assert top("eis")["name"] == "Vanilleeis"
    assert top("roggenvollkornbrot")["name"].startswith("Roggenvollkornbrot")


def test_grapes_have_portions_not_wine():
    p = top("weintraube")
    assert p["name"].startswith("Weintraube") and p["portions"][0]["name"] == "1 Handvoll"


def test_pizzabroetchen():
    import unicodedata
    # iPhone schickt „ö“ manchmal als o + Trema (NFD); beim Tippen; Bindestrich; oe statt ö
    for q in ("pizzabrötchen", "Pizza Brötchen", unicodedata.normalize("NFD", "Pizzabrötchen"), "Pizzabrötch",
              "Pizzabröt", "Pizza-Brötchen", "Pizzabroetchen"):
        p = top(q)
        assert p["name"].startswith("Pizzabaguette"), (q, p["name"])
    assert top("pizzabrötchen")["portions"][0]["name"] == "1 Pizzabrötchen (Hälfte)"   # nicht „1 Pizza“ (350 g)
    with db.connect() as conn:
        salami = next(f for f in foods.search(conn, "pizza salami", 10) if f["source"] == "bls")
    assert salami["portions"][0]["name"] == "1 Pizza"                                   # echte Pizza unverändert


def test_sosse_finds_sauce():
    assert top("Kräutersoße")["name"].startswith("Kräutersauce")
    assert top("Tomatensoße")["name"].startswith("Tomatensauce")
    assert top("Bratensoße")["name"].startswith("Bratensoße")


def test_search_robust_but_unchanged():
    assert top("Kaese")["name"] == top("Käse")["name"]
    assert top("Brötch")["name"] == top("Brötchen")["name"]
    assert top("pizza")["name"].startswith("Pizza")


def test_egg_parts_are_not_whole_eggs():
    assert top("hühnerei gekocht")["portions"][0] == {"name": "1 Ei (M)", "g": 55}
    for q, name, g in (("hühnerei eigelb, roh", "1 Eigelb", 17), ("hühnerei eiklar, gekocht", "1 Eiklar", 38)):
        assert top(q)["portions"] == [{"name": name, "g": g}]
