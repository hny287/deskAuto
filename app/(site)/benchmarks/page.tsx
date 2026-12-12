import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHead, Section } from '@/components/site/shell';
import { Spot } from '@/components/site/bits';
import { BenchmarkChart } from '@/components/site/benchmark-chart';
import { BACKENDS, BENCH, TASKS, blockedMisses, summary, type Backend } from '@/lib/benchmarks';

export const metadata: Metadata = { title: 'Benchmarks · DeskAuto', description: 'DeskAuto on 14 WebVoyager tasks, on its local Playwright and Browser Use browsers: success, time, tokens and steps for every run.' };

const pct = (n: number, d: number) => `${Math.round((100 * n) / d)}%`;
const mtok = (n: number) => `${(n / 1e6).toFixed(2)}M`;
const backends = Object.keys(BACKENDS) as Backend[];

function Verdict({ ok }: { ok: boolean }) {
  return <span className={ok ? 'text-emerald-500' : 'text-red-400'}>{ok ? 'Pass' : 'Fail'}</span>;
}

export default function Benchmarks() {
  const s = { playwright: summary('playwright'), browseruse: summary('browseruse') };
  const blocked = blockedMisses();
  return (
    <>
      <PageHead eyebrow="Benchmarks" title="DeskAuto on real websites.">
        <p>Under strict judging, Playwright passed <strong className="text-foreground">{s.playwright.strict}</strong> of {s.playwright.total} tasks and Browser Use passed <strong className="text-foreground">{s.browseruse.strict}</strong>. Every strict miss ({blocked.blocked} of {blocked.misses}) was on a site that blocked the browser.</p>
      </PageHead>

      <Section title="At a glance" intro={<>{TASKS.length} <a href="https://github.com/MinorJerry/WebVoyager" className="text-primary underline underline-offset-4" target="_blank" rel="noopener noreferrer">WebVoyager</a> tasks, one per site, run once each on DeskAuto’s two local browsers with {BENCH.model} at autonomy “{BENCH.autonomy}”.</>}>
        <div className="grid gap-4 md:grid-cols-2">
          {backends.map((b) => (
            <Spot key={b} className="grid gap-5">
              <p className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-sm" style={{ background: BACKENDS[b].color }} />{BACKENDS[b].label}</p>
              <dl className="grid grid-cols-2 gap-5">
                {([['Strict success', pct(s[b].strict, s[b].total)], ['Lenient success', pct(s[b].lenient, s[b].total)], ['Median time per task', `${s[b].medianSeconds.toFixed(1)} s`], [`Tokens, all ${s[b].total} tasks`, mtok(s[b].tokens)]] as const).map(([k, v]) => (
                  <div key={k}><dt className="text-sm text-muted-foreground">{k}</dt><dd className="mt-1 font-display text-3xl font-bold">{v}</dd></div>
                ))}
              </dl>
            </Spot>
          ))}
        </div>
      </Section>

      <Section title="Per task, by browser" intro="Switch between time, tokens and steps.">
        <Spot><BenchmarkChart /></Spot>
      </Section>

      <Section title={`All ${TASKS.length * 2} runs`} intro="Strict: the answer came from the target site itself. Lenient: a correct answer from any web source counts, such as an archive copy.">
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-muted/40 text-left text-muted-foreground">
              <tr>{['Task', 'Browser', 'Strict', 'Lenient', 'Time (s)', 'Tokens', 'Steps', 'Judge’s note'].map((h, i) => <th key={h} className={`p-3 font-medium ${i >= 4 && i <= 6 ? 'text-right' : ''}`}>{h}</th>)}</tr>
            </thead>
            <tbody className="[&_td]:border-t [&_td]:p-3">
              {TASKS.flatMap((t) => backends.map((b) => (
                <tr key={`${t.id}-${b}`}>
                  <td className="whitespace-nowrap">{t.id}</td>
                  <td className="whitespace-nowrap">{BACKENDS[b].label}</td>
                  <td><Verdict ok={t[b].strict} /></td>
                  <td><Verdict ok={t[b].lenient} /></td>
                  <td className="text-right font-mono">{t[b].seconds.toFixed(1)}{t[b].disrupted && <sup className="text-primary">*</sup>}</td>
                  <td className="text-right font-mono">{t[b].tokens.toLocaleString('en')}</td>
                  <td className="text-right font-mono">{t[b].steps}</td>
                  <td className="text-muted-foreground">{t[b].note}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted-foreground"><sup className="text-primary">*</sup> The browser was restarted once during this run by a test running on the same server; DeskAuto gave the agent a fresh browser and it continued. Its time and tokens include that.</p>
      </Section>

      <Section title="How it was run">
        <ul className="grid max-w-3xl list-disc gap-2 pl-5 text-muted-foreground">
          <li>{TASKS.length} tasks from WebVoyager, one per site, each run once on the <Link href="/docs/browser-runs" className="text-primary underline underline-offset-4">Playwright and local Browser Use</Link> browsers of a DeskAuto install ({BENCH.host}), on {BENCH.date}.</li>
          <li>Model: {BENCH.model} for every run, at autonomy “{BENCH.autonomy}”.</li>
          <li>Judging: each answer was checked against the WebVoyager reference and the run’s step trace. Strict means the answer came from the target site itself; lenient accepts a correct answer from any web source, such as an archive copy.</li>
        </ul>
      </Section>
    </>
  );
}
