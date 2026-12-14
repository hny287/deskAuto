// Which tabs may be shared. No chrome.* here (tested in tests/ext-tabs.test.ts).

const NOT_SHAREABLE = /^(chrome|chrome-extension|chrome-untrusted|devtools|edge|view-source|about):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/;

/** A page the extension may control, and not DeskAuto itself (the agent must never drive its own dashboard). */
export function shareable(url, address) {
  if (!url || NOT_SHAREABLE.test(url)) return false;
  try { return !address || new URL(url).origin !== new URL(address).origin; } catch { return false; }
}

/**
 * The tab a dashboard "Use my Chrome" request offers: the active one, unless that is DeskAuto (where the person just
 * clicked), then the shareable tab they used most recently.
 * @param {{ id?: number, url?: string, active?: boolean, lastAccessed?: number }[]} tabs the last-focused window's tabs
 */
export function pickRequestTab(tabs, address) {
  const ok = tabs.filter((t) => t.id !== undefined && shareable(t.url, address));
  return ok.find((t) => t.active) ?? ok.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}
