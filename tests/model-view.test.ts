import { expect, test } from 'vitest';
import { modelView, SCREEN } from '@/lib/sandbox/docker';

test('the model sees a 1280x720 view of the 1920x1080 screen, and its clicks land on the right pixels', () => {
  const v = modelView(SCREEN);
  expect([v.width, v.height, v.scale]).toEqual([1280, 720, 1.5]);
  expect([v.up(640), v.up(360)]).toEqual([960, 540]); // the centre stays the centre
  expect([v.up(1279), v.up(719)]).toEqual([1919, 1079]);
  expect(v.down(1919)).toBe(1279);
});

test('a screen no wider than 1280 is not scaled', () => {
  const v = modelView({ width: 1280, height: 800 });
  expect([v.width, v.height, v.scale, v.up(100)]).toEqual([1280, 800, 1, 100]);
});
