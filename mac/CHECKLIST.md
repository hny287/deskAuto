# DeskAuto for Mac: checks on a real Mac

What only a real Mac can show. Run from the `DeskAuto-app` artifact of the latest `Mac` workflow run (or a local build),
on macOS 14 or later, Apple silicon. Tick each line; note the app and macOS version when something fails.

## Task 0: the app starts
- [ ] The artifact opens (right-click › Open the first time) and shows no Dock icon.

## Task 3: reading apps (`deskauto-ax`, from the artifact; grant Accessibility to Terminal first)
- [ ] `./deskauto-ax apps` lists your apps with versions and window ids.
- [ ] `./deskauto-ax read front` reads Notes, Mail, Safari, Finder and System Settings in under 1.5 s each; sheets and dialogs come first.
- [ ] Chrome: the first `read` fills in (AXManualAccessibility); Slack and VS Code too.
- [ ] `./FixtureApp &` then `./deskauto-ax act <fixture-window-id> '"Search"' press` prints `SEARCH` in FixtureApp's terminal while Safari stays in front.
- [ ] `./deskauto-ax menu FixtureApp "Fixture › Export › PDF…"` prints `EXPORT PDF` without opening the menu.
- [ ] `./deskauto-ax recheck <fixture-window-id> '"Row 1"'`, then sort or scroll the table, then Enter: refused (or still ok if the row did not move).
- [ ] Save dumps: `./deskauto-ax read <id> --json mac/core/tests/fixtures/<app>.tree.json` for Notes, Mail, Safari, Chrome, Finder, System Settings, FixtureApp, and commit them.

## Task 7: acting, screenshots, the input tap (`deskauto-ax`, with FixtureApp running)
- [ ] `./deskauto-ax click <fixture-id> '"Search"'` with Safari in front: FixtureApp prints `SEARCH`; your pointer and the front app do not move.
- [ ] `./deskauto-ax click <fixture-id> '"Search"' --drive`: the pointer moves there and clicks.
- [ ] `./deskauto-ax type <fixture-id> 'search field' 'Grüße 東京 😀'` types it exactly, on a US and on a German layout (System Settings › Keyboard › Input Sources).
- [ ] `./deskauto-ax type <fixture-id> '"Notes"' "$(printf 'line 1\nline 2')"` pastes; your clipboard afterwards holds what it held before.
- [ ] `./deskauto-ax type <fixture-id> 'secure field' x` refuses.
- [ ] `./deskauto-ax shot <fixture-id> /tmp/f.png` (grant Screen Recording): the password field is black, the picture fits 1280×800.
- [ ] `./deskauto-ax tap` then move the mouse and type: events print `tagged: false`; run `click` from another terminal meanwhile: those print `tagged: true`.
- [ ] Terminal › Secure Keyboard Entry on: `shot` refuses with the Secure Input message.

## Task 10: the app shell (the `DeskAuto-app` artifact)
- [ ] DeskAuto opens with no Dock icon; the menu-bar glyph shows and follows light/dark menu bars; its menu opens.
- [ ] The welcome window opens on first launch.
- [ ] ⌥Space shows the command bar on the active display and hides it when you click elsewhere; ⌥⌘Space too; ⌥D opens chat; ⇧⌘H History.
- [ ] Choosing ⌃Space as a shortcut in Settings reports that macOS uses it.
- [ ] A key saved in Settings › AI appears in Keychain Access under `app.deskauto.mac` (account = the provider); the web inspector (right-click › Inspect in a debug build) cannot find it in any request it makes.
- [ ] With every DeskAuto window closed for 10 minutes, a task started from the phone or MCP still runs at full speed (no App Nap).
