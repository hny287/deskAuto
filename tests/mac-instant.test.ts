import { describe, expect, it } from 'vitest';
import { parseInstant } from '../mac/ui/src/agent/instant';

const notes = { app: 'Notes', browser: false };
const safari = { app: 'Safari', browser: true };

describe('instant commands (no model)', () => {
  it('scroll, keys, open, undo', () => {
    expect(parseInstant('scroll down 3', notes)).toEqual([{ name: 'mac_scroll', args: { direction: 'down', amount: 3 } }]);
    expect(parseInstant('Scroll up.', notes)).toEqual([{ name: 'mac_scroll', args: { direction: 'up', amount: 5 } }]);
    expect(parseInstant('open Safari', notes)).toEqual([{ name: 'mac_open', args: { app: 'Safari' } }]);
    expect(parseInstant('press cmd+t', notes)).toEqual([{ name: 'mac_keys', args: { keys: 'cmd+t' } }]);
    expect(parseInstant('undo', notes)).toEqual([{ name: 'mac_keys', args: { keys: 'cmd+z' } }]);
    expect(parseInstant('zoom in', notes)).toEqual([{ name: 'mac_keys', args: { keys: 'cmd+=' } }]);
    expect(parseInstant('next tab', safari)).toEqual([{ name: 'mac_keys', args: { keys: 'ctrl+tab' } }]);
  });
  it('anything with "and", "then" or other punctuation goes to the model', () => {
    expect(parseInstant('open Safari and search cats', notes)).toBeNull();
    expect(parseInstant('scroll down, then click Export', notes)).toBeNull();
    expect(parseInstant('export my note as a PDF', notes)).toBeNull();
  });
  it('browser commands only when a browser is in front', () => {
    expect(parseInstant('back', safari)).toEqual([{ name: 'mac_keys', args: { keys: 'cmd+[' } }]);
    expect(parseInstant('back', notes)).toBeNull();
    expect(parseInstant('find invoices', safari)).toEqual([{ name: 'mac_keys', args: { keys: 'cmd+f' } }, { name: 'mac_type', args: { text: 'invoices' } }]);
  });
  it('again and a little more repeat the last instant command', () => {
    expect(parseInstant('again', notes, [{ name: 'mac_scroll', args: { direction: 'down', amount: 3 } }])).toEqual([{ name: 'mac_scroll', args: { direction: 'down', amount: 3 } }]);
    expect(parseInstant('a little more', notes, [{ name: 'mac_scroll', args: { direction: 'down', amount: 6 } }])).toEqual([{ name: 'mac_scroll', args: { direction: 'down', amount: 3 } }]);
    expect(parseInstant('again', notes)).toBeNull();
  });
});
