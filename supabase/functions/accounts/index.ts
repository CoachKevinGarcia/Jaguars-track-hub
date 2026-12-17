// Jaguars Track Hub : "accounts" Edge Function
// Handles the things a phone can't do safely on its own:
//   signin   - sign in with first and last name + password (the app's sign-in screen).
//              The login name behind each account stays hidden; the old username still works here too.
//   claim    - a kid (or coach) uses their name + setup code to set their own password
//   signup   - anyone asks for an account; the login waits until a coach approves it
//   approve  - any coach approves a request: links it to a roster athlete or adds a new one
//   deny     - any coach turns a request down (its login is deleted)
//   reset    - any coach sets a temporary password; they pick a new one at next sign-in
//   password_changed - the signed-in person picked their new password after a reset
//   forgot   - anyone: "forgot my password" by name or student ID; coaches see the request
//   reset_dismiss - any coach clears a forgot-password request without resetting
//   remove   - any coach turns off an athlete's login (dropped athlete); roster history stays.
//              Removing a coach, or resetting the head coach's password, is head coach only.
//
// Deploy: Supabase > Edge Functions > Deploy a new function > Via Editor,
// name it  accounts , paste this file, Deploy. Then turn OFF "Verify JWT"
// for this function (it checks coach sign-in itself).

import { createClient } from "npm:@supabase/supabase-js@2";

// Must match LOGIN_DOMAIN in app/jaguars-config.js
const LOGIN_DOMAIN = "jvhs-track.app";

const URL = Deno.env.get("SUPABASE_URL") ?? "";

// Supabase gives this function its admin key automatically. Newer projects
// provide SUPABASE_SECRET_KEYS (JSON, shape varies); older ones
// SUPABASE_SERVICE_ROLE_KEY. Look through whatever is there for a usable key.
function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => allStrings(x, out));
  return out;
}
function adminKey(): string {
  const found: string[] = [];
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try { allStrings(JSON.parse(raw), found); } catch { found.push(raw); }
  }
  const secret = found.find((k) => k.startsWith("sb_secret_"));
  if (secret) return secret;
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (legacy) return legacy;
  return found.find((k) => k.startsWith("eyJ")) ?? "";
}

// Made on first use, so a setup problem shows as a readable error instead of a crash
// deno-lint-ignore no-explicit-any
let adminClient: any = null;
function getAdmin() {
  if (!adminClient) {
    const key = adminKey();
    if (!URL || !key) throw new Error("the function can't find its admin key");
    adminClient = createClient(URL, key, { auth: { autoRefreshToken: false, persistSession: false } });
  }
  return adminClient;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const slug = (u: string) =>
  (u || "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");

const loginEmail = (username: string) => `${slug(username)}@${LOGIN_DOMAIN}`;

// A typed name boiled down so capitals, spaces, hyphens, apostrophes and accents don't matter
// ("De La Cruz-Peña" and "delacruz pena" give the same key)
const nameKey = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const fullKey = (p: { first_name?: string | null; last_name?: string | null }) =>
  nameKey((p.first_name || "") + " " + (p.last_name || ""));
// deno-lint-ignore no-explicit-any
const privOf = (p: any) => (Array.isArray(p?.profile_private) ? p.profile_private[0] : p?.profile_private) || {};

// Wrong passwords for one typed name: this many inside the window, then a short wait
const TRY_LIMIT = 8, TRY_WINDOW_MS = 10 * 60_000, TRY_LOCK_MS = 5 * 60_000;
const TOO_MANY = "Too many tries. Wait a few minutes and try again.";

// Checks a password against one hidden login. Returns the session, "wrong", or "busy".
async function passwordGrant(email: string, password: string, apikey: string) {
  const call = (key: string) => fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  let r = await call(apikey);
  // the app's own key should work; if the gateway turns it away, use the function's key
  if ((r.status === 401 || r.status === 403) && apikey !== adminKey()) r = await call(adminKey());
  if (r.status === 429) return "busy";
  if (!r.ok) {
    if (r.status !== 400) console.error("password check answered", r.status, await r.text().catch(() => ""));
    return "wrong";
  }
  const j = await r.json().catch(() => null);
  return j?.access_token && j?.refresh_token ? { access_token: j.access_token, refresh_token: j.refresh_token } : "wrong";
}

async function caller(req: Request) {
  const admin = getAdmin();
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

async function callerCoach(req: Request): Promise<{ head: boolean } | null> {
  const admin = getAdmin();
  const user = await caller(req);
  if (!user) return null;
  const { data: p } = await admin
    .from("profiles")
    .select("role, active, is_head_coach")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!p || !p.active || p.role !== "coach") return null;
  return { head: !!p.is_head_coach };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    return await handle(req);
  } catch (e) {
    console.error("accounts failed", e);
    return reply(500, { error: "Server setup problem: " + ((e as Error)?.message || String(e)) });
  }
});

async function handle(req: Request): Promise<Response> {
  const admin = getAdmin();
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  let body: Record<string, string>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "Bad request" });
  }

  // ---- signin: first and last name + password ----
  // Finds every login that goes with the typed name (roster name, old username, or an
  // account still waiting for a coach) and lets the password pick the right one.
  if (body.action === "signin") {
    const name = String(body.name ?? "").trim().slice(0, 120);
    const password = String(body.password ?? "");
    const key = nameKey(name);
    if (!key || !password) return reply(400, { error: "Enter your name and password." });
    const NO = "That name and password don't match.";
    const [{ data: ps, error: pErr }, { data: rs }] = await Promise.all([
      admin.from("profiles").select("user_id, username, first_name, last_name, profile_private(student_id)").not("user_id", "is", null),
      admin.from("signup_requests").select("user_id, username, first_name, last_name, student_id"),
    ]);
    if (pErr) {
      console.error("signin lookup failed", pErr);
      return reply(500, { error: "Server setup problem: " + pErr.message });
    }
    // deno-lint-ignore no-explicit-any
    // deno-lint-ignore no-explicit-any
    const named = (p: any) => p.user_id && (fullKey(p) === key || nameKey(p.username) === key);
    const sid = (v: unknown) => String(v ?? "").trim().toLowerCase();
    // approved accounts first, then accounts still waiting for a coach
    const cands: { id: string; sid: string }[] = [];
    // deno-lint-ignore no-explicit-any
    for (const p of (ps || []).filter(named) as any[]) if (!cands.some((c) => c.id === p.user_id)) cands.push({ id: p.user_id, sid: sid(privOf(p).student_id) });
    // deno-lint-ignore no-explicit-any
    for (const r of (rs || []).filter(named) as any[]) if (!cands.some((c) => c.id === r.user_id)) cands.push({ id: r.user_id, sid: sid(r.student_id) });
    if (!cands.length) return reply(400, { error: NO });

    const now = Date.now();
    const { data: tr } = await admin.from("signin_tries").select("fails, first_at, locked_until").eq("name_key", key).maybeSingle();
    if (tr?.locked_until && Date.parse(tr.locked_until) > now) return reply(429, { error: TOO_MANY });

    const apikey = req.headers.get("apikey") || adminKey();
    const good: { sid: string; access_token: string; refresh_token: string }[] = [];
    for (const c of cands.slice(0, 6)) {
      const { data: u } = await admin.auth.admin.getUserById(c.id);
      const email = u?.user?.email;
      if (!email) continue;
      const got = await passwordGrant(email, password, apikey);
      if (got === "busy") return reply(429, { error: TOO_MANY });
      if (got !== "wrong") good.push({ sid: c.sid, ...got });
    }
    // Same name and same password on more than one account. With one student ID on all of them it is
    // one kid who signed up twice: use the first (approved before waiting). Otherwise never guess.
    if (good.length > 1 && !(good[0].sid && good.every((g) => g.sid === good[0].sid))) {
      return reply(409, { error: "Two accounts share this name and password. Ask a coach to reset yours." });
    }
    if (good.length) {
      if (tr) await admin.from("signin_tries").delete().eq("name_key", key);
      return reply(200, { ok: true, access_token: good[0].access_token, refresh_token: good[0].refresh_token });
    }

    const fresh = !tr || now - Date.parse(tr.first_at) > TRY_WINDOW_MS;
    const fails = fresh ? 1 : (tr.fails || 0) + 1;
    const locked = fails >= TRY_LIMIT;
    await admin.from("signin_tries").upsert({
      name_key: key,
      fails: locked ? 0 : fails,
      first_at: fresh || locked ? new Date(now).toISOString() : tr.first_at,
      locked_until: locked ? new Date(now + TRY_LOCK_MS).toISOString() : null,
    }, { onConflict: "name_key" });
    return reply(locked ? 429 : 400, { error: locked ? TOO_MANY : NO });
  }

  // ---- claim: set your own password with your setup code ----
  if (body.action === "claim") {
    const username = (body.username || "").trim();
    const code = (body.code || "").trim().toUpperCase();
    const password = body.password || "";
    if (!username || !code) return reply(400, { error: "Enter your name and setup code." });
    if (password.length < 8) return reply(400, { error: "Password needs at least 8 characters." });

    const { data: people, error: findErr } = await admin
      .from("profiles")
      .select("id, username, first_name, last_name, user_id, active, profile_private(setup_code)")
      .eq("active", true);
    if (findErr) {
      console.error("claim lookup failed", findErr);
      return reply(500, { error: "Server setup problem: " + findErr.message });
    }
    // the box takes a first and last name (the username still works); the code picks between same names
    const key = nameKey(username);
    // deno-lint-ignore no-explicit-any
    const named = (people || []).filter((p: any) => slug(p.username) === slug(username) || (key && (fullKey(p) === key || nameKey(p.username) === key)));
    // deno-lint-ignore no-explicit-any
    const person: any = named.find((p: any) => (privOf(p).setup_code || "").toUpperCase() === code) || (named.length === 1 ? named[0] : null);
    const saved = (privOf(person).setup_code || "").toUpperCase();
    if (!person || !saved || saved !== code) {
      return reply(400, { error: "That name and setup code don't match." });
    }
    if (person.user_id) {
      return reply(400, { error: "This account is already set up. Ask a coach to reset your password." });
    }

    // the hidden login address comes from the username; if that address is in use, add a number
    let made, error;
    for (let n = 1; n <= 12; n++) {
      ({ data: made, error } = await admin.auth.admin.createUser({
        email: loginEmail(n === 1 ? person.username : person.username + " " + n),
        password,
        email_confirm: true,
        user_metadata: { username: person.username },
      }));
      if (!error || !/already|registered|exists/i.test(error.message || "")) break;
    }
    if (error || !made?.user) return reply(400, { error: error?.message || "Couldn't make the account." });

    const { error: linkErr } = await admin.from("profiles").update({ user_id: made.user.id }).eq("id", person.id);
    if (linkErr) {
      await admin.auth.admin.deleteUser(made.user.id);
      return reply(500, { error: "Server setup problem: " + linkErr.message });
    }
    await admin.from("profile_private").update({ setup_code: null }).eq("profile_id", person.id);
    return reply(200, { ok: true });
  }

  // ---- signup: ask for an account (anyone) ----
  if (body.action === "signup") {
    const t = (v: unknown, n = 80) => String(v ?? "").trim().slice(0, n);
    const first = t(body.first), last = t(body.last);
    // older copies of the app still send a username and an email; the current one sends neither
    let username = t(body.username, 40);
    const email = t(body.email, 120).toLowerCase(), studentId = t(body.student_id, 20);
    const password = String(body.password || "");
    const grade = Number(body.grade), gender = t(body.gender, 1).toUpperCase();
    if (!first || !last) return reply(400, { error: "Enter your first and last name." });
    if (password.length < 8) return reply(400, { error: "Password needs at least 8 characters." });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "Enter a working email." });
    if (!slug(username) && !nameKey(first + " " + last)) return reply(400, { error: "Enter your first and last name." });
    if (![9, 10, 11, 12].includes(grade)) return reply(400, { error: "Pick your grade." });
    if (!studentId) return reply(400, { error: "Enter your student ID." });
    if (gender !== "M" && gender !== "F") return reply(400, { error: "Pick boys or girls." });

    const { count } = await admin.from("signup_requests").select("id", { count: "exact", head: true });
    if ((count ?? 0) >= 300) return reply(429, { error: "Too many accounts are waiting. Ask a coach." });
    const [{ data: ps }, { data: rs }] = await Promise.all([
      admin.from("profiles").select("username, first_name, last_name, user_id, profile_private(student_id)"),
      admin.from("signup_requests").select("username, first_name, last_name, student_id"),
    ]);
    // deno-lint-ignore no-explicit-any
    const isTaken = (u: string) => [...(ps || []), ...(rs || [])].some((x: any) => slug(x.username) === slug(u));
    if (slug(username)) {
      if (isTaken(username)) return reply(400, { error: "That username is taken. Try another." });
    } else {
      // Same name and same student ID as a login that already exists (or is waiting for a coach):
      // this is the same kid, so point them back to sign-in instead of making a second account.
      const key = nameKey(first + " " + last), sidKey = studentId.toLowerCase();
      const sameKid = (sid: unknown) => { const v = String(sid ?? "").trim().toLowerCase(); return !v || v === sidKey; };
      // deno-lint-ignore no-explicit-any
      const has = (ps || []).some((p: any) => p.user_id && fullKey(p) === key && sameKid(privOf(p).student_id))
        // deno-lint-ignore no-explicit-any
        || (rs || []).some((r: any) => fullKey(r) === key && sameKid(r.student_id));
      if (has) return reply(400, { error: "You already have an account. Sign in, or tap Forgot password." });
      // the hidden login name: their name, with a number added when it is taken
      const base = slug(first + " " + last) ? (first + " " + last).slice(0, 36) : "Athlete";
      username = base;
      for (let n = 2; isTaken(username); n++) username = base + " " + n;
    }
    const typedUsername = !!slug(t(body.username, 40));

    let made, error;
    for (let n = 0; n < 12; n++) {
      ({ data: made, error } = await admin.auth.admin.createUser({
        email: loginEmail(username),
        password,
        email_confirm: true,
        user_metadata: { username },
      }));
      if (typedUsername || !error || !/already|registered|exists/i.test(error.message || "")) break;
      // the hidden address is in use: move to the next free number
      const m = username.match(/^(.*) (\d+)$/);
      let k = m ? Number(m[2]) + 1 : 2;
      const stem = m ? m[1] : username;
      username = stem + " " + k;
      while (isTaken(username)) { k += 1; username = stem + " " + k; }
    }
    if (error || !made?.user) {
      if (/already|registered|exists/i.test(error?.message || "")) return reply(400, { error: "That username is taken. Try another." });
      return reply(400, { error: error?.message || "Couldn't make the account." });
    }
    const { error: insErr } = await admin.from("signup_requests").insert({
      user_id: made.user.id, username, first_name: first, last_name: last,
      email: email || null, grade, student_id: studentId, gender,
    });
    if (insErr) {
      await admin.auth.admin.deleteUser(made.user.id);
      if (/duplicate|unique/i.test(insErr.message)) return reply(400, { error: "That username is taken. Try another." });
      return reply(500, { error: "Server setup problem: " + insErr.message });
    }
    return reply(200, { ok: true });
  }

  // ---- forgot: ask a coach for a new password (anyone, no sign-in) ----
  // Always answers ok, so it never tells anyone whether an account exists.
  if (body.action === "forgot") {
    const who = String(body.who ?? "").trim().slice(0, 60);
    if (!who) return reply(400, { error: "Enter your name or student ID." });
    const { data: people } = await admin
      .from("profiles")
      .select("id, username, first_name, last_name, user_id, active, profile_private(student_id, reset_asked)")
      .eq("active", true)
      .not("user_id", "is", null);
    const low = who.toLowerCase(), key = nameKey(who);
    const priv = privOf;
    // deno-lint-ignore no-explicit-any
    const hits = (people || []).filter((p: any) => slug(p.username) === slug(who) || (key && fullKey(p) === key) || String(priv(p).student_id ?? "").trim().toLowerCase() === low);
    if (hits.length === 1) {
      const p: any = hits[0];
      const last = priv(p).reset_asked ? Date.parse(priv(p).reset_asked) : 0;
      if (!last || Date.now() - last > 60_000) {
        await admin.from("profile_private").upsert({ profile_id: p.id, reset_asked: new Date().toISOString() }, { onConflict: "profile_id" });
      }
    }
    return reply(200, { ok: true });
  }

  // ---- password_changed: clears "pick a new password" after a reset ----
  if (body.action === "password_changed") {
    const user = await caller(req);
    if (!user) return reply(401, { error: "Please sign in again." });
    await admin.auth.admin.updateUserById(user.id, { app_metadata: { must_change_password: false } });
    return reply(200, { ok: true });
  }

  // ---- everything below is coaches only ----
  const coach = await callerCoach(req);
  if (!coach) return reply(403, { error: "Coaches only." });

  if (body.action === "approve" || body.action === "deny") {
    const { data: r } = await admin.from("signup_requests").select("*").eq("id", body.request_id || "").maybeSingle();
    if (!r) return reply(404, { error: "That request is gone. It may already be handled." });

    if (body.action === "deny") {
      await admin.from("signup_requests").delete().eq("id", r.id);
      await admin.auth.admin.deleteUser(r.user_id);
      return reply(200, { ok: true });
    }

    let pid = body.profile_id || "";
    if (pid) {
      const { data: p } = await admin.from("profiles").select("id, role, user_id, username, first_name, last_name, grade, gender").eq("id", pid).maybeSingle();
      if (!p || p.role !== "athlete") return reply(404, { error: "Couldn't find that athlete." });
      if (p.user_id) return reply(400, { error: "That athlete already has a login." });
      // a username the server made from their name ("First Last", "First Last 2") isn't one they picked,
      // so the roster's own username stays; a username they typed still replaces it
      const madeFromName = nameKey(String(r.username || "").replace(/ \d+$/, "")) === nameKey((r.first_name || "") + " " + (r.last_name || ""));
      const { error: upErr } = await admin.from("profiles").update({
        user_id: r.user_id, username: madeFromName && slug(p.username || "") ? p.username : r.username, active: true,
        first_name: p.first_name || r.first_name, last_name: p.last_name || r.last_name,
        grade: r.grade ?? p.grade, gender: r.gender ?? p.gender,
      }).eq("id", pid);
      if (upErr) return reply(400, { error: /duplicate|unique/i.test(upErr.message) ? "That username is taken on the roster." : upErr.message });
    } else {
      const { data: np, error: npErr } = await admin.from("profiles").insert({
        user_id: r.user_id, username: r.username, first_name: r.first_name, last_name: r.last_name,
        role: "athlete", grade: r.grade, gender: r.gender,
      }).select("id").single();
      if (npErr || !np) return reply(400, { error: npErr?.message || "Couldn't add them to the roster." });
      pid = np.id;
    }
    const { data: priv } = await admin.from("profile_private").select("student_id").eq("profile_id", pid).maybeSingle();
    await admin.from("profile_private").upsert({
      profile_id: pid, setup_code: null, ...(r.email ? { email: r.email } : {}),
      student_id: priv?.student_id || r.student_id,
    }, { onConflict: "profile_id" });
    await admin.from("signup_requests").delete().eq("id", r.id);
    return reply(200, { ok: true, profile_id: pid });
  }

  const { data: person } = await admin
    .from("profiles")
    .select("id, user_id, role, is_head_coach")
    .eq("id", body.profile_id || "")
    .maybeSingle();
  if (!person) return reply(404, { error: "Couldn't find that person." });
  // Head coach only: removing a coach, or resetting the head coach's password
  if (!coach.head && body.action === "remove" && person.role === "coach") {
    return reply(403, { error: "Only the head coach can remove coaches." });
  }
  if (!coach.head && body.action === "reset" && person.is_head_coach) {
    return reply(403, { error: "Only the head coach can reset that password." });
  }

  if (body.action === "reset") {
    const password = body.password || "";
    if (password.length < 8) return reply(400, { error: "Password needs at least 8 characters." });
    if (!person.user_id) return reply(400, { error: "They haven't set up yet. Give them their setup code." });
    const { error } = await admin.auth.admin.updateUserById(person.user_id, { password, app_metadata: { must_change_password: true } });
    if (error) return reply(400, { error: error.message });
    await admin.from("profile_private").update({ reset_asked: null }).eq("profile_id", person.id);
    return reply(200, { ok: true });
  }

  if (body.action === "reset_dismiss") {
    await admin.from("profile_private").update({ reset_asked: null }).eq("profile_id", person.id);
    return reply(200, { ok: true });
  }

  if (body.action === "remove") {
    if (person.user_id) {
      const { error } = await admin.auth.admin.deleteUser(person.user_id);
      if (error) return reply(400, { error: error.message });
    }
    await admin.from("profiles").update({ user_id: null, active: false }).eq("id", person.id);
    return reply(200, { ok: true });
  }

  return reply(400, { error: "Unknown action" });
}

// ---- end of file ----
