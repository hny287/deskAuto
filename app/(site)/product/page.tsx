import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Brain, Camera, FileText, Gauge, Globe, Hand, KeyRound, Layers, ListChecks, NotebookPen, Search, ShieldCheck, SquareTerminal, Timer, Users, Wand2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Tiles } from '@/components/site/shell';
import { ArtifactVisual, MetricsVisual, ProductFrame, QuestionVisual, RunsOn, TraceVisual } from '@/components/site/visuals';

export const metadata: Metadata = {
  title: 'Product · DeskAuto',
  description: 'How DeskAuto works: its own computer per task, three tool layers, questions you answer with a tap, results as visuals, memory that lasts and a trace of every step.',
};

const layers: [string, React.ReactNode, React.ReactNode][] = [
  ['Screen', 'Screenshots, clicks, typing, keys and scrolling, for anything visual: Files, LibreOffice, Text Editor, any installed app. The model sees the desktop at 1280×720; its clicks are scaled to the real 1920×1080 screen.', <Camera key="i" />],
  ['Browser', 'Reads a page as text with every element tagged (e1, e2, …), then clicks and fills by tag. Faster and more exact than pixels, and every action shows in the live view.', <Globe key="i" />],
  ['Shell', 'run_command and background processes for work no person would do by hand, like processing many files. Installing software and running a browser of its own are blocked.', <SquareTerminal key="i" />],
];

const autonomy: [string, string][] = [
  ['Only when truly blocked', '2FA codes, CAPTCHAs, information only you have. It decides everything else. The default.'],
  ['Also before irreversible actions', 'Sending, paying, deleting, posting.'],
  ['Check in often', 'Confirms its plan and each milestone.'],
];

export default function Product() {
  return (
    <>
      <PageHead eyebrow="Product" title="An agent that works on its own computer, while you watch.">
        Every task gets a desktop or a browser of its own. DeskAuto runs the agent until the goal is met, keeps you in the loop only where you are needed, and records everything it did.
      </PageHead>

      <Section eyebrow="The session screen" title="One screen for the whole task." intro="The live desktop on the left. On the right: what the agent thinks, does and says, its questions, and the results it shows. Stop, take over or close at any time.">
        <ProductFrame />
      </Section>

      <Section eyebrow="Where it runs" title="Desktop or browser, per task.">
        <RunsOn />
      </Section>

      <Section eyebrow="The agent loop" title="Three ways to act, one goal." intro="The agent looks, picks the tool that fits the step, acts, and checks it worked before moving on. It keeps going until the goal is met, with no step limit unless a preset sets a budget.">
        <Tiles items={layers} />
        <p className="mt-4 text-sm text-muted-foreground">In browser-only runs there is no desktop or shell: the agent gets the browser tools plus page screenshots, key presses and scrolling.</p>
      </Section>

      <Section eyebrow="Asking" title="Questions you answer with a tap.">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <div className="grid gap-4">
            <p className="text-lg leading-relaxed text-muted-foreground">Questions come with 2–5 quick replies, and you can always answer <strong className="text-foreground">Decide yourself</strong>. A pending question stays pinned above the reply box, and the reply box answers it.</p>
            <div className="overflow-hidden rounded-2xl border bg-card">
              {autonomy.map(([t, d]) => (
                <div key={t} className="flex gap-3 border-b p-4 last:border-0"><Hand className="mt-0.5 size-4 shrink-0 text-needs-you" /><span><span className="font-semibold">{t}</span><span className="block text-sm text-muted-foreground">{d}</span></span></div>
              ))}
            </div>
            <p className="flex gap-3 text-sm text-muted-foreground"><KeyRound className="mt-0.5 size-4 shrink-0 text-primary" />When it needs a password it asks with a password box: you type into the Vault, and it types the secret by name without seeing it.</p>
          </div>
          <QuestionVisual />
        </div>
      </Section>

      <Section eyebrow="Results" title="Visual answers, right in the chat.">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <ArtifactVisual />
          <Tiles cols="sm:grid-cols-2" items={[
            ['Stats and tables', 'Headline numbers and comparisons.', <ListChecks key="i" />],
            ['Bar and line charts', 'Up to three series.', <Gauge key="i" />],
            ['Cards, links, checklists', 'Options with images and links, sources, progress.', <Layers key="i" />],
            ['Files and Markdown', 'What it saved, and everything else as formatted text.', <FileText key="i" />],
          ]} />
        </div>
      </Section>

      <Section eyebrow="Memory" title="Long tasks stay on track." intro="Mastra memory in your Postgres, in layers.">
        <Tiles items={[
          ['Task notebook', 'The goal, what is done, what is next. Never compacted, and the agent keeps it current.', <NotebookPen key="i" />],
          ['Observational memory', 'Older steps fold into observations as the session grows (by 60k tokens at the latest), so context stays bounded.', <Brain key="i" />],
          ['Long-term memory', 'Per profile: what it learned about you, your preferences and sites. Editable on the Memory page.', <Users key="i" />],
          ['Recall', 'Searches past sessions on the same profile.', <Search key="i" />],
          ['Screenshots in a window', 'The model sees 3–6 recent screenshots; older ones leave four at a time so the prompt cache holds.', <Camera key="i" />],
          ['Big outputs to files', 'Results over 4 KB are saved on the desktop; the model gets the path and a preview.', <FileText key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Observability" title="A trace of every step." intro="Each model call with its summarised thinking, each tool call with input, output and duration, and where the time went: thinking, doing or waiting on you. Example numbers.">
        <div className="grid items-start gap-6 lg:grid-cols-[1.3fr_1fr]">
          <TraceVisual />
          <div className="grid gap-4">
            <MetricsVisual />
            <Tiles cols="" items={[
              ['Cost you can follow', 'Per turn, per session, per model and per day, from list prices or your own.', <Gauge key="i" />],
              ['Prompt caching', 'Each step reads the conversation so far from the cache at a tenth of the input price.', <Timer key="i" />],
            ]} />
          </div>
        </div>
      </Section>

      <Section eyebrow="Prompting space" title="Reusable ways of working.">
        <Tiles items={[
          ['Presets', 'Extra instructions, a model per role, the integrations to use, tools to turn off, and the autonomy level.', <Wand2 key="i" />],
          ['Templates', 'Tasks with {{blanks}}. New task shows a field per blank and starts only when they are filled.', <FileText key="i" />],
          ['Budgets', 'Optional limits on steps, minutes or tokens per run.', <Timer key="i" />],
          ['Skills', 'Know-how the agent loads on demand: computer, browser and Chrome use, site search, sign-in, forms, research, plus skills your team writes on the Skills page. Start a message with /name to attach one for the whole session.', <Sparkles key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Teams" title="One DeskAuto for the whole team.">
        <Tiles items={[
          ['Roles', 'Owner, admins and members. Admins manage the team; members run tasks.', <Users key="i" />],
          ['Invites', 'A one-time link, valid for 7 days.', <KeyRound key="i" />],
          ['Private by default', 'Models, integrations and presets are shared. Sessions, profiles, memory and the Vault belong to each person.', <ShieldCheck key="i" />],
        ]} />
        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/use-cases">See use cases</Link></Button>
        </div>
      </Section>
    </>
  );
}
