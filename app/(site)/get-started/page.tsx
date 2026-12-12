import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Code } from '@/components/site/shell';
import { INSTALL_PROMPT } from '@/lib/install-prompt';

export const metadata: Metadata = { title: 'Get started · DeskAuto', description: 'Install DeskAuto on a Linux server with Docker and Postgres, create the owner account and run a first task.' };

const env: [string, string][] = [
  ['APP_SECRET', '32+ random characters. Seals stored secrets (AES-256-GCM) and signs sign-in cookies. Keep it unchanged, or stored keys can no longer be decrypted.'],
  ['APP_PASSWORD', 'The setup code for the owner account at /setup. Required before the app will listen on anything but localhost.'],
  ['DATABASE_URL', 'Postgres 16 with the pgvector extension. Everything is stored here.'],
  ['PG_SCHEMA', 'Postgres schema to use (default public).'],
  ['PORT / HOST', 'Where server.mjs listens (default 3000 on 127.0.0.1).'],
  ['ALLOWED_HOSTS', 'Extra host names accepted in the Host header, comma separated (a public IP, or the name behind a reverse proxy).'],
  ['MAX_SESSIONS', 'Desktops open at once, Docker and E2B (default 3).'],
  ['MAX_BROWSER_SESSIONS', 'Browser-only sessions open at once, any provider (default 30). Local browsers use this server’s memory: roughly 300–500 MB each.'],
  ['SESSION_IDLE_MINUTES', 'An idle desktop closes after this long (default 15). Running or waiting desktops are never closed.'],
  ['DESKTOP_IMAGE', 'The desktop image (default cua-desktop:latest, built by pnpm image).'],
  ['DESKTOP_MEMORY_MB / DESKTOP_CPUS', 'Ceiling per desktop (defaults 3072 and 2).'],
  ['DOCKER_HOST', 'Another Docker daemon, if not the local one.'],
  ['MAX_STEPS', 'Optional step cap for every run (default: none).'],
  ['ALLOW_PRIVATE_NETWORK', 'Set to true to let read_webpage reach private addresses (off by default).'],
  ['AZURE_OPENAI_* / AGENT_MODEL / OBSERVER_MODEL / EMBED_MODEL', 'Optional fallback models from .env. Usually you add models on the Models page instead.'],
];

export default function GetStarted() {
  return (
    <>
      <PageHead eyebrow="Get started" title="Running in about five minutes.">
        <p>Linux with Docker, Node 22, pnpm and Postgres 16 with pgvector. No GPU: the models run at your provider.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild><a href="#ai-install"><Sparkles /> Install with your AI agent</a></Button>
          <Button asChild variant="outline"><a href="#install">Install by hand <ArrowRight data-icon="inline-end" /></a></Button>
          <Button asChild variant="outline"><a href="https://github.com/hny287/deskAuto" target="_blank" rel="noopener noreferrer">View on GitHub</a></Button>
        </div>
      </PageHead>

      <Section id="ai-install" title="Install with your AI agent" intro="Paste this prompt into Claude Code, Cursor, Codex or any coding agent that can run commands on your server. It follows the steps below, asks you about your database and address, and never prints your secrets.">
        <Code>{INSTALL_PROMPT}</Code>
      </Section>

      <Section id="install" title="1. Install" intro="Get the code, configure it, build the desktop image and the app.">
        <Code>{`git clone https://github.com/hny287/deskAuto.git deskauto && cd deskauto
cp .env.example .env     # set APP_SECRET, APP_PASSWORD and DATABASE_URL
pnpm install
pnpm image               # builds cua-desktop: Ubuntu 24.04 GNOME, Chrome, LibreOffice, noVNC (first time ~4 minutes)
pnpm build`}</Code>
      </Section>

      <Section title="2. Run it" intro={<>The app is <code className="font-mono text-foreground">server.mjs</code>: Next.js plus the live-desktop proxy, on one port. It listens on 127.0.0.1 unless you set HOST, and refuses to listen elsewhere without APP_PASSWORD.</>}>
        <div className="grid gap-4">
          <Code>{`pnpm start                                   # http://127.0.0.1:3000
PORT=3100 HOST=0.0.0.0 ALLOWED_HOSTS=203.0.113.7 pnpm start   # reachable from other machines`}</Code>
          <p className="text-sm text-muted-foreground">To keep it running, use a process manager. With pm2:</p>
          <Code>{`pm2 start "pnpm start" --name desk
pm2 save`}</Code>
          <p className="text-sm text-muted-foreground">Or keep it on localhost and tunnel one port; the live desktops come through the same port:</p>
          <Code>{`ssh -L 3000:127.0.0.1:3000 you@server   # then open http://localhost:3000`}</Code>
        </div>
      </Section>

      <Section title="3. Configure" intro="Everything in .env, read at start.">
        <div className="overflow-hidden rounded-2xl border bg-card">
          {env.map(([k, v]) => (
            <div key={k} className="grid gap-1 border-b p-4 last:border-0 sm:grid-cols-[minmax(0,18rem)_1fr] sm:gap-6">
              <code className="font-mono text-sm text-primary">{k}</code>
              <span className="text-sm text-muted-foreground">{v}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="4. First steps">
        <ol className="grid gap-3 md:grid-cols-2">
          {[
            ['Create the owner account', <>Open <code className="font-mono">/setup</code>, enter the setup code (your APP_PASSWORD), and choose your name, email and password. Invite the rest of the team from Team.</>],
            ['Add a model', 'On Models, add a configuration (Anthropic, OpenAI, Azure OpenAI, Gemini, Bedrock, Ollama Cloud or any OpenAI-compatible server) and press Test. The agent’s model must see images.'],
            ['Optional: a browser or an E2B desktop', <>For browser-only tasks, add a browser on Integrations: <strong className="text-foreground">Playwright</strong> and <strong className="text-foreground">Browser Use</strong> on your own server need nothing; Cloudflare needs the account ID and a token with Browser Run → Edit; Browserbase and Browser Use need an API key. To run desktops on E2B, add your E2B API key. Test checks each with a real browser or desktop.</>],
            ['Start a task', 'Press New task, describe it, pick Desktop or Browser only, and watch. Answer its questions from the card it shows.'],
          ].map(([t, d], i) => (
            <li key={String(t)} className="rounded-2xl border bg-card p-6">
              <span className="font-mono text-sm text-primary">0{i + 1}</span>
              <h3 className="mt-2 font-display text-xl font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-8 text-sm text-muted-foreground">More in the <Link href="/docs" className="text-primary underline underline-offset-4">docs</Link>, and fixes for common errors in <Link href="/docs/troubleshooting" className="text-primary underline underline-offset-4">Troubleshooting</Link>.</p>
      </Section>
    </>
  );
}
