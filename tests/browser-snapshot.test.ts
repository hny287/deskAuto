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
  it("shows where a link goes, so the agent can collect profile links (long addresses shortened)", () => {
    expect(formatElements([{ ref: 'e4', role: 'link', name: 'Ana Silva', href: 'https://www.linkedin.com/in/ana-silva-123/' }]))
      .toBe('e4 link "Ana Silva" → https://www.linkedin.com/in/ana-silva-123/');
    expect(formatElements([{ ref: 'e5', role: 'link', name: 'x', href: `https://a.example/${'p'.repeat(300)}` }]).length).toBeLessThan(220);
  });
});
