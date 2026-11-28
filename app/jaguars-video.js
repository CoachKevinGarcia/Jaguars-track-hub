// Jaguars Track Hub : video clips picked in Chat.
// A clip is checked when it's picked (up to 1 minute) and shrunk to about
// 720p on the phone when Send is tapped. Shrinking plays the clip once in
// the background, so a 1-minute clip takes about a minute.

export const MAX_SECONDS = 60;
const MAX_ORIGINAL = 60 * 1024 * 1024;   // largest clip sent as is if shrinking can't run
const SHORT_SIDE = 720;
const KEEP_AS_IS = 20 * 1024 * 1024;

const TYPES = [
  "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];
function recorderType() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
}

/** Look at a picked clip: length and size, and keep a player ready for shrinking */
export async function inspect(file) {
  const url = URL.createObjectURL(file);
  const el = document.createElement("video");
  el.preload = "auto";
  el.playsInline = true;
  el.setAttribute("playsinline", "");
  el.src = url;
  el.style.cssText = "position:fixed;left:-10px;top:-10px;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(el);
  try {
    await new Promise((res, rej) => {
      el.onloadedmetadata = res;
      el.onerror = () => rej(new Error("That video can't be opened on this phone."));
      setTimeout(() => rej(new Error("That video can't be opened on this phone.")), 15000);
    });
  } catch (e) { drop({ el, url }); throw e; }
  const info = { file, url, el, duration: el.duration, w: el.videoWidth, h: el.videoHeight };
  if (Number.isFinite(info.duration) && info.duration > MAX_SECONDS + 1) {
    drop(info);
    throw new Error("Videos can be up to 1 minute.");
  }
  const small = Math.min(info.w || 0, info.h || 0) <= SHORT_SIDE && file.size <= KEEP_AS_IS;
  info.needsShrink = !(small && /mp4|quicktime/.test(file.type));
  return info;
}

/** Let go of a picked clip */
export function drop(info) {
  if (!info) return;
  try { info.el.pause(); info.el.removeAttribute("src"); info.el.load(); info.el.remove(); } catch (e) {}
  try { URL.revokeObjectURL(info.url); } catch (e) {}
}

function asIs(info) {
  if (info.file.size > MAX_ORIGINAL) throw new Error("That video is too big to send.");
  const type = info.file.type || "video/mp4";
  return info.file.type ? info.file : new File([info.file], "clip.mp4", { type });
}

/** Make the clip small enough to send. Call it straight from the Send tap. */
export function shrink(info, onProgress) {
  const type = recorderType();
  if (!info.needsShrink || !type || !info.w || !info.h) return Promise.resolve(asIs(info));

  // Started before any wait so the phone counts it as part of the tap
  const el = info.el;
  let ctx = null, audio = [];
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      ctx = new AC();
      const src = ctx.createMediaElementSource(el);
      const dest = ctx.createMediaStreamDestination();
      src.connect(dest);
      audio = dest.stream.getAudioTracks();
      ctx.resume();
    }
  } catch (e) { ctx = null; audio = []; }
  if (!ctx) el.muted = true;
  el.currentTime = 0;
  const playing = el.play();

  return (async () => {
    const k = SHORT_SIDE / Math.min(info.w, info.h);
    const cv = document.createElement("canvas");
    cv.width = Math.round(info.w * Math.min(1, k) / 2) * 2;
    cv.height = Math.round(info.h * Math.min(1, k) / 2) * 2;
    const g = cv.getContext("2d");
    let rec = null, timer = 0;
    try {
      await playing;
      const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...audio]);
      rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1500000, audioBitsPerSecond: 64000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const done = new Promise((res) => { rec.onstop = res; });
      const draw = () => {
        g.drawImage(el, 0, 0, cv.width, cv.height);
        if (onProgress && info.duration) onProgress(Math.min(1, el.currentTime / info.duration));
        if (el.ended || el.currentTime >= MAX_SECONDS) { if (rec.state === "recording") rec.stop(); return; }
        if (el.requestVideoFrameCallback) el.requestVideoFrameCallback(draw);
        else timer = requestAnimationFrame(draw);
      };
      g.drawImage(el, 0, 0, cv.width, cv.height);
      rec.start(1000);
      el.onended = () => { if (rec.state === "recording") rec.stop(); };
      draw();
      // stop if the clip stalls (phone locked, app switched)
      const limit = setTimeout(() => { if (rec.state === "recording") rec.stop(); }, ((info.duration || MAX_SECONDS) * 2 + 20) * 1000);
      await done;
      clearTimeout(limit);
      if (el.currentTime < Math.min(info.duration || 0, MAX_SECONDS) - 1.5) throw new Error("stalled");
      el.pause();
      const base = type.split(";")[0];
      const blob = new Blob(chunks, { type: base });
      if (!blob.size) throw new Error("empty");
      if (blob.size >= info.file.size && info.file.size <= MAX_ORIGINAL) return asIs(info);
      return new File([blob], base === "video/mp4" ? "clip.mp4" : "clip.webm", { type: base });
    } catch (e) {
      try { if (rec && rec.state === "recording") rec.stop(); } catch (x) {}
      try { el.pause(); } catch (x) {}
      return asIs(info);
    } finally {
      cancelAnimationFrame(timer);
      if (ctx) ctx.close().catch(() => {});
    }
  })();
}
