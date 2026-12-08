// ===== Meeting notes: the pure parts =====
// Shared by meet.js (content script in the Google Meet tab), background.js
// (service worker, via importScripts), offscreen.js (the recorder page) and
// the server's tests (test/meeting-core.mjs). No DOM, no chrome.* here — only
// logic that can be tested in Node.
(function (root) {
  // A Google Meet call page: meet.google.com/abc-defg-hij (the lobby uses the
  // same address). Landing pages (/, /new, /landing) are not calls.
  const CALL_RE = /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:[/?#]|$)/i;
  function meetingCode(url) {
    const m = CALL_RE.exec(String(url || ""));
    return m ? m[1].toLowerCase() : null;
  }

  const pad = (n, w = 2) => String(n).padStart(w, "0");

  // A meeting's folder name: local date and time it started, then the call's
  // code — "2026-12-08-153012-abc-defg-hij". Must match MEETING_ID_RE in
  // server/src/index.ts.
  const ID_RE = /^\d{4}-\d{2}-\d{2}-\d{6}-[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
  function meetingId(code, d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-` +
      `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${code}`;
  }

  // ms since the start -> "hh:mm:ss"
  function clock(ms) {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }

  // The tab title is "Meet - <meeting name>" (or the code when it has none).
  function titleFrom(docTitle, code) {
    const t = String(docTitle || "").replace(/^\s*(Google\s+)?Meet\s*[-–—:|]\s*/i, "").trim();
    if (!t || t.toLowerCase() === String(code || "").toLowerCase() || /^Meet$/i.test(t)) return "";
    return t.slice(0, 120);
  }

  const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const hasWords = (s) => /[\p{L}\p{N}]/u.test(s);

  // Words, each with a comparable form (lower case, no punctuation): Meet
  // revises punctuation and the last few words as it goes.
  function words(s) {
    const out = [];
    for (const w of String(s || "").split(/\s+/)) {
      const n = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      if (n) out.push({ w, n });
    }
    return out;
  }
  function indexOfRun(hay, run, last) {
    const ok = (i) => run.every((r, j) => hay[i + j].n === r.n);
    if (last) { for (let i = hay.length - run.length; i >= 0; i--) if (ok(i)) return i; }
    else { for (let i = 0; i + run.length <= hay.length; i++) if (ok(i)) return i; }
    return -1;
  }

  // What `text` adds to what was already saved as `done`. Meet grows a
  // speaker's caption in place, revises its last few words and punctuation,
  // and drops the start of a very long one — so, word by word: the same start
  // (allowing the last two saved words to have been revised) -> the words past
  // what was saved; merely a part of what was saved -> nothing; the saved
  // ending found further in -> what follows it; else (rewritten) all of it.
  function remainder(done, text) {
    const d = words(done);
    const t = words(text);
    if (!d.length) return text;
    let p = 0;
    while (p < d.length && p < t.length && d[p].n === t[p].n) p++;
    if (p >= Math.min(3, d.length) && p >= d.length - 2) return t.slice(d.length).map((x) => x.w).join(" ");
    if (t.length <= d.length && indexOfRun(d, t, false) >= 0) return "";
    for (const k of [8, 5, 3]) {
      if (d.length < k) continue;
      const i = indexOfRun(t, d.slice(-k), true);
      if (i >= 0) return t.slice(i + k).map((x) => x.w).join(" ");
    }
    return text;
  }

  // ----- Captions -> transcript lines -----
  // Fed a snapshot of the caption area about once a second: blocks in screen
  // order, [{ key, who, text }], key stable for as long as the block is on
  // screen. A block's words are saved once they've stopped changing: settleMs
  // after a later block appeared under it, idleMs while it is still the last
  // one (a long monologue is saved in parts), or at once when it leaves the
  // screen. Returns the new lines: [{ who, text, at }], at = when its words
  // first appeared (ms, the clock given to feed).
  class Captions {
    constructor({ settleMs = 3000, idleMs = 8000 } = {}) {
      this.settleMs = settleMs;
      this.idleMs = idleMs;
      this.blocks = new Map(); // key -> { who, text, done, changedAt, since }
    }

    feed(snapshot, now) {
      const out = [];
      const seen = new Set();
      const list = Array.isArray(snapshot) ? snapshot : [];
      list.forEach((b, i) => {
        if (!b || b.key == null) return;
        const text = squash(b.text);
        const who = squash(b.who).slice(0, 80);
        seen.add(b.key);
        let e = this.blocks.get(b.key);
        if (!e) {
          e = { who, text: "", done: "", changedAt: now, since: null };
          this.blocks.set(b.key, e);
        }
        if (who) e.who = who;
        if (text !== e.text) {
          e.text = text;
          e.changedAt = now;
          if (e.since == null && remainder(e.done, text).trim()) e.since = now;
        }
        const last = i === list.length - 1;
        const quiet = now - e.changedAt;
        if ((!last && quiet >= this.settleMs) || quiet >= this.idleMs) this.emit(e, out, now);
      });
      for (const [key, e] of this.blocks) {
        if (seen.has(key)) continue;
        this.emit(e, out, now); // left the screen: whatever it says now is final
        this.blocks.delete(key);
      }
      return out;
    }

    // What's on screen when notes start was said before them (Meet keeps
    // recent captions up): only words added from now on are saved.
    prime(snapshot, now) {
      for (const b of Array.isArray(snapshot) ? snapshot : []) {
        if (!b || b.key == null) continue;
        const text = squash(b.text);
        this.blocks.set(b.key, { who: squash(b.who).slice(0, 80), text, done: text, changedAt: now, since: null });
      }
    }

    // Everything not saved yet (the notes are stopping).
    flush(now) {
      const out = [];
      for (const e of this.blocks.values()) this.emit(e, out, now);
      this.blocks.clear();
      return out;
    }

    emit(e, out, now) {
      const add = squash(remainder(e.done, e.text));
      if (add && hasWords(add)) out.push({ who: e.who || "", text: add.slice(0, 4000), at: e.since ?? now });
      if (add) e.done = e.text;
      e.since = null;
    }
  }

  // ----- Screen pictures -----
  // A tiny greyscale copy of the tab (e.g. 64x36) every couple of seconds.
  // A picture is kept when the screen has clearly changed from the last one
  // kept AND has then held still for one more sample (so a slide caught mid-
  // transition isn't kept, and a face moving on camera rarely counts) — or,
  // for a screen that keeps moving (a shared screen with a video, Meet's
  // presenting view with its live preview), once it has stayed different for
  // busyMs, at most once per busyGapMs. At most one picture per minGapMs, and
  // maxPerHour in any hour. Meet's dark-on-dark layouts change little in
  // brightness, hence the low threshold (on a 0-255 scale).
  function meanDiff(a, b) {
    if (!a || !b || a.length !== b.length || !a.length) return 255;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  }

  class FrameGate {
    constructor({ threshold = 7, minGapMs = 5000, maxPerHour = 120, busyMs = 10000, busyGapMs = 30000 } = {}) {
      this.threshold = threshold;
      this.minGapMs = minGapMs;
      this.maxPerHour = maxPerHour;
      this.busyMs = busyMs;
      this.busyGapMs = busyGapMs;
      this.kept = null; // the last kept sample
      this.candidate = null; // a changed sample waiting to hold still
      this.changedSince = null; // when the screen first differed from what was kept
      this.lastBusy = -Infinity; // when a still-moving screen was last kept
      this.times = []; // when pictures were kept (last hour)
    }

    // true: keep a full picture of the screen as it is now.
    consider(sample, now) {
      this.times = this.times.filter((t) => now - t < 3600000);
      if (!this.kept) return this.keep(sample, now);
      if (meanDiff(sample, this.kept) < this.threshold) {
        this.candidate = null; // back to what was kept (or never really changed)
        this.changedSince = null;
        return false;
      }
      if (this.changedSince == null) this.changedSince = now;
      const last = this.times[this.times.length - 1] || 0;
      const room = now - last >= this.minGapMs && this.times.length < this.maxPerHour;
      if (this.candidate && meanDiff(sample, this.candidate) < this.threshold) {
        return room ? this.keep(sample, now) : false; // changed, then held still
      }
      this.candidate = sample; // still changing
      if (room && now - this.changedSince >= this.busyMs && now - this.lastBusy >= this.busyGapMs) {
        this.lastBusy = now;
        return this.keep(sample, now);
      }
      return false;
    }

    keep(sample, now) {
      this.kept = sample;
      this.candidate = null;
      this.changedSince = null;
      this.times.push(now);
      return true;
    }
  }

  // RGBA pixels -> greyscale bytes.
  function grey(rgba) {
    const out = new Uint8Array(rgba.length / 4);
    for (let i = 0, j = 0; j < out.length; i += 4, j++) {
      out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    }
    return out;
  }

  root.OtterMeet = {
    meetingCode, meetingId, ID_RE, clock, titleFrom, remainder,
    Captions, FrameGate, meanDiff, grey,
  };
})(typeof self !== "undefined" ? self : this);
