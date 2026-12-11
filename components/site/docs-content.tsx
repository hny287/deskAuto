/** The docs: one entry per page at /docs/<slug>. Facts from the code; keep them in step with it. */
import Link from 'next/link';
import { Code } from './shell';

export type Doc = { slug: string; title: string; summary: string; body: React.ReactNode };

const P = ({ children }: { children: React.ReactNode }) => <p className="leading-relaxed text-muted-foreground">{children}</p>;
const H = ({ children }: { children: React.ReactNode }) => <h2 className="mt-6 font-display text-2xl font-bold">{children}</h2>;
const L = ({ items }: { items: React.ReactNode[] }) => <ul className="grid list-disc gap-2 pl-5 text-muted-foreground marker:text-primary">{items.map((x, i) => <li key={i} className="leading-relaxed">{x}</li>)}</ul>;
const C = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">{children}</code>;

export const DOCS: Doc[] = [
  {
    slug: 'quickstart', title: 'Quickstart', summary: 'Install, create the owner account, add a model, run a task.',
    body: <>
      <P>Needs Linux with Docker, Node 22, pnpm and Postgres 16 with pgvector.</P>
      <Code>{`cp .env.example .env     # APP_SECRET, APP_PASSWORD, DATABASE_URL
pnpm install
pnpm image               # the desktop image
pnpm build && pnpm start # http://127.0.0.1:3000`}</Code>
      <L items={[
        <>Open <C>/setup</C> and enter APP_PASSWORD as the setup code to create the owner account.</>,
        'On Models, add a model that can see images and press Test.',
        'Press New task, describe the task and pick Desktop or Browser only.',
      ]} />
      <P>The full guide is on <Link href="/get-started" className="text-primary underline underline-offset-4">Get started</Link>.</P>
    </>,
  },
  {
    slug: 'configuration', title: 'Configuration', summary: 'Every .env setting and what it does.',
    body: <>
      <P>Read from <C>.env</C> when the server starts (variables already set in the environment win).</P>
      <L items={[
        <><C>APP_SECRET</C>: 32+ random characters; seals secrets and signs sign-in cookies. Never change it after secrets are stored.</>,
        <><C>APP_PASSWORD</C>: the owner setup code; required to listen beyond localhost.</>,
        <><C>DATABASE_URL</C>, <C>PG_SCHEMA</C>: the Postgres database (with pgvector) and schema (default public).</>,
        <><C>PORT</C>, <C>HOST</C>, <C>ALLOWED_HOSTS</C>: where the server listens (3000 on 127.0.0.1) and which Host names it accepts.</>,
        <><C>MAX_SESSIONS</C> (3), <C>SESSION_IDLE_MINUTES</C> (15), <C>MAX_STEPS</C> (none).</>,
        <><C>DESKTOP_IMAGE</C>, <C>DESKTOP_MEMORY_MB</C> (3072), <C>DESKTOP_CPUS</C> (2), <C>DOCKER_HOST</C>.</>,
        <><C>ALLOW_PRIVATE_NETWORK</C>: lets read_webpage reach private addresses.</>,
        <><C>AGENT_MODEL</C>, <C>OBSERVER_MODEL</C>, <C>EMBED_MODEL</C> and <C>AZURE_OPENAI_*</C>: fallback models used when no configuration on the Models page fits.</>,
      ]} />
      <P>The app refuses requests whose Host is not localhost or in ALLOWED_HOSTS, and refuses cross-site writes.</P>
    </>,
  },
  {
    slug: 'desktop', title: 'Desktops', summary: 'The Ubuntu GNOME image, resolution, profiles, take over, idle close.',
    body: <>
      <P>Each desktop task gets its own container from <C>cua-desktop</C> (built with <C>pnpm image</C>): Ubuntu 24.04 with a full GNOME session at 1920×1080, Chrome, LibreOffice, Files and a terminal.</P>
      <L items={[
        'The live view is noVNC through the app’s own port, scaled to your window. Take over gives you the mouse and keyboard; Give control back returns it.',
        'The model sees screenshots at 1280×720; its clicks are scaled back to the real screen.',
        <>Profiles keep a desktop’s browser logins and files between tasks (Docker volumes named <C>cua-profile-&lt;name&gt;</C>). One desktop per profile at a time.</>,
        'Each desktop is capped by DESKTOP_MEMORY_MB and DESKTOP_CPUS.',
        'A desktop stays open after a task for follow-ups and closes after SESSION_IDLE_MINUTES idle (15). Running desktops, and ones waiting for your answer, are never closed this way.',
        'The agent may not install software or run a browser of its own from the shell; it uses the browser tools for web pages.',
      ]} />
    </>,
  },
  {
    slug: 'browser-runs', title: 'Browser-only runs', summary: 'Tasks on a Cloudflare Browser Run headless Chrome.',
    body: <>
      <P>Pick Browser only in New task to run on Cloudflare Browser Run instead of a desktop. Add the account on Integrations first: a Cloudflare browser with the account ID and an API token with <strong className="text-foreground">Browser Run → Edit</strong> (Read is not enough). Add several to use several accounts or keys, and pick one per task.</P>
      <H>How a run works</H>
      <L items={[
        <>Desk creates a session over REST: <C>POST /accounts/&#123;id&#125;/browser-run/devtools/browser?keep_alive=600000&amp;targets=true</C>.</>,
        'Playwright connects to that session over CDP and the agent drives the page with the browser tools plus page screenshot, key press and scroll.',
        <>When the task ends (done, failed or stopped) Desk ends the session with <C>DELETE …/devtools/browser/&#123;session&#125;</C> and the session moves to Sessions. Reopen starts a fresh browser with the same notebook and memory.</>,
        'While it waits for your answer the browser is kept alive. Cloudflare closes a browser after keep_alive (10 minutes) without activity.',
        'Window size is set per integration (1920×1080 by default; 1600×900, 1440×900, 1366×768 or 1280×800).',
        'The live view is the page the agent is on, refreshed every 2 seconds. Logins do not carry over between runs.',
      ]} />
    </>,
  },
  {
    slug: 'models', title: 'Models', summary: 'Providers, roles and prices.',
    body: <>
      <P>Add configurations on the Models page: Azure OpenAI, OpenAI, Anthropic, Google Gemini, Amazon Bedrock, Ollama Cloud or any OpenAI-compatible server. Keys are sealed and every configuration has a Test button.</P>
      <L items={[
        'agent: drives the computer. It must accept images.',
        'observer: writes Observational Memory (compacting older steps).',
        'embedder: optional, for semantic recall across sessions.',
        'Presets can pick a model per role; a task can pick its model in New task.',
        'Costs use a built-in price list, or the input, output and cached prices you set on a configuration.',
      ]} />
    </>,
  },
  {
    slug: 'integrations', title: 'Integrations', summary: 'MCP servers, web search, HTTP APIs, Cloudflare browsers.',
    body: <>
      <L items={[
        'MCP servers: a URL (streamable HTTP) with headers, or a local command with environment variables.',
        'Web search: DuckDuckGo with no key, or Tavily, Brave, Serper or Exa; adds web_search and read_webpage.',
        'HTTP APIs: a base URL, allowed methods, a description the agent reads, and an optional secret header.',
        'Cloudflare browsers: where browser-only tasks run (see Browser-only runs).',
      ]} />
      <P>Secrets are sealed and never sent back to the browser. Per tool you choose Auto, Ask (wait for your approval) or Off; tools that change something ask by default unless the autonomy level allows them.</P>
    </>,
  },
  {
    slug: 'asking-and-autonomy', title: 'Asking and autonomy', summary: 'When the agent involves you, and how you answer.',
    body: <>
      <P>Three autonomy levels, set per task and changeable from the session: only when truly blocked (the default), before irreversible steps, or often.</P>
      <L items={[
        'ask_user shows a question card with up to 6 quick replies and always “Decide yourself”. Pending questions are pinned above the reply box.',
        'For a password it asks with a secret name: you type it into the Vault, never the chat.',
        'The agent is told you watch its screen but cannot operate it, so it never asks you to click or log in yourself.',
        'Approvals: tools set to Ask wait for you before they run.',
      ]} />
    </>,
  },
  {
    slug: 'vault', title: 'Vault', summary: 'Secrets the agent types without seeing.',
    body: <>
      <P>Each person’s secrets are sealed with AES-256-GCM under a key derived with scrypt from APP_SECRET.</P>
      <L items={[
        <><C>type_secret</C> takes a secret’s name and, on a web page, the field’s ref: the field is filled in one step. Without a ref it types into the focused field.</>,
        'Browser actions run one at a time in order, so a Sign in click never lands while a password is still being entered.',
        'browser_fill refuses password fields; anything typed there by mistake is blanked from the log.',
        'Secret values are replaced by [secret] in the model’s view, stored events and traces. The screenshot taken right after type_secret is withheld.',
      ]} />
    </>,
  },
  {
    slug: 'memory', title: 'Memory', summary: 'Notebook, observational memory, long-term memory, recall.',
    body: <>
      <L items={[
        'The task notebook (goal, done, next, lists) is the agent’s own and is never compacted.',
        'Observational Memory compacts older steps into observations: by 30% of the model’s window, and at most 60k message tokens (40k for reflection).',
        'Long-term memory belongs to a profile (or to you, without one) and carries across sessions; edit it on the Memory page.',
        'Semantic recall searches past sessions when an embedding model is configured.',
        'Screenshots leave the model’s view 4 at a time (3 to 6 are shown); outputs over 4 KB on a desktop are saved to a file with a preview.',
      ]} />
    </>,
  },
  {
    slug: 'observability', title: 'Observability', summary: 'Traces, metrics, costs and prompt caching.',
    body: <>
      <L items={[
        'Every run is traced with Mastra tracing into the same Postgres. Before anything is stored, model prompts, images, streaming chunks and Vault values are removed.',
        'The trace page shows each run as an execution timeline (model time and each tool call on one time axis) and a Decisions panel with the step’s thinking, words, tokens, cost and tool input and output.',
        'Each session has a Metrics tab: cost, turns, average cost per turn, tokens, cached share, tool failures, median turn time, questions asked and where the time went.',
        'The Observability page totals cost and tokens per day, model, person and tool (with p50/p95 times).',
        'Prompt caching: a cache breakpoint after the system prompt and automatic caching of the conversation, with the system prompt fixed for a run. Cache writes are priced at 1.25× input.',
      ]} />
    </>,
  },
  {
    slug: 'teams', title: 'Teams', summary: 'Roles and invites.',
    body: <>
      <L items={[
        'Roles: owner (created at /setup), admin and member. Admins invite people and manage the team.',
        'An invite is a one-time link, valid for 7 days, where the person chooses their password.',
        'Models, integrations, presets and templates are shared. Sessions, profiles, memory and the Vault are private to each person.',
        'Sign out everywhere ends every sign-in of that account; disabled members cannot sign in.',
      ]} />
    </>,
  },
  {
    slug: 'architecture', title: 'Architecture', summary: 'How the pieces fit.',
    body: <>
      <L items={[
        <><C>server.mjs</C> runs Next.js and proxies each desktop’s live view at <C>/live/&lt;id&gt;/</C> on the same port, checking sign-in and ownership.</>,
        'Each run is a Mastra agent with the session’s model, memory and tools; its stream becomes the step log, sent to the browser over server-sent events.',
        'Desktops are Docker containers driven through a Mastra sandbox (screen, keyboard, shell); browser tools speak CDP to the desktop’s Chrome or to Cloudflare Browser Run.',
        <>Postgres through Kysely holds <C>users</C>, <C>model_configs</C>, <C>integrations</C>, <C>presets</C>, <C>templates</C>, <C>secrets</C>, <C>profiles</C>, <C>sessions</C>, <C>notebooks</C> and <C>events</C>; Mastra adds its <C>mastra_*</C> tables (memory, vectors with pgvector, traces).</>,
        'Runs that were going when the server stopped resume on start.',
      ]} />
    </>,
  },
  {
    slug: 'troubleshooting', title: 'Troubleshooting', summary: 'Real errors and their fixes.',
    body: <>
      <H>Cloudflare refused the token (401)</H>
      <P>The token needs Browser Run → Edit on the account whose ID you entered, with that account under Account Resources. A token with only Read gets 401. Check the ID is the Account ID, not a Zone ID. After changing permissions press Test; the token value does not change.</P>
      <H>invalid x-api-key</H>
      <P>The model provider rejected the key of the configuration the run used. Update it on the Models page and press Test.</P>
      <H>Could not start the desktop</H>
      <P>Check Docker is running, the image exists (<C>pnpm image</C>), and MAX_SESSIONS is not reached. The session closes as failed with the reason in its step log.</P>
      <H>Could not start the cloud browser</H>
      <P>The reason comes from Cloudflare: a token problem (401/403) or a limit (429, too many browsers or the free plan’s daily browser time). The session closes as failed with the reason in its log.</P>
      <H>Refusing to listen on 0.0.0.0</H>
      <P>Set APP_PASSWORD before exposing the app beyond localhost, and add the host name you use to ALLOWED_HOSTS (otherwise: Unknown host).</P>
    </>,
  },
];

export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);
