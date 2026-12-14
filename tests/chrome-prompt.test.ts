import { expect, test } from 'vitest';
import { assemblePrompt } from '@/lib/prompts';

// In the person's own Chrome the agent must start from the tab they are on (e.g. LinkedIn), not a search engine.
test('a Your Chrome session is told it is in the person’s own signed-in tab, on which page, and to start there', () => {
  const p = assemblePrompt({ kind: 'browser', chrome: { url: 'https://www.linkedin.com/feed/', title: 'Feed | LinkedIn' } });
  expect(p).toContain('https://www.linkedin.com/feed/');
  expect(p).toContain('Feed | LinkedIn');
  expect(p).toMatch(/own Chrome/);
  expect(p).toMatch(/signed in/);
  expect(p).toMatch(/browser_read/); // look at the page first
  expect(p).toMatch(/search engine/); // ... and do not go off to one for what this site can do
  expect(p).not.toContain('headless Chrome in the cloud');
  expect(p).not.toContain('The browser closes when you finish');
});

test('without a known page it still says to start from the current tab', () => {
  const p = assemblePrompt({ kind: 'browser', chrome: {} });
  expect(p).toMatch(/own Chrome/);
  expect(p).toMatch(/browser_read/);
});

test('cloud browser sessions keep their own instructions', () => {
  expect(assemblePrompt({ kind: 'browser' })).toContain('headless Chrome in the cloud');
});
