// Jaguars Track Hub : data layer
// Every screen in the app talks to Supabase through these functions only,
// so the screens never need to know how the back end works.
//
//   import * as J from "./jaguars-data.js";
//   await J.signIn("Coach Kevin", "my password");   // first and last name, or the old username

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_PUBLIC_KEY, LOGIN_DOMAIN } from "./jaguars-config.js";

export const sb = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

const TZ = "America/Los_Angeles";
const slug = (u) => (u || "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
const loginEmail = (username) => `${slug(username)}@${LOGIN_DOMAIN}`;

function must({ data, error }) {
  if (error) throw new Error(error.message || String(error));
  return data;
}

/** Today's date in Jurupa Valley as YYYY-MM-DD */
export function todayLA() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

/** Monday of the week holding a YYYY-MM-DD date (weeks run Sunday to Saturday) */
export function mondayOf(isoDate) {
  const d = new Date(isoDate + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - d.getUTCDay() + 1); // Sunday goes with the Monday after it
  return d.toISOString().slice(0, 10);
}

// =====================================================================
// Sign-in
// =====================================================================
let me = null;

/** Sign in with first and last name + password. The team server finds the login behind
 *  the name (an old username works too) and hands back the session. */
export async function signIn(name, password) {
  const res = await sb.functions.invoke("accounts", { body: { action: "signin", name, password } });
  if (res.error) throw new Error(await errorText(res));
  const s = res.data || {};
  if (!s.access_token || !s.refresh_token) throw new Error("That didn't work. Try again.");
  must(await sb.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token }));
  return loadMe();
}

export async function signOut() {
  me = null;
  await sb.auth.signOut();
}

/** First time: name + setup code from a coach, then pick a password */
export async function setUpAccount(username, code, password) {
  const res = await sb.functions.invoke("accounts", {
    body: { action: "claim", username, code, password },
  });
  if (res.error) throw new Error(await errorText(res));
  return signIn(username, password);
}

export async function changeMyPassword(newPassword) {
  must(await sb.auth.updateUser({ password: newPassword }));
  if (await mustChangePassword()) {
    const res = await sb.functions.invoke("accounts", { body: { action: "password_changed" } });
    if (res.error) throw new Error(await errorText(res));
    await sb.auth.refreshSession();
  }
}

/** Ask for an account; it waits for a coach to approve it */
export async function signUp(f) {
  const res = await sb.functions.invoke("accounts", {
    body: { action: "signup", first: f.first, last: f.last, password: f.password,
            grade: f.grade, student_id: f.studentId, gender: f.gender },
  });
  if (res.error) throw new Error(await errorText(res));
}

/** "pending" when the signed-in login is still waiting on a coach */
export async function mySignupStatus() {
  const { data } = await sb.rpc("my_signup_status");
  return data || null;
}

/** True after a coach reset the password, until a new one is picked */
export async function mustChangePassword() {
  const { data } = await sb.auth.getUser();
  return !!data?.user?.app_metadata?.must_change_password;
}

/** Coach: accounts waiting for approval */
export async function signupRequests() {
  return must(await sb.from("signup_requests").select("*").order("created_at"));
}
/** Coach: approve (profileId = roster athlete to link, or null for a new athlete) */
export async function approveSignup(requestId, profileId = null) {
  const res = await sb.functions.invoke("accounts", { body: { action: "approve", request_id: requestId, profile_id: profileId || "" } });
  if (res.error) throw new Error(await errorText(res));
}
export async function denySignup(requestId) {
  const res = await sb.functions.invoke("accounts", { body: { action: "deny", request_id: requestId } });
  if (res.error) throw new Error(await errorText(res));
}

/** The signed-in person's profile (null if signed out) */
export async function loadMe() {
  const { data: s } = await sb.auth.getSession();
  if (!s?.session) return (me = null);
  me = must(await sb.from("profiles").select("*").eq("user_id", s.session.user.id).maybeSingle());
  return me;
}
export const currentUser = () => me;
export const isCoach = () => me?.role === "coach";

export function onSignInChange(cb) {
  return sb.auth.onAuthStateChange(async () => cb(await loadMe()));
}

async function errorText(res) {
  try {
    const j = await res.error.context.json();
    return j.error || res.error.message;
  } catch {
    return res.error.message;
  }
}

// =====================================================================
// Roster
// =====================================================================
export async function roster({ includeInactive = false } = {}) {
  let q = sb.from("profiles").select("*").order("last_name").order("first_name");
  if (!includeInactive) q = q.eq("active", true);
  return must(await q);
}

/** Coach: add a person. Returns { id, setupCode } */
export async function addPerson({ username, first, last, role = "athlete", groups = [], grade = null, gender = null, studentId = null }) {
  const id = must(await sb.rpc("add_person", {
    p_username: username, p_first: first, p_last: last, p_role: role,
    p_groups: groups, p_grade: grade, p_gender: gender, p_student_id: studentId,
  }));
  const priv = must(await sb.from("profile_private").select("setup_code").eq("profile_id", id).single());
  return { id, setupCode: priv.setup_code };
}

/** Coach: change roster fields (first_name, groups, sprint_level, lead_coach_id, active ...) */
export async function updatePerson(id, fields) {
  return must(await sb.from("profiles").update(fields).eq("id", id).select().single());
}

/** Coach: setup codes, student IDs and notes */
export async function coachDetails() {
  return must(await sb.from("profile_private").select("*"));
}

export async function newSetupCode(id) {
  return must(await sb.rpc("new_setup_code", { p: id }));
}

/** Coach: give someone a temporary password */
export async function resetPassword(id, tempPassword) {
  const res = await sb.functions.invoke("accounts", { body: { action: "reset", profile_id: id, password: tempPassword } });
  if (res.error) throw new Error(await errorText(res));
}

/** Anyone: ask a coach for a new password, by username or student ID */
export async function forgotPassword(who) {
  const res = await sb.functions.invoke("accounts", { body: { action: "forgot", who } });
  if (res.error) throw new Error(await errorText(res));
}

/** Coach: clear a forgot-password request without resetting */
export async function dismissReset(id) {
  const res = await sb.functions.invoke("accounts", { body: { action: "reset_dismiss", profile_id: id } });
  if (res.error) throw new Error(await errorText(res));
}

/** Coach: drop someone (removes login, keeps their marks and history) */
export async function removeLogin(id) {
  const res = await sb.functions.invoke("accounts", { body: { action: "remove", profile_id: id } });
  if (res.error) throw new Error(await errorText(res));
}

// =====================================================================
// Weekly plans (one or two weeks at a time)
// =====================================================================
export async function weekPlans(weekStart) {
  return must(await sb.from("weekly_plans").select("*").eq("week_start", weekStart));
}

export async function savePlan(group, weekStart, days) {
  return must(await sb.from("weekly_plans")
    .upsert({ group_name: group, week_start: weekStart, days, updated_by: me?.id, updated_at: new Date().toISOString() })
    .select().single());
}

// =====================================================================
// Schedule and sign-ups
// =====================================================================
export async function events(fromDate, toDate) {
  let q = sb.from("events").select("*").order("on_date").order("start_time");
  if (fromDate) q = q.gte("on_date", fromDate);
  if (toDate) q = q.lte("on_date", toDate);
  return must(await q);
}

/** Coach: add or edit a meet / holiday / key date */
export async function saveEvent(ev) {
  return must(await sb.from("events").upsert(ev).select().single());
}

export async function deleteEvent(id) {
  must(await sb.from("events").delete().eq("id", id));
}

/** Today's practice (made automatically on weekdays). Null on weekends / no-practice days. */
export async function todaysPractice() {
  const id = must(await sb.rpc("ensure_practice", { d: todayLA() }));
  if (!id) return null;
  return must(await sb.from("events").select("*").eq("id", id).single());
}

export async function responses(eventId) {
  return must(await sb.from("event_responses").select("*, profiles(first_name, last_name, groups)").eq("event_id", eventId));
}

/** answer: going | late | cant (practices, duals) or available | unavailable (invitationals) */
export async function answer(eventId, answer, reason = null) {
  return must(await sb.from("event_responses")
    .upsert({ event_id: eventId, profile_id: me.id, answer, reason, updated_at: new Date().toISOString() })
    .select().single());
}

/** Coach: clear one answer, or all answers for an event */
export async function clearAnswers(eventId, profileId = null) {
  let q = sb.from("event_responses").delete().eq("event_id", eventId);
  if (profileId) q = q.eq("profile_id", profileId);
  must(await q);
}

// =====================================================================
// Attendance (coaches only)
// =====================================================================
export async function attendance(date) {
  return must(await sb.from("attendance").select("*").eq("practice_date", date));
}

export async function markAttendance(date, profileId, status, note = null) {
  return must(await sb.from("attendance")
    .upsert({ practice_date: date, profile_id: profileId, status, note, marked_by: me?.id, updated_at: new Date().toISOString() }));
}

export async function attendanceFor(profileId) {
  return must(await sb.from("attendance").select("*").eq("profile_id", profileId).order("practice_date", { ascending: false }));
}

// =====================================================================
// Marks, points, records
// =====================================================================
/** Approved marks for the team, plus your own pending ones (coaches see all) */
export async function marks(profileId = null) {
  let q = sb.from("marks").select("*").order("mark_date", { ascending: false });
  if (profileId) q = q.eq("profile_id", profileId);
  return must(await q);
}

/** Athlete: send a time/mark for coach approval */
export async function submitMark({ event, mark, value = null, date, meet = null, timing = "FAT", note = null }) {
  return must(await sb.from("marks").insert({
    profile_id: me.id, event_name: event, mark, mark_value: value, mark_date: date,
    meet_name: meet, timing, note, status: "pending",
  }).select().single());
}

/** Coach: enter a mark that's approved right away */
export async function enterMark({ profileId, event, mark, value = null, date, meet = null, timing = "FAT", season = null }) {
  return must(await sb.from("marks").insert({
    profile_id: profileId, event_name: event, mark, mark_value: value, mark_date: date,
    meet_name: meet, timing, season, status: "approved", reviewed_by: me?.id, reviewed_at: new Date().toISOString(),
  }).select().single());
}

/** Coach: approve or reject a submitted mark (optionally fixing it) */
export async function reviewMark(id, status, fix = {}) {
  return must(await sb.from("marks")
    .update({ ...fix, status, reviewed_by: me?.id, reviewed_at: new Date().toISOString() })
    .eq("id", id).select().single());
}

export async function pendingMarks() {
  return must(await sb.from("marks").select("*, profiles(first_name, last_name)").eq("status", "pending").order("created_at"));
}

export async function points(season) {
  return must(await sb.from("meet_points").select("*").eq("season", season));
}

export async function addPoints(rows) {
  return must(await sb.from("meet_points").insert(rows).select());
}

export async function records() {
  return must(await sb.from("school_records").select("*").order("event_name").order("rank"));
}

export async function replaceRecords(rows) {
  must(await sb.from("school_records").delete().gte("id", 0));
  return must(await sb.from("school_records").insert(rows).select());
}

// =====================================================================
// Chat
// =====================================================================
export async function teamRoom() {
  return must(await sb.from("chat_rooms").select("*").eq("kind", "team").single());
}

/** Rooms you can see (coaches see every room, including every DM) */
export async function rooms() {
  return must(await sb.from("chat_rooms").select("*, chat_members(profile_id, muted, last_read_at)").order("created_at"));
}

export async function messages(roomId, { before = null, limit = 50 } = {}) {
  let q = sb.from("messages").select("*").eq("room_id", roomId).order("created_at", { ascending: false }).limit(limit);
  if (before) q = q.lt("created_at", before);
  return must(await q).reverse();
}

/** Send text and/or one photo (File from an <input type=file>) */
export async function sendMessage(roomId, body, photoFile = null, onProgress = null, replyTo = null) {
  let media_path = null, media_type = null;
  if (photoFile && photoFile.type.startsWith("video/")) {
    ({ media_path, media_type } = await putVideo(roomId, photoFile, onProgress));
  } else if (photoFile) {
    if (!photoFile.type.startsWith("image/")) throw new Error("That file can't be sent.");
    if (photoFile.size > 25 * 1024 * 1024) throw new Error("That photo is over 25 MB.");
    // full-size photos go straight to Cloudflare R2 too
    const up = await videoCall({ action: "photo_upload", room: roomId, type: photoFile.type, size: photoFile.size });
    await putBlob(up.url, photoFile, up.contentType, onProgress ? (n) => onProgress(n / photoFile.size) : null, "Photo");
    media_path = up.key;
    media_type = up.contentType;
  }
  try {
    return must(await sb.from("messages")
      .insert({ room_id: roomId, sender_id: me.id, body: body?.trim() || null, media_path, media_type, ...(replyTo ? { reply_to: replyTo } : {}) })
      .select().single());
  } catch (e) {
    if (media_type && media_type.startsWith("video/")) videoCall({ action: "cancel", key: media_path }).catch(() => {});
    throw e;
  }
}

// Video clips go straight to Cloudflare R2 with a one-time link from the "video" function
async function videoCall(body) {
  const { data, error } = await sb.functions.invoke("video", { body });
  if (error) {
    let msg = "";
    try { msg = (await error.context.json()).error; } catch (e) {}
    throw new Error(msg || "Video didn't go through. Try again.");
  }
  return data;
}
// One PUT to a signed R2 link; onLoaded gets the bytes sent so far
function putBlob(url, blob, type, onLoaded, what = "Video") {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    if (type) x.setRequestHeader("Content-Type", type);
    x.upload.onprogress = (e) => { if (onLoaded && e.lengthComputable) onLoaded(e.loaded); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(new Error(`${what} didn't go through. Try again.`)));
    x.onerror = () => rej(new Error(`${what} didn't go through. Check your connection and try again.`));
    x.send(blob);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Big clips go up in parts, 3 at a time; a part that fails is tried again
async function putParts(up, file, onProgress) {
  const n = up.urls.length, size = up.partSize, sent = new Array(n).fill(0);
  const tell = () => { if (onProgress) onProgress(sent.reduce((a, b) => a + b, 0) / file.size); };
  let next = 0;
  const one = async (i) => {
    const part = file.slice(i * size, Math.min(file.size, (i + 1) * size));
    for (let t = 0; ; t++) {
      try { await putBlob(up.urls[i], part, null, (b) => { sent[i] = b; tell(); }); sent[i] = part.size; tell(); return; }
      catch (e) { sent[i] = 0; tell(); if (t >= 4) throw e; await wait(2000 * (t + 1)); }
    }
  };
  const worker = async () => { while (next < n) await one(next++); };
  await Promise.all([worker(), worker(), worker()]);
  for (let t = 0; ; t++) {
    try { await videoCall({ action: "complete", key: up.key, uploadId: up.uploadId, parts: n }); return; }
    catch (e) { if (t >= 2) throw e; await wait(2000); }
  }
}
async function putVideo(roomId, file, onProgress) {
  const type = (file.type || "video/mp4").split(";")[0];
  const up = await videoCall({ action: "upload", room: roomId, type, size: file.size });
  try {
    if (up.uploadId) await putParts(up, file, onProgress);
    else await putBlob(up.url, file, up.contentType, onProgress ? (b) => onProgress(b / file.size) : null);
  } catch (e) {
    videoCall({ action: "cancel", key: up.key, uploadId: up.uploadId }).catch(() => {});
    throw e;
  }
  return { media_path: up.key, media_type: up.contentType };
}
/** Short-lived links to watch clips (null for one that's gone or not yours to see) */
export async function videoUrls(keys) {
  if (!keys.length) return {};
  return (await videoCall({ action: "view", keys })).urls || {};
}

/** Short-lived links to show chat photos: path -> url (null if it can't be shown) */
export async function photoUrls(paths) {
  const out = {};
  const r2 = paths.filter((p) => p.startsWith("p/")), old = paths.filter((p) => !p.startsWith("p/"));
  for (let i = 0; i < r2.length; i += 40) Object.assign(out, (await videoCall({ action: "view", keys: r2.slice(i, i + 40) })).urls || {});
  // photos sent before the move to Cloudflare, until they're copied over
  if (old.length) {
    const d = must(await sb.storage.from("chat-photos").createSignedUrls(old, 60 * 60));
    for (const x of d || []) if (x.path) out[x.path] = x.signedUrl || null;
  }
  return out;
}

/** Hide your message (a copy stays for coaches) */
/** Messages by id (for replies that quote one not loaded yet) */
export async function messagesById(ids) {
  if (!ids.length) return [];
  return must(await sb.from("messages").select("*").in("id", ids));
}

/** Reactions on these messages: [{ message_id, profile_id, emoji }] */
export async function reactions(messageIds) {
  const out = [];
  for (let i = 0; i < messageIds.length; i += 100) {
    const part = messageIds.slice(i, i + 100);
    out.push(...must(await sb.from("message_reactions").select("message_id, profile_id, emoji").in("message_id", part)));
  }
  return out;
}
export async function react(messageId, emoji) {
  const { error } = await sb.from("message_reactions").insert({ message_id: messageId, profile_id: me.id, emoji });
  if (error && error.code !== "23505") throw error;
}
export async function unreact(messageId, emoji) {
  must(await sb.from("message_reactions").delete().eq("message_id", messageId).eq("profile_id", me.id).eq("emoji", emoji));
}

export async function deleteMessage(id) {
  must(await sb.rpc("delete_message", { msg: id }));
}

export async function startDM(profileId) {
  return must(await sb.rpc("start_dm", { other: profileId }));
}

/** Coach: make a group chat */
export async function createGroup(name, memberIds) {
  return must(await sb.rpc("create_group_chat", { group_name: name, member_ids: memberIds }));
}

/** Coach: add or remove people from a group */
export async function addToGroup(roomId, profileIds) {
  must(await sb.from("chat_members").upsert(profileIds.map((p) => ({ room_id: roomId, profile_id: p })), { ignoreDuplicates: true }));
}
export async function removeFromGroup(roomId, profileId) {
  must(await sb.from("chat_members").delete().eq("room_id", roomId).eq("profile_id", profileId));
}

export async function setMuted(roomId, muted) {
  must(await sb.from("chat_members").update({ muted }).eq("room_id", roomId).eq("profile_id", me.id));
}

export async function markRead(roomId) {
  must(await sb.from("chat_members").update({ last_read_at: new Date().toISOString() }).eq("room_id", roomId).eq("profile_id", me.id));
}

/** Head coach: wipe chat older than a date */
export async function clearChatHistory(beforeIso) {
  return must(await sb.rpc("clear_chat_history", { before: beforeIso }));
}

/** Live: new messages in a room. Returns a function that stops listening. */
export function onMessages(roomId, cb) {
  const ch = sb.channel("room-" + roomId)
    .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `room_id=eq.${roomId}` },
      (p) => cb(p.eventType, p.new, p.old))
    .subscribe();
  return () => sb.removeChannel(ch);
}

// =====================================================================
// Announcements
// =====================================================================
/** Announcements still up, newest first (the Chat tab shows the top 2) */
export async function announcements() {
  const now = new Date().toISOString();
  return must(await sb.from("announcements").select("*")
    .or(`ends_at.is.null,ends_at.gt.${now}`).order("created_at", { ascending: false }));
}

export async function announcementHistory() {
  return must(await sb.from("announcements").select("*").order("created_at", { ascending: false }));
}

/** Coach: post one. endsAt = ISO date/time, or null to leave it up (pinned) */
export async function postAnnouncement(body, endsAt = null, isPublic = false) {
  return must(await sb.from("announcements").insert({ body, ends_at: endsAt, posted_by: me?.id, is_public: !!isPublic }).select().single());
}

export async function takeDownAnnouncement(id) {
  must(await sb.from("announcements").update({ ends_at: new Date().toISOString() }).eq("id", id));
}

export function onAnnouncements(cb) {
  const ch = sb.channel("announcements")
    .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, cb)
    .subscribe();
  return () => sb.removeChannel(ch);
}

// =====================================================================
// Live refresh for sign-ups, plans and schedule
// =====================================================================
export function onTeamChanges(cb) {
  const ch = sb.channel("team")
    .on("postgres_changes", { event: "*", schema: "public", table: "event_responses" }, (p) => cb("responses", p))
    .on("postgres_changes", { event: "*", schema: "public", table: "events" }, (p) => cb("events", p))
    .on("postgres_changes", { event: "*", schema: "public", table: "weekly_plans" }, (p) => cb("plans", p))
    .subscribe();
  return () => sb.removeChannel(ch);
}

// =====================================================================
// Notification settings
// =====================================================================
export async function myNotificationSettings() {
  return must(await sb.from("notification_settings").select("*").eq("profile_id", me.id).maybeSingle())
    || { profile_id: me.id, push_enabled: true, announcements: true };
}

export async function saveNotificationSettings(s) {
  return must(await sb.from("notification_settings")
    .upsert({ ...s, profile_id: me.id, updated_at: new Date().toISOString() }).select().single());
}
