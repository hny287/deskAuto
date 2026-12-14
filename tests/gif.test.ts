import { describe, expect, it } from 'vitest';
import { encodeGif, paletteIndex } from '@/lib/gif';

/** A minimal GIF reader for the test: the frames' palette indexes, after LZW decoding. */
function readGif(b: Uint8Array) {
  const text = String.fromCharCode(...b.slice(0, 6));
  const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8);
  let i = 13 + 3 * 256; // header, screen descriptor, global table of 256
  const frames: { delay: number; pixels: number[] }[] = [];
  let delay = 0, loops = false;
  while (i < b.length && b[i] !== 0x3b) {
    if (b[i] === 0x21) {
      const label = b[i + 1];
      if (label === 0xf9) delay = b[i + 4] | (b[i + 5] << 8);
      if (label === 0xff) loops = String.fromCharCode(...b.slice(i + 3, i + 14)) === 'NETSCAPE2.0';
      i += 2;
      while (b[i]) i += b[i] + 1;
      i++;
    } else if (b[i] === 0x2c) {
      const minCode = b[i + 10];
      i += 11;
      const data: number[] = [];
      while (b[i]) { data.push(...b.slice(i + 1, i + 1 + b[i])); i += b[i] + 1; }
      i++;
      frames.push({ delay, pixels: lzwDecode(data, minCode) });
    } else throw new Error(`unexpected byte ${b[i]} at ${i}`);
  }
  return { text, w, h, frames, loops, ends: b[i] === 0x3b };
}
function lzwDecode(data: number[], minCode: number): number[] {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, dict: number[][] = [], prev: number[] | null = null, bit = 0;
  const reset = () => { dict = Array.from({ length: clear }, (_, k) => [k]); dict.push([], []); size = minCode + 1; prev = null; };
  reset();
  const out: number[] = [];
  for (;;) {
    let code = 0;
    for (let k = 0; k < size; k++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << k;
    if (code === clear) { reset(); continue; }
    if (code === eoi) return out;
    const entry: number[] = code < dict.length ? dict[code] : [...prev!, prev![0]];
    out.push(...entry);
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length === 1 << size && size < 12) size++;
  }
}

describe('an animated GIF of a run', () => {
  it('writes frames that decode back to the same pixels, looping, with their delay', () => {
    const w = 37, h = 23; // odd sizes, and enough pixels for the code size to grow
    const frame = (seed: number) => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let p = 0; p < w * h; p++) { rgba[p * 4] = (p * 7 + seed) % 256; rgba[p * 4 + 1] = (p * 13) % 256; rgba[p * 4 + 2] = (p * 3 + seed * 5) % 256; rgba[p * 4 + 3] = 255; }
      return rgba;
    };
    const frames = [frame(1), frame(90)];
    const gif = readGif(encodeGif(w, h, frames, 800));
    expect(gif).toMatchObject({ text: 'GIF89a', w, h, loops: true, ends: true });
    expect(gif.frames).toHaveLength(2);
    expect(gif.frames.every((f) => f.delay === 80)).toBe(true);
    frames.forEach((rgba, n) => {
      const want = Array.from({ length: w * h }, (_, p) => paletteIndex(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2]));
      expect(gif.frames[n].pixels).toEqual(want);
    });
  });

  it('a large busy frame decodes exactly, though the code table fills and starts again', () => {
    const w = 300, h = 200;
    const rgba = new Uint8ClampedArray(w * h * 4);
    let seed = 7;
    for (let p = 0; p < w * h; p++) { seed = (seed * 1103515245 + 12345) >>> 0; rgba[p * 4] = seed & 255; rgba[p * 4 + 1] = (seed >> 8) & 255; rgba[p * 4 + 2] = (seed >> 16) & 255; rgba[p * 4 + 3] = 255; }
    const want = Array.from({ length: w * h }, (_, p) => paletteIndex(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2]));
    expect(readGif(encodeGif(w, h, [rgba], 500)).frames[0].pixels).toEqual(want);
  });

  it('a large flat frame compresses well', () => {
    const w = 300, h = 200;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
    const bytes = encodeGif(w, h, [rgba], 500);
    expect(bytes.length).toBeLessThan(2_000);
    expect(readGif(bytes).frames[0].pixels.every((p) => p === paletteIndex(255, 255, 255))).toBe(true);
  });
});
