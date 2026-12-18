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
