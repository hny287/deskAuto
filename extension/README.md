# DeskAuto for Chrome

Let your own DeskAuto agent work in **one Chrome tab you share**, with your logins, while you watch. Start, follow and
answer tasks from the extension's side panel or from DeskAuto's dashboard. You can take the tab back at any time.

Works with any self-hosted DeskAuto: you tell it your address. Your DeskAuto must be reachable from this browser.
Chrome 125 or later.

## Install (unpacked)

1. Open `chrome://extensions`, turn on **Developer mode**.
2. **Load unpacked** → choose this `extension/` folder.
3. Pin DeskAuto and click its icon: the side panel opens.

## Connect

1. Enter the address you open DeskAuto at (e.g. `https://desk.example.com` or `http://localhost:3000`), **Connect**.
2. Chrome asks to let the extension reach that one address (so the side panel can talk to DeskAuto). Allow it.
3. DeskAuto opens: sign in if asked, then **Approve**. The extension gets an API key named "Chrome extension",
   listed under **Account** in DeskAuto. Revoking it there disconnects the extension at once.

## Use

- **Share a tab** with *Let DeskAuto use this tab*, then chat in the side panel: your messages, the agent's replies,
  its steps folded into one line you can open, questions with quick replies, approvals, and `/` for skills.
  Follow-ups continue the same task; **+** starts a new chat.
- **On the page while it works:** an orange halo, a *DeskAuto is working here · Stop* pill, the agent's cursor gliding
  to each click, and the tab in an orange *DeskAuto* tab group. You can use other tabs meanwhile.
- **From the dashboard:** New task → Browser only → *Your Chrome: ‹tab›*, or **Use my Chrome** (Chrome asks you to
  Allow).
- **Take it back** with Stop (panel or pill), the × on Chrome's debugging bar, or by closing the tab.

## Update

Download again from your DeskAuto (Account → Chrome extension), unzip over the same folder, and click **Reload** on
DeskAuto in `chrome://extensions`. On a Mac, unzipping next to the old folder makes `deskauto 2`: remove the
extension, delete the old folder, load the new one and Connect again. The version is on the card and in the panel's
menu.

## Building

The side panel is React, bundled from the dashboard's components: `pnpm build` (or `pnpm build:extension`) writes
`extension/panel/`. Load the folder unpacked only after building.

## How it works

The extension keeps a WebSocket to `‹your DeskAuto›/ext/connect` while signed in (its key is the first message,
never in a URL). While a task runs, it attaches `chrome.debugger` to the shared tab and relays the Chrome DevTools
Protocol to DeskAuto, whose agent drives the tab with its usual Playwright-based browser tools (`router.js` presents
the one tab as a whole browser). The side panel's chat is DeskAuto's `/ext/panel` page, signed in with a scoped token from `/api/ext/panel-token`.
Design: `docs/superpowers/specs/2026-12-14-chrome-extension-design.md`.

## Manual checklist

1. Connect to `http://localhost:3000` (sign in if asked) → the panel shows Connected; Account → API keys lists
   "Chrome extension".
2. Share a normal tab → New task → Browser only lists `Your Chrome: ‹title›`.
3. Run "read this page's heading" → the debugging banner appears during the task and goes when it ends.
4. Stop four ways, one run each: panel Stop; the banner's ×; closing the tab; revoking the key → the task shows
   "You took your Chrome tab back." / "Your Chrome went away.", no hang.
5. Restart DeskAuto while a tab is shared → the panel shows Reconnecting…, then the tab is listed again without
   clicking.
6. Navigate the shared tab to `chrome://settings` mid-task → the task stops with "Your Chrome went away."
7. From the panel: type a goal, Run → the task appears in DeskAuto's sessions too; its steps show in the panel.
8. A task that asks a question → a quick reply in the panel answers it; the dashboard shows it answered.
9. Dashboard **Use my Chrome** → notification; Allow → the tab is picked. Again with Deny → "Not allowed in
   Chrome". Again ignoring it for 60 s → the same.
