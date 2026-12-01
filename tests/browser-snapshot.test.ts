import { describe, expect, it } from 'vitest';
import { formatElements } from '@/lib/tools/browser';

describe('formatElements', () => {
  it('lists one element per line as ref, role and name', () => {
    expect(formatElements([
      { ref: 'e1', role: 'button', name: 'Go' },
      { ref: 'e2', role: 'textbox', name: 'Email', value: 'a@b.c' },
      { ref: 'e3', role: 'link', name: '' },
    ])).toBe('e1 button "Go"\ne2 textbox "Email" value="a@b.c"\ne3 link');
  });
  it('says so when the page has nothing to interact with', () => {
    expect(formatElements([])).toBe('(no interactive elements)');
  });
  it('shortens very long names', () => {
    const line = formatElements([{ ref: 'e1', role: 'link', name: 'x'.repeat(300) }]);
    expect(line.length).toBeLessThan(140);
  });
});
