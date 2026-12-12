/**
 * The browser benchmark on the website (/benchmarks): 14 WebVoyager tasks, one per site, run once on each of
 * DeskAuto's local browsers. The summary figures are computed from these rows, never typed in.
 */
export type Backend = 'playwright' | 'browseruse';
export type Run = { strict: boolean; lenient: boolean; seconds: number; tokens: number; steps: number; note: string; disrupted?: boolean };
export type Task = { id: string; site: string } & Record<Backend, Run>;

export const BACKENDS: Record<Backend, { label: string; color: string }> = {
  playwright: { label: 'Playwright', color: '#4f8ff7' },
  browseruse: { label: 'Browser Use (local)', color: '#ff8a4c' },
};

export const BENCH = {
  date: '2026-12-11',
  model: 'Claude Sonnet 5.5',
  autonomy: 'only when truly blocked',
  host: 'desk.nerdlogics.cloud',
};

const r = (strict: boolean, lenient: boolean, seconds: number, tokens: number, steps: number, note: string, disrupted?: boolean): Run => ({ strict, lenient, seconds, tokens, steps, note, ...(disrupted ? { disrupted } : {}) });
const P = true, F = false;

export const TASKS: Task[] = [
  { id: 'Allrecipes--40', site: 'Allrecipes', playwright: r(F, P, 31.2, 99_704, 8, 'Allrecipes blocked the browser; answered from an archive.org copy'), browseruse: r(F, P, 30.4, 86_570, 7, 'Access denied on Allrecipes; answered from an archive.org copy') },
  { id: 'Amazon--16', site: 'Amazon', playwright: r(P, P, 57.0, 483_512, 14, 'Live page: not eligible for free return. Reference (2023) said free; live evidence wins'), browseruse: r(P, P, 30.1, 316_777, 10, 'Same as Playwright; noted India delivery address') },
  { id: 'Apple--12', site: 'Apple', playwright: r(P, P, 11.2, 44_776, 4, '2 valid repair ways'), browseruse: r(P, P, 8.9, 46_230, 4, '2 valid repair ways') },
  { id: 'ArXiv--17', site: 'ArXiv', playwright: r(P, P, 6.1, 34_102, 3, 'Exact; jumped straight to the abs URL'), browseruse: r(P, P, 4.1, 35_242, 3, 'Exact; jumped straight to the abs URL') },
  { id: 'BBC News--5', site: 'BBC News', playwright: r(P, P, 9.5, 37_401, 3, 'Fossil fuels; direct article URL'), browseruse: r(P, P, 31.4, 112_085, 7, 'Fossil fuels; found via BBC search after a wrong URL') },
  { id: 'Booking--41', site: 'Booking', playwright: r(P, P, 28.2, 118_399, 7, 'Booking Holdings Inc.'), browseruse: r(P, P, 11.1, 86_879, 5, 'Booking Holdings Inc.') },
  { id: 'Cambridge Dictionary--21', site: 'Cambridge Dictionary', playwright: r(F, P, 117.4, 1_057_536, 44, 'Cloudflare check never cleared; answered from an archive.org copy after 44 steps'), browseruse: r(F, F, 103.2, 631_352, 26, 'Cloudflare check never cleared; gave no verified answer (said so honestly)') },
  { id: 'Coursera--39', site: 'Coursera', playwright: r(P, P, 64.2, 638_344, 21, 'Six videos, all titles; titles from Coursera’s own course data'), browseruse: r(P, P, 54.6, 742_078, 25, 'Six videos, all titles, read on the course page', true) },
  { id: 'ESPN--11', site: 'ESPN', playwright: r(P, P, 11.8, 74_873, 6, '30; Knicks, Pelicans'), browseruse: r(P, P, 15.8, 94_593, 8, '30; Knicks, Pelicans') },
  { id: 'GitHub--7', site: 'GitHub', playwright: r(P, P, 10.4, 55_748, 4, 'Both files correct'), browseruse: r(P, P, 13.3, 58_353, 4, 'Both files correct') },
  { id: 'Google Map--8', site: 'Google Map', playwright: r(P, P, 7.9, 33_267, 3, 'Hollywood Boulders; distance estimated, not measured'), browseruse: r(P, P, 13.7, 59_724, 5, 'Hollywood Boulders; distance measured (1.4 mi)') },
  { id: 'Google Search--12', site: 'Google Search', playwright: r(F, P, 25.4, 126_316, 8, 'Google CAPTCHA; answered 2007 via Bing and Wikipedia'), browseruse: r(F, P, 91.4, 182_322, 12, 'Google CAPTCHA; answered 2007 via ESPN; one side figure wrong', true) },
  { id: 'Huggingface--13', site: 'Huggingface', playwright: r(P, P, 10.2, 115_738, 4, 'bool / False (versioned docs)'), browseruse: r(P, P, 16.4, 157_875, 5, 'bool / False (versioned docs)') },
  { id: 'Wolfram Alpha--2', site: 'Wolfram Alpha', playwright: r(P, P, 16.2, 77_847, 6, 'Exact match'), browseruse: r(P, P, 11.3, 47_019, 4, 'Exact match') },
];

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Pass counts, median time and total tokens per backend. */
export function summary(b: Backend) {
  const runs = TASKS.map((t) => t[b]);
  return {
    strict: runs.filter((x) => x.strict).length,
    lenient: runs.filter((x) => x.lenient).length,
    total: runs.length,
    medianSeconds: median(runs.map((x) => x.seconds)),
    tokens: runs.reduce((n, x) => n + x.tokens, 0),
  };
}

/** Strict misses on tasks where the site blocked the browser (both backends), out of all strict misses. */
export function blockedMisses() {
  const blocked = new Set(['Allrecipes--40', 'Cambridge Dictionary--21', 'Google Search--12']);
  const misses = TASKS.flatMap((t) => (['playwright', 'browseruse'] as const).filter((b) => !t[b].strict).map(() => t.id));
  return { blocked: misses.filter((id) => blocked.has(id)).length, misses: misses.length };
}
