// ===== Meeting notes: the Google Meet tab =====
// Injected (with meet-core.js) into a Google Meet call by background.js when
// notes are asked for or started — never on its own. While notes run it:
// switches Meet's captions on (only this user sees them) and copies them,
// with speaker names, as transcript lines; copies chat messages it can see;
// reports whether the user is muted in Meet (their mic is recorded only while
// they're not); notices the call ending; and, if the user chose to, posts a
// short note in the meeting chat saying notes are being taken.
//
// Meet's page has no stable ids. What's relied on, from the most to the least
// stable: the icon-font names Meet's buttons show ("call_end",
// "closed_caption_off", "mic_off", "chat", "send" — the same in every
// language), data-is-muted on the mic button, the caption area being
// div[role=region][tabindex="0"] with one block per speaker (name, then text).
// If Meet changes these, captions stop and the status says so; the audio and
// screen pictures (recorded from the tab itself) carry on.
(() => {
  if (window.__otterMeet) return;
  window.__otterMeet = true;

  const M = self.OtterMeet;
  const ICON_SEL = ".google-symbols, .google-material-icons, .material-icons-extended, .material-symbols-outlined, i";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const send = (msg) => { try { return chrome.runtime.sendMessage(msg).catch(() => {}); } catch (_) { return Promise.resolve(); } };

  // Buttons showing one of these icons (by its icon-font name).
  function iconButtons(names) {
    const out = [];
    for (const el of document.querySelectorAll(ICON_SEL)) {
      const t = (el.textContent || "").trim();
      if (!names.includes(t)) continue;
      const b = el.closest("button, [role=button]");
      if (b && !out.includes(b)) out.push(b);
    }
    return out;
  }
  const visible = (el) => !!el && el.getClientRects().length > 0;

  // ----- state -----
  let active = false;
  let loop = null;
  let startedAt = 0;
  let captions = new M.Captions();
  let keys = new WeakMap(); // caption block element -> key
  let nextKey = 1;
  let ccTries = 0;
  let ccLastTry = 0;
  let ccGaveUp = false;
  let ccState = "";
  let muteState = "";
  let inCall = false;
  let leftAt = 0;
  let quietSince = 0; // no caption blocks found while in the call
  let chatSeen = new Set();
  let noteText = ""; // the chat note posted for these notes (not saved as chat)
  let speakers = new Set();

  // ----- captions -----
  function captionRegion() {
    const regions = [...document.querySelectorAll('div[role="region"][tabindex="0"]')];
    return regions.find((r) => /caption|subtit|legend|untertitel|sottotit/i.test(r.getAttribute("aria-label") || "")) ||
      regions.find((r) => blocksIn(r).length) || regions[0] || null;
  }

  // One block per speaker turn: an element whose two children are the
  // speaker (short, usually with their picture) and what they said.
  function blocksIn(region) {
    if (!region) return [];
    const pick = (needImg) => {
      const out = [];
      for (const b of region.querySelectorAll("div")) {
        if (b.children.length !== 2) continue;
        const [head, body] = b.children;
        const who = (head.textContent || "").trim();
        const text = (body.textContent || "").trim();
        if (!who || who.length > 80 || !text || text === who) continue;
        if (needImg && !head.querySelector("img")) continue;
        if (body.querySelector("img")) continue;
        if (out.some((o) => o.contains(b))) continue; // the outer match wins
        out.push(b);
      }
      return out;
    };
    const withImg = pick(true);
    return withImg.length ? withImg : pick(false);
  }

  function captionSnapshot() {
    return blocksIn(captionRegion()).map((b) => {
      let k = keys.get(b);
      if (!k) { k = nextKey++; keys.set(b, k); }
      return { key: k, who: b.children[0].textContent, text: b.children[1].textContent };
    });
  }

  function readCaptions(now) {
    const snap = captionSnapshot();
    if (snap.length) quietSince = 0;
    else if (!quietSince) quietSince = now;
    return captions.feed(snap, now);
  }

  // Meet's "c" shortcut switches captions on and off (the user's own
  // shortcut, also used by other caption tools).
  function pressC() {
    const o = { key: "c", code: "KeyC", keyCode: 67, which: 67, bubbles: true, cancelable: true, composed: true };
    document.body.dispatchEvent(new KeyboardEvent("keydown", o));
    document.body.dispatchEvent(new KeyboardEvent("keyup", o));
  }

  // Meet's captions button (aria-pressed tells whether they're on). Tried
  // a few times, 1.5 s apart (the button appears a moment after joining, and
  // the change shows a moment after). The newer button ("translate_cc",
  // "Captions and translation") opens a menu when clicked, so it gets the
  // shortcut; the older one is clicked, then the shortcut. Only when "off"
  // for certain: the shortcut toggles, so it's never sent when they're on.
  function ensureCaptions(now) {
    const b = iconButtons(["closed_caption_off", "closed_caption", "subtitles", "subtitles_off", "translate_cc"])
      .find((x) => x.hasAttribute("aria-pressed"));
    const st = !b ? "unknown" : b.getAttribute("aria-pressed") === "true" ? "on" : "off";
    if (st === "off" && ccTries < 8 && now - ccLastTry > 1500) {
      ccTries++;
      ccLastTry = now;
      if (b.hasAttribute("aria-expanded") || ccTries % 2 === 0) pressC();
      else b.click();
    }
    if (st !== ccState) {
      ccState = st;
      send({ type: "mtg:state", captions: st });
    }
    if (st === "off" && ccTries >= 8 && now - ccLastTry > 1500 && !ccGaveUp) {
      ccGaveUp = true;
      send({ type: "mtg:state", captionsFailed: true });
    }
  }

  // ----- the user's mic in Meet -----
  function readMute() {
    let st = "unknown";
    for (const b of document.querySelectorAll("button[data-is-muted], [role=button][data-is-muted]")) {
      const icons = [...b.querySelectorAll(ICON_SEL)].map((e) => (e.textContent || "").trim());
      if (icons.some((t) => /^mic/.test(t))) { st = b.getAttribute("data-is-muted") === "true" ? "muted" : "live"; break; }
    }
    if (st === "unknown") {
      const on = iconButtons(["mic", "mic_none"]).filter(visible);
      const off = iconButtons(["mic_off"]).filter(visible);
      if (on.length && !off.length) st = "live";
      else if (off.length && !on.length) st = "muted";
    }
    if (st !== muteState) {
      muteState = st;
      send({ type: "mtg:state", mic: st });
    }
  }

  // ----- the call ending -----
  function readCall(now) {
    const here = iconButtons(["call_end"]).some(visible);
    if (here) { inCall = true; leftAt = 0; return; }
    if (!inCall) return;
    if (!leftAt) leftAt = now;
    else if (now - leftAt > 6000) {
      inCall = false;
      send({ type: "mtg:callEnded" });
    }
  }

  // ----- chat (what's on screen while the chat panel is open) -----
  // A message's own words: without its buttons, icons and hover hints.
  function messageText(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll(`button, [role=button], [role=tooltip], [aria-hidden="true"], ${ICON_SEL}`).forEach((x) => x.remove());
    return (c.textContent || "").replace(/\s+/g, " ").replace(/\s*Hover over a message to pin it.*$/i, "").trim();
  }
  function readChat(now) {
    const out = [];
    for (const el of document.querySelectorAll("[data-message-id]")) {
      const id = el.getAttribute("data-message-id");
      if (!id || chatSeen.has(id)) continue;
      const text = messageText(el);
      if (!text) continue;
      chatSeen.add(id);
      let who = "";
      const group = el.parentElement && el.parentElement.closest("[data-sender-name]");
      if (group) who = group.getAttribute("data-sender-name") || "";
      if (noteText && text.startsWith(noteText.slice(0, 60))) continue; // our own note
      out.push({ t: now - startedAt, who: who.slice(0, 80), text: text.slice(0, 4000) });
    }
    return out;
  }

  // ----- the chat note -----
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(150);
    }
  }
  const chatBox = () => [...document.querySelectorAll("textarea")].find(visible) || null;

  async function postNote(text) {
    let opened = false;
    let box = chatBox();
    if (!box) {
      const btn = iconButtons(["chat", "chat_bubble"]).find(visible);
      if (!btn) return "Couldn't find Meet's chat button (chat may be off in this call).";
      btn.click();
      opened = true;
      box = await waitFor(chatBox, 4000);
      if (!box) return "Meet's chat box didn't open (chat may be off in this call).";
    }
    box.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    const sendBtn = await waitFor(() => iconButtons(["send"]).find((b) => visible(b) && !b.disabled && b.getAttribute("aria-disabled") !== "true"), 2500);
    if (sendBtn) sendBtn.click();
    else box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    const sent = await waitFor(() => !box.isConnected || box.value === "", 3000);
    if (opened) {
      await sleep(400);
      const btn = iconButtons(["chat", "chat_bubble"]).find(visible);
      if (btn) btn.click();
    }
    return sent ? "" : "The chat note was typed but Meet didn't send it.";
  }

  // ----- the request banner (an AI asked; the user must click Otter) -----
  let banner = null;
  function showBanner(text) {
    hideBanner();
    banner = document.createElement("div");
    const root = banner.attachShadow({ mode: "closed" });
    const box = document.createElement("div");
    const words = document.createElement("span");
    words.textContent = text;
    const close = document.createElement("button");
    close.textContent = "✕";
    close.setAttribute("aria-label", "Dismiss");
    close.addEventListener("click", hideBanner);
    box.append(words, close);
    const style = document.createElement("style");
    style.textContent =
      ":host{all:initial}div{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
      "display:flex;gap:12px;align-items:flex-start;width:max-content;max-width:min(560px,calc(100vw - 32px));" +
      "padding:12px 10px 12px 16px;border-radius:14px;background:#0B1F44;color:#fff;" +
      "font:15px/1.4 system-ui,'Segoe UI',sans-serif;box-shadow:0 8px 28px rgb(0 0 0/.35)}" +
      "button{flex:none;border:0;background:none;color:#fff;font:16px system-ui;cursor:pointer;width:28px;height:28px}";
    root.append(style, box);
    document.documentElement.append(banner);
    setTimeout(hideBanner, 120000);
  }
  function hideBanner() {
    if (banner) banner.remove();
    banner = null;
  }

  // ----- run -----
  function tick() {
    const now = Date.now();
    try {
      readCall(now);
      if (!inCall) return;
      ensureCaptions(now);
      readMute();
      const lines = readCaptions(now).map((l) => ({ t: l.at - startedAt, who: l.who, text: l.text }));
      for (const l of lines) if (l.who) speakers.add(l.who);
      if (lines.length) send({ type: "mtg:lines", file: "captions", lines });
      const chat = readChat(now);
      if (chat.length) send({ type: "mtg:lines", file: "chat", lines: chat });
      if (quietSince && now - quietSince > 90000 && ccState === "on") {
        quietSince = now; // say it at most every 90 s
        send({ type: "mtg:state", captionsQuiet: true });
      }
    } catch (_) { /* a page change mid-read: try again next second */ }
  }

  async function begin(msg) {
    hideBanner();
    if (active) return { ok: true, already: true };
    active = true;
    startedAt = msg.startedAt || Date.now();
    noteText = String(msg.noteText || "");
    captions = new M.Captions();
    keys = new WeakMap();
    try { captions.prime(captionSnapshot(), Date.now()); } catch (_) {} // said before the notes
    ccTries = 0;
    ccLastTry = 0;
    ccGaveUp = false;
    ccState = "";
    muteState = "";
    loop = setInterval(tick, 1000);
    tick();
    let note = "";
    if (msg.chatNote && noteText) {
      // After joining the call, captions first.
      await waitFor(() => iconButtons(["call_end"]).some(visible), 60000);
      await sleep(1500);
      note = await postNote(noteText).catch((e) => `Couldn't post the chat note: ${e.message}`);
      send({ type: "mtg:state", chatNote: note ? { posted: false, error: note } : { posted: true } });
    }
    return { ok: true };
  }

  function end() {
    if (!active) return { lines: [] };
    active = false;
    clearInterval(loop);
    loop = null;
    const now = Date.now();
    const lines = captions.flush(now).map((l) => ({ t: l.at - startedAt, who: l.who, text: l.text }));
    return { lines, speakers: [...speakers], chat: readChat(now) };
  }

  // The tab is closing or leaving the page: hand over the words not saved yet
  // (they wait for a pause before being saved), so closing the tab right
  // after someone spoke doesn't lose them. Best effort: the page is going.
  window.addEventListener("pagehide", () => {
    if (!active) return;
    const r = end();
    if (r.lines.length) send({ type: "mtg:lines", file: "captions", lines: r.lines });
    if (r.chat.length) send({ type: "mtg:lines", file: "chat", lines: r.chat });
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || sender.id !== chrome.runtime.id || sender.tab) return;
    if (msg.type === "mtg:begin") {
      begin(msg).then(sendResponse, (e) => sendResponse({ error: e.message }));
      return true;
    }
    if (msg.type === "mtg:end") { sendResponse(end()); return; }
    if (msg.type === "mtg:ask") { showBanner(msg.text); sendResponse({ ok: true }); return; }
    if (msg.type === "mtg:unask") { hideBanner(); sendResponse({ ok: true }); return; }
    if (msg.type === "mtg:ping") { sendResponse({ active }); return; }
  });
})();
