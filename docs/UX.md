# Otter extension: every action, and where it lives

Written 2026-12-09 for the redesign in the OtterBridge design language (see the
`otterbridge-design` skill). The rule that drives it: **the popup shows what
matters for the tab you're on, and the few switches you flip often; everything
else is one tap away or in Settings.**

## What's there today (0.14.0) and what's wrong

| Where | Control | Problem |
|---|---|---|
| Popup header | Logo, "OtterBridge", status dot + word | Fine, but cramped at 280 px |
| Popup top | Site rule for this site: Normal / Ask / Read / Block | Always shown, takes a whole band, rarely changed |
| Popup › Security | Require pairing switch, code field, Show code, Copy, Change code | Shown even when everything is fine |
| Popup › This browser | Profile name field, email | Rarely changed, takes a band |
| Popup › This browser | Speed: Natural / Fast / Instant (+ "Custom") | Overlaps with **Fast mode** below |
| Popup › Flows | Record this tab, Recording · N steps, Stop, name + Save / Discard, saved flows (✕ delete), "and N more" | Always shown, even on pages where you can't record |
| Popup › Meeting notes | Take notes, chat note tick box + preview + edit, live line, Stop, folder link, mic link | Always shown, even off Meet |
| Popup › Behaviour | Show cursor, Fast mode, Full Auto switches | Fast mode duplicates Speed; Show cursor is rarely flipped |
| Popup › Actions | Close agent windows, Settings | Close agent windows is rarely needed (auto-close is on) |
| Settings | Presets + live cursor preview | Fine; the preview stays |
| Settings › Motion, Typing, Scrolling | 8 sliders / switches | Fine-tuning; most people never touch it |
| Settings › Behavior | Show cursor, Cursor visibility, Idle drift, Drift intensity, Auto-close windows, Agent speed | Mixes cursor looks with how agents behave; Agent speed duplicates Speed |
| Settings › Appearance | Size, two colours, Glow, Ripple, Pulse | Fine-tuning |
| Settings › Site rules | List + add (pattern, mode) | Fine |
| Settings › Meeting notes | Folder (path, Save, Open), Delete after, chat message, mic permission, 3 switches | Long, flat |
| Settings › Advanced | Approvals (= Full Auto), Allow evaluate_js | Full Auto appears twice under two names |
| Toolbar badge | `!` pairing trouble, `REC` recording, `ASK` AI asks for notes, ▶▶ Full Auto | Fine, kept |

## The new layout

### Popup (360 px wide; screens push inside the popup, ‹ Back returns)

**Home**
1. **Header:** otter, "OtterBridge", status on the right ("Connected", or
   amber/red words when something's wrong). The status opens **Connection**.
2. **Attention line** (only when needed): "Paste your pairing code" /
   "Allow it in your AI app" / "Update OtterBridge" → **Connection**.
3. **This tab** — one card, the one big thing for the tab you're on:
   - **Google Meet call:** "Meeting notes" + orange **Take notes**; under it
     **Tell everyone in the chat** (switch) with the message's first line and
     **Edit**. If an AI asked: "Claude Code asked to take notes" in orange text.
   - **Taking notes:** big "12 min", "84 lines · 6 pictures · your mic on",
     **Stop**, **Open folder**; warnings in amber text.
   - **Recording a flow:** big "7 steps", **Stop**; then a name field and
     **Save** / **Discard**.
   - **Any other website:** the site's name, "AI on this site: Normal ›"
     (opens **Site rule**), and **Record a flow** (secondary).
   - **A Chrome page** (chrome://, the new tab page): "Otter can't work on
     this page." No buttons.
4. **Rows** (one style: bold line, quiet line, value right):
   - **Full Auto** — switch. Off: "Asks before buy, pay, send, delete". On:
     amber "No approval prompts".
   - **Speed** — Watch · Fast · Instant (one control replacing the presets
     *and* Fast mode).
   - **Saved flows** — "3" ›
   - **Meetings** — "Last: Launch sync · 42 min" ›
   - **This browser** — "Work · you@example.com" ›
5. **Footer:** Settings.

**Pushed screens:** Connection (Require pairing, paste code, Show / Copy /
Change code) · Site rule (Normal, Ask, Read only, Block, each with one line) ·
Saved flows (rows with ✕, confirm before deleting; "Ask Claude to run a flow by
name") · Meetings (Open meetings folder, where they're saved, last meeting's
folder) · This browser (profile name, signed-in account).

### Settings page (a tab; sidebar from 900 px, one column below)

| Section | Contents |
|---|---|
| **General** | Speed (Watch · Fast · Instant), Show the AI's cursor, Close agent windows 5 min after their AI app ends, **Close agent windows now** |
| **Safety** | Full Auto, Allow evaluate_js, Site rules (list + add), Pairing (switch, code) |
| **Meeting notes** | Save meetings in (path, Change, Open folder), Delete whole meetings after (Never · 30 d · 90 d · 1 y), Tell everyone in the chat (switch + message), Record my microphone (switch + Allow microphone), Screen pictures (switch), Shortcut (shows it; Change opens Chrome's shortcuts page) |
| **Cursor & typing** | Live preview, then **Fine-tune** (closed): motion, typing, scrolling, drift, size, colours, glow, ripple, pulse, Reset to defaults |

### Speed, merged

| New choice | Cursor preset | Agent speed |
|---|---|---|
| Watch | natural | watch (animated, human pace) |
| Fast | fast | watch |
| Instant | instant | fast (no glide, no typing delay) |
| *Custom* (shown, not chosen) | any slider changed | as set |

### Unchanged

Badges, every setting's stored key and meaning (no migration), what the
server sees, approvals, site rules, pairing protocol.
