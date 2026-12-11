import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Bot, Brain, Database, Eye, Hand, KeyRound, LifeBuoy, Lock, Monitor, Plug, RotateCcw, Sparkles, Users, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Code, Section, Tiles } from '@/components/site/shell';
import { ArtifactVisual, MetricsVisual, ProductFrame, QuestionVisual, RunsOn, TraceVisual } from '@/components/site/visuals';
import { PROVIDERS } from '@/lib/providers/catalog';
import { Count, Gradient, HeroRays, Magnetic, Reveal, Shiny, Spot } from '@/components/site/bits';

export const metadata: Metadata = {
  title: 'Desk auto: agents with their own computers',
  description: 'Give an AI agent a full Linux desktop or a cloud browser. Watch it work live, answer its questions with a tap, and see every step it took. Self-hosted.',
};

const facts: [string, string][] = [
  ['1920×1080', 'a full Ubuntu 24.04 desktop with GNOME, Chrome, LibreOffice and a shell, per task'],
  ['6', 'places to run: Docker on your server or E2B for desktops; Cloudflare, Browserbase, Browser Use or self-hosted Playwright for browsers'],
  [String(PROVIDERS.length), 'model providers, from Anthropic and OpenAI to any OpenAI-compatible server'],
  ['0', 'screenshots or passwords stored in the clear: the Vault types secrets the model never sees'],
];

const steps: [string, string][] = [
  ['Describe the task', 'In plain words, or from a template with blanks. Pick where it runs, the model and how often it may ask you.'],
  ['It works on its own computer', 'The agent uses the desktop the way a person would: apps, files, Chrome, the shell. You watch it live.'],
  ['It asks when it must', 'A code it received, a choice only you can make, a password. You answer with a tap; passwords go straight into the Vault.'],
  ['It shows the result', 'A table, a chart, cards or the file it made, right in the chat. Every step, thought and cost stays in the trace.'],
];

const install = `git clone <your Desk auto repository> desk && cd desk
cp .env.example .env          # APP_SECRET, DATABASE_URL (Postgres 16 + pgvector)
pnpm install
pnpm image                    # the desktop image: Ubuntu 24.04 GNOME, Chrome, LibreOffice
pnpm build && pnpm start      # then open it and create the owner account`;

export default function Home() {
  return (
    <>
      {/* Hero */}
      <div className="relative isolate">
      <HeroRays />
      <section className="mx-auto grid max-w-7xl gap-12 px-6 pb-20 pt-16 lg:pt-24">
        <div className="grid items-end gap-8 lg:grid-cols-[1.6fr_1fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest"><Shiny>Computer-use agent · self-hosted</Shiny></p>
            <h1 className="mt-5 text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl"><span className="sr-only">Give the agent a computer. Get the work done.</span><span aria-hidden><Reveal text="Give the agent a computer." /><Gradient>Get the work done.</Gradient></span></h1>
          </div>
          <div>
            <p className="text-lg leading-relaxed text-muted-foreground">Desk auto gives every task its own Linux desktop, or a browser in the cloud. The agent works until it is done; you watch, answer its questions with a tap, and see everything it did.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Magnetic><Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button></Magnetic>
              <Magnetic><Button asChild size="lg" variant="outline"><a href="#tour">Take the tour</a></Button></Magnetic>
            </div>
          </div>
        </div>
        <ProductFrame />
        <p className="-mt-6 text-center text-xs text-muted-foreground">The session screen, drawn with the app’s own components. Example session; the desktop is a real Desk auto desktop.</p>
      </section>
      </div>

      {/* Facts */}
      <section className="border-y bg-card/60">
        <dl className="mx-auto grid max-w-7xl gap-px px-6 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([n, t]) => (
            <div key={t} className="py-10 pr-6">
              <dt className="font-display text-5xl font-extrabold tracking-tight text-primary"><Count value={n} /></dt>
              <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">{t}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Section id="tour" eyebrow="How it works" title="From a sentence to a finished task, while you watch.">
        <ol className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {steps.map(([t, d], i) => (
            <li key={t}><Spot className="h-full">
              <span className="font-mono text-sm text-primary">0{i + 1}</span>
              <h3 className="mt-3 font-display text-xl font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </Spot></li>
          ))}
        </ol>
      </Section>

      <Section eyebrow="Two places to work" title="A whole computer, or just a browser." intro="Pick per task. The step log, questions, Vault, memory, traces and costs work the same way in both.">
        <RunsOn />
      </Section>

      <Section eyebrow="Human in the loop" title="It asks only when it must, and you answer with a tap.">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <div className="grid gap-4 text-muted-foreground">
            <p className="text-lg leading-relaxed">By default the agent is autonomous: it asks only when it is truly blocked. Every question comes with quick replies, and <strong className="text-foreground">Decide yourself</strong> is always one of them.</p>
            <ul className="grid gap-3 text-sm">
              <li className="flex gap-3"><Hand className="mt-0.5 size-4 shrink-0 text-needs-you" />Three autonomy levels: only when blocked, before anything irreversible, or often.</li>
              <li className="flex gap-3"><KeyRound className="mt-0.5 size-4 shrink-0 text-primary" />When it needs a password, you type it into the Vault, never the chat. The agent types it without seeing it.</li>
              <li className="flex gap-3"><Eye className="mt-0.5 size-4 shrink-0 text-info" />It knows you are watching but not driving, and describes what matters on screen in words too.</li>
            </ul>
          </div>
          <QuestionVisual />
        </div>
      </Section>

      <Section eyebrow="Results" title="It shows the answer, not a paragraph about it.">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <ArtifactVisual />
          <div className="grid gap-4 text-muted-foreground">
            <p className="text-lg leading-relaxed">When a visual says it better, the agent draws one in the chat: stats, tables, bar and line charts, cards with links, checklists and the files it made. Everything else is Markdown.</p>
            <p className="text-sm">From a fixed, validated set of components: nothing the model writes ever runs in your browser.</p>
          </div>
        </div>
      </Section>

      <Section eyebrow="Observability" title="See what it thought, what it did and what it cost." intro="Every run is traced: each model call with its reasoning, every tool call with its input, output and duration, and where the time went. Numbers below are an example.">
        <div className="grid items-start gap-6 lg:grid-cols-[1.3fr_1fr]">
          <TraceVisual />
          <div className="grid gap-4">
            <MetricsVisual />
            <p className="text-sm leading-relaxed text-muted-foreground">Prompt caching keeps long runs cheap: each step reads the conversation so far from the cache at a tenth of the price.</p>
          </div>
        </div>
      </Section>

      <Section eyebrow="Everything around it" title="Built for real work, by a team.">
        <Tiles items={[
          ['Memory that lasts', 'Long tasks stay coherent: older steps are compacted into observations, the task notebook is never compacted, and long-term memory carries across sessions on a profile.', <Brain key="i" />],
          ['Profiles keep logins', 'A desktop profile keeps its browser logins and files between tasks, so the agent signs in once.', <RotateCcw key="i" />],
          ['Integrations', 'MCP servers, web search, HTTP APIs, four browser providers and E2B desktops. Set each tool to Auto, Ask or Off; with a more careful autonomy level, tools that change something ask first.', <Plug key="i" />],
          ['Prompting space', 'Presets with instructions, a model per role and budgets; task templates with blanks you fill in when you start.', <Wand2 key="i" />],
          ['Teams', 'Owner, admins and members, invited by link. Models and integrations are shared; sessions, memory and the Vault are private to each person.', <Users key="i" />],
          ['Survives restarts', 'A run in progress resumes after a restart on a fresh desktop, with the same notebook and memory.', <LifeBuoy key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Models" title="Bring the model you trust." intro="Any model that can see images can drive the desktop. Keys are encrypted at rest and tested before use.">
        <div className="flex flex-wrap gap-2">
          {PROVIDERS.map((p) => <span key={p.id} className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm"><Bot className="size-4 text-primary" />{p.label}</span>)}
        </div>
      </Section>

      <Section eyebrow="Security" title="Your server, your data, your secrets." intro={<>Desk auto runs on your own machine with your own Postgres. <Link href="/security" className="text-primary underline underline-offset-4">How it keeps secrets out of prompts, logs and traces</Link>.</>}>
        <Tiles cols="sm:grid-cols-3" items={[
          ['Secrets stay sealed', 'AES-256-GCM in the Vault; typed by name, never shown to the model, blanked from logs and traces.', <Lock key="i" />],
          ['No stored screenshots', 'Screenshots live in memory while a desktop is open, and are gone when it closes.', <Monitor key="i" />],
          ['Everything in Postgres', 'Sessions, steps, memory and traces in your database, filtered before anything is written.', <Database key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Get started" title="Running in about five minutes." intro={<>Linux with Docker, Node 22, pnpm and Postgres 16 with pgvector. <Link href="/get-started" className="text-primary underline underline-offset-4">Full guide</Link>.</>}>
        <Code>{install}</Code>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg"><Link href="/get-started">Read the guide <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/product"><Sparkles />See the product</Link></Button>
        </div>
      </Section>
    </>
  );
}
