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

- **From the browser:** share a tab, then chat in the side panel: your messages, the agent's replies, each step it
  takes, its thinking, questions with quick replies and approvals, and `/` for skills. Follow-ups continue the same
  task. Password requests open DeskAuto, where they go straight to your Vault. The chat is a page served by your
  DeskAuto (`/ext/panel`), so it updates when DeskAuto does; the extension signs it in with a 12-hour token that only
  works for this chat (revoking the extension's key ends it at once).
- **From the dashboard:** New task → Browser only → pick **Your Chrome: ‹tab›** (after sharing it with **Let
  DeskAuto use this tab**), or click **Use my Chrome**: Chrome shows a notification, and only **Allow** shares the
  current tab. Deny, or 60 s without an answer, refuses.
- **Taking it back:** **Stop** in the panel, the × on Chrome's "DeskAuto started debugging this browser" banner, or
  closing the tab. The task stops with "You took your Chrome tab back."

The banner shows only while a task is actually working in the tab. The agent cannot open or close tabs, close your
browser, or reach any tab you did not share.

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
