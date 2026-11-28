// Jaguars Track Hub : "accounts" Edge Function
// Handles the three things a phone can't do safely on its own:
//   claim   - a kid (or coach) uses their username + setup code to set their own password
//   reset   - any coach sets a temporary password for someone who forgot theirs
//   remove  - any coach removes someone's login (dropped athlete); roster history stays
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
let adminClient: ReturnType<typeof createClient> | null = null;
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

async function callerIsCoach(req: Request): Promise<boolean> {
  const admin = getAdmin();
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return false;
  const { data: p } = await admin
    .from("profiles")
    .select("role, active")
    .eq("user_id", data.user.id)
    .maybeSingle();
  return !!p && p.active && p.role === "coach";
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

  // ---- claim: set your own password with your setup code ----
  if (body.action === "claim") {
    const username = (body.username || "").trim();
    const code = (body.code || "").trim().toUpperCase();
    const password = body.password || "";
    if (!username || !code) return reply(400, { error: "Enter your username and setup code." });
    if (password.length < 8) return reply(400, { error: "Password needs at least 8 characters." });

    const { data: people, error: findErr } = await admin
      .from("profiles")
      .select("id, username, user_id, active, profile_private(setup_code)")
      .eq("active", true);
    if (findErr) {
      console.error("claim lookup failed", findErr);
      return reply(500, { error: "Server setup problem: " + findErr.message });
    }
    const person = (people || []).find((p) => slug(p.username) === slug(username));
    const priv = Array.isArray(person?.profile_private) ? person?.profile_private[0] : person?.profile_private;
    const saved = priv?.setup_code?.toUpperCase();
    if (!person || !saved || saved !== code) {
      return reply(400, { error: "That username and setup code don't match." });
    }
    if (person.user_id) {
      return reply(400, { error: "This account is already set up. Ask a coach to reset your password." });
    }

    const { data: made, error } = await admin.auth.admin.createUser({
      email: loginEmail(person.username),
      password,
      email_confirm: true,
      user_metadata: { username: person.username },
    });
    if (error || !made?.user) return reply(400, { error: error?.message || "Couldn't make the account." });

    const { error: linkErr } = await admin.from("profiles").update({ user_id: made.user.id }).eq("id", person.id);
    if (linkErr) {
      await admin.auth.admin.deleteUser(made.user.id);
      return reply(500, { error: "Server setup problem: " + linkErr.message });
    }
    await admin.from("profile_private").update({ setup_code: null }).eq("profile_id", person.id);
    return reply(200, { ok: true });
  }

  // ---- everything below is coaches only ----
  if (!(await callerIsCoach(req))) return reply(403, { error: "Coaches only." });

  const { data: person } = await admin
    .from("profiles")
    .select("id, user_id")
    .eq("id", body.profile_id || "")
    .maybeSingle();
  if (!person) return reply(404, { error: "Couldn't find that person." });

  if (body.action === "reset") {
    const password = body.password || "";
    if (password.length < 8) return reply(400, { error: "Password needs at least 8 characters." });
    if (!person.user_id) return reply(400, { error: "They haven't set up yet. Give them their setup code." });
    const { error } = await admin.auth.admin.updateUserById(person.user_id, { password });
    if (error) return reply(400, { error: error.message });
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
