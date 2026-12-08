// Toolbar popup (OtterBridge design language; every action is listed in
// docs/UX.md). Home: the connection, one card for the tab you're on (a Meet
// call, a recording, a website), Full Auto and Speed, then rows that open
// their own screens (pairing, site rule, saved flows, meetings, this
// browser). The background owns every recording and setting change; this
// page shows them and stays live (refreshed every 600 ms).
const C = OtterConfig;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
// Time since a start, as a running clock: 0:43, 12:05, 1:02:15.
const clock = (since) => {
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};
const send = async (type, extra = {}) => {
  try { return (await chrome.runtime.sendMessage({ type, ...extra })) || {}; } catch (e) { return { error: e.message }; }
};

const ui = {
  screen: "home",
  settings: { ...C.DEFAULTS },
  tab: null, // { id, url, web, host, pattern }
  pairing: { required: false, hasCode: false, state: "idle" },
  rec: null, // rec:popup
  mtg: null, // mtg:popup
  profile: { name: "", email: "" },
  recent: null, // meetings, from the server
  revealCode: "",
  editingCode: false,
  error: null, // { text, until }
};
const flash = (text) => { ui.error = { text, until: Date.now() + 8000 }; render(true); };

// ----- Toast with Undo -----
let toastTimer = null;
let toastUndo = null;
function toast(text, undo) {
  $("toastText").textContent = text;
  toastUndo = undo || null;
  $("toastUndo").hidden = !undo;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").classList.remove("on"); toastUndo = null; }, 5000);
}
$("toastUndo").addEventListener("click", async () => {
  const fn = toastUndo;
  toastUndo = null;
  $("toast").classList.remove("on");
  if (fn) { await fn(); refresh(true); }
});

// ----- Pieces -----
const sw = (act, on, label, danger) =>
  `<button class="sw${danger ? " danger" : ""}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="${act}"></button>`;
const back = () => `<button class="back" data-go="home">‹ Back</button>`;
const STATUS = {
  connected: ["ok", "Connected"], open: ["ok", "Connected"], waiting: ["warn", "Approve in AI app"],
  unpaired: ["bad", "Needs pairing"], mismatch: ["bad", "Wrong code"], refused: ["bad", "Pairing required"],
  "old-server": ["bad", "Update OtterBridge"], idle: ["", "No AI app running"],
};
const ATTN = {
  unpaired: ["Paste your pairing code", "Your AI app shows it. Tap to paste it here."],
  mismatch: ["That pairing code doesn't match", "Paste it again from your AI app."],
  refused: ["This computer requires pairing", "Turn pairing on and paste the code."],
  waiting: ["Allow it in your AI app", "Or turn pairing back on here."],
  "old-server": ["Update OtterBridge", "Then restart your AI app."],
};
const SPEED_LINE = { watch: "Animated, at a human pace", fast: "Animated, quicker", instant: "No animation, still real input", custom: "Custom (fine-tuned in Settings)" };
const RULES = [
  ["", "Normal", "As usual. Risky clicks still ask you."],
  ["ask", "Ask", "Every action needs your OK, even with Full Auto."],
  ["read", "Read only", "Agents can look, not click or type."],
  ["block", "Block", "Agents can't open or read this site."],
];
const siteRule = () => (ui.tab && ui.tab.web ? C.siteRuleFor(ui.tab.url, ui.settings.siteRules) : null);

// ----- Home: the card for this tab -----
function meetingCard() {
  const m = ui.mtg;
  const st = m.status;
  if (st.state === "recording" || st.state === "starting") {
    const micText = st.mic === "ready" ? (st.micMuted === "live" ? "your mic on" : "your mic muted") : st.mic === "denied" ? "your mic not allowed" : "your mic off";
    const warn = (st.warnings || []).slice(-1)[0];
    return `<div class="card"><div class="live"><i></i>Taking notes${m.here ? "" : " on another tab"} · ${esc(st.title)}</div>
      <div class="big" aria-label="Recording time">${st.startedAt ? clock(st.startedAt) : `${st.minutes} min`}</div>
      <div class="line">${plural(st.lines, "line")} · ${plural(st.screens, "picture")} · ${micText}</div>
      ${warn ? `<div class="note amber">${esc(warn)}</div>` : ""}
      <div class="pair"><button class="btn" data-act="mtgStop">Stop</button><button class="btn" data-act="mtgOpen" data-id="${esc(st.id)}">Open folder</button></div>
      ${st.mic === "denied" ? `<div class="note"><button class="link" data-act="settings" data-sec="meeting">Allow your microphone</button></div>` : ""}</div>`;
  }
  if (st.state === "saving") {
    return `<div class="card"><div class="kicker">Meeting notes · ${esc(st.title)}</div><h2>Saving the notes…</h2>
      <div class="line">${st.pending ? `${plural(st.pending, "piece")} left. Waiting for OtterBridge 0.14 or newer (restart your AI app if it's older).` : "Almost done."}</div></div>`;
  }
  return "";
}

function card() {
  const live = ui.mtg && ui.mtg.status ? meetingCard() : "";
  if (live) return live;
  const r = ui.rec && ui.rec.rec;
  if (r && r.recording) {
    return `<div class="card"><div class="live"><i></i>Recording ${r.here ? "this tab" : esc(r.host)}</div>
      <div class="big">${plural(r.steps, "step")}</div>
      <div class="line">Do the task; clicks, typing and choices are saved. Passwords never are.</div>
      <button class="btn" data-act="recStop">Stop</button></div>`;
  }
  if (r && r.stopped) {
    return `<div class="card"><div class="kicker">${plural(r.steps, "step")} recorded on ${esc(r.host)}</div><h2>Name this flow</h2>
      <input class="field" id="recName" maxlength="60" spellcheck="false" value="${esc(ui.rec.defaultName || "")}" aria-label="Flow name" style="margin-top:8px">
      <div class="pair"><button class="btn" data-act="recDiscard">Discard</button><button class="btn-main" style="margin:0;height:44px" data-act="recSave">Save</button></div></div>`;
  }
  const m = ui.mtg;
  if (m && m.isMeet) {
    return `<div class="card"><div class="kicker">Google Meet call</div><h2>Meeting notes</h2>
      ${m.asked ? `<div class="note accent"><b>${esc(m.askClient || "Your AI app")} asked to take notes on this call.</b></div>` : ""}
      ${m.blocked ? `<div class="note red">meet.google.com is blocked for AI in your site rules.</div>` : `<button class="btn-main" data-act="mtgStart" ${m.canStart ? "" : "disabled"}>Take notes</button>
      <div class="inline"><span class="t"><b>Tell everyone in the chat</b><span class="quote">${m.chatNote ? `“${esc(m.noteText)}”` : "Nobody is told. Recording people may need their consent."}</span>${m.chatNote ? ` <button class="link" data-act="settings" data-sec="meeting">Edit</button>` : ""}</span>${sw("toggleTell", m.chatNote, "Tell everyone in the chat")}</div>
      ${m.shortcut ? `<div class="note muted">Or press ${esc(m.shortcut)} on the call.</div>` : ""}`}</div>`;
  }
  if (ui.tab && ui.tab.web) {
    const rule = siteRule();
    const [, label, line] = RULES.find((x) => x[0] === (rule ? rule.mode : ""));
    return `<div class="card"><div class="kicker">This tab</div><h2>${esc(ui.tab.host)}</h2>
      <button class="row site-row" data-go="rule"><span class="t"><b>AI on this site</b><small class="${rule && rule.mode === "block" ? "red" : ""}">${line}</small></span><span class="v">${label}</span><span class="chev">›</span></button>
      ${ui.rec && ui.rec.canRecord ? `<button class="btn" data-act="recStart">Record a flow</button>` : ""}</div>`;
  }
  return `<div class="card"><div class="kicker">This tab</div><h2>Chrome page</h2><div class="line">Otter works on websites. Open one to use it here.</div></div>`;
}

function home() {
  const p = ui.pairing;
  const [tone, label] = STATUS[p.state] || STATUS.idle;
  const attn = ATTN[p.state] || (p.required && !p.hasCode ? ATTN.unpaired : null);
  const s = ui.settings;
  const auto = s.approvalMode === "auto";
  const speed = C.speedOf(s);
  const flows = (ui.rec && ui.rec.flows) || [];
  const last = ui.mtg && ui.mtg.status && ui.mtg.status.last;
  const err = ui.error && Date.now() < ui.error.until ? `<div class="note red" style="margin:-4px 4px 12px">${esc(ui.error.text)}</div>` : "";
  return `<div class="head"><img src="icons/icon48.png" alt=""><b>OtterBridge</b>
      <button class="status" data-tone="${tone}" data-go="conn"><span class="dot"></span>${label}</button></div>
    ${attn ? `<button class="attn" data-go="conn"><span class="t"><b>${attn[0]}</b><span>${attn[1]}</span></span><span class="chev">›</span></button>` : ""}
    ${card()}${err}
    <div class="group">
      <div class="row"><span class="t"><b>Full Auto</b><small class="${auto ? "amber" : ""}">${auto ? "On: no approval prompts" : "Asks before buy, pay, send, delete"}</small></span>${sw("toggleAuto", auto, "Full Auto", true)}</div>
      <div class="row wide"><span class="t"><b>Speed</b><small>${SPEED_LINE[speed]}</small></span>
        <div class="seg" role="group" aria-label="Speed">${["watch", "fast", "instant"].map((k) => `<button data-speed="${k}" aria-pressed="${speed === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div></div>
    </div>
    <div class="group">
      <button class="row" data-go="flows"><span class="t"><b>Saved flows</b><small class="one">Replay a task you did once</small></span><span class="v">${flows.length}</span><span class="chev">›</span></button>
      <button class="row" data-go="meetings"><span class="t"><b>Meetings</b><small class="one">${last ? `Last: ${esc(last.title)} · ${last.minutes} min${last.pending ? " · saving" : ""}` : "Notes from your Google Meet calls"}</small></span><span class="chev">›</span></button>
      <button class="row" data-go="browser"><span class="t"><b>This browser</b><small class="one">${esc(ui.profile.stored ? `${ui.profile.stored}${ui.profile.email ? ` · ${ui.profile.email}` : ""}` : ui.profile.email || "Name this Chrome profile")}</small></span><span class="chev">›</span></button>
    </div>
    <div class="foot"><button class="link" data-act="settings">Settings</button></div>`;
}

// ----- Pushed screens -----
const SCREENS = {
  conn() {
    const p = ui.pairing;
    const [tone, label] = STATUS[p.state] || STATUS.idle;
    const needsCode = p.required && (ui.editingCode || !p.hasCode || p.state === "mismatch");
    const paired = p.required && p.hasCode && !needsCode;
    const sub = p.required
      ? (p.computerOff ? ["amber", "Off for this computer (another profile turned it off)"] : ["green", "On: only apps with the code can use this browser"])
      : ["", "Off: any app on this computer can connect"];
    const err = ui.error && Date.now() < ui.error.until ? `<p class="hint red">${esc(ui.error.text)}</p>` : "";
    return `${back()}<h2 class="ptitle">Connection</h2>
      <div class="group">
        <div class="row"><span class="t"><b>Status</b><small class="${tone === "bad" ? "red" : tone === "warn" ? "amber" : ""}">${label}</small></span></div>
        <div class="row"><span class="t"><b>Require pairing</b><small class="${sub[0]}">${sub[1]}</small></span>${sw("togglePairing", p.required, "Require pairing")}</div>
      </div>
      ${needsCode ? `<div class="stack"><input class="field mono" id="pairCode" maxlength="40" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Pairing code">
        <button class="btn-main" data-act="pair">Pair</button></div>
        <p class="hint">Ask your AI to pair this browser to see the code, or copy it from a profile that's paired already.</p>` : ""}
      ${paired ? (ui.revealCode
        ? `<div class="reveal"><code class="mono">${esc(ui.revealCode)}</code><button class="btn small" data-act="copyCode">Copy</button></div>
           <p class="hint">Paste it in another Chrome profile's Otter to pair that one too. <button class="link" data-act="hideCode">Hide</button></p>`
        : `<div class="pair" style="margin-top:0"><button class="btn" data-act="showCode">Show code</button><button class="btn" data-act="changeCode">Change code</button></div>`) : ""}
      ${err}`;
  },
  rule() {
    if (!ui.tab || !ui.tab.web) return `${back()}<h2 class="ptitle">Site rules</h2><p class="hint">Open a website to set a rule for it.</p>`;
    const rule = siteRule();
    const cur = rule ? rule.mode : "";
    const from = rule && rule.pattern !== ui.tab.pattern ? `<p class="hint">This comes from the rule for ${esc(rule.pattern)}; change that one in Settings › Safety.</p>` : "";
    return `${back()}<h2 class="ptitle">AI on ${esc(ui.tab.host)}</h2>
      <div class="group" role="radiogroup">${RULES.map(([k, l, d]) => `<button class="opt" role="radio" aria-checked="${cur === k}" data-rule="${k}"><span class="radio"></span><span><b>${l}</b><span>${d}</span></span></button>`).join("")}</div>
      ${from}<p class="hint">Covers the site and its subdomains. Only you can set these; no AI tool can. All rules: Settings › Safety.</p>`;
  },
  flows() {
    const flows = (ui.rec && ui.rec.flows) || [];
    if (!flows.length) {
      return `${back()}<h2 class="ptitle">Saved flows</h2><div class="card empty"><b>No flows yet</b><span>On any website, press Record a flow and do the task once. Your AI can then repeat it with new values.</span></div>`;
    }
    return `${back()}<h2 class="ptitle">Saved flows</h2>
      <div class="group">${flows.map((f) => `<div class="row"><span class="t"><b>${esc(f.name)}</b><small class="one">${plural(f.steps, "step")}${f.startUrl ? ` · ${esc(f.startUrl)}` : ""}</small></span><button class="x" data-delflow="${esc(f.name)}" aria-label="Delete ${esc(f.name)}">✕</button></div>`).join("")}</div>
      <p class="hint">Ask your AI to run one by name: “run ${esc(flows[0].name)}”.</p>`;
  },
  meetings() {
    const list = ui.recent;
    const rows = Array.isArray(list) && list.length
      ? `<div class="group">${list.map((m) => `<button class="row" data-act="mtgOpen" data-id="${esc(m.id)}"><span class="t"><b>${esc(m.title)}</b><small class="one">${esc(m.when)}${m.minutes != null ? ` · ${m.minutes} min` : ""}${m.summary ? " · summary saved" : ""}</small></span><span class="v">Open</span></button>`).join("")}</div>`
      : list && list.error ? `<p class="hint">${esc(list.error)}</p>`
        : Array.isArray(list) ? `<div class="card empty"><b>No meetings yet</b><span>On a Google Meet call, open Otter and press Take notes.</span></div>` : `<p class="hint">Loading…</p>`;
    return `${back()}<h2 class="ptitle">Meetings</h2>${rows}
      <button class="btn" style="width:100%" data-act="mtgOpen">Open meetings folder</button>
      <p class="hint">Ask your AI: “summarise my last meeting”. Change where they're saved, and how long they're kept, in Settings › Meeting notes.</p>`;
  },
  browser() {
    return `${back()}<h2 class="ptitle">This browser</h2>
      <label class="hint" for="profileName" style="display:block;margin:0 4px 6px">Profile name: what your AI app calls this Chrome profile</label>
      <input class="field" id="profileName" maxlength="40" value="${esc(ui.profile.stored || "")}" placeholder="${esc(ui.profile.fallback || "e.g. Work")}">
      <p class="hint">${ui.profile.email ? `Signed in to Chrome as ${esc(ui.profile.email)}.` : "Not signed in to Chrome."}</p>`;
  },
};

// ----- Render (skipped while you're typing, unless asked) -----
let lastHtml = "";
let lastScreen = "";
function render(force) {
  const html = ui.screen === "home" ? home() : SCREENS[ui.screen]();
  const a = document.activeElement;
  const typing = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && $("app").contains(a);
  if (!force && (html === lastHtml || (typing && ui.screen === lastScreen))) return;
  const keep = typing && ui.screen === lastScreen ? { id: a.id, value: a.value } : null;
  lastHtml = html;
  lastScreen = ui.screen;
  $("app").innerHTML = html;
  if (keep && keep.id && $(keep.id)) { $(keep.id).value = keep.value; $(keep.id).focus(); }
}

// ----- Live state -----
async function refresh(force) {
  const [pairing, rec, mtg] = await Promise.all([
    send("pairingStatus"),
    ui.tab ? send("rec:popup", { tabId: ui.tab.id }) : Promise.resolve(null),
    ui.tab ? send("mtg:popup", { tabId: ui.tab.id }) : Promise.resolve(null),
  ]);
  if (pairing && !pairing.error && pairing.state) ui.pairing = pairing;
  if (rec && !rec.error && rec.rec) ui.rec = rec;
  if (mtg && !mtg.error && mtg.status) {
    const tell = ui.mtg && ui.mtg.tellTouched ? ui.mtg.chatNote : mtg.chatNote;
    ui.mtg = { ...mtg, chatNote: tell, tellTouched: !!(ui.mtg && ui.mtg.tellTouched) };
  }
  render(force);
}

async function loadRecent() {
  const r = await send("mtg:recent");
  ui.recent = r.error ? { error: r.error } : (r.meetings || []).map((m) => ({
    ...m,
    when: m.started ? new Date(m.started).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "",
  }));
  render(true);
}

// ----- Actions -----
async function saveSettings(change) {
  const s = await C.load(); // fresh: the settings page may have changed something
  ui.settings = { ...s, ...change(s) };
  await C.save(ui.settings);
  render(true);
}
const ACT = {
  toggleAuto: () => saveSettings((s) => ({ approvalMode: s.approvalMode === "auto" ? "ask" : "auto" })),
  toggleTell: async () => {
    if (!ui.mtg) return;
    ui.mtg.chatNote = !ui.mtg.chatNote;
    ui.mtg.tellTouched = true;
    const on = ui.mtg.chatNote;
    await saveSettings(() => ({ meetingChatNote: on })); // the default next time too
  },
  settings: (el) => {
    const hash = el.dataset.sec ? `#${el.dataset.sec}` : "";
    chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
    window.close();
  },
  mtgStart: async () => {
    const r = await send("mtg:start", { tabId: ui.tab.id, chatNote: !!(ui.mtg && ui.mtg.chatNote) });
    if (r.error) flash(r.error);
    refresh(true);
  },
  mtgStop: async () => {
    const r = await send("mtg:stop");
    if (r.error) flash(r.error);
    else toast(`Saved${r.title ? `: ${r.title}` : ""}${r.minutes != null ? ` · ${r.minutes} min` : ""}`);
    refresh(true);
  },
  mtgOpen: async (el) => {
    const r = await send("mtg:open", { id: el.dataset.id || "" });
    if (r.error) flash(r.error);
    else toast("Opened in your file manager (it may be behind this window).");
  },
  recStart: async () => { const r = await send("rec:start", { tabId: ui.tab.id }); if (r.error) flash(r.error); refresh(true); },
  recStop: async () => { const r = await send("rec:stop"); if (r.error) flash(r.error); refresh(true); },
  recDiscard: async () => { await send("rec:discard"); refresh(true); },
  recSave: async () => {
    const name = $("recName") ? $("recName").value.trim() : "";
    let r = await send("rec:save", { name });
    if (r.exists) {
      if (!confirm(`A flow named "${r.name}" exists. Replace it?`)) return;
      r = await send("rec:save", { name, replace: true });
    }
    if (r.error) flash(r.error);
    else toast(`Saved “${(r.flow && r.flow.name) || name}”`);
    refresh(true);
  },
  togglePairing: async () => {
    const on = !ui.pairing.required;
    ui.editingCode = false;
    ui.pairing = { ...ui.pairing, required: on, hasCode: on && ui.pairing.hasCode };
    render(true);
    await send("setRequirePairing", { on });
    refresh(true);
  },
  pair: async () => {
    const input = $("pairCode");
    const code = C.normalizePairingCode(input ? input.value : "");
    if (!code) { flash("That doesn't look like a pairing code."); return; }
    const { pairingCode: old } = await chrome.storage.local.get("pairingCode");
    if (old === code) await send("retryPairing");
    else await chrome.storage.local.set({ pairingCode: code });
    ui.editingCode = false;
    toast("Pairing…");
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 250));
      await refresh(true);
      if (["connected", "open", "mismatch", "refused"].includes(ui.pairing.state)) break;
    }
    if (ui.pairing.state === "connected") toast("Paired. Your AI app can use this browser.");
    else if (ui.pairing.state === "idle") toast("Saved. It connects when your AI app runs.");
  },
  showCode: async () => {
    const { pairingCode } = await chrome.storage.local.get("pairingCode");
    ui.revealCode = pairingCode ? pairingCode.match(/.{4}/g).join("-") : "";
    render(true);
  },
  hideCode: () => { ui.revealCode = ""; render(true); },
  copyCode: async () => {
    try { await navigator.clipboard.writeText(ui.revealCode); toast("Copied"); } catch (_) { toast("Select the code and copy it"); }
  },
  changeCode: () => { ui.editingCode = true; render(true); setTimeout(() => $("pairCode") && $("pairCode").focus(), 0); },
};

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t || !$("app").contains(t)) return;
  const d = t.dataset;
  if (d.go) {
    ui.screen = d.go;
    ui.error = null;
    ui.revealCode = "";
    if (d.go === "meetings") { ui.recent = null; loadRecent(); }
    render(true);
    window.scrollTo(0, 0);
    return;
  }
  if (d.speed) { await saveSettings((s) => C.applySpeed(d.speed, s)); return; }
  if (d.rule !== undefined) {
    const pattern = ui.tab.pattern;
    if (!pattern) return;
    await saveSettings((s) => ({
      siteRules: [...s.siteRules.filter((r) => r.pattern !== pattern), ...(d.rule ? [{ pattern, mode: d.rule }] : [])],
    }));
    return;
  }
  if (d.delflow) {
    const name = d.delflow;
    const flow = await send("flows:get", { name });
    const r = await send("flows:delete", { name });
    if (r.error) { flash(r.error); return; }
    toast(`Deleted “${name}”`, flow && flow.name ? () => send("flows:restore", { flow }) : null);
    refresh(true);
    return;
  }
  if (d.act && ACT[d.act]) ACT[d.act](t);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.id === "pairCode") ACT.pair();
  if (e.target.id === "recName") ACT.recSave();
});
document.addEventListener("change", (e) => {
  if (e.target.id === "profileName") {
    const v = e.target.value.trim();
    chrome.storage.local.set({ profileName: v });
    ui.profile.stored = v;
    ui.profile.name = v || ui.profile.fallback;
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes[C.KEY]) { ui.settings = C.normalize(changes[C.KEY].newValue); render(); }
});

// ----- Start -----
(async () => {
  ui.settings = await C.load();
  try {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (t) {
      let u = null;
      try { u = new URL(t.url); } catch (_) {}
      const web = !!u && (u.protocol === "http:" || u.protocol === "https:");
      ui.tab = { id: t.id, url: t.url, web, host: web ? u.hostname : "", pattern: web ? C.normalizeSitePattern(u.hostname.replace(/^www\./, "")) : "" };
    }
  } catch (_) {}
  const { profileName } = await chrome.storage.local.get("profileName");
  let email = "";
  try { email = (await new Promise((r) => chrome.identity.getProfileUserInfo({ accountStatus: "ANY" }, r))).email || ""; } catch (_) {}
  const fallback = email ? email.split("@")[0] : "";
  ui.profile = { stored: profileName || "", name: profileName || fallback, fallback, email };
  await refresh(true);
  setInterval(() => refresh(), 600);
})();
