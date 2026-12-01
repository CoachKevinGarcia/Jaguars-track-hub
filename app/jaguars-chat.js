// Jaguars Track Hub : Chat tab
// Team chat, group chats, direct messages, photos and announcements,
// on the Supabase back end. Loaded as a module after jaguars-db.js.
//
// The app's router calls JagChat.render(hashName) for "chat" and
// "chat-<room id>", and JagChat.hide() for any other screen.

import * as J from "./jaguars-data.js";
import * as P from "./jaguars-push.js";
import * as V from "./jaguars-video.js";

const sb = J.sb;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const GROUPS = ["Sprints", "Distance", "Jumps", "Hurdles", "Relays", "Throws"];

const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l6-5 4 3 3-2 4 3"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  belloff: '<path d="M6 16V11a6 6 0 0 1 9.2-5.1M18 11v5l1.5 2H8"/><path d="M10 20.5a2 2 0 0 0 4 0"/><path d="M4 4l16 16"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
  reply: '<path d="M10 8L5 12l5 4"/><path d="M5 12h9a5 5 0 0 1 5 5v1"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};
// Reactions (long-press a message)
const EMO = [["like", "\u{1F44D}"], ["heart", "\u2764\uFE0F"], ["laugh", "\u{1F602}"], ["sad", "\u{1F622}"], ["wow", "\u{1F62E}"], ["dislike", "\u{1F44E}"]];
const EMOJI = Object.fromEntries(EMO);
const svg = (k, size = 22, sw = 2.2) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

// ---------------------------------------------------------------------
// State
// ---------------------------------------------------------------------
const C = {
  me: null,            // { id, role, ... } from the data layer
  people: {},          // profile id -> person
  list: [],            // rows from chat_list()
  ann: [],             // announcements still up
  loaded: false,
  room: null,          // open room id
  msgs: [],            // messages in the open room, oldest first
  more: false,         // older messages to load
  loadingOlder: false,
  photo: null,         // File picked for the next message
  video: null,         // clip picked for the next message (see jaguars-video.js)
  vurls: {},           // video key -> { url, at }
  urls: {},            // photo path -> signed url
  urlsAt: {},          // photo path -> when the link was made
  sending: false,
  muted: new Set(),    // chats you muted
  rx: {},              // message id -> [{ p: profile id, e: reaction }]
  refs: {},            // message id -> quoted message not in this page (false = can't be seen)
  reply: null,         // message being answered by the next send
  seen: {},            // message id -> how many have seen it (coaches only)
};
let started = null, listTimer = 0, readTimer = 0, channel = null, seenTimer = 0, seenTick = 0;

const isCoach = () => C.me?.role === "coach";
const unreadTotal = () => C.list.reduce((n, r) => n + (r.unread || 0), 0);

// ---------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------
function nameOf(id) {
  if (C.me && id === C.me.id) return "You";
  const p = C.people[id];
  if (!p) return "Former member";
  if (p.role === "coach") return p.username;
  const first = p.first_name || p.username;
  const twin = Object.values(C.people).some((q) => q.id !== p.id && q.role !== "coach" && (q.first_name || "").toLowerCase() === first.toLowerCase());
  return twin && p.last_name ? `${first} ${p.last_name[0]}.` : first;
}
function personName(id) { const n = nameOf(id); return n === "You" ? C.people[id]?.username || "You" : n; }
const short = (n) => n.replace(/^Coach\s+/i, "");
function initials(text) {
  const w = String(text || "").replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!w.length) return "?";
  return w.length === 1 ? w[0][0].toUpperCase() : (w[0][0] + w[w.length - 1][0]).toUpperCase();
}
function roomTitle(r) {
  if (r.kind === "team") return "Team";
  if (r.kind === "group") return r.name || "Group";
  const others = (r.members || []).filter((m) => m !== C.me.id);
  if (r.is_member) return others.length ? personName(others[0]) : "You";
  return (r.members || []).map(personName).join(" + ");
}
function roomBadge(r) {
  if (r.kind === "team") return "JV";
  if (r.kind === "group") return initials(r.name);
  const others = (r.members || []).filter((m) => m !== C.me.id);
  return initials(short(personName(others[0] || r.members?.[0])))[0] || "?";
}
function groupsOf(id) {
  const p = C.people[id];
  if (!p) return "";
  if (p.role === "coach") return "";
  return (p.groups || []).map((g) => g.charAt(0).toUpperCase() + g.slice(1)).join(", ");
}
function roomSub(r) {
  if (r.kind === "team") return `${Object.keys(C.people).length} people`;
  if (r.kind === "group") return `${(r.members || []).length} people`;
  if (!r.is_member) return "";
  const other = (r.members || []).find((m) => m !== C.me.id);
  return other ? groupsOf(other) : "";
}

// ---------------------------------------------------------------------
// Dates: day first, then the time
// ---------------------------------------------------------------------
const dayKey = (d) => d.toLocaleDateString("en-CA");
const fmtTime = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const fmtDay = (d) => d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
function fmtWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso), now = new Date();
  if (dayKey(d) === dayKey(now)) return fmtTime(d);
  const days = (new Date(dayKey(now)) - new Date(dayKey(d))) / 864e5;
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// ---------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------
async function loadPeople() {
  const { data, error } = await sb.from("profiles")
    .select("id, username, first_name, last_name, role, groups, is_head_coach")
    .eq("active", true);
  if (error) throw error;
  C.people = Object.fromEntries((data || []).map((p) => [p.id, p]));
}
async function loadList() {
  const { data, error } = await sb.rpc("chat_list");
  if (error) throw error;
  C.list = data || [];
  C.loaded = true;
}
async function loadAnn() {
  try { C.ann = await J.announcements(); } catch (e) { C.ann = []; }
}
function refreshSoon(ms = 250) {
  clearTimeout(listTimer);
  listTimer = setTimeout(async () => {
    try { await loadList(); } catch (e) { /* keep the old list */ }
    paintList(); nav();
  }, ms);
}
function nav() { try { window.JAGHUB && window.JAGHUB.renderNav(); } catch (e) {} }

function start() {
  if (started) return started;
  started = (async () => {
    if (window.JAG) await window.JAG.ready;
    C.me = J.currentUser();
    if (!C.me) return;
    await Promise.all([loadPeople(), loadList(), loadAnn(), P.mutedRooms().then((m) => { C.muted = m; }).catch(() => {})]);
    listen();
    P.refresh();
    nav();
  })().catch((e) => { console.error("chat failed to start", e); started = null; });
  return started;
}

function listen() {
  if (channel) return;
  channel = sb.channel("jag-chat")
    .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (p) => onMessage(p))
    .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, (p) => onReaction(p))
    .on("postgres_changes", { event: "*", schema: "public", table: "chat_rooms" }, () => refreshSoon())
    .on("postgres_changes", { event: "*", schema: "public", table: "chat_members" }, () => refreshSoon())
    .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, async () => { await loadAnn(); paintList(); })
    .subscribe();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { refreshSoon(0); if (C.room) { markReadSoon(); seenSoon(); } }
  });
}

function onMessage(p) {
  const row = p.new && p.new.id ? p.new : null;
  if (row && C.room && row.room_id === C.room) {
    const i = C.msgs.findIndex((m) => m.id === row.id);
    if (p.eventType === "DELETE") { if (i >= 0) C.msgs.splice(i, 1); }
    else if (row.deleted_at && !isCoach()) { if (i >= 0) C.msgs.splice(i, 1); delete C.rx[row.id]; }
    else if (i >= 0) C.msgs[i] = row;
    else C.msgs.push(row);
    paintMsgs(i < 0 && p.eventType === "INSERT");
    markReadSoon();
  }
  refreshSoon();
}

function onReaction(p) {
  const r = p.eventType === "DELETE" ? p.old : p.new;
  if (!r || r.message_id == null || !C.msgs.some((m) => m.id === r.message_id)) return;
  const list = (C.rx[r.message_id] || []).filter((x) => !(x.p === r.profile_id && x.e === r.emoji));
  if (p.eventType !== "DELETE") list.push({ p: r.profile_id, e: r.emoji });
  C.rx[r.message_id] = list;
  paintRx(r.message_id);
}

// ---------------------------------------------------------------------
// The Chat tab
// ---------------------------------------------------------------------
function row(r) {
  const title = roomTitle(r);
  let prev = "";
  if (r.last_id) {
    const what = r.last_body || (r.last_has_photo ? (String(r.last_media || "").startsWith("video/") ? "Video" : "Photo") : "");
    const who = r.last_sender === C.me.id ? "You" : nameOf(r.last_sender);
    prev = r.kind === "dm" && r.is_member && who !== "You" ? what : `${who}: ${what}`;
  }
  const round = r.kind === "dm" ? " dm" : "";
  return `<a class="jc-row" href="#chat-${esc(r.id)}">` +
    `<span class="jc-av${round}" aria-hidden="true">${esc(roomBadge(r))}</span>` +
    `<span class="jc-mid"><span class="jc-name">${esc(title)}</span>` +
    `<span class="jc-prev${r.unread ? " new" : ""}">${esc(prev)}</span></span>` +
    `<span class="jc-end"><span class="jc-time">${esc(fmtWhen(r.last_at))}</span>` +
    (r.unread ? `<span class="jc-count">${r.unread > 99 ? "99+" : r.unread}</span>` : "") +
    `</span></a>`;
}
function annLines(a) {
  const [head, ...rest] = String(a.body || "").split("\n");
  return { head: head.trim(), rest: rest.join(" ").trim() };
}
function paintList() {
  const el = $("#v-chat");
  if (!el || el.hidden) return;
  if (!C.me) { el.innerHTML = ""; return; }
  const team = C.list.filter((r) => r.kind === "team");
  const groups = C.list.filter((r) => r.kind === "group");
  const dms = C.list.filter((r) => r.kind === "dm" && (r.is_member || r.last_id));
  const mine = dms.filter((r) => r.is_member), others = dms.filter((r) => !r.is_member);
  const sec = (h, rows) => rows.length ? `<h2 class="jc-sec">${h}</h2><div class="jc-list">${rows.map(row).join("")}</div>` : "";
  const ann = C.ann.slice(0, 2);
  el.innerHTML =
    `<header class="jc-top"><h1>Chat</h1><div class="jc-tb"><button type="button" class="jc-plus ghost" data-jc="notify" aria-label="Notifications">${svg("bell", 22)}</button><button type="button" class="jc-plus" data-jc="new" aria-label="New message">${svg("plus", 24)}</button></div></header>` +
    (ann.length ? `<div class="jc-ann">${ann.map((a) => { const l = annLines(a); return `<div class="jc-flag"><b>${esc(l.head)}</b>${l.rest ? `<span>${esc(l.rest)}</span>` : ""}</div>`; }).join("")}` +
      `<button type="button" class="jc-hist" data-jc="history">History</button></div>` : "") +
    (C.loaded ? "" : `<p class="jc-wait" role="status" aria-label="Loading"></p>`) +
    sec("Team", team) + sec("Groups", groups) + sec("Direct messages", mine.concat(others));
}

// ---------------------------------------------------------------------
// A chat
// ---------------------------------------------------------------------
function roomEl() {
  let el = $("#jc-room");
  if (!el) {
    el = document.createElement("div");
    el.id = "jc-room";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    document.body.appendChild(el);
    fitToKeyboard(el);
  }
  return el;
}
function fitToKeyboard(el) {
  const vv = window.visualViewport;
  if (!vv) return;
  const fit = () => { if (el.hidden) return; el.style.height = vv.height + "px"; el.style.transform = `translateY(${vv.offsetTop}px)`; };
  vv.addEventListener("resize", fit);
  vv.addEventListener("scroll", fit);
}
const curRoom = () => C.list.find((r) => r.id === C.room);
const canPost = (r) => r && (r.kind === "team" || r.is_member);

async function openRoom(id) {
  const el = roomEl();
  if (C.room !== id) { C.room = id; C.msgs = []; C.more = false; C.photo = null; V.drop(C.video); C.video = null; C.rx = {}; C.reply = null; C.seen = {}; closeMenu(); }
  el.hidden = false;
  document.documentElement.classList.add("jc-open");
  if (window.visualViewport) { el.style.height = window.visualViewport.height + "px"; }
  let r = curRoom();
  if (!r) { try { await loadList(); } catch (e) {} r = curRoom(); }
  if (!r) { el.innerHTML = shell(null); return; }
  el.innerHTML = shell(r);
  try {
    const got = await J.messages(id, { limit: 50 });
    if (C.room !== id) return;
    C.msgs = got; C.more = got.length === 50;
    paintMsgs(true);
    markReadSoon(0);
    loadRx(got.map((m) => m.id));
    loadSeen(got.map((m) => m.id));
    clearInterval(seenTick);
    if (isCoach()) seenTick = setInterval(() => { if (document.visibilityState === "visible") seenSoon(0); }, 20000);
  } catch (e) {
    const box = $("#jc-msgs"); if (box) box.innerHTML = `<p class="jc-err">${esc(e.message)}</p>`;
  }
}
function closeRoom() {
  C.room = null; C.msgs = []; C.photo = null; V.drop(C.video); C.video = null; C.rx = {}; C.reply = null; C.seen = {}; closeMenu();
  clearInterval(seenTick); clearTimeout(seenTimer);
  const el = $("#jc-room");
  if (el) { el.hidden = true; el.innerHTML = ""; el.style.transform = ""; }
  document.documentElement.classList.remove("jc-open");
}
function shell(r) {
  if (!r) return `<header class="jc-head"><a class="jc-back" href="#chat" aria-label="Back to Chat">${svg("back", 26, 2.4)}</a><div class="jc-ht"><h1>Chat</h1></div></header><main id="jc-msgs" class="jc-msgs"></main>`;
  const sub = roomSub(r);
  const subEl = sub ? (r.kind === "group" ? `<button type="button" class="jc-sub" data-jc="members">${esc(sub)}</button>` : `<div class="jc-sub">${esc(sub)}</div>`) : "";
  return `<header class="jc-head"><a class="jc-back" href="#chat" aria-label="Back to Chat">${svg("back", 26, 2.4)}</a>` +
    `<div class="jc-ht"><h1>${esc(roomTitle(r))}</h1>${subEl}</div>${muteBtn(r)}</header>` +
    `<main id="jc-msgs" class="jc-msgs" aria-live="polite"></main>` +
    (canPost(r) ?
      `<div id="jc-reply" class="jc-reply" hidden></div><div id="jc-pick" class="jc-pick" hidden></div><p id="jc-err" class="jc-err" role="alert" hidden></p>` +
      `<form id="jc-form" class="jc-form" autocomplete="off">` +
      `<label class="jc-ph" aria-label="Add photo or video">${svg("photo", 22, 2)}<input type="file" id="jc-file" accept="image/*,video/*" hidden></label>` +
      `<input type="text" id="jc-text" aria-label="Message" placeholder="Message" enterkeyhint="send" maxlength="2000">` +
      `<button type="submit" class="jc-send" aria-label="Send">${svg("send", 22)}</button></form>` : "");
}
function muteBtn(r) {
  const on = C.muted.has(r.id);
  return `<button type="button" class="jc-back jc-mute" data-jc="mute" aria-pressed="${on}" aria-label="${on ? "Unmute this chat" : "Mute this chat"}">${svg(on ? "belloff" : "bell", 22, 2)}</button>`;
}
function bubble(m, r) {
  const mine = m.sender_id === C.me.id;
  const showName = !mine && (r.kind !== "dm" || !r.is_member);
  const canDel = !m.deleted_at && (mine || isCoach());
  const quote = m.reply_to ? quoteHtml(m.reply_to) : "";
  const t = new Date(m.created_at);
  const isVid = !!m.media_path && String(m.media_type || "").startsWith("video/");
  const photo = !m.media_path ? "" : isVid ? `<div class="jc-vid" data-key="${esc(m.media_path)}">${vidInner(m.media_path)}</div>`
    : `<button type="button" class="jc-img" data-jc="photo" data-path="${esc(m.media_path)}" aria-label="Photo">${C.urls[m.media_path] ? imgTag(m.media_path) : ""}</button>`;
  return `<div class="jc-b${mine ? " me" : ""}${m.deleted_at ? " gone" : ""}" data-id="${m.id}"${canDel ? ' data-del="1"' : ""}>` +
    (showName ? `<div class="jc-who">${esc(nameOf(m.sender_id))}</div>` : "") + quote +
    photo + (m.body ? `<div class="jc-txt">${esc(m.body)}</div>` : "") +
    `<div class="jc-at">${m.deleted_at ? `<span class="jc-del" role="img" aria-label="Deleted">${svg("trash", 13, 2)}</span>` : ""}${seenHtml(m)}${esc(fmtTime(t))}</div></div>` +
    rxHtml(m);
}
// What a quoted message looks like (inside a reply, and above the box while you write one)
function snippet(m) {
  if (m.body) return esc(m.body);
  if (!m.media_path) return "";
  return String(m.media_type || "").startsWith("video/") ? svg("video", 16, 2) : svg("photo", 16, 2);
}
const findMsg = (id) => C.msgs.find((x) => x.id === id) || C.refs[id];
function quoteHtml(id) {
  const q = findMsg(id);
  if (q === undefined) return `<div class="jc-q"></div>`;
  if (!q) return `<div class="jc-q gone"><span role="img" aria-label="Deleted">${svg("trash", 14, 2)}</span></div>`;
  return `<div class="jc-q${q.deleted_at ? " gone" : ""}"><b>${esc(nameOf(q.sender_id))}</b><span>${snippet(q)}</span></div>`;
}
async function loadRefs() {
  const want = [...new Set(C.msgs.map((m) => m.reply_to).filter((id) => id && findMsg(id) === undefined))];
  if (!want.length) return;
  const id = C.room;
  try {
    const got = await J.messagesById(want);
    for (const w of want) C.refs[w] = got.find((g) => g.id === w) || false;
    if (C.room === id) paintMsgs(false);
  } catch (e) { /* leave the quotes empty */ }
}
// Reaction counts under a message
function rxHtml(m) {
  const list = m.deleted_at ? [] : C.rx[m.id] || [];
  const mine = m.sender_id === C.me.id;
  const chips = EMO.map(([k, e]) => {
    const who = list.filter((x) => x.e === k);
    if (!who.length) return "";
    const me = who.some((x) => x.p === C.me.id);
    return `<button type="button" class="jc-rc${me ? " on" : ""}" data-jc="who" data-id="${m.id}" data-e="${k}" aria-label="${e} ${who.length}">${e}<span>${who.length}</span></button>`;
  }).join("");
  return `<div class="jc-rx${mine ? " me" : ""}" data-for="${m.id}">${chips}</div>`;
}
// Viewed count next to the time (coaches only)
function seenInner(m) {
  const n = C.seen[m.id];
  return n == null || m.deleted_at ? "" : `${svg("eye", 14, 2)}${n}`;
}
function seenHtml(m) {
  if (!isCoach()) return "";
  const n = C.seen[m.id];
  return `<span class="jc-seen" data-seen="${m.id}" role="img"${n == null ? "" : ` aria-label="Viewed ${n}"`}>${seenInner(m)}</span>`;
}
function paintSeen(id) {
  const el = $(`#jc-msgs .jc-seen[data-seen="${id}"]`), m = C.msgs.find((x) => x.id === id);
  if (!el || !m) return;
  el.innerHTML = seenInner(m);
  if (C.seen[id] != null) el.setAttribute("aria-label", `Viewed ${C.seen[id]}`);
}
async function loadSeen(ids) {
  if (!isCoach() || !ids.length) return;
  const room = C.room;
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    try {
      const { data, error } = await sb.rpc("message_view_counts", { ids: part });
      if (error) throw error;
      if (C.room !== room) return;
      for (const r of data || []) { C.seen[r.message_id] = r.viewers; paintSeen(r.message_id); }
    } catch (e) { /* no counts this time */ }
  }
}
function seenSoon(ms = 800) {
  if (!isCoach()) return;
  clearTimeout(seenTimer);
  seenTimer = setTimeout(() => { if (C.room) loadSeen(C.msgs.filter((m) => !m.deleted_at).map((m) => m.id)); }, ms);
}
function paintRx(id) {
  const el = $(`#jc-msgs .jc-rx[data-for="${id}"]`), m = C.msgs.find((x) => x.id === id);
  if (el && m) el.outerHTML = rxHtml(m);
}
async function loadRx(ids) {
  if (!ids.length) return;
  const room = C.room;
  try {
    const got = await J.reactions(ids);
    if (C.room !== room) return;
    for (const id of ids) C.rx[id] = [];
    for (const r of got) (C.rx[r.message_id] = C.rx[r.message_id] || []).push({ p: r.profile_id, e: r.emoji });
    ids.forEach(paintRx);
  } catch (e) { /* no counts this time */ }
}
function paintMsgs(toBottom) {
  const box = $("#jc-msgs"), r = curRoom();
  if (!box || !r) return;
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  let h = "", last = "";
  for (const m of C.msgs) {
    const d = new Date(m.created_at), k = dayKey(d);
    if (k !== last) { h += `<div class="jc-day">${esc(fmtDay(d))}</div>`; last = k; }
    h += bubble(m, r);
  }
  box.innerHTML = h;
  loadPhotos();
  loadVideos();
  loadRefs();
  if (toBottom || nearBottom) box.scrollTop = box.scrollHeight;
}
function imgTag(p) { return `<img src="${esc(C.urls[p])}" alt="" loading="lazy" decoding="async">`; }
async function loadPhotos() {
  // links last 6 hours; get new ones after 5
  const fresh = (p) => C.urls[p] && Date.now() - (C.urlsAt[p] || 0) < 5 * 3600e3;
  const boxes = $$("#jc-msgs .jc-img");
  boxes.forEach((b) => { if (fresh(b.dataset.path) && !b.firstChild) b.innerHTML = imgTag(b.dataset.path); });
  const want = [...new Set(boxes.map((b) => b.dataset.path))].filter((p) => !fresh(p));
  if (!want.length) return;
  try {
    const got = await J.photoUrls(want);
    for (const p of want) if (got[p]) { C.urls[p] = got[p]; C.urlsAt[p] = Date.now(); }
  } catch (e) { /* leave the grey box */ }
  for (const p of want) {
    if (!C.urls[p]) continue;
    $$(`#jc-msgs .jc-img[data-path="${CSS.escape(p)}"]`).forEach((x) => { x.innerHTML = imgTag(p); });
  }
}
function vidInner(key) {
  const v = C.vurls[key];
  if (!v) return "";
  if (!v.url) return `<span class="jc-vgone" role="img" aria-label="Video no longer available">${svg("video", 30, 1.8)}</span>`;
  return `<video controls playsinline preload="metadata" src="${esc(v.url)}#t=0.1"></video>`;
}
async function loadVideos() {
  const fresh = (k) => C.vurls[k] && (!C.vurls[k].url || Date.now() - C.vurls[k].at < 2.5 * 3600e3);
  const boxes = $$("#jc-msgs .jc-vid");
  boxes.forEach((b) => { if (fresh(b.dataset.key) && !b.firstChild) b.innerHTML = vidInner(b.dataset.key); });
  const want = [...new Set(boxes.map((b) => b.dataset.key))].filter((k) => !fresh(k));
  for (let i = 0; i < want.length; i += 40) {
    const part = want.slice(i, i + 40);
    try {
      const got = await J.videoUrls(part);
      for (const k of part) C.vurls[k] = { url: got[k] || null, at: Date.now() };
    } catch (e) { /* leave the grey box */ }
  }
  $$("#jc-msgs .jc-vid").forEach((b) => {
    if (!want.includes(b.dataset.key) || !C.vurls[b.dataset.key]) return;
    const playing = b.querySelector("video");
    if (playing && !playing.paused) return;
    b.innerHTML = vidInner(b.dataset.key);
  });
}
async function loadOlder() {
  if (!C.more || C.loadingOlder || !C.msgs.length) return;
  C.loadingOlder = true;
  const box = $("#jc-msgs"), id = C.room, h0 = box.scrollHeight;
  try {
    const got = await J.messages(id, { before: C.msgs[0].created_at, limit: 50 });
    if (C.room !== id) return;
    C.more = got.length === 50;
    C.msgs = got.concat(C.msgs.filter((m) => !got.some((g) => g.id === m.id)));
    paintMsgs(false);
    box.scrollTop = box.scrollHeight - h0;
    loadRx(got.map((m) => m.id));
    loadSeen(got.map((m) => m.id));
  } catch (e) { /* try again on the next scroll */ }
  finally { C.loadingOlder = false; }
}
function markReadSoon(ms = 600) {
  clearTimeout(readTimer);
  readTimer = setTimeout(async () => {
    if (!C.room || document.visibilityState !== "visible") return;
    try { await sb.rpc("mark_room_read", { r: C.room }); } catch (e) {}
    const r = curRoom(); if (r) r.unread = 0;
    nav();
    seenSoon();
  }, ms);
}

// Photos go up full size. They're redrawn once on the phone so the location
// and other hidden details saved in the file don't go with them.
const MAX_PIXELS = 16000000;    // largest picture an iPhone can redraw (about 16 MP)
const MAX_PHOTO = 25 * 1024 * 1024;
async function shrink(file) {
  if (file.type === "image/gif") return file;   // keep animated GIFs moving
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / (img.width * img.height)));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    if (img.close) img.close();
    const toBlob = (type, q) => new Promise((res) => cv.toBlob(res, type, q));
    let blob = file.type === "image/png" ? await toBlob("image/png") : null;   // screenshots stay sharp
    if (!blob || blob.size > MAX_PHOTO) blob = await toBlob("image/jpeg", 0.92);
    if (!blob) return file;
    return new File([blob], blob.type === "image/png" ? "photo.png" : "photo.jpg", { type: blob.type });
  } catch (e) { return file; }
}
function paintPick() {
  const el = $("#jc-pick");
  if (!el) return;
  if (!C.photo && !C.video) { el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  el.innerHTML = (C.video
    ? `<video src="${esc(C.video.url)}#t=0.1" muted playsinline preload="metadata"></video>`
    : `<img src="${URL.createObjectURL(C.photo)}" alt="">`) +
    `<button type="button" data-jc="unpick" aria-label="${C.video ? "Remove video" : "Remove photo"}">${svg("close", 18)}</button>` +
    `<div class="jc-prog" hidden><i></i></div>`;
}
function progress(f) {
  const bar = $("#jc-pick .jc-prog");
  if (!bar) return;
  bar.hidden = f == null;
  bar.firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, f || 0)) * 100)}%`;
}
function showErr(msg) { const e = $("#jc-err"); if (!e) return; e.textContent = msg || ""; e.hidden = !msg; }

async function send() {
  if (C.sending) return;
  const input = $("#jc-text"), text = input.value.trim();
  if (!text && !C.photo && !C.video) return;
  C.sending = true; showErr("");
  const btn = $(".jc-send"); if (btn) btn.disabled = true;
  const id = C.room, vid = C.video, rep = C.reply;
  try {
    let file = C.photo;
    if (vid) {
      // shrinking fills the first half of the bar, sending the second half
      progress(0);
      if (!vid.out) vid.out = await V.shrink(vid, (f) => progress(f / 2));
      file = vid.out;
    }
    const m = await J.sendMessage(id, text, file, vid ? (f) => progress(0.5 + f / 2) : null, rep ? rep.id : null);
    input.value = ""; C.photo = null;
    if (C.reply === rep) { C.reply = null; paintReply(); }
    if (vid) { V.drop(vid); if (C.video === vid) C.video = null; }
    paintPick();
    if (C.room === id && !C.msgs.some((x) => x.id === m.id)) { C.msgs.push(m); paintMsgs(true); }
    refreshSoon();
  } catch (e) { showErr(e.message); progress(null); }
  finally { C.sending = false; if (btn) btn.disabled = false; input.focus(); }
}

async function del(id) {
  if (!(await askDelete())) return;
  try {
    await J.deleteMessage(id);
    const i = C.msgs.findIndex((m) => m.id === id);
    if (i >= 0) { if (isCoach()) C.msgs[i] = { ...C.msgs[i], deleted_at: new Date().toISOString() }; else C.msgs.splice(i, 1); }
    paintMsgs(false); refreshSoon();
  } catch (e) { alert(e.message); }
}

// ---------------------------------------------------------------------
// Sheets: new message, new group, members, announcements, photo
// ---------------------------------------------------------------------
function sheet(html) {
  closeSheet();
  const el = document.createElement("div");
  el.id = "jc-sheet";
  el.innerHTML = `<div class="jc-scrim" data-jc="close"></div><div class="jc-panel" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(el);
  const f = $(".jc-panel input:not([type=checkbox]), .jc-panel button", el); if (f) f.focus();
  return el;
}
function closeSheet() { const el = $("#jc-sheet"); if (el) el.remove(); }
const sheetHead = (title) => `<div class="jc-sh"><h2>${esc(title)}</h2><button type="button" class="jc-x" data-jc="close" aria-label="Close">${svg("close", 22)}</button></div>`;

function sortedPeople(exclude = []) {
  return Object.values(C.people)
    .filter((p) => p.id !== C.me.id && !exclude.includes(p.id))
    .sort((a, b) => (a.role === b.role ? personName(a.id).localeCompare(personName(b.id)) : a.role === "coach" ? -1 : 1));
}
function personRow(p, mode) {
  const sub = p.role === "coach" ? "" : groupsOf(p.id);
  const inner = `<span class="jc-av dm" aria-hidden="true">${esc(initials(short(personName(p.id)))[0])}</span><span class="jc-mid"><span class="jc-name">${esc(personName(p.id))}</span>${sub ? `<span class="jc-prev">${esc(sub)}</span>` : ""}</span>`;
  if (mode === "check") return `<label class="jc-row jc-pr" data-q="${esc(personName(p.id).toLowerCase())}">${inner}<input type="checkbox" value="${esc(p.id)}" data-role="${esc(p.role)}" data-groups="${esc((p.groups || []).join(",").toLowerCase())}"></label>`;
  return `<button type="button" class="jc-row jc-pr" data-jc="dm" data-id="${esc(p.id)}" data-q="${esc(personName(p.id).toLowerCase())}">${inner}</button>`;
}

async function notifySheet() {
  const box = (id, label, on, dis = false) => `<label class="jc-chk jc-set"><span>${esc(label)}</span><input type="checkbox" id="${id}"${on ? " checked" : ""}${dis ? " disabled" : ""}></label>`;
  sheet(sheetHead("Notifications") + `<div id="jc-nbody"><p class="jc-wait" role="status" aria-label="Loading"></p></div>`);
  let html = "";
  if (P.needsHomeScreen()) html = `<p class="jc-note">On iPhone, add the app to your Home Screen first: tap Share, then Add to Home Screen. Open it from there.</p>`;
  else if (!P.supported()) html = `<p class="jc-note">This browser can't show notifications.</p>`;
  else {
    const [on, s] = await Promise.all([P.phoneIsOn().catch(() => false), P.settings().catch(() => ({ messages: true, announcements: true }))]);
    html = box("jc-n-phone", "This phone", on, P.blocked()) +
      (P.blocked() ? `<p class="jc-note">Notifications are blocked for this app in your phone's settings.</p>` : "") +
      box("jc-n-msg", "Messages", s.messages) + box("jc-n-ann", "Announcements", s.announcements) +
      `<p id="jc-gerr" class="jc-err" role="alert" hidden></p>`;
  }
  const b = $("#jc-nbody"); if (b) b.innerHTML = html;
}

function newMenu() {
  if (!isCoach()) return pickDM();
  sheet(sheetHead("New") +
    `<div class="jc-menu"><button type="button" class="jc-btn" data-jc="pickdm">New message</button>` +
    `<button type="button" class="jc-btn" data-jc="newgroup">New group</button>` +
    `<button type="button" class="jc-btn" data-jc="newann">Announcement</button></div>`);
}
function pickDM() {
  sheet(sheetHead("New message") +
    `<input type="search" class="jc-search" placeholder="Search" aria-label="Search">` +
    `<div class="jc-list jc-scroll">${sortedPeople().map((p) => personRow(p, "tap")).join("")}</div>`);
}
function newGroup() {
  sheet(sheetHead("New group") +
    `<form id="jc-gform" class="jc-gform"><label class="jc-lbl">Name<input type="text" id="jc-gname" required maxlength="60"></label>` +
    `<div class="jc-chips">${["Coaches"].concat(GROUPS).map((g) => `<button type="button" class="jc-chip" data-jc="fill" data-g="${esc(g.toLowerCase())}">${esc(g)}</button>`).join("")}</div>` +
    `<input type="search" class="jc-search" placeholder="Search" aria-label="Search">` +
    `<div class="jc-list jc-scroll">${sortedPeople().map((p) => personRow(p, "check")).join("")}</div>` +
    `<p class="jc-err" id="jc-gerr" role="alert" hidden></p><button type="submit" class="jc-btn">Create</button></form>`);
}
function members() {
  const r = curRoom(); if (!r || r.kind !== "group") return;
  const coach = isCoach();
  sheet(sheetHead(roomTitle(r)) +
    `<div class="jc-list jc-scroll">${(r.members || []).map((id) => {
      const p = C.people[id] || { id, username: "Former member", role: "athlete" };
      return `<div class="jc-row jc-pr"><span class="jc-av dm" aria-hidden="true">${esc(initials(short(personName(id)))[0])}</span><span class="jc-mid"><span class="jc-name">${esc(personName(id))}</span>${p.role === "coach" ? "" : `<span class="jc-prev">${esc(groupsOf(id))}</span>`}</span>` +
        (coach ? `<button type="button" class="jc-x" data-jc="remove" data-id="${esc(id)}" aria-label="Remove ${esc(personName(id))}">${svg("close", 20)}</button>` : "") + `</div>`;
    }).join("")}</div>` +
    (coach ? `<button type="button" class="jc-btn" data-jc="addpeople">Add people</button>` : ""));
}
function addPeople() {
  const r = curRoom(); if (!r) return;
  sheet(sheetHead("Add people") +
    `<form id="jc-aform" class="jc-gform"><div class="jc-chips">${["Coaches"].concat(GROUPS).map((g) => `<button type="button" class="jc-chip" data-jc="fill" data-g="${esc(g.toLowerCase())}">${esc(g)}</button>`).join("")}</div>` +
    `<input type="search" class="jc-search" placeholder="Search" aria-label="Search">` +
    `<div class="jc-list jc-scroll">${sortedPeople(r.members || []).map((p) => personRow(p, "check")).join("")}</div>` +
    `<p class="jc-err" id="jc-gerr" role="alert" hidden></p><button type="submit" class="jc-btn">Add</button></form>`);
}
async function history(withForm) {
  let all = [];
  try { all = await J.announcementHistory(); } catch (e) {}
  const now = Date.now(), coach = isCoach();
  const item = (a) => {
    const l = annLines(a), up = !a.ends_at || new Date(a.ends_at).getTime() > now;
    const when = new Date(a.created_at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    return `<div class="jc-hrow${up ? "" : " old"}"><div class="jc-mid"><b>${esc(l.head)}</b>${l.rest ? `<span>${esc(l.rest)}</span>` : ""}<small>${esc(when)}${a.is_public ? " · Public" : ""}</small></div>` +
      (coach && up ? `<button type="button" class="jc-btn ghost" data-jc="takedown" data-id="${a.id}">Take down</button>` : "") + `</div>`;
  };
  sheet(sheetHead(withForm ? "Announcement" : "History") +
    (withForm ? `<form id="jc-annform" class="jc-gform"><label class="jc-lbl">Announcement<textarea id="jc-anntext" rows="3" required maxlength="500"></textarea></label>` +
      `<div class="jc-two"><label class="jc-lbl">Ends<input type="date" id="jc-annend"></label><label class="jc-chk"><input type="checkbox" id="jc-annpin"> Pinned</label><label class="jc-chk"><input type="checkbox" id="jc-annpub"> Public</label></div>` +
      `<p class="jc-err" id="jc-gerr" role="alert" hidden></p><button type="submit" class="jc-btn">Post</button></form>` : "") +
    `<div class="jc-scroll">${all.map(item).join("")}</div>`);
}
function whoReacted(id, e) {
  const ids = (C.rx[id] || []).filter((x) => x.e === e).map((x) => x.p);
  if (!ids.length) return;
  sheet(sheetHead(EMOJI[e] || "") +
    `<div class="jc-list jc-scroll">${ids.map((p) => `<div class="jc-row jc-pr"><span class="jc-av dm" aria-hidden="true">${esc(initials(short(personName(p)))[0])}</span><span class="jc-mid"><span class="jc-name">${esc(personName(p))}</span></span></div>`).join("")}</div>`);
}
async function whoViewed(id) {
  closeMenu();
  const room = C.room;
  sheet(sheetHead("Viewed") + `<div id="jc-vbody"><p class="jc-wait" role="status" aria-label="Loading"></p></div>`);
  let rows;
  try {
    const { data, error } = await sb.rpc("message_viewers", { msg: id });
    if (error) throw error;
    rows = data || [];
  } catch (e) {
    const b = $("#jc-vbody"); if (b) b.innerHTML = `<p class="jc-err">${esc(e.message)}</p>`;
    return;
  }
  if (C.room === room) { C.seen[id] = rows.length; paintSeen(id); }
  const ids = rows.map((r) => r.profile_id).sort((a, b) => {
    const ca = C.people[a]?.role === "coach", cb = C.people[b]?.role === "coach";
    return ca === cb ? personName(a).localeCompare(personName(b)) : ca ? -1 : 1;
  });
  const h = $("#jc-sheet .jc-sh h2"); if (h) h.textContent = `Viewed (${ids.length})`;
  const b = $("#jc-vbody");
  if (b) b.outerHTML = `<div class="jc-list jc-scroll">${ids.map((p) => `<div class="jc-row jc-pr"><span class="jc-av dm" aria-hidden="true">${esc(initials(short(personName(p)))[0])}</span><span class="jc-mid"><span class="jc-name">${esc(personName(p))}</span>${C.people[p] && C.people[p].role !== "coach" && groupsOf(p) ? `<span class="jc-prev">${esc(groupsOf(p))}</span>` : ""}</span></div>`).join("")}</div>`;
}
function viewPhoto(path) {
  const url = C.urls[path]; if (!url) return;
  const el = sheet(`<button type="button" class="jc-x jc-vx" data-jc="close" aria-label="Close">${svg("close", 26)}</button><img class="jc-full" src="${esc(url)}" alt="">`);
  el.classList.add("jc-viewer");
}
function filterRows(input) {
  const q = input.value.trim().toLowerCase();
  $$(".jc-pr", input.closest(".jc-panel")).forEach((r) => { r.hidden = !!q && !r.dataset.q.includes(q); });
}
function fillChip(btn) {
  const g = btn.dataset.g, panel = btn.closest(".jc-panel");
  const boxes = $$('input[type=checkbox][value]', panel).filter((b) => g === "coaches" ? b.dataset.role === "coach" : b.dataset.groups.split(",").includes(g));
  const on = !boxes.every((b) => b.checked);
  boxes.forEach((b) => { b.checked = on; });
  btn.setAttribute("aria-pressed", on ? "true" : "false");
}
const picked = (form) => $$('input[type=checkbox][value]:checked', form).map((b) => b.value);
function formErr(msg) { const e = $("#jc-gerr"); if (e) { e.textContent = msg; e.hidden = !msg; } }

// ---------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-jc]");
  if (!t) return;
  const k = t.dataset.jc;
  if (k === "close") { closeSheet(); return; }
  if (k === "menuclose") { closeMenu(); return; }
  if (k === "react") { toggleReact(+t.dataset.id, t.dataset.e); return; }
  if (k === "copy") { copyText(+t.dataset.id); return; }
  if (k === "reply") { startReply(+t.dataset.id); return; }
  if (k === "unreply") { C.reply = null; paintReply(); const i = $("#jc-text"); if (i) i.focus(); return; }
  if (k === "delete") { const id = +t.dataset.id; closeMenu(); del(id); return; }
  if (k === "askyes") { answerAsk(true); return; }
  if (k === "askno") { answerAsk(false); return; }
  if (k === "who") { whoReacted(+t.dataset.id, t.dataset.e); return; }
  if (k === "viewed") { whoViewed(+t.dataset.id); return; }
  if (k === "new") { newMenu(); return; }
  if (k === "notify") { notifySheet(); return; }
  if (k === "mute") {
    const id = C.room, on = !C.muted.has(id);
    t.disabled = true;
    try { await P.setMuted(id, on); if (on) C.muted.add(id); else C.muted.delete(id); const r = curRoom(); if (r) t.outerHTML = muteBtn(r); }
    catch (x) { t.disabled = false; alert(x.message); }
    return;
  }
  if (k === "pickdm") { pickDM(); return; }
  if (k === "newgroup") { newGroup(); return; }
  if (k === "newann") { history(true); return; }
  if (k === "history") { history(false); return; }
  if (k === "members") { members(); return; }
  if (k === "addpeople") { addPeople(); return; }
  if (k === "fill") { fillChip(t); return; }
  if (k === "photo") { viewPhoto(t.dataset.path); return; }
  if (k === "unpick") { if (C.sending) return; C.photo = null; V.drop(C.video); C.video = null; paintPick(); return; }
  if (k === "dm") {
    t.disabled = true;
    try { const rid = await J.startDM(t.dataset.id); closeSheet(); await loadList(); location.hash = "chat-" + rid; }
    catch (x) { t.disabled = false; alert(x.message); }
    return;
  }
  if (k === "remove") {
    const id = t.dataset.id;
    if (!confirm(`Remove ${personName(id)} from this chat?`)) return;
    try { await J.removeFromGroup(C.room, id); await loadList(); members(); const r = curRoom(); if (r) { const h = $("#jc-room .jc-sub"); if (h) h.textContent = roomSub(r); } }
    catch (x) { alert(x.message); }
    return;
  }
  if (k === "takedown") {
    t.disabled = true;
    try { await J.takeDownAnnouncement(+t.dataset.id); await loadAnn(); paintList(); history(false); }
    catch (x) { t.disabled = false; alert(x.message); }
  }
});

document.addEventListener("submit", async (e) => {
  const f = e.target;
  if (f.id === "jc-form") { e.preventDefault(); send(); return; }
  if (f.id === "jc-gform") {
    e.preventDefault();
    const name = $("#jc-gname").value.trim(), ids = picked(f);
    if (!name) { formErr("Give the group a name."); return; }
    if (!ids.length) { formErr("Pick at least one person."); return; }
    $("button[type=submit]", f).disabled = true;
    try { const rid = await J.createGroup(name, ids); closeSheet(); await loadList(); location.hash = "chat-" + rid; }
    catch (x) { formErr(x.message); $("button[type=submit]", f).disabled = false; }
    return;
  }
  if (f.id === "jc-aform") {
    e.preventDefault();
    const ids = picked(f);
    if (!ids.length) { closeSheet(); return; }
    $("button[type=submit]", f).disabled = true;
    try { await J.addToGroup(C.room, ids); await loadList(); members(); const r = curRoom(); const h = $("#jc-room .jc-sub"); if (r && h) h.textContent = roomSub(r); }
    catch (x) { formErr(x.message); $("button[type=submit]", f).disabled = false; }
    return;
  }
  if (f.id === "jc-annform") {
    e.preventDefault();
    const body = $("#jc-anntext").value.trim(), pin = $("#jc-annpin").checked, end = $("#jc-annend").value, pub = $("#jc-annpub").checked;
    if (!body) return;
    if (!pin && !end) { formErr("Pick an end date, or tick Pinned."); return; }
    const endsAt = pin ? null : new Date(end + "T23:59:59").toISOString();
    $("button[type=submit]", f).disabled = true;
    try { await J.postAnnouncement(body, endsAt, pub); await loadAnn(); paintList(); closeSheet(); }
    catch (x) { formErr(x.message); $("button[type=submit]", f).disabled = false; }
  }
});

document.addEventListener("input", (e) => {
  if (e.target.classList && e.target.classList.contains("jc-search")) filterRows(e.target);
});
document.addEventListener("change", async (e) => {
  if (e.target.id === "jc-n-phone") {
    const c = e.target; c.disabled = true; formErr("");
    try { if (c.checked) await P.turnOnPhone(); else await P.turnOffPhone(); }
    catch (x) { c.checked = !c.checked; formErr(x.message); }
    c.disabled = P.blocked();
    return;
  }
  if (e.target.id === "jc-n-msg" || e.target.id === "jc-n-ann") {
    const c = e.target; formErr("");
    try { await P.saveSettings({ messages: $("#jc-n-msg").checked, announcements: $("#jc-n-ann").checked }); }
    catch (x) { c.checked = !c.checked; formErr(x.message); }
    return;
  }
  if (e.target.id === "jc-file") {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (C.sending) return;
    showErr("");
    V.drop(C.video); C.video = null; C.photo = null;
    if (f.type.startsWith("video/")) {
      try { C.video = await V.inspect(f); } catch (x) { showErr(x.message); paintPick(); return; }
    } else if (f.type.startsWith("image/")) {
      C.photo = await shrink(f);
    } else { showErr("That file can't be sent."); return; }
    paintPick();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#jc-menu")) { if (askResolve) answerAsk(false); else closeMenu(); return; }
  if (e.key === "Escape" && $("#jc-sheet")) closeSheet();
});

// Long-press (or right-click) a message: reactions, reply, copy, delete
let pressTimer = 0, pressAt = null, pressFired = false;
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest && e.target.closest("#jc-msgs .jc-b[data-id]");
  if (!b || e.target.closest(".jc-vid") || (e.pointerType === "mouse" && e.button !== 0)) return;
  pressAt = { x: e.clientX, y: e.clientY };
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => { pressAt = null; pressFired = true; openMenu(b); }, 500);
});
const cancelPress = () => { clearTimeout(pressTimer); pressAt = null; };
document.addEventListener("pointerup", cancelPress);
document.addEventListener("pointercancel", cancelPress);
document.addEventListener("pointermove", (e) => { if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 10) cancelPress(); });
document.addEventListener("contextmenu", (e) => {
  const b = e.target.closest && e.target.closest("#jc-msgs .jc-b[data-id]");
  if (!b || e.target.closest(".jc-vid")) return;
  e.preventDefault(); cancelPress(); openMenu(b);
});
// the tap that ends a long press doesn't also open the photo
document.addEventListener("click", (e) => {
  if (!pressFired) return;
  pressFired = false;
  if (e.target.closest && e.target.closest("#jc-msgs")) { e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener("pointerdown", () => { pressFired = false; }, true);

function menuEl() {
  let el = $("#jc-menu");
  if (!el) {
    el = document.createElement("div");
    el.id = "jc-menu";
    document.body.appendChild(el);
  }
  return el;
}
function closeMenu() {
  const el = $("#jc-menu");
  if (el) el.remove();
  const done = askResolve; askResolve = null;
  if (done) done(false);
}
function openMenu(b) {
  const id = +b.dataset.id, m = C.msgs.find((x) => x.id === id), r = curRoom();
  if (!m || !r) return;
  if ($("#jc-menu")?.dataset.id === String(id)) return;
  closeMenu();
  const post = canPost(r) && !m.deleted_at;
  const mineRx = new Set((C.rx[id] || []).filter((x) => x.p === C.me.id).map((x) => x.e));
  const opt = (k, label, icon, cls = "") => `<button type="button" class="jc-mo${cls}" data-jc="${k}" data-id="${id}" role="menuitem">${esc(label)}${svg(icon, 20, 2)}</button>`;
  const items = (post ? opt("reply", "Reply", "reply") : "") +
    (m.body ? opt("copy", "Copy", "copy") : "") +
    (isCoach() ? opt("viewed", "Viewed", "eye") : "") +
    (b.dataset.del ? opt("delete", "Delete", "trash", " danger") : "");
  const reacts = post ? `<div class="jc-mr">${EMO.map(([k, e]) =>
    `<button type="button" class="jc-me" data-jc="react" data-id="${id}" data-e="${k}" aria-label="${e}" aria-pressed="${mineRx.has(k)}">${e}</button>`).join("")}</div>` : "";
  if (!items && !reacts) return;
  if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
  const el = menuEl();
  el.dataset.id = id;
  el.innerHTML = `<div class="jc-mscrim" data-jc="menuclose"></div><div class="jc-mp" role="menu">${reacts}${items ? `<div class="jc-mlist">${items}</div>` : ""}</div>`;
  const panel = $(".jc-mp", el), rect = b.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const pw = panel.offsetWidth, ph = panel.offsetHeight, pad = 10;
  let top = rect.bottom + 8;
  if (top + ph > vh - pad) top = rect.top - ph - 8;
  top = Math.max(pad, Math.min(top, vh - ph - pad));
  let left = b.classList.contains("me") ? rect.right - pw : rect.left;
  left = Math.max(pad, Math.min(left, vw - pw - pad));
  panel.style.top = top + "px"; panel.style.left = left + "px";
  const f = $("button", panel); if (f) f.focus({ preventScroll: true });
}
async function toggleReact(id, e) {
  closeMenu();
  const list = C.rx[id] || [], had = list.some((x) => x.p === C.me.id && x.e === e);
  C.rx[id] = had ? list.filter((x) => !(x.p === C.me.id && x.e === e)) : list.concat({ p: C.me.id, e });
  paintRx(id);
  try { if (had) await J.unreact(id, e); else await J.react(id, e); }
  catch (x) {
    const now = C.rx[id] || [];
    C.rx[id] = had ? now.concat({ p: C.me.id, e }) : now.filter((y) => !(y.p === C.me.id && y.e === e));
    paintRx(id); alert(x.message);
  }
}
async function copyText(id) {
  closeMenu();
  const m = C.msgs.find((x) => x.id === id);
  if (!m || !m.body) return;
  try { await navigator.clipboard.writeText(m.body); return; } catch (e) { /* older phones: fall back */ }
  const ta = document.createElement("textarea");
  ta.value = m.body; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  try { document.execCommand("copy"); } catch (e) {}
  ta.remove();
}
function startReply(id) {
  closeMenu();
  const m = C.msgs.find((x) => x.id === id);
  if (!m) return;
  C.reply = m; paintReply();
  const input = $("#jc-text"); if (input) input.focus();
}
function paintReply() {
  const el = $("#jc-reply");
  if (!el) return;
  const m = C.reply;
  if (!m) { el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  el.innerHTML = `<div class="jc-q"><b>${esc(nameOf(m.sender_id))}</b><span>${snippet(m)}</span></div>` +
    `<button type="button" class="jc-x" data-jc="unreply" aria-label="Cancel reply">${svg("close", 20)}</button>`;
}
let askResolve = null;
function askDelete() {
  return new Promise((resolve) => {
    closeMenu();
    const el = menuEl();
    el.dataset.id = "";
    el.innerHTML = `<div class="jc-mscrim" data-jc="askno"></div><div class="jc-ask" role="alertdialog" aria-modal="true" aria-labelledby="jc-askt">` +
      `<p id="jc-askt">Delete this message?</p><div class="jc-askb">` +
      `<button type="button" class="jc-btn ghost" data-jc="askno">Cancel</button>` +
      `<button type="button" class="jc-btn danger" data-jc="askyes">Delete</button></div></div>`;
    askResolve = resolve;
    $("[data-jc=askno].jc-btn", el).focus();
  });
}
function answerAsk(yes) {
  const done = askResolve; askResolve = null;
  const el = $("#jc-menu"); if (el) el.remove();
  if (done) done(yes);
}

document.addEventListener("scroll", (e) => {
  if (e.target && e.target.id === "jc-msgs" && e.target.scrollTop < 80) loadOlder();
}, true);

// ---------------------------------------------------------------------
// Hooks for the app's router and bottom bar
// ---------------------------------------------------------------------
window.JagChat = {
  unread: unreadTotal,
  async render(name) {
    await start();
    if (!C.me) return;
    paintList();
    const id = name && name.indexOf("chat-") === 0 ? name.slice(5) : null;
    if (id) await openRoom(id); else closeRoom();
  },
  hide() { closeSheet(); closeMenu(); closeRoom(); },
};

start();
