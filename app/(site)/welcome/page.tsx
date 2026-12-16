import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Bot, Brain, Check, Database, Eye, Hand, KeyRound, LifeBuoy, Lock, Monitor, Plug, RotateCcw, Sparkles, Terminal, Users, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Code, Tiles } from '@/components/site/shell';
import { ArtifactVisual, MetricsVisual, ProductFrame, QuestionVisual, RunsOn, TraceVisual } from '@/components/site/visuals';
import { PROVIDERS } from '@/lib/providers/catalog';
import { INSTALL_PROMPT } from '@/lib/install-prompt';
import { Count, Gradient, Reveal, ShardsBackground, Shiny, Spot } from '@/components/site/bits';

export const metadata: Metadata = {
  title: 'DeskAuto: agents with their own computers',
  description: 'Give an AI agent a full Linux desktop or a cloud browser. Watch it work live, answer its questions with a tap, and see every step it took. Self-hosted.',
};

const facts: [string, string][] = [
  ['7', 'places to run a task'],
  [String(PROVIDERS.length), 'model providers'],
  ['10', 'MCP tools for other platforms'],
  ['0', 'secrets ever shown to the model'],
];

const steps: [string, string][] = [
  ['Describe the task', 'In plain words, or from a template with blanks. Pick where it runs, the model and how often it may ask you.'],
  ['It works on its own computer', 'Apps, files, a browser and a shell, the way a person would use them. You watch it live.'],
  ['It asks when it must', 'A code it received, a choice only you can make, a password. You answer with a tap.'],
  ['It shows the result', 'A table, a chart, cards or the file it made, right in the chat. Every step stays in the trace.'],
];

const install = `git clone https://github.com/hny287/deskAuto.git
cd deskAuto
cp .env.example .env   # APP_SECRET, DATABASE_URL
pnpm install
pnpm image             # the desktop image, ~4 min
pnpm build && pnpm start
# open /setup; APP_PASSWORD is the setup code`;

const mcpConfig = `{
  "mcpServers": {
    "deskauto": {
      "type": "http",
      "url": "https://your-deskauto/api/mcp",
      "headers": { "Authorization": "Bearer dka_…" }
    }
  }
}`;

/** One page rhythm: every section the same width, padding and spacing. */
const Band = ({ id, children, tint }: { id?: string; children: React.ReactNode; tint?: boolean }) => (
  <section id={id} className={`scroll-mt-16 border-t ${tint ? 'bg-card/40' : ''}`}>
    <div className="mx-auto max-w-7xl px-6 py-24">{children}</div>
  </section>
);

const Eyebrow = ({ children }: { children: React.ReactNode }) => <p className="font-mono text-xs uppercase tracking-widest text-primary">{children}</p>;

/** A centered heading over full-width content. */
const Head = ({ eyebrow, title, intro }: { eyebrow: string; title: string; intro?: React.ReactNode }) => (
  <div className="mx-auto mb-14 max-w-3xl text-center">
    <Eyebrow>{eyebrow}</Eyebrow>
    <h2 className="mt-3 text-4xl font-bold leading-tight md:text-5xl">{title}</h2>
    {intro && <p className="mt-5 text-lg leading-relaxed text-muted-foreground">{intro}</p>}
  </div>
);

/** Text and a visual side by side, vertically centered, 5:7; flip puts the visual first. */
const Split = ({ eyebrow, title, children, visual, flip }: { eyebrow: string; title: string; children: React.ReactNode; visual: React.ReactNode; flip?: boolean }) => (
  <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
    <div className={`lg:col-span-5 ${flip ? 'lg:order-2' : ''}`}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-3 text-4xl font-bold leading-tight">{title}</h2>
      <div className="mt-6 grid gap-5 text-lg leading-relaxed text-muted-foreground">{children}</div>
    </div>
    <div className={`min-w-0 lg:col-span-7 ${flip ? 'lg:order-1' : ''}`}>{visual}</div>
  </div>
);

const Points = ({ items }: { items: [React.ReactNode, React.ReactNode][] }) => (
  <ul className="grid gap-3 text-base">
    {items.map(([icon, text], i) => <li key={i} className="flex gap-3"><span className="mt-0.5 shrink-0 text-primary [&_svg]:size-5">{icon}</span><span>{text}</span></li>)}
  </ul>
);

export default function Home() {
  return (
    <>
      {/* Hero: centered, then the product; the shards are behind this section only */}
      <div className="relative isolate overflow-hidden">
      <ShardsBackground />
      <section className="mx-auto max-w-7xl px-6 pb-24 pt-20 lg:pt-28">
        <div className="mx-auto max-w-5xl text-center">
          <p className="font-mono text-xs uppercase tracking-widest"><Shiny>Computer-use agent · self-hosted</Shiny></p>
          <h1 className="mt-6 text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl">
            <span className="sr-only">Give the agent a computer. Get the work done.</span>
            <span aria-hidden className="grid justify-items-center gap-1"><Reveal text="Give the agent a computer." className="justify-center" /><Gradient>Get the work done.</Gradient></span>
          </h1>
          <p className="mx-auto mt-7 max-w-2xl text-lg leading-relaxed text-muted-foreground md:text-xl">DeskAuto gives every task its own Linux desktop or browser. The agent works until it is done; you watch, answer its questions with a tap, and see everything it did.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="outline"><a href="#tour">Take the tour</a></Button>
          </div>
        </div>
        <div className="mt-16"><ProductFrame /></div>
        <p className="mt-4 text-center text-xs text-muted-foreground">The session screen, drawn with the app’s own components. Example session; the desktop is a real DeskAuto desktop.</p>
      </section>
      </div>

      {/* Facts: four equal cards */}
      <section className="border-t">
        <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-6 py-14 lg:grid-cols-4">
          {facts.map(([n, t]) => (
            <Spot key={t} className="text-center">
              <dt className="font-display text-6xl font-extrabold tracking-tight text-primary"><Count value={n} /></dt>
              <dd className="mt-2 text-sm text-muted-foreground">{t}</dd>
            </Spot>
          ))}
        </dl>
      </section>

      <Band id="tour" tint>
        <Head eyebrow="How it works" title="From a sentence to a finished task, while you watch." />
        <ol className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {steps.map(([t, d], i) => (
            <li key={t}><Spot className="h-full">
              <span className="grid size-9 place-items-center rounded-full bg-primary/15 font-mono text-sm font-bold text-primary">{i + 1}</span>
              <h3 className="mt-4 font-display text-xl font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </Spot></li>
          ))}
        </ol>
      </Band>

      <Band>
        <Head eyebrow="Three places to work" title="A whole computer, a browser, or your own Chrome." intro="Pick per task. Questions, the Vault, memory, traces and costs work the same way in all three." />
        <RunsOn />
      </Band>

      <Band tint>
        <Split eyebrow="Human in the loop" title="It asks only when it must. You answer with a tap." visual={<QuestionVisual />}>
          <p>By default the agent is autonomous and asks only when it is truly blocked. Every question comes with quick replies, and <strong className="text-foreground">Decide yourself</strong> is always one of them.</p>
          <Points items={[
            [<Hand key="i" />, 'Three autonomy levels: only when blocked, before anything irreversible, or often.'],
            [<KeyRound key="i" />, 'Passwords go into the Vault, never the chat. The agent types them without seeing them.'],
            [<Eye key="i" />, 'It knows you are watching but not driving, and says what matters on screen in words.'],
          ]} />
        </Split>
      </Band>

      <Band>
        <Split flip eyebrow="Results" title="It shows the answer, not a paragraph about it." visual={<ArtifactVisual />}>
          <p>When a visual says it better, the agent draws one right in the chat. Everything else is Markdown.</p>
          <Points items={[
            [<Check key="i" />, 'Stats, tables, bar and line charts'],
            [<Check key="i" />, 'Cards with links and images, checklists, files it made'],
            [<Check key="i" />, 'From a fixed, validated set: nothing the model writes runs in your browser'],
          ]} />
        </Split>
      </Band>

      <Band tint>
        <Split eyebrow="Observability" title="See what it thought, what it did and what it cost." visual={<TraceVisual />}>
          <p>Every run is traced: each model call with its reasoning, each tool call with its input, output and time. Example numbers:</p>
          <MetricsVisual />
        </Split>
      </Band>

      <Band>
        <Head eyebrow="Everything around it" title="Built for real work, by a team." />
        <Tiles items={[
          ['Memory that lasts', 'Older steps become observations, the task notebook is never compacted, and long-term memory carries across sessions on a profile.', <Brain key="i" />],
          ['Profiles keep logins', 'A desktop profile keeps its browser logins and files between tasks, so the agent signs in once.', <RotateCcw key="i" />],
          ['Integrations', 'MCP servers, web search, HTTP APIs, five browser providers, your own Chrome and E2B desktops. Each tool: Auto, Ask or Off.', <Plug key="i" />],
          ['Prompting space', 'Presets with instructions, a model per role and budgets; task templates with blanks.', <Wand2 key="i" />],
          ['Skills', 'Know-how the agent loads when it needs it: built in for desktops, browsers and your Chrome, plus your team’s own. Attach one with /name.', <Sparkles key="i" />],
          ['Teams', 'Owner, admins and members, invited by link. Sessions, memory and the Vault are private to each person.', <Users key="i" />],
          ['Survives restarts', 'A run in progress resumes after a restart, with the same notebook and memory.', <LifeBuoy key="i" />],
        ]} />
      </Band>

      <Band tint>
        <Split flip eyebrow="Connect over MCP" title="Let your other tools run tasks here." visual={<Code>{mcpConfig}</Code>}>
          <p>DeskAuto is an MCP server. Claude, Cursor or your own agent can start tasks, follow them, answer their questions and close them, with an API key that acts as you.</p>
          <Points items={[
            [<Plug key="i" />, 'start_task, get_session, answer, send_message, stop, close, reopen'],
            [<KeyRound key="i" />, 'Keys are shown once, stored as a hash, and revocable'],
          ]} />
          <Link href="/docs/mcp" className="w-fit text-base font-semibold text-primary underline underline-offset-4">How to connect</Link>
        </Split>
      </Band>

      {/* Two equal halves */}
      <Band>
        <div className="grid gap-6 lg:grid-cols-2">
          <Spot className="h-full p-8">
            <Eyebrow>Models</Eyebrow>
            <h2 className="mt-3 text-3xl font-bold">Bring the model you trust.</h2>
            <p className="mt-3 text-muted-foreground">Any model that can see images can drive the desktop. Keys are encrypted and tested before use.</p>
            <div className="mt-6 grid grid-cols-2 gap-2">
              {PROVIDERS.map((p) => <span key={p.id} className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2.5 text-sm"><Bot className="size-4 shrink-0 text-primary" />{p.label}</span>)}
            </div>
          </Spot>
          <Spot className="h-full p-8">
            <Eyebrow>Security</Eyebrow>
            <h2 className="mt-3 text-3xl font-bold">Your server, your data, your secrets.</h2>
            <p className="mt-3 text-muted-foreground">DeskAuto runs on your machine with your own Postgres. <Link href="/security" className="text-primary underline underline-offset-4">How secrets stay out of prompts and logs</Link>.</p>
            <div className="mt-6 grid gap-2">
              {([[<Lock key="i" />, 'Secrets sealed with AES-256-GCM, typed by name, never shown to the model'], [<Monitor key="i" />, 'Screenshots live in memory only, gone when a desktop closes'], [<Database key="i" />, 'Sessions, memory and traces in your Postgres, filtered before writing']] as [React.ReactNode, string][]).map(([icon, t]) => (
                <span key={t} className="flex items-start gap-3 rounded-xl border bg-background px-3 py-2.5 text-sm"><span className="mt-0.5 text-primary [&_svg]:size-4">{icon}</span>{t}</span>
              ))}
            </div>
          </Spot>
        </div>
      </Band>

      <Band tint>
        <Head eyebrow="Get started" title="Running in about five minutes." intro={<>Linux with Docker, Node 22, pnpm and Postgres 16 with pgvector. <Link href="/get-started" className="text-primary underline underline-offset-4">Full guide</Link>.</>} />
        <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-3">
            <p className="flex items-center gap-2 font-medium"><Terminal className="size-4 text-primary" aria-hidden /> Install by hand</p>
            <p className="text-sm text-muted-foreground">Clone, configure, build the desktop image and the app, then start it.</p>
            <Code>{install}</Code>
          </div>
          <div className="grid min-w-0 content-start gap-3">
            <p className="flex items-center gap-2 font-medium"><Sparkles className="size-4 text-primary" aria-hidden /> Or let your AI agent install it</p>
            <p className="text-sm text-muted-foreground">Paste this into Claude Code, Cursor, Codex or any coding agent that can run commands on your server. It asks you about your database and address, and never prints your secrets.</p>
            <div className="max-h-52 overflow-y-auto rounded-xl"><Code>{INSTALL_PROMPT}</Code></div>
          </div>
        </div>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg"><Link href="/get-started">Read the guide <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/product"><Sparkles />See the product</Link></Button>
        </div>
      </Band>
    </>
  );
}
