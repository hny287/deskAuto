# DeskAuto for Mac: checks on a real Mac

## Where we are (18 Dec 2026, release 0.1.1)

| | |
|---|---|
| Built and checked by CI | every crate compiles and links on macOS; `DeskAuto.app` builds under 20 MB; 125 core tests, 59 Mac TypeScript tests, the whole project suite pass |
| Released | [0.1.0](https://github.com/hny287/deskAuto/releases/tag/mac-v0.1.0) (first), [0.1.1](https://github.com/hny287/deskAuto/releases/tag/mac-v0.1.1) (fixes below); ad-hoc signed until the certificate secrets exist |
| Server (desk.nerdlogics.cloud) | `/mac/connect` live; Account › Mac app makes keys and shows linked Macs; Models › "Allow on my Mac" (keys go to owners and admins only) |
| Seen on a real Mac (owner, 0.1.0) | installs and runs; links to desk |
| Reported on 0.1.0, fixed in 0.1.1, to check again | Import failed (the link was not connected yet; now fails fast, reconnects at once, shows the server's message, keeps your AI) · stuck at "Which AI?" (now: errors shown, the Import door links and imports, "Set up later") · shortcuts could not be changed (the recorder never got the keys; now it listens to the whole window and pauses DeskAuto's own shortcuts) |
| Not built yet | Mac tasks shown on the website · starting a Mac task from the phone or dashboard (the Mac side is ready) · notes and recipes in Import · in-app updates (need the stable certificate) · Export GIF, Save as recipe · moving or resizing windows · Do Not Disturb for sounds · a spend cap |

Sections 1–8 are what to try as a user; 9–10 are for releases; the developer checks at the end are optional. Tick each line when it works on your Mac; note the macOS version and what you saw when it does not.

Install from the latest release (or the `DeskAuto-app` artifact of the latest `Mac` workflow run): Apple silicon,
macOS 14 or later.

## 1. Install and start
- [x] Installs, opens (Open Anyway the first time), no Dock icon. (owner, 0.1.0)
- [ ] 0.1.1: the new icon shows in Finder and the Dock-less menu-bar glyph shows.

## 2. Menu bar, shortcuts and keys
- [ ] DeskAuto opens with no Dock icon; the menu-bar glyph shows and follows light/dark menu bars; its menu opens.
- [ ] The welcome window opens on first launch.
- [ ] ⌥Space shows the command bar on the active display and hides it when you click elsewhere; ⌥⌘Space too; ⌥D opens chat; ⇧⌘H History.
- [ ] Choosing ⌃Space as a shortcut in Settings reports that macOS uses it.
- [ ] A key saved in Settings › AI appears in Keychain Access under `app.deskauto.mac` (account = the provider); the web inspector (right-click › Inspect in a debug build) cannot find it in any request it makes.
- [ ] With every DeskAuto window closed for 10 minutes, a task started from the phone or MCP still runs at full speed (no App Nap).

## 3. The windows (command bar, chat, History, Settings, welcome)
- [ ] Command bar: typing shows the run line, "Show me how instead" (⌘↩), recent tasks (↑↓, ↩); the footer names the AI; esc hides it; speech sends after a short pause unless esc.
- [ ] Chat: a task fills the plan card live (spinners turning into dots, tags), approvals and "Let DeskAuto bring … forward?" appear inline, the answer lands at the end; ⌘N starts a new chat; the mic button records while held.
- [ ] Menu-bar menu: shows "Working · step N" during a task, the mode ticks, Pause DeskAuto for 1 hour pauses, Stop stops.
- [ ] History: filters (All, Done, Via AI apps, Show me, Stopped) and search; a task replays its pictures with captions; the strip jumps; Run again, Delete.
- [ ] Settings: every tab; One model / Decoupled; keys save to the Keychain; Test the model; countdown length; sounds preview; Check my setup with Fix for me.
- [ ] Shortcuts (0.1.1): click a shortcut, press new keys (with ⌘, ⌥, ⌃ or ⇧): it changes and works; esc cancels; Reset goes back; ⌃Space is refused.
- [ ] Welcome (0.1.1): the four steps; Test with a key shows ✓ or the reason; the Import door links and imports; "Set up later" moves on; permissions tick by themselves; Start using DeskAuto closes it and it does not come back.
- [ ] Keyboard only: every window works without the mouse; VoiceOver reads the tabs, switches and the countdown.

## 4. What you see while it works (glow, pointer, progress card, countdown)
- [ ] The glow breathes at the edges of the screen being worked on; the pointer glides to each target with a ripple; the ring follows it; clicks pass through everything but the card.
- [ ] Two displays: the glow and pointer appear on the right one.
- [ ] Full-screen Safari: the overlay still shows on top.
- [ ] The card sits at the bottom centre, says each step, can be dragged and stays where you put it next time; Stop stops.
- [ ] Clicking FixtureApp's Send: the countdown HUD appears beside it, counts 5…1 with a beep each second; esc cancels, ↩ sends at once.
- [ ] A screenshot taken during a run (`deskauto-ax shot`, or ⇧⌘4) does not show the overlay.
- [ ] Show me: marks draw themselves (circle, arrow, numbered badges, callout).
- [ ] System Settings › Accessibility › Display › Reduce motion: nothing animates; everything still shows.

## 5. Voice and sounds
- [ ] First ⌥Space: macOS asks for the microphone and speech recognition once.
- [ ] Hold ⌥Space, say "open Calculator", release: the text appears in the bar and Calculator opens.
- [ ] Airplane mode: on-device recognition still works (Settings › Voice: On this Mac).
- [ ] Settings › Voice › Deepgram with a key: works; with OpenAI: works.
- [ ] Each sound plays from Settings › Sounds (▶); turning off System Settings › Sound › "Play user interface sound effects" silences them; Mute in DeskAuto silences them.

## 6. Modes: Do it, Show me, Ask before each step
- [ ] Show me: "where is Night Shift" draws marks in System Settings and clicks nothing; "Do it for me" then does it.
- [ ] Ask before each step: every action shows the pointer and ring on its target and waits for your OK in the chat; "No" skips it.
- [ ] Background: a click in an app that ignores background events asks "Let DeskAuto bring <app> forward?" once; the next task in that app goes straight to Drive.
- [ ] Slack and VS Code start in Drive with no question (shipped defaults).
- [ ] Touching the mouse during a Drive task pauses it; esc esc stops it; Terminal › Secure Keyboard Entry pauses with a message.

## 7. Link to your DeskAuto server and import
- [x] Settings › Server: link with a key from Account › Mac app. (owner, 0.1.0)
- [ ] 0.1.1: the dot turns green; Account › Mac app shows the Mac online; Import now brings the models (keys only for models marked "Allow on my Mac", and only for owners and admins) and does not replace an AI that already works.
- [ ] A task's steps appear on the server after it runs; offline tasks upload after reconnecting.
- [ ] A task started from the phone runs with the overlay; an irreversible step asks on the phone; no answer means no.
- [ ] With the Mac locked, a phone task is refused with "Your Mac is locked".

## 8. Let Claude and ChatGPT use your Mac (MCP)
- [ ] Settings › AI apps: turn on, make a token for "Claude Code", run the shown `claude mcp add …`; in Claude Code, "use deskauto to open Calculator" works and shows in History as via Claude Code.
- [ ] Cloudflare (after `brew install cloudflared`): an https://…trycloudflare.com/mcp address appears; Claude on the web connects as a custom connector with the token.
- [ ] A wrong token gets 401; Revoke cuts the client off.
- [ ] An MCP task that would send an email asks (task_status shows it waiting; answer yes/no), never counts down.

## 9. Releases and updates
- [ ] A fresh download of DeskAuto.dmg: Open Anyway once; it offers to move itself to Applications when run from Downloads.
- [ ] Settings › Check finds a newer release; installing it keeps Accessibility and Screen Recording on.
- [ ] A release signed with another certificate is refused.
- [ ] The spec's full checklist (section 12): each AI door, permissions when needed, MCP locally and through a tunnel, import, a task in Notes, Show me, Ask before each step, escalation, esc esc, Secure Input, pause on input, a remote start while locked, offline then reconnect.

## 10. The task suite (before a release)
- [ ] Run the suite (the main view's `suite` event; the chat shows the table): record passed/ran per app and wrong-target actions (must be 0) in the release notes. Irreversible tasks run only with the owner flag, against test accounts.
## Developer checks: reading apps with the `deskauto-ax` tool (optional; grant Accessibility to Terminal first)
- [ ] `./deskauto-ax apps` lists your apps with versions and window ids.
- [ ] `./deskauto-ax read front` reads Notes, Mail, Safari, Finder and System Settings in under 1.5 s each; sheets and dialogs come first.
- [ ] Chrome: the first `read` fills in (AXManualAccessibility); Slack and VS Code too.
- [ ] `./FixtureApp &` then `./deskauto-ax act <fixture-window-id> '"Search"' press` prints `SEARCH` in FixtureApp's terminal while Safari stays in front.
- [ ] `./deskauto-ax menu FixtureApp "Fixture › Export › PDF…"` prints `EXPORT PDF` without opening the menu.
- [ ] `./deskauto-ax recheck <fixture-window-id> '"Row 1"'`, then sort or scroll the table, then Enter: refused (or still ok if the row did not move).
- [ ] Save dumps: `./deskauto-ax read <id> --json mac/core/tests/fixtures/<app>.tree.json` for Notes, Mail, Safari, Chrome, Finder, System Settings, FixtureApp, and commit them.

## Developer checks: clicking, typing and screenshots with `deskauto-ax` (optional; with FixtureApp running)
- [ ] `./deskauto-ax click <fixture-id> '"Search"'` with Safari in front: FixtureApp prints `SEARCH`; your pointer and the front app do not move.
- [ ] `./deskauto-ax click <fixture-id> '"Search"' --drive`: the pointer moves there and clicks.
- [ ] `./deskauto-ax type <fixture-id> 'search field' 'Grüße 東京 😀'` types it exactly, on a US and on a German layout (System Settings › Keyboard › Input Sources).
- [ ] `./deskauto-ax type <fixture-id> '"Notes"' "$(printf 'line 1\nline 2')"` pastes; your clipboard afterwards holds what it held before.
- [ ] `./deskauto-ax type <fixture-id> 'secure field' x` refuses.
- [ ] `./deskauto-ax shot <fixture-id> /tmp/f.png` (grant Screen Recording): the password field is black, the picture fits 1280×800.
- [ ] `./deskauto-ax tap` then move the mouse and type: events print `tagged: false`; run `click` from another terminal meanwhile: those print `tagged: true`.
- [ ] Terminal › Secure Keyboard Entry on: `shot` refuses with the Secure Input message.

- [ ] Updates (0.1.2): Settings › Check shows the version and "Check now"; a newer release shows its notes and "Update and relaunch" (signed copies) or "Download" (ad-hoc copies); within a minute of launch the menu-bar menu shows "Update to …" when one is out.
- [ ] 0.1.3: opening Settings makes DeskAuto the active app; Shortcuts › Edit changes a shortcut with the ⌃ ⌥ ⇧ ⌘ toggles and the key list (or "or press keys"); the row then says "✓ active" or why macOS refused it.
- [ ] 0.1.3: after Import now, Settings › AI › "From your server" lists the imported models; choosing one makes it the AI (models marked "Allow on my Mac" on desk come with their keys).
- [ ] 0.1.3 is the first in-app update: on 0.1.2, the menu shows "Update to 0.1.3…" and Update and relaunch keeps your permissions.
