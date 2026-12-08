// Meeting notes on the server: the pieces the extension sends are written to
// a folder people can find (Documents\OtterBridge Meetings by default; here a
// temp folder via OTTERBRIDGE_MEETINGS_DIR), one readable folder per meeting
// with transcript.txt on top and the machine files under data\ — in order,
// resends skipped, bad data refused with a fatal ack. The settings page can
// move the folder, set an age limit and open folders (meeting_ctl). Cleanup
// deletes false starts, old sound and (if asked) old meetings — only folders
// it made. meeting_notes reaches the extension's recorder; meetings reads
// transcripts and screen pictures back and saves summaries. The meeting's
// words never reach the audit log.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { useTempHome, connectFakeExtension, httpTransport } from "./_ext.mjs";

const HOME = useTempHome();
process.env.OTTERBRIDGE_WS_PORT ??= "18765";
const WS_PORT = Number(process.env.OTTERBRIDGE_WS_PORT);
const ROOT = mkdtempSync(join(tmpdir(), "otter-meetings-"));
process.env.OTTERBRIDGE_MEETINGS_DIR = ROOT; // the default folder, for the spawned server
process.env.OTTERBRIDGE_NO_OPEN = "1"; // "open folder" says which, opens nothing

let pass = 0, fail = 0;
const ok = (n, c, e = "") => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n} ${e}`); } };
const firstText = (r) => r.content.find((c) => c.type === "text")?.text ?? "";
const J = JSON.stringify;
const index = () => JSON.parse(readFileSync(join(HOME, "meetings-index.json"), "utf-8"));

const ID = "2026-12-08-153012-abc-defg-hij";
const DIR = join(ROOT, "2026-12-08 15.30 Launch sync");
const SECRET = `budget-${randomBytes(5).toString("hex")}`; // said in the meeting: never in the audit log
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const DAY = 86400000;

// ----- the fake extension -----
const seen = [];
let status = { state: "idle", last: null };
function ext(action, p) {
  seen.push({ action, p });
  switch (action) {
    case "get_approval_mode": return { mode: "ask" };
    case "meeting_request": return { state: "waiting", tabId: 5, code: "abc-defg-hij", title: "Launch sync", shortcut: "Alt+Shift+N", calls: 1 };
    case "meeting_status": return status;
    case "meeting_stop":
      return { state: "saved", id: ID, title: "Launch sync", minutes: 42, lines: 2, chat: 0, screens: 1, pending: 0, warnings: [] };
    default: throw new Error(`Unknown action: ${action}`);
  }
}

const acks = new Map();
let n = 0;
async function send(ws, type, piece) {
  const id = ++n;
  ws.send(J({ type, n: id, ...piece }));
  for (let i = 0; i < 150 && !acks.has(id); i++) await sleep(20);
  return acks.get(id) || { timeout: true };
}
const piece = (ws, p) => send(ws, "meeting", p);
const control = (ws, p) => send(ws, "meeting_ctl", p);

const webp = (tag) => {
  const body = Buffer.from(`VP8 ${tag}`);
  const b = Buffer.alloc(12 + body.length);
  b.write("RIFF", 0, "latin1");
  b.writeUInt32LE(4 + body.length, 4);
  b.write("WEBP", 8, "latin1");
  body.copy(b, 12);
  return b.toString("base64");
};

async function main() {
  const proc = spawn("node", ["dist/index.js"], {
    cwd: process.cwd(),
    env: { ...process.env, BROWSER_AGENT_GATE: "elicit", BROWSER_AGENT_GATE_FALLBACK: "deny" },
    stdio: ["ignore", "ignore", "ignore"],
  });
  try {
    await sleep(1200);
    const fx = await connectFakeExtension(WS_PORT, {
      onCommand: ext,
      onTyped: (m) => { if (m.type === "meeting_ack" || m.type === "meeting_ctl_ack") acks.set(m.n, m); },
    });
    const ws = fx.ws;
    await sleep(200);
    ok("the server says it saves meeting notes", fx.received.includes("features"), J(fx.received));

    // ===== where meetings go =====
    let c = await control(ws, { op: "get" });
    ok("settings: the default folder, no age limit, sound kept 30 days", c.ok && c.result.folder === ROOT && c.result.custom === false && c.result.maxAgeDays === 0 && c.result.audioDays === 30, J(c));

    // ===== writing =====
    let a = await piece(ws, { op: "begin", id: ID, meta: { title: "Launch sync", code: "abc-defg-hij", startedAt: iso(42 * 60000), profile: "Work", startedBy: "popup", evil: "x" } });
    ok("begin: acknowledged", a.ok === true, J(a));
    ok("begin: a readable folder, with data\\ and screens\\", existsSync(join(DIR, "data")) && existsSync(join(DIR, "screens")), readdirSync(ROOT).join());
    ok("...listed in the index", index()[ID] === DIR, J(index()));
    const meta = JSON.parse(readFileSync(join(DIR, "data", "meeting.json"), "utf-8"));
    ok("data\\meeting.json has the details, nothing unknown", meta.title === "Launch sync" && meta.profile === "Work" && meta.evil === undefined && meta.v === 1, J(meta));
    ok("transcript.txt starts with the title", readFileSync(join(DIR, "transcript.txt"), "utf-8").startsWith("Launch sync\n"));

    await piece(ws, { op: "audio", id: ID, stream: "call", seq: 1, data: Buffer.from("one-").toString("base64") });
    await piece(ws, { op: "audio", id: ID, stream: "call", seq: 2, data: Buffer.from("two").toString("base64") });
    const again = await piece(ws, { op: "audio", id: ID, stream: "call", seq: 2, data: Buffer.from("two").toString("base64") });
    await piece(ws, { op: "audio", id: ID, stream: "mic", seq: 1, data: Buffer.from("me").toString("base64") });
    ok("sound pieces are appended in order; a resent piece is skipped (but acknowledged)",
      readFileSync(join(DIR, "data", "call-sound.webm"), "utf-8") === "one-two" && again.ok === true);
    ok("the mic has its own file", readFileSync(join(DIR, "data", "my-mic.webm"), "utf-8") === "me");

    a = await piece(ws, { op: "screen", id: ID, seq: 1, t: 65000, data: webp("slide1") });
    ok("a screen picture is saved under its number and time", a.ok && existsSync(join(DIR, "screens", "0001-00-01-05.webp")), J(a));
    a = await piece(ws, { op: "screen", id: ID, seq: 2, t: 70000, data: Buffer.from("<svg onload=alert(1)>").toString("base64") });
    ok("...only WebP (anything else is refused for good)", a.ok === false && a.fatal === true, J(a));

    const lines = [
      { t: 1000, who: "Aisyah", text: `Let's move the launch to Friday, the ${SECRET} is fine.` },
      { t: 5000, who: "You", text: "Works for me." },
    ];
    await piece(ws, { op: "lines", id: ID, file: "captions", seq: 1, lines });
    await piece(ws, { op: "lines", id: ID, file: "captions", seq: 1, lines });
    await piece(ws, { op: "lines", id: ID, file: "chat", seq: 1, lines: [{ t: 9000, who: "", text: "Slides: example.com/deck" }] });
    const cap = readFileSync(join(DIR, "data", "captions.jsonl"), "utf-8").trim().split("\n");
    ok("caption lines are written once (resend skipped)", cap.length === 2 && JSON.parse(cap[0]).who === "Aisyah", J(cap));
    const txt = readFileSync(join(DIR, "transcript.txt"), "utf-8");
    ok("transcript.txt gets readable lines as they arrive, chat marked",
      txt.includes("[00:00:01] Aisyah: Let's move the launch") && txt.includes("[00:00:05] You: Works for me.") && txt.includes("[00:00:09] (chat) Slides: example.com/deck") && txt.split("Works for me.").length === 2, txt);

    await piece(ws, { op: "meta", id: ID, meta: { endedAt: iso(0), speakers: ["Aisyah", "You"], counts: { lines: 2, screens: 1 }, warnings: ["Captions were off for a bit."], chatNote: { posted: true, text: "Hi all, Claude Code is taking notes.", extra: 1 } } });
    const meta2 = JSON.parse(readFileSync(join(DIR, "data", "meeting.json"), "utf-8"));
    ok("meta merges into meeting.json", meta2.endedAt && meta2.title === "Launch sync" && J(meta2.speakers) === J(["Aisyah", "You"]) && meta2.counts.lines === 2, J(meta2));
    ok("...including what the chat note said", J(meta2.chatNote) === J({ posted: true, text: "Hi all, Claude Code is taking notes." }), J(meta2.chatNote));

    for (const bad of ["../../evil", "2026-12-08-153012-abc-defg-hij/../x", "", "2026-12-08-153012-ABC-defg-hij"]) {
      a = await piece(ws, { op: "begin", id: bad, meta: {} });
      ok(`a bad meeting id is refused for good (${J(bad)})`, a.ok === false && a.fatal === true, J(a));
    }
    ok("...and nothing was written anywhere else", !existsSync(join(HOME, "evil")) && readdirSync(ROOT).join() === "2026-12-08 15.30 Launch sync", readdirSync(ROOT).join());
    a = await piece(ws, { op: "nope", id: ID });
    ok("an unknown piece is refused for good", a.ok === false && a.fatal === true);
    a = await piece(ws, { op: "audio", id: ID, stream: "../x", seq: 3, data: "AAAA" });
    ok("an unknown sound stream is refused", a.ok === false && a.fatal === true);
    a = await piece(ws, { op: "audio", id: "2026-01-01-000000-zzz-zzzz-zzz", stream: "call", seq: 1, data: "AAAA" });
    ok("a piece of a meeting that doesn't exist (deleted) is dropped, not recreated", a.ok === false && a.fatal === true && Object.keys(index()).length === 1, J(a));

    // A meeting in the same minute with the same title gets its own folder.
    const ID2 = "2026-12-08-153055-abc-defg-hij";
    await piece(ws, { op: "begin", id: ID2, meta: { title: "Launch sync", startedAt: iso(41 * 60000) } });
    ok("two meetings in one minute: \"… (2)\"", index()[ID2] === `${DIR} (2)`, J(index()));
    await piece(ws, { op: "lines", id: ID2, file: "captions", seq: 1, lines: [{ t: 1000, who: "Ben", text: "Second one" }] });
    await piece(ws, { op: "meta", id: ID2, meta: { endedAt: iso(40 * 60000) } });
    const tricky = "2026-12-08-160000-abc-defg-hij";
    await piece(ws, { op: "begin", id: tricky, meta: { title: 'a/b\\c:d*e?"f<g>h|i  .  ', startedAt: iso(30 * 60000) } });
    ok("a title becomes a safe folder name", index()[tricky] === join(ROOT, "2026-12-08 16.00 a b c d e f g h i"), index()[tricky]);
    await piece(ws, { op: "lines", id: tricky, file: "captions", seq: 1, lines: [{ t: 1, who: "A", text: "x" }] });
    await piece(ws, { op: "meta", id: tricky, meta: { endedAt: iso(29 * 60000) } });

    // ===== cleanup =====
    // A false start: 20 seconds, nothing said, ended 3 minutes ago.
    const EMPTY = "2026-12-08-170000-emp-tyme-etg";
    await piece(ws, { op: "begin", id: EMPTY, meta: { title: "Oops", startedAt: iso(200000) } });
    await piece(ws, { op: "audio", id: EMPTY, stream: "call", seq: 1, data: "AAAA" });
    await piece(ws, { op: "meta", id: EMPTY, meta: { endedAt: iso(180000) } });
    // An old meeting: its sound is past 30 days.
    const OLD = "2026-10-01-090000-old-meet-ing";
    await piece(ws, { op: "begin", id: OLD, meta: { title: "Old one", startedAt: iso(40 * DAY + 3600000) } });
    await piece(ws, { op: "audio", id: OLD, stream: "call", seq: 1, data: Buffer.from("old sound").toString("base64") });
    await piece(ws, { op: "lines", id: OLD, file: "captions", seq: 1, lines: [{ t: 0, who: "Ben", text: "Old words" }] });
    await piece(ws, { op: "meta", id: OLD, meta: { endedAt: iso(40 * DAY) } });
    // A folder the user made in there: never touched.
    mkdirSync(join(ROOT, "My own notes"));
    writeFileSync(join(ROOT, "My own notes", "keep.txt"), "mine");

    // ===== the tools =====
    const cl = new Client({ name: "meeting-test", version: "1.0.0" });
    await cl.connect(await httpTransport());
    const call = (name, args = {}) => cl.callTool({ name, arguments: args });
    await sleep(300);
    ok("once the AI app has connected, the heartbeat names it (for the chat note)", J(fx.clientLists.at(-1)) === J(["meeting-test"]), J(fx.clientLists));

    let r = await call("meetings", { action: "list" }); // runs the cleanup
    const list = JSON.parse(firstText(r));
    const OLD_DIR = join(ROOT, "2026-10-01 09.00 Old one");
    ok("a false start (under a minute, nothing said) is deleted", !existsSync(join(ROOT, "2026-12-08 17.00 Oops")) && !index()[EMPTY] && !list.some((m) => m.id === EMPTY), readdirSync(ROOT).join());
    ok("sound older than 30 days is deleted, the transcript kept",
      !existsSync(join(OLD_DIR, "data", "call-sound.webm")) && existsSync(join(OLD_DIR, "transcript.txt")) &&
      !!JSON.parse(readFileSync(join(OLD_DIR, "data", "meeting.json"), "utf-8")).audioDeletedAt);
    ok("list: newest first, with what was saved and where", list[0].id === tricky && list.find((m) => m.id === ID)?.transcript_lines === 2 && list.find((m) => m.id === ID)?.folder === DIR && list.at(-1).id === OLD && list.at(-1).sound === false, J(list.map((m) => m.id)));
    ok("a folder the user made is left alone", readFileSync(join(ROOT, "My own notes", "keep.txt"), "utf-8") === "mine");

    r = await call("meeting_notes", { action: "start" });
    const req = seen.find((s) => s.action === "meeting_request");
    ok("start asks the extension, saying which app asks", req && req.p.client === "meeting-test" && typeof req.p.agentId === "string", J(req));
    ok("start tells the AI the user must click Otter (and the shortcut)", !r.isError && /click the Otter icon/.test(firstText(r)) && firstText(r).includes("Alt+Shift+N") && /can't start it yourself/.test(firstText(r)), firstText(r));

    status = { state: "recording", id: ID, title: "Launch sync", minutes: 12, lines: 40, chat: 1, screens: 6, captions: "on", mic: "ready", micMuted: "muted", warnings: ["x"], chatNote: { posted: true } };
    r = await call("meeting_notes", { action: "status" });
    const st = JSON.parse(firstText(r));
    ok("status: minutes, lines, pictures, mic, folder", st.state === "recording" && st.transcript_lines === 40 && st.screen_pictures === 6 && /muted in Meet/.test(st.your_mic) && st.chat_note === "posted" && st.folder === DIR, J(st));

    r = await call("meeting_notes", { action: "stop" });
    const stop = JSON.parse(firstText(r));
    ok("stop: saved, with the folder and what to do next", stop.stopped === true && stop.folder === DIR && stop.next.includes(ID) && stop.next.includes("save_summary"), J(stop));

    r = await call("meetings", { action: "read", id: ID });
    const tr = firstText(r);
    ok("read: the transcript, as timed lines", tr.includes('Transcript of "Launch sync"') && tr.includes("[00:00:01] Aisyah: Let's move the launch") && tr.includes("[00:00:05] You: Works for me.") && tr.includes('"You" is the person'), tr);
    r = await call("meetings", { action: "read", id: ID, part: "chat" });
    ok("read chat", firstText(r).includes("[00:00:09] Slides: example.com/deck"), firstText(r));
    r = await call("meetings", { action: "read", id: ID, part: "screens" });
    const img = r.content.find((x) => x.type === "image");
    ok("read screens: the pictures as images, with their times", img && img.mimeType === "image/webp" && Buffer.from(img.data, "base64").subarray(8, 12).toString() === "WEBP" && r.content.some((x) => x.type === "text" && x.text.includes("[00:01:05]")), J(r.content.map((x) => x.type)));
    r = await call("meetings", { action: "read", id: ID, part: "info" });
    ok("read info: details and file sizes", JSON.parse(firstText(r)).file_bytes["data/call-sound.webm"] === 7, firstText(r));

    r = await call("meetings", { action: "save_summary", id: ID, summary: "## Decisions\n- Launch moves to Friday" });
    const sum = readFileSync(join(DIR, "summary.md"), "utf-8");
    ok("save_summary: summary.md next to the transcript, titled", !r.isError && sum.startsWith("# Launch sync\n\n## Decisions") && firstText(r).includes("summary.md"), sum);
    r = await call("meetings", { action: "list" });
    ok("...and list says it has one", JSON.parse(firstText(r)).find((m) => m.id === ID)?.summary === true);
    r = await call("meetings", { action: "save_summary", id: ID });
    ok("save_summary without a summary is an error", r.isError === true);

    r = await call("meetings", { action: "read", id: "2026-01-01-000000-aaa-bbbb-ccc" });
    ok("an unknown meeting is an error", r.isError === true && /No saved meeting/.test(firstText(r)), firstText(r));
    r = await call("meetings", { action: "read", id: "../meetings" });
    ok("a path as an id is an error", r.isError === true);

    const tools = (await cl.listTools()).tools;
    const def = (x) => tools.find((t) => t.name === x);
    ok("neither meeting tool claims read-only (save_summary writes)", def("meetings")?.annotations?.readOnlyHint === false && def("meeting_notes")?.annotations?.readOnlyHint === false);

    // ===== the settings page =====
    const MINE = join(mkdtempSync(join(tmpdir(), "otter-mine-")), "Team meetings");
    c = await control(ws, { op: "set", folder: `"${MINE}"` });
    ok("set: a folder of the user's own (quotes from a pasted path dropped), made if missing", c.ok && c.result.folder === MINE && c.result.custom === true && existsSync(MINE), J(c));
    const ID3 = "2026-12-09-101500-new-fold-ers";
    await piece(ws, { op: "begin", id: ID3, meta: { title: "In the new place", startedAt: iso(0) } });
    ok("...new meetings go there; earlier ones stay where they are", index()[ID3] === join(MINE, "2026-12-09 10.15 In the new place") && index()[ID] === DIR, J(index()));
    for (const [bad, why] of [["relative\\path", "relative"], [process.platform === "win32" ? "C:\\" : "/", "a whole drive"]]) {
      c = await control(ws, { op: "set", folder: bad });
      ok(`set: ${why} is refused`, c.ok === false && /full folder path|whole drive/.test(c.error), J(c));
    }
    c = await control(ws, { op: "open", id: ID });
    ok("open: a meeting's folder", c.ok && c.result.opened === DIR, J(c));
    c = await control(ws, { op: "open" });
    ok("open: the meetings folder", c.ok && c.result.opened === MINE, J(c));
    c = await control(ws, { op: "set", folder: "" });
    ok("set: empty = back to the default", c.ok && c.result.folder === ROOT && c.result.custom === false, J(c));
    c = await control(ws, { op: "set", maxAgeDays: 30 });
    ok("set: an age limit", c.ok && c.result.maxAgeDays === 30, J(c));
    c = await control(ws, { op: "set", maxAgeDays: -1 });
    ok("...a bad one is refused", c.ok === false, J(c));
    r = await call("meetings", { action: "list" });
    ok("whole meetings past the age limit are deleted, newer ones kept", !existsSync(OLD_DIR) && !index()[OLD] && existsSync(DIR), readdirSync(ROOT).join());
    c = await control(ws, { op: "recent" });
    ok("recent: the newest meetings for the popup (titles and lengths, no words)", c.ok && c.result.meetings[0].id === ID3 && c.result.meetings.some((m) => m.id === ID && m.summary === true && m.minutes === 42) && !JSON.stringify(c.result).includes("Aisyah"), J(c));
    c = await control(ws, { op: "nope" });
    ok("an unknown request is refused", c.ok === false);

    await sleep(300);
    const log = await readFile(join(process.cwd(), "agent_actions.log"), "utf-8");
    ok("the audit log records the meeting, never its words", log.includes(`notes started: ${ID}`) && log.includes(`summary saved: ${ID}`) && !log.includes(SECRET) && !log.includes("Launch moves to Friday"));

    await cl.close();
    console.log(`\n[test] ${pass} passed, ${fail} failed`);
  } finally {
    proc.kill();
  }
  process.exit(fail === 0 ? 0 : 1);
}
main().catch((e) => { console.error("harness error:", e); process.exit(2); });
