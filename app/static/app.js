/* FitPath – Oberfläche (ohne Framework) */
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $("#view");

/* Stil je Gerät: lebendig (bunte Emojis, runde Formen) | sachlich (Linien-Icons, klare Kanten, ruhige Farben).
   Jede neue Oberfläche muss in beiden Stilen passen: Farben, Radien und Schatten nur über die Variablen in
   styles.css, neue Emojis in EMOJI_ICON eintragen (tests/test_style.py prüft das), dann python tools/icons.py. */
function savedStyle() { try { return localStorage.getItem("fp_style") === "sachlich" ? "sachlich" : "lebendig"; } catch (_) { return "lebendig"; } }
document.documentElement.dataset.style = savedStyle();

/* Design je Gerät: system | light | dark (im Browser gespeichert, nicht auf dem Server) */
const THEME_COLOR = { lebendig: { dark: "#0f1115", light: "#f6f5f2" }, sachlich: { dark: "#0e1013", light: "#f4f5f7" } };
function applyTheme(t) {
  const root = document.documentElement, col = THEME_COLOR[root.dataset.style] || THEME_COLOR.lebendig;
  if (t === "light" || t === "dark") root.dataset.theme = t; else delete root.dataset.theme;
  // Statusleiste: bei fester Wahl beide Meta-Tags auf dieselbe Farbe, sonst je nach System
  $$('meta[name="theme-color"]').forEach(m => {
    m.content = col[t] || (m.media.includes("dark") ? col.dark : col.light);
  });
}
function savedTheme() { try { return localStorage.getItem("fp_theme") || "system"; } catch (_) { return "system"; } }
applyTheme(savedTheme());

let S = null;              // Zustand vom Server
let curDay = null;         // angezeigter Tag (null = heute)
let statsRange = 30;
let weightRange = 90;
let sheetCleanup = null;   // z. B. Kamera stoppen

const MEALS = [["fruehstueck", "Frühstück", "🌅"], ["mittag", "Mittag", "🍽️"], ["abend", "Abend", "🌙"], ["snack", "Snacks", "🍎"]];
const MEAL_LABEL = Object.fromEntries(MEALS.map(([k, l]) => [k, l]));
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const AMPEL_LABEL = { green: "leicht (< 1 kcal/g)", yellow: "mittel (1–2,4 kcal/g)", red: "energiedicht (> 2,4 kcal/g)" };

/* ---------- Helfer ---------- */

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const num = new Intl.NumberFormat("de-DE");
const num1 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const numIn = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1, useGrouping: false });  // für Eingabefelder
const pad = n => String(n).padStart(2, "0");
const isPoints = () => S.settings.display !== "kcal";
const unit = () => (isPoints() ? "P" : "kcal");
function fmtVal(points, kcal) { return isPoints() ? `${num.format(points)} P` : `${num.format(Math.round(kcal))} kcal`; }
function fmtValZero(zero, points, kcal) { return zero && isPoints() ? `<span class="zero">0 P</span>` : fmtVal(points, kcal); }
// „1,5× 1 Stück“ als „1,5 Stück“ zeigen; gespeichert bleibt die lange Form, unbekannte Wörter auch
const PLURAL = { Scheibe: "Scheiben", "Stück": "Stück", EL: "EL", TL: "TL", Handvoll: "Handvoll", Portion: "Portionen", Becher: "Becher", Glas: "Gläser",
  Tasse: "Tassen", Teller: "Teller", Schale: "Schalen", Rippe: "Rippen", Riegel: "Riegel", Kugel: "Kugeln", Keks: "Kekse", Ei: "Eier", Eigelb: "Eigelb", Eiklar: "Eiklar",
  Pizza: "Pizzen", "Würstchen": "Würstchen", Bratwurst: "Bratwürste", Apfel: "Äpfel", Birne: "Birnen", Banane: "Bananen", Orange: "Orangen", Mandarine: "Mandarinen",
  Kiwi: "Kiwis", Tomate: "Tomaten", Paprika: "Paprika", Karotte: "Karotten", Kartoffel: "Kartoffeln", Brezel: "Brezeln" };
function portionText(p) {
  const m = /^(\d+(?:,5)?)× 1 ([^\s/]+)( .*)?$/.exec(p || ""), many = m && PLURAL[m[2]];
  return many ? `${m[1]} ${parseNum(m[1]) < 1 ? m[2] : many}${m[3] || ""}` : p || "";
}
// Vorgewählte Portion: beim Teller „normal“ statt „klein“
const stdPortion = f => (f.portions || [])[f.source === "eatout" && f.portions[1] ? 1 : 0];
function fmtG(g) { return `${num1.format(g)} g`; }
// Broteinheiten (12 g KH) oder Kohlenhydrateinheiten (10 g KH), auf halbe Einheiten gerundet.
// "" wenn aus; 0 nur mit zero = true (Vorschau, Tagessumme).
const CARB_UNITS = { be: [12, "BE"], ke: [10, "KE"] };
function carbUnit() { return CARB_UNITS[(S && S.settings || {}).carb_unit] || null; }
function fmtCU(g, zero = false) {
  const u = carbUnit(); if (!u) return "";
  const v = Math.round((g || 0) / u[0] * 2) / 2;
  return v > 0 || zero ? `${num1.format(v)} ${u[1]}` : "";
}
function withCU(text, g, zero) { const cu = fmtCU(g, zero); return cu ? `${text} · ${cu}` : text; }
function fmtSigned(v) { return v > 0 ? `+${num1.format(v)}` : v < 0 ? `−${num1.format(-v)}` : num1.format(0); }
function fmtDay(iso, opts = { weekday: "short", day: "2-digit", month: "2-digit" }) {
  return new Date(iso + "T12:00:00").toLocaleDateString("de-DE", opts);
}
function fmtAgo(iso) {
  if (!iso) return "–";
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 2) return "gerade eben";
  if (min < 60) return `vor ${min} Min`;
  if (min < 1440) return `vor ${Math.round(min / 60)} Std`;
  return new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
}
function addDays(iso, n) { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function uuid() { return crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(16).slice(2); }
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (_) { /* egal */ } }
function store(key, val) { try { if (val === undefined) return JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify(val)); } catch (_) { return null; } }
function mealNow() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  if (h < 10.5) return "fruehstueck";
  if (h < 14.5) return "mittag";
  if (h < 17.5) return "snack";
  if (h < 22) return "abend";
  return "snack";
}
// Eingaben auf Deutsch: „1.500“ ist 1500, „1,5“ und „1.5“ sind 1,5; „1/2“ und „12abc“ sind keine Zahl
function parseNum(v) {
  let s = String(v ?? "").trim().replace(/\s*g$/i, "");
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/.test(s)) s = s.replace(/\./g, "");
  s = s.replace(",", ".");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : null;
}

/* Uhrzeiten immer 24 Stunden (HH:MM). <input type="time"> folgt der Sprache des Browsers
   und zeigt in einem englischen Browser AM/PM – deshalb ein eigenes Textfeld. */
function timeField(id, value, optional = false) {
  return `<input type="text" class="time" id="${id}" value="${esc(value || "")}" inputmode="numeric" maxlength="5" placeholder="${optional ? "aus" : "HH:MM"}" autocomplete="off">`;
}
function normTime(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (!d) return "";
  const [h, m] = d.length <= 2 ? [d, "0"] : d.length === 3 ? [d.slice(0, 1), d.slice(1)] : [d.slice(0, 2), d.slice(2, 4)];
  if (+h > 23 || +m > 59) return null;
  return `${pad(+h)}:${pad(+m)}`;
}
function bindTimes(root) {
  $$("input.time", root).forEach(i => {
    i.addEventListener("input", () => {
      const d = i.value.replace(/\D/g, "").slice(0, 4);
      i.value = d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
      i.classList.toggle("bad", false);
    });
    i.addEventListener("blur", () => { const t = normTime(i.value); if (t != null) i.value = t; i.classList.toggle("bad", t == null); });
  });
}
/* Dezimalzahlen mit Komma oder Punkt, unabhängig von der Browsersprache */
function decField(attrs, value) { return `<input type="text" inputmode="decimal" autocomplete="off" ${attrs} value="${value ?? ""}">`; }

/* Regel für Texte: höchstens ein kurzer Satz sichtbar, Ausführliches zum Aufklappen. Gesundheitshinweise bleiben sichtbar. */
const more = (html, label = "Mehr dazu") => `<details class="more"><summary>${label}</summary><div class="note">${html}</div></details>`;

function toast(msg, ms = 2600, actions = null) {
  const t = $("#toast");
  t.textContent = "";
  const span = document.createElement("span"); span.textContent = msg; t.appendChild(span);
  t.hidden = false;
  $("#say").textContent = msg;             // immer sichtbar für Vorlesen, #toast ist zwischendurch ausgeblendet
  for (const a of [].concat(actions || [])) {
    const b = document.createElement("button");
    b.className = "toast-action"; b.textContent = a.label;
    b.onclick = () => { t.hidden = true; a.fn(); };
    t.appendChild(b); ms = Math.max(ms, 6000);
  }
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

/* Punkte im Browser (gleiche Formel wie app/points.py), für die Vorschau beim Erfassen */
const F = { kcal: 35, satfat: 4, sugar: 10, alcohol: 8, protein: 10, fiber: 5 };
function scaleFood(food, g) {
  const out = {};
  for (const k of ["kcal", "protein", "fat", "satfat", "carbs", "sugar", "fiber", "alcohol", "salt"]) out[k] = (food[k] || 0) * g / 100;
  return out;
}
function rawPoints(n) {
  return Math.max(0, n.kcal / F.kcal + n.satfat / F.satfat + n.sugar / F.sugar + n.alcohol / F.alcohol - n.protein / F.protein - n.fiber / F.fiber);
}
function pointsFor(food, g) {
  if (food.zero) return 0;
  if (food.pts_100 != null) return Math.floor(food.pts_100 * g / 100 + 0.5);  // Gericht
  return Math.floor(rawPoints(scaleFood(food, g)) + 0.5);
}
function ampel(kcal100) { return kcal100 < 100 ? "green" : kcal100 <= 240 ? "yellow" : "red"; }

/* ---------- API ---------- */

class AuthError extends Error { constructor() { super("Bitte neu anmelden"); } }
class NetError extends Error { constructor() { super("Keine Verbindung zum Server"); } }   // auch: App startet gerade neu, WLAN mit Anmeldeseite
const NET_MS = 8000;      // schlechtes Netz: so lange auf Erfassen und Laden warten, dann wie offline
let loggedOut = false, unreachable = false;

function setNet() {
  const el = $("#netstate");
  el.hidden = navigator.onLine && !unreachable && !loggedOut;
  el.textContent = loggedOut ? "abgemeldet" : "offline";
}
const goLogin = () => { closeSheet(); S = null; viewLogin(); };

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", credentials: "same-origin", headers: { "x-fitpath": "1" } };
  if (opts.body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(opts.body); }
  if (opts.timeout && AbortSignal.timeout) init.signal = AbortSignal.timeout(opts.timeout);
  let r, data;                    // data undefined: keine Antwort der App (null ist eine)
  try { r = await fetch(path, init); } catch (_) { /* r fehlt: nicht erreicht */ }
  if (r && r.ok && opts.raw) return r;
  if (r) { try { data = await r.json(); } catch (_) { /* z. B. HTML vom Proxy */ } }
  loggedOut = !!r && r.status === 401;
  unreachable = !r || (data === undefined && (r.ok || [502, 503, 504].includes(r.status)));   // Proxy antwortet, die App nicht
  setNet();
  if (unreachable) throw new NetError();
  if (loggedOut) throw new AuthError();
  if (!r.ok) throw new Error(data && typeof data.detail === "string" ? data.detail : `Fehler auf dem Server (${r.status})`);
  return data;
}

function dayParam() { return curDay && curDay !== (S && S.today) ? `?day=${curDay}` : ""; }

function showUpdate() {
  const upd = (S.update || [])[0];
  $("#app-upd").hidden = !upd;
  if (upd) $("#app-upd").setAttribute("aria-label", `Update auf Version ${upd.version} verfügbar`);
  $('.tabbar [data-tab="mehr"]').classList.toggle("has-upd", !!upd);
}

let bootVersion = null;   // Version des Servers, als diese Seite geladen wurde

async function loadState() {
  try {
    S = await api("/api/state" + dayParam(), { timeout: NET_MS });
    bootVersion = bootVersion || S.version;
    if (!dayParam()) store("fp_state", S);
    if (S.version) $("#app-ver").textContent = "v" + S.version;
    showUpdate();
  } catch (e) {
    const old = S || store("fp_state");
    if (!old || e instanceof AuthError) throw e;
    if (!(e instanceof NetError)) toast(e.message);
    S = rollDay(old);
  }
  return S;
}

// Ohne Server über Mitternacht: leerer neuer Tag, sonst landet das Frühstück auf gestern
function rollDay(s) {
  const n = new Date(), day = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
  if (day <= s.today) return s;
  const o = s.overview, w = o.week, start = addDays(day, -((n.getDay() + 6) % 7)), same = start === w.start;
  const plan = (o.week_plan || {})[day] || null, b = plan || o.budget;
  curDay = null;
  return { ...s, today: day, overview: { ...o, day, prev_day: addDays(day, -1), prev: {}, plan, entries: [], totals: {}, activity: null,
    week: { start, reserve_points: same ? w.reserve_points : 0, reserve_kcal: same ? w.reserve_kcal : 0,
      today_left_points: b.points, today_left_kcal: b.target, from_reserve_points: 0, from_reserve_kcal: 0, days: same ? w.days : [] } } };
}

/* Warteschlange: Einträge, die der Server noch nicht hat (kein Netz, Server weg, abgemeldet). Sie stehen mit Namen und
   Werten auf dem Gerät, Heute rechnet sie mit (overview). Gleiche id = gleicher Eintrag, doppelt senden schadet nicht. */
function queue() { return store("fp_queue") || []; }
const wire = ({ id, food_id, grams, portion, meal, day, ts }) => ({ id, food_id, grams, portion, meal, day, ts });
const flushQueue = () => once("flush", async () => {
  const q = queue();
  if (!q.length) return;
  await api("/api/log", { method: "POST", body: q.map(wire), timeout: NET_MS });
  const sent = new Set(q.map(e => JSON.stringify(e)));               // inzwischen Erfasstes oder Geändertes bleibt
  store("fp_queue", queue().filter(e => !sent.has(JSON.stringify(e))));
});
function enqueue(list) {
  const q = queue(), ids = new Set(list.map(e => e.id));
  const old = id => q.find(x => x.id === id) || S.overview.entries.find(x => x.id === id) || { ts: new Date().toISOString() };
  const next = [...q.filter(x => !ids.has(x.id)), ...list.map(e => ({ ...e, ts: e.ts || old(e.id).ts }))];   // Uhrzeit von jetzt, nicht vom Übertragen
  if (store("fp_queue", next) === null) { toast("Kein Speicherplatz auf dem Gerät, nicht gespeichert"); return false; }
  return "wait";
}
// Wartende Einträge übertragen, Stand neu laden und Heute neu zeichnen
async function sync(tapped = false) {
  try { await flushQueue(); await loadState(); if (unreachable) throw new NetError(); } catch (e) { if (tapped) toast(e.message); }
  if (S && ["", "#heute"].includes(location.hash)) viewToday();
}
const waitText = (ok, text) => ok === "wait" ? `${text} – wird übertragen, sobald ${loggedOut ? "du angemeldet bist" : "der Server erreichbar ist"}` : text;

// Angezeigter Tag samt wartender Einträge; S bleibt der Stand vom Server
function overview() {
  const o = S.overview, had = new Set(o.entries.map(e => e.id));
  const mine = queue().filter(e => e.day === o.day || had.has(e.id));
  if (!mine.length) return o;
  const ids = new Set(mine.map(e => e.id)), add = mine.filter(e => e.day === o.day).map(e => ({ ...e, pending: true }));
  const entries = [...o.entries.filter(e => !ids.has(e.id)), ...add], t = o.totals || {}, w = o.week;
  const more = k => add.reduce((a, e) => a + (+e[k] || 0), 0) - o.entries.reduce((a, e) => a + (ids.has(e.id) ? +e[k] || 0 : 0), 0);
  const p = more("points"), k = more("kcal"), lp = w.today_left_points - p, lk = Math.round(w.today_left_kcal - k);
  const res = (left, r) => Math.min(Math.max(-left, 0), Math.max(r, 0));
  return { ...o, entries, totals: { ...t, points: (t.points || 0) + p, kcal: (t.kcal || 0) + k, carbs: (t.carbs || 0) + more("carbs") },
    week: { ...w, today_left_points: lp, today_left_kcal: lk, from_reserve_points: res(lp, w.reserve_points), from_reserve_kcal: res(lk, w.reserve_kcal),
      days: [...w.days.filter(d => d.day !== o.day), { day: o.day, points: (t.points || 0) + p, kcal: Math.round((t.kcal || 0) + k), entries: entries.length, left_points: lp, left_kcal: lk }] } };
}
// Name und Werte eines Eintrags, damit er auch ohne Server angezeigt werden kann
const entryOf = (f, g) => ({ ...scaleFood(f, g), name: f.name + (f.brand ? ` (${f.brand})` : ""), zero: !!f.zero, points: pointsFor(f, g), ampel: f.ampel });
// Doppeltipp: Läuft derselbe Schreibvorgang schon, passiert beim zweiten Tipp nichts (Ergebnis undefined)
const running = new Set();
async function once(key, fn) {
  if (running.has(key)) return;
  running.add(key);
  try { return await fn(); } finally { running.delete(key); }
}
const saveEntry = e => once(JSON.stringify(["entry", e.food_id, e.grams, e.portion, e.meal, e.day]), () => sendEntry(e));
async function sendEntry(e) {
  e.id = e.id || uuid();
  try {
    S = await api("/api/log", { method: "POST", body: wire(e), timeout: NET_MS });
  } catch (err) {
    if (canWait(err)) return enqueue([e]);
    toast(err.message);
    return false;
  }
  const rest = queue().filter(x => x.id !== e.id);
  store("fp_queue", rest);
  if (rest.length) sync();
  return true;
}
const canWait = err => err instanceof NetError || err instanceof AuthError;
async function deleteEntry(id) {
  const drop = () => store("fp_queue", queue().filter(x => x.id !== id));
  const gone = api(`/api/log/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (queue().some(x => x.id === id) && !S.overview.entries.some(x => x.id === id)) {
    gone.catch(() => {});                 // vielleicht kam er trotz abgebrochener Verbindung an
    return drop();
  }
  S = await gone;
  drop();
}

// Knopf „Rückgängig“ für gerade Erfasstes; after: danach noch etwas neu zeichnen
const undoAdd = (ids, after) => [{ label: "Rückgängig", fn: async () => {
  for (const id of ids) { try { await deleteEntry(id); } catch (e) { toast(e.message); } }
  viewToday(); after && after();
} }];
// Ist auf Heute ein früherer Tag offen, wird dort eingetragen: überall dazusagen
const forDay = () => curDay ? ` für ${fmtDay(curDay)}` : "";
// „noch 12 P übrig“ am angezeigten Tag, wenn add Punkte (oder kcal) dazukommen
function leftText(add = 0) {
  const w = overview().week, P = isPoints(), left = Math.round((P ? w.today_left_points : w.today_left_kcal) - add), n = `${num.format(Math.abs(left))} ${unit()}`;
  return left >= 0 ? `noch ${n} übrig` : `${n} ${-left <= (P ? w.reserve_points : w.reserve_kcal) ? "aus der Wochenreserve" : "über dem Budget"}`;
}

/* ---------- Sheet ---------- */

/* Ein Blatt über der Seite. Zurück-Taste, Escape und „‹ Zurück“ gehen einen Schritt zurück, ✕ und Danebentippen schließen
   ganz. ask: nachfragen, wenn dabei Eingaben verloren gehen. */
let sheetReturn = null;   // vom offenen Blatt gesetzt: () => {text, go}, dann kommen Folgeblätter hierher zurück
let sheetBack = null;     // {text, go} des offenen Folgeblatts
let sheetAsk = false, sheetDirty = false, opener = null;

function openSheet(html, onMount, tall = false, ask = false) {
  const wasOpen = !$("#sheet").hidden, panel = $(".sheet-panel"), body = $("#sheet-body");
  const root = document.createElement("div");         // je Blatt ein eigener Behälter, alte Handler enden mit ihm
  if (wasOpen) sheetBack = sheetReturn ? sheetReturn() : sheetBack;
  else opener = refOf(document.activeElement);
  sheetReturn = null; sheetAsk = ask; sheetDirty = false;
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  root.innerHTML = html;
  body.replaceChildren(root);
  panel.classList.toggle("tall", tall);
  $("#sheet-back").hidden = !sheetBack;
  $("#sheet-back").textContent = sheetBack ? `‹ ${sheetBack.text}` : "";
  $("#sheet").hidden = false;
  document.body.style.overflow = "hidden";
  $$(".topbar, #view, #tabbar").forEach(el => (el.inert = true));       // Fokus und Vorlesen bleiben im Blatt
  if (!wasOpen) history.pushState({ fpSheet: 1 }, "");
  else if (sheetBack && !(history.state || {}).fpBack) history.pushState({ fpSheet: 1, fpBack: 1 }, "");
  body.scrollTop = 0;
  const h = $("h2", root), title = h ? h.textContent.trim() : "Dialog", inHead = h && !sheetBack && h === root.firstElementChild;
  panel.setAttribute("aria-label", title);
  $("#sheet-title").textContent = inHead ? title : "";       // Titel neben ✕, mit „‹ Zurück“ ist dort kein Platz
  if (inHead) h.remove();
  panel.focus({ preventScroll: true });
  onMount && onMount(root);
}
// Dieses Blatt aufheben: Von Folgeblättern kommt man mit Suchwort, Liste und Position hierher zurück
function keepSheet(text, onBack, added = null) {
  sheetReturn = () => {
    const body = $("#sheet-body"), root = body.firstElementChild, top = body.scrollTop, focus = document.activeElement;
    const title = $("#sheet-title").textContent, tall = $(".sheet-panel").classList.contains("tall");
    return { text, added, go: () => {
      openSheet(`<h2>${esc(title)}</h2>`, null, tall);
      body.replaceChildren(root);
      body.scrollTop = top;
      focus.focus({ preventScroll: true });
      keepSheet(text, onBack, added);
      onBack();
    } };
  };
}
// Merkt sich ein Element so, dass es nach dem Neuzeichnen von Heute wiederzufinden ist
function refOf(el) {
  if (!el || el === document.body) return null;
  const a = [...el.attributes].find(x => x.name.startsWith("data-"));
  return el.id ? `#${CSS.escape(el.id)}` : a ? `[${a.name}="${CSS.escape(a.value)}"]` : null;
}
function hideSheet() {
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  $("#sheet").hidden = true;
  sheetReturn = sheetBack = null; sheetDirty = false;
  document.body.style.overflow = "";
  $$(".topbar, #view, #tabbar").forEach(el => (el.inert = false));
  requestAnimationFrame(() => { if ($("#sheet").hidden) ((opener && $(opener)) || view).focus({ preventScroll: true }); });
}
function closeSheet() {
  hideSheet();
  if (history.state && history.state.fpSheet) history.replaceState({ fpDone: 1 }, "");
}
const touched = root => { if (root.isConnected) sheetDirty = true; };       // geändert ohne Tippen, z. B. von der KI ausgefüllt
const mayLeave = () => !sheetDirty || confirm("Eingaben verwerfen?");
function stepBack() {
  const b = sheetBack;
  if (!b) return hideSheet();
  sheetBack = sheetReturn = null;
  b.go();
}
function goneBack(state) {
  if (!$("#sheet").hidden) {
    if (!mayLeave()) return history.pushState({ fpSheet: 1, fpBack: sheetBack ? 1 : 0 }, "");     // bleibt offen: den Schritt wieder anlegen
    stepBack();
  }
  if ($("#sheet").hidden && state && (state.fpDone || state.fpSheet)) history.back();       // Reste geschlossener Blätter überspringen
}
window.addEventListener("popstate", e => goneBack(e.state));
$("#sheet").addEventListener("click", e => { if (e.target.closest("[data-close]") && mayLeave()) closeSheet(); });
$("#sheet-back").onclick = () => history.back();
$("#sheet-body").addEventListener("input", e => { if (sheetAsk && e.target.type !== "search") sheetDirty = true; });
$("#sheet-body").addEventListener("click", e => { if (sheetAsk && e.target.closest(".chip, .stepper button, [data-rm]")) sheetDirty = true; });
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || $("#sheet").hidden || (e.target.type === "search" && e.target.value)) return;   // leert erst das Suchfeld
  e.preventDefault();
  if (sheetBack) history.back(); else if (mayLeave()) closeSheet();
});

// Antippbare Zeile: echter Knopf, damit Tastatur und Vorlesen sie erreichen; extra: weiterer Knopf daneben
const tapRow = (attrs, inner, extra = "") => `<li class="tap"><button type="button" ${attrs}>${inner}</button>${extra}</li>`;

// Chips bleiben einzeilig (fit, Schrift verkleinert fitChips); "scroll" wischt seitlich, "wrap" bricht bei langen Listen um
function chipGroup(name, items, selected, multi = false, cls = "") {
  if (!/\b(scroll|wrap)\b/.test(cls)) cls += " fit";
  return `<div class="chips ${cls}" data-group="${name}" data-multi="${multi ? 1 : 0}" role="group"${/meal$/.test(name) ? ` aria-label="Mahlzeit"` : ""}>` + items.map(([val, label]) =>
    `<button type="button" class="chip${(multi ? (selected || []).map(String).includes(String(val)) : String(selected) === String(val)) ? " on" : ""}" data-val="${esc(val)}">${label}</button>`
  ).join("") + "</div>";
}
function bindChips(root, onChange) {
  $$("[data-group]", root).forEach(g => g.addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    if (g.dataset.multi === "1") b.classList.toggle("on");
    else { $$(".chip", g).forEach(c => c.classList.remove("on")); b.classList.add("on"); }
    queueFit();                                          // fett gesetzter Chip ist breiter
    onChange && onChange(g.dataset.group, chipVal(root, g.dataset.group));
  }));
}
function chipVal(root, name) {
  const g = $(`[data-group="${name}"]`, root);
  if (!g) return null;
  const on = $$(".chip.on", g).map(c => c.dataset.val);
  return g.dataset.multi === "1" ? on : (on[0] ?? null);
}

/* ---------- Router ---------- */

const routes = { heute: viewToday, statistik: viewStats, gewicht: viewWeight, mehr: viewMore, erfolge: viewAchievements };

async function render() {
  const route = (location.hash || "#heute").slice(1).split("?")[0];
  if (!S) {
    try { await loadState(); } catch (e) { return e instanceof AuthError ? viewLogin() : viewError(e); }
    if (queue().length) sync();
  }
  if (route.startsWith("pair=")) {                // QR-Code eines neuen Geräts gescannt
    history.replaceState(null, "", "#heute");
    if (S.settings.onboarded) viewToday();
    return openPairApprove(route.slice(5));
  }
  if (!S.settings.onboarded) { $("#tabbar").hidden = true; return viewOnboarding(); }
  $("#tabbar").hidden = false;
  $("#sos-top").hidden = false;
  if (route === "erfassen" || route === "scannen" || route === "einkauf" || route === "wiegen" || route === "sos") {
    history.replaceState(null, "", "#heute");
    viewToday();
    $$(".tabbar a").forEach(a => a.classList.toggle("active", a.dataset.tab === "heute"));
    if (route === "erfassen") openAdd(mealNow());
    if (route === "scannen") openScan(mealNow());
    if (route === "einkauf") openShop();
    if (route === "wiegen") openWeigh();
    if (route === "sos") openSOS();
    return;
  }
  $$(".tabbar a").forEach(a => a.classList.toggle("active", a.dataset.tab === route));
  (routes[route] || viewToday)();
  celebrate(pendingCelebrations());
}
$("#sos-top").onclick = () => openSOS();
$("#app-upd").onclick = () => window.scrollTo(0, 0);   // schon auf „Mehr“: kein hashchange
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

let pairRun = 0;   // laufende Kopplung auf der Anmeldeseite (neue Nummer = alte stoppt)

function viewLogin() {
  $("#tabbar").hidden = true;
  $("#sos-top").hidden = true;
  const bad = location.search.includes("login=ungueltig");
  const my = ++pairRun;
  view.innerHTML = `
    <div class="card hero mt">
      <h1>Gerät verbinden</h1>
      ${bad ? `<p style="color:var(--bad)">Der Link war abgelaufen oder schon benutzt.</p>` : ""}
      ${queue().length ? `<p class="note">${waitCount()} und werden nach dem Anmelden übertragen.</p>` : ""}
      <div id="pair"><p class="muted">Lade Code …</p></div>
      <details class="more mt"><summary>Erstes Gerät oder kein Gerät zur Hand?</summary>
        <p class="note">Anmeldelink auf dem Server erzeugen und öffnen:</p>
        <p class="linkbox">docker compose exec fitpath python -m app.cli link Handy</p></details>
    </div>`;
  let rid = null, until = 0, tick = null;
  const alive = () => my === pairRun && $("#pair");
  const start = async () => {
    if (!alive()) return;
    let r;
    try { r = await api("/api/pair/start", { method: "POST", body: {} }); }
    catch (e) { if (alive()) $("#pair").innerHTML = `<p style="color:var(--bad)">${esc(e.message)}</p><button class="btn" id="pair-retry">Nochmal</button>`;
      $("#pair-retry") && ($("#pair-retry").onclick = start); return; }
    if (!alive()) return;
    rid = r.rid; until = Date.now() + r.seconds * 1000;
    $("#pair").innerHTML = `<p class="muted">Auf einem schon verbundenen Gerät unter <b>Mehr → Geräte → QR scannen</b> diesen Code scannen<br>oder über <b>Code eingeben</b> diese Zahl eintippen:</p>
      <div class="pair-qr">${r.qr_svg}</div>
      <div class="pair-code">${r.code.slice(0, 3)} ${r.code.slice(3)}</div>
      <p class="note" id="pair-left"></p>`;
  };
  const poll = async () => {
    if (!alive()) return clearInterval(tick);
    const left = Math.max(0, Math.round((until - Date.now()) / 1000));
    $("#pair-left") && ($("#pair-left").textContent = `Wartet auf Freigabe … neuer Code in ${Math.floor(left / 60)}:${pad(left % 60)}`);
    if (!rid) return;
    if (!left) { rid = null; return start(); }
    let r;
    try { r = await api("/api/pair/poll", { method: "POST", body: { rid } }); } catch (_) { return; }
    if (!alive()) return;
    if (r.status === "approved") {
      clearInterval(tick); pairRun++;
      history.replaceState(null, "", "/#heute");
      S = null; toast("Verbunden ✅"); render();
    } else if (r.status === "denied") { rid = null; toast("Abgelehnt"); start(); }
    else if (r.status === "expired") { rid = null; start(); }
  };
  start();
  tick = setInterval(poll, 2000);
}

async function openPairApprove(code) {
  code = String(code || "").replace(/\D/g, "");
  let info;
  try { info = await api(`/api/pair/${code}`); } catch (e) { return toast(e.message); }
  openSheet(`<h2>🔗 Gerät verbinden?</h2>
    <p><b>${esc(info.label)}</b> möchte sich verbinden (Code ${code.slice(0, 3)} ${code.slice(3)}, angefragt vor ${info.age_s < 60 ? `${info.age_s} s` : `${Math.round(info.age_s / 60)} min`}).</p>
    ${info.same_ip ? `<p class="note">Aus demselben Netz wie dieses Gerät.</p>`
      : `<p><span class="pill warn">Andere Adresse${info.ip ? ": " + esc(info.ip) : ""}</span></p>
         <p class="note">Das neue Gerät ist in einem anderen Netz (z. B. Mobilfunk statt WLAN). Hat dir jemand diesen Code geschickt oder vorgelesen: <b>ablehnen</b>.</p>`}
    <p class="note">Nur zulassen, wenn du das gerade selbst bist und der Code auf dem neuen Gerät genauso aussieht.</p>
    <label class="f"><span>Name des Geräts</span><input type="text" id="pair-name" value="${esc(info.name)}" maxlength="40"></label>
    <div class="row nowrap mt"><button class="btn danger grow" id="pair-no">Ablehnen</button><button class="btn primary grow" id="pair-yes">Zulassen</button></div>`, root => {
    const decide = async approve => {
      try { await api(`/api/pair/${code}`, { method: "POST", body: { approve, name: $("#pair-name", root).value.trim() } }); }
      catch (e) { return toast(e.message); }
      closeSheet(); toast(approve ? "Freigegeben – das neue Gerät verbindet sich gleich" : "Abgelehnt");
      if ($("#devs")) setTimeout(loadDevices, 3000);
    };
    $("#pair-yes", root).onclick = () => decide(true);
    $("#pair-no", root).onclick = () => decide(false);
  });
}

// QR-Code des neuen Geräts in der App scannen (die Kamera-App öffnet den Link oft im Browser statt in der PWA)
const pairCodeOf = codes => {
  for (const c of codes) {
    const m = /[#&?]pair=(\d{6})/.exec(c.rawValue || "") || /^\s*(\d{3}) ?(\d{3})\s*$/.exec(c.rawValue || "");
    if (m) return m.slice(1).join("");
  }
  return null;
};
function openPairScan() {
  const live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  if (!live) return openPairCode();
  openSheet(`<h2>🔗 QR-Code scannen</h2>
    <div class="scan" id="scan-box"><video id="cam" playsinline muted></video></div>
    <p class="note center" id="scan-hint">Kamera startet …</p>
    <button class="btn block" id="ps-code">Code stattdessen eintippen</button>`, root => {
    const hint = t => { const h = $("#scan-hint", root); if (h) h.textContent = t; };
    let done = false;
    const cam = liveScan(root, code => {
      if (done) return; done = true; cam.stop(); vibrate(60); openPairApprove(code);
    }, st => {
      if (st === "loading") hint("Scanner wird geladen …");
      else if (st === "ready") hint("QR-Code vom neuen Gerät in die Kamera halten …");
      else { $("#scan-box", root) && ($("#scan-box", root).hidden = true); hint(`${camError(st)} – Code eintippen.`); }
    }, false, QR, pairCodeOf);
    sheetCleanup = () => cam.stop();
    $("#ps-code", root).onclick = () => { cam.stop(); openPairCode(); };
  });
}

function openPairCode() {
  openSheet(`<h2>🔗 Code eingeben</h2>
    <p class="muted">Das neue Gerät zeigt beim Öffnen von FitPath einen QR-Code und eine 6-stellige Zahl.</p>
    <input type="text" inputmode="numeric" id="pc" class="big" maxlength="7" placeholder="123 456" autocomplete="off">
    <button class="btn primary block mt" id="pc-go">Weiter</button>`, root => {
    const go = () => { const c = $("#pc", root).value.replace(/\D/g, ""); if (c.length === 6) openPairApprove(c); else toast("6 Ziffern eingeben"); };
    $("#pc-go", root).onclick = go;
    $("#pc", root).onkeydown = e => { if (e.key === "Enter") go(); };
    setTimeout(() => $("#pc", root).focus(), 250);
  });
}
function viewError(e) {
  view.innerHTML = `<div class="card mt center"><div class="big-emoji">⚠️</div><p>${esc(e.message)}</p>
    <button class="btn primary" id="retry">Nochmal</button></div>`;
  $("#retry").onclick = () => { S = null; render(); };
}

/* ---------- Heute ---------- */

/* ---------- Refeed und Pausen (app/plan.py) ---------- */

const PLAN_ICON = { refeed: "🍝", urlaub: "🌴", erhaltung: "⏸" };
const PAUSE_LABEL = { urlaub: "🌴 Urlaub", erhaltung: "⏸ Diätpause" };

function fmtRange(p) {
  const o = { weekday: "short", day: "2-digit", month: "2-digit" };
  return p.start === p.end ? fmtDay(p.start, o) : `${fmtDay(p.start, o)} – ${fmtDay(p.end, o)}`;
}

/* Hinweiszeile unter dem Wochenstreifen: Budgets der Woche, wenn sie sich unterscheiden */
function planWeekNote(o) {
  const days = Object.entries(o.week_plan || {});
  const ref = days.filter(([, v]) => v.kind === "refeed"), norm = days.find(([, v]) => v.kind === "normal");
  if (!ref.length || !norm) return "";
  const P = isPoints(), val = v => P ? `${v.points} P` : `${num.format(v.target)} kcal`;
  const names = ref.map(([d]) => WEEKDAYS[(new Date(d + "T12:00:00").getDay() + 6) % 7]).join("/");
  return `<p class="note" style="margin:8px 0 0">🍝 Refeed ${names}: ${val(ref[0][1])} · übrige Tage ${val(norm[1])}</p>`;
}

/* Karte auf Heute für Refeed-Tag, Diätpause und Urlaub */
function planHtml(o, isToday) {
  const p = o.plan; if (!p || p.kind === "normal") return "";
  const P = isPoints(), base = o.budget, val = (pts, kcal) => P ? `${pts} P` : `${num.format(kcal)} kcal`;
  const end = p.pause ? fmtDay(p.pause.end, { weekday: "short", day: "2-digit", month: "2-digit" }) : "";
  const btn = isToday && p.pause ? `<button class="btn small" id="plan-end">Beenden</button>` : "";
  if (p.kind === "urlaub") return `<div class="card" style="padding:12px 16px;border-color:var(--good)">
    <div class="spread"><b>🌴 Urlaub bis ${end}</b>${btn}</div>
    <p class="note">Nichts erfassen nötig, Erinnerungen sind aus. Die Serie läuft weiter.</p></div>`;
  if (p.kind === "erhaltung") return `<div class="card" style="padding:12px 16px">
    <div class="spread"><b>⏸ Diätpause bis ${end}</b>${btn}</div>
    <p class="note">Budget auf Erhaltung: ${val(p.points, p.target)} statt ${val(base.points, base.target)}. Einfach weiter erfassen.</p></div>`;
  const carbs = Math.round((o.totals || {}).carbs || 0);
  return `<div class="card" style="padding:12px 16px">
    <div class="spread"><b>🍝 Refeed-Tag</b><small>${val(p.points, p.target)} statt ${val(base.points, base.target)}</small></div>
    <p class="note">Heute ohne Defizit, das Mehr am besten aus Kohlenhydraten.${carbs ? ` Kohlenhydrate bisher: <b>${withCU(`${carbs} g`, carbs)}</b>.` : ""}</p>${more("Gut sind Kartoffeln, Reis, Nudeln, Brot und Obst. Eiweiß wie immer, wenig Fett und Alkohol.")}</div>`;
}

async function endPause(p) {
  if (!p || !confirm("Pause beenden? Ab heute gilt wieder das normale Budget.")) return false;
  const yesterday = addDays(S.today, -1);
  const list = (S.settings.pauses || []).flatMap(x => x.start !== p.start ? [x] : p.start > yesterday ? [] : [{ ...x, end: yesterday }]);
  try { S = await api("/api/settings", { method: "PUT", body: { pauses: list } }); toast("Pause beendet"); return true; }
  catch (e) { toast(e.message); return false; }
}

function ringSvg(frac, over) {
  const r = 92, c = 2 * Math.PI * r, f = Math.max(0, Math.min(frac || 0, 1));
  return `<svg viewBox="0 0 210 210" aria-hidden="true">
    <circle cx="105" cy="105" r="${r}" fill="none" stroke="var(--card-2)" stroke-width="16"/>
    ${f > 0 ? `<circle cx="105" cy="105" r="${r}" fill="none" stroke="${over ? "var(--bad)" : "var(--accent)"}" stroke-width="16" stroke-linecap="round"
      stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}"/>` : ""}
    <circle class="ticks" cx="105" cy="105" r="78" pathLength="360" stroke-dasharray="1 5"/>
    <circle class="ticks big" cx="105" cy="105" r="77" pathLength="360" stroke-dasharray="1 29"/></svg>`;   // Teilstriche wie auf einer Küchenwaage
}

const waitCount = () => { const n = queue().length; return n === 1 ? "1 Eintrag wartet" : `${n} Einträge warten`; };
function waitHtml() {
  if (!queue().length && !loggedOut) return "";
  return `<div class="card" style="padding:12px 16px"><div class="spread"><b>${queue().length ? `⏳ ${waitCount()}` : "Dieses Gerät ist abgemeldet"}</b>
      <button class="btn small" id="wait-btn">${loggedOut ? "Anmelden" : "Jetzt übertragen"}</button></div>
    ${queue().length ? `<p class="note">Nur auf diesem Gerät gespeichert, hier schon mitgerechnet.</p>` : ""}</div>`;
}

function viewToday() {
  const o = overview(), w = o.week, t = o.totals || {};
  const b = { ...o.budget, ...(o.plan ? { points: o.plan.points, target: o.plan.target } : {}) };
  const P = isPoints();
  const act = o.activity || {};
  const budget = P ? b.points : b.target;
  const bonus = P ? (act.act_points || 0) : (act.act_kcal || 0);
  const used = P ? (t.points || 0) : Math.round(t.kcal || 0);
  const left = P ? w.today_left_points : w.today_left_kcal;
  const reserve = P ? w.reserve_points : w.reserve_kcal;
  const fromRes = P ? w.from_reserve_points : w.from_reserve_kcal;
  const isToday = o.day === S.today;
  const over = left < 0 && fromRes < -left;
  const weekDays = Object.fromEntries(w.days.map(d => [d.day, d]));
  const monday = w.start;

  view.innerHTML = `
    <div class="daynav"><button class="btn icon small-icon" id="prev" aria-label="Tag zurück">‹</button>
      <b>${isToday ? "Heute" : fmtDay(o.day, { weekday: "long", day: "2-digit", month: "2-digit" })}</b>
      <button class="btn icon small-icon" id="next" aria-label="Tag vor" ${isToday ? "disabled" : ""}>›</button></div>
    ${waitHtml()}
    <div class="card hero today">
      <div class="ring toggle" id="ring" role="button" tabindex="0" aria-label="Anzeige umschalten auf ${P ? "Kalorien" : "Punkte"}">${ringSvg(used / Math.max(budget + bonus, 1), over)}
        <div class="t${over ? " over" : ""}"><b>${num.format(left)}</b><span>${P ? "Punkte übrig" : "kcal übrig"}</span>
          <small class="used"><b>${num.format(used)}</b> verbraucht</small></div></div>
      ${left < 0 && fromRes ? `<p><span class="pill warn">${num.format(fromRes)} ${unit()} aus der Wochenreserve</span></p>` : ""}
      <div class="tiles three">
        <div class="tile"><div class="v">${num.format(budget)}</div><div class="l">Budget</div></div>
        <div class="tile used-tile"><div class="v">${num.format(used)}</div><div class="l">Verbraucht</div></div>
        <div class="tile"><div class="v">${bonus ? "+" + num.format(bonus) : "0"}</div><div class="l">Aktivität</div></div>
        <div class="tile"><div class="v">${num.format(reserve)}</div><div class="l">Reserve Woche</div></div>
      </div>
      <div class="week" id="week">${WEEKDAYS.map((wd, i) => {
        const day = addDays(monday, i), d = weekDays[day];
        const cls = day > S.today ? "future" : !d || !d.entries ? "" : (P ? d.left_points : d.left_kcal) >= 0 ? "ok" : "over";
        const kind = (o.week_plan && o.week_plan[day] || {}).kind;
        return `<div class="${cls}${day === o.day ? " cur" : ""}" data-day="${day}">${wd}<b>${d && d.entries ? num.format(P ? d.points : d.kcal) : PLAN_ICON[kind] || "–"}</b></div>`;
      }).join("")}</div>
      ${planWeekNote(o)}
    </div>
    ${isToday ? weekTeaserHtml() : ""}
    ${isToday ? fastHtml() : ""}
    ${planHtml(o, isToday)}
    ${challengeHtml()}
    ${levelHtml()}
    ${o.plan && o.plan.kind === "urlaub" ? "" : fitsHtml(left)}
    ${quickHtml()}
    ${MEALS.map(([key, label, icon]) => mealHtml(key, label, icon)).join("")}
    ${reviewHtml()}
    ${activityHtml()}
    ${weightMiniHtml()}`;

  const ring = $("#ring");
  ring.onclick = toggleDisplay;
  ring.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleDisplay(); } };
  $("#wait-btn") && ($("#wait-btn").onclick = () => loggedOut ? goLogin() : sync(true));
  $("#prev").onclick = () => goDay(addDays(o.day, -1));
  $("#next").onclick = () => !isToday && goDay(addDays(o.day, 1));
  bindWeekTeaser();
  bindFast();
  $("#week").onclick = e => { const d = e.target.closest("[data-day]"); if (d && d.dataset.day <= S.today) goDay(d.dataset.day); };
  $$("[data-add]").forEach(bt => (bt.onclick = () => openAdd(bt.dataset.add)));
  $$("[data-entry]").forEach(li => (li.onclick = () => {
    const e = o.entries.find(x => x.id === li.dataset.entry);
    if (e) openEntry(e);
  }));
  $$("[data-quick]").forEach(bt => (bt.onclick = () => quickAdd(+bt.dataset.quick)));
  $$("[data-fit]").forEach(bt => (bt.onclick = () => fitAdd(bt.dataset.fit)));
  $$("[data-copy]").forEach(bt => (bt.onclick = () => openCopy(bt.dataset.copy)));
  $$("[data-keep]").forEach(bt => (bt.onclick = () => {
    const meal = bt.dataset.keep, list = o.entries.filter(e => e.meal === meal && e.food_id);
    openTemplateEdit({ name: TPL_NAME[meal], meal, items: list.map(e => ({ food_id: e.food_id, grams: e.grams, portion: e.portion, name: e.name, points: e.points, kcal: e.kcal })) });
  }));
  $$("[data-tpl]").forEach(bt => (bt.onclick = () => {
    const t = (S.templates || []).find(x => x.id === bt.dataset.tpl);
    if (t) logTemplate(t, bt.dataset.meal);
  }));
  bindChallenge();
  $("#review") && ($("#review").ontoggle = e => store("fp_review_open", e.target.open));
  $("#plan-end") && ($("#plan-end").onclick = async () => { if (await endPause(o.plan.pause)) viewToday(); });
  $("#act-card") && ($("#act-card").onclick = e => {
    const li = e.target.closest("[data-workout]");
    if (li) return openWorkout(((o.activity || {}).workouts || []).find(x => x.id === li.dataset.workout));
    if (e.target.closest("#train-add")) return openWorkout();
    openSteps();
  });
  $("#weigh-btn") && ($("#weigh-btn").onclick = e => { e.preventDefault(); openWeigh(); });
}

// Tipp auf den Ring: Punkte <-> kcal. Sofort umschalten, dann speichern;
// der Server liefert den Stand von heute, deshalb nur die Einstellung übernehmen.
async function toggleDisplay() {
  const prev = S.settings.display, next = isPoints() ? "kcal" : "points";
  S.settings.display = next;
  vibrate(15);
  viewToday();
  try {
    const r = await api("/api/settings", { method: "PUT", body: { display: next } });
    S.settings = r.settings;
    if (!curDay) store("fp_state", S);
  } catch (e) {
    S.settings.display = prev;
    viewToday();
    toast(`${e.message}, Anzeige nicht gespeichert`);
  }
}

async function goDay(day) {
  const before = curDay;
  curDay = day === S.today ? null : day;
  try { await loadState(); if (S.overview.day !== day) throw new NetError(); }
  catch (e) { curDay = before; return toast(e.message); }      // sonst zeigt Heute den alten Tag und bucht auf den neuen
  viewToday();
}

/* „Was passt noch?“: eigene Favoriten, Zuletzt und gespeicherte Mahlzeiten, die in die übrigen Punkte passen.
   Ab 15 Uhr, nur heute. Satt machendes zuerst (grüne Ampel, viel Eiweiß je kcal), dazu ein 0-Punkte-Lebensmittel. */
const FITS_FROM_HOUR = 15;
function fitList(left) {
  const P = isPoints(), val = x => P ? x.points : x.kcal;
  const ok = (S.fits || []).filter(x => val(x) <= left);
  const zero = ok.find(x => x.zero);
  const score = x => ({ green: 2, yellow: 1, red: 0 }[x.ampel] || 0) + Math.min(x.protein / Math.max(x.kcal, 1) * 100 / 4, 2)
    + (x.fav ? 0.5 : 0) + Math.min(val(x) / Math.max(left, 1), 1);
  const rest = ok.filter(x => !x.zero && val(x) > 0).sort((a, b) => score(b) - score(a)).slice(0, 5);
  return zero ? [...rest, zero] : rest;
}
function fitsHtml(left) {
  const P = isPoints();
  if (curDay || new Date().getHours() < FITS_FROM_HOUR || left < (P ? 2 : 70)) return "";
  const list = fitList(left);
  if (!list.length) return "";
  return `<div class="card" style="padding:12px 16px"><div class="spread"><h3 style="margin:0">💡 Passt noch</h3><small>für ${esc(MEAL_LABEL[mealNow()])}</small></div>
    <div class="chips scroll" style="margin-top:8px">${list.map(x => `<button class="chip" data-fit="${x.kind}:${esc(String(x.id))}">${x.kind === "tpl" ? "⭐ " : ""}${esc(shortName(x.name))}${x.kind === "food" ? ` · ${x.portion ? esc(portionText(x.portion)) : fmtG(x.grams)}` : ""} · ${x.zero && P ? "0 P" : fmtVal(x.points, x.kcal)}</button>`).join("")}</div></div>`;
}
async function fitAdd(key) {
  const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const x = (S.fits || []).find(f => f.kind === kind && String(f.id) === id); if (!x) return;
  if (kind === "tpl") { const t = (S.templates || []).find(t => t.id === id); return t && logTemplate(t, mealNow()); }
  const e = { ...x, id: uuid(), food_id: x.id, meal: mealNow(), day: S.today };
  vibrate(30);
  const ok = await saveEntry(e);
  if (!ok) return;
  viewToday();
  toast(waitText(ok, `${shortName(x.name)} erfasst`), 6000, undoAdd([e.id]));
}

function quickHtml() {
  const r = (S.recent || []).slice(0, 8);
  if (!r.length) return "";
  return `<div class="card" style="padding:12px 16px"><div class="spread"><h3 style="margin:0">⚡ Nochmal</h3><small>für ${esc(MEAL_LABEL[mealNow()])}</small></div>
    <div class="chips scroll" style="margin-top:8px">${r.map(f => `<button class="chip" data-quick="${f.id}">${esc(shortName(f.name))} · ${f.last_portion ? esc(portionText(f.last_portion)) : fmtG(f.last_grams)}</button>`).join("")}</div></div>`;
}
function shortName(n) { const s = n.split(",")[0]; return s.length > 26 ? s.slice(0, 25) + "…" : s; }

async function quickAdd(foodId) {
  const f = S.recent.find(x => x.id === foodId); if (!f) return;
  const e = { ...entryOf(f, f.last_grams), id: uuid(), food_id: f.id, grams: f.last_grams, portion: f.last_portion, meal: mealNow(), day: curDay || S.today };
  vibrate(30);
  const ok = await saveEntry(e);
  if (!ok) return;
  viewToday();
  toast(waitText(ok, `${shortName(f.name)} erfasst${forDay()}`), 6000, undoAdd([e.id]));
}

function prevHtml(key) {
  const p = (S.overview.prev || {})[key];
  if (!p || !p.count) return `<div class="empty-line">Noch nichts erfasst.</div>`;
  const what = p.names.join(", ") + (p.count > p.names.length ? ` +${p.count - p.names.length}` : "");
  return `<div class="empty-line">Gestern: ${esc(what)}</div>`;
}

// Fenster „Übernehmen“: Einträge eines früheren Tages ansehen, einzelne rausnehmen, Rest in diese Mahlzeit übernehmen.
// Standard ist gestern, gleiche Mahlzeit. „Ganzer Tag“ übernimmt alle Mahlzeiten an ihren Platz.
function openCopy(meal) {
  const o = S.overview;
  const prevItems = Object.entries(o.prev || {}).flatMap(([m, p]) => (p.items || []).map(it => ({ ...it, meal: m })));
  const cache = { [o.prev_day]: prevItems };
  const quick = [[o.prev_day, "Gestern"], [addDays(o.day, -2), "Vorgestern"], [addDays(o.day, -7), `Letzten ${fmtDay(addDays(o.day, -7), { weekday: "short" }).replace(".", "")}`]];
  let from = o.prev_day, src = meal, keep = new Set(), items = [], seq = 0;
  openSheet(`<h2>↺ In ${esc(MEAL_LABEL[meal])} übernehmen</h2>
    ${chipGroup("cpd", quick, from)}
    <label class="f mt"><span>Von Tag</span><input type="date" id="cp-day" value="${from}" max="${addDays(o.day, -1)}"></label>
    ${chipGroup("cpm", [...MEALS.map(([k, l, i]) => [k, `${i} ${l}`]), ["all", "Ganzer Tag"]], src, false, "mt")}
    <ul class="list mt" id="cp-items"></ul>
    <p class="note" id="cp-note"></p>
    <div class="row nowrap mt"><button class="btn" id="cp-cancel">Abbrechen</button><button class="btn primary grow" id="cp-save"></button></div>`, root => {
    const draw = () => {
      const all = src === "all";
      if (items === null) {
        $("#cp-items", root).innerHTML = `<li><div class="bd muted">Lade …</div></li>`;
        $("#cp-save", root).disabled = true;
        return;
      }
      const sel = items.filter(it => keep.has(it.id));
      $("#cp-items", root).innerHTML = !items.length ? `<li><div class="bd muted">${all ? "An diesem Tag" : `Bei ${esc(MEAL_LABEL[src])}`} nichts erfasst.</div></li>`
        : sel.length ? sel.map(it => `<li>
        <div class="bd"><b>${esc(it.name)}</b><div class="meta">${all ? esc(MEAL_LABEL[it.meal]) + " · " : ""}${it.portion ? esc(portionText(it.portion)) + " · " : ""}${fmtG(it.grams || 0)}</div></div>
        <span class="val">${fmtVal(it.points, it.kcal || 0)}</span>
        <button class="btn icon small-icon" data-rm="${esc(it.id)}" aria-label="Rausnehmen">✕</button></li>`).join("")
        : `<li><div class="bd muted">Nichts mehr ausgewählt.</div></li>`;
      $("#cp-note", root).textContent = all ? "Jeder Eintrag kommt in seine Mahlzeit. Mit ✕ rausnehmen, was du nicht nochmal willst."
        : `Kommt in ${MEAL_LABEL[meal]}. Mit ✕ rausnehmen, was du nicht nochmal willst. Der ursprüngliche Eintrag bleibt.`;
      const pts = sel.reduce((a, it) => a + it.points, 0), kcal = sel.reduce((a, it) => a + (it.kcal || 0), 0);
      const btn = $("#cp-save", root);
      btn.disabled = !sel.length;
      btn.textContent = sel.length ? `${sel.length === items.length ? "Alles" : sel.length} übernehmen · ${fmtVal(pts, kcal)}` : "Übernehmen";
    };
    const load = async () => {
      const my = ++seq;
      $$('[data-group="cpd"] .chip', root).forEach(c => c.classList.toggle("on", c.dataset.val === from)); queueFit();
      if (!cache[from]) {
        items = null; draw();
        try { cache[from] = (await api(`/api/log?day=${from}`)).entries; }
        catch (e) { if (my === seq) { items = []; draw(); toast(e.message); } return; }
        if (my !== seq) return;
      }
      items = cache[from].filter(it => src === "all" || it.meal === src);
      keep = new Set(items.map(it => it.id));
      draw();
    };
    bindChips(root, g => {
      if (g === "cpd") { from = chipVal(root, "cpd"); $("#cp-day", root).value = from; }
      if (g === "cpm") src = chipVal(root, "cpm");
      load();
    });
    $("#cp-day", root).onchange = e => {
      const d = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < o.day) { from = d; load(); }
    };
    $("#cp-items", root).onclick = e => { const b = e.target.closest("[data-rm]"); if (b) { keep.delete(b.dataset.rm); draw(); } };
    $("#cp-cancel", root).onclick = closeSheet;
    $("#cp-save", root).onclick = () => {
      closeSheet();
      copyMeal(meal, { from, src, ids: keep.size < items.length ? [...keep] : null });
    };
    load();
  });
}

const copyMeal = (meal, sel) => once(`copy:${meal}`, () => sendCopy(meal, sel));
async function sendCopy(meal, { from, src, ids }) {
  const o = S.overview, before = new Set(o.entries.map(e => e.id));
  const body = { from, to: o.day };
  if (src !== "all") Object.assign(body, { meal: src, to_meal: meal });
  if (ids) body.ids = ids;
  try { S = await api("/api/log/copy", { method: "POST", body }); }
  catch (e) { return toast(e.message); }
  const added = S.overview.entries.filter(e => !before.has(e.id)).map(e => e.id);
  const when = from === o.prev_day ? "gestern" : fmtDay(from);
  vibrate(30); lists = null; viewToday();
  toast(src === "all" ? `Einträge von ${when} übernommen` : `${MEAL_LABEL[src]} von ${when} übernommen`, 6000, undoAdd(added));
}

/* ---------- Gespeicherte Mahlzeiten ---------- */

const TPL_NAME = { fruehstueck: "Mein Frühstück", mittag: "Mein Mittagessen", abend: "Mein Abendessen", snack: "Mein Snack" };

const logTemplate = (t, meal, skip = []) => once(`tpl:${t.id}:${meal}`, () => sendTemplate(t, meal, skip));
async function sendTemplate(t, meal, skip) {
  const day = curDay || S.today, items = t.items.filter((_, i) => !skip.includes(i)).map(it => ({ ...it, id: uuid(), meal, day }));
  let added = items.map(it => it.id), ok = true;      // ids von hier: kommt nur die Antwort nicht an, entsteht nichts doppelt
  try {
    const r = await api(`/api/templates/${encodeURIComponent(t.id)}/log`, { method: "POST", body: { meal, day, skip, ids: added }, timeout: NET_MS });
    added = r.added || []; delete r.added; S = r; lists = null;
  } catch (e) {
    if (!canWait(e)) return toast(e.message);
    if (!(ok = enqueue(items))) return;
  }
  vibrate(30); viewToday();
  toast(waitText(ok, `${t.name} erfasst${forDay()}`), 6000, undoAdd(added));
}

const tplRow = (it, i, btn) => `<li>
  <div class="bd"><b>${esc(it.name || "")}</b><div class="meta">${it.portion ? esc(portionText(it.portion)) + " · " : ""}${fmtG(it.grams)}</div></div>
  <span class="val">${fmtVal(it.points || 0, it.kcal || 0)}</span>${btn ? `<button class="btn icon small-icon" data-rm="${i}" aria-label="Rausnehmen">✕</button>` : ""}</li>`;

// Vorschau zum Erfassen: einzelnes diesmal weglassen, dann in die gewählte Mahlzeit übernehmen
function openTemplate(t, meal) {
  const skip = new Set();
  openSheet(`<h2>⭐ ${esc(t.name)}</h2>
    ${chipGroup("meal", MEALS.map(([k, l, i]) => [k, `${i} ${l}`]), meal)}
    <ul class="list" id="tp-items"></ul>
    <p class="note">Mit ✕ diesmal weglassen, die gespeicherte Mahlzeit bleibt, wie sie ist.</p>
    <button class="btn primary block" id="tp-log"></button>
    <div class="row nowrap mt"><button class="btn grow" id="tp-edit">Bearbeiten</button><button class="btn danger" id="tp-del">Löschen</button></div>`, root => {
    bindChips(root);
    const draw = () => {
      const sel = t.items.filter((_, i) => !skip.has(i));
      $("#tp-items", root).innerHTML = t.items.map((it, i) => skip.has(i) ? "" : tplRow(it, i, true)).join("") || `<li><div class="bd muted">Nichts mehr ausgewählt.</div></li>`;
      const btn = $("#tp-log", root);
      btn.disabled = !sel.length;
      btn.textContent = sel.length ? `Erfassen · ${fmtVal(sel.reduce((a, x) => a + x.points, 0), sel.reduce((a, x) => a + x.kcal, 0))}` : "Erfassen";
    };
    $("#tp-items", root).onclick = e => { const b = e.target.closest("[data-rm]"); if (b) { skip.add(+b.dataset.rm); draw(); } };
    $("#tp-log", root).onclick = () => { closeSheet(); logTemplate(t, chipVal(root, "meal") || meal, [...skip]); };
    $("#tp-edit", root).onclick = () => openTemplateEdit(t);
    $("#tp-del", root).onclick = async () => { if (await deleteTemplate(t)) { closeSheet(); viewToday(); } };
    draw();
  });
}

// Neu (aus einer Mahlzeit auf Heute) oder bearbeiten: Name, Standard-Mahlzeit, Lebensmittel rausnehmen
function openTemplateEdit(t, done = null) {
  const items = t.items.map(x => ({ ...x }));
  const others = (S.templates || []).filter(x => x.id !== t.id).map(x => x.name.toLowerCase());
  openSheet(`<h2>${t.id ? "Mahlzeit bearbeiten" : "☆ Als Mahlzeit merken"}</h2>
    <label class="f"><span>Name</span><input type="text" id="te-name" maxlength="60" value="${esc(t.name || "")}"></label>
    <p class="note" id="te-same" hidden>Eine Mahlzeit mit diesem Namen gibt es schon. Speichern ersetzt sie.</p>
    <label class="f"><span>Auf Heute anbieten bei</span></label>
    ${chipGroup("tmeal", [...MEALS.map(([k, l, i]) => [k, `${i} ${l}`]), ["", "nirgends"]], t.meal || "")}
    <ul class="list" id="te-items"></ul>
    <p class="note">Ergänzen: Mahlzeit auf Heute erfassen, dort anpassen und mit ☆ unter demselben Namen neu merken.</p>
    <div class="row nowrap">${t.id ? `<button class="btn danger" id="te-del">Löschen</button>` : ""}<button class="btn primary grow" id="te-save">Speichern</button></div>`, root => {
    bindChips(root);
    const name = $("#te-name", root);
    const draw = () => {
      $("#te-items", root).innerHTML = items.map((it, i) => tplRow(it, i, items.length > 1)).join("");
      $("#te-save", root).disabled = !items.length;
    };
    name.oninput = () => { $("#te-same", root).hidden = !t.id ? !others.includes(name.value.trim().toLowerCase()) : true; };
    name.oninput();
    $("#te-items", root).onclick = e => { const b = e.target.closest("[data-rm]"); if (b) { items.splice(+b.dataset.rm, 1); draw(); } };
    $("#te-save", root).onclick = async () => {
      const body = { name: name.value.trim(), meal: chipVal(root, "tmeal") || null,
        items: items.map(({ food_id, grams, portion }) => ({ food_id, grams, portion })) };
      try { S = await api(t.id ? `/api/templates/${encodeURIComponent(t.id)}` : "/api/templates", { method: t.id ? "PUT" : "POST", body }); }
      catch (e) { return toast(e.message); }
      lists = null;
      if (done) done(); else { closeSheet(); viewToday(); }
      toast(t.id ? "Gespeichert" : `„${body.name}“ gemerkt${body.meal ? ` – steht bei ${MEAL_LABEL[body.meal]} bereit` : ""}`);
    };
    $("#te-del", root) && ($("#te-del", root).onclick = async () => {
      if (!await deleteTemplate(t)) return;
      if (done) done(); else { closeSheet(); viewToday(); }
    });
    draw();
  }, false, true);
}

async function deleteTemplate(t) {
  if (!confirm(`„${t.name}“ löschen? Schon erfasste Einträge bleiben.`)) return false;
  try { S = await api(`/api/templates/${encodeURIComponent(t.id)}`, { method: "DELETE" }); } catch (e) { toast(e.message); return false; }
  lists = null; toast("Mahlzeit gelöscht");
  return true;
}

function mealHtml(key, label, icon) {
  const list = overview().entries.filter(e => e.meal === key);
  const sumP = list.reduce((a, e) => a + e.points, 0), sumK = list.reduce((a, e) => a + (e.kcal || 0), 0);
  const sumC = list.reduce((a, e) => a + (e.carbs || 0), 0);
  const canCopy = !list.length;
  const tpls = list.length ? [] : (S.templates || []).filter(t => t.meal === key).slice(0, 3);
  return `<div class="card meal"><div class="card-head"><h2>${icon} ${label}</h2>
      <div class="row nowrap"><span class="sum">${list.length ? withCU(fmtVal(sumP, sumK).replace(" ", "\u00a0"), sumC) : ""}</span>
      ${canCopy ? `<button class="btn icon small-icon" data-copy="${key}" aria-label="${label} von einem anderen Tag übernehmen" title="Von einem anderen Tag übernehmen">↺</button>` : ""}
      ${list.length ? `<button class="btn icon small-icon" data-keep="${key}" aria-label="${label} als Mahlzeit merken" title="Als Mahlzeit merken">☆</button>` : ""}
      <button class="btn icon small-icon" data-add="${key}" aria-label="${label} erfassen">+</button></div></div>
    ${list.length ? `<ul class="list">${list.map(e => tapRow(`data-entry="${esc(e.id)}"`, `
      <div class="bd"><b>${esc(e.name)}</b><div class="meta">${e.portion ? esc(portionText(e.portion)) + " · " : ""}${withCU(`${fmtG(e.grams)}${isPoints() ? ` · ${Math.round(e.kcal || 0)} kcal` : ""}`, e.carbs)}${e.pending ? ` <span class="pill warn">wartet</span>` : ""}</div></div>
      <span class="val">${fmtValZero(e.zero, e.points, e.kcal || 0)}</span>`)).join("")}</ul>`
      : prevHtml(key)}
    ${tpls.length ? `<div class="chips scroll" style="margin-top:8px">${tpls.map(t => `<button class="chip" data-tpl="${esc(t.id)}" data-meal="${key}">⭐ ${esc(t.name)} · ${fmtVal(t.points, t.kcal)}</button>`).join("")}</div>` : ""}</div>`;
}

// Tagesrückblick: Energie-Anteil der Makros, Aufteilung je Mahlzeit, Richtwerte und was noch fehlt.
// Energie je Gramm: Eiweiß 4, Fett 9, Kohlenhydrate 4, Alkohol 7 kcal.
const MACROS = [["protein", "Eiweiß", 4], ["fat", "Fett", 9], ["carbs", "Kohlenhydrate", 4], ["alcohol", "Alkohol", 7]];

function daySums(list) {
  const s = { kcal: 0, protein: 0, fat: 0, satfat: 0, carbs: 0, sugar: 0, fiber: 0, alcohol: 0, salt: 0 };
  for (const e of list) for (const k in s) s[k] += +e[k] || 0;
  return s;
}

function macroKcal(s) { return MACROS.map(([k, label, f]) => ({ k, label, kcal: s[k] * f, g: s[k] })); }

function donutSvg(parts, center) {
  const r = 46, c = 2 * Math.PI * r, sum = parts.reduce((a, p) => a + p.kcal, 0) || 1;
  const shown = parts.filter(p => p.kcal > 0), gap = shown.length > 1 ? 3 : 0;
  let off = 0;
  const arcs = shown.map(p => {
    const len = p.kcal / sum * c, dash = Math.max(len - gap, 1);
    const el = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--m-${p.k})" stroke-width="16"
      stroke-dasharray="${dash.toFixed(1)} ${(c - dash).toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"><title>${p.label}: ${num.format(Math.round(p.g))} g · ${Math.round(p.kcal / sum * 100)} %</title></circle>`;
    off += len;
    return el;
  }).join("");
  return `<svg class="donut" viewBox="0 0 120 120" role="img" aria-label="Energie-Anteil von Eiweiß, Fett, Kohlenhydraten und Alkohol">
    <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--card-2)" stroke-width="16"/>
    <g transform="rotate(-90 60 60)">${arcs}</g>
    <text x="60" y="58" text-anchor="middle" class="big">${num.format(Math.round(center))}</text>
    <text x="60" y="74" text-anchor="middle">kcal</text></svg>`;
}

function mealBars(entries) {
  const rows = MEALS.map(([key, label, icon]) => {
    const list = entries.filter(e => e.meal === key);
    return list.length ? { label, icon, s: daySums(list) } : null;
  }).filter(Boolean);
  const max = Math.max(...rows.map(r => r.s.kcal), 1);
  return rows.map(r => {
    const parts = macroKcal(r.s), sum = parts.reduce((a, p) => a + p.kcal, 0) || 1;
    const width = r.s.kcal / max * 100;
    return `<div class="mbar"><div class="top"><span>${r.icon} ${r.label}</span><b>${withCU(`${num.format(Math.round(r.s.kcal))} kcal`, r.s.carbs)}</b></div>
      <div class="segs" style="width:${width.toFixed(1)}%">${parts.filter(p => p.kcal > 0).map(p =>
        `<i style="flex:${p.kcal.toFixed(1)};background:var(--m-${p.k})" title="${p.label}: ${num.format(Math.round(p.g))} g · ${Math.round(p.kcal / sum * 100)} %"></i>`).join("")}</div></div>`;
  }).join("");
}

// Richtwert-Balken: "min" = mindestens erreichen (grün ab 100 %), "max" = Obergrenze (rot darüber)
function limitBar(label, v, limit, kind, base = "var(--accent)") {
  const pct = Math.min(v / limit, 1) * 100, done = kind === "min" ? v >= limit : v > limit;
  const color = kind === "min" ? (done ? "var(--good)" : base) : (done ? "var(--bad)" : v > limit * .8 ? "var(--warn)" : "var(--muted)");
  return `<div class="hbar"><div class="top"><span>${label}</span><b>${num1.format(v)} g <small class="muted">/ ${kind === "max" ? "max. " : ""}${num.format(limit)} g</small></b></div>
    <div class="bar"><i style="width:${pct.toFixed(1)}%;background:${color}"></i></div>${done ? `<small>${kind === "min" ? "✓ erreicht" : "überschritten"}</small>` : ""}</div>`;
}

function reviewTips(s, prot, satMax, isToday) {
  const tips = [], pre = isToday ? "noch " : "";
  if (s.protein < prot * .9) tips.push(`🥚 Eiweiß: ${pre}${num.format(Math.round(prot - s.protein))} g, z. B. Magerquark, Skyr, Hähnchen oder Linsen`);
  if (s.fiber < 30 * .9) tips.push(`🥦 Ballaststoffe: ${pre}${num.format(Math.round(30 - s.fiber))} g, z. B. Gemüse, Vollkorn, Haferflocken oder Beeren`);
  if (s.sugar > 50) tips.push(`🍬 Zucker ${num.format(Math.round(s.sugar))} g, mehr als 50 g. Obst statt Süßem oder Saft hilft`);
  if (s.satfat > satMax) tips.push(`🧈 Gesättigtes Fett ${num.format(Math.round(s.satfat))} g, mehr als empfohlen. Pflanzenöl, Nüsse und Fisch sind besser als Butter und Wurst`);
  if (s.salt > 6) tips.push(`🧂 Salz ${num1.format(s.salt)} g, mehr als 6 g. Das meiste steckt in Fertiggerichten, Wurst und Brot`);
  if (s.alcohol >= 1) tips.push(`🍷 Alkohol ${num.format(Math.round(s.alcohol))} g = ${num.format(Math.round(s.alcohol * 7))} kcal ohne Sättigung`);
  return tips;
}

function reviewHtml() {
  const o = overview(), list = o.entries;
  if (!list.length) return "";
  const s = daySums(list);
  const prot = Math.round((o.budget.weight || 70) * 1.0);
  const target = (o.plan && o.plan.target) || o.budget.target;
  const satMax = Math.round(target * .1 / 9);
  const tips = reviewTips(s, prot, satMax, o.day === S.today);
  const open = store("fp_review_open");
  return `<details class="card review" id="review"${open === false ? "" : " open"}><summary class="card-head"><h2>📊 Tagesrückblick</h2><small>${list.length} ${list.length === 1 ? "Eintrag" : "Einträge"}</small></summary>
    ${macroHtml(s)}
    ${carbUnit() ? `<p class="note">Kohlenhydrate ${o.day === S.today ? "bisher" : "am Tag"}: <b>${num.format(Math.round(s.carbs))} g = ${fmtCU(s.carbs, true)}</b> (1 ${carbUnit()[1]} = ${carbUnit()[0]} g).</p>` : ""}
    <h3>Je Mahlzeit</h3>${mealBars(list)}
    <h3>Richtwerte</h3>
    ${targetBars(s, prot, satMax)}
    <h3>💡 Was fehlt?</h3>
    ${tipsHtml(tips)}
  </details>`;
}
// Makro-Ring mit Legende (Tages- und Wochenrückblick); s = Gramm je Nährstoff
function macroHtml(s) {
  const parts = macroKcal(s), sum = parts.reduce((a, p) => a + p.kcal, 0) || 1;
  return `<div class="macro">${donutSvg(parts, s.kcal)}
      <ul class="mlegend">${parts.filter(p => p.k !== "alcohol" || p.g >= 1).map(p => `<li><i style="background:var(--m-${p.k})"></i><span>${p.label}</span>
        <b>${num.format(Math.round(p.g))} g</b><small>${Math.round(p.kcal / sum * 100)} %</small></li>`).join("")}</ul></div>
    ${more("Prozent = Anteil an der Energie. Grob gut: Eiweiß 20–30 %, Fett 25–35 %, Kohlenhydrate 40–55 %.")}`;
}
function targetBars(s, prot, satMax) {
  return `${limitBar("Eiweiß", s.protein, prot, "min", "var(--m-protein)")}
    ${limitBar("Ballaststoffe", s.fiber, 30, "min")}
    ${limitBar("Zucker", s.sugar, 50, "max")}
    ${limitBar("Gesättigtes Fett", s.satfat, satMax, "max")}
    ${limitBar("Salz", s.salt, 6, "max")}
    ${more("Eiweiß: 1 g je kg Körpergewicht. Ballaststoffe und Salz: DGE. Zucker: WHO-Obergrenze. Gesättigtes Fett: höchstens 10 % deines Budgets.")}`;
}
function tipsHtml(tips) {
  return tips.length ? `<ul class="tips">${tips.map(t => `<li>${t}</li>`).join("")}</ul>` : `<p class="note">Alles im grünen Bereich – gute Balance 👍</p>`;
}

/* ---------- Wochenrückblick (review.py) ---------- */

const fmtShort = d => fmtDay(d, { day: "2-digit", month: "2-digit" });
const weekLabel = r => `${fmtShort(r.start)}–${fmtShort(r.end)}`;
function balanceText(p, k, P) {
  const v = P ? p : k;
  return v >= 0 ? `${num.format(v)} ${unit()} unter Budget` : `${num.format(-v)} ${unit()} drüber`;
}

// Montags bis mittwochs auf Heute, bis geöffnet oder weggeklickt (Einstellung review_seen, gilt auf allen Geräten)
function weekTeaserHtml() {
  const t = S.week_review;
  if (!t) return "";
  const P = isPoints();
  return `<div class="card" id="wk-teaser"><div class="card-head"><h2>🗓 Deine Woche ${weekLabel(t)}</h2>
      <button class="btn icon small-icon" id="wk-x" aria-label="Ausblenden">✕</button></div>
    <p style="margin-top:0">${t.in_budget} von ${t.logged} ${t.logged === 1 ? "Tag" : "Tagen"} im Budget · ${balanceText(t.balance_points, t.balance_kcal, P)}${t.trend_delta != null ? ` · Trend ${fmtSigned(t.trend_delta)} kg` : ""}</p>
    <button class="btn small block" id="wk-open">Wochenrückblick ansehen</button></div>`;
}
function bindWeekTeaser() {
  const t = S.week_review;
  if (!t || !$("#wk-teaser")) return;
  const seen = () => {
    $("#wk-teaser") && $("#wk-teaser").remove();
    S.week_review = null;
    api("/api/settings", { method: "PUT", body: { review_seen: t.start } }).catch(() => {});   // offline: erscheint beim nächsten Laden wieder
  };
  $("#wk-x").onclick = seen;
  $("#wk-open").onclick = () => { seen(); openWeekReview(t.start); };
}

async function openWeekReview(start) {
  let r;
  try { r = await api(`/api/review/week${start ? `?start=${start}` : ""}`); }
  catch (e) { return toast(e.message); }
  openSheet(weekReviewHtml(r), root => {
    $("#wk-prev", root).onclick = () => openWeekReview(r.prev_start);
    if (r.next_start) $("#wk-next", root).onclick = () => openWeekReview(r.next_start);
    $$("[data-day]", root).forEach(d => (d.onclick = () => { closeSheet(); location.hash = "#heute"; goDay(d.dataset.day); }));
  }, true);
}

function weekReviewHtml(r) {
  const P = isPoints(), t = r.trend, tr = r.training;
  const head = `<h2>🗓 Wochenrückblick</h2>
    <div class="daynav"><button class="btn icon small-icon" id="wk-prev" aria-label="Woche zurück">‹</button>
      <b>${weekLabel(r)}</b>
      <button class="btn icon small-icon" id="wk-next" aria-label="Woche vor" ${r.next_start ? "" : "disabled"}>›</button></div>`;
  if (!r.logged) return `${head}<div class="empty">In dieser Woche wurde nichts erfasst${r.plan_days.urlaub === 7 ? " – Urlaub" : ""}.</div>`;
  const plans = Object.entries(r.plan_days).map(([k, n]) => `${n} × ${PAUSE_LABEL[k] || "Refeed-Tag"}`).join(", ");
  const prev = r.prev.logged ? (P ? `${num1.format(r.prev.avg_points)} P` : `${num.format(r.prev.avg_kcal)} kcal`) : null;
  const prot = r.targets.protein, satMax = r.targets.satfat;
  return `${head}
    ${r.complete ? "" : `<p class="note center">Zwischenstand, die Woche läuft noch.</p>`}
    <div class="tiles three">
      <div class="tile"><div class="v">${r.in_budget}/${r.logged}</div><div class="l">Tage im Budget</div></div>
      <div class="tile"><div class="v">${fmtSigned(P ? r.balance_points : r.balance_kcal)}</div><div class="l">${unit()} Bilanz der Woche</div></div>
      <div class="tile"><div class="v">${t ? fmtSigned(t.delta) : "–"}</div><div class="l">kg Trend</div></div>
    </div>
    <div class="week">${r.days.map(d => {
      const cls = !d.entries ? "" : d.plan === "urlaub" ? "" : (P ? d.left_points : d.left_kcal) >= 0 ? "ok" : "over";
      return `<div class="${cls}" data-day="${d.day}">${WEEKDAYS[(new Date(d.day + "T12:00").getDay() + 6) % 7]}<b>${d.entries ? num.format(P ? d.points : d.kcal) : PLAN_ICON[d.plan] || "–"}</b></div>`;
    }).join("")}</div>
    <ul class="list mt">
      ${r.best ? `<li><span class="ic">⭐</span><div class="bd"><b>Bester Tag: ${fmtDay(r.best.day, { weekday: "long" })}</b><div class="meta">${num.format(P ? r.best.left_points : r.best.left_kcal)} ${unit()} unter Budget</div></div></li>` : ""}
      <li><span class="ic">📊</span><div class="bd"><b>Ø ${P ? `${num1.format(r.avg_points)} P` : `${num.format(r.avg_kcal)} kcal`} am Tag</b><div class="meta">${prev ? `Vorwoche Ø ${prev}` : "Vorwoche ohne Einträge"} · ${r.logged} von 7 Tagen erfasst</div></div></li>
      ${t ? `<li><span class="ic">⚖️</span><div class="bd"><b>Trend ${num1.format(t.start)} → ${num1.format(t.end)} kg</b><div class="meta">${t.weighings}× gewogen, zuletzt ${num1.format(t.last_weight)} kg</div></div></li>` : ""}
      ${plans ? `<li><span class="ic">📅</span><div class="bd"><b>${plans}</b><div class="meta">Urlaubstage zählen nicht mit</div></div></li>` : ""}
    </ul>
    <h3>Ø Nährwerte je erfasstem Tag</h3>
    ${macroHtml(r.avg)}
    ${targetBars(r.avg, prot, satMax)}
    <h3>💡 Für diese Woche</h3>
    ${tipsHtml(reviewTips(r.avg, prot, satMax, false))}
    <h3>Bewegung</h3>
    <div class="tiles three">
      <div class="tile"><div class="v">${r.steps_avg ? num.format(r.steps_avg) : "–"}</div><div class="l">Ø Schritte</div></div>
      <div class="tile"><div class="v">${tr.days}</div><div class="l">Trainingstage</div></div>
      <div class="tile"><div class="v">+${P ? num.format(tr.points) : num.format(tr.kcal)}</div><div class="l">${P ? "Punkte" : "kcal"} Training</div></div>
    </div>
    ${tr.sports.length ? `<ul class="list">${tr.sports.map(x => `<li><span class="ic">${x.icon}</span><div class="bd"><b>${esc(x.name)}</b>
      <div class="meta">${x.count}× · ${fmtMin(x.minutes)}</div></div></li>`).join("")}</ul>` : ""}
    <p class="note">Tipp auf einen Tag öffnet ihn auf Heute.</p>`;
}

function activityHtml() {
  const a = S.overview.activity, goal = S.settings.steps_goal || 8000;
  const steps = a && a.steps ? a.steps : 0;
  const src = !a || !a.source ? "Tippen zum Eintragen" :
    a.source === "hc" ? `Health Connect · ${fmtAgo(a.updated)}` : "von Hand eingetragen";
  const ws = ((a && a.workouts) || []).filter(w => !w.duplicate);   // doppelt gemeldete Einheiten zählen nicht, also auch nicht zeigen
  return `<div class="card" id="act-card" style="cursor:pointer"><div class="card-head"><h2>👟 ${num.format(steps)} Schritte</h2>
    <small>${a && a.act_points ? `+${isPoints() ? a.act_points + " P" : a.act_kcal + " kcal"}` : `Ziel ${num.format(goal)}`}</small></div>
    <div class="progress${steps >= goal ? " good" : ""}"><i style="width:${Math.min(steps / goal, 1) * 100}%"></i></div>
    <small>${esc(src)}</small>
    ${ws.length ? `<ul class="list mt">${ws.map(w => tapRow(`data-workout="${esc(w.id)}"`, `<span style="font-size:1.4rem">${w.icon}</span>
      <div class="bd"><b>${esc(w.name)}</b><div class="meta">${fmtMin(w.minutes)} · ${esc(w.intensity)}${w.source === "hc" ? " · ⌚ Uhr" : ""}</div></div>
      <span class="val">${workoutVal(w)}</span>`)).join("")}</ul>` : ""}
    ${a && a.train_capped ? `<p class="note">Tagesgrenze von ${S.training.max_points_day} Trainingspunkten erreicht.</p>` : ""}
    <button class="btn small block mt" id="train-add">+ Training</button></div>`;
}
function fmtMin(m) {
  m = Math.round(m);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}
function workoutVal(w) {
  if (w.duplicate) return `<span class="muted">doppelt</span>`;
  if (!w.kcal && w.covered_steps) return `<span class="muted">über Schritte</span>`;
  return `+${fmtVal(w.points, w.kcal)}`;
}

/* ---------- Training ---------- */

// Vorschau wie auf dem Server (training.day_credit): kcal über Ruhe × 50 %, schon gezählte Schritte abgezogen
function trainCredit(kind, inten, minutes, freeSteps) {
  const T = S.training, sp = T.sports[kind], kg = S.overview.budget.weight;
  const met = sp.met[Math.max(0, T.intensities.findIndex(x => x[0] === inten))];
  const net = Math.max(0, met - 1) * kg * minutes / 60;
  const covered = Math.min(Math.floor(sp.spm * minutes), Math.max(0, freeSteps));
  const kcal = Math.max(0, net - covered * kg * T.kcal_per_step_kg) * T.credit;
  return { met, kcal, covered, points: Math.floor(kcal / T.kcal_per_point + 0.5) };
}

// Warum eine Einheit „über Schritte“ zeigt oder später weniger bringt: ihre Schritte stecken auch im Schrittbonus
function coveredNote(w) {
  const sp = w && S.training.sports[w.kind];
  if (!sp || !sp.spm) return "";
  const own = Math.floor(sp.spm * w.minutes), base = num.format(S.settings.steps_baseline);
  if (w.covered_steps && !w.kcal) return `<p class="note">👟 Zählt schon über den Schrittbonus.</p>${more(`👟 Die rund ${num.format(w.covered_steps)} Schritte dieser Einheit zählen schon im Schrittbonus oben, weil du heute über ${base} Schritte gekommen bist. Damit nichts doppelt zählt, bleibt für das Training selbst nichts übrig. Verloren geht nichts: Die Punkte stecken im Schrittbonus.`)}`;
  if (w.covered_steps) return `<p class="note">👟 ${num.format(w.covered_steps)} Schritte davon zählen schon im Schrittbonus.</p>`;
  if (S.overview.day === S.today && own > 0) return `<p class="note">👟 Ab ${base} Schritten am Tag zählen die Schritte dieser Einheit über den Schrittbonus.</p>${more(`👟 Die rund ${num.format(own)} Schritte dieser Einheit stecken auch in deinen Tagesschritten. Kommst du heute über ${base} Schritte, zählen sie über den Schrittbonus. Dann bringt das Training hier weniger oder zeigt „über Schritte“, insgesamt bleibt es etwa gleich.`)}`;
  return "";
}

function openWorkout(w = null) {
  const T = S.training; if (!T) return;
  const a = S.overview.activity || {};
  const free = (a.extra_steps || 0) - (a.workouts || []).filter(x => !w || x.id !== w.id).reduce((n, x) => n + (x.covered_steps || 0), 0);
  const hc = !!(w && w.source === "hc");
  const kind = w ? w.kind : (store("fp_sport") || "schwimmen");
  const cap = t => t[0].toUpperCase() + t.slice(1);
  openSheet(`<h2>${w ? `${w.icon} Training` : "💪 Training eintragen"}</h2>
    ${hc ? `<p class="note" style="margin-top:0">Von der Uhr über Health Connect${w.title ? ` · „${esc(w.title)}“` : ""} · ${new Date(w.start).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", hour12: false })} Uhr · ${fmtMin(w.minutes)}. Stimmt die Sportart nicht, hier ändern.</p>` : ""}
    ${w && w.duplicate ? `<p class="note" style="color:var(--warn)">Diese Einheit steckt schon in einer anderen (zwei Apps haben sie nach Health Connect geschrieben) und zählt deshalb nicht.</p>` : coveredNote(w)}
    <label class="f"><span>Sportart</span></label>
    ${chipGroup("kind", Object.entries(T.sports).map(([k, sp]) => [k, `${sp.icon} ${esc(sp.name)}`]), kind, false, "wrap")}
    ${hc ? "" : `<label class="f mt"><span>Dauer in Minuten</span>${decField('class="big" id="t-min"', numIn.format(w ? w.minutes : 30))}</label>
      ${chipGroup("quick", [15, 30, 45, 60, 90].map(m => [m, `${m} min`]), w ? null : 30)}`}
    <label class="f mt"><span>Intensität</span></label>
    ${chipGroup("inten", T.intensities.map(([k]) => [k, cap(k)]), w ? w.intensity : "mittel")}
    <p class="note" id="t-hint"></p>
    <div class="amount-preview"><div class="big" id="t-pv"></div><small id="t-pv2"></small></div>
    <div class="row nowrap mt">${w ? `<button class="btn danger" id="t-del">Löschen</button>` : ""}<button class="btn primary grow" id="t-save">${w ? "Speichern" : "Eintragen"}</button></div>
    <p class="note">Gezählt wird die Hälfte des Verbrauchs, höchstens ${T.max_points_day} Punkte am Tag.</p>${more(`Gezählt wird nur, was über dem Ruheverbrauch liegt, davon die Hälfte, wie bei den Schritten. Schritte, die beim Gehen, Laufen oder Wandern schon gezählt haben, zieht FitPath ab. Höchstens ${T.max_points_day} Trainingspunkte am Tag.`)}`, root => {
    const minutes = () => hc ? w.minutes : (parseNum($("#t-min", root).value) || 0);
    const update = () => {
      const k = chipVal(root, "kind"), i = chipVal(root, "inten"), m = minutes();
      const r = trainCredit(k, i, m, free);
      $("#t-pv", root).textContent = w && w.duplicate ? "zählt nicht" : `+${fmtVal(r.points, r.kcal)}`;
      $("#t-pv2", root).textContent = r.covered ? `${num.format(r.covered)} Schritte davon zählen schon über den Schrittbonus`
        : `Belastung ${num1.format(r.met)} MET · ${Math.round(r.kcal)} kcal gutgeschrieben`;
      $("#t-hint", root).textContent = (T.intensities.find(x => x[0] === i) || [, ""])[1];
      $("#t-save", root).disabled = !hc && !(m >= 3 && m <= 720);
    };
    bindChips(root, g => { if (g === "quick") $("#t-min", root).value = chipVal(root, "quick"); update(); });
    $("#t-min", root) && ($("#t-min", root).oninput = () => { $$('[data-group="quick"] .chip', root).forEach(c => c.classList.remove("on")); update(); });
    update();
    $("#t-save", root).onclick = () => once("workout", async () => {
      const body = { kind: chipVal(root, "kind"), intensity: chipVal(root, "inten") };
      if (!hc) body.minutes = minutes();
      try {
        S = w ? await api(`/api/workouts/${encodeURIComponent(w.id)}`, { method: "PUT", body })
          : await api("/api/workouts", { method: "POST", body: { ...body, id: uuid(), day: S.overview.day } });
      } catch (e) { return toast(e.message); }
      store("fp_sport", body.kind);
      vibrate(30); closeSheet(); viewToday();
      toast(w ? "Gespeichert" : "Training eingetragen");
    });
    $("#t-del", root) && ($("#t-del", root).onclick = async () => {
      try { S = await api(`/api/workouts/${encodeURIComponent(w.id)}`, { method: "DELETE" }); } catch (e) { return toast(e.message); }
      closeSheet(); viewToday();
      toast(hc ? "Ausgeblendet – kommt auch mit der Uhr nicht wieder" : "Gelöscht");
    });
  });
}

// „Mitte März“ statt eines genauen Tages: das Tempo schwankt
function fmtAbout(iso) {
  const d = new Date(iso + "T12:00:00"), day = d.getDate();
  const part = day <= 10 ? "Anfang" : day <= 20 ? "Mitte" : "Ende";
  const year = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : "";
  return `${part} ${d.toLocaleDateString("de-DE", { month: "long" })}${year}`;
}
function forecastHtml(f, goal) {
  if (!f) return "";
  if (f.stalled) return `<p class="note">📅 Keine Prognose: Der Trend zeigt seit drei Wochen nicht nach unten.</p>${more(`📅 Prognose gerade nicht möglich: Der Trend zeigt seit drei Wochen nicht nach unten. Plateaus sind normal, oft geht es danach wieder runter.`)}`;
  const when = f.far ? "in mehr als fünf Jahren" : `etwa <b>${fmtAbout(f.date)}</b> (in ${f.weeks} ${f.weeks === 1 ? "Woche" : "Wochen"})`;
  const base = f.basis === "plan" ? `mit deinem geplanten Tempo von ${num1.format(f.per_week)} kg pro Woche`
    : `bei deinem Tempo von ${num1.format(f.per_week)} kg pro Woche${f.capped ? " (gedeckelt auf 1 % pro Woche, am Anfang ist viel Wasser dabei)" : ""}`;
  return `<p class="note">📅 ${num1.format(goal)} kg ${when}</p>
    ${more(`Gerechnet ${base}.${f.basis === "plan" ? " Genauer, sobald drei Wochen Wiegewerte da sind." : ""} Schon −5 % Körpergewicht senken Blutdruck und Blutzucker messbar.`)}`;
}

function weightMiniHtml() {
  const b = S.body;
  if (!b || !b.trend) return "";
  const weighDay = (S.settings.weigh_days || []).includes((new Date().getDay() + 6) % 7);
  return `<a class="card" href="#gewicht" style="display:block;text-decoration:none;color:inherit">
    <div class="card-head"><h2>⚖️ ${num1.format(b.trend)} kg</h2><small>Trend${b.rate != null ? ` · ${fmtSigned(b.rate)} kg/Woche` : ""}</small></div>
    ${b.weight ? `<small style="display:block;margin-bottom:6px">Waage ${b.weighed_today ? "heute" : fmtDay(b.day)}: <b>${num1.format(b.weight)} kg</b></small>` : ""}
    ${b.progress != null ? `<div class="progress"><i style="width:${b.progress * 100}%"></i></div><small>${num1.format(b.lost)} kg geschafft · Ziel ${num1.format(b.goal)} kg${b.forecast && b.forecast.date ? ` etwa ${fmtAbout(b.forecast.date)}` : ""}</small>` : ""}
    ${!b.weighed_today && weighDay ? `<div class="mt"><button class="btn small primary" id="weigh-btn">Heute wiegen</button></div>` : ""}</a>`;
}

/* ---------- Intervallfasten ---------- */

// Stand jetzt, im Browser gerechnet, damit die Karte jede Minute weiterzählt (Server: fasting.status)
function fastNow() {
  const f = S.fasting; if (!f) return null;
  const now = new Date(), day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const at = (off, hm) => { const [h, m] = hm.split(":").map(Number); const x = new Date(day0); x.setDate(x.getDate() + off); x.setHours(h, m, 0, 0); return x; };
  let open = null, close = null;
  for (const off of [-1, 0]) {                       // Fenster darf über Mitternacht gehen
    const op = at(off, f.window_open), cl = new Date(op.getTime() + f.eat_hours * 3600e3);
    if (op <= now && now < cl) { open = op; close = cl; }
  }
  const next = at(0, f.window_open); if (next <= now) next.setDate(next.getDate() + 1);
  const last = f.last_meal ? new Date(f.last_meal) : null, manual = f.manual_since ? new Date(f.manual_since) : null;
  const since = last && manual ? (manual > last ? manual : last) : (last || manual);
  const eating = !!(open && last && last >= open && since === last);
  return { f, now, open, close, next, since, eating, hours: since ? (now - since) / 3600e3 : null };
}
const fmtDur = h => { const m = Math.max(0, Math.round(h * 60)); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`; };
const fmtClock = d => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", hour12: false });
const FAST_TOL = 0.25;

function fastHtml() {
  const x = fastNow(); if (!x) return "";
  const f = x.f, done = !x.eating && x.since && x.hours >= f.fast_hours - FAST_TOL;
  let bar = 0, line;
  if (x.eating) {
    bar = (x.now - x.open) / (x.close - x.open);
    line = `Essensfenster offen bis <b>${fmtClock(x.close)}</b> · noch ${fmtDur((x.close - x.now) / 3600e3)}`;
  } else if (x.since) {
    bar = x.hours / f.fast_hours;
    const goal = new Date(x.since.getTime() + f.fast_hours * 3600e3);
    line = done ? `<b>${fmtDur(x.hours)}</b> gefastet ✓ · ${x.open ? "Essensfenster ist offen" : `Fenster öffnet um ${fmtClock(x.next)}`}`
      : `Fastest seit <b>${fmtDur(x.hours)}</b> · ${f.fast_hours} h um ${fmtClock(goal)}`;
  } else line = "Noch keine Mahlzeit erfasst. Die Fastenzeit beginnt mit der letzten Mahlzeit des Tages.";
  const t = f.today;
  const sub = [t ? `Heute ${fmtDur(t.hours)} gefastet${t.ok ? " ✓" : ""}` : "", f.streak > 1 ? `🔥 ${f.streak} Tage in Folge` : ""].filter(Boolean).join(" · ");
  return `<div class="card" id="fast-card"><div class="card-head"><h2>⏳ Fasten ${esc(f.mode)}</h2><small>Fenster ${f.window_open}–${f.window_close}</small></div>
    <div class="progress${done ? " good" : ""}"><i style="width:${Math.min(Math.max(bar, 0), 1) * 100}%"></i></div>
    <small style="display:block">${line}</small>${sub ? `<small class="muted" style="display:block">${sub}</small>` : ""}
    ${x.eating || !x.since ? `<button class="btn small block mt" id="fast-start">${x.eating ? "Fertig gegessen – Fasten starten" : "Fasten jetzt starten"}</button>` : ""}</div>`;
}

function bindFast() {
  const bt = $("#fast-start"); if (!bt) return;
  bt.onclick = async () => {
    try { S = await api("/api/settings", { method: "PUT", body: { fast_since: new Date().toISOString() } }); }
    catch (e) { return toast(e.message); }
    vibrate(30); viewToday();
    toast("Fasten läuft. Wasser, Tee und schwarzer Kaffee gehen immer.");
  };
}

// Karte zählt jede Minute weiter, ohne den Rest von Heute neu zu zeichnen
setInterval(() => {
  const el = $("#fast-card");
  if (!el || !S || !S.fasting || document.hidden) return;
  el.outerHTML = fastHtml();
  bindFast();
}, 60000);

function fastStatsHtml() {
  const f = S.fasting; if (!f) return "";
  const W = 340, H = 120, P = 30, n = f.days.length, max = 24;
  const bw = (W - P) / n, Y = v => H - 16 - v / max * (H - 26);
  const bars = f.days.map((x, i) => x.hours != null ? `<rect x="${(P + i * bw + bw * .14).toFixed(1)}" y="${Y(Math.min(x.hours, max)).toFixed(1)}" width="${Math.max(bw * .72, 1).toFixed(1)}" height="${(Math.min(x.hours, max) / max * (H - 26)).toFixed(1)}" rx="2" fill="${x.ok ? "var(--good)" : "var(--accent)"}"><title>${x.day}: ${num1.format(x.hours)} h</title></rect>` : "").join("");
  const chart = f.days.some(x => x.hours != null) ? `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Fastenstunden pro Tag">
    <line x1="${P}" x2="${W}" y1="${Y(f.fast_hours).toFixed(1)}" y2="${Y(f.fast_hours).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 3"/>
    <text x="0" y="${(Y(f.fast_hours) + 3).toFixed(1)}">${f.fast_hours} h</text>${bars}</svg>` : `<div class="empty">Noch kein Tag mit Mahlzeit am Vorabend und am Morgen.</div>`;
  return `<div class="card"><div class="card-head"><h2>⏳ Fasten ${esc(f.mode)}</h2><small>letzte 14 Tage</small></div>
    <div class="tiles three">
      <div class="tile"><div class="v">${f.week_ok}/${f.week_days}</div><div class="l">geschafft (7 Tage)</div></div>
      <div class="tile"><div class="v">${f.avg_hours != null ? num1.format(f.avg_hours) + " h" : "–"}</div><div class="l">Ø Fastenzeit (30 Tage)</div></div>
      <div class="tile"><div class="v">${f.streak}</div><div class="l">Tage in Folge</div></div></div>
    ${chart}
    <div class="legend"><span><i style="background:var(--good)"></i>geschafft</span><span><i style="background:var(--accent)"></i>kürzer</span><span><i style="background:var(--muted)"></i>Ziel</span></div>
    <p class="note">Gezählt von der letzten Mahlzeit bis zur ersten am nächsten Tag. Tage ohne Einträge am Vorabend fehlen.</p></div>`;
}

/* ---------- Motivation: Level, Challenge, Abzeichen ---------- */

function levelHtml() {
  const m = S.motivation; if (!m) return "";
  const x = m.xp;
  return `<a class="card" href="#erfolge" style="display:block;text-decoration:none;color:inherit;padding:12px 16px">
    <div class="spread"><b>🌱 Level ${x.level} · ${esc(x.name)}</b><small>${num.format(x.points)} XP${m.streak > 1 ? ` · 🔥 ${m.streak} Tage` : ""} ›</small></div>
    <div class="progress"><i style="width:${(x.progress * 100).toFixed(1)}%"></i></div></a>`;
}

function challengeHtml() {
  const c = S.motivation && S.motivation.challenge; if (!c) return "";
  const left = Math.max(0, Math.round((new Date(c.ends + "T23:59:59") - Date.now()) / 86400e3));
  return `<div class="card" style="padding:12px 16px${c.done ? ";border-color:var(--good)" : ""}">
    <div class="spread"><b>${c.icon} ${esc(c.title)}</b><small>${c.done ? `✓ +${c.xp} XP` : `noch ${left} ${left === 1 ? "Tag" : "Tage"}`}</small></div>
    <div class="progress${c.done ? " good" : ""}"><i style="width:${c.progress / c.target * 100}%"></i></div>
    <div class="spread"><small class="muted">Wochen-Challenge · ${c.progress} von ${c.target}</small>
      ${c.done ? "" : `<button class="btn small" id="ch-skip">Andere</button>`}</div></div>`;
}
function bindChallenge() {
  $("#ch-skip") && ($("#ch-skip").onclick = async () => {
    try { S = await api("/api/challenge/skip", { method: "POST" }); } catch (e) { return toast(e.message); }
    viewToday();
  });
}

function viewAchievements() {
  const m = S.motivation, x = m.xp;
  view.innerHTML = `<div class="card hero"><div class="big-emoji">🌱</div>
      <h1>Level ${x.level} · ${esc(x.name)}</h1><p class="muted">${num.format(x.points)} XP · noch ${num.format(Math.max(0, x.high - x.points))} bis Level ${x.level + 1}</p>
      <div class="progress"><i style="width:${x.progress * 100}%"></i></div>
      <div class="tiles three mt"><div class="tile"><div class="v">🔥 ${m.streak}</div><div class="l">Tage in Folge</div></div>
        <div class="tile"><div class="v">${m.best_streak}</div><div class="l">längste Serie</div></div>
        <div class="tile"><div class="v">${m.challenges_done}</div><div class="l">Challenges geschafft</div></div></div></div>
    ${challengeHtml()}
    <div class="card"><h2>🏅 Abzeichen</h2><div class="badges">${m.badges.map(b => `<div class="badge${b.unlocked ? "" : " off"}" title="${esc(b.title)}">
      <span class="e">${b.icon}</span>${esc(b.title)}${b.unlocked ? `<small class="muted">${fmtDay(b.unlocked.slice(0, 10), { day: "2-digit", month: "2-digit" })}</small>`
        : `<div class="progress"><i style="width:${b.progress * 100}%"></i></div>`}</div>`).join("")}</div></div>
    <div class="card"><h2>So entstehen die XP</h2><ul class="list">${x.parts.map(p => `<li><div class="bd"><b>${esc(p.label)}</b><div class="meta">${num.format(p.count)} × ${p.each} XP</div></div><span class="val">${num.format(p.xp)}</span></li>`).join("")}</ul></div>`;
  bindChallenge();
}

/* Konfetti bei neuem Abzeichen, Level-Aufstieg und geschaffter Challenge */
function pendingCelebrations() {
  const m = S.motivation; if (!m) return [];
  const unlocked = m.badges.filter(b => b.unlocked).map(b => b.id);
  const ch = m.challenge && m.challenge.done ? `${m.challenge.week}:${m.challenge.id}` : null;
  const seen = store("fp_seen");
  const now = { unlocked, level: m.xp.level, challenges: ch ? [ch] : [] };
  if (!seen) { store("fp_seen", now); return []; }   // erster Start: nichts nachholen
  const out = [];
  unlocked.filter(id => !seen.unlocked.includes(id)).forEach(id => {
    const b = m.badges.find(x => x.id === id); out.push({ icon: b.icon, title: b.title, text: "Neues Abzeichen" });
  });
  if (m.xp.level > (seen.level || 1)) out.push({ icon: "🌱", title: `Level ${m.xp.level}: ${m.xp.name}`, text: "Du kommst voran" });
  if (ch && !(seen.challenges || []).includes(ch)) out.push({ icon: "🏁", title: "Challenge geschafft", text: `${m.challenge.title} · +${m.challenge.xp} XP` });
  store("fp_seen", { unlocked, level: Math.max(now.level, seen.level || 1), challenges: [...new Set([...(seen.challenges || []), ...now.challenges])].slice(-30) });
  return out;
}
function celebrate(items) {
  if (!items.length || $(".celebrate")) return;
  const [it, ...rest] = items;
  const wrap = document.createElement("div");
  wrap.className = "celebrate";
  wrap.innerHTML = `<canvas></canvas><div class="celebrate-card"><div class="big-emoji">${it.icon}</div><h1>${esc(it.title)}</h1>
    <p class="muted">${esc(it.text)}</p><button class="btn primary block mt">Weiter</button></div>`;
  document.body.appendChild(wrap);
  vibrate([80, 50, 80, 50, 160]);
  const canvas = wrap.querySelector("canvas"), ctx = canvas.getContext("2d");
  const W = canvas.width = innerWidth * devicePixelRatio, H = canvas.height = innerHeight * devicePixelRatio;
  const colors = ["#ff8a3d", "#4ade80", "#fbbf24", "#f87171", "#60a5fa", "#a78bfa"];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const parts = reduce ? [] : Array.from({ length: 160 }, () => ({
    x: W / 2 + (Math.random() - .5) * W * .2, y: H * .35, vx: (Math.random() - .5) * 26 * devicePixelRatio,
    vy: (-Math.random() * 22 - 6) * devicePixelRatio, s: (5 + Math.random() * 6) * devicePixelRatio,
    r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: colors[Math.floor(Math.random() * colors.length)] }));
  let frame = 0, raf;
  const tick = () => {
    ctx.clearRect(0, 0, W, H);
    parts.forEach(p => {
      p.vy += .55 * devicePixelRatio; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    });
    if (++frame < 220) raf = requestAnimationFrame(tick);
  };
  if (parts.length) tick();
  wrap.querySelector("button").onclick = () => { cancelAnimationFrame(raf); wrap.remove(); celebrate(rest); };
}

/* ---------- Heißhunger-SOS ---------- */

const SOS_TIPS = ["Ein großes Glas Wasser trinken – Durst fühlt sich oft wie Hunger an.", "Zähne putzen: danach schmeckt Süßes kaum.",
  "Zehn Minuten raus an die Luft oder einmal um den Block.", "Einen Tee kochen und bewusst trinken.", "Jemanden anrufen oder eine Nachricht schreiben.",
  "Hände beschäftigen: aufräumen, abwaschen, ein Rätsel.", "Heißhunger ist eine Welle: Sie steigt, erreicht einen Gipfel und ebbt nach wenigen Minuten ab.",
  "Wenn doch etwas: Obst oder Gemüse kosten 0 Punkte."];

let swapCat = null;   // Lieber-Tausch-Katalog, einmal je Sitzung geladen

function swapVal(x) {
  return isPoints() ? (x.points ? `${x.points} P` : `<span class="zero">0 P</span>`) : `${x.kcal} kcal`;
}

function swapCard(c) {
  const P = isPoints(), o = overview(), t = c.treat;
  const left = o.day === S.today ? (P ? o.week.today_left_points : o.week.today_left_kcal) : null;
  let hint = "";
  if (t && left != null) {
    const cost = P ? t.points : t.kcal, unit = P ? "P" : "kcal";
    hint = left >= cost ? `Du hast heute noch ${left} ${unit} – das passt rein. Langsam essen, ohne Handy oder Fernseher.`
      : `Du hast heute noch ${left} ${unit} – das wären ${cost - Math.max(left, 0)} ${unit} drüber (geht aus der Wochenreserve).`;
  }
  return `<div class="card" style="border-color:var(--accent)"><small class="muted">Lieber so – Lust auf ${esc(c.label)}</small>
    <ul class="list">${c.swaps.map(x => tapRow(`data-swap="${esc(x.key)}"`, `<div class="bd"><b>${esc(x.name)}</b>
      <div class="meta">${esc(x.tip)}${x.uses ? ` · ${x.uses}× gewählt` : ""}</div></div><span class="val">${swapVal(x)}</span>`)).join("")}</ul>
    <p class="note">Tippen = als Snack erfassen und Heißhunger als überstanden zählen.</p>
    ${t ? `<div class="spread mt"><div><b>Oder bewusst genießen:</b> ${esc(t.name)} = ${swapVal(t)}<div class="note">${hint}</div></div></div>
      <button class="btn block mt" id="sos-treat">🍫 Bewusst genießen und erfassen</button>` : ""}</div>`;
}

function openSOS() {
  const s = S.settings, triggers = s.craving_triggers || [];
  const id = uuid(), started = Date.now(), total = 600;
  let timer = null, trigger = null, intensity = 6, food = null;
  const save = async (resisted, swap = null) => {      // liefert den Grund, wenn es nicht geklappt hat
    const body = { id, kind: "craving", trigger, intensity, resisted, food: food && food.key, swap, duration_s: Math.round((Date.now() - started) / 1000) };
    try { S = await api("/api/events", { method: "POST", body }); return ""; } catch (e) { return `Heißhunger nicht gespeichert: ${e.message}`; }
  };
  const logParts = async parts => {
    for (const p of parts) {
      if (!(await saveEntry({ ...p, id: uuid(), meal: "snack", day: S.today }))) return false;
    }
    lists = null;
    return true;
  };
  openSheet(`<h2>🍫 Heißhunger</h2>
    <p class="muted">Was ist gerade los?</p>
    ${chipGroup("trig", triggers.map(t => [t, esc(t)]), null, false, "wrap")}
    <label class="f"><span>Wie stark? <b id="int-v">${intensity}</b> von 10</span><input type="range" min="1" max="10" value="${intensity}" id="int"></label>
    <div id="sos-plan"></div>
    <div id="sos-food"></div>
    <div id="sos-swap"></div>
    <div class="center"><div class="ring">${ringSvg(1, false)}<div class="t"><b id="sos-clock">10:00</b><span>Welle aussitzen</span></div></div></div>
    <p class="center" id="sos-tip">${esc(SOS_TIPS[0])}</p>
    <div class="row nowrap mt"><button class="btn grow" id="sos-ate">Doch gegessen</button><button class="btn primary grow" id="sos-ok">💪 Geschafft</button></div>
    <button class="btn block mt" data-close>Abbrechen (nichts speichern)</button>`, root => {
    const showPlan = () => {
      const plan = trigger && (s.plans || {})[trigger];
      $("#sos-plan", root).innerHTML = trigger ? (plan ? `<div class="card" style="border-color:var(--accent)"><small class="muted">Dein Plan bei ${esc(trigger)}</small><p><b>${esc(plan)}</b></p></div>`
        : `<p class="note">Noch kein Plan für ${esc(trigger)} – unter <b>Mehr → Wenn-Dann-Pläne</b> anlegen.</p>`) : "";
    };
    bindChips(root, (_, v) => { trigger = v; showPlan(); });
    const showFoods = () => {
      if (!swapCat || !swapCat.length) return;
      $("#sos-food", root).innerHTML = `<p class="muted">Worauf hast du Lust?</p><div class="chips">${swapCat.map(c =>
        `<button type="button" class="chip${food && food.key === c.key ? " on" : ""}" data-food="${esc(c.key)}">${c.emoji} ${esc(c.label)}</button>`).join("")}</div>`;
    };
    const showSwaps = () => {
      $("#sos-swap", root).innerHTML = food ? swapCard(food) : "";
      const tb = $("#sos-treat", root);
      tb && (tb.onclick = async () => {
        if (!(await logParts(food.treat.parts))) return;
        const err = await save(false, "genuss"); closeSheet(); viewToday();
        toast(err ? `${food.treat.name} erfasst. ${err}` : "Bewusst genießen – ist erfasst. Kein schlechtes Gewissen.", err ? 6000 : 2600);
      });
    };
    $("#sos-food", root).onclick = e => {
      const b = e.target.closest("[data-food]"); if (!b) return;
      food = food && food.key === b.dataset.food ? null : swapCat.find(c => c.key === b.dataset.food);
      showFoods(); showSwaps();
    };
    $("#sos-swap", root).onclick = async e => {
      const li = e.target.closest("[data-swap]"); if (!li || !food) return;
      const x = food.swaps.find(w => w.key === li.dataset.swap);
      if (!x || !(await logParts(x.parts))) return;
      const err = await save(true, x.key); swapCat = null; closeSheet(); viewToday();
      if (err) return toast(`${x.name} erfasst. ${err}`, 6000);
      toast(`Guter Tausch: ${x.name} erfasst. +15 XP 💪`); celebrate(pendingCelebrations());
    };
    if (swapCat) showFoods();
    else api("/api/swaps").then(c => { swapCat = c; showFoods(); }).catch(() => { /* offline: ohne Tausch-Vorschläge */ });
    $("#int", root).oninput = e => { intensity = +e.target.value; $("#int-v", root).textContent = intensity; };
    let tip = 0;
    timer = setInterval(() => {
      const left = Math.max(0, total - Math.round((Date.now() - started) / 1000));
      $("#sos-clock", root).textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`;
      $(".ring", root).firstElementChild.outerHTML = ringSvg(left / total, false);
      if ((total - left) % 30 === 0 && left < total) $("#sos-tip", root).textContent = SOS_TIPS[++tip % SOS_TIPS.length];
      if (!left) { clearInterval(timer); vibrate([100, 50, 100]); $("#sos-tip", root).textContent = "Zehn Minuten geschafft – die Welle ist vorbei. Wie geht's dir jetzt?"; }
    }, 1000);
    sheetCleanup = () => clearInterval(timer);
    $("#sos-ok", root).onclick = async () => {
      const err = await save(true); if (err) return toast(err, 6000);      // Blatt bleibt offen, noch einmal tippen geht
      swapCat = null; closeSheet(); viewToday(); toast("Durchgehalten · +15 XP 💪"); celebrate(pendingCelebrations());
    };
    $("#sos-ate", root).onclick = async () => {
      const err = await save(false); closeSheet(); viewToday();
      toast(err || "Kein Drama. Trag's ein, dann bleibt die Übersicht ehrlich.", err ? 6000 : 2600); openAdd("snack", food ? food.search : "");
    };
  });
}

function plansHtml(s) {
  return (s.craving_triggers || []).map(t => `<div class="row nowrap" style="margin:6px 0"><label class="f grow" style="margin:0"><span>Wenn <b>${esc(t)}</b>, dann …</span>
    <textarea data-plan="${esc(t)}" rows="2" maxlength="200">${esc((s.plans || {})[t] || "")}</textarea></label>
    <button class="btn icon small-icon" data-rmtrig="${esc(t)}" aria-label="Auslöser entfernen" style="align-self:flex-end">✕</button></div>`).join("");
}
function bindPlans() {
  const collect = () => ({
    craving_triggers: $$("[data-plan]").map(i => i.dataset.plan),
    plans: Object.fromEntries($$("[data-plan]").map(i => [i.dataset.plan, i.value.trim()]).filter(([, v]) => v)),
  });
  const redraw = data => { $("#plans").innerHTML = plansHtml({ ...S.settings, ...data }); bindRm(); };
  const bindRm = () => $$("[data-rmtrig]").forEach(b => (b.onclick = () => {
    const c = collect(); c.craving_triggers = c.craving_triggers.filter(t => t !== b.dataset.rmtrig); delete c.plans[b.dataset.rmtrig]; redraw(c);
  }));
  bindRm();
  $("#add-trigger").onclick = () => {
    const t = $("#new-trigger").value.trim(); if (!t) return;
    const c = collect(); if (!c.craving_triggers.includes(t)) c.craving_triggers.push(t);
    $("#new-trigger").value = ""; redraw(c);
  };
  $("#plans-save").onclick = async () => {
    try { S = await api("/api/settings", { method: "PUT", body: collect() }); toast("Pläne gespeichert"); } catch (e) { toast(e.message); }
  };
}

/* ---------- Statistik: BMI und Heißhunger ---------- */

const BMI_CLASSES = [[0, 18.5, "Untergewicht", "var(--warn)"], [18.5, 25, "Normalgewicht", "var(--good)"], [25, 30, "Übergewicht", "var(--warn)"],
  [30, 35, "Adipositas Grad I", "var(--bad)"], [35, 40, "Adipositas Grad II", "var(--bad)"], [40, 99, "Adipositas Grad III", "var(--bad)"]];
function bmiClass(v) { return BMI_CLASSES.find(([lo, hi]) => v >= lo && v < hi) || BMI_CLASSES[BMI_CLASSES.length - 1]; }

function bmiHtml(weights) {
  const h = (S.settings.height_cm || 0) / 100, b = S.body;
  if (!h || !b || !b.bmi) return "";
  const bmi = b.bmi, goalBmi = b.goal ? b.goal / (h * h) : null, c = bmiClass(bmi);
  const pos = v => Math.max(0, Math.min(100, (v - 15) / 25 * 100));   // Skala 15 … 40
  const seg = BMI_CLASSES.filter(([lo]) => lo < 40).map(([lo, hi, , col]) => `<i style="left:${pos(Math.max(lo, 15))}%;width:${pos(Math.min(hi, 40)) - pos(Math.max(lo, 15))}%;background:${col}"></i>`).join("");
  const series = weights.map(w => ({ day: w.day, bmi: Math.round(w.trend / (h * h) * 10) / 10 }));
  const n25 = (25 * h * h).toFixed(1).replace(".", ",");
  return `<div class="card"><div class="card-head"><h2>📏 BMI</h2><small>Größe ${num.format(S.settings.height_cm)} cm</small></div>
    <div class="spread"><div><div style="font-size:2rem;font-weight:600">${num1.format(bmi)}</div><small style="color:${c[3]}">${c[2]}</small></div>
      ${goalBmi ? `<div style="text-align:right"><div style="font-size:1.2rem;font-weight:600">${num1.format(goalBmi)}</div><small class="muted">beim Zielgewicht ${num1.format(b.goal)} kg</small></div>` : ""}</div>
    <div class="bmi-scale">${seg}<b style="left:${pos(bmi)}%"></b>${goalBmi ? `<u style="left:${pos(goalBmi)}%"></u>` : ""}</div>
    <div class="spread note" style="font-size:.72rem"><span>15</span><span>18,5</span><span>25</span><span>30</span><span>35</span><span>40</span></div>
    ${series.length >= 2 ? chartBMI(series) : ""}
    <p class="note">Normalgewicht beginnt bei dir unter ${n25} kg.</p>${more(`Normalgewicht (BMI unter 25) beginnt bei deiner Größe unter ${n25} kg. Der BMI berücksichtigt keine Muskelmasse und ist nur ein grober Richtwert (Einteilung nach WHO).`)}</div>`;
}

function chartBMI(series) {
  const W = 340, H = 120, P = 30;
  const vals = series.map(s => s.bmi);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { lo -= .5; hi += .5; }
  const t0 = new Date(series[0].day).getTime(), t1 = new Date(series[series.length - 1].day).getTime() || t0 + 1;
  const X = d => P + (new Date(d).getTime() - t0) / Math.max(t1 - t0, 1) * (W - P - 6), Y = v => 8 + (hi - v) / (hi - lo) * (H - 24);
  const path = series.map((s, i) => `${i ? "L" : "M"}${X(s.day).toFixed(1)},${Y(s.bmi).toFixed(1)}`).join("");
  const lines = [25, 30, 35].filter(v => v > lo && v < hi).map(v => `<line x1="${P}" x2="${W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--warn)" stroke-dasharray="4 3"/><text x="0" y="${(Y(v) + 3).toFixed(1)}">${v}</text>`).join("");
  return `<svg class="chart mt" viewBox="0 0 ${W} ${H}" role="img" aria-label="BMI-Verlauf">
    <text x="0" y="12">${num1.format(hi)}</text><text x="0" y="${H - 12}">${num1.format(lo)}</text>${lines}
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function cravingHtml(c) {
  if (!c || !c.total) return `<div class="card"><div class="card-head"><h2>🍫 Heißhunger</h2></div>
    <p class="note">Noch nichts erfasst. Wenn Heißhunger kommt, oben auf <b>🍫 SOS</b> tippen.</p></div>`;
  const rate = Math.round(c.resisted / c.total * 100);
  return `<div class="card"><div class="card-head"><h2>🍫 Heißhunger</h2><small>${c.resisted} von ${c.total} überstanden</small></div>
    <div class="progress good"><i style="width:${rate}%"></i></div><small>${rate} % ausgesessen</small>
    ${c.triggers.length ? `<ul class="list mt">${c.triggers.map(t => `<li><div class="bd"><b>${esc(t.trigger)}</b><div class="meta">${t.count}× · ${t.resisted} überstanden</div></div></li>`).join("")}</ul>` : ""}
    ${(c.foods || []).length ? `<p class="muted mt">Lust auf</p><ul class="list">${c.foods.map(f => `<li><div class="bd"><b>${f.emoji} ${esc(f.label)}</b><div class="meta">${f.count}× · ${f.swapped}× getauscht${f.best ? ` · am liebsten: ${esc(f.best)}` : ""}</div></div></li>`).join("")}</ul>` : ""}
    ${c.hours.length ? `<p class="note">Typische Zeiten: ${c.hours.map(h => `${h.hour}–${h.hour + 1} Uhr`).join(", ")}.${S.settings.snack_push ? " FitPath erinnert etwa 15 Minuten vorher." : ""}</p>` : ""}</div>`;
}

/* ---------- Erfassen: Suche ---------- */

let lists = null, listsOld = "";   // listsOld: Grund, warum lists nur der gespeicherte Stand vom letzten Mal ist

// Lebensmittel, die schon auf dem Gerät liegen, zuerst mit der Menge dieser Mahlzeit
function localFood(id, meal) {
  const l = lists || store("fp_lists") || {};
  return [(l.by_meal || {})[meal], l.recent, l.favorites, l.custom, l.eatout, S.recent].flatMap(x => x || []).find(f => f.id === id);
}
const failBox = e => `<div class="empty">${esc(e.message)}<br><button class="btn small mt" data-retry>${e instanceof AuthError ? "Anmelden" : "Erneut versuchen"}</button></div>`;

function openAdd(meal, query = "") {
  let timer = null, seq = 0, addTab = "recent", got = [], fresh = false;      // got: in diesem Blatt schon erfasst
  if (listsOld) lists = null;
  openSheet(`<h2>${curDay ? `Erfassen${forDay()}` : "Lebensmittel erfassen"}</h2><div class="sheet-search">
      <div class="spread added" id="added" hidden><span></span><button class="btn small" data-close>Fertig</button></div>
      ${chipGroup("meal", MEALS.map(([k, l, i]) => [k, `${i} ${l}`]), meal)}
      <div class="row nowrap" style="margin-top:8px"><input type="search" id="q" class="grow" aria-label="Lebensmittel suchen" placeholder="Lebensmittel suchen …" autocomplete="off" enterkeyhint="search">
        ${S.ai ? `<button class="btn" data-new="ai" aria-label="Mit KI erfassen, per Text${S.settings.ai_photo ? " oder Foto" : ""}">✨ KI</button>` : ""}
        <button class="btn icon" data-new="scan" aria-label="Barcode scannen"><svg class="ic" aria-hidden="true"><use href="/icons.svg#scan-barcode"/></svg></button></div>
    </div>
    <div id="add-tabs"></div>
    <div id="results"></div>`, root => {
    const create = `<div class="row nowrap mt"><button class="btn grow" data-new="recipe">🍲 Gericht anlegen</button><button class="btn grow" data-new="custom">✏️ Eigenes Lebensmittel</button></div>`;
    const q = $("#q", root), res = $("#results", root);
    const curMeal = () => chipVal(root, "meal") || meal;
    bindChips(root, group => { if (group === "meal" && !q.value.trim()) showLists(); });
    const showLists = async () => {
      $("#add-tabs", root).innerHTML = `<div class="tabs wrap">${[["recent", "Zuletzt"], ["favorites", "Favoriten"], ["meals", "Mahlzeiten"], ["custom", "Eigene"], ["eatout", "Auswärts"]]
        .map(([k, l]) => `<button data-t="${k}" class="${addTab === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
      $$("[data-t]", root).forEach(b => (b.onclick = () => { addTab = b.dataset.t; showLists(); }));
      if (!lists) {
        const my = ++seq;
        res.innerHTML = `<div class="empty">Lade …</div>`;
        try { lists = await api("/api/foods/lists", { timeout: NET_MS / 2 }); listsOld = ""; store("fp_lists", lists); }
        catch (e) {
          lists = store("fp_lists"); listsOld = e.message;
          if (!lists) { if (my === seq) res.innerHTML = failBox(e); return; }
        }
        if (my !== seq) return;                       // inzwischen getippt oder umgeschaltet
      }
      if (listsOld) $("#add-tabs", root).insertAdjacentHTML("beforeend", `<p class="note">${esc(listsOld)}. Das sind die Listen vom letzten Mal.</p>`);
      let items = lists[addTab] || [];
      if (addTab === "recent") {   // passend zur gewählten Mahlzeit: Ei zum Frühstück erscheint nur beim Frühstück
        const m = curMeal(), mine = (lists.by_meal || {})[m];
        if (mine && mine.length) items = mine;
        else if (items.length) {
          res.innerHTML = `<p class="note">${MEAL_LABEL[m] ? `Für ${MEAL_LABEL[m]} noch nichts erfasst.` : ""} Zuletzt insgesamt:</p>${foodList(items)}`;
          return;
        }
      }
      if (addTab === "eatout") { res.innerHTML = eatoutList(items); return; }
      if (addTab === "meals") {
        const t = S.templates || [];
        res.innerHTML = t.length ? `<ul class="list">${t.map(x => tapRow(`data-tpl-open="${esc(x.id)}"`, `<span style="font-size:1.3rem">⭐</span>
          <div class="bd"><b>${esc(x.name)}</b><div class="meta">${esc(x.items.map(i => shortName(i.name)).join(", "))}</div></div>
          <span class="val">${fmtVal(x.points, x.kcal)}</span>`)).join("")}</ul>`
          : `<div class="empty">Noch keine Mahlzeiten gemerkt. Auf Heute bei einer Mahlzeit mit Einträgen auf ☆ tippen.</div>`;
        return;
      }
      res.innerHTML = (addTab === "custom" ? create : "") + (items.length ? foodList(items) : `<div class="empty">${addTab === "recent" ? "Noch nichts gegessen – such oben nach einem Lebensmittel." :
        addTab === "favorites" ? "Noch keine Favoriten. Tipp beim Erfassen auf ☆." : "Noch keine eigenen Lebensmittel oder gescannten Produkte."}</div>`);
    };
    const runSearch = async () => {
      const term = q.value.trim(), my = ++seq;
      if (!term) { showLists(); return; }
      $("#add-tabs", root).innerHTML = "";
      const slow = setTimeout(() => { if (my === seq) res.innerHTML = `<div class="empty">Suche …</div>`; }, 400);
      const brands = api(`/api/foods/brands?q=${encodeURIComponent(term)}`).catch(() => null);
      try {
        const hits = await api(`/api/foods/search?q=${encodeURIComponent(term)}`);
        if (my !== seq) return;
        clearTimeout(slow);
        res._hits = hits;
        // Eigene und BLS-Treffer sofort, Marken kommen nach; viele davon einklappen, damit die Marken nicht weit unten stehen
        res.innerHTML = (hits.length ? foodList(hits.slice(0, 10)) : "")
          + (hits.length > 10 ? `<details class="more"><summary>${hits.length - 10} weitere anzeigen</summary>${foodList(hits.slice(10))}</details>` : "")
          + `<div id="brands"><p class="note">Suche Markenprodukte …</p></div>${create}`;
        const marken = await brands;
        if (my !== seq) return;
        const wait = marken ? "" : `<p class="note">Markenprodukte sind noch nicht geladen, bitte später noch einmal suchen.</p>`;
        if (marken && marken.length) $("#brands", res).innerHTML = `<h3 class="mt">Markenprodukte</h3>${foodList(marken)}`;
        else if (hits.length) { $("#brands", res).innerHTML = wait; const d = $("details", res); if (d) d.open = true; }
        else res.innerHTML = `<div class="empty">Nichts zu „${esc(term)}“ gefunden. Anders schreiben oder:</div>${wait}
          <button class="btn block" data-new="scan">Barcode scannen</button>${S.ai ? `<button class="btn block mt" data-new="ai">✨ Mit KI erfassen</button>` : ""}${create}`;
      } catch (e) { if (my === seq) res.innerHTML = failBox(e); } finally { clearTimeout(slow); }
    };
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(runSearch, 180); };
    q.onkeydown = e => { if (e.key === "Enter") q.blur(); };       // „Suchen“ auf der Tastatur klappt sie zu
    res.onclick = async e => {
      if (e.target.closest("[data-retry]")) return loggedOut ? goLogin() : runSearch();
      const tp = e.target.closest("[data-tpl-open]");
      if (tp) { const t = (S.templates || []).find(x => x.id === tp.dataset.tplOpen); return t && openTemplate(t, curMeal()); }
      const br = e.target.closest("[data-code]");
      if (br) {                                     // Markenprodukt: erst beim Antippen in die eigene Datenbank übernehmen
        try {
          const r = await api(`/api/foods/barcode/${br.dataset.code}`);
          return r.food ? openAmount(r.food, curMeal()) : toast("Produkt gerade nicht verfügbar");
        } catch (err) { return toast(err.message); }
      }
      const li = e.target.closest("[data-food]"); if (!li) return;
      let food = (lists && localFood(+li.dataset.food, curMeal())) || (res._hits || []).find(f => f.id === +li.dataset.food);
      if (!food) { try { food = await api(`/api/foods/${li.dataset.food}`); } catch (err) { return toast(err.message); } }
      openAmount(food, curMeal());
    };
    const ways = { scan: () => openScan(curMeal()), ai: () => openTextEntry(curMeal(), q.value.trim()),
      recipe: () => openRecipe(null, curMeal()), custom: () => openCustom({ name: q.value.trim() }, curMeal()) };
    root.addEventListener("click", e => { const b = e.target.closest("[data-new]"); if (b) ways[b.dataset.new](); });
    const showAdded = () => {
      const o = overview(); got = got.filter(e => o.entries.some(x => x.id === e.id));      // Rückgängig nimmt sie wieder heraus
      $("#added", root).hidden = !got.length;
      $("#added span", root).textContent = `✓ ${got.map(e => shortName(e.name)).join(", ")} · ${leftText()}`;
    };
    // Tastatur nur, wenn es unter „Zuletzt“ nichts zum Antippen gibt, sonst verdeckt sie die Liste
    if (query) { q.value = query; runSearch(); } else showLists().then(() => { if (lists && !(lists.recent || []).length) q.focus(); });
    keepSheet("Zurück zur Suche", () => {
      if (fresh) { $("#sheet-body").scrollTop = 0; $(".sheet-panel").focus({ preventScroll: true }); }
      if (fresh || !lists) runSearch();              // lists fehlt: inzwischen etwas geändert
      fresh = false;
    }, e => {                                        // „Erfassen und weiter“: nächstes Lebensmittel, gleiche Mahlzeit
      got.push(e); fresh = true; q.value = ""; addTab = "recent";
      const g = root.querySelector('[data-group="meal"]');
      $$(".chip", g).forEach(c => c.classList.toggle("on", c.dataset.val === e.meal));
      showAdded();
      return showAdded;
    });
  }, true);
}

/* Auswärts: Teller nach Gruppe, mit kcal und Punkten der normalen Größe */
function eatoutList(items) {
  if (!items.length) return `<div class="empty">Keine Teller vorhanden.</div>`;
  const P = isPoints();
  let html = "", group = null;
  for (const f of items) {
    if (f.group !== group) { if (group !== null) html += "</ul>"; group = f.group; html += `<h3 class="muted" style="margin:12px 0 4px">${esc(group)}</h3><ul class="list">`; }
    html += tapRow(`data-food="${f.id}"`, `
      <div class="bd"><b>${f.fav ? "★ " : ""}${esc(f.name)}</b><div class="meta">normal ${num.format(f.normal_g)} g · ${num.format(f.normal_kcal)} kcal</div></div>
      <span class="val">${P ? `${f.normal_points} P` : `${num.format(f.normal_kcal)} kcal`}</span>`);
  }
  return html + `</ul><p class="note">Berechnet aus BLS-Bausteinen, echte Portionen schwanken stark.</p>`;
}

function foodList(items) {
  return `<ul class="list">${items.map(f => {
    const std = f.last_grams ? null : stdPortion(f), g = f.last_grams || (std ? std.g : 100);      // Butter: 1 TL statt 100 g
    return tapRow(f.id ? `data-food="${f.id}"` : `data-code="${esc(f.code)}"`, `
    <div class="bd"><b>${f.fav ? "★ " : ""}${esc(f.name)}</b><div class="meta">${f.brand ? esc(f.brand) + " · " : ""}${Math.round(f.kcal || 0)} kcal/100 g${f.source === "off" && f.id ? " · 📦" : f.source === "custom" ? " · ✏️" : f.source === "recipe" ? " · 🍲 Gericht" : f.source === "eatout" ? " · 🍽️" : ""}</div></div>
    <span class="val">${fmtValZero(f.zero, pointsFor(f, g), (f.kcal || 0) * g / 100)}<div class="meta" style="font-weight:400">${f.last_grams ? fmtG(g) : std ? esc(std.name.replace(/ \(.*/, "")) : "je 100 g"}</div></span>`);
  }).join("")}</ul>`;
}

/* ---------- Erfassen: Menge ---------- */

// draft: noch nicht gespeicherter Stand, wenn das Blatt nach „Portion merken“ oder dem Bearbeiten der Nährwerte neu aufgeht
function openAmount(food, meal, entry = null, back = null, draft = null) {
  const start = draft || entry;
  const portions = [...(food.portions || [])];
  const def = stdPortion(food);
  let grams = start ? start.grams : (food.last_grams || (def ? def.g : 100));
  let portion = start ? start.portion : (food.last_grams ? food.last_portion : (def ? def.name : null));
  let count = 1;
  const multi = portion && /^(\d+(?:,5)?)× (.+)$/.exec(portion);
  if (multi) { count = parseNum(multi[1]); portion = multi[2]; }
  if (portion && !portions.some(p => p.name === portion)) portion = null;
  const src = { bls: "BLS 4.0", off: "Open Food Facts", custom: "Eigenes", recipe: "Gericht" }[food.source] || "";      // Teller: „Auswärts“ steht in brand
  const time0 = fmtClock(entry && entry.ts ? new Date(entry.ts) : new Date());   // Uhrzeit fürs Fasten

  openSheet(`<div class="spread"><h2 style="margin:0">${esc(food.name)}</h2>
      <button class="btn icon small-icon" id="fav" aria-label="Favorit" aria-pressed="${!!food.fav}">${food.fav ? "★" : "☆"}</button></div>
    <div class="row" style="margin-top:4px">${src ? `<span class="pill">${esc(src)}</span>` : ""}${food.brand ? `<span class="pill">${esc(food.brand)}</span>` : ""}
      <span class="pill"><span class="dot ${food.ampel}"></span>${AMPEL_LABEL[food.ampel]}</span>${food.zero ? `<span class="pill good">0 Punkte</span>` : ""}</div>
    <div class="amount-preview"><div class="big" id="pv"></div><small id="pv2"></small><p id="pv-left"></p></div>
    <div class="nutr" id="nutr"></div>
    ${portions.length ? `<div class="chips" id="portions">${portions.map((p, i) => `<button class="chip" data-p="${i}">${esc(p.name)}</button>`).join("")}
      <button class="chip" data-p="g">Gramm</button></div>` : ""}
    <div class="row nowrap mt">
      <div class="stepper" id="stepper" ${portion ? "" : "hidden"}><button class="btn icon small-icon" id="minus" aria-label="Eine halbe Portion weniger">−</button><b id="cnt" role="status">${num1.format(count)}</b><button class="btn icon small-icon" id="plus" aria-label="Eine halbe Portion mehr">+</button></div>
      <label class="grow" style="display:block">${decField('class="big" id="grams" aria-label="Menge in Gramm" aria-describedby="g-bad" enterkeyhint="done"', numIn.format(grams))}</label>
      <span class="muted">g</span></div>
    <p class="note" id="g-bad" role="status"></p>
    ${chipGroup("meal", MEALS.map(([k, l, i]) => [k, `${i} ${l}`]), start ? start.meal : meal, false, "mt")}
    ${entry || S.fasting ? `<div class="grid2 mt">${entry ? `<label class="f"><span>Tag</span><input type="date" id="e-day" value="${start.day}" max="${S.today}"></label>` : ""}
      ${S.fasting ? `<label class="f"><span>Uhrzeit</span>${timeField("e-time", (draft && draft.time) || time0)}</label>` : ""}</div>` : ""}
    <details class="more"><summary id="why-q"></summary><div class="why" id="why"></div></details>
    ${food.source === "eatout" ? `<p class="note">Im Zweifel die größere Portion nehmen, Restaurants kochen oft fetter.</p>` : ""}
    <div class="row nowrap sheet-foot">${entry ? `<button class="btn danger" id="del">Löschen</button><button class="btn" id="dup">Als Kopie</button>` : `<button class="btn grow" id="save-more" hidden>Erfassen und weiter</button>`}<button class="btn primary grow" id="save">${entry ? "Speichern" : "Erfassen"}</button></div>
    ${entry ? `<p class="note">Mahlzeit oder Tag ändern verschiebt den Eintrag.</p>` : ""}
    <details class="more mt"><summary>Mehr zu diesem Lebensmittel</summary>
      <label class="switch"><span>Zählt 0 Punkte<br><small class="muted">Gilt ab jetzt immer für dieses Lebensmittel</small></span><input type="checkbox" id="zero" ${food.zero ? "checked" : ""}></label>
      <div class="row nowrap"><input type="text" id="pname" aria-label="Name der eigenen Portion" placeholder="Eigene Portion, z. B. „Mein Becher“" class="grow"><button class="btn small" id="psave">Portion merken</button></div>
      ${food.source === "custom" || food.source === "off" ? `<button class="btn block mt" id="edit">Nährwerte bearbeiten</button>` : ""}
      ${food.source === "recipe" ? `<button class="btn block mt" id="edit-recipe">🍲 Gericht bearbeiten</button>` : ""}
      ${food.source === "eatout" ? `<div id="eatout-parts" class="mt"></div>` : ""}
      <p class="note">Je 100 g: ${Math.round(food.kcal || 0)} kcal · Eiweiß ${num1.format(food.protein || 0)} g · Fett ${num1.format(food.fat || 0)} g (ges. ${num1.format(food.satfat || 0)} g) · KH ${num1.format(food.carbs || 0)} g${carbUnit() && food.carbs >= 1 ? ` (1 ${carbUnit()[1]} = ${num.format(Math.round(carbUnit()[0] / food.carbs * 100))} g)` : ""} · Zucker ${num1.format(food.sugar || 0)} g · Ballaststoffe ${num1.format(food.fiber || 0)} g${food.alcohol ? ` · Alkohol ${num1.format(food.alcohol)} g` : ""}${food.code && food.source === "bls" ? ` · BLS ${esc(food.code)}` : ""}</p>
    </details>`, root => {
    const gi = $("#grams", root);
    if (food.source === "eatout") {
      // Zusammensetzung der normalen Größe nachladen (steht nicht in den Listen)
      api(`/api/foods/${food.id}`).then(f => {
        const r = f.eatout, el = $("#eatout-parts", root);
        if (!r || !el) return;
        el.innerHTML = `<small class="muted">So setzt sich „normal“ (${num.format(r.total_g)} g) zusammen:</small><ul class="list">${r.items.map(it =>
          `<li><div class="bd"><b>${it.fat_extra ? "Fettzuschlag (Restaurant): " : ""}${esc(it.name)}</b></div><span class="val">${num.format(it.grams)} g</span></li>`).join("")}</ul>`;
      }).catch(() => {});
    }
    const markPortion = () => $$("#portions .chip", root).forEach(c => c.classList.toggle("on",
      c.dataset.p === "g" ? !portion : portions[+c.dataset.p] && portions[+c.dataset.p].name === portion));
    const target = () => {   // Tag aus dem Feld, nie in der Zukunft
      const d = $("#e-day", root) && $("#e-day", root).value;
      return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= S.today ? d : (entry ? entry.day : (curDay || S.today));
    };
    const update = () => {
      grams = parseNum(gi.value) || 0;
      const n = scaleFood(food, grams), p = pointsFor(food, grams);
      $("#pv", root).textContent = fmtVal(p, n.kcal);
      $("#pv2", root).textContent = withCU(isPoints() ? `${num.format(Math.round(n.kcal))} kcal` : `${num.format(p)} ${p === 1 ? "Punkt" : "Punkte"}`, n.carbs, true);
      $("#why-q", root).textContent = `Warum ${num.format(p)} P?`;
      $("#nutr", root).innerHTML = [["Eiweiß", n.protein], ["Fett", n.fat], ["KH", n.carbs], ["Zucker", n.sugar], ["Ballast.", n.fiber]]
        .map(([l, v]) => `<div><b>${num1.format(v)}</b>${l}</div>`).join("");
      $("#why", root).innerHTML = food.zero ? "0-Punkte-Lebensmittel: frisches Obst und Gemüse zählen nicht." :
        food.pts_100 != null ? "Gericht: Punkte aus den Zutaten, 0-Punkte-Zutaten (Gemüse, Obst) zählen nicht mit." :
        `So entstehen die Punkte: ${num1.format(n.kcal / F.kcal)} (kcal) + ${num1.format(n.satfat / F.satfat)} (ges. Fett) + ${num1.format(n.sugar / F.sugar)} (Zucker)${n.alcohol ? ` + ${num1.format(n.alcohol / F.alcohol)} (Alkohol)` : ""} − ${num1.format(n.protein / F.protein)} (Eiweiß) − ${num1.format(n.fiber / F.fiber)} (Ballaststoffe)`;
      const ok = grams > 0 && grams <= 5000, shown = S.overview.day, val = x => isPoints() ? x.points || 0 : x.kcal || 0;
      // Rest nur für den angezeigten Tag bekannt; beim Bearbeiten fällt der alte Wert weg
      $("#pv-left", root).textContent = ok && target() === shown
        ? `${curDay ? `${fmtDay(curDay)}: ` : ""}danach ${leftText(val({ points: p, kcal: n.kcal }) - (entry && entry.day === shown ? val(entry) : 0))}` : "";
      for (const b of $$("#save, #save-more", root)) b.disabled = !ok;
      $("#g-bad", root).textContent = ok ? "" : "Menge zwischen 1 und 5000 g eingeben.";
    };
    const limits = () => { $("#minus", root).disabled = count <= 0.5; $("#plus", root).disabled = count >= 50; };
    const setPortion = (p, c = count) => {
      portion = p ? p.name : null; count = Math.min(Math.max(0.5, c), 50);   // halbe Schritte
      $("#stepper", root).hidden = !p; $("#cnt", root).textContent = num1.format(count); limits();
      if (p) gi.value = numIn.format(Math.round(p.g * count * 10) / 10);
      markPortion(); update();
    };
    markPortion(); limits(); update(); bindChips(root); bindTimes(root);
    $("#e-day", root) && ($("#e-day", root).onchange = update);
    $("#save-more", root) && ($("#save-more", root).hidden = !(sheetBack && sheetBack.added));       // aus der Suche geöffnet
    $("#portions") && ($("#portions").onclick = e => {
      const c = e.target.closest("[data-p]"); if (!c) return;
      if (c.dataset.p === "g") { setPortion(null); gi.focus(); gi.select(); } else setPortion(portions[+c.dataset.p], 1);
    });
    $("#minus", root).onclick = () => { const p = portions.find(x => x.name === portion); if (p) setPortion(p, count - 0.5); };
    $("#plus", root).onclick = () => { const p = portions.find(x => x.name === portion); if (p) setPortion(p, count + 0.5); };
    gi.oninput = () => { if (portion) { portion = null; $("#stepper", root).hidden = true; markPortion(); } update(); };
    const label = () => portion ? (count !== 1 ? `${num1.format(count)}× ${portion}` : portion) : null;
    const current = () => {
      const t = $("#e-time", root);
      return { grams, portion: label(), meal: chipVal(root, "meal") || meal, day: target(), time: t && t.value !== time0 ? t.value : null };
    };
    // Nach dem Bearbeiten des Lebensmittels zurück zu diesem Eintrag; gelöscht (ohne f): Blatt zu
    const reopen = d => f => f ? openAmount(f, d.meal, entry, back, d) : closeSheet();
    const withTime = e => {   // Uhrzeit nur mitschicken, wenn sie geändert wurde; false = ungültig
      const el = $("#e-time", root); if (!el) return e;
      const hm = normTime(el.value);
      if (!hm) { el.classList.add("bad"); toast("Uhrzeit als HH:MM eingeben, z. B. 07:30"); return false; }
      if (hm !== time0) e.ts = new Date(`${e.day}T${hm}:00`).toISOString();
      return e;
    };
    const save = async more => {
      const e = withTime({ ...entryOf(food, grams), id: entry ? entry.id : uuid(), food_id: food.id, grams, portion: label(), meal: chipVal(root, "meal") || meal, day: target() });
      const ok = e && await saveEntry(e);
      if (!ok) return;
      vibrate(30); if (ok === true) lists = null;
      const next = more && root.isConnected && !$("#sheet").hidden && sheetBack;      // Blatt inzwischen zu: nur melden
      const redraw = next && next.added(e);
      if (next) history.back(); else if (root.isConnected) closeSheet();
      if (entry && e.day !== entry.day) {
        await shownDayAgain(); viewToday();
        toast(waitText(ok, `Auf ${fmtDay(e.day)} · ${MEAL_LABEL[e.meal]} verschoben`), 6000, [{ label: "Anzeigen", fn: () => goDay(e.day) }]);
      } else {
        viewToday();
        if (entry) toast(waitText(ok, e.meal !== entry.meal ? `Nach ${MEAL_LABEL[e.meal]} verschoben` : "Gespeichert"));
        else toast(waitText(ok, `${shortName(food.name)} erfasst${forDay()}`), 6000, undoAdd([e.id], redraw));
      }
      if (back) back();
    };
    $("#save", root).onclick = () => save(false);
    $("#save-more", root) && ($("#save-more", root).onclick = () => save(true));
    gi.onkeydown = e => { if (e.key === "Enter" && !$("#save", root).disabled) save(false); };
    $("#dup", root) && ($("#dup", root).onclick = async () => {
      const e = withTime({ ...entryOf(food, grams), id: uuid(), food_id: food.id, grams, portion: label(), meal: chipVal(root, "meal") || meal, day: target() });
      const ok = e && await saveEntry(e);
      if (!ok) return;
      vibrate(30); if (ok === true) lists = null;
      closeSheet();
      if (e.day !== entry.day) await shownDayAgain();
      viewToday();
      toast(waitText(ok, `Kopie in ${MEAL_LABEL[e.meal]}${e.day !== entry.day ? ` am ${fmtDay(e.day)}` : ""}`), 6000, [{ label: "Rückgängig", fn: async () => {
        try { await deleteEntry(e.id); } catch (_) { /* weiter */ }
        await shownDayAgain(); viewToday();
      } }]);
    });
    $("#del", root) && ($("#del", root).onclick = async () => {
      try { await deleteEntry(entry.id); } catch (err) { return toast(err.message); }
      closeSheet(); viewToday();
      toast("Gelöscht", 6000, [{ label: "Rückgängig", fn: async () => { await saveEntry({ ...entry, portion: entry.portion }); viewToday(); } }]);
    });
    $("#fav", root).onclick = async () => {
      try { const f = await api(`/api/foods/${food.id}`, { method: "PUT", body: { fav: !food.fav } }); food.fav = f.fav; lists = null; }
      catch (err) { return toast(err.message); }
      $("#fav", root).textContent = food.fav ? "★" : "☆"; $("#fav", root).setAttribute("aria-pressed", !!food.fav); toast(food.fav ? "Als Favorit gemerkt" : "Favorit entfernt");
    };
    $("#zero", root).onchange = async ev => {
      try { const f = await api(`/api/foods/${food.id}`, { method: "PUT", body: { zero: ev.target.checked } }); food.zero = f.zero; update(); }
      catch (err) { toast(err.message); }
    };
    $("#psave", root).onclick = async () => {
      const name = $("#pname", root).value.trim().slice(0, 30), d = current();
      if (!name || !(grams > 0)) return toast("Name und Menge angeben");
      const own = (food.portions || []).filter(p => p.name !== name).slice(0, 3);
      try { const f = await api(`/api/foods/${food.id}`, { method: "PUT", body: { portions: [{ name, g: grams }, ...own] } }); food.portions = f.portions; }
      catch (err) { return toast(err.message); }
      toast("Portion gemerkt"); openAmount(food, d.meal, entry, back, { ...d, portion: name });
    };
    $("#edit", root) && ($("#edit", root).onclick = () => { const d = current(); openCustom(food, d.meal, "", reopen(d)); });
    $("#edit-recipe", root) && ($("#edit-recipe", root).onclick = async () => {
      const d = current();
      try { openRecipe(await api(`/api/recipes/${food.id}`), d.meal, reopen(d)); } catch (e) { toast(e.message); }
    });
  });
}

// Nach dem Speichern auf einem anderen Tag liefert der Server diesen Tag; die Anzeige bleibt beim bisherigen
async function shownDayAgain() {
  try { await loadState(); } catch (_) { /* offline: Stand vom Server bleibt */ }
}

async function openEntry(e) {
  if (!e.food_id) return toast("Dieses Lebensmittel gibt es nicht mehr");
  let food;
  try { food = await api(`/api/foods/${e.food_id}`, { timeout: NET_MS / 2 }); }
  catch (err) {
    food = canWait(err) && localFood(e.food_id, e.meal);
    if (!food) return toast(err.message, 6000, e.pending ? [{ label: "Eintrag löschen", fn: async () => { await deleteEntry(e.id); viewToday(); } }] : null);
  }
  openAmount(food, e.meal, e);
}

/* Vorschläge ohne id gehören noch nicht zur eigenen Datenbank: Markenprodukt über den Code übernehmen,
   KI-Schätzung als eigenes Lebensmittel anlegen. Merkt sich die id, ein zweiter Versuch legt nichts doppelt an. */
async function ownId(f) {
  if (f.id) return f.id;
  const own = f.code ? (await api(`/api/foods/barcode/${f.code}`)).food : await api("/api/foods", { method: "POST", body: f });
  if (!own) throw new Error("Produkt gerade nicht verfügbar");
  return (f.id = own.id);
}

/* Zutaten: eigene und BLS-Lebensmittel (ohne Gerichte und Teller), dazu Markenprodukte */
async function searchIngredients(term, max) {
  const q = encodeURIComponent(term);
  const [own, marken] = await Promise.all([api(`/api/foods/search?q=${q}`), api(`/api/foods/brands?q=${q}`).catch(() => null)]);
  return { own: own.filter(h => h.source !== "recipe" && h.source !== "eatout").slice(0, max), marken: (marken || []).slice(0, max) };
}

/* ---------- Gericht aus Zutaten ---------- */

function openRecipe(rec, meal, done = null) {
  const items = rec ? rec.recipe.items.map(i => ({ ...i })) : [];
  const cache = {};   // food_id -> Lebensmittel (für die Vorschau)
  let servings = rec ? rec.recipe.servings : 2, timer = null, seq = 0, brandHits = [];
  openSheet(`<h2>🍲 ${rec ? "Gericht bearbeiten" : "Gericht anlegen"}</h2>
    ${rec ? "" : `<div class="row nowrap"><input type="url" id="r-link" class="grow" placeholder="🔗 Rezept-Link (Cookidoo, Chefkoch …)" autocomplete="off">
      <button class="btn small" id="r-import">Holen</button></div><p class="note">Oder von Hand: Zutaten unten suchen und antippen.</p>`}
    <label class="f"><span>Name</span><input type="text" id="r-name" maxlength="120" value="${esc(rec ? rec.name : "")}" placeholder="z. B. Chili con Carne"></label>
    <div class="grid2"><label class="f"><span>Portionen</span>
      <div class="stepper"><button class="btn icon small-icon" id="r-minus">−</button><b id="r-serv">${num1.format(servings)}</b><button class="btn icon small-icon" id="r-plus">+</button></div></label>
      <label class="f"><span>Gewicht fertig (g, optional)</span>${decField('id="r-total" placeholder="Summe der Zutaten"', rec && rec.recipe.total_g ? numIn.format(rec.recipe.total_g) : "")}</label></div>
    <h3 class="mt">Zutaten</h3>
    <ul class="list" id="r-items"></ul>
    <input type="search" id="r-q" placeholder="Zutat suchen und antippen …" autocomplete="off">
    <div id="r-hits"></div>
    <div class="card" id="r-sum" style="text-align:center"></div>
    <p class="note">Gemüse und Obst bleiben auch im Gericht 0 Punkte.</p>${more(`Gemüse und Obst bleiben auch im Gericht 0 Punkte. „Gewicht fertig“ nur angeben, wenn du den Topf wiegst – dann stimmen die Portionen auch bei verkochtem Wasser.`)}
    <div class="row nowrap mt">${rec ? `<button class="btn danger" id="r-del">Löschen</button>` : ""}<button class="btn primary grow" id="r-save">Speichern</button></div>`, root => {
    const draw = () => {
      $("#r-items", root).innerHTML = items.length ? items.map((it, i) => `<li><div class="bd"><b>${esc(it.name)}</b></div>
        ${decField(`data-g="${i}" style="width:92px;flex:none;text-align:right"`, numIn.format(it.grams))}<span class="muted">g</span>
        <button class="btn icon small-icon" data-rm="${i}" aria-label="Entfernen">✕</button></li>`).join("") : `<li><div class="bd muted">Noch keine Zutaten.</div></li>`;
      $$("[data-g]", root).forEach(inp => (inp.oninput = () => { items[+inp.dataset.g].grams = parseNum(inp.value) || 0; summary(); }));
      $$("[data-rm]", root).forEach(b => (b.onclick = () => { items.splice(+b.dataset.rm, 1); draw(); }));
      summary();
    };
    const summary = () => {
      const raw = items.reduce((a, it) => a + (it.grams || 0), 0);
      const total = parseNum($("#r-total", root).value) || raw;
      let kcal = 0, pts = 0, known = true;
      for (const it of items) {
        const f = cache[it.food_id];
        if (!f) { known = false; continue; }
        const n = scaleFood(f, it.grams || 0);
        kcal += n.kcal; if (!f.zero) pts += rawPoints(n);
      }
      $("#r-serv", root).textContent = num1.format(servings);
      $("#r-sum", root).innerHTML = items.length ? `<small class="muted">Pro Portion (${num.format(Math.round(total / servings))} g)</small>
        <div style="font-size:1.8rem;font-weight:600">${known ? (isPoints() ? `${Math.floor(pts / servings + 0.5)} P` : `${Math.round(kcal / servings)} kcal`) : "…"}</div>
        <small>${known ? `${Math.round(kcal / servings)} kcal · ganzes Gericht ${num.format(Math.round(kcal))} kcal` : "wird nach dem Speichern berechnet"}</small>` : `<small class="muted">Zutaten hinzufügen</small>`;
    };
    // Zutaten eines vorhandenen Gerichts für die Vorschau laden
    Promise.all(items.map(it => api(`/api/foods/${it.food_id}`).then(f => (cache[f.id] = f)).catch(() => null))).then(summary);
    $("#r-import", root) && ($("#r-import", root).onclick = async () => {
      const url = $("#r-link", root).value.trim();
      if (!url) return toast("Link einfügen, z. B. aus Cookidoo über „Teilen“");
      const btn = $("#r-import", root); btn.disabled = true; btn.textContent = "Lese …";
      try { openRecipeImport(await api("/api/recipes/import", { method: "POST", body: { url } }), meal); }
      catch (e) { toast(e.message); btn.disabled = false; btn.textContent = "Holen"; }
    });
    $("#r-minus", root).onclick = () => { servings = Math.max(0.5, servings - 0.5); summary(); };
    $("#r-plus", root).onclick = () => { servings = Math.min(50, servings + 0.5); summary(); };
    $("#r-total", root).oninput = summary;
    $("#r-q", root).oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const term = $("#r-q", root).value.trim(), my = ++seq;
        if (!term) { $("#r-hits", root).innerHTML = ""; return; }
        try {
          const { own, marken } = await searchIngredients(term, 8);
          if (my !== seq) return;
          own.forEach(h => (cache[h.id] = h));
          brandHits = marken;
          $("#r-hits", root).innerHTML = (own.length ? foodList(own) : "") + (marken.length ? `<h3 class="mt">Markenprodukte</h3>${foodList(marken)}` : "")
            || `<div class="empty">Nichts gefunden.</div>`;
        } catch (e) { $("#r-hits", root).innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      }, 180);
    };
    $("#r-hits", root).onclick = async e => {
      const li = e.target.closest("[data-food], [data-code]"); if (!li) return;
      const f = li.dataset.code ? brandHits.find(h => h.code === li.dataset.code) : cache[+li.dataset.food];
      if (!f.id) {
        const my = ++seq;                                   // zweiter Tipp währenddessen: nur einmal hinzufügen
        try { await ownId(f); } catch (err) { return toast(err.message); }
        if (my !== seq) return;
        cache[f.id] = f;
      }
      const g = f.portions && f.portions[0] ? f.portions[0].g : 100;
      items.push({ food_id: f.id, name: f.name, grams: g }); touched(root);
      $("#r-q", root).value = ""; $("#r-hits", root).innerHTML = "";
      draw(); vibrate(20);
    };
    $("#r-save", root).onclick = async () => {
      const body = { name: $("#r-name", root).value.trim(), servings, total_g: parseNum($("#r-total", root).value),
                     items: items.map(it => ({ food_id: it.food_id, grams: it.grams })) };
      if (!body.name) return toast("Name fehlt");
      if (!items.length) return toast("Mindestens eine Zutat");
      try {
        const f = rec ? await api(`/api/recipes/${rec.id}`, { method: "PUT", body }) : await api("/api/recipes", { method: "POST", body });
        lists = null; toast("Gericht gespeichert"); done ? done(f) : openAmount(f, meal);
      } catch (e) { toast(e.message); }
    };
    $("#r-del", root) && ($("#r-del", root).onclick = async () => {
      if (!confirm("Gericht löschen? Bereits erfasste Einträge bleiben.")) return;
      let r;
      try { r = await api(`/api/foods/${rec.id}`, { method: "DELETE" }); } catch (e) { return toast(e.message); }
      lists = null; done ? done() : closeSheet(); toast(`Gericht ${r.result}`);
    });
    draw();
  }, true, true);
}

/* ---------- Rezept-Import per Link ---------- */

function openRecipeImport(prop, meal) {
  const items = prop.items.map(it => ({ ...it, pick: 0 }));
  let servings = prop.servings;
  const host = (() => { try { return new URL(prop.url).hostname.replace(/^www\./, ""); } catch (_) { return "Rezeptseite"; } })();
  openSheet(`<h2>🔗 Rezept übernehmen</h2>
    <p class="note">Von ${esc(host)}, bitte kurz die Zuordnung prüfen.</p>${more(`Von ${esc(host)}. Prüf kurz die Zuordnung – jede Zutat wird ein Lebensmittel aus der Datenbank, damit Zucker, Fett und 0-Punkte-Gemüse stimmen.`)}
    <label class="f"><span>Name</span><input type="text" id="i-name" maxlength="120" value="${esc(prop.name)}"></label>
    <div class="grid2"><label class="f"><span>Portionen${prop.servings_known ? "" : " (bitte prüfen)"}</span>
      <div class="stepper"><button class="btn icon small-icon" id="i-minus">−</button><b id="i-serv">${num1.format(servings)}</b><button class="btn icon small-icon" id="i-plus">+</button></div></label>
      <label class="f"><span>Gewicht fertig (g, optional)</span>${decField('id="i-total" placeholder="Summe der Zutaten"', prop.total_g ? numIn.format(prop.total_g) : "")}</label></div>
    <ul class="list" id="i-items"></ul>
    <div class="card" id="i-sum" style="text-align:center"></div>
    <button class="btn primary block" id="i-save">Als Gericht speichern</button>
    ${prop.nutrition && prop.nutrition.kcal ? `<button class="btn block mt" id="i-simple">Nur die Werte von ${esc(host)} übernehmen</button>
      <p class="note">Dann fehlen meist Zucker und gesättigtes Fett, die Punkte fallen etwas zu niedrig aus, und Gemüse zählt mit.</p>` : ""}`, root => {
    const food = it => it.candidates[it.pick];
    const draw = () => {
      $("#i-items", root).innerHTML = items.map((it, i) => `<li class="prop">
        <input type="checkbox" data-use="${i}" ${it.use ? "checked" : ""} ${it.candidates.length ? "" : "disabled"} >
        <div class="bd"><div class="meta">${esc(it.line)}</div></div>
        ${decField(`data-g="${i}"`, numIn.format(it.grams))}<span class="muted">g</span>
        <button class="btn icon small-icon" data-find="${i}" aria-label="Anders suchen">🔎</button>
          ${it.candidates.length ? `<select data-pick="${i}">${it.candidates.map((c, k) => `<option value="${k}" ${k === it.pick ? "selected" : ""}>${esc(c.name)}${c.brand ? ` (${esc(c.brand)})` : ""} · ${Math.round(c.kcal || 0)} kcal/100 g${c.zero ? " · 0 P" : ""}</option>`).join("")}</select>`
            : `<div class="meta full" style="color:var(--warn)">Kein Treffer für „${esc(it.search)}“</div>`}</li>`).join("");
      summary();
    };
    const summary = () => {
      const used = items.filter(it => it.use && it.candidates.length);
      let kcal = 0, pts = 0;
      used.forEach(it => { const f = food(it), n = scaleFood(f, it.grams || 0); kcal += n.kcal; if (!f.zero) pts += rawPoints(n); });
      $("#i-serv", root).textContent = num1.format(servings);
      const site = prop.nutrition && prop.nutrition.kcal ? (prop.nutrition_scope === "total" ? prop.nutrition.kcal / servings : prop.nutrition.kcal) : null;
      const ours = kcal / servings, diff = site ? Math.round((ours - site) / site * 100) : null;
      $("#i-sum", root).innerHTML = `<small class="muted">Pro Portion</small>
        <div style="font-size:1.8rem;font-weight:600">${isPoints() ? `${Math.floor(pts / servings + .5)} P` : `${Math.round(ours)} kcal`}</div>
        <small>${Math.round(ours)} kcal laut Zuordnung${site ? ` · ${Math.round(site)} kcal laut ${esc(host)} (${diff > 0 ? "+" : ""}${diff} %)` : ""}</small>
        ${site && Math.abs(diff) > 25 ? `<p class="note" style="color:var(--warn)">Größere Abweichung – Mengen oder Portionen prüfen.</p>` : ""}`;
    };
    root.addEventListener("change", e => {
      const t = e.target;
      if (t.dataset.use) { items[+t.dataset.use].use = t.checked; summary(); }
      if (t.dataset.pick) { items[+t.dataset.pick].pick = +t.value; summary(); }
    });
    root.addEventListener("input", e => {
      const t = e.target;
      if (t.dataset.g) { items[+t.dataset.g].grams = parseNum(t.value) || 0; summary(); }
      if (t.id === "i-total") summary();
    });
    root.addEventListener("click", async e => {
      const b = e.target.closest("[data-find]"); if (!b) return;
      const it = items[+b.dataset.find];
      const term = (prompt("Suchbegriff für diese Zutat:", it.search) || "").trim(); if (!term) return;
      try { const { own, marken } = await searchIngredients(term, 5); it.candidates = [...own, ...marken]; }
      catch (err) { return toast(err.message); }
      it.search = term; it.pick = 0; it.use = it.candidates.length > 0; draw();
    });
    $("#i-minus", root).onclick = () => { servings = Math.max(0.5, servings - 0.5); summary(); };
    $("#i-plus", root).onclick = () => { servings = Math.min(50, servings + 0.5); summary(); };
    $("#i-save", root).onclick = async () => {
      const used = items.filter(it => it.use && it.candidates.length && it.grams > 0);
      if (!used.length) return toast("Mindestens eine Zutat auswählen");
      try { for (const it of used) await ownId(food(it)); } catch (err) { return toast(err.message); }
      const body = { name: $("#i-name", root).value.trim() || prop.name, servings, total_g: parseNum($("#i-total", root).value),
                     source_url: prop.url, items: used.map(it => ({ food_id: food(it).id, grams: it.grams })) };
      try { const f = await api("/api/recipes", { method: "POST", body }); lists = null; toast("Gericht gespeichert"); openAmount(f, meal); }
      catch (err) { toast(err.message); }
    };
    $("#i-simple", root) && ($("#i-simple", root).onclick = async () => {
      // Werte der Seite: bei bekanntem Gesamtgewicht echt je 100 g, sonst 1 Portion = 100 g als Rechengröße
      const n = prop.nutrition, total = parseNum($("#i-total", root).value);
      const whole = k => (n[k] || 0) * (prop.nutrition_scope === "total" ? 1 : servings);
      const per100 = k => total ? whole(k) / total * 100 : whole(k) / servings;
      const body = { name: `${$("#i-name", root).value.trim() || prop.name} (Werte ${host})`, serving_g: total ? total / servings : 100 };
      ["kcal", "protein", "fat", "satfat", "carbs", "sugar", "fiber"].forEach(k => { if (n[k] != null) body[k] = Math.round(per100(k) * 10) / 10; });
      try { const f = await api("/api/foods", { method: "POST", body }); lists = null; toast("Übernommen"); openAmount(f, meal); }
      catch (err) { toast(err.message); }
    });
    draw();
  }, true, true);
}

/* ---------- Erfassen per Text (KI) ---------- */

// Meldung bleibt im Blatt stehen, mit dem Weg ohne KI
function aiFailed(root, e, meal) {
  const out = $("#t-out", root);
  out.innerHTML = `<div class="empty" role="alert">${esc(e.message)}<br><button class="btn mt">Stattdessen suchen</button></div>`;
  $("button", out).onclick = () => { sheetDirty = false; if (sheetBack) history.back(); else openAdd(meal); };
}

function openTextEntry(meal, preset = "") {
  const photo = S.settings.ai_photo;
  openSheet(`<h2>✨ Mit KI erfassen</h2>
    ${photo ? `<button class="btn block" id="t-photo">🍽️ Essen fotografieren, KI schätzt</button>` : ""}
    <label class="f"><span>Was hast du gegessen oder getrunken?</span>
      <textarea id="t-text" maxlength="500" placeholder="z. B. 2 Brötchen mit Butter und Gouda, Kaffee mit Milch">${esc(preset)}</textarea></label>
    <button class="btn primary block" id="t-go">Vorschläge holen</button>
    <p class="note">An die KI geht nur dieser Text.</p>
    <div id="t-out"></div>`, root => {
    const go = async () => {
      const text = $("#t-text", root).value.trim();
      if (text.length < 3) return toast("Bitte kurz beschreiben");
      const btn = $("#t-go", root); btn.disabled = true; btn.textContent = "KI denkt nach …";
      let d;
      try { d = await api("/api/ai/parse", { method: "POST", body: { text } }); }
      catch (e) { btn.disabled = false; btn.textContent = "Vorschläge holen"; return aiFailed(root, e, meal); }
      btn.disabled = false; btn.textContent = "Neu vorschlagen";
      showProposals(root, d, d.meal || meal);
    };
    $("#t-go", root).onclick = go;
    if (photo) $("#t-photo", root).onclick = () => openMealPhoto(meal);
    else setTimeout(() => $("#t-text", root).focus(), 250);
  }, true, true);
}

/* ---------- Essen vom Foto (KI) ---------- */

/* Ein Foto verrät die Größe nicht (kleiner Teller nah = großer Teller weit weg). Maßstab ist der
   Durchmesser des Tellers, einmal gemessen und auf dem Gerät gemerkt, sonst Besteck im Bild. */
const SCALE_TEXT = { teller: "Maßstab: dein Teller", objekt: "Maßstab: Gegenstand im Bild", keiner: "Kein Maßstab erkannt, die Mengen sind geraten" };
const PHOTO_HELP = `<ol>
    <li><b>Teller messen:</b> einmal von Rand zu Rand, das Handy merkt sich die Zahl. Ein Foto allein verrät nicht, wie groß der Teller ist.</li>
    <li><b>Foto:</b> schräg von oben, der ganze Teller im Bild. Ohne Durchmesser Gabel oder Messer daneben legen.</li>
    <li><b>Hinweis:</b> alles, was man nicht sieht, z. B. „in Butter gebraten“ oder „150 g Hähnchen“.</li>
    <li><b>Prüfen:</b> Lebensmittel und Mengen anpassen. „Alles kleiner/größer“ ändert alle Mengen um 10 %, selbst eingetippte bleiben.</li>
    <li><b>Neu schätzen:</b> geht ohne neues Foto, z. B. mit anderem Durchmesser.</li></ol>
  <p>Die kcal-Spanne zeigt, wie unsicher die Schätzung ist: ± 25 % mit Teller, ± 35 % mit Besteck, sonst ± 50 %.</p>
  <p>An die KI gehen nur Foto (ohne Standort), Durchmesser und Hinweis. Bitte keine Personen aufs Bild. FitPath speichert das Foto nicht.</p>`;

function openMealPhoto(meal) {
  let plate = "", image = null;
  try { plate = localStorage.getItem("fp_plate_cm") || ""; } catch (_) { /* privates Fenster */ }
  openSheet(`<div class="spread"><h2 style="margin:0">🍽️ Essen vom Foto</h2>
      <button class="btn icon small-icon" id="m-help-btn" aria-label="Anleitung" aria-expanded="false" aria-controls="m-help">?</button></div>
    <div class="note" id="m-help" hidden>${PHOTO_HELP}</div>
    <div class="grid2 plate"><label class="f"><span>Teller-Ø (cm)</span>${decField('id="m-plate" maxlength="5" placeholder="z. B. 27"', esc(plate))}</label>
      <label class="f"><span>Hinweis (optional)</span><input type="text" id="m-hint" maxlength="200" placeholder="z. B. in Butter"></label></div>
    <p class="note">Ganzer Teller im Bild, Besteck daneben. Nur Foto und Angaben gehen an die KI.</p>
    ${CAM_BOX}
    <div class="row nowrap"><button class="btn primary grow" id="m-cam" data-label="📷 Fotografieren">📷 Fotografieren</button><button class="btn grow" id="m-gal">Bild auswählen</button></div>
    <input type="file" accept="image/*" capture="environment" id="m-cam-file" hidden>
    <input type="file" accept="image/*" id="m-gal-file" hidden>
    <img id="m-img" alt="Dein Foto" hidden style="display:block;max-width:100%;max-height:200px;margin:12px auto 0;border-radius:var(--r-md)">
    <button class="btn block mt" id="m-again" hidden>Neu schätzen</button>
    <div id="t-out"></div>`, root => {
    $("#m-help-btn", root).onclick = e => {
      const h = $("#m-help", root); h.hidden = !h.hidden;
      e.currentTarget.setAttribute("aria-expanded", String(!h.hidden));
    };
    const buttons = ["#m-cam", "#m-gal", "#m-again"].map(s => $(s, root)), again = buttons[2];
    const go = async () => {
      const raw = $("#m-plate", root).value.trim(), cm = parseNum(raw);
      if (raw && !(cm >= 5 && cm <= 60)) return toast("Durchmesser zwischen 5 und 60 cm angeben");
      try { localStorage.setItem("fp_plate_cm", raw); } catch (_) { /* privates Fenster */ }
      buttons.forEach(b => (b.disabled = true)); again.textContent = "⏳ KI schätzt …";
      $("#t-out", root).innerHTML = "";
      try {
        const d = await api("/api/ai/meal", { method: "POST", body: { images: [image], plate_cm: cm, hint: $("#m-hint", root).value.trim() } });
        showProposals(root, d, meal);
      } catch (e) { aiFailed(root, e, meal); }
      buttons.forEach(b => (b.disabled = false)); again.textContent = "Neu schätzen";
    };
    const use = url => {
      image = url;
      $("#m-img", root).src = image; $("#m-img", root).hidden = false; again.hidden = false;
      go();
    };
    const load = async ev => {
      const file = ev.target.files[0]; ev.target.value = "";
      if (!file) return;
      try { use(await photoDataUrl(file)); } catch (_) { toast("Bild nicht lesbar"); }
    };
    const stopCam = bindCamera(root, $("#m-cam", root), $("#m-cam-file", root), use);
    $("#m-gal", root).onclick = () => { stopCam(); $("#m-gal-file", root).click(); };
    $("#m-cam-file", root).onchange = load; $("#m-gal-file", root).onchange = load;
    again.onclick = go;
  }, true);
}

/* Vorschläge der KI bestätigen. Vom Foto (d.spread): mit Spanne und Korrektur für alle Mengen auf einmal */
function showProposals(root, d, meal) {
  const out = $("#t-out", root);
  if (!d.items.length) { out.innerHTML = `<div class="empty">Nichts erkannt – ${d.spread ? "neues Foto machen" : "anders formulieren"}.</div>`; return; }
  out.innerHTML = `${d.spread ? `<p class="note mt">${SCALE_TEXT[d.scale]}</p>${d.basis ? more(esc(d.basis), "So hat die KI geschätzt") : ""}` : ""}
    ${chipGroup("t-meal", MEALS.map(([k, l, i]) => [k, `${i} ${l}`]), meal, false, "mt")}
    <ul class="list">${d.items.map((it, i) => `<li class="prop">
      <input type="checkbox" data-on="${i}" aria-label="${esc(it.label)} erfassen" ${it.candidates.length ? "checked" : "disabled"}>
      <div class="bd"><b>${esc(it.label)}</b></div>
      ${it.candidates.length ? `${decField(`data-gr="${i}" aria-label="Menge in Gramm"`, numIn.format(it.grams))}<span class="muted">g</span>
        <span class="val" data-pv="${i}"></span>
        <select data-c="${i}" aria-label="Lebensmittel für ${esc(it.label)}">${it.candidates.map((c, k) =>
          `<option value="${k}">${esc(c.name)}${c.brand ? " (" + esc(c.brand) + ")" : ""} · ${fmtVal(c.zero ? 0 : c.points_100, c.kcal)}/100 g</option>`).join("")}</select>
        ${it.candidates[0].id || it.candidates[0].code ? "" : `<div class="meta full">Nährwerte von der KI geschätzt</div>`}`
        : `<div class="meta full">Nichts gefunden zu „${esc(it.search)}“, bitte über die Suche erfassen</div>`}</li>`).join("")}</ul>
    <div class="card" style="text-align:center"><small class="muted">Zusammen</small><div style="font-size:1.6rem;font-weight:600" id="t-sum"></div>
      ${d.spread ? `<small class="muted" id="t-range"></small>
      <div class="row nowrap mt"><button class="btn small grow" data-scale="0.9">Alles kleiner</button><button class="btn small grow" data-scale="1.1">Alles größer</button></div>` : ""}</div>
    <button class="btn primary block" id="t-save">Erfassen</button>`;
  bindChips(out); touched(root);                  // Vorschläge kosten Zeit und eine KI-Anfrage: vor dem Verwerfen fragen
  const pick = i => d.items[i].candidates[+($(`[data-c="${i}"]`, out) || { value: 0 }).value];
  const grams = i => parseNum($(`[data-gr="${i}"]`, out).value) || 0;
  const refresh = () => {
    let sp = 0, sk = 0, unsure = 0;
    d.items.forEach((it, i) => {
      if (!it.candidates.length) return;
      const f = pick(i), g = grams(i), p = pointsFor(f, g), k = scaleFood(f, g).kcal;
      $(`[data-pv="${i}"]`, out).textContent = fmtVal(p, k);
      if ($(`[data-on="${i}"]`, out).checked) { sp += p; sk += k; if (!it.fixed) unsure += k * (d.spread || 0); }
    });
    $("#t-sum", out).textContent = isPoints() ? `${sp} P · ${Math.round(sk)} kcal` : `${Math.round(sk)} kcal`;
    const missing = d.items.filter(it => !it.candidates.length).length;
    if (d.spread) $("#t-range", out).textContent = (unsure ? `grob geschätzt, eher ${num.format(Math.round((sk - unsure) / 10) * 10)} bis ${num.format(Math.round((sk + unsure) / 10) * 10)} kcal` : "")
      + (missing ? ` (${missing} nicht gefunden, fehlt in der Summe)` : "");
  };
  $$("[data-scale]", out).forEach(b => (b.onclick = () => {
    d.items.forEach((it, i) => { if (it.candidates.length && !it.fixed) $(`[data-gr="${i}"]`, out).value = numIn.format(Math.max(1, grams(i) * b.dataset.scale)); });
    refresh();
  }));
  // selbst eingetippte Menge gilt als gewogen: keine Spanne, „kleiner/größer“ lässt sie in Ruhe
  out.oninput = e => { if (e.target.dataset.gr) d.items[e.target.dataset.gr].fixed = true; refresh(); }; out.onchange = refresh; refresh();
  $("#t-save", out).onclick = async () => {
    const m = chipVal(out, "t-meal") || meal, day = curDay || S.today;
    const chosen = d.items.map((it, i) => ({ it, i })).filter(({ it, i }) => it.candidates.length && $(`[data-on="${i}"]`, out).checked && grams(i) > 0);
    if (!chosen.length) return toast("Nichts ausgewählt");
    const btn = $("#t-save", out); btn.disabled = true;      // doppelter Tipp legte Lebensmittel doppelt an
    try {
      for (const { i } of chosen) await ownId(pick(i));
    } catch (e) { btn.disabled = false; return toast(e.message); }
    const list = chosen.map(({ it, i }) => ({ id: uuid(), food_id: pick(i).id, grams: grams(i), portion: it.label.slice(0, 40), meal: m, day }));
    try { await api("/api/log", { method: "POST", body: list }); await loadState(); }
    catch (e) { btn.disabled = false; return toast(e.message); }
    vibrate(30); lists = null; closeSheet(); viewToday();
    toast(`${list.length} ${list.length === 1 ? "Eintrag" : "Einträge"} erfasst${forDay()}`, 6000, undoAdd(list.map(e => e.id)));
  };
}

/* ---------- Eigenes Lebensmittel ---------- */

const NUTR_FIELDS = [["kcal", "Energie (kcal)"], ["protein", "Eiweiß (g)"], ["fat", "Fett (g)"], ["satfat", "davon gesättigt (g)"],
  ["carbs", "Kohlenhydrate (g)"], ["sugar", "davon Zucker (g)"], ["fiber", "Ballaststoffe (g)"], ["salt", "Salz (g)"], ["alcohol", "Alkohol (g)"]];

/* Foto verkleinern (längste Seite 1600 px, JPEG): reicht für kleine Schrift, hält die Anfrage klein */
const num2In = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2, useGrouping: false });   // KI-Werte wie auf der Packung (Salz 0,45)

function shrink(src, w, h, max = 1600) {
  const f = Math.min(1, max / Math.max(w, h));
  const cv = document.createElement("canvas");
  cv.width = Math.round(w * f); cv.height = Math.round(h * f);
  cv.getContext("2d").drawImage(src, 0, 0, cv.width, cv.height);
  return cv.toDataURL("image/jpeg", 0.85);
}
async function photoDataUrl(file) {
  const bmp = await createImageBitmap(file);
  const url = shrink(bmp, bmp.width, bmp.height);
  bmp.close && bmp.close();
  return url;
}

/* Fotografieren in der Seite statt in der Kamera-App: Beim App-Wechsel beendet Android den Browser oft
   („zu wenig Arbeitsspeicher“), dann ist das Foto weg. Erster Tipp startet die Kamera, zweiter löst aus.
   Ohne Live-Kamera (kein Zugriff, alter Browser) öffnet der Knopf fileIn mit der Kamera-App. Liefert stop(). */
const CAM_BOX = `<div class="scan photo" id="cam-box" hidden><video id="cam" playsinline muted></video></div>`;
function bindCamera(root, btn, fileIn, onShot) {
  const box = $("#cam-box", root), v = $("#cam", root);
  let live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), stream = null, label = "";
  const stop = () => {
    if (!stream) return;
    stream.getTracks().forEach(t => t.stop()); stream = null; v.srcObject = null;
    box.hidden = true; btn.textContent = label;
  };
  btn.onclick = async () => {
    if (stream) {
      if (!v.videoWidth) return;                           // noch kein Bild
      const url = shrink(v, v.videoWidth, v.videoHeight);
      stop(); vibrate(30); return onShot(url);
    }
    if (!live) return fileIn.click();
    btn.disabled = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1440 } } });
      if (!root.contains(btn) || $("#sheet").hidden) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s; label = btn.dataset.label;
      box.hidden = false; v.srcObject = s; await v.play();
      btn.textContent = "📸 Auslösen"; box.scrollIntoView({ block: "center" });
    } catch (err) {
      stop(); live = false;
      toast(`${err && err.name === "NotAllowedError" ? "Kamera nicht erlaubt" : "Kamera startet hier nicht"} – nochmal tippen für die Kamera-App`, 4000);
    } finally { btn.disabled = false; }
  };
  sheetCleanup = stop;
  return stop;
}

function openCustom(food, meal, hint = "", done = null) {
  const editing = food && food.id && (food.source === "custom" || food.source === "off");
  openSheet(`<h2>${editing ? "Lebensmittel bearbeiten" : "Eigenes Lebensmittel"}</h2>
    ${hint ? `<p class="note">${esc(hint)}</p>` : ""}
    ${S.ai ? `${CAM_BOX}
      <button class="btn block" id="c-photo" data-label="📷 Packung fotografieren – KI liest die Nährwerte">📷 Packung fotografieren – KI liest die Nährwerte</button>
      <button class="linkbtn" id="c-gal">Bild auswählen</button>
      <input type="file" accept="image/*" capture="environment" id="c-file" hidden>
      <input type="file" accept="image/*" id="c-gal-file" hidden>
      <div id="c-ai"></div>` : ""}
    <label class="f"><span>Name</span><input type="text" id="c-name" value="${esc(food.name || "")}" maxlength="120"></label>
    <div class="grid2"><label class="f"><span>Marke (optional)</span><input type="text" id="c-brand" value="${esc(food.brand || "")}"></label>
      <label class="f"><span>Barcode (optional)</span><input type="text" inputmode="numeric" id="c-code" value="${esc(food.code && food.source !== "bls" ? food.code : "")}"></label></div>
    <p class="note">Nährwerte <b>je 100 g</b> (bzw. 100 ml) – steht auf der Packung.</p>
    <div class="grid2">${NUTR_FIELDS.map(([k, l]) => `<label class="f"><span>${l}</span>${decField(`data-n="${k}"`, food[k] != null ? numIn.format(food[k]) : "")}</label>`).join("")}
      <label class="f"><span>Portion (g, optional)</span>${decField('id="c-serv"', food.serving_g != null ? numIn.format(food.serving_g) : "")}</label></div>
    ${editing && food.source === "off" ? `<p class="note">Hinweis: Änderungen an Open-Food-Facts-Produkten speichert FitPath als eigenes Lebensmittel mit gleichem Barcode.</p>` : ""}
    <div class="row nowrap mt">${editing && food.source === "custom" ? `<button class="btn danger" id="c-del">Löschen</button>` : ""}<button class="btn primary grow" id="c-save">Speichern</button></div>`, root => {
    const fileIn = $("#c-file", root);
    const readLabel = async image => {
      const btn = $("#c-photo", root), box = $("#c-ai", root);
      btn.disabled = true; btn.textContent = "⏳ KI liest die Packung …";
      try {
        const r = await api("/api/ai/label", { method: "POST", body: { images: [image] } });
        const filled = []; touched(root);
        for (const [k, l] of NUTR_FIELDS) {
          if (r[k] == null) continue;
          const i = $(`[data-n="${k}"]`, root); i.value = num2In.format(r[k]); i.classList.add("ai-filled"); filled.push(l.replace(/ \(.*/, ""));
        }
        if (r.serving_g != null && !$("#c-serv", root).value) $("#c-serv", root).value = numIn.format(r.serving_g);
        if (r.name && !$("#c-name", root).value.trim()) $("#c-name", root).value = r.name;
        if (r.brand && !$("#c-brand", root).value.trim()) $("#c-brand", root).value = r.brand;
        const missName = !$("#c-name", root).value.trim();
        box.innerHTML = `<div class="card" style="border-color:${r.warnings.length ? "var(--warn)" : "var(--accent)"}">
          ${filled.length ? `<p><b>${filled.length} Werte übernommen</b> – bitte mit der Packung vergleichen.</p>` : `<p><b>Keine Nährwerte gefunden.</b> Die Tabelle gerade und nah fotografieren.</p>`}
          ${r.warnings.map(w => `<p class="note" style="color:var(--warn)">⚠️ ${esc(w)}</p>`).join("")}
          ${missName ? `<p class="note">Name nicht lesbar – eintippen oder die Vorderseite fotografieren.</p>` : ""}</div>`;
      } catch (err) { toast(err.message); }
      btn.disabled = false; btn.textContent = btn.dataset.label = "📷 Weiteres Foto (z. B. Vorderseite für den Namen)";
    };
    if (fileIn) {
      const galIn = $("#c-gal-file", root), stopCam = bindCamera(root, $("#c-photo", root), fileIn, readLabel);
      $("#c-gal", root).onclick = () => { stopCam(); galIn.click(); };
      fileIn.onchange = galIn.onchange = async ev => {
        const file = ev.target.files[0]; ev.target.value = "";
        if (!file) return;
        let image;
        try { image = await photoDataUrl(file); } catch (_) { return toast("Bild nicht lesbar"); }
        readLabel(image);
      };
    }
    $("#c-save", root).onclick = async () => {
      const body = { name: $("#c-name", root).value, brand: $("#c-brand", root).value, code: $("#c-code", root).value, serving_g: parseNum($("#c-serv", root).value) };
      $$("[data-n]", root).forEach(i => { body[i.dataset.n] = i.value === "" ? null : parseNum(i.value); });
      if (!body.name.trim()) return toast("Name fehlt");
      if (body.kcal == null) return toast("kcal je 100 g fehlen");
      try {
        const f = editing && food.source === "custom"
          ? await api(`/api/foods/${food.id}`, { method: "PUT", body })
          : await api("/api/foods", { method: "POST", body });
        lists = null; toast("Gespeichert"); done ? done(f) : openAmount(f, meal);
      } catch (err) { toast(err.message); }
    };
    $("#c-del", root) && ($("#c-del", root).onclick = async () => {
      if (!confirm("Lebensmittel löschen? Bereits erfasste Einträge bleiben.")) return;
      let r;
      try { r = await api(`/api/foods/${food.id}`, { method: "DELETE" }); } catch (err) { return toast(err.message); }
      lists = null; done ? done() : closeSheet(); toast(`Lebensmittel ${r.result}`);
    });
  }, false, true);
}

/* ---------- Barcode ---------- */

// Barcode-Erkennung: eingebaut (Chrome auf Android) oder ZXing als WebAssembly vom eigenen Server
// (Safari/iPhone, Firefox). Die rund 1 MB werden erst beim ersten Scannen geladen.
const EAN = ["ean_13", "ean_8", "upc_a", "upc_e"];
const QR = ["qr_code"];
const detectors = {};   // Formate → Promise<Detector>; nach dem Hintergrund neu anlegen (Android verliert sonst den Dienst)
function loadScript(src) {
  return new Promise((ok, fail) => {
    const el = document.createElement("script");
    el.src = src; el.onload = ok; el.onerror = () => fail(new Error("Scanner nicht geladen"));
    document.head.appendChild(el);
  });
}
function barcodeDetector(want = EAN, fresh = false) {
  const key = want.join();
  if (fresh) delete detectors[key];
  const p = detectors[key] = detectors[key] || (async () => {
    if ("BarcodeDetector" in window) {
      try {
        const sup = await BarcodeDetector.getSupportedFormats();
        const formats = want.filter(f => sup.includes(f));
        if (formats.length) return new BarcodeDetector({ formats });
      } catch (_) { /* dann ZXing */ }
    }
    if (!window.BarcodeDetectionAPI) await loadScript("/vendor/barcode-detector-3.2.3.js");
    const lib = window.BarcodeDetectionAPI;
    lib.prepareZXingModule({
      overrides: { locateFile: (path, prefix) => path.endsWith(".wasm") ? "/vendor/zxing_reader-3.1.6.wasm" : prefix + path },
      fireImmediately: true,
    });
    return new lib.BarcodeDetector({ formats: want });
  })();
  p.catch(() => { if (detectors[key] === p) delete detectors[key]; });
  return p;
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") for (const k in detectors) delete detectors[k];
});
// detect() mit Zeitlimit: nach dem Aufwachen bleibt die Erkennung sonst ohne Antwort hängen
const detectWithin = (det, src, ms = 2500) => Promise.race([det.detect(src),
  new Promise((_, fail) => setTimeout(() => fail(new Error("timeout")), ms))]);
const eanOf = codes => (codes.find(x => /^\d{8,14}$/.test(x.rawValue)) || {}).rawValue;

// Live-Kamera im Element #cam mit Barcode-Erkennung. onCode(code) bei jedem Treffer, onState("loading" | "ready" | Fehler).
// Liefert sofort ein Objekt mit stop(). wake: Bildschirm anlassen (Einkaufsmodus), wo der Browser es kann.
function liveScan(root, onCode, onState, wake = false, formats = EAN, pick = eanOf) {
  const ctl = { stream: null, timer: null, stopped: false, lock: null };
  ctl.stop = () => {
    ctl.stopped = true; clearInterval(ctl.timer);
    if (ctl.stream) ctl.stream.getTracks().forEach(t => t.stop());
    ctl.stream = null;
    if (ctl.lock) { ctl.lock.release().catch(() => {}); ctl.lock = null; }
  };
  (async () => {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return onState(new Error("keine Kamera"));
    try {
      const detP = barcodeDetector(formats);   // lädt parallel zum Kamerastart
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      if (ctl.stopped || $("#sheet").hidden) { stream.getTracks().forEach(t => t.stop()); return; }
      ctl.stream = stream;
      const v = $("#cam", root); v.srcObject = stream; await v.play();
      onState("loading");
      let det = await detP;
      if (ctl.stopped) return;
      if (wake && navigator.wakeLock) { try { ctl.lock = await navigator.wakeLock.request("screen"); } catch (_) { /* egal */ } }
      onState("ready");
      let busy = false, fails = 0, warm = false;   // erster Aufruf darf dauern (ZXing lädt WASM)
      ctl.timer = setInterval(async () => {
        if (ctl.stopped || busy) return;
        if (v.paused) v.play().catch(() => {});
        if (v.readyState < 2) return;
        busy = true;
        try {
          const native = window.BarcodeDetector && det instanceof window.BarcodeDetector;
          const c = pick(await detectWithin(det, v, warm || native ? 2500 : 20000)); fails = 0; warm = true;
          if (c && !ctl.stopped) onCode(c);
        } catch (_) {
          // hängt oder scheitert wiederholt (typisch nach dem Hintergrund): Erkennung neu anlegen
          if (++fails >= 2) { fails = 0; warm = false; try { det = await barcodeDetector(formats, true); } catch (_) { /* nächster Versuch */ } }
        }
        busy = false;
      }, 250);
    } catch (err) { ctl.stop(); onState(err || new Error("Kamera")); }
  })();
  return ctl;
}
const camError = err => err && err.name === "NotAllowedError" ? "Kamera nicht erlaubt" : "Live-Scan geht hier nicht";

function openScan(meal) {
  const live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  openSheet(`<h2>📷 Barcode scannen</h2>
    ${live ? `<div class="scan" id="scan-box"><video id="cam" playsinline muted></video><div class="frame"></div></div>` : ""}
    <p class="note center" id="scan-hint">${live ? "Kamera startet …" : "Foto vom Barcode machen oder die Zahl darunter eintippen."}</p>
    <button class="btn block" id="snap">📸 Foto vom Barcode</button>
    <input type="file" accept="image/*" capture="environment" id="snap-file" hidden>
    <div class="row nowrap mt"><input type="text" inputmode="numeric" id="code" class="grow" placeholder="Zahl unter dem Strichcode"><button class="btn primary" id="go">Suchen</button></div>
    <button class="btn block mt" id="to-shop">🛒 Einkaufsmodus: viele Produkte nacheinander anschauen</button>`, async root => {
    let cam = null, done = false;
    const hint = t => { const h = $("#scan-hint", root); if (h) h.textContent = t; };
    const stop = () => { if (cam) cam.stop(); };
    sheetCleanup = stop;
    $("#to-shop", root).onclick = () => { stop(); openShop(); };
    const lookup = async code => {
      if (done) return; done = true; stop(); vibrate(60);
      hint(`Suche ${code} …`);
      let r;
      try { r = await api(`/api/foods/barcode/${encodeURIComponent(code)}`); } catch (err) { done = false; return toast(err.message); }
      if (r.status === "found") { lists = null; return openAmount(r.food, meal); }
      if (r.status === "unknown") return openCustom({ code, name: r.name || "" }, meal, `Bei Open Food Facts nicht gefunden (oder ohne Nährwerte). ${S.ai ? "Nährwerttabelle fotografieren oder Werte abtippen" : "Werte von der Packung abtippen"} – beim nächsten Scan kennt FitPath das Produkt.`);
      done = false;
      toast(r.status === "busy" ? "Zu viele Abfragen – kurz warten" : r.status === "invalid" ? "Barcode ungültig" : "Open Food Facts nicht erreichbar");
    };
    $("#go", root).onclick = () => { const c = $("#code", root).value.replace(/\D/g, ""); if (c.length >= 6) lookup(c); else toast("Barcode zu kurz"); };

    // Foto: die Kamera-App stellt scharf und liefert volle Auflösung, braucht keine Kamera-Erlaubnis im Browser
    $("#snap", root).onclick = () => { stop(); $("#scan-box", root) && ($("#scan-box", root).hidden = true); $("#snap-file", root).click(); };
    $("#snap-file", root).onchange = async ev => {
      const file = ev.target.files && ev.target.files[0]; ev.target.value = "";
      if (!file) return;
      hint("Lese Barcode aus dem Foto …");
      try {
        const det = await barcodeDetector(EAN, true);
        let code = eanOf(await detectWithin(det, file, 8000));
        if (!code) {   // sehr große Fotos: verkleinert noch einmal versuchen
          const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
          const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
          cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
          code = eanOf(await detectWithin(det, cv, 8000));
        }
        if (code) return lookup(code);
        hint("Kein Barcode erkannt. Näher ran, gerade halten, oder die Zahl eintippen.");
      } catch (err) { hint("Foto nicht lesbar – Zahl unten eintippen."); }
    };

    if (!live) return;
    cam = liveScan(root, lookup, st => {
      if (st === "loading") hint("Scanner wird geladen …");
      else if (st === "ready") hint("Barcode in den Rahmen halten …");
      else { $("#scan-box", root) && ($("#scan-box", root).hidden = true); hint(`${camError(st)} – Foto vom Barcode machen oder Zahl eintippen.`); }
    });
  });
}

/* ---------- Einkaufsmodus: Kamera bleibt an, jedes Produkt kommt in die Liste ---------- */

// Liste bleibt, solange die App offen ist (auch nach „Erfassen“ und zurück)
const shop = { items: [], queue: [], waitUntil: 0, timer: null, render: null };

function shopAdd(code) {
  const now = Date.now(), have = shop.items.find(x => x.code === code);
  if (have) {   // schon in der Liste: nach oben holen, nicht neu fragen
    const still = now - have.seen < 4000; have.seen = now;
    if (still) return;   // liegt noch im Bild: nichts tun, erst nach 4 s Pause wieder nach oben
    shop.items = [have, ...shop.items.filter(x => x !== have)];
    vibrate(20); return shop.render && shop.render(code);
  }
  vibrate(60);
  shop.items.unshift({ code, seen: now, status: "loading" });
  shop.items = shop.items.slice(0, 60);
  shopLookup(shop.items[0]);
}

async function shopLookup(it) {
  if (Date.now() < shop.waitUntil) { it.status = "queued"; shop.queue.push(it); return shopTick(); }
  it.status = "loading"; shop.render && shop.render();
  let r;
  try { r = await api(`/api/foods/barcode/${encodeURIComponent(it.code)}`); }
  catch (_) { it.status = "offline"; return shop.render && shop.render(); }
  if (r.status === "busy") {
    shop.waitUntil = Date.now() + (r.retry || 10) * 1000;
    it.status = "queued"; shop.queue.push(it);
    return shopTick();
  }
  if (r.status === "found") { it.status = "found"; it.food = r.food; lists = null; }
  else if (r.status === "unknown") { it.status = "unknown"; it.name = r.name || ""; }
  else it.status = r.status === "invalid" ? "invalid" : "offline";
  shop.render && shop.render();
}

// Wartezeit von Open Food Facts herunterzählen, danach die Warteschlange abarbeiten
function shopTick() {
  shop.render && shop.render();
  if (shop.timer) return;
  shop.timer = setInterval(() => {
    if (Date.now() >= shop.waitUntil) {
      clearInterval(shop.timer); shop.timer = null;
      const q = shop.queue.splice(0);
      q.forEach(it => shopLookup(it));
    }
    shop.render && shop.render();
  }, 1000);
}

function shopRow(it) {
  const P = isPoints();
  const amount = (g, label) => g ? `${label} ${num.format(g)}&nbsp;g&nbsp;= <strong>${P ? pointsFor(it.food, g) + " P" : Math.round(it.food.kcal * g / 100) + " kcal"}</strong>` : "";
  if (it.status === "found") {
    const f = it.food, extra = [amount(f.serving_g, "Portion"), f.package_g && f.package_g !== f.serving_g ? amount(f.package_g, "Packung") : ""].filter(Boolean).join(" · ");
    return tapRow(`data-shop="${esc(it.code)}"`, `
      <div class="bd"><b>${esc(f.name)}</b><div class="meta">${[f.brand ? esc(f.brand) : "", extra].filter(Boolean).join(" · ")}</div></div>
      <span class="val">${fmtValZero(f.zero, f.points_100, f.kcal)}<div class="meta" style="font-weight:400">je 100 g</div></span>`);
  }
  const txt = { loading: "wird gesucht …", queued: "kommt gleich …", unknown: "unbekannt – antippen zum Anlegen",
    offline: "nicht erreichbar – antippen für neuen Versuch", invalid: "Barcode ungültig" }[it.status];
  return tapRow(`data-shop="${esc(it.code)}"`, `
    <div class="bd"><b>${it.name ? esc(it.name) : esc(it.code)}</b><div class="meta">${txt}</div></div>
    <span class="val muted">${it.status === "unknown" ? "?" : it.status === "loading" || it.status === "queued" ? "…" : "!"}</span>`);
}

function openShop() {
  const live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  openSheet(`<div class="spread"><h2 style="margin:0">🛒 Einkauf</h2><button class="btn small" id="shop-done">Fertig</button></div>
    ${live ? `<div class="scan shop" id="scan-box"><video id="cam" playsinline muted></video><div class="frame"></div></div>` : ""}
    <p class="note center" id="scan-hint" style="margin:4px 0">${live ? "Kamera startet …" : "Live-Scan geht hier nicht."}</p>
    <div class="shop-wait" id="shop-wait" hidden></div>
    <ul class="list" id="shop-list"></ul>
    <div class="row nowrap mt" id="shop-foot"><button class="btn small" id="shop-clear">Liste leeren</button>
      <small class="muted grow" style="text-align:right">Antippen zum Erfassen</small></div>`, root => {
    let cam = null;
    const hint = t => { const h = $("#scan-hint", root); if (h) h.textContent = t; };
    shop.render = flash => {
      if (!$("#shop-list", root) || !root.isConnected) return;
      $("#shop-list", root).innerHTML = shop.items.length ? shop.items.map(shopRow).join("")
        : `<li><div class="bd muted">Noch nichts gescannt. Barcode in den Rahmen halten, die Kamera bleibt an.</div></li>`;
      $("#shop-foot", root).hidden = !shop.items.length;
      const wait = Math.ceil((shop.waitUntil - Date.now()) / 1000), box = $("#shop-wait", root);
      box.hidden = !(wait > 0 && shop.queue.length);
      if (!box.hidden) box.innerHTML = `⏳ <b>Bitte kurz warten.</b> Open Food Facts erlaubt FitPath nur 10 Abfragen pro Minute. ${shop.queue.length} ${shop.queue.length === 1 ? "Produkt wird" : "Produkte werden"} in ${wait} s nachgeladen. Schon bekannte Produkte gehen sofort.`;
      if (flash) { const b = $(`[data-shop="${CSS.escape(flash)}"]`, root); b && b.parentNode.classList.add("flash"); }
    };
    const stop = () => { if (cam) cam.stop(); };
    sheetCleanup = () => { stop(); shop.render = null; };
    shop.render();
    const reopen = () => openShop();
    sheetReturn = () => ({ text: "Zurück zum Einkauf", go: openShop });
    $("#shop-done", root).onclick = closeSheet;
    $("#shop-clear", root).onclick = () => { shop.items = []; shop.queue = []; shop.render(); };
    $("#shop-list", root).onclick = e => {
      const li = e.target.closest("[data-shop]"); if (!li) return;
      const it = shop.items.find(x => x.code === li.dataset.shop); if (!it) return;
      if (it.status === "found") { stop(); return openAmount(it.food, mealNow(), null, reopen); }
      if (it.status === "unknown") { stop(); return openCustom({ code: it.code, name: it.name || "" }, mealNow(), "Bei Open Food Facts nicht gefunden. Werte von der Packung abtippen – beim nächsten Scan kennt FitPath das Produkt."); }
      if (it.status === "offline") shopLookup(it);
    };
    if (!live) return;
    cam = liveScan(root, shopAdd, st => {
      if (st === "loading") hint("Scanner wird geladen …");
      else if (st === "ready") hint("Einfach ein Produkt nach dem anderen in den Rahmen halten.");
      else { $("#scan-box", root) && ($("#scan-box", root).hidden = true); hint(`${camError(st)}.`); }
    }, true);
  }, true);
}

/* ---------- Schritte von Hand ---------- */

function openSteps() {
  const a = S.overview.activity;
  if (a && a.source === "hc") {
    return openSheet(`<h2>👟 Schritte</h2><p>${num.format(a.steps || 0)} Schritte laut Health Connect (${fmtAgo(a.updated)}).</p>
      ${a.active_kcal ? `<p class="note">Aktive kcal laut Health Connect: ${Math.round(a.active_kcal)}. FitPath rechnet bewusst vorsichtiger: ${num.format(a.extra_steps)} Schritte über deiner Grundlinie von ${num.format(S.settings.steps_baseline)}, davon die Hälfte gutgeschrieben = ${a.step_kcal} kcal.</p>` : ""}
      <button class="btn block" data-close>Schließen</button>`);
  }
  openSheet(`<h2>👟 Schritte eintragen</h2>
    <label class="f"><span>Schritte ${S.overview.day === S.today ? "heute" : fmtDay(S.overview.day)}</span><input type="number" inputmode="numeric" class="big" id="steps" value="${a ? a.steps || "" : ""}"></label>
    <p class="note">Über ${num.format(S.settings.steps_baseline)} Schritten gibt's Aktivitätspunkte. Automatisch geht's mit Health Connect (Mehr → Health Connect).</p>
    <button class="btn primary block" id="save">Speichern</button>`, root => {
    $("#save", root).onclick = async () => {
      try { S = await api("/api/activity", { method: "POST", body: { day: S.overview.day, steps: parseInt($("#steps", root).value || "0", 10) } }); }
      catch (err) { return toast(err.message); }
      closeSheet(); viewToday();
    };
  });
}

/* ---------- Gewicht ---------- */

function openWeigh() {
  const last = S.body && S.body.weight;
  openSheet(`<h2>⚖️ Eintragen</h2>
    ${chipGroup("kind", [["weight", "Gewicht"], ["fat", "Körperfett"], ["waist", "Bauchumfang"]], "weight")}
    <label class="f"><span id="w-label">Gewicht in kg</span>${decField('class="big" id="w-val"', last ? numIn.format(last) : "")}</label>
    <label class="f"><span>Tag</span><select id="w-day">${Array.from({ length: 14 }, (_, i) => addDays(S.today, -i)).map((d, i) =>
      `<option value="${d}">${i === 0 ? "Heute" : i === 1 ? "Gestern" : fmtDay(d, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}</option>`).join("")}</select></label>
    <p class="note">Am besten morgens nach dem Aufstehen, vor dem Frühstück. FitPath rechnet mit dem Trend, einzelne Ausreißer stören nicht.</p>
    <button class="btn primary block" id="w-save">Speichern</button>`, root => {
    bindChips(root, (_, v) => {
      $("#w-label", root).textContent = { weight: "Gewicht in kg", fat: "Körperfett in %", waist: "Bauchumfang in cm" }[v];
      $("#w-val", root).value = v === "weight" && last ? numIn.format(last) : "";
    });
    $("#w-save", root).onclick = () => once("body", async () => {
      try { S = await api("/api/body", { method: "POST", body: { kind: chipVal(root, "kind"), value: $("#w-val", root).value, day: $("#w-day", root).value } }); }
      catch (err) { return toast(err.message); }
      closeSheet(); toast("Gespeichert"); render();
    });
  });
}

async function viewWeight() {
  const b = S.body;
  view.innerHTML = `<div class="card hero">
      <div class="label muted">Trendgewicht</div>
      <div style="font-size:2.6rem;font-weight:600">${b.trend ? num1.format(b.trend) + " kg" : "–"}</div>
      <small>${b.weight ? `Waage zuletzt ${num1.format(b.weight)} kg (${fmtDay(b.day)})` : "Noch kein Wiegewert"}</small>
      <div class="tiles three mt">
        <div class="tile"><div class="v">${fmtSigned(-(b.lost || 0))}</div><div class="l">kg seit Start</div></div>
        <div class="tile"><div class="v">${b.rate != null ? fmtSigned(b.rate) : "–"}</div><div class="l">kg pro Woche</div></div>
        <div class="tile"><div class="v">${b.bmi ? num1.format(b.bmi) : "–"}</div><div class="l">BMI</div></div>
      </div>
      <button class="btn primary block mt" id="add-w">Eintragen</button>
    </div>
    ${b.progress != null ? `<div class="card"><div class="card-head"><h2>🎯 Ziel ${num1.format(b.goal)} kg</h2><small>${Math.round(b.progress * 100)} %</small></div>
      <div class="progress"><i style="width:${b.progress * 100}%"></i></div>
      <div class="chips mt">${b.milestones.map(m => `<span class="pill${m.done ? " good" : ""}">${m.done ? "✓ " : ""}${m.goal ? "Ziel" : `−${m.pct} %`} · ${num1.format(m.kg)} kg</span>`).join("")}</div>
      ${forecastHtml(b.forecast, b.goal)}</div>` : ""}
    <div id="bmi"></div>
    <div class="card"><div class="card-head"><h2>📈 Verlauf</h2></div>
      <div class="tabs" id="wr">${[30, 90, 365].map(d => `<button data-d="${d}" class="${weightRange === d ? "on" : ""}">${d === 365 ? "1 Jahr" : d + " Tage"}</button>`).join("")}</div>
      <div id="wchart"><div class="empty">Lade …</div></div>
      <div class="legend"><span><i style="background:var(--accent)"></i>Trend</span><span><i style="background:var(--muted)"></i>Waage</span></div></div>
    <div class="card"><div class="card-head"><h2>Einträge</h2></div><div id="wlist"></div></div>`;
  $("#add-w").onclick = openWeigh;
  $$("#wr button").forEach(bt => (bt.onclick = () => { weightRange = +bt.dataset.d; viewWeight(); }));
  let data;
  try { data = await api(`/api/body?days=${weightRange}`); } catch (e) { $("#wchart").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  $("#wchart").innerHTML = chartWeight(data.series, b.goal);
  $("#bmi").outerHTML = bmiHtml(data.series) || "<div></div>";
  const icons = { manual: "✋", hc: "📲" }, labels = { weight: "kg", fat: "% Fett", waist: "cm Bauch" };
  const rows = data.entries.slice(0, 40).map(e => `<li><span class="ic">${icons[e.source] || ""}</span>
    <div class="bd"><b>${num1.format(e.value)} ${labels[e.kind]}</b><div class="meta">${fmtDay(e.day, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}${e.source === "hc" ? " · Health Connect" : ""}</div></div>
    <button class="btn icon small-icon ghost" data-del="${e.id}" aria-label="Eintrag löschen">🗑</button></li>`);
  const ul = r => `<ul class="list">${r.join("")}</ul>`;
  $("#wlist").innerHTML = !rows.length ? `<div class="empty">Noch keine Einträge</div>`
    : ul(rows.slice(0, 7)) + (rows.length > 7 ? `<details class="more"><summary>${rows.length - 7} ältere anzeigen</summary>${ul(rows.slice(7))}</details>` : "");
  $$("[data-del]").forEach(bt => (bt.onclick = async () => {
    if (!confirm("Eintrag löschen?")) return;
    S = await api(`/api/body/${bt.dataset.del}`, { method: "DELETE" }); viewWeight();
  }));
}

function chartWeight(series, goal) {
  if (series.length < 2) return `<div class="empty">Ab zwei Wiegetagen erscheint hier der Verlauf.</div>`;
  const W = 340, H = 160, P = 30;
  const vals = series.flatMap(s => [s.weight, s.trend]);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  const t0 = new Date(series[0].day).getTime(), t1 = new Date(series[series.length - 1].day).getTime() || t0 + 1;
  const X = d => P + (new Date(d).getTime() - t0) / Math.max(t1 - t0, 1) * (W - P - 6);
  const Y = v => 8 + (hi - v) / (hi - lo) * (H - 28);
  const path = series.map((s, i) => `${i ? "L" : "M"}${X(s.day).toFixed(1)},${Y(s.trend).toFixed(1)}`).join("");
  const ticks = [lo, (lo + hi) / 2, hi].map(v => `<line x1="${P}" x2="${W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 3"/><text x="0" y="${(Y(v) + 3).toFixed(1)}">${num1.format(v)}</text>`).join("");
  const first = series[0].day, last = series[series.length - 1].day;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gewichtsverlauf">${ticks}
    ${series.map(s => `<circle cx="${X(s.day).toFixed(1)}" cy="${Y(s.weight).toFixed(1)}" r="2.5" fill="var(--muted)"><title>${s.day}: ${s.weight} kg</title></circle>`).join("")}
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="${P}" y="${H - 4}">${fmtDay(first, { day: "2-digit", month: "2-digit" })}</text><text x="${W}" y="${H - 4}" text-anchor="end">${fmtDay(last, { day: "2-digit", month: "2-digit" })}</text></svg>`;
}

/* ---------- Statistik ---------- */

async function viewStats() {
  view.innerHTML = `<div class="tabs" id="sr">${[7, 30, 90].map(d => `<button data-d="${d}" class="${statsRange === d ? "on" : ""}">${d} Tage</button>`).join("")}</div><div id="st"><div class="loading">Lade …</div></div>`;
  $$("#sr button").forEach(bt => (bt.onclick = () => { statsRange = +bt.dataset.d; viewStats(); }));
  let d;
  try { d = await api(`/api/stats?days=${statsRange}`); } catch (e) { $("#st").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const P = isPoints(), b = d.budget, a = d.avg;
  const w = d.weights, dw = w.length >= 2 ? w[w.length - 1].trend - w[0].trend : null;
  const protTarget = Math.round(b.weight * 1.0), fibTarget = 30, none = !d.logged_days;
  $("#st").innerHTML = `
    ${none ? `<p class="note center">Durchschnitte zählen ab dem ersten abgeschlossenen Tag mit Einträgen – heute läuft noch.</p>` : ""}
    <div class="tiles four">
      <div class="tile"><div class="v">${none ? "–" : P ? num1.format(a.points) : num.format(a.kcal)}</div><div class="l">Ø ${P ? "Punkte" : "kcal"} pro Tag</div></div>
      <div class="tile"><div class="v">${d.in_budget}/${d.logged_days}</div><div class="l">Tage im Budget</div></div>
      <div class="tile"><div class="v">${a.steps ? num.format(a.steps) : "–"}</div><div class="l">Ø Schritte</div></div>
      <div class="tile"><div class="v">${dw != null ? fmtSigned(dw) : "–"}</div><div class="l">kg Trend im Zeitraum</div></div>
    </div>
    <button class="btn block" id="wk-review">🗓 Wochenrückblick</button>
    ${adaptiveHtml(d.adaptive, P)}
    <div class="card"><div class="card-head"><h2>${P ? "Punkte" : "kcal"} pro Tag</h2><small>Budget ${P ? b.points + " P" : num.format(b.target) + " kcal"}</small></div>
      ${chartDaily(d.days, P ? "points" : "kcal", P ? b.points : b.target, P ? "act_points" : "act_kcal", P ? "budget_points" : "budget_kcal")}
      <div class="legend"><span><i style="background:var(--good)"></i>im Budget</span><span><i style="background:var(--bad)"></i>drüber</span><span><i style="background:var(--muted)"></i>Budget + Aktivität</span></div></div>
    <div class="card"><div class="card-head"><h2>🥗 Nährstoffe</h2><small>Ø pro erfasstem Tag</small></div>
      ${none ? `<div class="empty">Noch kein abgeschlossener Tag.</div>` : `${hbar("Eiweiß", a.protein, protTarget, "g", "")}
      ${hbar("Ballaststoffe", a.fiber, fibTarget, "g")}
      ${hbar("Fett", a.fat, null, "g")}${hbar("Kohlenhydrate", a.carbs, null, "g", fmtCU(a.carbs) ? `≈ ${fmtCU(a.carbs)}` : "")}
      ${more(`Im Schnitt ${num.format(a.kcal)} kcal pro Tag. Richtwerte: Eiweiß 1 g je kg Körpergewicht, das macht satt und schützt die Muskeln. Ballaststoffe 30 g (DGE).`)}`}</div>
    <div class="card"><div class="card-head"><h2>🚦 Energiedichte</h2><small>Anteil an den kcal</small></div>
      <div class="stack"><i style="width:${d.ampel.green * 100}%;background:var(--good)"></i><i style="width:${d.ampel.yellow * 100}%;background:var(--warn)"></i><i style="width:${d.ampel.red * 100}%;background:var(--bad)"></i></div>
      <div class="legend"><span><i style="background:var(--good)"></i>leicht ${Math.round(d.ampel.green * 100)} %</span><span><i style="background:var(--warn)"></i>mittel ${Math.round(d.ampel.yellow * 100)} %</span><span><i style="background:var(--bad)"></i>dicht ${Math.round(d.ampel.red * 100)} %</span></div>
      ${more(`Leichte Lebensmittel (viel Wasser und Ballaststoffe) füllen den Magen mit wenig Energie.`)}</div>
    ${cravingHtml(d.cravings)}
    <div class="card"><div class="card-head"><h2>🏆 Größte Punkte-Lieferanten</h2></div>
      ${d.top.length ? `<ul class="list">${d.top.map(x => `<li><div class="bd"><b>${esc(x.name)}</b><div class="meta">${x.count}× · ${num.format(x.kcal)} kcal</div></div><span class="val">${P ? x.points + " P" : num.format(x.kcal) + " kcal"}</span></li>`).join("")}</ul>` : `<div class="empty">Noch keine Einträge.</div>`}</div>
    <div class="card"><div class="card-head"><h2>👟 Schritte</h2><small>Ziel ${num.format(S.settings.steps_goal)}</small></div>${chartSteps(d.days, S.settings.steps_goal)}</div>
    ${trainingStatsHtml(d.training, d.days, P)}
    ${fastStatsHtml()}`;
  $("#wk-review").onclick = () => openWeekReview();
  bindAdaptive(d.adaptive);
}

function trainingStatsHtml(t, days, P) {
  const head = `<div class="card-head"><h2>💪 Training</h2><small>im Zeitraum</small></div>`;
  if (!t || !t.sports.length) return `<div class="card">${head}<div class="empty">Noch kein Training. Eintragen auf Heute unter „Schritte“.</div></div>`;
  const min = S.training ? S.training.train_day_minutes : 20;
  return `<div class="card">${head}
    <div class="tiles three"><div class="tile"><div class="v">${t.days}</div><div class="l">Trainingstage</div></div>
      <div class="tile"><div class="v">${t.minutes >= 60 ? `${num1.format(t.minutes / 60)} h` : `${t.minutes} min`}</div><div class="l">Training</div></div>
      <div class="tile"><div class="v">+${P ? num.format(t.points) : num.format(t.kcal)}</div><div class="l">${P ? "Punkte" : "kcal"} gutgeschrieben</div></div></div>
    ${chartTraining(days, min)}
    <ul class="list">${t.sports.map(x => `<li><span style="font-size:1.4rem">${x.icon}</span><div class="bd"><b>${esc(x.name)}</b>
      <div class="meta">${x.count}× · ${fmtMin(x.minutes)}</div></div>
      <span class="val">${!x.kcal && x.kind === "gehen" ? `<span class="muted">über Schritte</span>` : `+${fmtVal(x.points, x.kcal)}`}</span></li>`).join("")}</ul>
    ${more(`Trainingstag ab ${min} Minuten, Spazieren zählt über die Schritte. Je Tag höchstens ${S.training ? S.training.max_points_day : 15} Trainingspunkte, deshalb kann die Summe oben kleiner sein als die Liste.`)}</div>`;
}

function chartTraining(days, min) {
  const W = 340, H = 110, P = 30, n = days.length;
  const max = Math.max(60, ...days.map(x => x.train_minutes || 0));
  const bw = (W - P) / n, Y = v => H - 16 - v / max * (H - 26);
  const bars = days.map((x, i) => x.train_minutes ? `<rect x="${(P + i * bw + bw * .14).toFixed(1)}" y="${Y(x.train_minutes).toFixed(1)}" width="${Math.max(bw * .72, 1).toFixed(1)}" height="${(x.train_minutes / max * (H - 26)).toFixed(1)}" rx="2" fill="${x.train_minutes >= min ? "var(--good)" : "var(--accent)"}"><title>${x.day}: ${x.train_minutes} min</title></rect>` : "").join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trainingsminuten pro Tag">
    <line x1="${P}" x2="${W}" y1="${Y(min).toFixed(1)}" y2="${Y(min).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 3"/>
    <text x="0" y="${(Y(min) + 3).toFixed(1)}">${min}′</text>${bars}</svg>`;
}

/* Adaptiver Bedarf: echter Verbrauch aus Einträgen und Gewicht (app/adaptive.py) */
function adaptiveHtml(a, P) {
  if (!a) return "";
  const head = `<div class="card-head"><h2>🔥 Echter Bedarf</h2><small>letzte ${a.window_days} Tage</small></div>`;
  const adj = a.adjust ? `<p class="note">Aktive Korrektur: <b>${a.adjust > 0 ? "+" : "−"}${num.format(Math.abs(a.adjust))} kcal</b> pro Tag. <button class="linkbtn" id="adj-reset">Zurücksetzen</button></p>` : "";
  if (a.status === "early" && a.after_pause) return `<div class="card">${head}
    <p class="note">🌴 Nach dem Urlaub gibt es frühestens am ${fmtDay(a.ready, { day: "2-digit", month: "2-digit" })} wieder eine Schätzung.</p>${more(`🌴 Nach dem Urlaub rechnet FitPath neu, ab ${fmtDay(a.after_pause, { day: "2-digit", month: "2-digit" })} (Urlaub und die 3 Tage danach zählen nicht, die Waage zeigt dann vor allem Wasser). Frühestens ab ${fmtDay(a.ready, { day: "2-digit", month: "2-digit" })} gibt es wieder eine Schätzung, mit mindestens ${a.min_weighins} Wiegewerten.`)}${adj}</div>`;
  if (a.status === "early") return `<div class="card">${head}
    <p class="note">Noch zu wenig Daten: ${a.days} von ${a.min_days} Tagen${a.weighins < a.min_weighins ? `, ${a.weighins} von ${a.min_weighins} Wiegewerten` : ""}.</p>${more(`Ab ${a.min_days} Tagen mit Einträgen und ${a.min_weighins} Wiegewerten rechnet FitPath aus, wie viel du wirklich verbrauchst, statt nur nach Formel. Bisher: ${a.days} ${a.days === 1 ? "Tag" : "Tage"}, ${a.weighins} Wiegewerte.`)}${adj}</div>`;
  if (a.status === "gaps") return `<div class="card">${head}
    <p class="note">Zu wenige vollständige Tage: ${a.logged}, nötig sind ${a.need_logged}.</p>${more(`Zu wenige vollständig erfasste Tage: ${a.logged} von ${a.days}, nötig sind ${a.need_logged}. Ein Tag zählt ab zwei Mahlzeiten und ${num.format(800)} kcal, sonst wäre der Verbrauch zu niedrig geschätzt.`)}${adj}</div>`;
  const conf = { hoch: "good", mittel: "warn", niedrig: "bad" }[a.confidence];
  const now = a.model + a.adjust + a.activity;
  const diff = a.suggested - a.adjust;
  const effect = P ? `${a.points_new} statt ${a.points_now} Punkte` : `Ziel ${num.format(a.target_new)} statt ${num.format(a.target_now)} kcal`;
  return `<div class="card">${head}
    <div class="spread"><div><div style="font-size:1.8rem;font-weight:600">≈ ${num.format(a.real)} kcal</div><small>pro Tag, ± ${num.format(a.error)} kcal</small></div>
      <span class="pill ${conf}">Sicherheit ${a.confidence}</span></div>
    <p class="note">Bisher rechnet FitPath mit ${num.format(now)} kcal.</p>${more(`Ø ${num.format(a.intake)} kcal gegessen an ${a.logged} von ${a.days} Tagen, Gewicht ${fmtSigned(a.kg_per_week)} kg pro Woche. FitPath rechnet bisher mit ${num.format(now)} kcal (Formel ${num.format(a.model)}${a.adjust ? `, Korrektur ${a.adjust > 0 ? "+" : "−"}${num.format(Math.abs(a.adjust))}` : ""}${a.activity ? `, Aktivität ${num.format(a.activity)}` : ""}).`)}
    ${a.suggest ? `<button class="btn primary block" id="adj-apply">Budget anpassen: ${diff > 0 ? "+" : "−"}${num.format(Math.abs(diff))} kcal pro Tag (${effect})</button>`
      : a.confidence === "niedrig" ? `<p class="note">Für einen Vorschlag noch zu unsicher, das Gewicht schwankt stark. Regelmäßiger wiegen hilft.</p>`
      : `<p class="note">✅ Passt: Rechnung und Wirklichkeit liegen nah beieinander.</p>`}
    ${adj}
    ${a.after_pause ? `<p class="note">🌴 Gerechnet ab ${fmtDay(a.after_pause, { day: "2-digit", month: "2-digit" })}, Urlaub und die Tage danach zählen nicht.</p>` : ""}
    <p class="note">Stimmt nur, wenn du alles erfasst, auch 0-Punkte-Lebensmittel. Ein Kilo Körperfett ≈ ${num.format(7700)} kcal.</p></div>`;
}

function bindAdaptive(a) {
  const set = async (v, msg) => {
    try { S = await api("/api/settings", { method: "PUT", body: { tdee_adjust: v } }); toast(msg); viewStats(); }
    catch (e) { toast(e.message); }
  };
  $("#adj-apply") && ($("#adj-apply").onclick = () => set(a.suggested, "Budget angepasst"));
  $("#adj-reset") && ($("#adj-reset").onclick = () => { if (confirm("Korrektur zurücksetzen? Das Budget folgt dann wieder nur der Formel.")) set(0, "Korrektur entfernt"); });
}

function hbar(label, v, target, u, note = "") {
  const pct = target ? Math.min(v / target, 1) * 100 : null;
  return `<div class="hbar"><div class="top"><span>${label}</span><b>${num.format(v)} ${u}${target ? ` <small class="muted">/ ${target}</small>` : ""}</b></div>
    ${pct != null ? `<div class="bar"><i style="width:${pct}%;${pct >= 100 ? "background:var(--good)" : ""}"></i></div>` : ""}${note ? `<small>${note}</small>` : ""}</div>`;
}

function chartDaily(days, key, budget, actKey, budgetKey) {
  if (!days.some(x => x.entries)) return `<div class="empty">Noch keine Einträge im Zeitraum.</div>`;
  const W = 340, H = 150, P = 26, n = days.length;
  const dayBudget = x => x[budgetKey] ?? budget;
  const max = Math.max(budget * 1.3, ...days.map(x => x[key]), ...days.map(x => dayBudget(x) + (x[actKey] || 0)));
  const bw = (W - P) / n, Y = v => H - 16 - v / max * (H - 26);
  const bars = days.map((x, i) => {
    if (!x.entries) return "";
    const lim = dayBudget(x) + (x[actKey] || 0), h = x[key] / max * (H - 26);
    const fill = x.plan === "urlaub" ? "var(--muted)" : x[key] <= lim ? "var(--good)" : "var(--bad)";
    return `<rect x="${(P + i * bw + bw * .14).toFixed(1)}" y="${Y(x[key]).toFixed(1)}" width="${Math.max(bw * .72, 1).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${fill}"><title>${x.day}: ${x[key]}${PLAN_ICON[x.plan] ? " " + PLAN_ICON[x.plan] : ""}</title></rect>
      ${x[actKey] || dayBudget(x) !== budget ? `<line x1="${(P + i * bw).toFixed(1)}" x2="${(P + (i + 1) * bw).toFixed(1)}" y1="${Y(lim).toFixed(1)}" y2="${Y(lim).toFixed(1)}" stroke="var(--muted)" stroke-width="1.5"/>` : ""}`;
  }).join("");
  const labels = days.map((x, i) => (n <= 10 || i % Math.ceil(n / 7) === 0) ? `<text x="${(P + i * bw + bw / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle">${x.day.slice(8, 10)}.${x.day.slice(5, 7)}</text>` : "").join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verbrauch pro Tag">
    <line x1="${P}" x2="${W}" y1="${Y(budget).toFixed(1)}" y2="${Y(budget).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 3"/>
    <text x="0" y="${(Y(budget) + 3).toFixed(1)}">${num.format(budget)}</text>${bars}${labels}</svg>`;
}

function chartSteps(days, goal) {
  if (!days.some(x => x.steps)) return `<div class="empty">Noch keine Schritte. Health Connect verbinden oder von Hand eintragen.</div>`;
  const W = 340, H = 120, P = 30, n = days.length;
  const max = Math.max(goal * 1.2, ...days.map(x => x.steps || 0));
  const bw = (W - P) / n, Y = v => H - 16 - v / max * (H - 26);
  const bars = days.map((x, i) => x.steps ? `<rect x="${(P + i * bw + bw * .14).toFixed(1)}" y="${Y(x.steps).toFixed(1)}" width="${Math.max(bw * .72, 1).toFixed(1)}" height="${(x.steps / max * (H - 26)).toFixed(1)}" rx="2" fill="${x.steps >= goal ? "var(--good)" : "var(--accent)"}"><title>${x.day}: ${x.steps}</title></rect>` : "").join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Schritte pro Tag">
    <line x1="${P}" x2="${W}" y1="${Y(goal).toFixed(1)}" y2="${Y(goal).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 3"/>
    <text x="0" y="${(Y(goal) + 3).toFixed(1)}">${num.format(goal / 1000)}k</text>${bars}</svg>`;
}

/* ---------- Eigene Gerichte, Mahlzeiten und Lebensmittel verwalten (Mehr) ---------- */

let ownTab = "recipes";
async function openOwn() {
  const back = () => openOwn();
  let own;
  try { own = (await api("/api/foods/lists")).custom; } catch (e) { return toast(e.message); }
  const groups = {
    recipes: own.filter(f => f.source === "recipe"),
    meals: S.templates || [],
    foods: own.filter(f => f.source === "custom"),
  };
  const tabs = [["recipes", "🍲 Gerichte"], ["meals", "⭐ Mahlzeiten"], ["foods", "✏️ Lebensmittel"]];
  const row = (id, title, meta, val) => tapRow(`data-own="${esc(String(id))}"`, `<div class="bd"><b>${esc(title)}</b><div class="meta">${meta}</div></div>
    ${val ? `<span class="val">${val}</span>` : ""}`, `<button class="btn icon small-icon" data-own-rm="${esc(String(id))}" aria-label="${esc(title)} löschen">🗑</button>`);
  const body = () => {
    const items = groups[ownTab];
    if (!items.length) return `<div class="empty">${{ recipes: "Noch keine Gerichte. Unten eins anlegen oder beim Erfassen per Rezept-Link übernehmen.",
      meals: "Noch keine Mahlzeiten gemerkt. Auf Heute bei einer Mahlzeit mit Einträgen auf ☆ tippen.",
      foods: "Noch keine eigenen Lebensmittel." }[ownTab]}</div>`;
    return `<ul class="list">${items.map(x => ownTab === "meals"
      ? row(x.id, x.name, esc(x.items.map(i => shortName(i.name)).join(", ")), fmtVal(x.points, x.kcal))
      : row(x.id, x.name, `${x.brand ? esc(x.brand) + " · " : ""}${Math.round(x.kcal || 0)} kcal/100 g`, "")).join("")}</ul>`;
  };
  sheetReturn = sheetBack = null;                     // kommt aus Formularen hierher zurück, selbst hat es kein Zurück
  openSheet(`<h2>Eigene Sachen</h2>
    <div class="tabs" id="own-tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${ownTab === k ? "on" : ""}">${l} (${groups[k].length})</button>`).join("")}</div>
    <div id="own-list">${body()}</div>
    <p class="note">Antippen zum Bearbeiten. Löschen lässt schon erfasste Einträge unverändert.</p>
    <div class="row nowrap mt"><button class="btn grow" id="own-recipe">🍲 Gericht anlegen</button><button class="btn grow" id="own-food">✏️ Eigenes Lebensmittel</button></div>`, root => {
    const draw = () => {
      $$("#own-tabs [data-t]", root).forEach(b => b.classList.toggle("on", b.dataset.t === ownTab));
      $("#own-list", root).innerHTML = body();
    };
    sheetReturn = () => ({ text: "Zurück zu Eigene Sachen", go: back });
    $("#own-tabs", root).onclick = e => { const b = e.target.closest("[data-t]"); if (b) { ownTab = b.dataset.t; draw(); } };
    $("#own-list", root).onclick = async e => {
      const rm = e.target.closest("[data-own-rm]"), li = e.target.closest("[data-own]");
      if (!li && !rm) return;
      const id = rm ? rm.dataset.ownRm : li.dataset.own;
      if (ownTab === "meals") {
        const t = groups.meals.find(x => x.id === id); if (!t) return;
        if (rm) { if (await deleteTemplate(t)) back(); return; }
        return openTemplateEdit(t, back);
      }
      const f = groups[ownTab].find(x => String(x.id) === id); if (!f) return;
      if (rm) {
        if (!confirm(`„${f.name}“ löschen? Schon erfasste Einträge bleiben.`)) return;
        try { const r = await api(`/api/foods/${f.id}`, { method: "DELETE" }); lists = null; toast(`${f.source === "recipe" ? "Gericht" : "Lebensmittel"} ${r.result}`); }
        catch (err) { return toast(err.message); }
        return back();
      }
      try {
        if (f.source === "recipe") openRecipe(await api(`/api/recipes/${f.id}`), mealNow(), back);
        else openCustom(await api(`/api/foods/${f.id}`), mealNow(), "", back);
      } catch (err) { toast(err.message); }
    };
    $("#own-recipe", root).onclick = () => openRecipe(null, mealNow(), back);
    $("#own-food", root).onclick = () => openCustom({ name: "" }, mealNow(), "", back);
  }, true);
}

/* ---------- Mehr ---------- */

function dayNames(days) { return days.map(i => WEEKDAYS[i]).join("/"); }

function refeedStatus() {
  const pl = S.plan, b = S.overview.budget, P = isPoints();
  const val = v => P ? `${v.points} P` : `${num.format(v.target)} kcal`;
  if (pl.refeed && pl.normal) return `Diese Woche${pl.week_override ? " (getauscht)" : ""}: <b>${dayNames(pl.week_days)} ${val(pl.refeed)}</b>, übrige Tage <b>${val(pl.normal)}</b> statt ${val(b)}.`;
  if (pl.blocked === "keep") return "Refeed gibt es nur beim Abnehmen – beim Halten ist jeder Tag schon auf Erhaltung.";
  if (pl.blocked === "pause") return "Diese Woche kein Refeed, es liegt eine Pause darin.";
  if (pl.blocked === "floor") return `Passt nicht: Die übrigen Tage kämen unter ${num.format(b.floor)} kcal. Langsameres Tempo oder 1 Tag wählen.`;
  return pl.week_override ? "Diese Woche (getauscht): kein Refeed." : "Aus. Bis zu 2 Tage wählen, z. B. Sa und So.";
}

function planCardHtml() {
  if (!S.plan) return "";
  const pl = S.plan, today = S.today;
  const state = p => p.end < today ? "vorbei" : p.start > today ? "geplant" : "läuft";
  return `<div class="card" id="plan-card"><h2>🍝 Refeed-Tage</h2>
      ${chipGroup("refeed", WEEKDAYS.map((d, i) => [i, d]), pl.refeed_days, true)}
      <p class="note" id="refeed-status">${refeedStatus()}</p>
      <div class="row"><button class="btn small" id="refeed-week">Nur diese Woche anders</button></div>
      ${more(`An Refeed-Tagen isst du auf Erhaltung, die übrigen Tage sind dafür etwas knapper – das Wochendefizit bleibt gleich. Gilt ab dieser Woche.`)}
    </div>
    <div class="card"><h2>⏸ Pausen</h2>
      ${pl.pauses.length ? `<ul class="list">${pl.pauses.map(p => `<li><div class="bd"><b>${PAUSE_LABEL[p.kind]}</b><div class="meta">${fmtRange(p)} · ${state(p)}</div></div>
        ${state(p) === "läuft" ? `<button class="btn small" data-pause-end="${p.start}">Beenden</button>` : `<button class="btn small danger" data-pause-del="${p.start}" aria-label="Löschen">🗑</button>`}</li>`).join("")}</ul>` : ""}
      <div class="row nowrap"><button class="btn small grow" data-pause-new="urlaub">+ Urlaub</button><button class="btn small grow" data-pause-new="erhaltung">+ Diätpause</button></div>
      ${more(`<b>Urlaub</b>: nichts erfassen, keine Erinnerungen, die Serie reißt nicht ab. <b>Diätpause</b>: 1–2 Wochen auf Erhaltung, weiter erfassen. Danach geht es jeweils automatisch weiter. Auch nachträglich eintragbar.`)}</div>`;
}

function bindPlanCard() {
  $("#refeed-week") && ($("#refeed-week").onclick = openRefeedWeek);
  $$("[data-pause-new]").forEach(bt => (bt.onclick = () => openPause(bt.dataset.pauseNew)));
  $$("[data-pause-end]").forEach(bt => (bt.onclick = async () => {
    if (await endPause(S.settings.pauses.find(p => p.start === bt.dataset.pauseEnd))) viewMore();
  }));
  $$("[data-pause-del]").forEach(bt => (bt.onclick = async () => {
    if (!confirm("Pause löschen?")) return;
    try { S = await api("/api/settings", { method: "PUT", body: { pauses: S.settings.pauses.filter(p => p.start !== bt.dataset.pauseDel) } }); viewMore(); }
    catch (e) { toast(e.message); }
  }));
}

async function saveRefeed(days) {
  const chips = () => { $$('[data-group="refeed"] .chip').forEach(c => c.classList.toggle("on", S.plan.refeed_days.map(String).includes(c.dataset.val))); queueFit(); };
  if (days.length > 2) { toast("Höchstens 2 Refeed-Tage"); return chips(); }
  try { S = await api("/api/settings", { method: "PUT", body: { refeed_days: days } }); }
  catch (e) { toast(e.message); return chips(); }
  $("#refeed-status").innerHTML = refeedStatus();
  toast(days.length ? `Refeed ${dayNames(days)}` : "Refeed aus");
}

function openRefeedWeek() {
  const pl = S.plan;
  openSheet(`<h2>🍝 Diese Woche</h2>
    <p class="note">Tausch nur für die Woche ab ${fmtDay(pl.week_start, { day: "2-digit", month: "2-digit" })}, z. B. Freitag statt Samstag wegen einer Feier. Danach gelten wieder ${pl.refeed_days.length ? dayNames(pl.refeed_days) : "keine Refeed-Tage"}.</p>
    ${chipGroup("rw", WEEKDAYS.map((d, i) => [i, d]), pl.week_days, true)}
    <div class="row mt"><button class="btn primary grow" id="rw-save">Speichern</button>${pl.week_override ? `<button class="btn" id="rw-reset">Wie immer</button>` : ""}</div>`, root => {
    bindChips(root);
    const save = async days => {
      if (days && days.length > 2) return toast("Höchstens 2 Refeed-Tage");
      try { S = await api("/api/settings", { method: "PUT", body: { refeed_week: { week: pl.week_start, days } } }); }
      catch (e) { return toast(e.message); }
      closeSheet(); toast("Gespeichert"); viewMore();
    };
    $("#rw-save", root).onclick = () => save(chipVal(root, "rw").map(Number));
    $("#rw-reset", root) && ($("#rw-reset", root).onclick = () => save(null));
  });
}

function openPause(kind) {
  const start = S.today, weeks = 2;
  openSheet(`<h2>⏸ Pause eintragen</h2>
    ${chipGroup("pk", [["urlaub", PAUSE_LABEL.urlaub], ["erhaltung", PAUSE_LABEL.erhaltung]], kind)}
    <p class="note" id="pk-note"></p>
    <div class="grid2"><label class="f"><span>Von</span><input type="date" id="pz-start" value="${start}"></label>
      <label class="f"><span>Bis</span><input type="date" id="pz-end" value="${addDays(start, weeks * 7 - 1)}"></label></div>
    ${chipGroup("pw", [[1, "1 Woche"], [2, "2 Wochen"], [3, "3 Wochen"]], weeks)}
    <button class="btn primary block mt" id="pz-save">Speichern</button>`, root => {
    const notes = {
      urlaub: "Nichts erfassen, keine Erinnerungen, die Serie reißt nicht ab. Wochenreserve, Tage im Budget und Echter Bedarf lassen die Tage weg. Nach dem Urlaub zeigt die Waage meist 1–2 kg mehr – vor allem Wasser, das in ein paar Tagen wieder weg ist.",
      erhaltung: "Weiter erfassen, aber ohne Defizit: Das Budget steht auf deinem Bedarf. Bewährt sind 1–2 Wochen nach 6–12 Wochen Abnehmen. Danach geht es automatisch weiter.",
    };
    const note = () => { $("#pk-note", root).textContent = notes[chipVal(root, "pk")]; };
    note();
    bindChips(root, (group, v) => {
      if (group === "pk") note();
      if (group === "pw") $("#pz-end", root).value = addDays($("#pz-start", root).value || S.today, +v * 7 - 1);
    });
    $("#pz-save", root).onclick = async () => {
      const p = { kind: chipVal(root, "pk"), start: $("#pz-start", root).value, end: $("#pz-end", root).value };
      if (!p.start || !p.end) return toast("Von und Bis angeben");
      if (p.end < p.start) return toast("Bis liegt vor Von");
      const len = Math.round((new Date(p.end + "T12:00:00") - new Date(p.start + "T12:00:00")) / 864e5) + 1;
      if (len > S.plan.max_days[p.kind]) return toast(`Höchstens ${S.plan.max_days[p.kind]} Tage`);
      const all = S.settings.pauses || [];
      const clash = all.find(x => x.start <= p.end && p.start <= x.end);
      if (clash) return toast(`Überschneidet sich mit ${PAUSE_LABEL[clash.kind]} ${fmtRange(clash)}`);
      try { S = await api("/api/settings", { method: "PUT", body: { pauses: [...all, p] } }); }
      catch (e) { return toast(e.message); }
      closeSheet(); toast("Pause eingetragen"); viewMore();
    };
  });
}

/* Changelog-Text eines Releases: nur Überschriften, Listenpunkte und **fett**, alles andere bleibt Text */
const notesHtml = md => esc(md).split("\n").map(l => l.trim()).filter(Boolean)
  .map(l => l.startsWith("#") ? `<p><b>${l.replace(/^#+\s*/, "")}</b></p>` : `<p>${l.replace(/^- /, "• ")}</p>`).join("")
  .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`/g, "");

function updateHtml() {
  const u = S.update || [];
  if (!u.length) return "";
  return `<div class="card upd-card"><div class="card-head"><h2>📦 Version ${esc(u[0].version)} ist da</h2><small>installiert: ${esc(S.version)}</small></div>
      ${more(u.map(r => (u.length > 1 ? `<h3>${esc(r.version)}</h3>` : "") + notesHtml(r.notes)).join(""), "Was ist neu")}</div>`;
}

async function viewMore() {
  const s = S.settings, b = S.overview.budget;
  view.innerHTML = `${updateHtml()}
    <div class="card"><div class="card-head"><h2>🎯 Ziele und Profil</h2><button class="btn small" id="edit-goals">Ändern</button></div>
      <p>${s.mode === "keep" ? "Gewicht halten" : `Abnehmen, ${num1.format(s.pace)} kg pro Woche`} · Ziel ${num1.format(s.goal_weight)} kg</p>
      <p class="note">Budget: <b>${num.format(b.target)} kcal = ${b.points} Punkte</b> pro Tag</p>
      ${b.floor_hit ? `<p class="note">Untergrenze ${num.format(b.floor)} kcal greift – weniger wäre auf Dauer nicht gesund.</p>` : ""}
      ${more(`Grundumsatz ${num.format(b.bmr)} kcal × Aktivität ${String(s.activity).replace(".", ",")}${b.adjust ? ` ${b.adjust > 0 ? "+" : "−"} ${num.format(Math.abs(b.adjust))} kcal Korrektur (Statistik → Echter Bedarf)` : ""} = ${num.format(b.tdee)} kcal Bedarf${b.deficit ? ` − ${num.format(b.deficit)} kcal Defizit` : ""} = <b>${num.format(b.target)} kcal</b> = <b>${b.points} Punkte</b> pro Tag (bei ${num1.format(b.weight)} kg).`)}</div>
    ${planCardHtml()}
    <div class="card"><div class="card-head"><h2>🍲 Eigene Sachen</h2><button class="btn small" id="own">Verwalten</button></div>
      <p class="note">Gerichte, Mahlzeiten und eigene Lebensmittel</p></div>
    <div class="card"><h2>Anzeige</h2>${chipGroup("display", [["points", "Punkte"], ["kcal", "Kalorien"]], s.display)}
      <label class="f mt"><span>Design (nur dieses Gerät)</span></label>
      ${chipGroup("theme", [["system", "📱 System"], ["light", "☀️ Hell"], ["dark", "🌙 Dunkel"]], savedTheme())}
      <label class="f mt"><span>Stil (nur dieses Gerät)</span></label>
      ${chipGroup("style", [["lebendig", "Lebendig"], ["sachlich", "Sachlich"]], savedStyle())}
      <p class="note">Lebendig: bunte Emojis. Sachlich: Linien-Icons.</p>
      <label class="f mt"><span>Kohlenhydrate zusätzlich als</span></label>
      ${chipGroup("carb_unit", [["", "Aus"], ["be", "BE (12 g)"], ["ke", "KE (10 g)"]], s.carb_unit || "")}
      <p class="note">Schätzwerte, zum Insulin-Dosieren höchstens eine Orientierung.</p>${more(`Broteinheit (BE) = 12 g, Kohlenhydrateinheit (KE) = 10 g verwertbare Kohlenhydrate, auf halbe Einheiten gerundet. Steht dann bei jedem Eintrag, jeder Mahlzeit, im Tagesrückblick und beim Erfassen. Die Werte sind Schätzungen aus Datenbank und Portionsgrößen, zum Insulin-Dosieren höchstens eine Orientierung.`)}
      <details class="more mt"><summary>So rechnet FitPath</summary>
        <p class="note"><b>Punkte je Eintrag</b> = kcal ÷ 35 + gesättigtes Fett ÷ 4 + Zucker ÷ 10 + Alkohol ÷ 8 − Eiweiß ÷ 10 − Ballaststoffe ÷ 5 (Gramm, nie unter 0, gerundet). Eiweiß und Ballaststoffe machen satt und senken die Punkte, Zucker, gesättigtes Fett und Alkohol erhöhen sie.</p>
        <p class="note"><b>0 Punkte</b>: frisches Obst und Gemüse, Pilze, Sprossen, gegarte Hülsenfrüchte (nicht Saft, Trockenobst, Konserven mit Zucker). Pro Lebensmittel änderbar.</p>
        <p class="note"><b>Tagesbudget</b> = (kcal-Ziel − 200 kcal für 0-Punkte-Lebensmittel) ÷ 40. Wer satt machend isst, kommt damit auf sein kcal-Ziel, bei viel Zucker und Fett wird es knapper – genau so ist es gedacht. kcal-Ziel nach Mifflin-St Jeor, nie unter ${num.format(b.floor)} kcal, Abnahme höchstens 1 % des Gewichts pro Woche.</p>
        <p class="note"><b>Wochenreserve</b>: Von jedem erfassten Tag wandern bis zu 4 ungenutzte Punkte in die Reserve, ein überzogener Tag zieht ab. Montag beginnt sie neu. Urlaubstage zählen nicht.</p>
        <p class="note"><b>Refeed-Tage</b>: An bis zu 2 festen Wochentagen gilt der Bedarf statt des Ziels. Die übrigen Tage tragen das Defizit mit (Ziel − Refeed-Tage × Defizit ÷ übrige Tage), die Woche bleibt gleich. Nie unter ${num.format(b.floor)} kcal; in Wochen mit Pause kein Refeed.</p>
        <p class="note"><b>Pausen</b>: Diätpause = Budget auf Bedarf, weiter erfassen. Urlaub = nichts erfassen; keine Erinnerungen, die Serie reißt nicht ab, Wochenreserve, Tage im Budget und Echter Bedarf lassen die Tage weg (der Echte Bedarf auch die 3 Tage danach).</p>
        <p class="note"><b>Aktivität</b>: Schritte über ${num.format(s.steps_baseline)} geben Punkte. Geschätzt ≈ 0,0005 kcal je Schritt und kg, davon nur die Hälfte – Schätzungen sind meist zu hoch.</p>
        <p class="note"><b>Training</b>: (Belastung in MET − 1) × kg × Stunden, also nur der Verbrauch über Ruhe, davon die Hälfte, höchstens ${S.training ? S.training.max_points_day : 15} Punkte am Tag. Schritte, die beim Gehen, Laufen oder Wandern schon gezählt haben, werden abgezogen.</p>
      </details></div>
    ${S.ai ? `<div class="card"><h2>✨ KI</h2>
      <label class="switch"><span>Essen vom Foto schätzen</span><input type="checkbox" id="ai-photo-on" ${s.ai_photo ? "checked" : ""}></label>
      <p class="note">Die KI schlägt Lebensmittel und Mengen vor. Das Foto geht dafür an den eingerichteten KI-Dienst.</p>${more(PHOTO_HELP, "Anleitung")}
      <div id="ai-costs"></div></div>` : ""}
    <div class="card"><h2>👟 Schritte</h2>
      <div class="grid2"><label class="f"><span>Grundlinie</span><input type="number" id="s-base" value="${s.steps_baseline}" step="500"></label>
      <label class="f"><span>Tagesziel</span><input type="number" id="s-goal" value="${s.steps_goal}" step="500"></label></div>
      <p class="note">Erst Schritte über der Grundlinie geben Punkte.</p>
      <button class="btn small" id="s-save">Speichern</button></div>
    <div class="card"><h2>⏳ Intervallfasten</h2>
      ${chipGroup("fast_mode", [["", "Aus"], ["14:10", "14:10"], ["16:8", "16:8"], ["18:6", "18:6"]], s.fast_mode || "")}
      <div id="fast-more" ${s.fast_mode ? "" : "hidden"}>
        <div class="grid2 mt"><label class="f"><span>Essensfenster ab</span>${timeField("f-win", s.fast_window)}</label>
          <label class="f"><span>bis</span><input type="text" id="f-end" disabled></label></div>
        <label class="switch"><span>Erinnern, wenn das Fenster öffnet und 30 Minuten bevor es schließt</span><input type="checkbox" id="f-push" ${s.fast_push ? "checked" : ""}></label>
        <button class="btn small" id="f-save">Speichern</button></div>
      <p class="note">Stunden Fasten : Stunden Essen</p>${more(`Stunden Fasten : Stunden Essen. 14:10 ist ein sanfter Einstieg, 16:8 der Klassiker, 18:6 für Geübte. Die Fastenzeit misst FitPath aus den Uhrzeiten deiner Einträge, ein Start-Knopf ist nicht nötig. Wasser, Tee und schwarzer Kaffee (unter 10 kcal) brechen das Fasten nicht. Punkte und Budget bleiben gleich, es zählt weiter, wie viel du isst.`)}
      <p class="note">Bei Diabetes mit Insulin oder Tabletten, in Schwangerschaft und Stillzeit, bei Untergewicht oder nach einer Essstörung vorher ärztlich abklären.</p></div>
    <div class="card"><div class="card-head"><h2>📲 Health Connect</h2><span class="pill${s.ingest_configured ? " good" : ""}">${s.ingest_configured ? "eingerichtet" : "aus"}</span></div>
      <div id="hc"><div class="empty">Lade …</div></div></div>
    <div class="card"><h2>🔔 Erinnerungen</h2>
      <p id="push-state" class="note">…</p>
      <div class="row"><button class="btn small primary" id="push-on">Auf diesem Gerät aktivieren</button><button class="btn small" id="push-test">Test</button></div>
      <label class="switch"><span>Erinnerungen senden</span><input type="checkbox" id="p-en" ${s.push_enabled ? "checked" : ""}></label>
      <label class="switch"><span>Vor typischen Snack-Zeiten erinnern<br><small class="muted">lernt aus deinen Einträgen</small></span><input type="checkbox" id="p-snack" ${s.snack_push ? "checked" : ""}></label>
      <label class="f"><span>Wiegen an</span></label>${chipGroup("weigh_days", WEEKDAYS.map((d, i) => [i, d]), s.weigh_days, true)}
      <div class="grid3"><label class="f"><span>Wiegen um</span>${timeField("p-weigh", s.weigh_time)}</label>
        <label class="f"><span>Nichts erfasst um</span>${timeField("p-lunch", s.lunch_reminder, true)}</label>
        <label class="f"><span>Abend-Check um</span>${timeField("p-eve", s.evening_time, true)}</label></div>
      <div class="grid3"><label class="f"><span>Ruhe ab</span>${timeField("p-qs", s.quiet_start)}</label>
        <label class="f"><span>Ruhe bis</span>${timeField("p-qe", s.quiet_end)}</label>
        <label class="f"><span>Höchstens/Tag</span><input type="number" id="p-max" value="${s.push_max_per_day}" min="0" max="10"></label></div>
      <p class="note">Leer = Erinnerung aus</p>
      <button class="btn small" id="p-save">Speichern</button></div>
    <div class="card"><div class="card-head"><h2>🧭 Wenn-Dann-Pläne</h2><a class="btn small" href="#erfolge">🏅 Erfolge</a></div>
      <p class="note">Dein Plan je Auslöser, er erscheint im SOS.</p>
      <div id="plans">${plansHtml(s)}</div>
      <div class="row nowrap mt"><input type="text" id="new-trigger" class="grow" maxlength="40" placeholder="Neuer Auslöser, z. B. Feierabend"><button class="btn small" id="add-trigger">+</button></div>
      <button class="btn small mt" id="plans-save">Speichern</button></div>
    <div class="card"><h2>📱 Geräte</h2><div id="devs"></div>
      <div class="row nowrap"><button class="btn small primary grow" id="dev-scan">QR scannen</button><button class="btn small grow" id="dev-code">Code eingeben</button></div>
      <p class="note">Neues Gerät: dort FitPath öffnen, hier scannen. Oder per <button class="linkbtn" id="dev-link">Anmeldelink</button>.</p></div>
    <div class="card"><h2>💾 Daten</h2><a class="btn small" href="/api/export">Export als JSON</a></div>
    <div class="card"><div class="card-head"><h2>ℹ️ Quellen</h2><span class="pill">FitPath ${esc(S.version || "")}</span></div>
      <p class="note">Nährwerte: BLS 4.0 (Max Rubner-Institut, CC BY 4.0). Markenprodukte: Open Food Facts (ODbL)${S.brands
        ? `, ${num.format(S.brands.count)} Produkte, Stand ${fmtDay(S.brands.date, { day: "2-digit", month: "2-digit", year: "numeric" })}` : ""}.</p>${more(`Nährwerte: <b>Bundeslebensmittelschlüssel (BLS) 4.0</b>, Max Rubner-Institut (2025), Karlsruhe, DOI 10.25826/Data20251217-134202-0, Lizenz CC BY 4.0. Markenprodukte in der Suche und per Barcode: <b>Open Food Facts</b> (ODbL), von Freiwilligen gepflegt, einzelne Werte können falsch sein.`)}
      <p class="note">FitPath ersetzt keine ärztliche Beratung. Bei Vorerkrankungen, Schwangerschaft oder Essstörungen das Vorgehen mit Arzt oder Ärztin abstimmen.</p></div>`;

  bindChips(view, async (group, val) => {
    if (group === "theme") {
      try { localStorage.setItem("fp_theme", val); } catch (_) { /* privates Fenster: gilt bis zum Neuladen */ }
      applyTheme(val);
      return;
    }
    if (group === "style") {
      try { localStorage.setItem("fp_style", val); } catch (_) { /* privates Fenster: gilt bis zum Neuladen */ }
      document.documentElement.dataset.style = val;
      applyTheme(savedTheme());
      return;                                            // Icons tauscht iconize über queueFit (bindChips)
    }
    if (group === "refeed") return saveRefeed(val.map(Number));
    if (group === "carb_unit") {
      try { S = await api("/api/settings", { method: "PUT", body: { carb_unit: val } }); } catch (e) { return toast(e.message); }
      return toast(val ? `Kohlenhydrate auch in ${CARB_UNITS[val][1]}` : "BE/KE aus");
    }
    if (group === "fast_mode") {
      try { S = await api("/api/settings", { method: "PUT", body: { fast_mode: val } }); } catch (e) { return toast(e.message); }
      $("#fast-more").hidden = !val; fastEnd();
      return toast(val ? `Fasten ${val} an` : "Fasten aus");
    }
    if (group === "display") { S = await api("/api/settings", { method: "PUT", body: { display: val } }); toast(val === "kcal" ? "Anzeige in kcal" : "Anzeige in Punkten"); }
  });
  const fastEnd = () => {
    const hm = normTime($("#f-win").value), mode = chipVal(view, "fast_mode");
    if (!hm || !mode) { $("#f-end").value = ""; return; }
    const [h, m] = hm.split(":").map(Number), eat = 24 - +mode.split(":")[0];
    $("#f-end").value = `${pad((h + eat) % 24)}:${pad(m)}`;
  };
  fastEnd();
  $("#f-win").addEventListener("input", fastEnd);
  $("#f-save").onclick = async () => {
    const hm = normTime($("#f-win").value);
    if (!hm) return toast("Uhrzeit als HH:MM eingeben, z. B. 12:00");
    try { S = await api("/api/settings", { method: "PUT", body: { fast_window: hm, fast_push: $("#f-push").checked } }); toast("Gespeichert"); }
    catch (e) { toast(e.message); }
  };
  $("#ai-photo-on") && ($("#ai-photo-on").onchange = async e => {
    const on = e.target.checked;
    try { S = await api("/api/settings", { method: "PUT", body: { ai_photo: on } }); toast(on ? "Essen vom Foto an" : "Essen vom Foto aus"); }
    catch (err) { e.target.checked = !on; toast(err.message); }
  });
  $("#edit-goals").onclick = openGoals;
  $("#own").onclick = openOwn;
  bindPlanCard();
  bindPlans();
  $("#s-save").onclick = async () => {
    try { S = await api("/api/settings", { method: "PUT", body: { steps_baseline: +$("#s-base").value, steps_goal: +$("#s-goal").value } }); toast("Gespeichert"); }
    catch (e) { toast(e.message); }
  };
  bindTimes(view);
  $("#p-save").onclick = async () => {
    const t = id => normTime($(id).value);
    const times = { weigh_time: t("#p-weigh"), lunch_reminder: t("#p-lunch"), evening_time: t("#p-eve"), quiet_start: t("#p-qs"), quiet_end: t("#p-qe") };
    if (Object.values(times).some(v => v == null) || !times.weigh_time || !times.quiet_start || !times.quiet_end) {
      return toast("Uhrzeit als HH:MM eingeben, z. B. 07:30");
    }
    try {
      S = await api("/api/settings", { method: "PUT", body: {
        push_enabled: $("#p-en").checked, snack_push: $("#p-snack").checked, weigh_days: chipVal(view, "weigh_days").map(Number), ...times,
        push_max_per_day: +$("#p-max").value } });
      toast("Gespeichert");
    } catch (e) { toast(e.message); }
  };
  $("#push-on").onclick = enablePush;
  $("#push-test").onclick = async () => { const r = await api("/api/push/test", { method: "POST" }); toast(r.sent ? `An ${r.sent} Gerät(e) gesendet` : "Kein Gerät angemeldet"); };
  $("#dev-code").onclick = openPairCode;
  $("#dev-scan").onclick = openPairScan;
  $("#dev-link").onclick = async () => {
    const name = prompt("Name des Geräts (z. B. Tablet):", "") ?? null; if (name === null) return;
    const r = await api("/api/devices/link", { method: "POST", body: { name } });
    openSheet(`<h2>Neues Gerät verbinden</h2><p>Diesen Link auf dem neuen Gerät öffnen (${r.minutes} Minuten gültig, nur einmal):</p>
      <p class="linkbox">${esc(r.url)}</p><button class="btn block" id="cp">Kopieren</button><button class="btn block mt" data-close>Fertig</button>`,
      root => { $("#cp", root).onclick = () => navigator.clipboard.writeText(r.url).then(() => toast("Kopiert")); });
  };
  pushStatus(); loadDevices(); loadHC(); loadAiCosts();
}

async function loadHC() {
  let st;
  try { st = await api("/api/ingest/status"); } catch (e) { $("#hc").textContent = e.message; return; }
  const last = st.last.find(x => x.kind === "sync");
  const denied = st.last[0] && st.last[0].kind === "denied" ? st.last[0] : null;
  const label = x => x.kind === "test" ? "✅ Test empfangen" : x.kind === "sync" ? `Sync #${x.seq ?? "–"}` : x.kind === "denied" ? "⛔ Abgelehnt" : x.kind;
  const detail = x => x.kind === "sync" ? `${x.summary.steps_last && x.summary.steps_last.steps != null ? ` · ${num.format(x.summary.steps_last.steps)} Schritte (${fmtDay(x.summary.steps_last.date, { day: "2-digit", month: "2-digit" })})` : ""} · Gewichte ${x.summary.weight || 0} · Fettwerte ${x.summary.body_fat || 0}${x.summary.backfill ? " · Verlauf" : ""}`
    : x.kind === "denied" ? ` · ${esc(x.summary.reason || "")}` : "";
  $("#hc").innerHTML = `
    ${st.configured ? `<p>Letzte Lieferung: <b>${last ? fmtAgo(last.ts) : "noch keine"}</b>${st.last_weight ? ` · letztes Gewicht ${num1.format(st.last_weight.value)} kg (${fmtDay(st.last_weight.day, { day: "2-digit", month: "2-digit" })})` : ""}</p>
      ${st.has_diag ? `<ul class="list">${st.types.map(t => `<li><span class="ic">${t.ok ? "✅" : "⚠️"}</span><div class="bd"><b>${t.label}</b><div class="meta">${esc(t.state)}</div></div></li>`).join("")}</ul>`
        : last ? `<p class="note">Details je Datentyp (Berechtigung, Datensätze) erscheinen nach der nächsten Lieferung.</p>` : ""}` :
      `<p class="note">Schritte, Gewicht und Körperfett kommen automatisch über die App <b>Life Dashboard Companion</b>.</p>`}
    ${denied ? `<p class="note" style="color:var(--bad)">Zuletzt abgelehnt (${fmtAgo(denied.ts)}): ${esc(denied.summary.reason || "")}. Am einfachsten neu koppeln.</p>` : ""}
    <div class="row">${st.configured ? `<button class="btn small primary" id="hc-pair">Koppeln (QR-Code)</button><button class="btn small" id="hc-secret">Neues Geheimnis</button>`
      : `<button class="btn small primary" id="hc-secret">Einrichten</button>`}</div>
    <details class="more"><summary>Anleitung</summary><ol class="note">
      <li>Life Dashboard Companion (kostenlos, Open Source) aus F-Droid installieren, Health-Connect-Zugriff erlauben für <b>Schritte, Gewicht, Körperfett, aktive Kalorien</b>.</li>
      <li>In FitPath <b>Koppeln</b> tippen. Am PC den QR-Code mit dem Handy scannen (Kamera oder in Life Dashboard <b>Add destination → Scan a pairing code</b>). Ist FitPath auf dem Handy offen: <b>In Life Dashboard öffnen</b>.</li>
      <li>In Life Dashboard <b>Pair</b> tippen. Die App schickt sofort einen Test, hier erscheint „Test empfangen“.</li>
      <li><b>Daily totals in payload</b> anlassen (Standard). Für die Vergangenheit: <b>Send history</b> (z. B. 30 Tage).</li></ol>
      <p class="note">Von Hand geht es auch: Adresse <span class="linkbox" style="display:inline-block">${esc(st.url)}</span> unter <b>Health → Webhook</b>, Geheimnis bei <b>HMAC signing secret</b>.</p></details>
    ${st.last.length ? `<details class="more"${denied ? " open" : ""}><summary>Letzte Lieferungen</summary><ul class="list">${st.last.map(x => `<li><div class="bd"><b>${label(x)}</b>
      <div class="meta">${fmtAgo(x.ts)}${detail(x)}</div></div></li>`).join("")}</ul></details>` : ""}`;
  $("#hc-pair") && ($("#hc-pair").onclick = async () => {
    try { openPair(await api("/api/ingest/pair"), false); } catch (e) { toast(e.message); }
  });
  $("#hc-secret").onclick = async () => {
    if (st.configured && !confirm("Neues Geheimnis erzeugen? Das alte gilt dann nicht mehr – danach in Life Dashboard neu koppeln.")) return;
    try { const r = await api("/api/ingest/secret", { method: "POST" }); S.settings.ingest_configured = true; openPair(r, true); }
    catch (e) { toast(e.message); }
  };
}

function openPair(r, fresh) {
  const phone = /Android|iPhone|iPad/i.test(navigator.userAgent);
  openSheet(`<h2>📲 Mit Life Dashboard koppeln</h2>
    ${fresh ? `<p class="note">Neues Geheimnis erzeugt – das alte gilt nicht mehr.</p>` : ""}
    ${phone ? `<a class="btn primary block" href="${esc(r.app_link)}">In Life Dashboard öffnen</a>
      <p class="note">Öffnet in Life Dashboard die Seite <b>Pair with this receiver?</b> – dort <b>Pair</b> tippen.</p>` : ""}
    <div class="center mt"><div style="display:inline-block;background:#fff;border-radius:12px;padding:6px;line-height:0">${r.qr_svg}</div></div>
    <p class="note center">${phone ? "Oder diesen Code von einem anderen Handy scannen." : "Mit der Handy-Kamera scannen oder in Life Dashboard unter <b>Add destination → Scan a pairing code</b>, dann <b>Pair</b> tippen."}</p>
    <p class="note">Der Code enthält das Geheimnis – nicht weitergeben und keinen Screenshot verschicken.</p>
    <details class="more"><summary>Von Hand eintragen</summary>
      <label class="f"><span>Adresse (Health → Webhook)</span><span class="linkbox" style="display:block">${esc(r.url)}</span></label><button class="btn small" id="cp-url">Adresse kopieren</button>
      <label class="f"><span>HMAC signing secret</span><span class="linkbox" style="display:block">${esc(r.secret)}</span></label><button class="btn small" id="cp-sec">Geheimnis kopieren</button></details>
    <button class="btn block mt" data-close>Fertig</button>`, root => {
    const copy = t => navigator.clipboard.writeText(t).then(() => toast("Kopiert"), () => toast("Kopieren nicht erlaubt"));
    $("#cp-url", root).onclick = () => copy(r.url);
    $("#cp-sec", root).onclick = () => copy(r.secret);
  });
  sheetCleanup = () => loadHC();
}

function goalsForm(o) {
  const lv = S.activity_levels || {};
  return `<label class="f"><span>Geschlecht (für die Formel)</span></label>
    ${chipGroup("sex", [["m", "Mann"], ["w", "Frau"]], o.sex)}
    <div class="grid3"><label class="f"><span>Geburtsjahr</span><input type="number" id="g-by" value="${o.birth_year}" min="1920" max="2010"></label>
      <label class="f"><span>Größe (cm)</span><input type="number" id="g-h" value="${o.height_cm}" min="120" max="230"></label>
      <label class="f"><span>Startgewicht</span>${decField('id="g-sw"', numIn.format(o.start_weight))}</label></div>
    <label class="f"><span>Zielgewicht (kg)</span>${decField('id="g-gw"', numIn.format(o.goal_weight))}</label>
    <label class="f"><span>Modus</span></label>${chipGroup("mode", [["lose", "Abnehmen"], ["keep", "Gewicht halten"]], o.mode)}
    <label class="f"><span>Tempo (kg pro Woche)</span></label>${chipGroup("pace", [["0.25", "0,25 sanft"], ["0.5", "0,5 empfohlen"], ["0.75", "0,75 zügig"]], String(o.pace))}
    <label class="f"><span>Alltag (ohne Sport, Schritte und Training zählen extra)</span></label>
    ${chipGroup("activity", Object.entries(lv).map(([k, l]) => [k, esc(l.split(" (")[0])]), String(o.activity))}
    <p class="note" id="g-act-hint"></p>
    <div class="card" style="text-align:center" id="g-prev"></div>`;
}
function goalsRead(root) {
  const chipNum = k => { const v = chipVal(root, k); return v == null ? null : +v; };   // „1.375“: nicht parseNum
  return {
    sex: chipVal(root, "sex"), birth_year: +$("#g-by", root).value, height_cm: parseNum($("#g-h", root).value),
    start_weight: parseNum($("#g-sw", root).value), goal_weight: parseNum($("#g-gw", root).value),
    mode: chipVal(root, "mode"), pace: chipNum("pace"), activity: chipNum("activity"),
  };
}
function bindGoals(root) {
  const lv = S.activity_levels || {};
  const refresh = async () => {
    const v = goalsRead(root);
    $("#g-act-hint", root).textContent = lv[String(v.activity)] || "";
    try {
      const p = await api("/api/budget/preview", { method: "POST", body: v });
      $("#g-prev", root).innerHTML = `<small class="muted">Dein Tagesbudget</small><div style="font-size:2rem;font-weight:600">${p.points} Punkte</div>
        <small>≈ ${num.format(p.target)} kcal · Bedarf ${num.format(p.tdee)} kcal${p.deficit ? ` · Defizit ${num.format(p.deficit)} kcal ≈ ${num1.format(p.pace)} kg/Woche` : ""}</small>
        ${p.floor_hit ? `<p class="note">Untergrenze ${num.format(p.floor)} kcal greift.</p>` : ""}`;
    } catch (e) { $("#g-prev", root).innerHTML = `<small class="muted">${esc(e.message)}</small>`; }
  };
  bindChips(root, refresh);
  $$("input", root).forEach(i => i.addEventListener("change", refresh));
  refresh();
}

function openGoals() {
  openSheet(`<h2>🎯 Ziele und Profil</h2>${goalsForm(S.settings)}<button class="btn primary block" id="g-save">Speichern</button>`, root => {
    bindGoals(root);
    $("#g-save", root).onclick = async () => {
      try { S = await api("/api/settings", { method: "PUT", body: goalsRead(root) }); } catch (e) { return toast(e.message); }
      closeSheet(); toast("Gespeichert"); viewMore();
    };
  }, true, true);
}

async function loadAiCosts() {
  const box = $("#ai-costs");
  if (!box) return;
  let c;
  try { c = await api("/api/ai/costs"); } catch (_) { return; }      // offline: Zeilen fehlen einfach
  const usd = v => new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", maximumFractionDigits: v < 1 ? 4 : 2 }).format(v);
  const row = (label, x) => `<div class="spread"><span>${label} <small>${num.format(x.calls)} ${x.calls === 1 ? "Anfrage" : "Anfragen"}</small></span><b>${usd(x.usd)}</b></div>`;
  box.innerHTML = `<h3 class="mt">Kosten</h3>` + (c.since
    ? `${row("Heute", c.today)}${row("Dieser Monat", c.month)}${row("Gesamt", c.total)}
      <p class="note">Laut LiteLLM, gezählt seit ${fmtDay(c.since, { day: "2-digit", month: "2-digit", year: "numeric" })}</p>`
    : `<p class="note">Erscheinen nach der nächsten KI-Anfrage, wenn der KI-Dienst sie mitschickt (LiteLLM).</p>`);
}

async function loadDevices() {
  try {
    const ds = await api("/api/devices");
    $("#devs").innerHTML = `<ul class="list">${ds.map(d => `<li><span class="ic">📱</span><div class="bd"><b>${esc(d.name)}${d.current ? ' <span class="pill good">dieses</span>' : ""}</b>
      <div class="meta">seit ${fmtDay(d.created.slice(0, 10))} · zuletzt ${d.last_seen ? fmtAgo(d.last_seen) : "–"}</div></div>
      <button class="btn icon small-icon" data-ren="${d.id}" aria-label="Umbenennen">✏️</button>
      <button class="btn small danger" ${d.current ? 'id="logout"' : `data-dev="${d.id}"`}>Abmelden</button></li>`).join("")}</ul>`;
    $("#logout") && ($("#logout").onclick = logout);
    $$("[data-dev]").forEach(b => (b.onclick = async () => { if (!confirm("Gerät abmelden?")) return; await api(`/api/devices/${b.dataset.dev}`, { method: "DELETE" }); loadDevices(); }));
    $$("[data-ren]").forEach(b => (b.onclick = async () => {
      const d = ds.find(x => x.id === +b.dataset.ren);
      const name = (prompt("Neuer Name des Geräts:", d.name) || "").trim();
      if (!name || name === d.name) return;
      try { await api(`/api/devices/${d.id}`, { method: "PUT", body: { name } }); toast("Umbenannt"); }
      catch (e) { toast(e.message); }
      loadDevices();
    }));
  } catch (e) { $("#devs").textContent = e.message; }
}

async function logout() {
  if (!confirm("Dieses Gerät abmelden? Zum Weiterarbeiten musst du es danach neu verbinden.")) return;
  try { await flushQueue(); await api("/api/logout", { method: "POST", body: {} }); }
  catch (e) { if (!(e instanceof AuthError)) return toast(e.message); }
  // zwischengespeicherte Daten (u. a. Gewicht) nicht auf dem Gerät lassen
  try { localStorage.removeItem("fp_state"); localStorage.removeItem("fp_lists"); } catch (_) { /* egal */ }
  S = lists = null;
  viewLogin();
}

/* ---------- Push ---------- */

function b64ToUint8(b64) {
  const p = "=".repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map(ch => ch.charCodeAt(0)));
}
async function pushStatus() {
  const el = $("#push-state"); if (!el) return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) { el.textContent = "Dieser Browser kann keine Push-Nachrichten."; return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  el.textContent = sub ? "✅ Auf diesem Gerät aktiv." : (Notification.permission === "denied" ? "❌ Im Browser blockiert – in den Website-Einstellungen erlauben." : "Auf diesem Gerät noch nicht aktiv.");
}
async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { toast("Benachrichtigungen nicht erlaubt"); return pushStatus(); }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(S.vapid_key) });
    await api("/api/push/subscribe", { method: "POST", body: sub.toJSON() });
    toast("Benachrichtigungen aktiv 🔔");
  } catch (e) { toast("Fehler: " + e.message); }
  pushStatus();
}

/* ---------- Onboarding ---------- */

function viewOnboarding() {
  const o = store("fp_onb") || { step: 0, ...S.settings };
  const steps = [
    () => `<div class="center"><img src="/icons/icon-512.png" width="96" height="96" alt="" style="border-radius:22px"><h1 class="mt">Willkommen bei FitPath</h1>
      <p class="muted">Leichter werden ohne Verbote: ein Punktesystem, das satt machende Lebensmittel belohnt, Schritte und Gewicht automatisch aus Health Connect und eine ehrliche Statistik.</p>
      <p class="muted">Ein paar Angaben für dein Tagesbudget – alles lässt sich später ändern.</p></div>`,
    () => `<h2>Dein Ziel</h2>${goalsForm(o)}`,
    () => `<h2>Anzeige</h2>
      ${chipGroup("display", [["points", "Punkte (empfohlen)"], ["kcal", "Kalorien"]], o.display)}
      <p class="note mt"><b>Punkte</b> rechnen Kalorien, Zucker, gesättigtes Fett und Alkohol ein und ziehen Eiweiß und Ballaststoffe ab. So zählt ein Magerquark weniger als ein Croissant mit gleich vielen Kalorien. Frisches Obst und Gemüse kosten nichts.</p>
      <p class="note"><b>Kalorien</b> zeigen dasselbe Budget in kcal, dazu eine Ampel nach Energiedichte. Umschalten geht jederzeit unter Mehr.</p>
      <p class="note">FitPath ersetzt keine ärztliche Beratung. Das Budget fällt nie unter eine gesunde Untergrenze.</p>`,
  ];
  const step = Math.min(o.step || 0, steps.length - 1);
  view.innerHTML = `<div class="steps">${steps.map((_, i) => `<i class="${i === step ? "on" : ""}"></i>`).join("")}</div>
    <div class="card" id="onb">${steps[step]()}</div>
    <div class="row nowrap">${step ? `<button class="btn" id="back">Zurück</button>` : ""}<button class="btn primary grow" id="nextb">${step === steps.length - 1 ? "Los geht's" : "Weiter"}</button></div>`;
  const root = $("#onb");
  if (step === 1) bindGoals(root); else bindChips(root);
  const collect = () => {
    if (step === 1) Object.assign(o, goalsRead(root));
    if (step === 2) o.display = chipVal(root, "display");
  };
  $("#back") && ($("#back").onclick = () => { collect(); o.step = step - 1; store("fp_onb", o); viewOnboarding(); });
  $("#nextb").onclick = async () => {
    collect();
    if (step === 1 && !(o.start_weight > 30 && o.height_cm > 100 && o.goal_weight > 30)) return toast("Größe und Gewichte angeben");
    if (step < steps.length - 1) { o.step = step + 1; store("fp_onb", o); return viewOnboarding(); }
    const keys = ["sex", "birth_year", "height_cm", "start_weight", "goal_weight", "mode", "pace", "activity", "display"];
    try {
      S = await api("/api/onboarding", { method: "POST", body: { settings: Object.fromEntries(keys.map(k => [k, o[k]])) } });
      store("fp_onb", null); location.hash = "#heute"; render();
    } catch (e) { toast(e.message); }
  };
}

/* ---------- Start ---------- */

$("#netstate").onclick = () => loggedOut ? goLogin() : sync(true);
window.addEventListener("online", async () => {
  setNet();
  try { await flushQueue(); await loadState(); } catch (_) { /* render zeigt, was fehlt */ }
  render();
});
window.addEventListener("offline", setNet);
// Nur nach einer neuen Version sehen, ohne die Ansicht anzufassen: App bleibt offen oder ein Fenster ist auf
async function checkUpdate() {
  if (document.visibilityState !== "visible" || !S) return;
  if (queue().length) return sync();
  try {
    const now = await api("/api/state");
    S.update = now.update;
    showUpdate();
    // neu laden nur, wenn dabei keine Eingabe verloren geht
    if (now.version !== bootVersion && $("#sheet").hidden && !document.activeElement.matches("input, textarea, select")) location.reload();
  } catch (_) { /* offline */ }
}
setInterval(checkUpdate, 5 * 60 * 1000);

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !S) return;
  if (!$("#sheet").hidden) return checkUpdate();
  try {
    const before = S.today;
    await flushQueue().catch(() => {});
    await loadState();
    if (S.version !== bootVersion) return location.reload();   // Server aktualisiert: Android hält den alten Code sonst im Speicher
    if (S.today !== before) curDay = null;
    const r = (location.hash || "#heute").slice(1);
    if (r === "heute" || r === "") viewToday();
  } catch (_) { /* egal */ }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

/* Knöpfe nebeneinander bleiben gleich hoch: Passt der Text nicht in eine Zeile, wird die Schrift
   kleiner (bis 75 %). Reicht das nicht, bricht er wie bisher um, statt abgeschnitten zu werden. */
const FIT_SEL = ".row > .btn:not(.icon), .card-head .btn:not(.icon)";
const FIT_MIN = 0.75;
function fitButtons() {
  for (const b of document.querySelectorAll(FIT_SEL)) {
    if (!b.offsetParent) continue;                       // unsichtbar, z. B. in zugeklapptem <details>
    b.classList.add("fit");
    b.style.fontSize = "";
    if (b.scrollWidth <= b.clientWidth) continue;
    const cs = getComputedStyle(b), base = parseFloat(cs.fontSize);
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    let size = Math.max(base * FIT_MIN, base * (b.clientWidth - pad) / (b.scrollWidth - pad));
    b.style.fontSize = size + "px";
    while (b.scrollWidth > b.clientWidth && size > base * FIT_MIN) { size = Math.max(base * FIT_MIN, size - 0.5); b.style.fontSize = size + "px"; }
    if (b.scrollWidth > b.clientWidth) { b.classList.remove("fit"); b.style.fontSize = ""; }
  }
  for (const row of new Set([...document.querySelectorAll(".row > .btn.fit")].map(b => b.parentElement))) {   // Nachbarn gleich groß
    const bs = $$(":scope > .btn:not(.icon)", row).filter(b => b.offsetParent);
    if (bs.some(b => !b.classList.contains("fit"))) { bs.forEach(b => { b.classList.remove("fit"); b.style.fontSize = ""; }); continue; }
    if (!bs.some(b => b.style.fontSize)) continue;
    const min = Math.min(...bs.map(b => parseFloat(getComputedStyle(b).fontSize)));
    bs.forEach(b => (b.style.fontSize = min + "px"));
  }
  fitChips();
}
// Einzeilige Chip-Gruppen: alle Chips einer Gruppe gleich weit verkleinern; reicht das nicht, doch umbrechen
function fitChips() {
  const over = c => c.scrollWidth > c.clientWidth + 0.5;
  for (const g of document.querySelectorAll(".chips.fit")) {
    if (!g.offsetParent) continue;
    const cs = [...g.children];
    g.classList.remove("wrapped");
    cs.forEach(c => (c.style.fontSize = ""));
    if (!cs.length || !cs.some(over)) continue;
    const base = parseFloat(getComputedStyle(cs[0]).fontSize);
    let size = base;
    while (cs.some(over) && size > base * FIT_MIN) {
      size = Math.max(base * FIT_MIN, size - 0.5);
      cs.forEach(c => (c.style.fontSize = size + "px"));
    }
    if (cs.some(over)) { cs.forEach(c => (c.style.fontSize = "")); g.classList.add("wrapped"); }
  }
}
/* Stil „Sachlich“: Emojis in der Oberfläche durch Linien-Icons aus /icons.svg ersetzen (Lucide-Namen).
   null = kein passendes Icon, bleibt Emoji, aber grau. Jedes Emoji aus app.js, index.html und app/*.py
   muss hier oder in EMOJI_KEEP stehen (tests/test_style.py); neue Namen holt python tools/icons.py. */
const EMOJI_ICON = {
  "🏠": "house", "📊": "chart-column", "⚖": "weight", "⚙": "sliders-horizontal", "ℹ": "info",
  "🌅": "sunrise", "🍽": "utensils", "🌙": "moon", "🍎": "apple", "☀": "sun", "📱": "smartphone", "📲": "smartphone",
  "✅": "circle-check", "❌": "circle-x", "⛔": "ban", "⚠": "triangle-alert", "🔗": "link", "🔔": "bell", "💾": "database", "🗑": "trash-2",
  "🍝": "wheat", "🌴": "tree-palm", "⏸": "circle-pause", "📅": "calendar", "🗓": "calendar-range", "⏳": "hourglass", "🧭": "compass",
  "💡": "lightbulb", "⭐": "star", "⚡": "zap", "✨": "sparkles", "👍": "thumbs-up", "✋": "hand", "✏": "pencil",
  "🥚": "egg", "🥦": "leafy-green", "🍬": "candy", "🧈": "droplet", "🧂": null, "🍷": "wine", "🥗": "salad",
  "🍗": "drumstick", "🌾": "wheat", "🥔": null, "🍦": "ice-cream-cone", "🍪": "cookie", "🥤": "cup-soda", "🍫": "lollipop",
  "🍲": "cooking-pot", "📷": "camera", "📸": "camera", "📦": "package", "🔎": "search", "🛒": "shopping-cart",
  "👟": "footprints", "⌚": "watch", "💪": "dumbbell", "🏋": "dumbbell", "🏊": "waves", "🚴": "bike", "🚲": "bike",
  "🏃": "activity", "🚶": "route", "🥾": "mountain", "🔁": "repeat", "🚣": "sailboat", "🔥": "flame", "🧘": "flower-2",
  "💦": "droplets", "💃": "music", "⚽": "volleyball",
  "🎯": "target", "📈": "trending-up", "📉": "trending-down", "📏": "ruler", "🚦": "gauge",
  "🌱": "sprout", "🏅": "medal", "🏆": "trophy", "🏁": "flag", "🚀": "rocket", "❤": "heart", "📝": "notebook-pen",
};
// Typografische Zeichen, die in beiden Stilen bleiben, wie sie sind
const EMOJI_KEEP = new Set(["☆", "★", "✓", "✕", "→", "↺", "©", "®", "™"]);
const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
const SVG_NS = "http://www.w3.org/2000/svg";
function iconize() {
  if (document.documentElement.dataset.style !== "sachlich") {        // zurück zu Lebendig
    for (const el of document.querySelectorAll("svg.ic[data-e], span.emo")) el.replaceWith(el.getAttribute("data-e") || el.textContent);
    return;
  }
  const skip = "svg, option, textarea, script, style, title, .emo";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n =>
    !n.parentElement || n.parentElement.closest(skip) || !n.data.match(EMOJI_RE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const frag = document.createDocumentFragment();
    let last = 0, changed = false;
    for (const m of n.data.matchAll(EMOJI_RE)) {
      const key = m[0].replace(/\uFE0F/g, "");
      if (EMOJI_KEEP.has(key)) continue;
      frag.append(n.data.slice(last, m.index));
      last = m.index + m[0].length;
      changed = true;
      const name = EMOJI_ICON[key];
      if (name) {
        const svg = document.createElementNS(SVG_NS, "svg"), use = document.createElementNS(SVG_NS, "use");
        svg.setAttribute("class", "ic");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("data-e", m[0]);
        use.setAttribute("href", `/icons.svg#${name}`);
        svg.append(use);
        frag.append(svg);
      } else {
        const sp = document.createElement("span");
        sp.className = "emo";
        sp.textContent = m[0];
        frag.append(sp);
      }
    }
    if (!changed) continue;
    frag.append(n.data.slice(last));
    n.replaceWith(frag);
  }
}

// Auswahl auch für Vorlesen: gewählte Chips und Reiter gelten als gedrückt
const markPressed = () => $$("[data-group] .chip, #portions .chip, #sos-food .chip, .tabs button").forEach(b => b.setAttribute("aria-pressed", b.classList.contains("on")));

let fitQueued = false;
function queueFit() {
  if (fitQueued) return;
  fitQueued = true;
  requestAnimationFrame(() => { fitQueued = false; iconize(); fitButtons(); markPressed(); });
}
// Jede neu gezeichnete Ansicht oder jedes Blatt prüfen; fitButtons selbst ändert nur Attribute, löst also nichts erneut aus
new MutationObserver(queueFit).observe(document.body, { childList: true, subtree: true });
addEventListener("resize", queueFit);
document.addEventListener("toggle", queueFit, true);     // <details> aufgeklappt: Knöpfe darin jetzt messbar
setNet();
render();
