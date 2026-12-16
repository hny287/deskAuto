/**
 * A small animated GIF encoder, for a run's pictures in the Chrome side panel (GIF button). Pure: frames in, bytes out.
 * One fixed 252-colour palette (6 reds × 7 greens × 6 blues): screenshots of web pages are mostly flat colour, so it
 * looks right without per-frame quantization, and every frame shares one table. Standard GIF89a: LZW at 8 bits, a
 * NETSCAPE2.0 block so it loops, and each frame's delay.
 */

/** The palette entry nearest to a colour. */
export const paletteIndex = (r: number, g: number, b: number) => Math.round(r / 51) * 42 + Math.round(g / 42.5) * 6 + Math.round(b / 51);

function palette(): number[] {
  const out: number[] = [];
  for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++) out.push(r * 51, Math.round(g * 42.5), b * 51);
  while (out.length < 768) out.push(0);
  return out;
}

/** LZW codes for one frame's palette indexes, packed least significant bit first, as GIF wants them. */
function lzw(indexes: Uint8Array): number[] {
  const CLEAR = 256, EOI = 257;
  const bytes: number[] = [];
  let cur = 0, bits = 0, size = 9, next = 258;
  let dict = new Map<number, number>();
  const write = (code: number) => {
    cur |= code << bits;
    bits += size;
    while (bits >= 8) { bytes.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  write(CLEAR);
  let prefix = indexes[0];
  for (let i = 1; i < indexes.length; i++) {
    const k = indexes[i], key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    write(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next === (1 << size) + 1 && size < 12) size++; // the reader grows its code size one code later than we add
    } else { // the table is full: start again
      write(CLEAR);
      dict = new Map();
      size = 9;
      next = 258;
    }
    prefix = k;
  }
  write(prefix);
  if (next === 1 << size && size < 12) size++;
  write(EOI);
  if (bits > 0) bytes.push(cur & 255);
  return bytes;
}

/** frames: RGBA pixels (width × height × 4 each); delayMs: how long each shows. */
export function encodeGif(width: number, height: number, frames: Uint8ClampedArray[], delayMs: number): Uint8Array {
  const out: number[] = [];
  const u16 = (n: number) => out.push(n & 255, (n >> 8) & 255);
  for (const c of 'GIF89a') out.push(c.charCodeAt(0));
  u16(width); u16(height);
  out.push(0xf7, 0, 0); // a global table of 256 colours
  out.push(...palette());
  out.push(0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 0x03, 0x01, 0x00, 0x00, 0x00); // loop forever
  const delay = Math.max(2, Math.round(delayMs / 10));
  for (const rgba of frames) {
    out.push(0x21, 0xf9, 0x04, 0x00); u16(delay); out.push(0x00, 0x00); // graphic control: its delay
    out.push(0x2c); u16(0); u16(0); u16(width); u16(height); out.push(0x00); // the frame covers the whole picture
    const indexes = new Uint8Array(width * height);
    for (let p = 0; p < indexes.length; p++) indexes[p] = paletteIndex(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2]);
    out.push(8);
    const data = lzw(indexes);
    for (let i = 0; i < data.length; i += 255) { const block = data.slice(i, i + 255); out.push(block.length, ...block); }
    out.push(0x00);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
