import { describe, expect, it } from 'vitest';
import { dragArgs, keyName, pressArgs, scrollArgs } from '@/lib/sandbox/xdo';

describe('xdotool argument builders', () => {
  it('maps common key names to X keysyms', () => {
    expect(keyName('Enter')).toBe('Return');
    expect(keyName('Esc')).toBe('Escape');
    expect(keyName('cmd')).toBe('super');
    expect(keyName('meta')).toBe('super');
    expect(keyName('PageDown')).toBe('Next');
    expect(keyName('a')).toBe('a');
  });
  it('presses a single key', () => {
    expect(pressArgs('Enter')).toEqual(['key', '--clearmodifiers', 'Return']);
  });
  it('presses a chord', () => {
    expect(pressArgs(['ctrl', 's'])).toEqual(['key', '--clearmodifiers', 'ctrl+s']);
  });
  it('scrolls with wheel buttons 4 (up) and 5 (down)', () => {
    expect(scrollArgs('down', 3)).toEqual(['click', '--repeat', '3', '5']);
    expect(scrollArgs('up', 1)).toEqual(['click', '--repeat', '1', '4']);
  });
  it('drags with press, move, release', () => {
    expect(dragArgs({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual(['mousemove', '1', '2', 'mousedown', '1', 'mousemove', '3', '4', 'mouseup', '1']);
  });
});

describe('typing', () => {
  it('reads the text from stdin so it never appears in a command line', async () => {
    const { typeArgs } = await import('@/lib/sandbox/xdo');
    expect(typeArgs()).toEqual(['type', '--delay', '12', '--file', '-']);
  });
});
