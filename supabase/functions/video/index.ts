// Jaguars Track Hub : "video" Edge Function (team video clips on Cloudflare R2)
//   upload - checks you can post in the chat and the daily limit, then gives a
//            one-time link to put one clip straight into R2
//   cancel - gives back today's count when an upload didn't finish
//   view   - gives short links to watch clips in chats you can read
// Clips are private: every link is signed and runs out. R2 deletes clips
// after 3 weeks by itself (set by .github/workflows/setup-video.yml).
// Deployed by .github/workflows/deploy-accounts-function.yml (Verify JWT off;
// it checks the signed-in user itself).

import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1.0.20";

const URL_ = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ACCOUNT = Deno.env.get("R2_ACCOUNT_ID") ?? "";
const BUCKET = Deno.env.get("R2_BUCKET") ?? "jaguars-video";
const KEY_ID = Deno.env.get("R2_ACCESS_KEY_ID") ?? "";
const KEY_SECRET = Deno.env.get("R2_SECRET_ACCESS_KEY") ?? "";

const ATHLETE_PER_DAY = 5;
const MAX_BYTES = 60 * 1024 * 1024;   // a shrunk 1-minute clip is ~12 MB
const KEEP_DAYS = 21;
const TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => allStrings(x, out));
  return out;
}
function keys() {
  const found: string[] = [];
  for (const name of ["SUPABASE_SECRET_KEYS", "SUPABASE_PUBLISHABLE_KEYS"]) {
    const raw = Deno.env.get(name);
    if (raw) { try { allStrings(JSON.parse(raw), found); } catch { found.push(raw); } }
  }
  const admin = found.find((k) => k.startsWith("sb_secret_")) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const pub = found.find((k) => k.startsWith("sb_publishable_")) ?? ANON;
  return { admin, pub };
}
// deno-lint-ignore no-explicit-any
let adminClient: any = null;
function admin() {
  if (!adminClient) {
    const { admin: k } = keys();
    if (!URL_ || !k) throw new Error("the function can't find its admin key");
    adminClient = createClient(URL_, k, { auth: { autoRefreshToken: false, persistSession: false } });
  }
  return adminClient;
}
// The caller's own view of the database, so the usual sign-in rules apply
function asUser(jwt: string) {
  const { pub } = keys();
  return createClient(URL_, pub, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

let r2: AwsClient | null = null;
function signer() {
  if (!r2) r2 = new AwsClient({ accessKeyId: KEY_ID, secretAccessKey: KEY_SECRET, service: "s3", region: "auto" });
  return r2;
}
const objectUrl = (key: string) =>
  `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function signed(method: "PUT" | "GET" | "DELETE", key: string, seconds: number, contentType?: string) {
  const u = new URL(objectUrl(key));
  u.searchParams.set("X-Amz-Expires", String(seconds));
  const headers: Record<string, string> = {};
  if (contentType) headers["Content-Type"] = contentType;
  const req = await signer().sign(u.toString(), { method, headers, aws: { signQuery: true } });
  return req.url;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const isUuid = (s: unknown) => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const isKey = (s: unknown) => typeof s === "string" && /^v\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|webm|mov)$/i.test(s);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  let input: any = {};
  try { input = await req.json(); } catch { /* empty body */ }

  if (input.action === "status") {
    return reply(200, { ready: !!(ACCOUNT && KEY_ID && KEY_SECRET), bucket: BUCKET });
  }
  if (!ACCOUNT || !KEY_ID || !KEY_SECRET) return reply(503, { error: "Video isn't switched on yet." });

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return reply(401, { error: "Please sign in again." });
  const user = asUser(jwt);

  try {
    const { data: me, error: meErr } = await user.rpc("my_profile_id");
    if (meErr || !me) return reply(401, { error: "Please sign in again." });
    const db = admin();

    if (input.action === "upload") {
      const room = input.room, type = String(input.type || ""), size = Number(input.size);
      if (!isUuid(room)) return reply(400, { error: "missing chat" });
      const ext = TYPES[type];
      if (!ext) return reply(400, { error: "That video type can't be sent." });
      if (!Number.isFinite(size) || size <= 0) return reply(400, { error: "missing size" });
      if (size > MAX_BYTES) return reply(413, { error: "That video is too big to send." });
      const { data: ok } = await user.rpc("can_post_room", { r: room });
      if (!ok) return reply(403, { error: "You can't post in this chat." });
      const { data: prof } = await db.from("profiles").select("role").eq("id", me).maybeSingle();
      if (prof?.role !== "coach") {
        const { data: n } = await db.rpc("videos_today", { p: me });
        if ((n ?? 0) >= ATHLETE_PER_DAY) return reply(429, { error: `That's ${ATHLETE_PER_DAY} videos today. You can send more tomorrow.` });
      }
      const key = `v/${room}/${crypto.randomUUID()}.${ext}`;
      const { error: insErr } = await db.from("videos").insert({ key, room_id: room, uploader: me, size_bytes: size, content_type: type });
      if (insErr) throw insErr;
      // tidy rows for clips R2 has already deleted
      await db.from("videos").delete().lt("created_at", new Date(Date.now() - (KEEP_DAYS + 9) * 864e5).toISOString());
      return reply(200, { key, url: await signed("PUT", key, 900, type), contentType: type });
    }

    if (input.action === "cancel") {
      if (!isKey(input.key)) return reply(400, { error: "missing video" });
      const { data: v } = await db.from("videos").select("key, uploader").eq("key", input.key).maybeSingle();
      if (v && v.uploader === me) {
        await db.from("videos").delete().eq("key", v.key);
        try { await fetch(await signed("DELETE", v.key, 60), { method: "DELETE" }); } catch { /* R2 clears it anyway */ }
      }
      return reply(200, { ok: true });
    }

    if (input.action === "view") {
      const list: string[] = (Array.isArray(input.keys) ? input.keys : [input.key]).filter(isKey).slice(0, 40);
      if (!list.length) return reply(400, { error: "missing video" });
      const { data: rows } = await db.from("videos").select("key, room_id, created_at").in("key", list);
      const out: Record<string, string | null> = {};
      const canRead: Record<string, boolean> = {};
      for (const k of list) out[k] = null;
      for (const v of rows || []) {
        if (Date.now() - new Date(v.created_at).getTime() > KEEP_DAYS * 864e5) continue;
        if (!(v.room_id in canRead)) {
          const { data: ok } = await user.rpc("can_read_room", { r: v.room_id });
          canRead[v.room_id] = !!ok;
        }
        if (canRead[v.room_id]) out[v.key] = await signed("GET", v.key, 3 * 3600);
      }
      return reply(200, { urls: out });
    }

    return reply(400, { error: "unknown action" });
  } catch (e) {
    console.log("video error", String((e as Error)?.message ?? e).slice(0, 300));
    return reply(500, { error: "Video didn't go through. Try again." });
  }
});
