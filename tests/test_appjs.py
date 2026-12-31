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
  clearTimeout() {}, requestAnimationFrame() {}, matchMedia: () => any, MutationObserver: any, ResizeObserver: any, crypto, console });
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
