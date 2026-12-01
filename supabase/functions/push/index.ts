// Jaguars Track Hub : "push" Edge Function (phone notifications)
//   key           - gives the app the public key it needs to sign a phone up (public)
//   message       - called by the database when a chat message is saved
//   announcement  - called by the database when a coach posts an announcement
//   signup        - called by the database when someone asks for an account (tells the coaches)
// "message", "announcement" and "signup" only run with the secret the database sends.
// Deployed by .github/workflows/deploy-accounts-function.yml (Verify JWT off).

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const APP_URL = "https://coachkevingarcia.github.io/Jaguars-track-hub/";
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const HOOK_SECRET = Deno.env.get("PUSH_HOOK_SECRET") ?? "";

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
// deno-lint-ignore no-explicit-any
let adminClient: any = null;
function admin() {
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
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function sameText(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

type Person = { id: string; username: string | null; first_name: string | null; last_name: string | null; role: string };

function shortName(p: Person | undefined, all: Person[]) {
  if (!p) return "Someone";
  if (p.role === "coach") return p.username || "Coach";
  const first = p.first_name || p.username || "Someone";
  const twin = all.some((q) => q.id !== p.id && q.role !== "coach" && (q.first_name || "").toLowerCase() === first.toLowerCase());
  return twin && p.last_name ? `${first} ${p.last_name[0]}.` : first;
}

const clip = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

// Everyone who should hear about something, minus anyone who turned it off
async function sendTo(ids: string[], payload: Record<string, unknown>, kind: "messages" | "announcements" | "signups", roomId?: string) {
  const db = admin();
  if (!ids.length) return { people: 0, phones: 0, sent: 0, removed: 0 };
  const { data: settings } = await db.from("notification_settings").select("profile_id, push_enabled, announcements").in("profile_id", ids);
  const off = new Set((settings || [])
    .filter((s: any) => s.push_enabled === false || (kind === "announcements" && s.announcements === false))
    .map((s: any) => s.profile_id));
  if (roomId) {
    const { data: mutes } = await db.from("chat_mutes").select("profile_id").eq("room_id", roomId).in("profile_id", ids);
    (mutes || []).forEach((m: any) => off.add(m.profile_id));
    const { data: old } = await db.from("chat_members").select("profile_id").eq("room_id", roomId).eq("muted", true).in("profile_id", ids);
    (old || []).forEach((m: any) => off.add(m.profile_id));
  }
  const who = ids.filter((id) => !off.has(id));
  if (!who.length) return { people: 0, phones: 0, sent: 0, removed: 0 };
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("profile_id", who);
  const body = JSON.stringify(payload);
  let sent = 0;
  const gone: number[] = [];
  await Promise.all((subs || []).map(async (s: any) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 86400, urgency: "high" });
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.id);
      else console.log("push failed", e?.statusCode ?? "", String(e?.body ?? e?.message ?? e).slice(0, 200));
    }
  }));
  if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
  return { people: who.length, phones: (subs || []).length, sent, removed: gone.length };
}

async function onMessage(id: number) {
  const db = admin();
  const { data: m } = await db.from("messages").select("id, room_id, sender_id, body, media_path, media_type").eq("id", id).maybeSingle();
  if (!m) return { skipped: "no such message" };
  const { data: room } = await db.from("chat_rooms").select("id, kind, name").eq("id", m.room_id).maybeSingle();
  if (!room) return { skipped: "no such chat" };
  const { data: people } = await db.from("profiles").select("id, username, first_name, last_name, role").eq("active", true);
  const all = (people || []) as Person[];
  let ids: string[];
  if (room.kind === "team") ids = all.map((p) => p.id);
  else {
    const { data: mem } = await db.from("chat_members").select("profile_id").eq("room_id", room.id);
    const active = new Set(all.map((p) => p.id));
    ids = (mem || []).map((x: any) => x.profile_id).filter((x: string) => active.has(x));
  }
  ids = ids.filter((x) => x !== m.sender_id);
  const from = shortName(all.find((p) => p.id === m.sender_id), all);
  const what = m.body ? clip(String(m.body)) : (String(m.media_type || "").startsWith("video/") ? "Sent a video" : "Sent a photo");
  const title = room.kind === "team" ? "Team" : room.kind === "group" ? (room.name || "Group") : from;
  const text = room.kind === "dm" ? what : `${from}: ${what}`;
  return sendTo(ids, { title, body: text, url: `${APP_URL}#chat-${room.id}`, tag: `chat-${room.id}` }, "messages", room.id);
}

async function onAnnouncement(id: number) {
  const db = admin();
  const { data: a } = await db.from("announcements").select("id, body, posted_by").eq("id", id).maybeSingle();
  if (!a) return { skipped: "no such announcement" };
  const { data: people } = await db.from("profiles").select("id").eq("active", true);
  const ids = (people || []).map((p: any) => p.id).filter((x: string) => x !== a.posted_by);
  return sendTo(ids, { title: "Announcement", body: clip(String(a.body), 180), url: `${APP_URL}#chat`, tag: `ann-${a.id}` }, "announcements");
}

async function onSignup(id: string, dry = false) {
  const db = admin();
  const { data: r } = await db.from("signup_requests").select("id, first_name, last_name").eq("id", id).maybeSingle();
  if (!r) return { skipped: "no such request" };
  const { data: coaches } = await db.from("profiles").select("id").eq("role", "coach").eq("active", true).not("user_id", "is", null);
  const ids = (coaches || []).map((c: any) => c.id);
  const name = clip(`${r.first_name} ${r.last_name}`.trim(), 80);
  if (dry) return { coaches: ids.length, title: "Pending account", body: name };
  return sendTo(ids, { title: "Pending account", body: name, url: `${APP_URL}#coach`, tag: `signup-${r.id}` }, "signups");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  let input: any = {};
  try { input = await req.json(); } catch { /* empty body */ }

  if (input.action === "key") {
    if (!VAPID_PUBLIC) return reply(503, { error: "notifications aren't set up yet" });
    return reply(200, { key: VAPID_PUBLIC });
  }

  if (input.action === "message" || input.action === "announcement" || input.action === "signup") {
    if (!HOOK_SECRET || !sameText(req.headers.get("x-hook-secret") || "", HOOK_SECRET)) return reply(401, { error: "not allowed" });
    if (!VAPID_PUBLIC || !VAPID_PRIVATE) return reply(503, { error: "notifications aren't set up yet" });
    try {
      webpush.setVapidDetails(APP_URL, VAPID_PUBLIC, VAPID_PRIVATE);
      if (input.action === "signup") {
        if (!/^[0-9a-f-]{36}$/i.test(String(input.id || ""))) return reply(400, { error: "missing id" });
        return reply(200, await onSignup(String(input.id), input.dry === true));
      }
      const id = Number(input.id);
      if (!Number.isFinite(id)) return reply(400, { error: "missing id" });
      const out = input.action === "message" ? await onMessage(id) : await onAnnouncement(id);
      return reply(200, out);
    } catch (e) {
      console.log("push error", String((e as Error)?.message ?? e).slice(0, 300));
      return reply(500, { error: "couldn't send" });
    }
  }

  return reply(400, { error: "unknown action" });
});
