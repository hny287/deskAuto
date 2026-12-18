import { describe, expect, it } from 'vitest';
import { overlayReducer, initialOverlay, type OverlayEvent } from '../mac/ui/src/ui/overlay-state';

const run = (events: OverlayEvent[]) => events.reduce(overlayReducer, initialOverlay);

describe('the overlay state', () => {
  it('card replaces text and keeps t0', () => {
    const s = run([{ type: 'card', text: 'Opening the File menu', n: 1, t0_ms: 1000 }, { type: 'card', text: 'Saving to your Desktop', n: 3, t0_ms: 5000 }]);
    expect(s.card).toEqual({ text: 'Saving to your Desktop', n: 3, t0: 1000, prev: 'Opening the File menu' });
  });
  it('clear removes marks and the countdown but keeps the card and glow', () => {
    const s = run([
      { type: 'glow', on: true },
      { type: 'card', text: 'Working', n: 1, t0_ms: 1 },
      { type: 'mark', id: 'm1', style: 'circle', rects: [{ x: 1, y: 2, w: 3, h: 4 }], text: null, n: null },
      { type: 'countdown', run: 'r', id: 7, secs: 5, summary: 'Sending this email', detail: 'to Team', at: { x: 0, y: 0, w: 10, h: 10 } },
      { type: 'clear' },
    ]);
    expect(s.marks).toEqual([]);
    expect(s.countdown).toBeNull();
    expect(s.card?.text).toBe('Working');
    expect(s.glow).toBe(true);
  });
  it('countdown then hide resets everything', () => {
    const s = run([{ type: 'glow', on: true }, { type: 'countdown', run: 'r', id: 1, secs: 5, summary: 's', detail: 'd', at: { x: 0, y: 0, w: 1, h: 1 } }, { type: 'hide' }]);
    expect(s).toEqual(initialOverlay);
  });
  it('marks are numbered in order, across calls', () => {
    const s = run([
      { type: 'mark', id: 'm1', style: 'circle', rects: [{ x: 0, y: 0, w: 1, h: 1 }], text: 'Open Displays', n: null },
      { type: 'mark', id: 'm2', style: 'arrow', rects: [{ x: 5, y: 5, w: 1, h: 1 }], text: null, n: null },
    ]);
    expect(s.marks.map((m) => m.badge)).toEqual([1, 2]);
  });
  it('a click counts up so the ripple replays', () => {
    const s = run([{ type: 'pointer', to: [10, 20], click: true }, { type: 'pointer', to: [10, 20], click: true }, { type: 'pointer', to: [30, 40], click: false }]);
    expect(s.pointer).toEqual({ x: 30, y: 40, clicks: 2 });
  });
});
