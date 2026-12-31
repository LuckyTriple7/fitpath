"""Rechen- und Speicherlogik aus app.js, ausgeführt mit Node und einer Attrappe statt des Browsers."""

import json
import pathlib
import shutil
import subprocess

import pytest

APP_JS = pathlib.Path(__file__).resolve().parent.parent / "app" / "static" / "app.js"
HARNESS = """
const vm = require("vm"), fs = require("fs");
const any = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : any,
  set: () => true, apply: () => any, construct: () => any });
const ctx = vm.createContext({ document: any, window: any, navigator: { onLine: true }, localStorage: { getItem: () => null, setItem() {} },
  location: { hash: "" }, history: any, addEventListener() {}, fetch: () => new Promise(() => {}), setTimeout() {}, setInterval() {},
  clearTimeout() {}, clearInterval() {}, requestAnimationFrame() {}, matchMedia: () => any, AbortSignal, MutationObserver: any, ResizeObserver: any, crypto, console });
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx);
Promise.resolve(vm.runInContext(process.argv[2], ctx)).then(r => { console.log(JSON.stringify(r)); process.exit(0); });
"""


def js(expr: str):
    if not shutil.which("node"):
        pytest.skip("node fehlt")
    r = subprocess.run(["node", "-e", HARNESS, str(APP_JS), expr], capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def test_parse_num_german():
    cases = {"1.500": 1500, "1.500,5": 1500.5, "12.000": 12000, "1,5": 1.5, "1.5": 1.5, "0.125": 0.125, "1,500": 1.5,
             "150": 150, " 150 g": 150, "82,": 82, ",5": 0.5, "-5": -5, "1/2": None, "12abc": None, "": None, ",": None}
    assert js(f"{json.dumps(list(cases))}.map(parseNum)") == list(cases.values())


FOOD = {"id": 1, "name": "Lachs", "kcal": 180, "protein": 20, "fat": 11, "satfat": 2, "ampel": "yellow", "points_100": 4}


def food_list(food, display="points"):
    return js(f"S = {{ settings: {{ display: '{display}' }} }}, foodList([{json.dumps({**FOOD, **food})}])")


def test_list_shows_points_for_the_amount_next_to_it():
    want = js(f"pointsFor({json.dumps(FOOD)}, 150)")
    assert want > FOOD["points_100"]
    assert f'<span class="val">{want} P<' in food_list({"last_grams": 150})
    assert '<span class="val">4 P<' in food_list({})
    assert '<span class="zero">0 P</span>' in food_list({"zero": True})


def test_list_in_kcal_mode_never_shows_points():
    assert '<span class="val">270 kcal<' in food_list({"last_grams": 150}, "kcal")
    zero = food_list({"zero": True}, "kcal")
    assert "0 P" not in zero and "180 kcal<" in zero


def test_double_tap_saves_once():
    sent = js("""(async () => {
      const sent = []; let done;
      api = (p, o) => { sent.push(o.body.food_id); return new Promise(r => { done = () => r({}); }); };
      const e = () => ({ id: uuid(), food_id: 1, grams: 60, portion: null, meal: "snack", day: "2026-01-01" });
      const first = saveEntry(e()), second = await saveEntry(e());        // zweiter Tipp, solange der erste läuft
      const release = done; saveEntry({ ...e(), food_id: 2 });            // anderes Lebensmittel geht durch
      release(); const ok = await first;
      saveEntry(e());                                                     // danach bewusst noch einmal
      return { sent, ok, second: !!second };
    })()""")
    assert sent == {"sent": [1, 2, 1], "ok": True, "second": False}


# Kleiner Server im Test: SRV(pfad, init) liefert [status, antwort] oder wirft; dazu ein Gerätespeicher
OFFLINE = """
  const mem = {}; localStorage.getItem = k => mem[k] ?? null; localStorage.setItem = (k, v) => { mem[k] = v; };
  localStorage.removeItem = k => { delete mem[k]; };
  let SRV; const calls = [];
  fetch = async (p, i) => { calls.push([i.method, p, i.body && JSON.parse(i.body)]); const [status, body] = await SRV(p, i);
    return { status, ok: status < 300, json: async () => JSON.parse(body) }; };
  const net = () => { throw new TypeError("Failed to fetch"); };
  let shown = ""; toast = m => { shown = m; }; viewToday = () => {};
  const week = (o = {}) => ({ start: "2026-01-05", reserve_points: 5, reserve_kcal: 150, today_left_points: 10, today_left_kcal: 500,
    from_reserve_points: 0, from_reserve_kcal: 0, days: [{ day: "2026-01-07", points: 20, kcal: 900, entries: 1, left_points: 10, left_kcal: 500 }], ...o });
  const state = () => ({ settings: { display: "points" }, today: "2026-01-07", recent: [], overview: { day: "2026-01-07", prev_day: "2026-01-06",
    prev: {}, budget: { points: 30, target: 1400 }, week_plan: {}, week: week(), totals: { points: 20, kcal: 900 },
    entries: [{ id: "alt", day: "2026-01-07", meal: "abend", points: 20, kcal: 900, grams: 100, ts: "2026-01-07T18:00:00Z" }] } });
  S = state();
  const lachs = { id: 1, name: "Lachs", kcal: 180, protein: 20, fat: 11, satfat: 2, ampel: "yellow" };
  const eintrag = (id, g = 150) => ({ ...entryOf(lachs, g), id, food_id: 1, grams: g, portion: null, meal: "mittag", day: S.today });
"""


def offline(body: str):
    return js(f"(async () => {{ {OFFLINE} {body} }})()")


def test_error_kinds_are_told_apart():
    got = offline("""
      const out = {}, cases = { netz: net, wlan: () => [200, "<html>"], proxy: () => [502, "<html>"], ki: () => [502, '{"detail":"KI antwortet nicht"}'],
        kaputt: () => [500, "Internal Server Error"], login: () => [401, "{}"], marken: () => [200, "null"] };
      for (const [k, f] of Object.entries(cases)) { SRV = f;
        try { out[k] = await api("/x"); } catch (e) { out[k] = [e.message, unreachable, loggedOut]; } }
      return out;""")
    offline_ = ["Keine Verbindung zum Server", True, False]
    assert got == {"netz": offline_, "wlan": offline_, "proxy": offline_, "ki": ["KI antwortet nicht", False, False],
                   "kaputt": ["Fehler auf dem Server (500)", False, False], "login": ["Bitte neu anmelden", False, True], "marken": None}


def test_waiting_entry_is_shown_and_counted_until_sent():
    got = offline("""
      const out = {}, view = () => { const o = overview(); return [o.entries.map(e => [e.id, !!e.pending]), o.totals.points, o.week.today_left_points,
        o.week.from_reserve_points, o.week.days[0].entries]; };
      SRV = net; out.netz = await saveEntry(eintrag("a")); out.eins = view();
      SRV = () => [401, "{}"]; out.login = await saveEntry(eintrag("b", 300)); out.zwei = view();
      SRV = () => [500, "x"]; out.kaputt = await saveEntry(eintrag("c")); out.meldung = shown;
      out.p = [entryOf(lachs, 150).points, entryOf(lachs, 300).points]; out.server = S.overview.entries.length;
      calls.length = 0; SRV = () => [200, JSON.stringify(state())]; await flushQueue();
      out.gesendet = calls[0][2].map(e => [e.id, Object.keys(e).sort().join(), !!e.ts]); out.rest = queue().length;
      return out;""")
    a, b = got["p"]
    assert got["netz"] == got["login"] == "wait"
    assert got["eins"] == [[["alt", False], ["a", True]], 20 + a, 10 - a, 0, 2]
    left = 10 - a - b
    assert left < 0 and got["zwei"] == [[["alt", False], ["a", True], ["b", True]], 20 + a + b, left, min(-left, 5), 3]
    assert got["kaputt"] is False and got["meldung"] == "Fehler auf dem Server (500)"      # bleibt im Blatt, wird nicht still aufgehoben
    assert got["server"] == 1 and got["rest"] == 0
    assert got["gesendet"] == [[i, "day,food_id,grams,id,meal,portion,ts", True] for i in ("a", "b")]


def test_nothing_gets_lost_while_sending():
    assert offline("""
      SRV = net; await saveEntry(eintrag("a")); await saveEntry(eintrag("b"));
      let done; SRV = () => new Promise(r => { done = () => r([200, "{}"]); });
      const run = flushQueue(); await null;
      enqueue([eintrag("c"), eintrag("b", 200)]);         // währenddessen: neu erfasst und b geändert
      done(); await run; return queue().map(e => [e.id, e.grams]);""") == [["c", 150], ["b", 200]]


def test_full_storage_is_not_reported_as_saved():
    assert offline("""SRV = net; localStorage.setItem = () => { throw new Error("voll"); };
      return [await saveEntry(eintrag("a")), shown];""") == [False, "Kein Speicherplatz auf dem Gerät, nicht gespeichert"]


def test_delete_waiting_entry_and_edit_known_entry_offline():
    got = offline("""
      const out = {}; SRV = net;
      await saveEntry(eintrag("a")); await deleteEntry("a"); out.weg = queue().length;
      await saveEntry(eintrag("alt", 50)); out.ersetzt = overview().entries.map(e => [e.id, e.grams]); out.ts = queue()[0].ts;
      try { await deleteEntry("alt"); } catch (e) { out.fehler = e.message; }
      out.bleibt = queue().length; return out;""")
    assert got == {"weg": 0, "ersetzt": [["alt", 50]], "ts": "2026-01-07T18:00:00Z", "fehler": "Keine Verbindung zum Server", "bleibt": 1}


def test_saved_meal_offline_becomes_single_entries_with_the_same_ids():
    got = offline("""
      SRV = net; const it = n => ({ ...entryOf(lachs, 100), food_id: n, grams: 100, portion: null, name: "L" + n });
      await logTemplate({ id: "t", name: "Frühstück", items: [it(1), it(2), it(3)] }, "fruehstueck", [1]);
      return { q: queue().map(e => [e.food_id, e.meal, e.name]), gleich: JSON.stringify(calls[0][2].ids) === JSON.stringify(queue().map(e => e.id)), shown };""")
    assert got["q"] == [[1, "fruehstueck", "L1"], [3, "fruehstueck", "L3"]] and got["gleich"]
    assert got["shown"] == "Frühstück erfasst – wird übertragen, sobald der Server erreichbar ist"


def test_other_day_offline_keeps_booking_on_the_shown_day():
    assert offline("""rollDay = s => s; SRV = net; await goDay("2026-01-06"); return [curDay, S.overview.day, shown];""") == [
        None, "2026-01-07", "Keine Verbindung zum Server"]


def test_offline_after_midnight_starts_a_new_day():
    got = offline("""
      const real = Date, at = iso => { Date = class extends real { constructor(...a) { a.length ? super(...a) : super(iso); } }; };
      const roll = iso => { at(iso); const s = rollDay(state()), o = s.overview; Date = real;
        return [s.today, o.day, o.entries.length, o.week.today_left_points, o.week.reserve_points, o.week.start, o.week.days.length]; };
      return [roll("2026-01-07T12:00:00"), roll("2026-01-08T07:00:00"), roll("2026-01-12T07:00:00")];""")
    assert got == [["2026-01-07", "2026-01-07", 1, 10, 5, "2026-01-05", 1], ["2026-01-08", "2026-01-08", 0, 30, 5, "2026-01-05", 1],
                   ["2026-01-12", "2026-01-12", 0, 30, 0, "2026-01-12", 0]]


# Kleine Attrappe für das Blatt: Elemente nach Selektor, dazu ein Verlauf, dessen back() wie die Zurück-Taste wirkt
SHEET = """
  const el = () => ({ hidden: false, style: {}, attributes: [], scrollTop: 0, classList: { toggle() {}, contains: () => true }, setAttribute() {},
    focus() { document.activeElement = this; }, replaceChildren(r) { this.firstElementChild = r; }, querySelector: () => null, querySelectorAll: () => [] });
  const els = {}; document = { createElement: el, body: el(), activeElement: null, querySelectorAll: () => [], querySelector: q => els[q] ??= el() };
  const sheet = $("#sheet"), body = $("#sheet-body"), back = $("#sheet-back"); sheet.hidden = true;
  const stack = [null]; let asked = 0, answer = true; confirm = () => { asked++; return answer; };
  history = { get state() { return stack.at(-1); }, pushState: s => stack.push(s), replaceState: s => { stack[stack.length - 1] = s; },
    back() { stack.pop(); goneBack(stack.at(-1)); } };
  let reloads = 0;
  const search = () => { openSheet("Suche", root => { root.name = "suche"; keepSheet("Zurück zur Suche", () => reloads++); }, true); body.scrollTop = 300; };
  const at = () => [sheet.hidden ? "zu" : body.firstElementChild.innerHTML, !back.hidden, stack.length];
"""


def sheet(body: str):
    return js("(() => {" + SHEET + body + "})()")


def test_back_returns_to_the_same_search_then_closes():
    got = sheet("""search(); const first = body.firstElementChild, out = [at()];
      openSheet("Menge"); out.push(at(), back.textContent);
      openSheet("Menge neu"); out.push(at());                        // z. B. nach „Portion merken“: weiter ein Schritt zurück
      history.back(); out.push(at(), body.firstElementChild === first, body.scrollTop, reloads);
      openSheet("Menge 2"); out.push(at()); history.back(); history.back(); out.push(at());
      return out;""")
    assert got == [["Suche", False, 2], ["Menge", True, 3], "‹ Zurück zur Suche", ["Menge neu", True, 3],
                   ["Suche", False, 2], True, 300, 1, ["Menge 2", True, 3], ["zu", False, 1]]


def test_closed_sheets_leave_no_empty_back_steps():
    assert sheet("""search(); openSheet("Menge"); closeSheet(); const out = [at()[0]];
      history.back(); out.push(at());                                               // gespeichert, dann Zurück: gleich die Seite davor
      openSheet("Liste"); sheetReturn = () => ({ text: "Liste", go() {} }); openSheet("Formular");
      sheetReturn = sheetBack = null; openSheet("Liste"); out.push(at()); history.back(); out.push(at()); return out;""") == [
        "zu", ["zu", True, 1], ["Liste", False, 3], ["zu", False, 1]]


def test_changed_form_asks_before_it_closes():
    got = sheet("""openSheet("Formular", null, false, true); const root = body.firstElementChild, out = [];
      root.isConnected = true; touched(root); answer = false; history.back(); out.push(at(), asked);
      answer = true; history.back(); out.push(at(), asked);
      search(); openSheet("Formular", null, false, true); body.firstElementChild.isConnected = true; touched(body.firstElementChild);
      answer = false; history.back(); out.push(at(), asked);
      closeSheet(); openSheet("Neu"); history.back(); out.push(asked);                // gespeichert: keine Rückfrage, auch später nicht
      return out;""")
    assert got == [["Formular", False, 2], 1, ["zu", False, 1], 2, ["Formular", True, 3], 3, 3]


def test_rows_are_real_buttons():
    row = food_list({})
    assert '<li class="tap"><button type="button" data-food="1">' in row and row.count("<button") == row.count("</button>") == 1


def test_what_is_left_after_this_food():
    got = offline("""const out = [0, 10, 12, 16].map(n => leftText(n)); curDay = "2026-01-06"; out.push(forDay());
      SRV = net; curDay = null; await saveEntry(eintrag("a", 100)); out.push(leftText() === leftTextWith(entryOf(lachs, 100).points));
      S.settings.display = "kcal"; localStorage.removeItem("fp_queue"); out.push(leftText(180.4), leftText(600), forDay()); return out;
      function leftTextWith(p) { const q = mem.fp_queue; delete mem.fp_queue; const t = leftText(p); mem.fp_queue = q; return t; }""")
    assert got == ["noch 10 P übrig", "noch 0 P übrig", "2 P aus der Wochenreserve", "6 P über dem Budget", " für Di., 06.01.", True,
                   "noch 320 kcal übrig", "100 kcal aus der Wochenreserve", ""]


def test_undo_removes_what_was_just_added_and_reports_failure():
    got = offline("""SRV = net; await saveEntry(eintrag("a")); await saveEntry(eintrag("b", 200)); let after = 0; const out = [];
      await undoAdd(["a"], () => after++)[0].fn(); out.push(queue().map(e => e.id), after, shown);
      await undoAdd(["alt"])[0].fn(); out.push(shown); return out;""")
    assert got == [["b"], 1, "", "Keine Verbindung zum Server"]


def test_save_and_continue_reaches_the_kept_search():
    assert sheet("""const got = [];
      openSheet("Suche", () => keepSheet("Zurück zur Suche", () => reloads++, e => { got.push(e); return () => "neu"; }));
      for (const e of ["a", "b"]) { openSheet("Menge"); if (sheetBack.added(e)() !== "neu") return "?"; history.back(); }
      openSheet("Scan"); openSheet("Menge"); const viaScan = !!sheetBack.added; history.back();
      return [got, at(), reloads, viaScan];""") == [["a", "b"], ["Suche", False, 2], 3, True]


def test_portions_read_like_german():
    cases = {"1,5× 1 Stück": "1,5 Stück", "2× 1 Scheibe": "2 Scheiben", "0,5× 1 Scheibe": "0,5 Scheibe", "3× 1 Glas (200 ml)": "3 Gläser (200 ml)",
             "2× 1 Würfel/Ecke": "2× 1 Würfel/Ecke", "2× Mein Becher": "2× Mein Becher", "2× ½ Scheibe": "2× ½ Scheibe", "1 Scheibe": "1 Scheibe", "": ""}
    assert js(f"{json.dumps(list(cases))}.map(portionText)") == list(cases.values())


def test_list_shows_the_usual_portion_instead_of_100_g():
    butter = {"kcal": 740, "satfat": 50, "portions": [{"name": "1 TL (5 g)", "g": 5}, {"name": "1 Scheibe", "g": 10}]}
    row = food_list(butter)
    assert f'<span class="val">{js(f"pointsFor({json.dumps({**FOOD, **butter})}, 5)")} P<' in row and ">1 TL</div>" in row and "je 100 g" not in row
    assert ">normal</div>" in food_list({"source": "eatout", "portions": [{"name": "klein", "g": 200}, {"name": "normal", "g": 300}]})
    assert ">20 g</div>" in food_list({**butter, "last_grams": 20})              # zuletzt gegessene Menge geht vor
    assert 'class="dot' not in row


def test_craving_reports_xp_only_when_saved():
    got = js("(async () => {" + SHEET + """
      const make = document.createElement; document.createElement = () => ({ ...make(), querySelector: q => q === "h2" ? null : els[q] ??= el() });
      S = { settings: {} }; swapCat = []; viewToday = () => {}; celebrate = () => {}; pendingCelebrations = () => []; ringSvg = () => "";
      let ok = false, shown = ""; toast = m => { shown = m; }; const ids = [];
      api = async (p, o) => { if (p === "/api/swaps") return []; ids.push(o.body.id); if (!ok) throw new NetError(); return S; };
      openSOS(); const out = [];
      await $("#sos-ok").onclick(); out.push(shown, sheet.hidden);
      ok = true; await $("#sos-ok").onclick(); out.push(shown, sheet.hidden, ids[0] === ids[1]);
      return out;
    })()""")
    assert got == ["Heißhunger nicht gespeichert: Keine Verbindung zum Server", False, "Durchgehalten · +15 XP 💪", True, True]
