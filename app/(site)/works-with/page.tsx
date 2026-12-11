import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Bot, Globe, Hand, Plug, Search, Server, ShieldCheck, Webhook } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Tiles } from '@/components/site/shell';
import { PROVIDERS } from '@/lib/providers/catalog';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Integrations · Desk',
  description: 'The models, tools and cloud browsers Desk works with: seven model providers, MCP servers, web search, HTTP APIs and Cloudflare Browser Run.',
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

      <Section eyebrow="Cloud browsers" title="Cloudflare Browser Run, for browser-only tasks." intro="Add one Cloudflare browser per account or API key, then pick one in New task.">
        <Tiles items={[
          ['What you add', 'The account ID and an API token with the Browser Run → Edit permission (Read cannot start a browser).', <Globe key="i" />],
          ['Window size', '1920×1080 by default, or 1600×900, 1440×900, 1366×768, 1280×800. Changeable later, for new tasks.', <Plug key="i" />],
          ['Test', 'Opens a real browser on the account and closes it, and shows Cloudflare’s own error if it refuses.', <ShieldCheck key="i" />],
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
