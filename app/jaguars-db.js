/* Jaguars Track Hub : connects index.html to Supabase.
   Load this BEFORE the app's own scripts. It shows the sign-in screen, then
   gives the app the same "db", "user" and "downloads" tools it was built on,
   backed by the Supabase tables (see supabase/supabase-update-1.sql). */
(function () {
  "use strict";

  const LIB = import("./jaguars-data.js");
  let resolveSignedIn;
  const signedIn = new Promise(r => { resolveSignedIn = r; });
  const JAG = (window.JAG = { me: null, ready: signedIn });

  /* ===================== sign-in screen ===================== */
  const CSS = `
  #jag-login{position:fixed;inset:0;z-index:9999;background:#0f1a33;color:#fff;display:flex;align-items:center;justify-content:center;padding:16px;font:15px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:auto}
  #jag-login .box{width:100%;max-width:360px;background:#fff;color:#14203d;border-radius:14px;padding:22px 20px;box-shadow:0 10px 30px rgba(0,0,0,.35)}
  #jag-login .logo{width:150px;aspect-ratio:360/149;margin:0 auto 14px;background:#14203d;-webkit-mask:url(app/jaguar-leap.png) center/contain no-repeat;mask:url(app/jaguar-leap.png) center/contain no-repeat}
  #jag-login h1{font-size:20px;margin:0 0 2px}
  #jag-login .sub{color:#5b6684;margin:0 0 16px;font-size:13px}
  #jag-login label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}
  #jag-login input{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid #c9cfdd;border-radius:9px}
  #jag-login button{font:inherit;cursor:pointer}
  #jag-login .go{width:100%;margin-top:16px;padding:11px;border:0;border-radius:9px;background:#1d4ed8;color:#fff;font-weight:600}
  #jag-login .go:disabled{opacity:.6}
  #jag-login .link{background:none;border:0;color:#1d4ed8;padding:0;margin-top:14px;font-size:13px;text-decoration:underline}
  #jag-login .err{color:#b42318;font-size:13px;min-height:18px;margin-top:10px}
  #jag-login .hint{color:#5b6684;font-size:12px;margin-top:4px}
  #jag-login select{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid #c9cfdd;border-radius:9px;background:#fff;color:inherit}
  #jag-login .two{display:flex;gap:10px}#jag-login .two>div{flex:1;min-width:0}
  #jag-login .ok{color:#067647;font-size:13px;margin-top:10px}`;

  function el(html) { const d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstChild; }

  function showLogin(startMode, startErr) {
    if (!document.getElementById("jag-css")) { const s = document.createElement("style"); s.id = "jag-css"; s.textContent = CSS; document.head.appendChild(s); }
    let box = document.getElementById("jag-login");
    if (!box) { box = el('<div id="jag-login" role="dialog" aria-modal="true" aria-label="Sign in"></div>'); document.body.appendChild(box); }
    const inp = (id, label, attrs) => '<label for="' + id + '">' + label + '</label><input id="' + id + '" ' + (attrs || "") + '>';
    const pass2 = '<div class="hint">At least 8 characters.</div>' + inp("jl-pass2", "Type it again", 'type="password" autocomplete="new-password" required');
    const fail = (msg, go, x) => {
      go.disabled = false;
      let t = (x && x.message) || "That didn't work. Try again.";
      if (/invalid login credentials/i.test(t)) t = "That name and password don't match.";
      if (/failed to fetch|failed to send a request|network/i.test(t)) t = "Can't reach the team server. Check your connection.";
      msg.textContent = t;
    };
    const draw = (mode, err, ok) => {
      const setup = mode === "setup", create = mode === "create", newpass = mode === "newpass", forgot = mode === "forgot";
      const sub = setup ? "First-time setup" : create ? "Create account" : newpass ? "Pick a new password" : forgot ? "Forgot password" : "Sign in";
      let fields;
      if (forgot) {
        fields = inp("jl-who", "First and last name or student ID", 'autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required');
      } else if (create) {
        fields = '<div class="two"><div>' + inp("jl-first", "First name", 'autocomplete="given-name" autocapitalize="words" required') +
          '</div><div>' + inp("jl-last", "Last name", 'autocomplete="family-name" autocapitalize="words" required') + '</div></div>' +
          // not shown: lets the phone save the password under the full name, which is what sign-in asks for
          '<input id="jl-user" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" readonly style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;padding:0;border:0">' +
          inp("jl-pass", "Password", 'type="password" autocomplete="new-password" required') + pass2 +
          '<div class="two"><div><label for="jl-grade">Grade</label><select id="jl-grade" required><option value=""></option><option>9</option><option>10</option><option>11</option><option>12</option></select></div>' +
          '<div><label for="jl-gender">Team</label><select id="jl-gender" required><option value=""></option><option value="M">Boys</option><option value="F">Girls</option></select></div></div>' +
          inp("jl-sid", "Student ID", 'inputmode="numeric" autocomplete="off" required');
      } else if (newpass) {
        fields = inp("jl-pass", "New password", 'type="password" autocomplete="new-password" required') + pass2;
      } else {
        fields = inp("jl-user", "First and last name", 'name="username" autocomplete="username" autocapitalize="words" autocorrect="off" spellcheck="false" required') +
          (setup ? inp("jl-code", "Setup code", 'autocomplete="one-time-code" autocapitalize="characters" maxlength="12" required') : '') +
          inp("jl-pass", setup ? "Make a password" : "Password", 'type="password" autocomplete="' + (setup ? "new-password" : "current-password") + '" required') +
          (setup ? pass2 : '');
      }
      const links = newpass ? '' : create || setup || forgot
        ? '<button class="link" type="button" data-mode="signin">Back to sign in</button>'
        : '<button class="link" type="button" data-mode="forgot">Forgot password?</button><br><button class="link" type="button" data-mode="create">Create account</button><br><button class="link" type="button" data-mode="setup">First time? Set up your account</button><br><button class="link" type="button" data-guest="1">Visit as guest</button>';
      box.innerHTML = '<form class="box" autocomplete="on" novalidate>' +
        '<div class="logo" role="img" aria-label="Jaguars"></div><h1>Jaguars Track &amp; Field</h1><p class="sub">' + sub + '</p>' +
        fields +
        (ok ? '<div class="ok" role="status">' + ok + '</div>' : '') +
        '<div class="err" role="alert">' + (err || "") + '</div>' +
        '<button class="go" type="submit">' + (setup ? "Set up and sign in" : create ? "Create account" : newpass ? "Save and sign in" : forgot ? "Ask a coach" : "Sign in") + '</button>' +
        links + '</form>';
      const f = box.querySelector("form"), msg = box.querySelector(".err"), go = box.querySelector(".go");
      const val = id => { const i = f.querySelector("#" + id); return i ? i.value.trim() : ""; };
      const fullName = () => (val("jl-first") + " " + val("jl-last")).trim();
      if (create) f.addEventListener("input", () => { f.querySelector("#jl-user").value = fullName(); });
      box.querySelectorAll(".link").forEach(b => { b.onclick = () => b.dataset.guest ? openGuest(msg) : draw(b.dataset.mode, ""); });
      f.onsubmit = async e => {
        e.preventDefault(); msg.textContent = "";
        if (forgot) {
          const who = val("jl-who"); if (!who) { msg.textContent = "Enter your name or student ID."; return; }
          go.disabled = true;
          try { const J = await LIB; await J.forgotPassword(who); draw("signin", "", "Sent. A coach will give you a temporary password."); } catch (x) { fail(msg, go, x); }
          return;
        }
        const p = f.querySelector("#jl-pass").value;
        go.disabled = true;
        try {
          const J = await LIB;
          if (create) f.querySelector("#jl-user").value = fullName();
          if (create && [...f.querySelectorAll("input,select")].some(i => !i.value.trim())) throw new Error("Fill in every box.");
          if (setup || create || newpass) {
            if (p.length < 8) throw new Error("Password needs at least 8 characters.");
            if (p !== f.querySelector("#jl-pass2").value) throw new Error("The two passwords don't match.");
          }
          if (newpass) {
            await J.changeMyPassword(p);
            const me = await J.loadMe();
            box.remove(); start(J, me); return;
          }
          if (create) {
            const fv = { first: val("jl-first"), last: val("jl-last"), password: p,
                         grade: val("jl-grade"), studentId: val("jl-sid"), gender: val("jl-gender") };
            await J.signUp(fv);
            draw("signin", "", "Account created. A coach has to approve it before you can sign in.");
            return;
          }
          const u = val("jl-user");
          if (!u || !p) throw new Error("Enter your name and password.");
          let me;
          if (setup) {
            const code = val("jl-code");
            if (!code) throw new Error("Enter your setup code.");
            me = await J.setUpAccount(u, code, p);
          } else {
            me = await J.signIn(u, p);
          }
          await enter(J, me, t => { throw new Error(t); });
        } catch (x) { fail(msg, go, x); }
      };
      setTimeout(() => { const i = box.querySelector("input"); if (i) i.focus(); }, 0);
    };
    showLogin.draw = draw;
    draw(startMode || "signin", startErr || "");
  }
  JAG.showLogin = mode => { document.body.classList.remove("jag-guest"); showLogin(mode || "signin", ""); };

  /* guest view: no account, only what public.guest_view() returns */
  async function openGuest(msg) {
    try {
      const J = await LIB;
      const { data, error } = await J.sb.rpc("guest_view");
      if (error) throw error;
      if (!window.JAGGUEST) throw new Error("That didn't work. Try again.");
      const box = document.getElementById("jag-login"); if (box) box.remove();
      window.JAGGUEST.open(data || {});
    } catch (x) {
      if (msg) msg.textContent = /failed to fetch|network/i.test((x && x.message) || "") ? "Can't reach the team server. Check your connection." : ((x && x.message) || "That didn't work. Try again.");
    }
  }

  /* signed in: waiting for approval, must pick a new password, or straight in */
  async function enter(J, me, stop) {
    if (!me || !me.active) {
      const pending = !me && (await J.mySignupStatus()) === "pending";
      await J.signOut();
      return stop(pending ? "A coach hasn't approved your account yet." : "This login isn't on the team roster. Ask a coach.");
    }
    if (await J.mustChangePassword()) {
      if (!document.getElementById("jag-login")) showLogin("newpass");
      else showLogin.draw("newpass", "");
      return;
    }
    const box = document.getElementById("jag-login"); if (box) box.remove();
    start(J, me);
  }

  async function boot() {
    try {
      const J = await LIB;
      const { data: s } = await J.sb.auth.getSession();
      const join = /^#join$/i.test(location.hash);
      if (join) try { history.replaceState(null, "", location.pathname + location.search); } catch (_) {}
      if (!s || !s.session) {
        if (/^#hx-[am]\d+$/.test(location.hash)) { showLogin("signin", ""); return openGuest(document.querySelector("#jag-login .err")); }
        return showLogin(join ? "create" : "signin", "");
      }
      const me = await J.loadMe();
      await enter(J, me, t => showLogin("signin", t));
    } catch (x) {
      showLogin("signin", "Can't reach the team server. Check your connection, then reload.");
    }
  }
  if (document.body) boot(); else document.addEventListener("DOMContentLoaded", boot);

  /* ===================== after sign-in ===================== */
  function start(J, me) {
    const sb = J.sb;
    const GK = { sprints: "sprint", sprint: "sprint", distance: "distance", jumps: "jumps", hurdles: "hurdles", throws: "throws", relays: "relays" };
    JAG.me = { id: me.id, username: me.username, role: me.role, isHead: !!me.is_head_coach, athlete: me.role !== "coach",
      groups: (me.groups || []).map(g => GK[String(g).toLowerCase()]).filter(Boolean), main: (me.extra && me.extra.main) || null };
    JAG.signOut = async () => { try { await J.signOut(); } catch (_) {} location.hash = ""; location.reload(); };
    JAG.changePassword = async () => {
      const p = prompt("New password (at least 8 characters)"); if (p == null) return;
      if (p.length < 8) { alert("Password needs at least 8 characters."); return; }
      if (prompt("Type the new password again") !== p) { alert("The two passwords don't match. Nothing changed."); return; }
      try { await J.changeMyPassword(p); alert("Password changed."); } catch (x) { alert("Couldn't change it: " + x.message); }
    };
    JAG.fillLogin = (pid, box) => fillLogin(J, pid, box);
    resolveSignedIn({ db: makeDb(sb, JAG.me), user: makeUser(sb, JAG.me), downloads: DOWNLOADS });
    sb.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT") location.reload(); });
    let lastBeat = 0;
    const beat = () => { if (document.visibilityState !== "visible" || Date.now() - lastBeat < 15000) return; lastBeat = Date.now(); sb.rpc("touch_seen").then(() => {}, () => {}); };
    beat(); setInterval(beat, 60000); document.addEventListener("visibilitychange", beat);
  }

  /* ===================== the "db" tool ===================== */
  const isObj = v => v && typeof v === "object" && !Array.isArray(v);
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 20);
  function deepMerge(t, p) {
    const o = isObj(t) ? Object.assign({}, t) : {};
    for (const k in p) { const v = p[k]; if (v === null) delete o[k]; else if (isObj(v) && isObj(o[k])) o[k] = deepMerge(o[k], v); else o[k] = v; }
    return o;
  }
  function fail(error) { if (!error) return; const e = new Error(error.message || "Save failed"); e.code = /row-level security|permission/i.test(error.message || "") ? "invalid_argument" : "unknown"; throw e; }

  function makeDb(sb, me) {
    const coach = !me.athlete;

    /* ---- live updates: refetch when a table changes ---- */
    const listeners = {};
    const pending = {};
    const notify = table => { clearTimeout(pending[table]); pending[table] = setTimeout(() => (listeners[table] || new Set()).forEach(f => f()), 250); };
    const channels = {};
    function watch(table, fn) {
      (listeners[table] = listeners[table] || new Set()).add(fn);
      if (!channels[table]) channels[table] = sb.channel("jag-" + table).on("postgres_changes", { event: "*", schema: "public", table }, () => notify(table)).subscribe();
      return () => listeners[table].delete(fn);
    }

    /* ---- athletes <-> profiles ---- */
    const GEN_IN = { Girls: "F", Boys: "M", F: "F", M: "M", W: "F" }, GEN_OUT = { F: "Girls", M: "Boys" };
    const COLS = ["first", "last", "gender", "grade", "groups", "status", "sid"];
    function toRow(d) {
      const r = {}, extra = {};
      for (const k in d) if (!COLS.includes(k)) extra[k] = d[k];
      if ("first" in d) r.first_name = String(d.first || "");
      if ("last" in d) r.last_name = String(d.last || "");
      if ("gender" in d) r.gender = GEN_IN[d.gender] || null;
      if ("grade" in d) { const n = parseInt(d.grade, 10); r.grade = isNaN(n) ? null : n; extra.gradeText = isNaN(n) && d.grade ? String(d.grade) : null; }
      if ("groups" in d) r.groups = Array.isArray(d.groups) ? d.groups : [];
      if ("status" in d) r.active = d.status !== "inactive";
      return { r, extra, sid: "sid" in d ? (d.sid == null ? "" : String(d.sid)) : undefined };
    }
    function fromRow(p, sid) {
      const x = Object.assign({}, p.extra || {}), gt = x.gradeText; delete x.gradeText;
      return Object.assign(x, {
        first: p.first_name || "", last: p.last_name || "", gender: GEN_OUT[p.gender] || "",
        grade: gt || (p.grade == null ? "" : String(p.grade)), groups: p.groups || [],
        status: p.active ? "active" : "inactive", sid: sid || "",
        createdAt: x.createdAt || Date.parse(p.created_at) || 0, username: p.username
      });
    }
    async function sids() {
      if (!coach) return {};
      const { data } = await sb.from("profile_private").select("profile_id, student_id");
      const o = {}; (data || []).forEach(r => { o[r.profile_id] = r.student_id || ""; }); return o;
    }
    const SEL = "id, username, first_name, last_name, gender, grade, groups, active, extra, created_at";
    async function saveSid(id, sid) {
      if (sid === undefined || !coach) return;
      const { error } = await sb.from("profile_private").upsert({ profile_id: id, student_id: sid || null }, { onConflict: "profile_id" }); fail(error);
    }
    const ATH = {
      tables: ["profiles"],
      async list() {
        const [{ data, error }, s] = await Promise.all([sb.from("profiles").select(SEL).eq("role", "athlete"), sids()]);
        if (error) throw error;
        return (data || []).map(p => ({ id: p.id, data: fromRow(p, s[p.id]) }));
      },
      async get(id) {
        if (!uuidRe.test(id)) return null;
        const { data } = await sb.from("profiles").select(SEL).eq("id", id).eq("role", "athlete").maybeSingle();
        if (!data) return null; const s = await sids(); return fromRow(data, s[id]);
      },
      async add(d) {
        const { r, extra, sid } = toRow(d);
        const { data, error } = await sb.from("profiles").insert(Object.assign(r, { role: "athlete", extra: deepMerge({}, extra) })).select("id").single(); fail(error);
        await saveSid(data.id, sid); return data.id;
      },
      async set(id, d) {
        if (!uuidRe.test(id) || !(await this.get(id))) return this.add(d);
        const { r, extra, sid } = toRow(d);
        const { error } = await sb.from("profiles").update(Object.assign(r, { extra: deepMerge({}, extra) })).eq("id", id); fail(error);
        await saveSid(id, sid); return id;
      },
      async update(id, patch) {
        const { r, extra, sid } = toRow(patch);
        if (Object.keys(extra).length) {
          const { data } = await sb.from("profiles").select("extra").eq("id", id).maybeSingle();
          r.extra = deepMerge((data && data.extra) || {}, extra);
        }
        if (Object.keys(r).length) { const { error } = await sb.from("profiles").update(r).eq("id", id); fail(error); }
        await saveSid(id, sid);
      },
      async del(id) { const { error } = await sb.from("profiles").delete().eq("id", id); fail(error); }
    };

    /* ---- sign-up answers: one row per athlete, shown to the app as rsvp/{event} {a:{athlete: answer}} ---- */
    const RS = {
      tables: ["app_docs"],
      async rows(ev) {
        let q = sb.from("app_docs").select("id, data").eq("collection", "rsvp_ans");
        if (ev) q = q.eq("data->>ev", ev);
        const { data, error } = await q; if (error) throw error; return data || [];
      },
      async list() {
        const by = {};
        (await this.rows()).forEach(r => { const d = r.data || {}; if (!d.ev || !d.aid) return; (by[d.ev] = by[d.ev] || {})[d.aid] = d.v; });
        return Object.keys(by).map(ev => ({ id: ev, data: { a: by[ev] } }));
      },
      async get(ev) { const a = {}; (await this.rows(ev)).forEach(r => { a[r.data.aid] = r.data.v; }); return Object.keys(a).length ? { a } : null; },
      async put(ev, map) {
        const up = [], gone = [];
        for (const aid in map) { if (map[aid] == null) gone.push(ev + "|" + aid); else up.push({ collection: "rsvp_ans", id: ev + "|" + aid, data: { ev, aid, v: map[aid] } }); }
        if (up.length) { const { error } = await sb.from("app_docs").upsert(up, { onConflict: "collection,id" }); fail(error); }
        if (gone.length) { const { error } = await sb.from("app_docs").delete().eq("collection", "rsvp_ans").in("id", gone); fail(error); }
      },
      async update(ev, patch) { await this.put(ev, (patch && patch.a) || {}); },
      async set(ev, d) {
        const map = Object.assign({}, (d && d.a) || {});
        (await this.rows(ev)).forEach(r => { if (!(r.data.aid in map)) map[r.data.aid] = null; });
        await this.put(ev, map); return ev;
      },
      async add() { throw new Error("not supported"); },
      async del(ev) { const { error } = await sb.from("app_docs").delete().eq("collection", "rsvp_ans").eq("data->>ev", ev); fail(error); }
    };

    /* ---- every other collection: app_docs ---- */
    const DOCS = c => ({
      tables: ["app_docs"],
      async list() {
        const { data, error } = await sb.from("app_docs").select("id, data").eq("collection", c);
        if (error) throw error; return (data || []).map(r => ({ id: r.id, data: r.data || {} }));
      },
      async get(id) { const { data } = await sb.from("app_docs").select("data").eq("collection", c).eq("id", id).maybeSingle(); return data ? data.data || {} : null; },
      async set(id, d) { const { error } = await sb.from("app_docs").upsert({ collection: c, id, data: d || {}, updated_at: new Date().toISOString() }, { onConflict: "collection,id" }); fail(error); return id; },
      async update(id, patch) { const { error } = await sb.rpc("app_docs_update", { c, i: id, patch: patch || {} }); fail(error); },
      async add(d) { const id = newId(); const { error } = await sb.from("app_docs").insert({ collection: c, id, data: d || {} }); fail(error); return id; },
      async del(id) { const { error } = await sb.from("app_docs").delete().eq("collection", c).eq("id", id); fail(error); }
    });
    /* ---- each athlete's own event setup: one row per athlete. An athlete can read only their own row, coaches read and write all of them. ---- */
    const SETUP = {
      tables: ["athlete_setups"],
      async list() {
        const { data, error } = await sb.from("athlete_setups").select("profile_id, data");
        if (error) throw error; return (data || []).map(r => ({ id: r.profile_id, data: r.data || {} }));
      },
      async get(id) { if (!uuidRe.test(id)) return null; const { data } = await sb.from("athlete_setups").select("data").eq("profile_id", id).maybeSingle(); return data ? data.data || {} : null; },
      async set(id, d) { const { error } = await sb.from("athlete_setups").upsert({ profile_id: id, data: d || {}, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: "profile_id" }); fail(error); return id; },
      async update(id, patch) { return this.set(id, deepMerge((await this.get(id)) || {}, patch || {})); },
      async add() { throw new Error("A setup belongs to one athlete."); },
      async del(id) { const { error } = await sb.from("athlete_setups").delete().eq("profile_id", id); fail(error); }
    };
    const back = {};
    const backend = c => back[c] || (back[c] = c === "athletes" ? ATH : c === "rsvp" ? RS : c === "setups" ? SETUP : DOCS(c));

    /* ---- Firestore-like wrappers the app uses ---- */
    const snapDoc = (id, data) => ({ id, exists: data != null, data: () => (data == null ? undefined : data) });
    const done = (c, run) => async (...a) => { const b = backend(c); const out = await run(b, ...a); b.tables.forEach(notify); return out; };
    function live(c, fetch, cb, err) {
      let on = true;
      const run = () => fetch().then(v => { if (on) cb(v); }, e => { if (on && err) err(e); });
      const offs = backend(c).tables.map(t => watch(t, run));
      run();
      return () => { on = false; offs.forEach(f => f()); };
    }
    function docRef(c, id) {
      return {
        id, path: c + "/" + id,
        get: async () => snapDoc(id, await backend(c).get(id)),
        set: done(c, (b, d) => b.set(id, d)),
        update: done(c, (b, p) => b.update(id, p)),
        delete: done(c, b => b.del(id)),
        acquire: async () => ({ acquired: true }),
        release: async () => true,
        onSnapshot: (cb, err) => live(c, async () => snapDoc(id, await backend(c).get(id)), cb, err)
      };
    }
    function colRef(c, max) {
      const fetch = async () => {
        let rows = await backend(c).list(); if (max) rows = rows.slice(0, max);
        const docs = rows.map(r => snapDoc(r.id, r.data));
        return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f), metadata: { fromCache: false, hasPendingWrites: false } };
      };
      return {
        id: c,
        doc: id => docRef(c, id || newId()),
        limit: n => colRef(c, n),
        get: fetch,
        add: async d => { const id = await done(c, b => b.add(d))(); return docRef(c, id); },
        onSnapshot: (cb, err) => live(c, fetch, cb, err)
      };
    }
    return {
      collection: colRef,
      doc: path => { const i = path.indexOf("/"); return docRef(path.slice(0, i), path.slice(i + 1)); }
    };
  }

  /* ===================== the "user" tool (who's signed in) ===================== */
  function makeUser(sb, me) {
    return {
      id: async () => me.id,
      isOwner: async () => me.isHead,
      canEdit: async () => !me.athlete,
      profiles: async ids => {
        const { data } = await sb.from("profiles").select("id, first_name, last_name, username").in("id", (ids || []).filter(i => uuidRe.test(i)));
        const o = {}; (data || []).forEach(p => { o[p.id] = { name: ((p.first_name || "") + " " + (p.last_name || "")).trim() || p.username }; }); return o;
      }
    };
  }

  /* ===================== the "downloads" tool (save a file) ===================== */
  const DOWNLOADS = {
    save: async ({ filename, data, mimeType }) => {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType || "application/octet-stream" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename || "download"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000); return true;
    }
  };

  /* ===================== coach: an athlete's login (shown on their page) ===================== */
  const loginCache = {};
  async function fillLogin(J, pid, box) {
    if (!box || !JAG.me || JAG.me.athlete || !uuidRe.test(pid)) return;
    const draw = info => {
      if (!document.body.contains(box)) return;
      box.hidden = false;
      box.innerHTML = '<h3>Login</h3><div class="li"><span>Username</span><span class="r"><b>' + escH(info.username) + '</b></span></div>' +
        (info.signedUp
          ? '<div class="li"><span>Account</span><span class="r">Set up</span></div><button class="btn ghost small" type="button" data-jagreset="' + pid + '">Reset password</button>'
          : '<div class="li"><span>Setup code</span><span class="r"><b class="num">' + escH(info.code || "None") + '</b></span></div><button class="btn ghost small" type="button" data-jagcode="' + pid + '">New setup code</button>');
    };
    const c = loginCache[pid];
    if (c && Date.now() - c.t < 30000) return draw(c.v);
    const [{ data: p }, { data: pp }] = await Promise.all([
      J.sb.from("profiles").select("username, user_id").eq("id", pid).maybeSingle(),
      J.sb.from("profile_private").select("setup_code").eq("profile_id", pid).maybeSingle()
    ]);
    if (!p) return;
    const v = { username: p.username, signedUp: !!p.user_id, code: pp && pp.setup_code };
    loginCache[pid] = { t: Date.now(), v }; draw(v);
  }
  const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  document.addEventListener("click", async e => {
    if (e.target.closest && e.target.closest("[data-jagout]") && JAG.signOut) { JAG.signOut(); return; }
    if (e.target.closest && e.target.closest("[data-jagpw]") && JAG.changePassword) { JAG.changePassword(); return; }
    const r = e.target.closest && e.target.closest("[data-jagreset],[data-jagcode]"); if (!r || !JAG.me || JAG.me.athlete) return;
    const J = await LIB, box = r.closest("section") || r.parentNode;
    if (r.dataset.jagcode) {
      try { await J.newSetupCode(r.dataset.jagcode); delete loginCache[r.dataset.jagcode]; fillLogin(J, r.dataset.jagcode, box); } catch (x) { alert("Couldn't make a new code: " + x.message); }
      return;
    }
    const pid = r.dataset.jagreset, p = prompt("Temporary password for them (at least 8 characters). They'll pick a new one when they sign in.");
    if (p == null) return;
    if (p.length < 8) { alert("Password needs at least 8 characters."); return; }
    try { await J.resetPassword(pid, p); alert("Done. Give them the temporary password."); } catch (x) { alert("Couldn't reset it: " + x.message); }
  });

  /* ===================== head coach: the other coaches' logins (on the Coach page) ===================== */
  JAG.fillCoaches = async el => {
    if (!el || !JAG.me || !JAG.me.isHead) return;
    const J = await LIB;
    const [{ data: cs }, { data: pp }] = await Promise.all([
      J.sb.from("profiles").select("id, username, user_id").eq("role", "coach").eq("active", true).neq("id", JAG.me.id).order("username"),
      J.sb.from("profile_private").select("profile_id, setup_code")
    ]);
    if (!cs || !cs.length || !document.body.contains(el)) return;
    const code = {}; (pp || []).forEach(r => { code[r.profile_id] = r.setup_code; });
    const old = el.querySelector("#jag-coaches"); if (old) old.remove();
    const sec = document.createElement("section"); sec.className = "card"; sec.id = "jag-coaches";
    sec.innerHTML = "<h3>Coaches</h3>" + cs.map(c => '<div class="li"><span>' + escH(c.username) + '</span><span class="r">' +
      (c.user_id ? "Set up" : '<b class="num">' + escH(code[c.id] || "None") + "</b>") + "</span></div>").join("");
    el.appendChild(sec);
  };

  /* ===================== any coach: team numbers, who's online, last seen (on the Coach page) ===================== */
  const ONLINE_MS = 150000;
  let actHtml = "", actTimer = 0;
  const seenText = (t, now) => {
    if (!t) return "Never";
    if (now - t < ONLINE_MS) return "Now";
    const m = Math.round((now - t) / 60000), d = new Date(t), today = new Date(now); today.setHours(0, 0, 0, 0);
    if (m < 60) return m + " min ago";
    if (d >= today) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const days = Math.ceil((today - d) / 86400000);
    if (days <= 1) return "Yesterday";
    if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  };
  const placeAct = (el, html) => {
    let sec = el.querySelector("#jag-activity");
    if (!sec) {
      sec = document.createElement("section"); sec.className = "card"; sec.id = "jag-activity";
      const tiles = el.querySelector(".tiles");
      if (tiles) tiles.after(sec); else el.appendChild(sec);
    }
    sec.innerHTML = html;
  };
  JAG.fillActivity = async el => {
    if (!el || !JAG.me || JAG.me.athlete) return;
    if (actHtml) placeAct(el, actHtml);
    if (!actTimer) actTimer = setInterval(() => {
      const c = document.getElementById("co-body");
      if (document.visibilityState === "visible" && c && c.querySelector("#jag-activity") && !c.closest("[hidden]")) JAG.fillActivity(c);
    }, 30000);
    const J = await LIB;
    const [{ data: ps }, { data: seen }, { count: waiting }] = await Promise.all([
      J.sb.from("profiles").select("id, username, first_name, last_name, role").eq("active", true).not("user_id", "is", null),
      J.sb.from("profile_seen").select("profile_id, seen_at"),
      J.sb.from("signup_requests").select("id", { count: "exact", head: true })
    ]);
    if (!ps || !document.body.contains(el)) return;
    const now = Date.now(), at = {}; (seen || []).forEach(r => { at[r.profile_id] = Date.parse(r.seen_at) || 0; });
    const wk = new Date(now); wk.setHours(0, 0, 0, 0); wk.setDate(wk.getDate() - wk.getDay());
    const aths = ps.filter(p => p.role === "athlete");
    const nm = p => p.role === "coach" ? p.username : ((p.first_name || "") + " " + (p.last_name || "")).trim() || p.username;
    const rows = ps.filter(p => p.id !== JAG.me.id).sort((a, b) => (at[b.id] || 0) - (at[a.id] || 0) || nm(a).localeCompare(nm(b)));
    actHtml = "<h3>Team</h3>" +
      '<div class="stat3"><div><b>' + aths.length + "</b><span>Accounts</span></div><div><b>" + (waiting || 0) + "</b><span>Waiting</span></div><div><b>" +
      aths.filter(p => at[p.id] >= wk.getTime()).length + "</b><span>This week</span></div></div>" +
      (rows.length ? '<div style="max-height:400px;overflow:auto;margin-top:12px">' + rows.map(p => {
        const on = at[p.id] && now - at[p.id] < ONLINE_MS;
        return '<div class="li"><span><i class="dot" style="color:var(--ok);margin-right:8px' + (on ? "" : ";visibility:hidden") + '"></i>' + escH(nm(p)) + '</span><span class="r">' + seenText(at[p.id], now) + "</span></div>";
      }).join("") + "</div>" : "");
    placeAct(el, actHtml);
  };

  /* ===================== any coach: accounts waiting for approval (on their own screen, #pending) ===================== */
  // The screen is only touched when the list itself changed, so nothing moves while a coach is working down it.
  // Only the newest read is used, a roster pick the coach made is kept, and a request that was just handled stays gone.
  let penSeq = 0; const penGone = new Set(), penBusy = new Set();
  JAG.fillPending = async el => {
    if (!el || !JAG.me || JAG.me.athlete) return;
    const seq = ++penSeq;
    const J = await LIB;
    const [all, { data: ps }, { data: pp }] = await Promise.all([
      J.signupRequests().catch(() => null),
      J.sb.from("profiles").select("id, first_name, last_name, grade, user_id").eq("role", "athlete"),
      J.sb.from("profile_private").select("profile_id, student_id")
    ]);
    if (seq !== penSeq || !all || !document.body.contains(el)) return;
    const reqs = all.filter(r => !penGone.has(r.id));
    try { if (window.JAGHUB && window.JAGHUB.naPending) window.JAGHUB.naPending(reqs.map(r => ({ n: ((r.first_name || "") + " " + (r.last_name || "")).trim(), at: r.created_at || "" }))); } catch (_) {}
    const sid = {}; (pp || []).forEach(r => { if (r.student_id) sid[r.profile_id] = String(r.student_id).trim().toLowerCase(); });
    const nm = (a, b) => ((a || "") + " " + (b || "")).trim().toLowerCase().replace(/\s+/g, " ");
    const roster = (ps || []).slice().sort((a, b) => nm(a.last_name, a.first_name).localeCompare(nm(b.last_name, b.first_name)));
    const gl = { M: "Boys", F: "Girls" };
    const html = reqs.map(r => {
      const id = String(r.student_id || "").trim().toLowerCase(), n = nm(r.first_name, r.last_name);
      // already on the team: same student ID, or the same name (an athlete with a login can't be linked, only shown)
      const same = roster.filter(a => (id && sid[a.id] === id) || nm(a.first_name, a.last_name) === n);
      const free = same.filter(a => !a.user_id);
      const match = free.find(a => id && sid[a.id] === id) || free.find(a => !sid[a.id]) || free[0];
      const opts = '<option value="">New athlete</option>' + roster.filter(a => !a.user_id || same.includes(a)).map(a => '<option value="' + a.id + '"' +
        (a.user_id ? " disabled" : match && match.id === a.id ? " selected" : "") + ">" +
        escH(((a.first_name || "") + " " + (a.last_name || "")).trim()) + (a.grade ? " (" + a.grade + ")" : "") + (sid[a.id] && sid[a.id] === id ? " ID match" : "") + (a.user_id ? ", has a login" : "") + "</option>").join("");
      return '<div class="jag-req" data-req="' + r.id + '" data-dup="' + (same.length ? (same.some(a => a.user_id) ? "login" : "team") : "") + '" data-name="' + escH(same.length ? ((same[0].first_name || "") + " " + (same[0].last_name || "")).trim() : "") + '">' +
        "<div><b>" + escH(r.first_name + " " + r.last_name) + "</b></div>" +
        '<div style="font-size:13px;opacity:.75;overflow-wrap:anywhere">' + escH([r.username, r.grade ? "Grade " + r.grade : "", gl[r.gender] || "", r.student_id ? "ID " + r.student_id : "", r.email].filter(Boolean).join(" · ")) + "</div>" +
        '<select aria-label="Roster match" style="width:100%;margin:8px 0;font:inherit;padding:6px">' + opts + "</select>" +
        '<button class="btn small" type="button" data-jagapprove="' + r.id + '">Approve</button> ' +
        '<button class="btn ghost small" type="button" data-jagdeny="' + r.id + '">Deny</button></div>';
    }).join("") || '<div class="status">Nothing waiting.</div>';
    let sec = el.querySelector("#jag-pending");
    if (sec && sec._h === html) return;                                             // nothing changed: leave the screen alone
    const f = document.activeElement;
    if (sec && f && f.tagName === "SELECT" && sec.contains(f)) return;            // a roster pick is open: the next look catches up
    if (!sec) { sec = document.createElement("section"); sec.className = "card"; sec.id = "jag-pending"; el.appendChild(sec); }
    const picked = {}; sec.querySelectorAll(".jag-req").forEach(d => { const q = d.querySelector("select"); if (q && d.dataset.touched) picked[d.dataset.req] = q.value; });
    sec._h = html; sec.innerHTML = html;
    sec.querySelectorAll(".jag-req").forEach(d => {
      const k = d.dataset.req, q = d.querySelector("select");
      if (k in picked && [...q.options].some(o => o.value === picked[k] && !o.disabled)) { q.value = picked[k]; d.dataset.touched = "1"; }
      if (penBusy.has(k)) d.querySelectorAll("button").forEach(b => { b.disabled = true; });
    });
    sec.onchange = e => { const d = e.target.closest && e.target.closest(".jag-req"); if (d) d.dataset.touched = "1"; };
    sec.onclick = async e => {
      const b = e.target.closest("[data-jagapprove],[data-jagdeny]"); if (!b) return;
      const row = b.closest(".jag-req"), rid = row.dataset.req, off = v => { const d = sec.querySelector('.jag-req[data-req="' + rid + '"]'); if (d) d.querySelectorAll("button").forEach(x => { x.disabled = v; }); };
      try {
        if (b.dataset.jagdeny) {
          if (!confirm("Deny this account?")) return;
          penBusy.add(rid); off(true); await J.denySignup(rid);
        } else {
          const pick = row.querySelector("select").value || null;
          if (!pick && row.dataset.dup && !confirm(row.dataset.name + (row.dataset.dup === "login" ? " is already on the team and has a login." : " is already on the team.") + " Add them again as a new athlete?")) return;
          penBusy.add(rid); off(true); await J.approveSignup(rid, pick);
        }
        penBusy.delete(rid); penGone.add(rid);
        const d = sec.querySelector('.jag-req[data-req="' + rid + '"]'); if (d) d.remove(); sec._h = "";
        if (!sec.querySelector(".jag-req")) sec.innerHTML = '<div class="status">Nothing waiting.</div>';
        return JAG.fillPending(el);   // read the roster again, so a second request from the same athlete sees this one
      } catch (x) { penBusy.delete(rid); off(false); alert(x.message); }
    };
  };
  // The Coach page still shows forgot-password requests at its top.
  JAG.fillResets = async el => { if (!el || !JAG.me || JAG.me.athlete) return; return fillResets(await LIB, el); };

  /* ===================== any coach: forgot-password requests (on the Coach page) ===================== */
  async function fillResets(J, el) {
    const old = el.querySelector("#jag-resets"); if (old) old.remove();
    const { data: rq } = await J.sb.from("profile_private").select("profile_id, reset_asked").not("reset_asked", "is", null).order("reset_asked", { ascending: false });
    if (!rq || !rq.length || !document.body.contains(el)) return;
    const { data: ps } = await J.sb.from("profiles").select("id, first_name, last_name, username, grade").in("id", rq.map(r => r.profile_id));
    const byId = {}; (ps || []).forEach(p => { byId[p.id] = p; });
    const rows = rq.filter(r => byId[r.profile_id]); if (!rows.length) return;
    const sec = document.createElement("section"); sec.className = "card"; sec.id = "jag-resets";
    sec.innerHTML = "<h3>Forgot password</h3>" + rows.map(r => { const p = byId[r.profile_id], t = new Date(r.reset_asked);
      return '<div class="jag-rs" style="padding:10px 0;border-top:1px solid rgba(127,127,127,.25)"><div><b>' + escH(((p.first_name || "") + " " + (p.last_name || "")).trim()) + '</b></div>' +
        '<div style="font-size:13px;opacity:.75">' + escH([p.username, p.grade ? "Grade " + p.grade : "", t.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" })].filter(Boolean).join(" · ")) + '</div>' +
        '<div style="margin-top:8px"><button class="btn small" type="button" data-rsreset="' + p.id + '">Reset password</button> <button class="btn ghost small" type="button" data-rsdismiss="' + p.id + '">Dismiss</button></div></div>'; }).join("");
    const twin = el.querySelector("#jag-resets"); if (twin) twin.remove();   // two reads at once: keep one card
    el.prepend(sec);
    sec.onclick = async e => {
      const b = e.target.closest("[data-rsreset],[data-rsdismiss]"); if (!b) return;
      const row = b.closest(".jag-rs");
      try {
        if (b.dataset.rsreset) {
          const p = prompt("Temporary password for them (at least 8 characters). They'll pick a new one when they sign in.");
          if (p == null) return;
          if (p.length < 8) { alert("Password needs at least 8 characters."); return; }
          b.disabled = true; await J.resetPassword(b.dataset.rsreset, p); alert("Done. Give them the temporary password.");
        } else { b.disabled = true; await J.dismissReset(b.dataset.rsdismiss); }
        row.remove(); if (!sec.querySelector(".jag-rs")) sec.remove();
      } catch (x) { b.disabled = false; alert(x.message); }
    };
  }

  /* ===================== coach: preview the guest page ===================== */
  JAG.viewGuest = async () => {
    if (!JAG.me || JAG.me.athlete || !window.JAGGUEST) return;
    const J = await LIB;
    const { data, error } = await J.sb.rpc("guest_view");
    if (error) throw error;
    window.JAGGUEST.open(data || {}, { preview: true });
  };

  /* ===================== results history (public read, coaches add) ===================== */
  JAG.history = async () => {
    const J = await LIB;
    const { data, error } = await J.sb.rpc("history_view");
    if (error) throw error;
    return data || {};
  };
  JAG.historyAdd = async r => {
    const J = await LIB;
    const { data, error } = await J.sb.rpc("history_add_result", { r });
    if (error) throw error;
    return data;
  };
  JAG.historyDel = async id => {
    const J = await LIB;
    const { error } = await J.sb.rpc("history_delete_result", { rid: id });
    if (error) throw error;
  };

  /* ===================== coaches by name (Testing lists) ===================== */
  JAG.coachNames = async () => {
    if (!JAG.me) return [];
    const J = await LIB;
    const { data, error } = await J.sb.from("profiles").select("id, username, groups").eq("role", "coach").eq("active", true);
    if (error) throw error;
    return (data || []).map(p => ({ id: p.id, n: p.username, groups: p.groups || [] }));
  };

  /* ===================== coaches: emergency contacts and birthdays ===================== */
  JAG.coachCare = async () => {
    if (!JAG.me || JAG.me.athlete) return null;
    const J = await LIB;
    const mid = new Date(); mid.setHours(0, 0, 0, 0);
    const [cl, ps, an] = await Promise.all([
      J.sb.from("clearances").select("student_id, first_name, last_name, profile_id, birthdate, contacts"),
      J.sb.from("profiles").select("id").eq("role", "athlete").eq("active", true),
      J.sb.from("announcements").select("body").gte("created_at", mid.toISOString())
    ]);
    if (cl.error) throw cl.error;
    const act = new Set((ps.data || []).map(p => p.id));
    return { list: (cl.data || []).map(c => ({ sid: c.student_id, f: c.first_name || "", l: c.last_name || "", id: c.profile_id, team: !!c.profile_id && act.has(c.profile_id), b: c.birthdate || "", c: c.contacts || {} })),
             ann: (an.data || []).map(a => a.body) };
  };
  JAG.announceBirthday = async body => {
    const J = await LIB, end = new Date(); end.setHours(24, 0, 0, 0);
    await J.postAnnouncement(body, end.toISOString(), false);
  };

  /* ===================== dual meet points from past seasons (signed-in team only) ===================== */
  JAG.pointsPast = async () => {
    if (!JAG.me) return [];
    const J = await LIB;
    const { data, error } = await J.sb.rpc("points_past");
    if (error) throw error;
    return data || [];
  };

  /* ===================== the athlete profile: own attendance, and one athlete's clearance for coaches ===================== */
  // A signed-in athlete's own roll marks, one row per day. The database function hands back only the caller's own.
  JAG.myRoll = async () => {
    if (!JAG.me || !JAG.me.athlete) return null;
    const J = await LIB;
    const { data, error } = await J.sb.rpc("my_attendance");
    if (error) throw error;
    return data || [];
  };
  // Clearance for one athlete (coaches only, by the database's rule). Same reading as the Dashboard: cleared and not past its end date.
  JAG.clearOf = async id => {
    if (!JAG.me || JAG.me.athlete || !id) return null;
    const J = await LIB;
    const { data, error } = await J.sb.from("clearances").select("cleared, status, expires_on").eq("profile_id", id).limit(1);
    if (error) throw error;
    const c = (data || [])[0]; if (!c) return null;
    const today = new Date().toISOString().slice(0, 10);
    return { ok: !!c.cleared && !(c.expires_on && c.expires_on < today), cl: !!c.cleared, s: c.status || "", x: c.expires_on || "" };
  };

  /* ===================== any coach: the Needs attention card on the Coach page ===================== */
  // Each athlete's clearance (same reading as the Dashboard: cleared and not past its end date) and the accounts waiting on a coach.
  JAG.attention = async () => {
    if (!JAG.me || JAG.me.athlete) return null;
    const J = await LIB;
    const [cl, rq] = await Promise.all([
      J.sb.from("clearances").select("profile_id, cleared, status, expires_on").not("profile_id", "is", null),
      J.sb.from("signup_requests").select("first_name, last_name, created_at").order("created_at")
    ]);
    const today = new Date().toISOString().slice(0, 10), clear = {};
    (cl.data || []).forEach(c => { clear[c.profile_id] = { ok: !!c.cleared && !(c.expires_on && c.expires_on < today), cl: !!c.cleared, s: c.status || "", x: c.expires_on || "" }; });
    return { clear: cl.error ? null : clear, pending: rq.error ? null : (rq.data || []).map(r => ({ n: ((r.first_name || "") + " " + (r.last_name || "")).trim(), at: r.created_at || "" })) };
  };

  /* ===================== head coach: dashboard data ===================== */
  JAG.headData = async () => {
    if (!JAG.me || !JAG.me.isHead) return null;
    const J = await LIB;
    const { data: ps, error } = await J.sb.from("profiles").select("id, username, first_name, last_name, role, is_head_coach, groups, user_id, extra").eq("active", true);
    if (error) throw error;
    const rows = ps || [];
    const { data: cl, error: ce } = await J.sb.from("clearances").select("profile_id, cleared, status, expires_on");
    const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), linked = {};
    let unlinked = 0;
    (ce ? [] : cl || []).forEach(c => { if (!c.profile_id) { unlinked++; return; }
      const ok = !!c.cleared && !(c.expires_on && c.expires_on < today);
      linked[c.profile_id] = { ok, e: ok && (/expiring/i.test(c.status || "") || (!!c.expires_on && c.expires_on <= soon)), s: c.status || "", x: c.expires_on || "" }; });
    return {
      clear: { loaded: !ce, total: (cl || []).length, unlinked,
        athletes: rows.filter(p => p.role === "athlete").map(p => ({ id: p.id, n: ((p.first_name || "") + " " + (p.last_name || "")).trim() || p.username, c: linked[p.id] || null })) },
      noAccount: rows.filter(p => p.role === "athlete" && !p.user_id).map(p => ({ id: p.id, n: ((p.first_name || "") + " " + (p.last_name || "")).trim() || p.username })),
      coaches: rows.filter(p => p.role === "coach").map(p => ({ id: p.id, u: p.username, head: !!p.is_head_coach, setUp: !!p.user_id, groups: p.groups || [], main: (p.extra && p.extra.main) || "" }))
    };
  };
  JAG.setCoachGroups = async (id, groups, main) => {
    const J = await LIB;
    const { error } = await J.sb.rpc("set_coach_groups", { p: id, g: groups, main: main || "" });
    if (error) throw error;
  };

  /* ===================== hand the tools to the app ===================== */
  window.claude = window.claude || {};
  window.claude.use = name => signedIn.then(t => t[name] || null);
})();
