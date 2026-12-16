import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Bot, Globe, Hand, Plug, Search, Server, ShieldCheck, Webhook } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Tiles } from '@/components/site/shell';
import { PROVIDERS } from '@/lib/providers/catalog';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Integrations · DeskAuto',
  description: 'The models, tools, browsers and desktops DeskAuto works with: seven model providers, MCP servers, web search, HTTP APIs, Cloudflare, Browserbase, Browser Use, Cloudbrowser, self-hosted Playwright, your own Chrome and E2B.',
};

const CONTROL: Record<string, [string, string]> = {
  recommended: ['Recommended', 'Its models can see the screen and drive the desktop.'],
  experimental: ['Experimental', 'Works with models that can see images; results vary.'],
  depends: ['Depends on the model', 'Any OpenAI-compatible server: works when the model you point it at can see images.'],
};

const search: [string, string][] = [['DuckDuckGo', 'No key needed'], ['Tavily', 'API key'], ['Brave', 'API key'], ['Serper', 'API key'], ['Exa', 'API key']];

const approval: [string, string, string][] = [
  ['Auto', 'Runs without asking.', 'The default for tools that only read, and for every tool at the default autonomy level (ask only when truly blocked).'],
  ['Ask', 'Stops for your approval before each call.', 'The default for tools that change something when the task asks before irreversible actions or checks in often.'],
  ['Off', 'The agent never sees the tool.', 'For anything you never want it to use.'],
];

export default function WorksWith() {
  return (
    <>
      <PageHead eyebrow="Integrations" title="Bring your models, tools and browsers.">
        Keys are encrypted at rest and never sent back to the browser. Each integration has a Test button, and you choose per tool whether the agent may use it alone.
      </PageHead>

      <Section eyebrow="Models" title={`${PROVIDERS.length} model providers.`} intro="Add a configuration per model on the Models page, with its own key and prices. The agent’s model must be able to see images; a cheaper model can do the memory work.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROVIDERS.map((p) => {
            const [label, note] = CONTROL[p.desktopControl] ?? [p.desktopControl, ''];
            return (
              <div key={p.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-6">
                <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-primary/12 text-primary"><Bot className="size-5" /></span><h3 className="font-display text-xl font-semibold">{p.label}</h3></div>
                <p className="text-sm leading-relaxed text-muted-foreground">{p.description}</p>
                <p className="mt-auto text-xs"><span className={cn('rounded-full px-2 py-0.5 font-semibold', p.desktopControl === 'recommended' ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>{label}</span> <span className="text-muted-foreground">{note}</span></p>
              </div>
            );
          })}
        </div>
      </Section>

      <Section eyebrow="Tools" title="Give the agent more than a computer.">
        <Tiles items={[
          ['MCP servers', 'Any Model Context Protocol server: a remote URL with headers, or a local command with environment variables. Its tools appear to the agent by name.', <Server key="i" />],
          ['Web search', <span key="t">Search and read pages without opening them on screen: {search.map(([n, k]) => `${n} (${k.toLowerCase()})`).join(', ')}.</span>, <Search key="i" />],
          ['HTTP APIs', 'Your own API by base URL, with the methods you allow and a header for auth. You write one line on what it is for; the agent reads it.', <Webhook key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Browsers" title="Five places to run a browser-only task." intro={<>Add as many as you like on Integrations, each with its own window size, then pick one in New task. <Link href="/docs/browser-runs" className="text-primary underline underline-offset-4">How browser runs work</Link>.</>}>
        <Tiles cols="sm:grid-cols-2" items={[
          ['Cloudflare Browser Run', 'An account ID and an API token with Browser Run → Edit (Read cannot start a browser). Watched as the page, refreshed every 2 s.', <Globe key="i" />],
          ['Browserbase', 'An API key (project ID optional). Comes with Browserbase’s live view, embedded in the session, which you can take over.', <Globe key="i" />],
          ['Browser Use (cloud)', 'An API key from the Browser Use cloud. Comes with its live view, embedded in the session, which you can take over.', <Globe key="i" />],
          ['Cloudbrowser', 'An API key from the Cloudbrowser account. DeskAuto creates a new Chrome browser and deletes it when the task ends. Watched as the page, refreshed every 2 s.', <Globe key="i" />],
          ['Playwright (local)', 'No key: DeskAuto runs one Playwright server container on your machine and gives every task its own fresh browser in it.', <Plug key="i" />],
          ['Browser Use (local)', 'No key: open-source browser-use and Chromium in one container on your machine. Every task gets its own browser, and the agent can hand whole web tasks to browser-use, using the task’s own model.', <Plug key="i" />],
        ]} />
        <p className="mt-4 text-sm text-muted-foreground">Test on each opens a real browser and closes it, and shows the provider’s own error if it refuses. When a task ends, its browser is ended at the provider so it stops billing.</p>
        <p className="mt-2 text-sm text-muted-foreground">Or no provider at all: with the <Link href="/chrome-extension" className="text-primary underline underline-offset-4">DeskAuto Chrome extension</Link>, a task runs in a tab you share in your own Chrome, with your logins.</p>
      </Section>

      <Section eyebrow="Desktops" title="This server, or E2B." intro={<>Desktop tasks run in a Docker container on your server by default. Add an E2B account to run them on E2B instead. <Link href="/docs/desktop" className="text-primary underline underline-offset-4">Compare them</Link>.</>}>
        <Tiles cols="sm:grid-cols-2" items={[
          ['This server (Docker)', 'Ubuntu 24.04 with GNOME at 1920×1080: screen, shell and browser tools on its Chrome, profiles that keep logins, take over in the live view.', <ShieldCheck key="i" />],
          ['E2B', 'E2B’s desktop: Ubuntu 22.04 with XFCE at 1280×720. Screen and shell (no browser tools, no profiles); needs an E2B API key.', <Plug key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Approvals" title="You decide what runs alone.">
        <div className="overflow-hidden rounded-2xl border bg-card">
          {approval.map(([m, what, when]) => (
            <div key={m} className="grid gap-1 border-b p-5 last:border-0 sm:grid-cols-[8rem_1fr_1.2fr] sm:gap-6">
              <span className="flex items-center gap-2 font-semibold">{m === 'Ask' && <Hand className="size-4 text-needs-you" />}{m}</span>
              <span className="text-sm">{what}</span>
              <span className="text-sm text-muted-foreground">{when}</span>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/security">Security</Link></Button>
        </div>
      </Section>
    </>
  );
}
