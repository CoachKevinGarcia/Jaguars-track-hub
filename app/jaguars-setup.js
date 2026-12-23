// Jaguars Track Hub : each athlete's own event setup (block setups, relay handoffs, jump marks),
// the coach entry grid, the how-to and warm-up library, and the profile search.
// Loaded as a plain script. It reads the app's own helpers (S, getA, esc, best ...) when a
// screen is drawn, and draws its own screens in a panel on top of the app, so nothing the
// app redraws underneath can wipe what a coach is typing.
(function () {
  "use strict";
  // The app hands over the helpers this file needs. Without them it does nothing and the app carries on as before.
  const A = window.JAGAPP; if (!A) return;
  const { S, getA, esc, actives, GROUPS, G, inGrp, best, EVENTS, evN, met, metric, fmtField, TESTS, tsShow, hxOf, hxGet, HXO, hxN, hxD, hxMet, hxBt, hxOrd, LVN, MEETS, fmtD, parseD } = A;
  const st = { setups: {}, guides: {}, sOk: false, gOk: false, db: null };
  const U = window.JSU = {};

  /* ---------------- data ---------------- */
  const rer = () => { try { A.renderData(); } catch (e) {} };
  if (window.claude && window.claude.use) window.claude.use("db").then(db => {
    if (!db) return; st.db = db;
    db.collection("setups").limit(1000).onSnapshot(q => { const o = {}; q.docs.forEach(x => { o[x.id] = x.data() || {}; }); st.setups = o; st.sOk = true; rer(); }, () => {});
    db.collection("guides").limit(500).onSnapshot(q => { const o = {}; q.docs.forEach(x => { o[x.id] = x.data() || {}; }); st.guides = o; st.gOk = true; rer(); }, () => {});
  }).catch(() => {});

  const isCoach = () => !!(window.JAG && JAG.me && !JAG.me.athlete) && !A.viewAs;
  // Whose setup this viewer may see: a coach sees anyone's, an athlete (or a coach looking as one) only their own.
  const maySee = aid => isCoach() || (A.viewAs ? aid === A.viewAs : !!(window.JAG && JAG.me && JAG.me.id === aid));

  /* ---------------- what a setup holds ---------------- */
  // t: bl = blocks, rl = relay handoffs, hz = long and triple jump, hj = high jump, th = throws
  // One block setup covers every event. Shot put and discus are off for now: nothing of theirs shows or can be typed,
  // and anything saved under them is left alone. Take "off: true" away from a line to bring it back.
  const ALL = [
    { k: "bl", n: "Block codes", t: "bl", g: "", w: "blocks block code codes measurement measurements setup setups start starts sprints sprint hurdles hurdle relay relays" },
    { k: "rh", n: "Relay handoffs", t: "rl", g: "relays", w: "relay relays handoff handoffs hand off exchange baton steps 4x100 4x400" },
    { k: "lj", n: "Long jump", t: "hz", g: "jumps", w: "lj jumps approach" },
    { k: "tj", n: "Triple jump", t: "hz", g: "jumps", w: "tj jumps approach" },
    { k: "hj", n: "High jump", t: "hj", g: "jumps", w: "hj jumps approach" },
    { k: "sp", n: "Shot put", t: "th", g: "throws", w: "shot throws", off: true },
    { k: "dt", n: "Discus", t: "th", g: "throws", w: "disc throws", off: true }
  ];
  const SECS = ALL.filter(s => !s.off);
  // u: n = a count, d = a distance kept in inches, s = words, f = left or right
  const FLD = {
    bl: [{ k: "ff", n: "Feet", u: "n", p: "Front pedal" }, { k: "fs", n: "Fists", u: "n", p: "Front pedal" }, { k: "fg", n: "Fingers", u: "n", p: "Front pedal" },
         { k: "bf", n: "Feet", u: "n", p: "Back pedal" }, { k: "bs", n: "Fists", u: "n", p: "Back pedal" }, { k: "bg", n: "Fingers", u: "n", p: "Back pedal" }, { k: "n", n: "Note", u: "s" }],
    rl: [{ k: "w", n: "Relay", u: "s" }, { k: "steps", n: "Steps", u: "s" }, { k: "n", n: "Note", u: "s" }],
    hz: [{ k: "st", n: "Start mark", u: "d" }, { k: "steps", n: "Steps", u: "s" }, { k: "ck", n: "Check mark", u: "d" }, { k: "foot", n: "Takeoff foot", u: "f" }, { k: "n", n: "Note", u: "s" }],
    hj: [{ k: "steps", n: "Steps", u: "s" }, { k: "foot", n: "Takeoff foot", u: "f" }, { k: "ov", n: "Start mark over", u: "d" }, { k: "bk", n: "Start mark back", u: "d" }, { k: "n", n: "Note", u: "s" }],
    th: [{ k: "m", n: "Measurement", u: "s" }, { k: "n", n: "Note", u: "s" }]
  };
  const FOOT = { L: "Left", R: "Right" };
  const num = x => String(+(+x).toFixed(2));
  function parseDist(raw) {
    const m = String(raw == null ? "" : raw).trim().toLowerCase(); if (!m) return null;
    const n = (m.match(/\d+(?:\.\d+)?/g) || []).map(Number); if (!n.length) return NaN;
    if (/cm/.test(m)) return n[0] / 2.54;
    if (n.length === 1 && /\d\s*(m|meters?)$/.test(m)) return n[0] / 0.0254;
    return n[0] * 12 + (n[1] || 0);
  }
  function parseVal(f, raw) {
    const s = String(raw == null ? "" : raw).trim(); if (!s) return null;
    if (f.u === "d") { const v = parseDist(s); return isNaN(v) || !(v > 0) ? NaN : +v.toFixed(2); }
    if (f.u === "n") { const v = parseFloat(s); return isNaN(v) || v < 0 ? NaN : v; }
    if (f.u === "f") return FOOT[s] ? s : null;
    return s;
  }
  const inVal = (f, v) => v == null ? "" : f.u === "d" ? fmtField(v) : f.u === "n" ? num(v) : String(v);
  // Relay handoffs: an athlete can have several, kept as a list under "l". Each holds the relay (words), steps (words) and a note.
  // A single one saved the first way (steps and note with no list) still reads as one handoff.
  const hand = d => { if (!d) return []; const L = Array.isArray(d.l) ? d.l : (d.steps != null && d.steps !== "") || (d.n != null && d.n !== "") ? [{ steps: d.steps, n: d.n }] : [];
    return L.filter(x => x && [x.w, x.steps, x.n].some(v => v != null && v !== "")); };
  const has = d => !!d && (Array.isArray(d.l) ? hand(d).length > 0 : Object.keys(d).some(k => d[k] != null && d[k] !== ""));
  const dist = v => esc(fmtField(v)) + '<span class="met">' + metric(v) + '</span>';
  const count = (v, one, many) => v > 0 ? num(v) + " " + (+v === 1 ? one : many) : "";
  const pedal = (d, p) => [count(d[p + "f"], "foot", "feet"), count(d[p + "s"], "fist", "fists"), count(d[p + "g"], "finger", "fingers")].filter(Boolean).join(" · ");
  // A pedal's block code: its feet, fists and fingers as three digits (1 foot, 2 fists, 0 fingers reads 120). An empty box counts as 0.
  // null when the pedal has nothing in it; "" when a count isn't a whole number from 0 to 9, so there is no code to show.
  const pnums = (d, p) => ["f", "s", "g"].map(k => d[p + k] == null || d[p + k] === "" ? 0 : +d[p + k]);
  const pcode = (d, p) => ["f", "s", "g"].every(k => d[p + k] == null || d[p + k] === "") ? null : pnums(d, p).every(x => Number.isInteger(x) && x >= 0 && x <= 9) ? pnums(d, p).join("") : "";
  const pwords = (d, p) => { const n = pnums(d, p); return [["foot", "feet"], ["fist", "fists"], ["finger", "fingers"]].map((w, i) => num(n[i]) + " " + (n[i] === 1 ? w[0] : w[1])).join(" · "); };
  const pedalHTML = (d, p) => { const c = pcode(d, p); return c == null ? "" : c ? esc(c) + '<span class="met">' + esc(pwords(d, p)) + '</span>' : esc(pedal(d, p)); };

  // One event's setup the way the athlete reads it.
  function secHTML(sec, d) {
    if (!has(d)) return "";
    const row = (l, v) => v ? '<div class="li"><span>' + esc(l) + '</span><b class="su-v num">' + v + '</b></div>' : "";
    let h = "";
    if (sec.t === "bl") h = row("Front pedal", pedalHTML(d, "f")) + row("Back pedal", pedalHTML(d, "b"));
    else if (sec.t === "rl") { hand(d).forEach(x => { const w = x.w != null && x.w !== "", sp = x.steps != null && x.steps !== "";
      if (w || sp) h += '<div class="li"><span>' + (w ? esc(x.w) + (sp ? '<small>Steps</small>' : '') : 'Steps') + '</span><b class="su-v num">' + (sp ? esc(x.steps) : '') + '</b></div>';
      if (x.n) h += '<p class="su-n">' + esc(x.n) + '</p>'; });
      return '<div class="su-sec"><h4>' + esc(sec.n) + '</h4>' + h + '</div>'; }
    else FLD[sec.t].forEach(f => { const v = d[f.k]; if (v == null || v === "" || f.k === "n") return; h += row(f.n, f.u === "d" ? dist(v) : f.u === "f" ? esc(FOOT[v] || "") : esc(v)); });
    if (d.n) h += '<p class="su-n">' + esc(d.n) + '</p>';
    return '<div class="su-sec"><h4>' + esc(sec.n) + '</h4>' + h + '</div>';
  }
  const setupOf = aid => st.setups[aid] || {};
  const bodyHTML = data => SECS.map(s => secHTML(s, data[s.k])).join("");

  // The section on a profile. The athlete sees "My setup" with only the events that have something in them. A coach also gets Edit.
  U.card = function (aid) {
    if (!aid || !maySee(aid)) return "";
    const b = bodyHTML(setupOf(aid)), co = isCoach();
    if (!b && !co) return "";
    return '<section class="card su-card"><div class="su-hd"><h3>' + (co ? "Setup" : "My setup") + '</h3>' + (co ? '<button type="button" class="btn ghost small" data-su-edit="' + esc(aid) + '">Edit</button>' : '') + '</div>' + b + '</section>';
  };
  U.findBtn = aid => aid && maySee(aid) ? '<button type="button" class="btn ghost su-find" data-su-find="' + esc(aid) + '">Search</button>' : "";
  U.viewAsBtn = aid => isCoach() && aid ? '<button type="button" class="btn ghost su-find" data-su-va="' + esc(aid) + '">View as this athlete</button>' : "";
  U.tile = () => isCoach() ? '<a class="tile" href="#" data-su-grid="1"><b>Setups</b><span></span></a>' : "";

  /* ---------------- panel ---------------- */
  let pan = null, panKind = "", fdWait = 0;
  function css() {
    if (document.getElementById("su-css")) return;
    const s = document.createElement("style"); s.id = "su-css";
    s.textContent = '#su-panel{position:fixed;inset:0;z-index:60;background:var(--bg);overflow:auto;-webkit-overflow-scrolling:touch;padding:calc(16px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) calc(30px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px))}' +
      '#hub .su-hd{display:flex;justify-content:space-between;align-items:center;gap:10px}#hub .su-hd .btn{flex:none}' +
      '#hub .su-sec{margin-top:12px}#hub .su-sec h4{margin-bottom:4px}#hub .su-sec .li{align-items:flex-start}#hub .su-sec .li:first-of-type{border-top:0}' +
      '#hub .su-v{font-size:17px;font-weight:600;text-align:right}#hub .su-v .met{text-align:right}' +
      '#hub .su-n{white-space:pre-wrap;font-size:15px;padding-top:8px;border-top:1px solid var(--line)}' +
      '#hub .su-find{width:100%}' +
      '#hub .su-sec .su-n + .li{border-top:0}#hub .su-h{display:grid;gap:10px}#hub .su-h + .su-h{border-top:1px solid var(--line);padding-top:12px;margin-top:4px}' +
      '#hub .su-fs{border:0;padding:0;margin:0;min-width:0}#hub .su-fs legend{font-size:13px;color:var(--muted);padding:0 0 4px}' +
      '#hub .su-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}' +
      '#hub .su-prev{margin-top:14px;border:1px dashed var(--muted);border-radius:12px;padding:10px 12px}#hub .su-prev .su-sec{margin-top:6px}#hub .su-prev:empty{display:none}' +
      '#hub .su-bar{position:sticky;bottom:0;display:flex;align-items:center;gap:12px;background:var(--bg);padding:10px 0 4px}#hub .su-bar .btn{flex:none}' +
      '#hub .su-bad{border-color:var(--b3)!important}' +
      '#hub .su-grid{border-collapse:collapse;font-size:15px}#hub .su-grid th{font-size:12.5px;font-weight:600;color:var(--muted);text-align:left;padding:4px 6px;white-space:nowrap}#hub .su-grid td{padding:4px 6px;border-top:1px solid var(--line);vertical-align:middle}' +
      '#hub .su-grid td:first-child,#hub .su-grid th:first-child{position:sticky;left:0;background:var(--card);z-index:1;white-space:nowrap;padding-left:0}#hub .su-grid td:first-child small{display:block;color:var(--muted);font-size:12.5px;min-height:1.2em}' +
      '#hub .su-grid input[type=text],#hub .su-grid select{padding:8px 6px}#hub .su-grid .w-n{width:3.4em}#hub .su-grid .w-d{width:6em}#hub .su-grid .w-s{width:9em}#hub .su-grid .w-l{width:14em}#hub .su-grid .w-f{width:5.5em}' +
      '#hub .su-gs{overflow-x:auto;-webkit-overflow-scrolling:touch}' +
      // Block codes grid: narrow name column and one-digit boxes, so both pedals show on a phone without sliding. The note sits past the right edge.
      '#hub .su-bl{width:calc(100% + 170px);min-width:430px}#hub .su-bl th,#hub .su-bl td{padding:3px 1px}#hub .su-bl th{text-align:center;overflow:hidden}' +
      '#hub .su-bl thead tr + tr th{font-size:10px;letter-spacing:0;text-transform:none;font-weight:500}' +
      '#hub .su-bl th:first-child{text-align:left}#hub .su-bl th:first-child,#hub .su-bl td:first-child{width:100%}#hub .su-bl td:first-child{white-space:normal;overflow-wrap:anywhere;font-size:14px;line-height:1.2;padding-right:6px}' +
      '#hub .su-bl input[type=text]{width:31px;padding:7px 0;text-align:center}#hub .su-bl input.w-l{width:160px;text-align:left;padding:7px 8px}' +
      '#hub .su-bl th.su-bk,#hub .su-bl td:nth-child(5),#hub .su-bl thead tr + tr th:nth-child(5),#hub .su-bl td:last-child,#hub .su-bl th:last-child{padding-left:9px}' +
      '#hub .su-body{font-size:15px}#hub .su-body p{margin:8px 0 0}#hub .su-body ol,#hub .su-body ul{margin:8px 0 0;padding-left:22px}#hub .su-body li{padding:2px 0}#hub .su-body h5{margin:14px 0 0;font-family:var(--display);font-weight:700;font-size:15px;letter-spacing:.08em;text-transform:uppercase}' +
      '#hub .su-gact{display:flex;gap:10px;flex-wrap:wrap}#hub .su-gact .btn{flex:1}' +
      '#hub .su-ged{margin-top:12px}' +
      '#hub .su-chk{display:flex;flex-wrap:wrap;gap:8px 16px}#hub .su-chk label{display:flex;align-items:center;gap:6px;font-size:15px;color:var(--ink)}' +
      '#hub #su-q{font-size:18px;padding:14px}' +
      '#hub .su-res .li small{white-space:normal}#hub .su-res h4{margin:16px 0 4px}#hub .su-res .li[data-go]{cursor:pointer}';
    document.head.appendChild(s);
  }
  function openPanel(kind, html) {
    css(); closePanel();
    pan = document.createElement("div"); pan.id = "su-panel"; pan.setAttribute("role", "dialog"); pan.setAttribute("aria-modal", "true");
    pan.innerHTML = '<div class="wrap"><a class="back" href="#" data-su-close="1">&lsaquo; Back</a>' + html + '</div>';
    panKind = kind; (document.getElementById("hub") || document.body).appendChild(pan); document.body.style.overflow = "hidden";
    return pan;
  }
  function closePanel() { if (!pan) return; pan.remove(); pan = null; panKind = ""; document.body.style.overflow = ""; clearInterval(fdWait); rer(); }
  U.close = closePanel; U.isOpen = () => !!pan;
  window.addEventListener("hashchange", () => { if (pan) { pan.remove(); pan = null; panKind = ""; document.body.style.overflow = ""; clearInterval(fdWait); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && pan) closePanel(); });

  /* ---------------- fields ---------------- */
  // name = section key + "." + field key
  function fieldHTML(sec, f, v) {
    const nm = sec.k + "." + f.k, val = esc(inVal(f, v)), w = f.u === "n" ? "w-n" : f.u === "d" ? "w-d" : f.u === "f" ? "w-f" : f.k === "n" ? "w-l" : "w-s";
    const lab = (f.p ? f.p + " " : "") + f.n;
    if (f.u === "f") return '<select name="' + nm + '" class="' + w + '" aria-label="' + esc(lab) + '"><option value=""></option>' + Object.keys(FOOT).map(k => '<option value="' + k + '"' + (v === k ? " selected" : "") + '>' + FOOT[k] + '</option>').join("") + '</select>';
    return '<input type="text" name="' + nm + '" class="' + w + '" value="' + val + '" autocomplete="off" aria-label="' + esc(lab) + '"' + (f.u === "n" ? ' inputmode="decimal"' : "") + (f.u === "d" ? ' placeholder="ft-in"' : "") + '>';
  }
  // One handoff's boxes. There is always an empty one after the last; typing in it brings up the next.
  function handForm(sec, x) { const F = FLD[sec.t], lab = f => '<label>' + esc(f.n) + fieldHTML(sec, f, x[f.k]) + '</label>';
    return '<div class="su-h" data-su-h="1"><div class="two">' + lab(F[0]) + lab(F[1]) + '</div>' + lab(F[2]) + '</div>'; }
  const handRead = box => { const o = {}; box.querySelectorAll("[name]").forEach(el => { const v = el.value.trim(); if (v) o[el.name.split(".")[1]] = v; }); return o; };
  function secForm(sec, d) {
    d = d || {}; const F = FLD[sec.t], lab = f => '<label>' + esc(f.n) + fieldHTML(sec, f, d[f.k]) + '</label>';
    if (sec.t === "rl") return hand(d).concat([{}]).map(x => handForm(sec, x)).join("");
    if (sec.t === "bl") return ["Front pedal", "Back pedal"].map(p => '<fieldset class="su-fs"><legend>' + p + '</legend><div class="su-3">' + F.filter(f => f.p === p).map(lab).join("") + '</div></fieldset>').join("") + lab(F[F.length - 1]);
    const main = F.filter(f => f.k !== "n"); let h = "";
    for (let i = 0; i < main.length; i += 2) h += main[i + 1] ? '<div class="two">' + lab(main[i]) + lab(main[i + 1]) + '</div>' : lab(main[i]);
    return h + lab(F[F.length - 1]);
  }
  // Read one event's fields back out of a form. bad lists the inputs that don't read as a number or a distance.
  function readSec(root, sec, bad) {
    if (sec.t === "rl") { const L = [...root.querySelectorAll("[data-su-h]")].filter(b => b.querySelector('[name^="' + sec.k + '."]')).map(handRead).filter(o => Object.keys(o).length); return L.length ? { l: L } : {}; }
    const d = {}; FLD[sec.t].forEach(f => { const el = root.querySelector('[name="' + sec.k + "." + f.k + '"]'); if (!el) return; const v = parseVal(f, el.value);
      const no = typeof v === "number" && isNaN(v); el.classList.toggle("su-bad", no); if (no) { if (bad) bad.push(el); return; } if (v != null) d[f.k] = v; });
    return d;
  }

  /* ---------------- one athlete: edit with their side showing ---------------- */
  let edAid = null;
  function openEdit(aid) {
    const a = getA(aid); if (!a || !isCoach()) return; edAid = aid;
    const data = setupOf(aid), first = a.n.split(" ")[0];
    const open = s => has(data[s.k]) || !s.g || (a.grp || []).includes(s.g);
    openPanel("edit", '<header class="top"><h1>' + esc(a.n) + '</h1><span>Setup</span></header><form id="su-form" autocomplete="off" novalidate>' +
      '<div style="display:grid;gap:14px">' + SECS.map(s => '<details class="card fold" data-su-sec="' + s.k + '"' + (open(s) ? " open" : "") + '><summary>' + esc(s.n) + '</summary><div class="form" style="margin-top:0">' + secForm(s, data[s.k]) + '</div>' +
        '<div class="su-prev" data-su-prev="' + s.k + '" data-su-who="' + esc(first) + '">' + prevHTML(s, data[s.k], first) + '</div></details>').join("") + '</div>' +
      '<div class="su-bar"><button class="btn" type="submit">Save</button><span class="msg" id="su-msg"></span></div></form>');
  }
  // How this event shows on the athlete's own page.
  const prevHTML = (sec, d, first) => { const h = secHTML(sec, d || {}); return h ? '<h4>' + esc(first) + "'s side</h4>" + h : ""; };
  async function saveEdit(form) {
    const msg = form.querySelector("#su-msg"), bad = [], out = {}; msg.className = "msg";
    // Anything saved under a part that isn't on this form (one that is off for now) stays as it is.
    const cur = setupOf(edAid); Object.keys(cur).forEach(k => { if (!SECS.some(s => s.k === k)) out[k] = cur[k]; });
    SECS.forEach(s => { const d = readSec(form, s, bad); if (has(d)) out[s.k] = d; });
    if (bad.length) { const sec = bad[0].closest("details"); if (sec) sec.open = true; bad[0].focus(); msg.textContent = "Check " + (bad[0].getAttribute("aria-label") || "").toLowerCase(); return; }
    if (!st.db) { msg.textContent = "Not saved"; return; }
    const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
    try { await st.db.doc("setups/" + edAid).set(out); st.setups[edAid] = out; msg.className = "msg ok"; msg.textContent = "Saved"; }
    catch (e) { msg.textContent = "Not saved"; }
    btn.disabled = false;
  }

  /* ---------------- coach grid: one row per athlete ---------------- */
  let gdSec = "bl", gdGrp = null;
  function gridHTML() {
    const sec = SECS.find(s => s.k === gdSec) || SECS[0], F = FLD[sec.t];
    if (gdGrp == null) gdGrp = sec.g;
    const L = actives(x => !gdGrp || inGrp(gdGrp)(x));
    const opt = (v, n, cur) => '<option value="' + v + '"' + (v === cur ? " selected" : "") + '>' + esc(n) + '</option>';
    let head;
    if (sec.t === "bl") head = '<tr><th></th><th colspan="3">Front pedal</th><th colspan="3" class="su-bk">Back pedal</th><th></th></tr><tr><th>Athlete</th>' + F.map(f => '<th>' + f.n + '</th>').join("") + '</tr>';
    else head = '<tr><th>Athlete</th>' + F.map(f => '<th>' + f.n + '</th>').join("") + '</tr>';
    return '<section class="card"><div class="form" style="margin-top:0"><div class="two"><label>Event<select id="su-gsec">' + SECS.map(s => opt(s.k, s.n, sec.k)).join("") + '</select></label>' +
      '<label>Group<select id="su-ggrp">' + opt("", "All", gdGrp) + GROUPS.map(g => opt(g[0], g[1], gdGrp)).join("") + '</select></label></div></div>' +
      (L.length ? '<div class="su-gs" style="margin-top:12px"><table class="su-grid' + (sec.t === "bl" ? " su-bl" : "") + '"><thead>' + head + '</thead><tbody>' + L.map(x => { const d = setupOf(x.id)[sec.k] || {};
        if (sec.t === "rl") return hand(d).concat([{}]).map((e, i) => handRow(sec, x, e, !i)).join("");
        return '<tr data-su-row="' + esc(x.id) + '"><td>' + esc(x.n) + '<small></small></td>' + F.map(f => '<td>' + fieldHTML(sec, f, d[f.k]) + '</td>').join("") + '</tr>'; }).join("") + '</tbody></table></div>' : '<div class="status">Nobody</div>') + '</section>';
  }
  // Relay handoffs in the grid: a row for each of the athlete's handoffs and an empty one after them. The name shows on their first row.
  const handRow = (sec, x, e, first) => '<tr data-su-row="' + esc(x.id) + '"><td>' + (first ? esc(x.n) : "") + '<small></small></td>' + FLD[sec.t].map(f => '<td>' + fieldHTML(sec, f, e[f.k]) + '</td>').join("") + '</tr>';
  function openGrid() { if (!isCoach()) return; gdGrp = null; openPanel("grid", '<header class="top"><h1>Setups</h1></header><div id="su-gridbox">' + gridHTML() + '</div>'); }
  let saveQ = Promise.resolve();
  function saveCell(el) { saveQ = saveQ.then(() => saveCell1(el), () => saveCell1(el)); }
  async function saveCell1(el) {
    const tr = el.closest("[data-su-row]"), aid = tr.dataset.suRow, sm = tr.querySelector("small"), sec = SECS.find(s => s.k === gdSec), fk = el.name.split(".")[1], f = FLD[sec.t].find(x => x.k === fk);
    if (sec.t === "rl") { // the athlete's whole list is saved each time, from the rows as they stand
      const rows = [...tr.parentNode.children].filter(r => r.dataset.suRow === aid), L = rows.map(handRead).filter(o => Object.keys(o).length);
      if (!st.db) { sm.textContent = "Not saved"; return; }
      try { await st.db.doc("setups/" + aid).update({ [sec.k]: { l: L, steps: null, n: null } });
        (st.setups[aid] = Object.assign({}, st.setups[aid]))[sec.k] = { l: L }; sm.textContent = "Saved";
        const last = rows[rows.length - 1]; if (Object.keys(handRead(last)).length) last.insertAdjacentHTML("afterend", handRow(sec, { id: aid, n: "" }, {}, false)); }
      catch (e) { sm.textContent = "Not saved"; }
      return; }
    const v = parseVal(f, el.value), no = typeof v === "number" && isNaN(v); el.classList.toggle("su-bad", no);
    if (no) { sm.textContent = "?"; return; }
    if (!st.db) { sm.textContent = "Not saved"; return; }
    try { await st.db.doc("setups/" + aid).update({ [sec.k]: { [fk]: v } });
      const cur = st.setups[aid] = Object.assign({}, st.setups[aid]), d = cur[sec.k] = Object.assign({}, cur[sec.k]); if (v == null) delete d[fk]; else d[fk] = v;
      sm.textContent = "Saved"; if (v != null && document.activeElement !== el && el.tagName === "INPUT") el.value = inVal(f, v); }
    catch (e) { sm.textContent = "Not saved"; }
  }

  /* ---------------- how-tos and warm-ups ---------------- */
  const KIND = { w: "Warm-up", h: "How-to" };
  const gList = () => Object.keys(st.guides).map(id => Object.assign({ id }, st.guides[id])).filter(x => x.t).sort((a, b) => (a.o || 0) - (b.o || 0) || String(a.t).localeCompare(String(b.t)));
  const gIn = (x, grp) => !Array.isArray(x.g) || !x.g.length || x.g.includes(grp);
  // The words a coach typed, shown as written. A line that starts with a number and a period joins a numbered list, a dash a plain list, a # a heading, ## a bold line.
  function bodyText(t) {
    let h = "", list = ""; const end = () => { if (list) { h += "</" + list + ">"; list = ""; } };
    String(t || "").split(/\r?\n/).forEach(l => { const s = l.trim(); let m;
      if (!s) { end(); return; }
      if ((m = s.match(/^\d+[.)]\s+(.*)$/))) { if (list !== "ol") { end(); h += '<ol>'; list = "ol"; } h += '<li>' + esc(m[1]) + '</li>'; return; }
      if ((m = s.match(/^[-•]\s+(.*)$/))) { if (list !== "ul") { end(); h += '<ul>'; list = "ul"; } h += '<li>' + esc(m[1]) + '</li>'; return; }
      end(); if ((m = s.match(/^##+\s*(.*)$/))) h += '<p><b>' + esc(m[1]) + '</b></p>'; else if ((m = s.match(/^#\s*(.*)$/))) h += '<h5>' + esc(m[1]) + '</h5>'; else h += '<p>' + esc(s) + '</p>'; });
    end(); return h;
  }
  const gOpen = new Set();
  document.addEventListener("toggle", e => { const d = e.target; if (!d || !d.dataset || !d.dataset.suG) return; if (d.open) gOpen.add(d.dataset.suG); else gOpen.delete(d.dataset.suG); }, true);
  const gFold = (x, co) => '<details class="card fold" data-su-g="' + esc(x.id) + '"' + (gOpen.has(x.id) ? " open" : "") + '><summary>' + esc(x.t) + '</summary><div class="su-body">' + bodyText(x.b) + '</div>' +
    (co ? '<button type="button" class="btn ghost small su-ged" data-su-ged="' + esc(x.id) + '">Edit</button>' : '') + '</details>';
  // Home, under a group: its warm-ups, then its how-tos. Until the library has loaded, the warm-up the app has always shown stays.
  U.home = function (grp) {
    const tpl = document.getElementById("warmup-tpl"), old = tpl ? '<details class="card fold"><summary>Warm-up</summary>' + tpl.innerHTML + '</details>' : "";
    if (!st.gOk) return old;
    const L = gList().filter(x => gIn(x, grp)), W = L.filter(x => x.k !== "h"), H = L.filter(x => x.k === "h"), co = isCoach();
    return W.map(x => gFold(x, co)).join("") + (H.length ? '<h4>How-tos</h4>' + H.map(x => gFold(x, co)).join("") : "") +
      (co ? '<div class="su-gact"><button type="button" class="btn ghost small" data-su-gnew="w">Add warm-up</button><button type="button" class="btn ghost small" data-su-gnew="h">Add how-to</button></div>' : "");
  };
  let gdId = null;
  function openGuide(id, kind) {
    if (!isCoach()) return; const x = id ? Object.assign({ id }, st.guides[id]) : { k: kind || "w", t: "", b: "", g: [A.tdGroup || "sprint"] }; gdId = id || null;
    const all = !Array.isArray(x.g) || !x.g.length;
    openPanel("guide", '<header class="top"><h1>' + KIND[x.k === "h" ? "h" : "w"] + '</h1></header><section class="card"><form class="form" id="su-gform" style="margin-top:0" autocomplete="off" novalidate>' +
      '<label>Title<input type="text" name="t" value="' + esc(x.t || "") + '"></label>' +
      '<label>Type<select name="k"><option value="w"' + (x.k !== "h" ? " selected" : "") + '>Warm-up</option><option value="h"' + (x.k === "h" ? " selected" : "") + '>How-to</option></select></label>' +
      '<fieldset class="su-fs"><legend>Groups</legend><div class="su-chk">' + GROUPS.map(g => '<label><input type="checkbox" name="g" value="' + g[0] + '"' + (all || x.g.includes(g[0]) ? " checked" : "") + '>' + g[1] + '</label>').join("") + '</div></fieldset>' +
      '<label>Text<textarea name="b" rows="16">' + esc(x.b || "") + '</textarea></label>' +
      '<div class="su-bar"><button class="btn" type="submit">Save</button>' + (id ? '<span id="su-gdel"><button type="button" class="btn ghost" data-su-gdel="1">Delete</button></span>' : '') + '<span class="msg" id="su-msg"></span></div></form></section>');
  }
  async function saveGuide(form) {
    const msg = form.querySelector("#su-msg"); msg.className = "msg";
    const t = form.elements.t.value.trim(), g = [...form.querySelectorAll('[name="g"]:checked')].map(x => x.value);
    if (!t) { form.elements.t.focus(); msg.textContent = "Add a title"; return; }
    if (!g.length) { msg.textContent = "Pick a group"; return; }
    if (!st.db) { msg.textContent = "Not saved"; return; }
    const cur = gdId ? st.guides[gdId] || {} : {}, d = { t, k: form.elements.k.value === "h" ? "h" : "w", g, b: form.elements.b.value.replace(/\s+$/, ""), o: cur.o != null ? cur.o : Date.now() };
    const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
    try { if (gdId) await st.db.doc("guides/" + gdId).set(d); else { const ref = await st.db.collection("guides").add(d); gdId = ref.id; } st.guides[gdId] = d; gOpen.add(gdId); closePanel(); }
    catch (e) { btn.disabled = false; msg.textContent = "Not saved"; }
  }

  /* ---------------- search: everything on one athlete's profile, plus the how-tos and warm-ups ---------------- */
  let fdAid = null;
  const words = s => " " + String(s == null ? "" : s).toLowerCase().replace(/[-/,()·:'"]+/g, " ").replace(/\s+/g, " ").trim();
  function findItems(a) {
    const out = [], add = (c, hay, html, go) => out.push({ c, h: words(hay), html, go });
    const li = (t, sub, v) => '<span>' + esc(t) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><b class="su-v num">' + v + '</b>';
    // PRs
    const hxa = hxOf(a), seen = new Set();
    EVENTS.map(e => e[0]).concat(["SP", "DT"]).forEach(e => { const b = best(a, e); if (!b) return; seen.add(String(e).toUpperCase());
      add("PRs", "pr prs personal record best marks " + evN(e, a.s) + " " + e, li(evN(e, a.s), "", esc(b.d) + met(e, b.d))); });
    if (hxa) HXO.forEach(e => { if (seen.has(e)) return; const p = hxa.r.filter(r => r.ev === e && r.v > 0).reduce((b, r) => !b || hxBt(e, r.v, b.v) ? r : b, null); if (!p) return;
      add("PRs", "pr prs personal record best marks " + hxN(e, a.s) + " " + e + (/^4x/.test(e) ? " " + e.slice(2) + " relay" : ""), li(hxN(e, a.s), "", esc(hxD(e, p.mark)) + hxMet(e, p.mark))); });
    // this season's log
    S.res.filter(r => r.a === a.id).sort((x, y) => String(y.d || "").localeCompare(String(x.d || ""))).forEach(r => { const dt = r.d ? parseD(r.d) : null, mt = MEETS.find(x => x[0] === r.d && x[3] !== "key"), sub = (dt ? fmtD(dt) + ", " + dt.getFullYear() : "") + (mt ? " · " + mt[1] : "");
      add("This season", "this season marks results " + (evN(r.ev, a.s) || r.ev) + " " + r.ev + " " + sub, li(evN(r.ev, a.s) || r.ev, sub, esc(r.m) + met(r.ev, r.m))); });
    // every meet
    if (hxa) hxa.r.slice().sort((x, y) => String((A.HX.M[y.m] || {}).d || "").localeCompare(String((A.HX.M[x.m] || {}).d || ""))).forEach(r => { const m = A.HX.M[r.m] || {}, dt = m.d ? parseD(m.d) : null, sub = [m.n, dt ? fmtD(dt) + ", " + dt.getFullYear() : r.yr, hxOrd(r.pl), LVN[r.lvl] || r.lvl, r.rnd].filter(Boolean).join(" · ");
      add("Meet history", "meet meets history race races results " + hxN(r.ev, a.s) + " " + r.ev + (/^4x/.test(r.ev) ? " " + r.ev.slice(2) + " relay" : "") + " " + sub + " " + r.yr + (r.pr ? " pr" : ""),
        li(hxN(r.ev, a.s), sub, esc(hxD(r.ev, r.mark)) + (r.pr ? ' <span class="chip">PR</span>' : "") + hxMet(r.ev, r.mark)), m.id != null ? "hx-m" + m.id : ""); });
    // testing
    Object.keys(S.tests || {}).filter(k => /^\d{4}-\d\d-\d\d$/.test(k)).sort().reverse().forEach(day => { const r = ((S.tests[day] || {}).r || {})[a.id]; if (!r) return;
      TESTS.forEach(T => { if (r[T.k] == null) return; const d = tsShow(T.u, +r[T.k], T), dt = parseD(day), sub = fmtD(dt) + ", " + dt.getFullYear();
        add("Testing", "testing test tests " + T.n + " " + sub, li(T.n, sub, esc(d[0]) + (d[1] ? '<span class="met">' + esc(d[1]) + '</span>' : ""))); }); });
    // setup
    if (maySee(a.id)) { const data = setupOf(a.id); SECS.forEach(s => { const h = secHTML(s, data[s.k]); if (!h) return;
      add("My setup", "my setup " + s.n + " " + s.w + " " + FLD[s.t].map(f => (f.p || "") + " " + f.n).join(" ") + " marks " + h.replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/g, " "), h); }); }
    // the rest of the profile: goals, dual meet points, sign-up answers, attendance, records (rows come from the app)
    if (A.profMore) A.profMore(a).forEach(x => add(x.c, x.hay, li(x.t, x.sub, x.v)));
    // how-tos and warm-ups
    gList().forEach(x => add("How-tos and warm-ups", (x.k === "h" ? "how to howto how-tos " : "warm up warmup warm-ups ") + x.t + " " + (x.g || []).map(g => (G[g] || {}).name || "").join(" ") + " " + x.b, gFold(x, false)));
    return out;
  }
  function findHTML(q) {
    const a = getA(fdAid), tk = words(q).trim().split(" ").filter(Boolean); if (!a || !tk.length) return "";
    const hit = findItems(a).filter(it => tk.every(t => it.h.indexOf(" " + t) >= 0));
    if (!hit.length) return '<div class="status">Not found</div>';
    let h = ""; ["PRs", "My setup", "Goals", "This season", "Meet history", "Testing", "Dual meet points", "Sign-up answers", "Attendance", "Records", "How-tos and warm-ups"].forEach(c => { const L = hit.filter(it => it.c === c); if (!L.length) return;
      const lab = c === "My setup" && isCoach() ? "Setup" : c;
      if (c === "My setup") h += '<h4>' + lab + '</h4><section class="card">' + L.map(it => it.html).join("") + '</section>';
      else if (c === "How-tos and warm-ups") h += '<h4>' + lab + '</h4>' + L.map(it => it.html).join("");
      else h += '<h4>' + lab + '</h4><section class="card">' + L.slice(0, 80).map(it => '<div class="li"' + (it.go ? ' data-go="' + it.go + '"' : "") + '>' + it.html + '</div>').join("") + '</section>'; });
    return h;
  }
  function openFind(aid) {
    if (!getA(aid) || !maySee(aid)) return; fdAid = aid; try { if (!A.HX) hxGet(); } catch (e) {}
    openPanel("find", '<input type="search" id="su-q" placeholder="Search" autocomplete="off" autocapitalize="off" enterkeyhint="search"><div class="su-res" id="su-res" style="display:grid;gap:0"></div>');
    const q = pan.querySelector("#su-q"); setTimeout(() => { try { q.focus(); } catch (e) {} }, 30);
    // The history loads a moment after the search opens; fill the results in once it has.
    clearInterval(fdWait); let n = 0; fdWait = setInterval(() => { if (!pan || panKind !== "find" || ++n > 40) { clearInterval(fdWait); return; } if (A.HX) { clearInterval(fdWait); if (q.value) pan.querySelector("#su-res").innerHTML = findHTML(q.value); } }, 500);
  }

  /* ---------------- taps and typing ---------------- */
  document.addEventListener("click", e => { const t = e.target; if (!t.closest) return; let b;
    if ((b = t.closest("[data-su-close]"))) { e.preventDefault(); closePanel(); return; }
    if ((b = t.closest("[data-su-find]"))) { e.preventDefault(); openFind(b.dataset.suFind); return; }
    if ((b = t.closest("[data-su-edit]"))) { e.preventDefault(); openEdit(b.dataset.suEdit); return; }
    if ((b = t.closest("[data-su-grid]"))) { e.preventDefault(); openGrid(); return; }
    if ((b = t.closest("[data-su-gnew]"))) { e.preventDefault(); openGuide(null, b.dataset.suGnew); return; }
    if ((b = t.closest("[data-su-ged]"))) { e.preventDefault(); openGuide(b.dataset.suGed); return; }
    if ((b = t.closest("[data-su-gdel]"))) { e.preventDefault(); const box = pan && pan.querySelector("#su-gdel"); if (!box) return;
      if (b.dataset.suGdel === "1") { box.innerHTML = '<button type="button" class="btn ghost" data-su-gdel="yes">Delete for everyone</button> <button type="button" class="btn ghost" data-su-gdel="no">Keep</button>'; return; }
      if (b.dataset.suGdel === "no") { box.innerHTML = '<button type="button" class="btn ghost" data-su-gdel="1">Delete</button>'; return; }
      if (gdId && st.db) st.db.doc("guides/" + gdId).delete().then(() => { delete st.guides[gdId]; closePanel(); }, () => { const m = pan && pan.querySelector("#su-msg"); if (m) m.textContent = "Not deleted"; });
      return; }
    if ((b = t.closest("[data-su-va]"))) { e.preventDefault(); const a = getA(b.dataset.suVa); if (!a || !isCoach()) return; A.asAthlete(a.id); return; }
  });
  document.addEventListener("submit", e => { const f = e.target; if (!f || !pan || !pan.contains(f)) return; e.preventDefault(); if (f.id === "su-form") saveEdit(f); else if (f.id === "su-gform") saveGuide(f); });
  document.addEventListener("input", e => { const t = e.target; if (!pan || !pan.contains(t)) return;
    if (t.id === "su-q") { pan.querySelector("#su-res").innerHTML = findHTML(t.value); return; }
    if (panKind === "edit") { const box = t.closest("[data-su-sec]"); if (!box) return; const sec = SECS.find(s => s.k === box.dataset.suSec), pv = box.querySelector("[data-su-prev]"); pv.innerHTML = prevHTML(sec, readSec(box, sec), pv.dataset.suWho); const m = pan.querySelector("#su-msg"); if (m) m.textContent = "";
      if (sec.t === "rl") { const hs = box.querySelectorAll("[data-su-h]"), last = hs[hs.length - 1]; if (last && Object.keys(handRead(last)).length) last.insertAdjacentHTML("afterend", handForm(sec, {})); } } });
  document.addEventListener("change", e => { const t = e.target; if (!pan || !pan.contains(t)) return;
    if (t.id === "su-gsec") { gdSec = t.value; gdGrp = null; pan.querySelector("#su-gridbox").innerHTML = gridHTML(); return; }
    if (t.id === "su-ggrp") { gdGrp = t.value; pan.querySelector("#su-gridbox").innerHTML = gridHTML(); return; }
    if (panKind === "grid" && t.closest("[data-su-row]")) { saveCell(t); return; }
    if (panKind === "edit" && t.tagName === "SELECT") { const box = t.closest("[data-su-sec]"); if (!box) return; const sec = SECS.find(s => s.k === box.dataset.suSec), pv = box.querySelector("[data-su-prev]"); pv.innerHTML = prevHTML(sec, readSec(box, sec), pv.dataset.suWho); } });
  rer();
})();
