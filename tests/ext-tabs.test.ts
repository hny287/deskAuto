import { describe, expect, it } from 'vitest';
import { pickRequestTab, shareable } from '../extension/tabs.js';

const desk = 'https://desk.example.com';

describe('which tabs may be shared', () => {
  it('normal pages yes; Chrome pages, the Web Store and DeskAuto itself no', () => {
    expect(shareable('https://mail.example/inbox', desk)).toBe(true);
    for (const url of ['chrome://settings', 'chrome-extension://abc/panel.html', 'about:blank', 'devtools://x', 'https://chromewebstore.google.com/detail/x',
      'https://desk.example.com/', 'https://desk.example.com/s/123', undefined, '']) {
      expect(shareable(url, desk), String(url)).toBe(false);
    }
    expect(shareable('https://desk.example.com.evil.io/', desk)).toBe(true); // only DeskAuto's own origin is excluded
  });

  it('"Use my Chrome" never offers the DeskAuto tab the person clicked it in: it offers the tab they used before', () => {
    const tabs = [
      { id: 1, url: 'https://desk.example.com/', active: true, lastAccessed: 300 },
      { id: 2, url: 'https://shop.example/', active: false, lastAccessed: 200 },
      { id: 3, url: 'https://news.example/', active: false, lastAccessed: 100 },
      { id: 4, url: 'chrome://settings', active: false, lastAccessed: 250 },
    ];
    expect(pickRequestTab(tabs, desk)?.id).toBe(2);
    expect(pickRequestTab([{ id: 9, url: 'https://shop.example/', active: true, lastAccessed: 1 }, ...tabs.slice(2)], desk)?.id).toBe(9);
    expect(pickRequestTab([tabs[0], tabs[3]], desk)).toBeUndefined();
  });
});
