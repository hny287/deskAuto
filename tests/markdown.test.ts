import { expect, test } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '@/components/desk/markdown';

test('renders the agent’s Markdown: bold, lists, tables, links', () => {
  const html = renderToStaticMarkup(createElement(Markdown, { text: '**Root email** needed:\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[docs](https://aws.amazon.com)' }));
  expect(html).toContain('<strong');
  expect(html).toContain('<li');
  expect(html).toContain('<table');
  expect(html).toContain('href="https://aws.amazon.com"');
  expect(html).toContain('target="_blank"');
});

test('never renders raw HTML or javascript: links from the agent', () => {
  const html = renderToStaticMarkup(createElement(Markdown, { text: '<script>alert(1)</script>\n\nHi <img src=x onerror=alert(1)>\n\n[click](javascript:alert(1))' }));
  expect(html).not.toContain('<script');
  expect(html).not.toContain('<img');
  expect(html).not.toMatch(/href="javascript/i); // the link text stays, its unsafe target is dropped
  expect(html).toContain('click');
});
