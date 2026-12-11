import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ClipboardCheck, FileSpreadsheet, FormInput, Globe, Hand, Monitor, Radar, Search, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section } from '@/components/site/shell';

export const metadata: Metadata = {
  title: 'Use cases · Desk auto',
  description: 'What people hand to Desk auto: research and lead lists, back-office work in web consoles, data entry, reports, checking sites and testing web flows.',
};

type Mode = 'Desktop' | 'Browser only' | 'Either';
type Case = { icon: React.ReactNode; title: string; why: string; task: string; mode: Mode; asks: string };

const cases: Case[] = [
  { icon: <Search />, title: 'Research and lead lists', why: 'Long, repetitive searching across many pages, with a list that grows as it goes.',
    task: 'Find 50 CFOs at Series B fintechs in Europe and add them to ~/leads.csv. Keep going until there are 50.',
    mode: 'Desktop', asks: 'Which countries count as Europe, if it is unsure. Nothing else unless a site blocks it.' },
  { icon: <Settings />, title: 'Back office in web consoles', why: 'Admin work spread across SaaS dashboards that have no API, or one you never set up.',
    task: 'Log into the billing console and tell me what the $900 charge last month was for.',
    mode: 'Either', asks: 'Which login to use, and the password through the Vault. A 2FA code if the site sends one.' },
  { icon: <FormInput />, title: 'Forms and data entry', why: 'Copying rows from one place into a web form, one record at a time.',
    task: 'Enter every supplier in ~/Documents/suppliers.xlsx into the vendor portal’s new-vendor form.',
    mode: 'Desktop', asks: 'What to do with a row that fails validation, with quick replies like “Skip it” or “Fix it”.' },
  { icon: <FileSpreadsheet />, title: 'Reports from the web', why: 'Pulling numbers from several sites into a document someone will read.',
    task: 'Collect our competitors’ published prices and build a comparison spreadsheet in LibreOffice. Open it when you are done.',
    mode: 'Desktop', asks: 'Which competitors, if the task does not list them.' },
  { icon: <Radar />, title: 'Checking sites', why: 'Looking something up on a site regularly: an order status, a listing, a price.',
    task: 'Check whether the laptop on this product page is back in stock and what it costs today.',
    mode: 'Browser only', asks: 'Usually nothing. The browser closes when the answer is in.' },
  { icon: <ClipboardCheck />, title: 'Testing web flows', why: 'Walking through a sign-up or checkout the way a person would, and reporting what broke.',
    task: 'Go through the sign-up flow on our staging site with a test email and list every error or dead end you hit.',
    mode: 'Browser only', asks: 'The test email’s confirmation code, if the flow sends one.' },
];

const modeIcon = (m: Mode) => (m === 'Browser only' ? <Globe className="size-3.5" /> : m === 'Desktop' ? <Monitor className="size-3.5" /> : <><Monitor className="size-3.5" /><Globe className="size-3.5" /></>);

export default function UseCases() {
  return (
    <>
      <PageHead eyebrow="Use cases" title="Hand over the work you would otherwise click through yourself.">
        Desk auto fits tasks a person does at a computer: many pages, many steps, a few decisions. Each example below is a task you could type as it stands.
      </PageHead>

      <Section title="Six kinds of work it is good at." intro="For each: the task, where it runs best, and what the agent would ask you. Everything else it decides itself, at the default autonomy level.">
        <div className="grid gap-4 lg:grid-cols-2">
          {cases.map((c) => (
            <article key={c.title} className="flex flex-col gap-4 rounded-2xl border bg-card p-6">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary [&_svg]:size-5">{c.icon}</span>
                <div><h3 className="font-display text-xl font-semibold">{c.title}</h3><p className="mt-1 text-sm text-muted-foreground">{c.why}</p></div>
              </div>
              <blockquote className="rounded-xl border bg-background p-4 text-[15px] leading-relaxed">“{c.task}”</blockquote>
              <dl className="mt-auto grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
                <dt className="text-muted-foreground">Runs on</dt><dd className="flex items-center gap-1.5 font-medium text-primary">{modeIcon(c.mode)}{c.mode}</dd>
                <dt className="text-muted-foreground">It asks you</dt><dd className="flex gap-1.5"><Hand className="mt-0.5 size-3.5 shrink-0 text-needs-you" />{c.asks}</dd>
              </dl>
            </article>
          ))}
        </div>
      </Section>

      <Section title="Desktop or browser?" intro="A rule of thumb.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border bg-card p-6">
            <h3 className="flex items-center gap-2 font-display text-xl font-semibold"><Monitor className="size-5 text-primary" />Desktop</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">When the task makes or reads files, uses an app like LibreOffice, needs logins kept in a profile between tasks, or you want to take over the mouse yourself.</p>
          </div>
          <div className="rounded-2xl border bg-card p-6">
            <h3 className="flex items-center gap-2 font-display text-xl font-semibold"><Globe className="size-5 text-primary" />Browser only</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">When everything happens in web pages and you want it to end when the answer is in. No desktop to start, and the browser closes by itself.</p>
          </div>
        </div>
        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/product">How it works</Link></Button>
        </div>
      </Section>
    </>
  );
}
