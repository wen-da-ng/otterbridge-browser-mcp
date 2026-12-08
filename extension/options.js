// Settings page (OtterBridge design language; every action is in docs/UX.md).
// Four sections: General, Safety, Meeting notes, Cursor & typing. Every change
// saves at once to chrome.storage.sync (content.js / background.js pick it up
// live) and says "Saved". Where meetings go and how long they're kept belong
// to the OtterBridge server, which owns those files: asked of it through the
// background worker. The cursor preview moves with the SAME math as the real
// cursor (config.js).
const C = OtterConfig;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Fine-tune controls. type: range | select | toggle | color.
const SCHEMA = [
  { group: "motion", key: "moveSpeed", label: "Move speed", type: "range", min: 0.25, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) + "×" },
  { group: "motion", key: "curvature", label: "Path curvature", type: "range", min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + "%" },
  { group: "motion", key: "easing", label: "Easing", type: "select", options: [["natural", "Natural"], ["snappy", "Snappy"], ["linear", "Linear"]] },
  { group: "motion", key: "trailSamples", label: "Hover-trail samples", type: "range", min: 4, max: 20, step: 1, fmt: (v) => String(v) },
  { group: "typing", key: "typeSpeed", label: "Typing speed", type: "range", min: 0.25, max: 5, step: 0.05, fmt: (v) => v.toFixed(2) + "×" },
  { group: "typing", key: "thinkingPauses", label: "Thinking pauses", type: "toggle" },
  { group: "scroll", key: "scrollDistance", label: "Scroll distance", type: "range", min: 200, max: 1200, step: 50, fmt: (v) => v + " px" },
  { group: "scroll", key: "scrollJitter", label: "Vary each scroll", type: "toggle" },
  { group: "behavior", key: "cursorVisibility", label: "Show the cursor", type: "select", options: [["active", "While the agent works"], ["always", "Always"], ["off", "Never"]] },
  { group: "behavior", key: "idleDrift", label: "Drift when resting", type: "toggle" },
  { group: "behavior", key: "driftIntensity", label: "Drift amount", type: "range", min: 0, max: 2, step: 0.1, fmt: (v) => v.toFixed(1) + "×", dependsOn: "idleDrift" },
  { group: "appearance", key: "size", label: "Size", type: "range", min: 20, max: 48, step: 1, fmt: (v) => v + " px" },
  { group: "appearance", key: "colorStart", label: "Colour (top)", type: "color" },
  { group: "appearance", key: "colorEnd", label: "Colour (bottom, outline)", type: "color" },
  { group: "appearance", key: "glow", label: "Glow", type: "toggle" },
  { group: "appearance", key: "ripple", label: "Ripple on click", type: "toggle" },
  { group: "appearance", key: "clickPulse", label: "Pulse on click", type: "toggle" },
];
const SPEED_LINE = {
  watch: "Watch: animated, at a human pace", fast: "Fast: animated, quicker",
  instant: "Instant: no animation or typing delay, still real input", custom: "Custom: fine-tuned below, in Cursor & typing",
};

let state = { ...C.DEFAULTS };
const els = {};

// ----- Saving -----
let toastTimer = null;
function toast(text = "Saved") {
  $("toastText").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("on"), 1600);
}
function persist(quiet) {
  state.preset = C.speedOf(state) === "custom" ? "custom" : state.preset;
  C.save(state);
  reflect();
  if (!quiet) toast();
}

// ----- The main switches and Speed -----
function reflect() {
  const sp = C.speedOf(state);
  document.querySelectorAll("#speed button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.speed === sp)));
  $("speedLine").textContent = SPEED_LINE[sp];
  document.querySelectorAll(".sw[data-key]").forEach((b) => b.setAttribute("aria-checked", String(!!state[b.dataset.key])));
  const auto = state.approvalMode === "auto";
  $("fullAuto").setAttribute("aria-checked", String(auto));
  $("autoLine").textContent = auto ? "On: buy, pay, send and delete clicks run without asking you" : "Off: risky clicks ask you first";
  $("autoLine").className = auto ? "amber" : "";
  $("noteEdit").hidden = !state.meetingChatNote;
  if (!state.meetingChatNote) $("noteRow").hidden = true;
  $("noteLine").textContent = state.meetingChatNote
    ? `“${C.chatNoteText(state, "Claude Code")}”`
    : "Off: nobody is told. Recording people may need their consent where you are";
}

function setupMain() {
  document.querySelectorAll("#speed button").forEach((b) => b.addEventListener("click", () => {
    state = C.applySpeed(b.dataset.speed, state);
    syncControls();
    persist();
  }));
  document.querySelectorAll(".sw[data-key]").forEach((b) => b.addEventListener("click", () => {
    state[b.dataset.key] = !state[b.dataset.key];
    persist();
  }));
  $("fullAuto").addEventListener("click", () => {
    state.approvalMode = state.approvalMode === "auto" ? "ask" : "auto";
    persist();
  });
  $("cleanup").addEventListener("click", async () => {
    $("cleanupMsg").textContent = "Closing…";
    let res = null;
    try { res = await chrome.runtime.sendMessage({ type: "closeAgentWindows" }); } catch (e) { res = { error: e.message }; }
    $("cleanupMsg").textContent = res && res.error ? `Couldn't close them: ${res.error}`
      : res && res.closed ? `Closed ${res.closed} agent window${res.closed === 1 ? "" : "s"}.` : "No agent windows were open.";
  });
}

// ----- Pairing (shown here; changed in the popup) -----
async function showPairing() {
  let st = null;
  try { st = await chrome.runtime.sendMessage({ type: "pairingStatus" }); } catch (_) {}
  const line = $("pairLine");
  if (!st) { line.textContent = "Unknown"; return; }
  line.textContent = st.required ? (st.hasCode ? "On: only apps with the pairing code can use this browser" : "On, but no code yet: paste it in the popup")
    : "Off: any app on this computer can connect";
  line.className = st.required && !st.hasCode ? "red" : st.required ? "green" : "";
}

// ----- Fine-tune -----
function makeCtl(item) {
  const row = document.createElement("div");
  row.className = "ctl";
  const label = document.createElement("label");
  label.textContent = item.label;
  label.htmlFor = "c_" + item.key;
  row.appendChild(label);
  let input;
  const valEl = document.createElement("span"); // the value, for sliders
  valEl.className = "val";
  if (item.type === "range") {
    input = document.createElement("input");
    input.type = "range"; input.min = item.min; input.max = item.max; input.step = item.step;
    input.addEventListener("input", () => {
      state[item.key] = parseFloat(input.value);
      valEl.textContent = item.fmt(state[item.key]);
      persist(true); applyDeps();
    });
    input.addEventListener("change", () => toast());
  } else if (item.type === "select") {
    input = document.createElement("select");
    input.className = "field";
    for (const [v, l] of item.options) {
      const o = document.createElement("option"); o.value = v; o.textContent = l; input.appendChild(o);
    }
    input.addEventListener("change", () => { state[item.key] = input.value; persist(); applyDeps(); });
  } else if (item.type === "color") {
    input = document.createElement("input");
    input.type = "color";
    input.addEventListener("input", () => { state[item.key] = input.value; persist(true); });
    input.addEventListener("change", () => toast());
  } else {
    input = document.createElement("button");
    input.className = "sw";
    input.setAttribute("role", "switch");
    input.setAttribute("aria-label", item.label);
    input.addEventListener("click", () => {
      state[item.key] = !state[item.key];
      input.setAttribute("aria-checked", String(state[item.key]));
      persist(); applyDeps();
    });
  }
  input.id = "c_" + item.key;
  if (item.type === "range") row.append(input, valEl);
  else { input.classList.add("wide"); row.append(input); } // switches, dropdowns, colours: on the right edge
  els[item.key] = { input, valEl, row, item };
  return row;
}
function syncControls() {
  for (const key of Object.keys(els)) {
    const { input, valEl, item } = els[key];
    const v = state[key];
    if (item.type === "toggle") input.setAttribute("aria-checked", String(!!v));
    else if (item.type === "range") { input.value = v; valEl.textContent = item.fmt(v); }
    else input.value = v;
  }
  applyDeps();
  reflect();
}
function applyDeps() {
  for (const { row, item } of Object.values(els)) {
    if (item.dependsOn) row.classList.toggle("disabled", !state[item.dependsOn]);
  }
}

// ----- Live cursor preview -----
function setupPreview() {
  const box = $("preview");
  const A = { x: 70, y: 110 }, B = { x: 0, y: 60 };
  function place() {
    B.x = box.getBoundingClientRect().width - 80;
    $("dotA").style.cssText = `left:${A.x}px;top:${A.y}px`;
    $("dotB").style.cssText = `left:${B.x}px;top:${B.y}px`;
  }
  const cur = document.createElement("div");
  cur.style.cssText = "position:absolute;transform-origin:0 0;pointer-events:none;transition:transform .12s ease;";
  box.appendChild(cur);
  place();
  window.addEventListener("resize", place);
  let from = { ...A }, to = { ...B }, start = performance.now(), holding = 0;
  function drawCursor() {
    cur.style.width = state.size + "px"; cur.style.height = state.size + "px";
    cur.style.filter = state.glow ? `drop-shadow(0 0 8px ${state.colorStart})` : "none";
    cur.innerHTML = `<svg viewBox="0 0 24 24" width="${state.size}" height="${state.size}">
      <defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${state.colorStart}"/><stop offset="1" stop-color="${state.colorEnd}"/>
      </linearGradient></defs>
      <path d="M4 2 L4 21 L9.6 16 L12.6 23 L16 21.4 L12.9 15 L20 15 Z" fill="url(#pg)"
        stroke="${state.colorEnd}" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  function ripple(x, y) {
    if (!state.ripple) return;
    const r = document.createElement("div");
    r.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${state.size * .5}px;height:${state.size * .5}px;border:2px solid ${state.colorEnd};border-radius:50%;transform:translate(-50%,-50%);opacity:1;transition:width .45s,height .45s,opacity .45s;pointer-events:none;`;
    box.appendChild(r);
    requestAnimationFrame(() => { r.style.width = state.size * 2.6 + "px"; r.style.height = state.size * 2.6 + "px"; r.style.opacity = "0"; });
    setTimeout(() => r.remove(), 480);
  }
  function loop(now) {
    drawCursor();
    const instant = state.agentSpeed === "fast";
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const dur = instant ? 1 : C.moveDuration(dist, state);
    const k = C.curveFactor(state);
    const ease = C.easingFn(state);
    const mx = (from.x + to.x) / 2 + (to.y - from.y) * k;
    const my = (from.y + to.y) / 2 - (to.x - from.x) * k;
    let t = (now - start) / dur;
    if (t >= 1) {
      t = 1;
      if (!holding) {
        holding = now;
        if (state.clickPulse) { cur.style.transform = "scale(0.82)"; setTimeout(() => (cur.style.transform = "scale(1)"), 130); }
        ripple(to.x + state.size * (4 / 24), to.y + state.size * (2 / 24));
      }
      if (now - holding > 700) { from = { ...to }; to = to.x === B.x ? { ...A } : { ...B }; start = now; holding = 0; }
    }
    const e = ease(Math.min(1, t));
    cur.style.left = (1 - e) ** 2 * from.x + 2 * (1 - e) * e * mx + e * e * to.x + "px";
    cur.style.top = (1 - e) ** 2 * from.y + 2 * (1 - e) * e * my + e * e * to.y + "px";
    requestAnimationFrame(loop);
  }
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(loop);
  else { drawCursor(); cur.style.left = B.x + "px"; cur.style.top = B.y + "px"; }
}

// ----- Site rules -----
const MODES = { ask: ["Ask", "Every action needs your OK"], read: ["Read only", "Look, don't touch"], block: ["Block", "Can't open or read it"] };
function renderSiteRules() {
  const box = $("siteRules");
  const rules = [...(state.siteRules || [])].sort((a, b) => a.pattern.localeCompare(b.pattern));
  if (!rules.length) {
    box.innerHTML = `<div class="srow"><span class="t"><b>No site rules</b><small>Agents may use every site; risky clicks still ask you.</small></span></div>`;
    return;
  }
  box.innerHTML = rules.map((r) => `<div class="srow"><span class="t"><b>${esc(r.pattern)}</b><small class="${r.mode === "block" ? "red" : ""}">${MODES[r.mode][1]} · and its subdomains</small></span>
    <select class="field" data-pattern="${esc(r.pattern)}" aria-label="What AI agents may do on ${esc(r.pattern)}">
      ${Object.entries(MODES).map(([k, [l]]) => `<option value="${k}" ${k === r.mode ? "selected" : ""}>${l}</option>`).join("")}
    </select><button class="x" data-del="${esc(r.pattern)}" aria-label="Remove the rule for ${esc(r.pattern)}">✕</button></div>`).join("");
}
function setupSiteRules() {
  const input = $("sitePattern");
  const err = $("siteErr");
  const showErr = (msg) => { err.textContent = msg; err.hidden = !msg; input.setAttribute("aria-invalid", String(!!msg)); };
  const add = () => {
    const pattern = C.normalizeSitePattern(input.value);
    if (!pattern) {
      showErr(input.value.trim() ? "That isn't a website name. Use something like mybank.com." : "Type a website, e.g. mybank.com.");
      input.focus();
      return;
    }
    showErr("");
    state.siteRules = [...(state.siteRules || []).filter((r) => r.pattern !== pattern), { pattern, mode: $("siteMode").value }];
    input.value = "";
    persist();
    renderSiteRules();
  };
  $("siteAdd").addEventListener("click", add);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
  input.addEventListener("input", () => { if (!err.hidden) showErr(""); });
  $("siteRules").addEventListener("change", (e) => {
    const p = e.target.dataset.pattern;
    if (!p) return;
    state.siteRules = state.siteRules.map((x) => (x.pattern === p ? { pattern: p, mode: e.target.value } : x));
    persist();
    renderSiteRules();
  });
  $("siteRules").addEventListener("click", (e) => {
    const b = e.target.closest("[data-del]");
    if (!b) return;
    state.siteRules = state.siteRules.filter((x) => x.pattern !== b.dataset.del);
    persist();
    renderSiteRules();
  });
  renderSiteRules();
}

// ----- Meeting notes -----
// The microphone is recorded from a hidden page, which can't ask Chrome for
// permission itself, so it's asked for once, here.
async function setupMic() {
  const btn = $("micAllow");
  const out = $("micState");
  const show = (st) => {
    out.textContent = st === "granted" ? "Allowed · only while you're not muted in Meet"
      : st === "denied" ? "Blocked: allow it in Chrome's settings for Otter, then come back"
        : "Not allowed yet. Press Allow, then choose “Allow while visiting the site”";
    out.className = st === "granted" ? "" : "amber";
    btn.hidden = st === "granted";
  };
  let perm = null;
  try { perm = await navigator.permissions.query({ name: "microphone" }); show(perm.state); perm.onchange = () => show(perm.state); }
  catch (_) { show("prompt"); }
  btn.addEventListener("click", async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); show("granted"); }
    catch (_) { show(perm ? perm.state : "denied"); }
  });
}

function setupChatNote() {
  const box = $("chatNoteText");
  const count = $("chatNoteCount");
  box.placeholder = C.MEETING_CHAT_NOTE;
  const counter = () => { count.textContent = box.value.trim() ? `${box.value.length} / ${C.CHAT_NOTE_MAX}.` : "Empty uses the default."; };
  const show = () => { box.value = state.meetingChatNoteText || ""; counter(); };
  show();
  let timer = null;
  box.addEventListener("input", () => {
    counter();
    clearTimeout(timer);
    timer = setTimeout(() => { state.meetingChatNoteText = box.value.slice(0, C.CHAT_NOTE_MAX); persist(); }, 500);
  });
  $("chatNoteDefault").addEventListener("click", () => { state.meetingChatNoteText = ""; persist(); show(); });
  const open = (on) => { $("noteRow").hidden = !on; $("noteEdit").hidden = on || !state.meetingChatNote; if (on) box.focus(); };
  $("noteEdit").addEventListener("click", () => open(true));
  $("noteDone").addEventListener("click", () => open(false));
  return { show, open };
}

async function setupMeetingFolder() {
  const ask = (msg) => chrome.runtime.sendMessage(msg).then((r) => r || {}, (e) => ({ error: e.message }));
  const err = $("folderErr");
  const showErr = (m) => { err.textContent = m || ""; err.hidden = !m; };
  let cur = {};
  const show = (r) => {
    if (r.error) { showErr(r.error); $("folderPath").textContent = "Start your AI app to see where meetings are saved."; return; }
    showErr("");
    cur = r;
    $("folderPath").textContent = r.folder;
    $("folderPath").title = `${r.folder}${r.custom ? "" : " (the default)"}. New meetings go here; earlier ones stay where they are.`;
    document.querySelectorAll("#maxAge button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.age) === (r.maxAgeDays || 0))));
  };
  show(await ask({ type: "mtg:settings", op: "get" }));
  const editing = (on) => { $("folderView").hidden = on; $("folderEdit").hidden = !on; $("folderPath").hidden = on; if (on) { $("folderInput").value = cur.folder || ""; $("folderInput").focus(); } };
  $("folderChange").addEventListener("click", () => editing(true));
  $("folderCancel").addEventListener("click", () => { editing(false); showErr(""); });
  const save = async () => {
    const v = $("folderInput").value.trim();
    const r = await ask({ type: "mtg:settings", op: "set", folder: v === cur.defaultFolder ? "" : v });
    if (r.error) { showErr(r.error); return; }
    editing(false);
    show(r);
    toast();
  };
  $("folderSave").addEventListener("click", save);
  $("folderInput").addEventListener("keydown", (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") editing(false); });
  $("folderOpen").addEventListener("click", async () => {
    const r = await ask({ type: "mtg:open" });
    if (r.error) showErr(r.error); else toast("Opened (it may be behind this window)");
  });
  document.querySelectorAll("#maxAge button").forEach((b) => b.addEventListener("click", async () => {
    const r = await ask({ type: "mtg:settings", op: "set", maxAgeDays: Number(b.dataset.age) });
    if (r.error) showErr(r.error); else { show(r); toast(); }
  }));
}

async function setupShortcut() {
  try {
    const c = (await chrome.commands.getAll()).find((x) => x.name === "meeting-notes");
    $("shortcutLine").textContent = c && c.shortcut ? `${c.shortcut} on the call starts or stops notes` : "Not set. Press Change to pick one (e.g. Alt+Shift+N)";
  } catch (_) {}
  $("shortcutChange").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));
}

// ----- Sidebar: the section in view -----
function setupNav() {
  const links = [...document.querySelectorAll(".side a")];
  const mark = (id) => links.forEach((a) => a.setAttribute("aria-current", String(a.getAttribute("href") === `#${id}`)));
  const io = new IntersectionObserver((entries) => {
    const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (vis) mark(vis.target.id);
  }, { rootMargin: "-20% 0px -60% 0px" });
  document.querySelectorAll("main section").forEach((s) => io.observe(s));
  const go = () => {
    const id = location.hash.slice(1);
    if (id && $(id)) { $(id).scrollIntoView(); mark(id); }
  };
  window.addEventListener("hashchange", go);
  go();
}

// ----- Start -----
(async () => {
  state = await C.load();
  for (const item of SCHEMA) document.querySelector(`[data-group="${item.group}"]`).appendChild(makeCtl(item));
  setupMain();
  setupSiteRules();
  setupMic();
  const note = setupChatNote();
  setupMeetingFolder();
  setupShortcut();
  showPairing();
  syncControls();
  setupPreview();
  $("reset").addEventListener("click", () => {
    // Resets how the cursor behaves and looks — not site rules, Full Auto or meeting settings.
    const keep = {
      siteRules: state.siteRules, approvalMode: state.approvalMode, allowJsEval: state.allowJsEval,
      meetingChatNote: state.meetingChatNote, meetingChatNoteText: state.meetingChatNoteText,
      meetingMic: state.meetingMic, meetingScreens: state.meetingScreens, autoCloseWindows: state.autoCloseWindows,
    };
    state = { ...C.DEFAULTS, ...keep };
    syncControls();
    persist();
  });
  // Changed elsewhere (the popup, another settings tab): show it.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes[C.KEY]) return;
    const next = C.normalize(changes[C.KEY].newValue);
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    syncControls();
    renderSiteRules();
    if (document.activeElement !== $("chatNoteText")) note.show();
  });
  setupNav();
})();
