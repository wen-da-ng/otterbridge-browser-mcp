# Changelog

## 0.14.1 — 2026-12-09

### Security

- `ws` 8.21.0 → **8.23.1** (the extension bridge): fixes a memory-exhaustion
  denial of service through unbounded automatic pong replies
  (GHSA advisory, Dependabot #42).
- `cross-spawn` 7.0.6 → **7.1.2** (comes with the MCP SDK): fixes command and
  argument injection on Windows (Dependabot #41, #43, #44). OtterBridge never
  spawns programs through it, but the patched version ships anyway.

### Notes

- No feature changes. The extension only changes its version number; no
  reload is needed beyond the usual update.

## 0.14.0 — 2026-12-09

### Added

- **Meeting notes in Google Meet.** On a Meet call, click the Otter icon and
  press **Take notes** (or press Alt+Shift+N on the call). Otter turns on
  Meet's captions and saves each line with the speaker's name and time,
  records the call's sound and (only while you're not muted in Meet) your
  microphone, keeps a picture each time the shared screen changes, and can
  post a chat message saying notes are being taken (on by default). Notes
  stop when you leave the call. Everything is saved on this computer (see
  below for where).
- **`meeting_notes`** (`start` / `status` / `stop`). `start` only asks:
  the toolbar shows **ASK** and the call a banner, and the user starts the
  notes. Chrome lets an extension record a tab only after the user invokes
  it there.
- **`meetings`** (`list` / `read` / `save_summary`): read a meeting's
  transcript (paged `[hh:mm:ss] Name: words` lines), chat, details, or its
  screen pictures as images; save the AI's summary as `summary.md` in the
  meeting's folder.
- Meetings are saved where people look: **Documents\OtterBridge Meetings**,
  one folder per meeting ("2026-12-09 00.42 Launch sync") with
  `transcript.txt`, `summary.md` and `screens\` on top and the machine files
  in `data\`. Choose another folder in the settings (**Open folder** there and
  in the popup).
- Cleanup: false starts (under a minute, nothing said) are deleted, sound
  after 30 days, and whole meetings after an age you choose (off by
  default). Only meeting folders Otter created are ever deleted.
- Extension settings → **Meeting notes**: the chat note and its wording
  (your own message, up to 500 characters, with `{assistant}` for your AI
  app's name; previewed in the popup). The default names your AI app
  ("…with Claude Code…"), not Otter.
  recording the mic, screen pictures, and a button to allow the microphone
  once.

### Changed

- **The Otter popup and settings are redesigned** in the OtterBridge design
  language, light and dark. The popup shows one card for the tab you're on
  (a Meet call, a recording, a website with its site rule), then Full Auto
  and Speed, then rows that open their own screens: Connection (pairing),
  Saved flows (delete with Undo), Meetings (recent ones, open their folder)
  and This browser. Pairing only shows on the home screen when something
  needs you. Settings has four sections: General, Safety, Meeting notes,
  and Cursor & typing (fine-tune sliders folded away).
- **Speed is one control**: Watch, Fast or Instant. This replaces the
  Natural / Fast / Instant presets and the separate "Fast mode" switch.
  Existing settings carry over: Fast mode on reads as Instant.
- Show cursor and Close agent windows moved to Settings → General.
- Fonts (Atkinson Hyperlegible Next, JetBrains Mono, OFL) are bundled with the
  extension; nothing loads from the network.

### Notes

- The extension asks for two new permissions, `tabCapture` and `offscreen`,
  and adds a keyboard shortcut. Reload it at chrome://extensions; Chrome may
  ask you to approve the new permissions.
- `OTTERBRIDGE_MEETING_AUDIO_DAYS` (default 30; `0` keeps sound) and
  `OTTERBRIDGE_MEETINGS_DIR` (the default folder) can be set in the MCP
  config.
- A site rule that blocks meet.google.com turns meeting notes off.
- Screen pictures show what the Meet tab shows: other people's shared
  screens, but not your own (Meet shows only a notice while you present).
- The caption reader depends on Meet's page layout, which Google changes
  without notice. If it breaks, `status` warns you and the sound and pictures
  are still saved.
- Nothing else changes: the other 44 tools, approvals, site rules, pairing
  and profiles work as before.

## 0.13.0 — 2026-11-22

### Added

- **Actions say what changed, as data.** `click`, `click_element`,
  `select_option`, `hover`, `press_key`, `navigate`, `go_back`,
  `go_forward` and `reload` declare an output schema and return
  `structuredContent: { message, changed }`. `changed.navigated` is always
  there; `url`, `title`, `same_url`, `new_tabs` (`{ tab, url, popup }`),
  `dialog` (`{ type, message }`; `type: "unknown"` when the page froze on a
  dialog Chrome didn't report), `downloads`, `page_changed` and
  `tab_closed` appear when they apply. A report line the server doesn't
  recognise is kept in `changed.other`. The text result is unchanged, byte for
  byte, and failures stay plain errors with no typed content.

### Changed

- The server instructions' script paragraph is shorter and matches what
  Claude Code's Code Mode hands a script: results arrive as JSON text to
  parse, and actions return `{ message, changed }`.
- A stale `click_element` index and `select_option` / `hover` called
  without what they need now return errors directly (they were already
  flagged as errors; same text).

### Notes

- Parsed on the server from the report the extension already writes, so every
  extension version works and no extension reload is needed.

## 0.12.1 — 2026-11-22

### Fixed

- **Form fields are found by their label.** A `target: { text: … }` (and a
  `run_script` / `run_flow` text target) now also matches a field's own label
  — a wrapping `<label>`, `<label for>`, `aria-label` or `aria-labelledby` — so
  `fill_element({ target: { text: "Customer name" }, … })` finds the field
  labelled that, even when it's empty or shows its value. Exact still beats
  prefix beats substring.
- `read_elements` entries and `page_snapshot` lines show that label
  (`textbox "" label "Customer name:"`) when it says something the element's
  own name doesn't — empty fields, radios and checkboxes named by their value.
- A target's result names a field by its label (`Matched [0] "Customer
  name:"`), not by its empty or typed-in content.

### Notes

- The name the approval gate checks is unchanged: a field labelled "Send to"
  or "Order notes" doesn't make clicking into it a destructive click.
- Reload the extension (chrome://extensions) — `page.js` changed.

## 0.12.0 — 2026-11-22

Tools a script can rely on — for clients where the AI writes code that calls
tools (Claude Code's experimental Code Mode, programmatic tool calling), and
fewer steps everywhere else.

### Added

- **Find elements by description.** `click_element`, `fill_element`,
  `select_option`, `hover` and `screenshot` take `target: { selector?, text?,
  tag?, nth? }` instead of a `read_elements` index, and wait up to
  `timeout_ms` (default 5 s) for the element to appear — one call instead of
  two, and no stale index after the page re-renders. The result says what
  matched (`Matched [3] "Next". …`, plus how many matched when several did).
  Elements found this way go through exactly the same approval gate.
- **Typed results.** `read_page`, `read_elements`, `find_text`, `wait_for`,
  `read_console`, `read_network`, `get_network_body`, `list_tabs`,
  `get_user_tab`, `list_profiles`, `run_script` and `run_flow` declare an
  output schema and return `structuredContent` (lists wrapped as
  `{ elements }` / `{ tabs }`). The text result is unchanged. Schemas are
  deliberately loose, so a new field from the extension can't break a tool.
  Profile notes also appear as `notes` in typed results.
- README: *Scripts & Code Mode*.

### Changed

- **Failures are errors.** A declined approval, a click aborted (something
  covering the target) or refused by the extension, an element index that no
  longer exists, a missing argument, an invalid file path, "Cannot go back" —
  all now return `isError: true` (same text), so a script stops instead of
  carrying on. A `run_script` / `run_flow` replay that stops is an error too,
  with the same JSON.
- **Denials say not to retry.** Every "Action denied by user" — including
  site-rule denials — adds: *The user declined this: stop and ask them how to
  continue. Don't retry it or look for another way to do it.*
- The server instructions describe working in scripts (explore first, then
  script the repetitive part; `target`, `tab`, stop at the first error).

### Fixed

- `run_script` / `run_flow` counted a click the extension refused ("Click
  refused by the browser extension") as a successful step and carried on; the
  step now fails.
- After a step the user declined, a stopped replay told the AI to "take over
  … and finish the task" — the work-around a denial forbids. It now says to
  stop and ask.

### Notes

- Form fields labelled only by a wrapping `<label>` have no name yet, so a
  `text` target can't find them — use a `selector` (e.g.
  `input[name=custname]`). Same limitation as `run_script` text targets.

## 0.11.0 — 2026-11-22

### Added

- **Site rules: decide per website what AI agents may do there.** In the Otter
  popup, the row under the header shows the current tab's site with
  **Normal · Ask · Read · Block**; Options has the full list (*Site rules*:
  add, change, remove).
  - **Block:** agents can't open, read, screenshot or act on the site — e.g.
    online banking, password managers.
  - **Read:** agents can read and look (page text, elements, screenshots,
    console / network, measurements) but not click, type or navigate.
  - **Ask:** agents read freely, but every action needs your OK; one OK covers
    that site in that tab for 5 minutes, and a whole `run_script` / `run_flow`
    replay there asks once.
  - A rule covers the site and its subdomains; the most specific rule wins
    (`news.bank.com: Read` inside `bank.com: Block`).

### Security

- **Ask still asks with Full Auto on** — and with `BROWSER_AGENT_GATE=off`.
  An AI app that can't show prompts is refused on Ask sites (never the
  "allow" fallback). A click you approved yourself as destructive counts as
  your OK for that click; Full Auto's automatic approval doesn't.
- **Only you can set rules**, in the popup or Options — no tool can change
  them, like Full Auto. They sync with your other Otter settings.
- The extension enforces the rules against the tab's real address: opening a
  blocked site (`navigate`, `open_tab`, `perf_audit`) is refused before it
  loads; an agent's tab that is redirected into a blocked site — or is found on
  one — is sent back to `about:blank`; `get_user_tab` refuses a blocked tab,
  and `list_tabs` doesn't show a blocked tab's title.
- Every site decision is audit-logged (`site`: allowed / denied / blocked).

### Changed

- "Reset to defaults" in Options no longer clears your site rules (it resets
  how the cursor behaves).

### Notes

- A link an agent's page follows by itself can still *load* a blocked site in
  the agent's tab; nothing can be read or done there, and the next action sends
  the tab back to a blank page.
- Rules are per host (and subdomains), not per path: `example.com/admin` can't
  be ruled separately.

## 0.10.0 — 2026-11-21

### Added

- **Flow recorder: do a task once yourself, let the AI repeat it.** In the
  Otter popup, **Record this tab** records what you do in your own tab —
  clicks, typed text, dropdown choices, ticked boxes, Enter / Tab / Escape, and
  navigations you make yourself — with a red **REC** on the toolbar icon while
  it runs. **Stop**, name it and **Save**: it's a *flow*, listed in the popup.
  Every value you typed becomes a variable whose default is what you typed.
- **`run_flow(name, vars?, from_step?)`** replays a saved flow in the AI's own
  window (never your tab), in one call, through the same engine and approval
  gate as `run_script` — a "Submit order" click still asks you. `vars` replace
  the recorded values; a variable with no value fails before anything runs.
- **`record_flow(action)`** lets the AI start a recording of your current tab
  (after you approve it), check its progress, and save or discard it.
- **`flows(action)`** lists, reads, saves and deletes saved flows — e.g. to fix
  a step that stopped matching the page. Replacing or deleting a flow asks you.
- `run_script` steps accept two optional fields used by recorded flows:
  `target.label` (a description, ignored when finding the element) and
  `sensitive: true` on a `fill` (see below).

### Fixed

- **`get_user_tab` could pick the wrong window.** The extension remembered
  the window you last used only while its background worker was awake; after
  Chrome suspended it, and while you were typing in the AI app (no Chrome
  window focused), it fell back to whichever window Chrome listed first. It
  now keeps that window across suspensions, and otherwise picks your window
  with the most recently used tab. `record_flow` relies on the same lookup.

### Security & privacy

- **Passwords and codes are never recorded.** A password field, a one-time
  code or a card field (by type, `autocomplete`, or a name / id / label such as
  *password*, *otp*, *cvv*, *card number*) is recorded as a "sensitive" step
  with no value — the value never leaves the page. On replay the flow carries
  on if Chrome's password manager filled the field, and otherwise stops there
  and asks you to type it in the Otter window (the AI then resumes with
  `from_step`). The AI is never given, and never asks for, the value.
- Recorded values stay out of the audit log: a saved flow is logged by name and
  step count only, a replay by flow name and variable names.
- A recording only ever covers one of your own tabs on a website, and starts
  only from the popup or after you approve the AI's request.

### Limitations

- Not recorded: scrolling (replay scrolls to each target by itself), hovering,
  drag and drop, file uploads, and JavaScript dialogs.
- Inside an **iframe**, an element that isn't unique is remembered by its
  position among matches in that frame, but replay counts matches across all
  frames, so it can pick the wrong frame's element. Unique targets (tried
  first) aren't affected.
- The values you typed (except passwords and codes) are stored with the flow in
  the browser profile, as its variable defaults. Delete a flow to remove them.
- A navigation more than 1.5 s after the click or Enter that caused it (a slow
  server) can be recorded as an extra "navigate" step; remove it with `flows`
  if a replay trips over it.

## 0.9.3 — 2026-11-21

### Security

- Updated `hono` (4.13.19) and `@hono/node-server` (2.1.11), which the MCP SDK
  uses for the HTTP transport and which ship inside the `.mcpb`. Clears 7
  Dependabot alerts (6 moderate, 1 low). None was reachable in OtterBridge —
  its HTTP endpoint is localhost-only, routes `/mcp` itself and uses no hono
  middleware, validators or WebSocket upgrades — but the bundled code is now
  current.

## 0.9.2 — 2026-11-21

### Fixed

- **Enter no longer bypasses the approval gate.** Pressing Enter in a form
  field submits the form just like clicking its submit button, and chat boxes
  send on Enter — until now without an approval prompt. Before `press_key`
  Enter (any combination except Shift+Enter, the newline key in chat boxes),
  and before `type_text` / `fill_element` text containing a line break,
  OtterBridge now checks what Enter would trigger: the field's form's submit
  button, the focused button or link, or — for a text box outside any form —
  the buttons around it (e.g. "Send"). When that looks destructive it asks you
  first, exactly like a click; `run_script` steps included. The extension
  refuses an Enter that would trigger something destructive without your
  approval, as it does for clicks.

## 0.9.1 — 2026-11-20

### Fixed

- **"Otter · …" tab groups piling up on the bookmarks bar.** Chrome saves
  every tab group there and keeps the saved copy when a window closes, unless
  the group is dissolved first — which OtterBridge did only for the "Close
  agent windows" button, the (off-by-default) auto-close and an agent closing
  its own last tab. Now:
  - **Groups only while working:** an agent's window carries its
    "Otter · …" group while the agent acts; the group dissolves 30 s after its
    last action and comes back with the next one. Closing an idle agent window
    yourself (✕) leaves nothing on the bookmarks bar.
  - **Auto-close is on by default:** an agent's window is closed the clean way
    5 minutes after its AI session ends. Saved settings are switched over once;
    turn it off again in Options if you'd rather keep windows open.
  - **Nothing slips through after a reload:** each OtterBridge server's
    heartbeat now lists its live sessions, so after an extension reload or a
    Chrome restart the windows of sessions that ended are still found and
    closed, and an HTTP session that ends properly is noticed too.
  - **"Close agent windows" also catches strays:** any open "Otter · …" group
    OtterBridge no longer remembers (e.g. after a reinstall) is dissolved, and
    its window closed if nothing else is in it.

### Notes

- Groups already saved on the bookmarks bar — and a window closed with ✕
  while its agent is still working — can't be cleaned up by an extension
  (Chrome has no API for saved groups): right-click the entry on the bookmarks
  bar → **Delete group**.
- OtterBridge now recognises its windows by window id (it forgets them when
  Chrome restarts, which renumbers windows) rather than by their group label.

## 0.9.0 — 2026-11-20

### Added

- **Measure and optimise web apps** — four new tools:
  - `perf_audit` reloads a page (cold cache by default, optionally
    throttled for that run only) and reports TTFB, FCP, LCP with its element,
    CLS, Total Blocking Time, main-thread and memory figures, network totals by
    type, third-party hosts, the largest / slowest / failed requests, the
    longest frames with the script and function behind them, console errors,
    and up to 15 prioritised findings. The tab is never left throttled or with
    its cache disabled.
  - `perf_record` measures an interaction between `start` and `stop`: the
    slowest interactions, long frames, layout shifts, main-thread time, and the
    change in JS heap and DOM size — repeat an action to spot a leak.
  - `throttle` simulates slow-3g / fast-3g / fast-4g / offline and a slower
    CPU until reset.
  - `css_coverage` reports unused bytes per stylesheet, across reloads.
- Report URLs drop their query strings and fragments, which can carry tokens.

### Changed

- The network capture buffer holds 1000 requests (was 300), so a heavy page
  load fits; `read_network` still returns at most 300.
- An extension too old for a tool now says so ("update the extension")
  instead of failing with "Unknown action".

### Notes

- Numbers are lab data from one run on this machine — compare before and
  after a change. Chrome doesn't let extensions use its JavaScript profiler,
  so there is no JS coverage, CPU profile or heap snapshot; the long-frame
  report names the script and function behind slow frames instead, and memory
  figures are approximate.

## 0.8.0 — 2026-11-20

### Added

- **Optional pairing (opt-in).** Switch on "Require pairing" in the Otter
  popup and the extension and OtterBridge must prove they share a pairing code
  (`~/.otterbridge/pairing.json`, created on first start; `OTTERBRIDGE_HOME`
  moves it) before anything else is exchanged — in both directions, bound to
  the port in use. Until then the extension doesn't say which profile or
  account it is, and the server sends it nothing. Off by default: everything
  works out of the box as before.
  - **Getting the code:** your AI app shows it to **you** in a prompt (the
    first time no profile is connected, or when you ask it to pair a browser —
    new tool `pair_browser`). Paste it into the popup, then type its last 4
    characters in the prompt to confirm; a prompt accepted unread just comes
    back. Another Chrome profile? **Show code → Copy** in a paired profile's
    popup. The code is never shown to the AI, written to the audit log or
    printed to stderr.
  - **The setting is per computer**, stored next to the code. It changes only
    through a paired extension's switch or your OK in the AI app — an
    extension merely claiming "no pairing" is never let in on its own word
    while pairing is on. A profile with pairing on shows when another profile
    switched it off for the computer.
  - A red "!" on the toolbar icon means the extension needs the code (or has
    the wrong one). Five wrong codes within a minute lock pairing for that
    minute.
- Cleaner popup: connection status in the header, the pairing switch on top,
  a segmented speed control, and hints only when something needs you.
- `node dist/index.js --pairing-code` prints the code in a terminal.
- **The extension refuses ungated destructive actions.** Commands you
  approved are marked as approved; the extension independently recognises a
  destructive-looking click, an OK on a destructive or unreadable dialog, an
  upload or `evaluate_js`, and refuses one that arrives unmarked (unless Full
  Auto is on). This catches a server code path that forgets to ask. Approval
  prompts still appear in your AI app, exactly as before.
- `list_profiles` reports an unpaired extension waiting for its code.

### Changed

- **With pairing on, the HTTP endpoint (`localhost:8000/mcp`) needs the
  code** as `Authorization: Bearer <code>` — add it in Claude Code with
  `--header "Authorization: Bearer <code>"`. stdio and the `.mcpb` are
  unaffected.
- Servers register with the 8765 registry using the pairing code, so only a
  paired server can make the extension connect to its port.
- **Update everything together and restart all AI clients after updating:**
  an 0.8.0 extension doesn't talk to older servers, and an 0.8.0 server
  doesn't accept older extensions (the AI is told which side to update).
- The legacy Python server doesn't speak the new handshake and no longer
  works with the extension from 0.8.0 on.

### Security

- With pairing on, other users of the computer, containers / VMs / WSL
  sharing `localhost`, sandboxed apps, and any unrelated program listening on
  the bridge ports are kept out — without it, such a program receives your
  profile name and Google account email from the extension and can drive the
  browser without approval prompts. Pairing does **not** protect against a
  program running as you with access to your files: it can read the code like
  any other file of yours.

### Known limitations

- Pressing Enter in a form field (or typing into a field that submits on its
  own) submits the form without an approval prompt; only clicks, dialogs,
  uploads and `evaluate_js` are gated.

## 0.7.0 — 2026-11-19

### Added

- **Several Chrome profiles.** Each profile running the extension now
  announces itself — a name (set in the popup's new "This profile" field,
  default: the signed-in account's name), the signed-in Google account and
  the browser. New tools `list_profiles` and `use_profile`; every session
  stays on one profile and results name it, so sessions can drive different
  profiles at the same time. With several connected and none chosen, actions
  are refused with the list instead of guessing. `OTTERBRIDGE_PROFILE` pins a
  client to one profile. The extension asks for Chrome's `identity.email`
  permission to read the signed-in account.
- **Every tab is tied to its profile.** `open_tab`, `get_user_tab` and
  `list_tabs` take an optional `profile`; any call passing a `tab` goes to
  that tab's profile (approvals and Full Auto included), whatever the
  session's default. Parallel subagents can each work in their own profile
  without `use_profile`. `wait_for_download` takes the `tab` that started the
  download, to pick its profile.
- **No reconnecting when profiles come and go.** A profile opened (or an
  extension installed) mid-session joins within seconds; the AI's next tool
  result says so, and likewise when one is closed (unless it's back within
  10 s, e.g. an extension reload). A 20 s heartbeat keeps Chrome from putting
  an idle extension to sleep, which used to make an open profile look closed.
- **Group numbers are per session**, handed out by the 8765 registry: a
  session has the same "Otter · Claude Code N" label in every profile, and
  two sessions never share one (each profile used to number on its own).
- An extension too old to identify its profile is listed as
  "Unidentified profile (older OtterBridge extension — update it there)".

### Fixed

- With the extension running in more than one profile, commands went to
  whichever profile's extension had connected most recently — effectively a
  random profile, which could change mid-session.

## 0.6.0 — 2026-10-28

### Added

- **Close agent windows** button in the extension popup, and an optional
  setting to close an agent's window 5 minutes after its AI client
  disconnects. Both ungroup the tabs first: Chrome saves every tab group to
  the bookmarks bar and keeps that copy when a window is merely closed, so
  agent groups used to pile up there.

### Fixed

- An agent closing its own last tab left its group saved on the bookmarks
  bar; the tab is now ungrouped first.

## 0.5.1 — 2026-10-28

### Changed

- Release files renamed to say which OtterBridge product they are:
  `otterbridge-browser.mcpb` (was `otterbridge.mcpb`) and
  `otterbridge-browser-extension.zip` (was `otter-extension.zip`). Releases
  up to 0.5.0 keep their old file names.

## 0.5.0 — 2026-10-28

### Added

- **Iframes and shadow DOM.** Every tool that reads or acts on a page now sees
  inside iframes (cross-origin included — payment forms, embedded editors,
  nested framesets) and shadow DOM (web components). A new in-page library
  (`extension/page.js`) works out each frame's position on screen, so indices
  and coordinates stay consistent across frames.
- **`page_snapshot`**: a compact outline of the page — headings, sections,
  dialogs, short text and every interactive element with its index, role,
  state and link target. Far cheaper than a screenshot.
- **JavaScript dialogs**: `handle_dialog(accept, text?)` answers alert /
  confirm / prompt / "Leave site?". Chrome doesn't report dialogs to an
  extension's debugger, so a frozen page is detected instead: an action that
  opens a dialog returns within ~2 s saying so (it used to hang 30 s), and
  later calls on that tab fail fast until it's answered. OK on a confirm that
  reads destructive — or one whose text can't be read — needs approval.
- **Actions report what changed**: navigation (including a form posted to
  the same URL), new tabs and popups, dialogs, downloads, or "no visible
  change" — so the model rarely needs a second call just to check.
- **`upload_file`** (always asks approval — it sends local files to a site),
  **`wait_for_download`**, **`save_pdf`**, **`set_viewport`** (e.g. phone
  emulation).
- **Input**: `press_key` takes combinations (`Control+A`, `Shift+Tab`,
  `Control+Shift+P`, F1–F12); `click` / `click_element` take `double: true`;
  `scroll` can target an element or point (inner panels); `screenshot` can
  capture one element; `wait_for` can wait for a network response (`url`).
- **`read_elements`** reports state (disabled, checked, expanded, href,
  offscreen), lists ARIA menu items and options, and takes `scope`, `query`
  and `max` (default 300) so big pages don't flood the context.
- **Fast mode** switch in the extension popup: no cursor glide or typing
  delays (still real, trusted input).
- `run_script` steps: `dialog` (accept / dismiss), `double` clicks, and
  `wait_for` on a network `url`.

### Changed

- **Multi-client discovery**: the first server owns `8765` as a registry;
  other servers register their own port (`8766–8774`) with it and the
  extension connects to the ports it's told about — instead of probing all
  ten ports every 3 s, which filled the extension's error page with refused
  connections. A surviving server takes `8765` over when the registry exits.
- **One window per client session, across reconnects**: a stdio server's
  agent identity comes from its parent process, so `/mcp` reconnects (and
  extension reloads, now that the registry persists) continue in the same
  window and tab instead of opening a new window each time.
- **Clicks never land on an overlay**: an index click first confirms its
  target is the topmost element at that point; if a cookie banner or modal
  covers it, the click is aborted with the covering element named.
- **Subagents**: actions on one tab now run one at a time (parallel calls
  can't interleave keystrokes or mouse moves), tabs aren't brought to the
  front while another action runs in the same window, and the instructions
  tell parallel agents sharing a session to each use their own tab.
- Popups opened by an agent's page belong to that agent (they used to count
  as the user's tabs, so they were read-only).
- The element list is cached per page, so a click no longer re-scans the
  page four or five times.
- Full Auto is now shown as a small orange fast-forward mark (▶▶) on the
  toolbar icon (the "AUTO" text badge was clipped); hovering the icon says
  "Full Auto is ON".

### Fixed

- Buttons inside web components (e.g. Shoelace) were reported as "covered"
  by their own component.
- A tab briefly "loading" because of iframes or ads was reported as a page
  navigation.
- Clicks failed outright on tabs where the cursor content script wasn't
  running (tabs opened before an extension reload, `data:` URLs); the
  cursor is now cosmetic and the input still happens.

### Security

- The audit log no longer records typed text (`fill_element`, `type_text`,
  prompt answers) or `evaluate_js` code — only their length.
- Password fields never report their value (`read_elements`,
  `page_snapshot`, approval prompts).

## 0.4.0 — 2026-10-27

### Added

- **Multiple clients at once.** Each server binds the first free bridge port in
  `8765–8774` (base movable via `OTTERBRIDGE_WS_PORT`), and the extension keeps
  a socket to every one — Claude Code, Claude Desktop and background sessions
  no longer knock each other out. A freshly started server waits briefly for
  the extension instead of failing its first call; in-flight commands fail
  immediately if the extension disconnects.
- **One Chrome window per session.** Every session works in its own window
  (opened unfocused on its first tool call) holding its own labelled, colored
  tab group — agents never act in the tabs the user is using.
- **`get_user_tab`**: the user's current tab, usable read-only with
  `read_page` / `read_elements` / `find_text` / `wait_for` / `screenshot`
  (captured without attaching the debugger). Acting on it is refused.
- **Full Auto** switch in the extension popup (and Options → Advanced): skips
  approval prompts for every connected client, live. AUTO badge on the toolbar
  icon while on. No tool can change it.

### Security

- Clears all open Dependabot alerts: `@modelcontextprotocol/sdk` 1.29.0 →
  1.32.2 (memory-exhaustion, session-binding and redirect advisories), plus
  its transitive `hono`, `@hono/node-server`, `fast-uri`, `ip-address`, `qs`
  and `proxy-addr` via a lockfile refresh. `npm audit`: 0 vulnerabilities.
- `zod` 3 → 4.6.7 (GHSA-mrhx-c7xc-m3w5, memory exhaustion on oversized
  collections; no zod 3 fix exists).
- Legacy Python server: `mcp` 1.28.1 → 1.30.0 (unbounded StreamableHTTP
  session accumulation).

### Fixed

- **Tabs reliably land in their group.** Grouping is verified and retried
  (Chrome's transient "tabs cannot be edited right now" refusal), a group
  Chrome dropped is recreated, tabs a page opens in an agent window are
  adopted, and the agent registry survives MV3 service-worker suspension.
  Previously a tool call without `open_tab` silently used the user's active
  tab, and grouping errors were swallowed.
- Agent ids are random per session, so a restarted server can't inherit a
  stale window from a previous run.
- `close_tab` only closes the session's own tabs.
- The fake cursor no longer reappears on the user's own tabs after navigation.

## 0.3.0 — 2026-08-10

Final release of this codebase in this repository.

### Added — script replay engine

- **`run_script` tool**: replay a whole recorded browser flow in ONE MCP call —
  no model round-trip between steps. Steps: `navigate`, `click`, `fill`,
  `select`, `type_text`, `press_key`, `scroll`, `wait_for`, `drag`.
  - Durable element targets (CSS selector and/or visible text with tiered
    exact → prefix → substring matching, optional tag filter and nth pick) —
    never session-specific indices, so a script recorded today replays
    tomorrow.
  - `{{placeholder}}` variables substituted from a `vars` map at call time —
    one recorded flow serves ever-changing inputs. Unresolved placeholders
    fail fast before anything runs.
  - Implicit waits on element resolution (Selenium semantics): targets are
    polled up to `timeout_ms` (default 8 s) instead of failing on a
    single-frame race.
  - Fail-stop semantics with per-step results and timings: the script stops at
    the first failed non-optional step and reports exactly where and why, so
    the model can take over interactively, finish the task, and update the
    saved script. `optional: true` steps continue on failure; `pause_ms`
    adds settling time after a step.
  - The destructive-action gate applies to every scripted click exactly as in
    interactive mode.
  - Coordinate `click` (x/y) and `drag` steps as a last resort for elements
    with no durable descriptor (icon-only buttons, slide-to-confirm sliders).
- **`resolve_element` extension action**: resolves a durable descriptor to a
  live element in the current interactive-elements ordering; feeds the
  existing click / fill / select paths.
- **`fast` mode** (default in replay): skips the cursor glide animation and
  per-character typing delays while still dispatching real, trusted CDP
  input events. Fast `drag` interpolates a short linear path so slider/drag
  handlers still see intermediate mousemoves.
- **`background` mode**: replays never activate the target tab — the user can
  keep working in other tabs, windows, or apps (verified: window minimized,
  user active in another Chrome profile). Works because input is injected
  in-process via CDP, not through OS focus.
- `examples/shan-farm-order.replay.json`: a recorded, verified real-world
  ordering flow demonstrating the format (vars, optional steps, selector
  waits, deliberate stop before the destructive final action).

### Fixed

- **`press_key` now sends real key codes** (`windowsVirtualKeyCode` +
  `code`) for named keys (Enter, Tab, Escape, arrows, Home/End, PageUp/Down,
  Backspace, Delete, Space). Frameworks that check `event.keyCode` — Google
  apps among them — previously ignored the dispatch entirely.
- **`fill_element` is now transactional**: focus + type, then VERIFY the text
  actually arrived (focus still on the element, or its value changed). Apps
  that asynchronously steal focus (Google Sheets) could previously divert
  keystrokes into whatever held focus — silently corrupting data. Diverted
  input is now cancelled with Escape and retried up to 3 times; if focus
  never sticks, the step fails loudly with nothing typed.

### Reliability patterns validated in testing (for script authors)

- Anchor each unit of work (row, ticket, form) independently rather than
  chaining long sequences off one starting point — a disturbance then costs
  one unit, not the whole run.
- In background mode, pace keyboard-relay flows with `pause_ms` (~80–120 ms);
  element-targeted fills re-anchor per step and barely need it.
- Detect pages by CSS selector when the landmark text is a placeholder —
  placeholders never appear in `document.body.innerText`.
- Start scripts with `navigate` + `wait_for` (create the starting state, don't
  assume it) and end with a `wait_for` on the success signal.
