// ===== Meeting notes: the recorder =====
// Chrome's hidden "offscreen" page for this extension, alive only while
// meeting notes run (background.js creates and closes it). It holds:
//   - the Meet tab's sound and picture (tabCapture stream id from the
//     background, which got it after the user clicked Otter on that tab), and
//     plays the sound back so the user still hears the call;
//   - the microphone, recorded only while the user isn't muted in Meet;
//   - the outbox: every piece of the meeting (sound every 5 s, screen
//     pictures, caption lines, details) waits here, in order, until the
//     background has handed it to an OtterBridge server that wrote it to
//     disk. A server that isn't running yet, or a reconnect, only delays it.
const M = self.OtterMeet;
const OUTBOX_CAP = 80 * 1024 * 1024; // bytes held while no server is reachable
const SLICE_MS = 5000;

let rec = null; // the running recording
const outbox = []; // [{ item, size }]
let outBytes = 0;
let pumping = false;
let drainWaiters = [];
const warned = new Set();
// Caption / chat batches are numbered per meeting, so the server can skip one
// it already wrote (a resend after a lost acknowledgement).
let lineSeq = { captions: 0, chat: 0 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toB64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

function warn(text) {
  if (warned.has(text)) return;
  warned.add(text);
  if (rec) rec.warnings.push(text);
  chrome.runtime.sendMessage({ type: "mtg:warn", text }).catch(() => {});
}

// ----- outbox -----
function enqueue(item, size) {
  if (!item.id && rec) item.id = rec.id;
  while (outBytes + size > OUTBOX_CAP) {
    // Make room: screen pictures go first, then the oldest sound.
    let i = outbox.findIndex((o) => o.item.op === "screen");
    if (i < 0) i = outbox.findIndex((o) => o.item.op === "audio");
    if (i < 0) break;
    outBytes -= outbox[i].size;
    outbox.splice(i, 1);
    warn("OtterBridge wasn't reachable for a long time, so some sound or screen pictures were dropped.");
  }
  outbox.push({ item, size });
  outBytes += size;
  pump();
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (outbox.length) {
      const { item, size } = outbox[0];
      let r = null;
      try { r = await chrome.runtime.sendMessage({ type: "mtg:out", item }); } catch (_) {}
      if (r && (r.ok || r.drop)) {
        outbox.shift();
        outBytes -= size;
        if (r.drop) warn(`A piece of the meeting couldn't be saved: ${r.error || "refused by OtterBridge"}.`);
      } else {
        await sleep(3000); // no server yet: try again
      }
    }
  } finally {
    pumping = false;
  }
  if (!outbox.length) {
    const w = drainWaiters;
    drainWaiters = [];
    w.forEach((f) => f());
    if (!rec) chrome.runtime.sendMessage({ type: "mtg:drained" }).catch(() => {});
  }
}

function drained(ms) {
  if (!outbox.length) return Promise.resolve(true);
  return Promise.race([
    new Promise((r) => drainWaiters.push(() => r(true))),
    sleep(ms).then(() => !outbox.length),
  ]);
}

// ----- sound -----
// One recorder per stream, 5-second pieces, numbered in order (the server
// appends them to one .webm file and ignores a number it already has).
function recorder(stream, name) {
  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
  const r = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
  let chain = Promise.resolve();
  let seq = 0;
  r.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return;
    const blob = e.data;
    chain = chain.then(async () => {
      const data = await toB64(blob);
      rec && (rec.audioBytes += blob.size);
      enqueue({ op: "audio", stream: name, seq: ++seq, data }, data.length);
    }).catch(() => {});
  };
  r.done = new Promise((res) => { r.onstop = () => chain.then(res, res); });
  r.start(SLICE_MS);
  return r;
}

// ----- screen pictures -----
async function sampleScreen() {
  if (!rec || !rec.video || !rec.video.videoWidth) return;
  const v = rec.video;
  rec.small.drawImage(v, 0, 0, 64, 36);
  const sample = M.grey(rec.small.getImageData(0, 0, 64, 36).data);
  const now = Date.now();
  if (!rec.gate.consider(sample, now)) return;
  const w = Math.min(1280, v.videoWidth);
  const h = Math.round((w * v.videoHeight) / v.videoWidth);
  const c = new OffscreenCanvas(w, h);
  c.getContext("2d").drawImage(v, 0, 0, w, h);
  const blob = await c.convertToBlob({ type: "image/webp", quality: 0.8 });
  const data = await toB64(blob);
  if (!rec) return;
  rec.screens++;
  enqueue({ op: "screen", seq: rec.screens, t: now - rec.startedAt, data }, data.length);
}

// ----- start / stop -----
async function start(msg) {
  if (rec) throw new Error("Already recording a meeting.");
  warned.clear();
  lineSeq = { captions: 0, chat: 0 };
  const tab = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: msg.streamId } },
    video: msg.screens
      ? { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: msg.streamId, maxWidth: 1280, maxHeight: 720, maxFrameRate: 2 } }
      : false,
  });
  rec = {
    id: msg.id, startedAt: msg.startedAt, tab, warnings: [], audioBytes: 0, screens: 0,
    mic: "off", micStream: null, micTrack: null, micRec: null, video: null, timer: null,
  };
  // The first thing the server gets: the meeting's folder and details.
  enqueue({ op: "begin", meta: msg.meta }, 1000);

  // Capturing a tab silences it for the user: play it back.
  rec.ctx = new AudioContext();
  rec.ctx.createMediaStreamSource(new MediaStream(tab.getAudioTracks())).connect(rec.ctx.destination);
  rec.callRec = recorder(new MediaStream(tab.getAudioTracks()), "call");
  const track = tab.getAudioTracks()[0];
  if (track) track.addEventListener("ended", () => chrome.runtime.sendMessage({ type: "mtg:trackEnded" }).catch(() => {}));

  if (msg.mic) {
    try {
      rec.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      rec.micTrack = rec.micStream.getAudioTracks()[0];
      rec.micTrack.enabled = false; // silent until Meet shows the user unmuted
      rec.micRec = recorder(rec.micStream, "mic");
      rec.mic = "ready";
    } catch (e) {
      rec.mic = e && e.name === "NotAllowedError" ? "denied" : "unavailable";
    }
  }

  if (msg.screens && tab.getVideoTracks().length) {
    const v = document.createElement("video");
    v.muted = true;
    v.srcObject = new MediaStream(tab.getVideoTracks());
    await v.play().catch(() => {});
    rec.video = v;
    rec.small = new OffscreenCanvas(64, 36).getContext("2d", { willReadFrequently: true });
    rec.gate = new M.FrameGate();
    rec.timer = setInterval(() => { sampleScreen().catch(() => {}); }, 2000);
  }
  rec.progress = setInterval(progress, 5000);
  return { ok: true, mic: rec.mic, screens: !!rec.video };
}

function progress() {
  chrome.runtime.sendMessage({
    type: "mtg:progress",
    pending: outbox.length, pendingBytes: outBytes,
    audioBytes: rec ? rec.audioBytes : 0, screens: rec ? rec.screens : 0,
  }).catch(() => {});
}

async function stop(waitMs) {
  if (!rec) return { pending: outbox.length };
  const r = rec;
  clearInterval(r.timer);
  clearInterval(r.progress);
  const recs = [r.callRec, r.micRec].filter(Boolean);
  for (const x of recs) { try { if (x.state !== "inactive") x.stop(); } catch (_) {} }
  await Promise.race([Promise.all(recs.map((x) => x.done)), sleep(4000)]);
  for (const t of r.tab.getTracks()) t.stop();
  if (r.micStream) for (const t of r.micStream.getTracks()) t.stop();
  try { await r.ctx.close(); } catch (_) {}
  const summary = { audioBytes: r.audioBytes, screens: r.screens, warnings: r.warnings };
  rec = null;
  progress();
  await drained(waitMs || 20000);
  return { ...summary, pending: outbox.length };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== "offscreen" || sender.id !== chrome.runtime.id) return;
  const reply = (p) => {
    Promise.resolve().then(p).then(sendResponse, (e) => sendResponse({ error: (e && e.message) || String(e) }));
    return true;
  };
  switch (msg.type) {
    case "start": return reply(() => start(msg));
    case "stop": return reply(() => stop(msg.waitMs));
    case "enqueue":
      if (msg.item && msg.item.op === "lines" && msg.item.file in lineSeq) msg.item.seq = ++lineSeq[msg.item.file];
      enqueue(msg.item, JSON.stringify(msg.item).length);
      sendResponse({ ok: true });
      return;
    case "mute":
      if (rec && rec.micTrack) rec.micTrack.enabled = msg.live === true;
      sendResponse({ ok: true });
      return;
    case "status":
      sendResponse({ recording: !!rec, pending: outbox.length, pendingBytes: outBytes });
      return;
  }
});
