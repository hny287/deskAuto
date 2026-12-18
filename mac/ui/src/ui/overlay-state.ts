/**
 * The overlay's state (spec 4.2–4.4), driven by OverlayEvents from Rust (mac/core/src/tools.rs): the glow, the
 * pointer (a click counter replays the ripple), the ring, the progress card, the countdown and Show-me marks.
 * Pure, so it is tested without a screen.
 */
export type Rect = { x: number; y: number; w: number; h: number };
export type OverlayEvent =
  | { type: 'glow'; on: boolean }
  | { type: 'pointer'; to: [number, number]; click: boolean }
  | { type: 'ring'; rect: Rect }
  | { type: 'card'; text: string; n: number; t0_ms: number }
  | { type: 'countdown'; run: string; id: number; secs: number; summary: string; detail: string; at: Rect }
  | { type: 'mark'; id: string; style: string; rects: Rect[]; text: string | null; n: number | null }
  | { type: 'clear' }
  | { type: 'hide' };

export type Mark = { id: string; style: string; rects: Rect[]; text: string | null; badge: number };
export type OverlayState = {
  glow: boolean;
  pointer: { x: number; y: number; clicks: number } | null;
  ring: Rect | null;
  card: { text: string; n: number; t0: number; prev: string | null } | null;
  countdown: { run: string; id: number; secs: number; summary: string; detail: string; at: Rect } | null;
  marks: Mark[];
};

export const initialOverlay: OverlayState = { glow: false, pointer: null, ring: null, card: null, countdown: null, marks: [] };

export function overlayReducer(s: OverlayState, e: OverlayEvent): OverlayState {
  switch (e.type) {
    case 'glow': return { ...s, glow: e.on };
    case 'pointer': return { ...s, pointer: { x: e.to[0], y: e.to[1], clicks: (s.pointer?.clicks ?? 0) + (e.click ? 1 : 0) } };
    case 'ring': return { ...s, ring: e.rect };
    case 'card': return { ...s, card: { text: e.text, n: e.n, t0: s.card?.t0 ?? e.t0_ms, prev: s.card?.text ?? null } };
    case 'countdown': return { ...s, countdown: { run: e.run, id: e.id, secs: e.secs, summary: e.summary, detail: e.detail, at: e.at } };
    case 'mark': return { ...s, marks: [...s.marks, { id: e.id, style: e.style, rects: e.rects, text: e.text, badge: s.marks.length + 1 }] };
    case 'clear': return { ...s, marks: [], countdown: null, ring: null };
    case 'hide': return initialOverlay;
  }
}
