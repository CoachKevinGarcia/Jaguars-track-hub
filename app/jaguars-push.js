// Jaguars Track Hub : phone notifications
// Signs this phone up (or off) for notifications and saves the person's
// notification settings. The sender is the "push" Edge Function.

import * as J from "./jaguars-data.js";

const sb = J.sb;

export const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
// iPhones only allow notifications once the app is on the Home Screen
export const needsHomeScreen = () => isIOS() && !standalone();
export const blocked = () => supported() && Notification.permission === "denied";

let regP = null;
export function register() {
  if (!("serviceWorker" in navigator)) return Promise.resolve(null);
  if (!regP) regP = navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => null);
  return regP;
}

// A tap on a notification while the app is open moves to that chat
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    const u = e.data && e.data.jagOpen;
    if (!u) return;
    const i = u.indexOf("#");
    if (i >= 0) location.hash = u.slice(i + 1);
  });
}

function keyBytes(b64) {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function publicKey() {
  const { data, error } = await sb.functions.invoke("push", { body: { action: "key" } });
  if (error || !data || !data.key) throw new Error("Notifications aren't ready yet. Try again in a minute.");
  return data.key;
}

export async function phoneIsOn() {
  if (!supported() || Notification.permission !== "granted") return false;
  const reg = await register();
  const sub = reg && (await reg.pushManager.getSubscription());
  return !!sub;
}

export async function turnOnPhone() {
  if (!supported()) throw new Error("This browser can't show notifications.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked for this app in your phone's settings." : "Notifications weren't allowed.");
  const reg = await register();
  if (!reg) throw new Error("This browser can't show notifications.");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await publicKey()) });
  const j = sub.toJSON();
  const { error } = await sb.rpc("save_push_subscription", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}

export async function turnOffPhone() {
  const reg = await register();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) return;
  await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe();
}

// Keeps the saved sign-up current after sign-in (the phone's details can change)
export async function refresh() {
  try {
    if (!(await phoneIsOn())) return;
    const sub = await (await register()).pushManager.getSubscription();
    const j = sub.toJSON();
    await sb.rpc("save_push_subscription", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  } catch (e) { /* not important enough to show */ }
}

export async function settings() {
  const { data } = await sb.from("notification_settings").select("push_enabled, announcements").maybeSingle();
  return { messages: data ? data.push_enabled !== false : true, announcements: data ? data.announcements !== false : true };
}
export async function saveSettings(s) {
  const me = J.currentUser();
  const { error } = await sb.from("notification_settings").upsert(
    { profile_id: me.id, push_enabled: !!s.messages, announcements: !!s.announcements, updated_at: new Date().toISOString() },
    { onConflict: "profile_id" });
  if (error) throw error;
}

export async function mutedRooms() {
  const { data } = await sb.from("chat_mutes").select("room_id");
  return new Set((data || []).map((r) => r.room_id));
}
export async function setMuted(roomId, on) {
  const me = J.currentUser();
  const q = on
    ? sb.from("chat_mutes").upsert({ room_id: roomId, profile_id: me.id }, { onConflict: "room_id,profile_id", ignoreDuplicates: true })
    : sb.from("chat_mutes").delete().eq("room_id", roomId).eq("profile_id", me.id);
  const { error } = await q;
  if (error) throw error;
}

register();
