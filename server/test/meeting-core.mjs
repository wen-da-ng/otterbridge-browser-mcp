// Meeting notes: the pure logic in extension/meet-core.js — Meet call
// addresses, meeting ids, captions turned into transcript lines (Meet grows,
// revises and trims a speaker's caption in place), and when a screen picture
// is kept.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { OtterMeet: M } = require(join(process.cwd(), "..", "extension", "meet-core.js"));

let pass = 0, fail = 0;
const ok = (n, c, e = "") => { if (c) { pass++; console.log(`  PASS  ${n}`); } else { fail++; console.log(`  FAIL  ${n} ${e}`); } };
const J = JSON.stringify;

// --- addresses and ids ---
ok("a call address gives its code", M.meetingCode("https://meet.google.com/abc-defg-hij?authuser=1") === "abc-defg-hij");
ok("landing pages aren't calls", ["https://meet.google.com/", "https://meet.google.com/new", "https://meet.google.com/landing", "https://evil.com/abc-defg-hij", "http://meet.google.com/abc-defg-hij"].every((u) => M.meetingCode(u) === null));
const id = M.meetingId("abc-defg-hij", new Date(2026, 11, 8, 15, 30, 12));
ok("meeting id: local date, time and code", id === "2026-12-08-153012-abc-defg-hij", id);
ok("the id matches its pattern", M.ID_RE.test(id));
{
  const src = readFileSync(join(process.cwd(), "src", "index.ts"), "utf-8");
  const m = /const MEETING_ID_RE = (\/.*\/);/.exec(src);
  ok("the server's MEETING_ID_RE is the same pattern", m && m[1] === String(M.ID_RE), m && m[1]);
}
ok("clock formats hh:mm:ss", M.clock(3723000) === "01:02:03" && M.clock(-5) === "00:00:00");
ok("title: the meeting's name from the tab title", M.titleFrom("Meet - Launch sync", "abc-defg-hij") === "Launch sync");
ok("title: just the code means no name", M.titleFrom("Meet – abc-defg-hij", "abc-defg-hij") === "" && M.titleFrom("Meet", "x") === "");

// --- remainder: what a caption adds to what was saved ---
ok("remainder: a plain extension", M.remainder("Hello there", "Hello there, how are you") === "how are you", M.remainder("Hello there", "Hello there, how are you"));
ok("remainder: changed punctuation adds nothing", M.remainder("Move it to Friday.", "Move it to Friday!") === "");
ok("remainder: the last word revised, then more words", M.remainder("we ship on Fri", "We ship on Friday morning at ten") === "morning at ten", M.remainder("we ship on Fri", "We ship on Friday morning at ten"));
ok("remainder: nothing saved yet -> all", M.remainder("", "Hi") === "Hi");
ok("remainder: a shorter revision adds nothing", M.remainder("We ship on Friday the eleventh", "We ship on Friday") === "");
{
  const done = "and that is why we decided to move the launch to Friday because the sign in bug";
  const text = "launch to Friday because the sign in bug is still open, so Daniel will fix it";
  ok("remainder: the start was trimmed -> what follows the saved words", M.remainder(done, text) === "is still open, so Daniel will fix it", M.remainder(done, text));
}
ok("remainder: rewritten from scratch -> all of it", M.remainder("Completely different words here", "New topic now") === "New topic now");

// --- captions -> lines ---
{
  const c = new M.Captions({ settleMs: 3000, idleMs: 8000 });
  let out = c.feed([{ key: 1, who: "Aisyah", text: "let's" }], 0);
  out = out.concat(c.feed([{ key: 1, who: "Aisyah", text: "let's move the launch" }], 1000));
  ok("a block still being spoken isn't saved yet", out.length === 0, J(out));
  out = c.feed([{ key: 1, who: "Aisyah", text: "Let's move the launch to Friday." }, { key: 2, who: "You", text: "Works" }], 2000);
  ok("...nor right after the next speaker starts", out.length === 0, J(out));
  out = c.feed([{ key: 1, who: "Aisyah", text: "Let's move the launch to Friday." }, { key: 2, who: "You", text: "Works for me" }], 5100);
  ok("once it has settled under the next block, it's saved once", J(out) === J([{ who: "Aisyah", text: "Let's move the launch to Friday.", at: 0 }]), J(out));
  out = c.feed([{ key: 1, who: "Aisyah", text: "Let's move the launch to Friday!" }, { key: 2, who: "You", text: "Works for me" }], 9000);
  ok("a small correction to a saved block isn't saved twice", !out.some((l) => l.who === "Aisyah"), J(out));
  ok("...and the last block isn't saved before 8 s of quiet", !out.some((l) => l.who === "You"), J(out));
  out = c.feed([{ key: 1, who: "Aisyah", text: "Let's move the launch to Friday!" }, { key: 2, who: "You", text: "Works for me" }], 13200);
  ok("...but is after", J(out) === J([{ who: "You", text: "Works for me", at: 2000 }]), J(out));
  out = c.feed([{ key: 2, who: "You", text: "Works for me if the bug is fixed" }], 14000);
  ok("the revised block leaving the screen adds nothing", out.length === 0, J(out));
  out = c.flush(15000);
  ok("flush saves only what's new", J(out) === J([{ who: "You", text: "if the bug is fixed", at: 14000 }]), J(out));
}
{
  const c = new M.Captions();
  c.feed([{ key: 1, who: "Ben", text: "Hello everyone" }], 0);
  const out = c.feed([], 500);
  ok("a block removed from the screen is saved straight away", J(out) === J([{ who: "Ben", text: "Hello everyone", at: 0 }]), J(out));
  ok("punctuation alone isn't a line", J(c.flush(600)) === "[]" && J(new M.Captions().feed([{ key: 9, who: "A", text: "…" }], 0).concat(new M.Captions().flush(1))) === "[]");
}

{
  const c = new M.Captions();
  c.prime([{ key: 1, who: "You", text: "Said before the notes started." }], 0);
  let out = c.feed([{ key: 1, who: "You", text: "Said before the notes started. And this is new." }], 1000);
  out = out.concat(c.flush(2000));
  ok("captions already on screen when notes start aren't saved, only what follows", J(out) === J([{ who: "You", text: "And this is new.", at: 1000 }]), J(out));
  const d = new M.Captions();
  d.prime([{ key: 1, who: "Ben", text: "Old words" }], 0);
  ok("...and an old block leaving the screen adds nothing", J(d.feed([], 500)) === "[]");
}

// --- the chat note's wording (extension/config.js) ---
{
  const { OtterConfig: C } = require(join(process.cwd(), "..", "extension", "config.js"));
  ok("chat note: the default names the user's AI app", C.chatNoteText({}, "Claude Code").startsWith("Heads-up: I'm taking notes of this call with Claude Code. "), C.chatNoteText({}, "Claude Code"));
  ok("...or says 'my AI assistant' when it isn't known, never 'Otter'", C.chatNoteText({ meetingChatNoteText: "  " }).includes("with my AI assistant.") && !/otter/i.test(C.chatNoteText({})));
  ok("chat note: {assistant} works in the user's own words too", C.chatNoteText({ meetingChatNoteText: "{Assistant} is listening." }, "Claude Desktop") === "Claude Desktop is listening.");
  ok("chat note: the user's own words, tidied", C.chatNoteText({ meetingChatNoteText: "  Hi all,"+String.fromCharCode(10)+"  Otter is taking notes.  " }) === "Hi all, Otter is taking notes.");
  ok("chat note: capped at 500 characters", C.chatNoteText({ meetingChatNoteText: "x".repeat(900) }).length === 500 && C.normalize({ meetingChatNoteText: "y".repeat(900) }).meetingChatNoteText.length === 500);
  ok("chat note: a non-text setting is ignored", C.normalize({ meetingChatNoteText: 42 }).meetingChatNoteText === "");
}

// --- Speed: one control for the cursor preset and the agent speed (config.js) ---
{
  const { OtterConfig: C } = require(join(process.cwd(), "..", "extension", "config.js"));
  const d = C.DEFAULTS;
  ok("speed: the defaults are Watch", C.speedOf(d) === "watch");
  const fast = C.applySpeed("fast", d);
  ok("speed: Fast = the fast preset, still animated", C.speedOf(fast) === "fast" && fast.agentSpeed === "watch" && fast.moveSpeed === C.PRESETS.fast.moveSpeed);
  const inst = C.applySpeed("instant", fast);
  ok("speed: Instant = no animation (agentSpeed fast)", C.speedOf(inst) === "instant" && inst.agentSpeed === "fast");
  ok("speed: back to Watch from Instant", C.speedOf(C.applySpeed("watch", inst)) === "watch" && C.applySpeed("watch", inst).agentSpeed === "watch");
  ok("speed: an old 'Fast mode' setting reads as Instant", C.speedOf({ ...d, agentSpeed: "fast" }) === "instant");
  ok("speed: a nudged slider reads as Custom", C.speedOf({ ...d, moveSpeed: 1.37 }) === "custom");
  ok("speed: appearance and site rules are kept", C.applySpeed("fast", { ...d, size: 40, siteRules: [{ pattern: "a.com", mode: "block" }] }).size === 40 && C.applySpeed("fast", { ...d, siteRules: [{ pattern: "a.com", mode: "block" }] }).siteRules.length === 1);
}

// --- screen pictures ---
{
  const g = new M.FrameGate({ threshold: 12, minGapMs: 5000, maxPerHour: 3, busyMs: 60000 });
  const flat = (v) => new Uint8Array(64 * 36).fill(v);
  ok("the first picture is kept", g.consider(flat(10), 0) === true);
  ok("small changes (a face talking) aren't", g.consider(flat(15), 2000) === false && g.consider(flat(12), 4000) === false);
  ok("a big change waits until it holds still", g.consider(flat(120), 6000) === false);
  ok("...then it's kept", g.consider(flat(121), 8000) === true);
  ok("a change still moving isn't kept", g.consider(flat(200), 10000) === false && g.consider(flat(60), 12000) === false);
  g.consider(flat(200), 20000);
  ok("at most maxPerHour pictures", g.consider(flat(200), 22000) === true && g.consider(flat(30), 30000) === false && g.consider(flat(31), 32000) === false, J(g.times));
  {
    const b = new M.FrameGate(); // defaults
    b.consider(flat(30), 0);
    ok("a subtle dark-on-dark layout change (about 8 of 255) is kept once it holds still", b.consider(flat(38), 6000) === false && b.consider(flat(38), 8000) === true);
    const busy = new M.FrameGate();
    busy.consider(flat(30), 0);
    const at = [];
    for (let t = 2000; t <= 60000; t += 2000) if (busy.consider(flat(50 + ((t / 2000) * 37) % 180), t)) at.push(t); // never the same twice
    ok("a screen that never holds still gets a picture after ~10 s, then at most one per 30 s", J(at) === J([12000, 42000]), J(at));
  }
  ok("grey() turns RGBA into one byte per pixel", J([...M.grey(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]))]) === J([255, 0]));
}

console.log(`\n[test] ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
