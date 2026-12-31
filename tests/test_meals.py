"""Gespeicherte Mahlzeiten und Prognose fürs Zielgewicht."""

from datetime import date, timedelta

from app import body, db
from tests.test_recipes_ai import H, client, food


def test_forecast():
    today = date(2026, 11, 20)
    lose = {"mode": "lose", "pace": 0.5}
    f = body.forecast(95, 85, None, lose, today)                  # noch kein Trend: geplantes Tempo
    assert f["basis"] == "plan" and f["weeks"] == 20 and f["date"] == (today + timedelta(days=140)).isoformat()
    f = body.forecast(95, 85, -0.625, lose, today)                # echtes Tempo
    assert f["basis"] == "trend" and f["weeks"] == 16 and not f["capped"]
    f = body.forecast(95, 85, -2.0, lose, today)                  # Anfangs-Wasser: höchstens 1 % pro Woche
    assert f["capped"] and f["per_week"] == 0.95 and f["weeks"] == 11
    assert body.forecast(95, 85, 0.1, lose, today) == {"basis": "trend", "stalled": True}
    assert body.forecast(95, 85, None, {"mode": "lose", "pace": 0.01}, today)["far"]
    assert body.forecast(95, 85, -1.0, {"mode": "keep"}, today) is None
    assert body.forecast(84, 85, -1.0, lose, today) is None       # Ziel schon erreicht


def test_meal_templates():
    c = client()
    with db.connect() as conn:
        conn.execute("DELETE FROM meal_templates")
    brot = food(c, "roggenvollkornbrot")
    butter = food(c, "butter")
    items = [{"food_id": brot["id"], "grams": 100, "portion": "2× 1 Scheibe"}, {"food_id": butter["id"], "grams": 10}]
    assert c.post("/api/templates", headers=H, json={"name": "", "items": items}).status_code == 400
    assert c.post("/api/templates", headers=H, json={"name": "Leer", "items": []}).status_code == 400
    st = c.post("/api/templates", headers=H, json={"name": "Mein Frühstück", "meal": "fruehstueck", "items": items}).json()
    t = st["templates"][0]
    assert t["name"] == "Mein Frühstück" and t["meal"] == "fruehstueck" and len(t["items"]) == 2 and t["points"] > 0
    assert t["points"] == sum(i["points"] for i in t["items"])

    # gleicher Name ersetzt (ergänzen), kein zweiter Eintrag
    st = c.post("/api/templates", headers=H, json={"name": "mein frühstück", "meal": "fruehstueck",
                                                   "items": items + [{"food_id": brot["id"], "grams": 50}]}).json()
    assert len(st["templates"]) == 1 and len(st["templates"][0]["items"]) == 3

    # erfassen, Butter diesmal weglassen
    day = st["today"]
    r = c.post(f"/api/templates/{t['id']}/log", headers=H, json={"meal": "abend", "day": day, "skip": [1]}).json()
    assert len(r["added"]) == 2
    got = [e for e in r["overview"]["entries"] if e["id"] in r["added"]]
    assert {e["meal"] for e in got} == {"abend"} and {e["grams"] for e in got} == {100, 50}
    assert got[0]["portion"] == "2× 1 Scheibe" or got[1]["portion"] == "2× 1 Scheibe"
    assert r["templates"][0]["uses"] == 1
    # ids vom Gerät: kommt nur die Antwort nicht an und das Gerät schickt nochmal, entsteht nichts doppelt
    for _ in range(2):
        r2 = c.post(f"/api/templates/{t['id']}/log", headers=H, json={"meal": "snack", "day": day, "skip": [1], "ids": ["ger-1", "ger-2"]}).json()
    assert r2["added"] == ["ger-1", "ger-2"] and sum(e["id"].startswith("ger-") for e in r2["overview"]["entries"]) == 2
    for i in r2["added"]:
        c.delete(f"/api/log/{i}", headers=H)
    assert c.post(f"/api/templates/{t['id']}/log", headers=H, json={"skip": [0, 1, 2]}).status_code == 400

    # umbenennen, Standard-Mahlzeit entfernen, löschen
    st = c.put(f"/api/templates/{t['id']}", headers=H, json={"name": "Brotzeit", "meal": None, "items": items}).json()
    assert st["templates"][0]["name"] == "Brotzeit" and st["templates"][0]["meal"] is None
    assert c.put("/api/templates/nix", headers=H, json={"name": "x", "items": items}).status_code == 404
    assert c.delete(f"/api/templates/{t['id']}", headers=H).json()["templates"] == []
    assert c.delete(f"/api/templates/{t['id']}", headers=H).status_code == 404
    assert c.post("/api/templates/nix/log", headers=H, json={}).status_code == 404
    c.__exit__(None, None, None)


def test_fit_candidates():
    c = client()
    with db.connect() as conn:
        conn.execute("DELETE FROM meal_templates")
        conn.execute("DELETE FROM food_log")
        conn.execute("UPDATE foods SET fav = 0")
    st = c.get("/api/state").json()
    # nichts gegessen, keine Favoriten: nur der Apfel als 0-Punkte-Vorschlag
    assert [x["name"].split(",")[0].split(" ")[0] for x in st["fits"]] == ["Apfel"] and st["fits"][0]["zero"]
    skyr = food(c, "skyr")
    c.post("/api/log", headers=H, json={"id": "f1", "food_id": skyr["id"], "grams": 150, "meal": "snack"})
    brot = food(c, "roggenvollkornbrot")
    c.put(f"/api/foods/{brot['id']}", headers=H, json={"fav": True})
    c.post("/api/templates", headers=H, json={"name": "Mein Snack", "items": [{"food_id": skyr["id"], "grams": 150}]})
    fits = c.get("/api/state").json()["fits"]
    by = {(x["kind"], x["name"]): x for x in fits}
    s = next(x for x in fits if x["id"] == skyr["id"])
    assert s["grams"] == 150 and s["points"] >= 0 and s["protein"] > 10        # übliche Menge
    b = next(x for x in fits if x["id"] == brot["id"])
    assert b["fav"] and b["grams"] > 0 and b["portion"]                         # Favorit mit erster Portion
    assert ("tpl", "Mein Snack") in by and by[("tpl", "Mein Snack")]["protein"] > 10
    c.__exit__(None, None, None)
