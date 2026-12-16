import { describe, expect, it } from 'vitest';
import { addToClip, clipSummary, emptyClip, toHtml, toTsv } from '@/lib/clipboard';

describe('the agent’s clipboard', () => {
  it('collects rows under columns as the agent reads pages', () => {
    let c = addToClip(emptyClip(), { columns: ['Name', 'Title', 'LinkedIn'], rows: [['Ana Silva', 'CISO', 'https://www.linkedin.com/in/ana']] });
    c = addToClip(c, { rows: [['Bo Lee', 'Head of AppSec', 'https://www.linkedin.com/in/bo'], ['Cy', 'CTO']] });
    expect(c.columns).toEqual(['Name', 'Title', 'LinkedIn']);
    expect(c.rows).toEqual([['Ana Silva', 'CISO', 'https://www.linkedin.com/in/ana'], ['Bo Lee', 'Head of AppSec', 'https://www.linkedin.com/in/bo'], ['Cy', 'CTO', '']]);
    expect(clipSummary(c)).toBe('3 rows × 3 columns (Name, Title, LinkedIn)');
  });

  it('refuses rows that do not fit its columns, and other columns, so nothing lands in the wrong cell', () => {
    const c = addToClip(emptyClip(), { columns: ['Name', 'Title'], rows: [] });
    expect(() => addToClip(c, { rows: [['a', 'b', 'c']] })).toThrow(/2 columns/);
    expect(() => addToClip(c, { columns: ['Company'], rows: [['x']] })).toThrow(/clear it first/);
  });

  it('a table pastes as cells: multi-line text stays in its cell', () => {
    const c = addToClip(emptyClip(), { columns: ['Name', 'Message'], rows: [['Ana', 'Hi Ana,\nI lead krita.dev.\tThanks "A"']] });
    expect(toTsv(c)).toBe('Name\tMessage\nAna\t"Hi Ana,\nI lead krita.dev.\tThanks ""A"""');
    expect(toHtml(c)).toBe('<table><tr><th>Name</th><th>Message</th></tr><tr><td>Ana</td><td>Hi Ana,<br>I lead krita.dev.\tThanks &quot;A&quot;</td></tr></table>');
  });

  it('also holds plain text (a message to paste), and escapes what a page could abuse', () => {
    const c = addToClip(emptyClip(), { text: 'Hello <b>there</b> & bye' });
    expect(toTsv(c)).toBe('Hello <b>there</b> & bye');
    expect(toHtml(c)).toBe('Hello &lt;b&gt;there&lt;/b&gt; &amp; bye');
    expect(clipSummary(c)).toBe('text, 24 characters');
  });
});
