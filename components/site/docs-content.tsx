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
        <><C>MAX_SESSIONS</C> (3 desktops), <C>MAX_BROWSER_SESSIONS</C> (30 browser-only sessions), <C>SESSION_IDLE_MINUTES</C> (15), <C>MAX_STEPS</C> (none).</>,
        <><C>DESKTOP_IMAGE</C>, <C>DESKTOP_MEMORY_MB</C> (3072), <C>DESKTOP_CPUS</C> (2), <C>DOCKER_HOST</C>.</>,
        <><C>ALLOW_PRIVATE_NETWORK</C>: lets read_webpage reach private addresses.</>,
        <><C>AGENT_MODEL</C>, <C>OBSERVER_MODEL</C>, <C>EMBED_MODEL</C> and <C>AZURE_OPENAI_*</C>: fallback models used when no configuration on the Models page fits.</>,
      ]} />
      <P>The app refuses requests whose Host is not localhost or in ALLOWED_HOSTS, and refuses cross-site writes.</P>
    </>,
  },
  {
    slug: 'desktop', title: 'Desktops', summary: 'Where desktop tasks run: this server (Docker) or E2B.',
    body: <>
      <P>A desktop task runs on this server’s Docker by default. Add an E2B account on Integrations (Desktop (E2B), with its API key) and New task lets you pick it instead, per task.</P>
      <div className="overflow-x-auto rounded-xl border bg-card text-sm">
        <table className="w-full">
          <thead className="bg-muted/50 text-left"><tr><th className="p-3" /><th className="p-3">This server (Docker)</th><th className="p-3">E2B</th></tr></thead>
          <tbody className="[&_td]:border-t [&_td]:p-3 [&_td]:align-top">
            <tr><td className="text-muted-foreground">Desktop</td><td>Ubuntu 24.04, GNOME, 1920×1080 (the model sees 1280×720)</td><td>Ubuntu 22.04, XFCE, 1280×720</td></tr>
            <tr><td className="text-muted-foreground">Agent tools</td><td>Screen, shell, and browser tools on the desktop’s Chrome</td><td>Screen and shell; web pages through the screen (no browser tools: E2B’s image has no Chrome debugging port)</td></tr>
            <tr><td className="text-muted-foreground">Profiles</td><td>Yes: logins and files kept between tasks</td><td>No</td></tr>
            <tr><td className="text-muted-foreground">Live view</td><td>noVNC through DeskAuto’s own port</td><td>E2B’s noVNC stream</td></tr>
            <tr><td className="text-muted-foreground">Needs</td><td>Docker and the <C>cua-desktop</C> image (<C>pnpm image</C>)</td><td>An E2B API key; billed by E2B</td></tr>
          </tbody>
        </table>
      </div>
      <H>This server (Docker)</H>
      <P>Each task gets its own container from <C>cua-desktop</C>: Ubuntu 24.04 with a full GNOME session at 1920×1080, Chrome, LibreOffice, Files and a terminal.</P>
      <L items={[
        'The live view is noVNC through the app’s own port, scaled to your window. Take over gives you the mouse and keyboard; Give control back returns it.',
        'The model sees screenshots at 1280×720; its clicks are scaled back to the real screen.',
        <>Profiles keep a desktop’s browser logins and files between tasks (Docker volumes named <C>cua-profile-&lt;name&gt;</C>). One desktop per profile at a time.</>,
        'Each desktop is capped by DESKTOP_MEMORY_MB and DESKTOP_CPUS.',
        'A desktop stays open after a task for follow-ups and closes after SESSION_IDLE_MINUTES idle (15). Running desktops, and ones waiting for your answer, are never closed this way.',
        'The agent may not install software or run a browser of its own from the shell; it uses the browser tools for web pages.',
      ]} />
      <H>E2B</H>
      <L items={[
        'DeskAuto starts E2B’s desktop sandbox through @e2b/desktop at 1280×720, the size the model works in, so screenshots need no scaling.',
        'Screen actions (click, type, keys, scroll up/down, drag) and shell commands go to the sandbox; large outputs are saved there as files.',
        'E2B ends a sandbox after its timeout; DeskAuto extends it while the session is open and ends it when the session closes.',
        'Test on the integration starts a real desktop, takes a screenshot and ends it.',
      ]} />
    </>,
  },
  {
    slug: 'browser-runs', title: 'Browser-only runs', summary: 'Tasks in a browser only: Cloudflare, Browserbase, Browser Use, or Cloudbrowser in the cloud, or Playwright or Browser Use on your own server.',
    body: <>
      <P>Pick Browser only in New task to run a task in a browser instead of a desktop. Add a browser on Integrations first; with several, New task lets you pick one per task.</P>
      <div className="overflow-x-auto rounded-xl border bg-card text-sm">
        <table className="w-full">
          <thead className="bg-muted/50 text-left"><tr><th className="p-3">Provider</th><th className="p-3">Needs</th><th className="p-3">How a run works</th><th className="p-3">Watching</th></tr></thead>
          <tbody className="[&_td]:border-t [&_td]:p-3 [&_td]:align-top">
            <tr><td className="font-semibold">Cloudflare Browser Run</td><td>Account ID + API token with <strong className="text-foreground">Browser Run → Edit</strong> (Read is not enough)</td><td>REST <C>POST …/browser-run/devtools/browser</C> → session; CDP; <C>DELETE</C> at the end</td><td>The page, refreshed every 2 s</td></tr>
            <tr><td className="font-semibold">Browserbase</td><td>API key (project ID optional)</td><td><C>POST /v1/sessions</C> → <C>connectUrl</C> (CDP); released with <C>REQUEST_RELEASE</C></td><td>Browserbase’s live view; Take over</td></tr>
            <tr><td className="font-semibold">Browser Use (cloud)</td><td>API key</td><td><C>POST /api/v4/browsers</C> → <C>cdpUrl</C>; stopped with <C>PATCH</C> <C>{'{"action":"stop"}'}</C></td><td>Browser Use’s live view; Take over</td></tr>
            <tr><td className="font-semibold">Cloudbrowser</td><td>API key from the Console</td><td><C>POST /browsers</C> → wait for create operation → CDP grant; delete and wait for the delete operation at task end</td><td>The page, refreshed every 2 s; the owner can watch the separate authenticated Console</td></tr>
            <tr><td className="font-semibold">Playwright (local)</td><td>Nothing: runs on this server</td><td>One shared Playwright server container; each task connects and gets its own fresh browser in it</td><td>The page, refreshed every 2 s</td></tr>
            <tr><td className="font-semibold">Browser Use (local)</td><td>Nothing: runs on this server</td><td>One shared container with open-source browser-use and Chromium; each task gets its own headless Chromium (CDP), and the agent can hand it whole web tasks</td><td>The page, refreshed every 2 s</td></tr>
          </tbody>
        </table>
      </div>
      <H>For every provider</H>
      <L items={[
        'The agent drives the page with the browser tools (open, read, click, fill, tabs) plus page screenshot, key press and scroll. There is no desktop, shell or files.',
        'Browser actions run one at a time, in the order the agent asked for them; type_secret fills a password field by its ref in one step.',
        'When the task ends (done, failed or stopped) DeskAuto ends the browser at the provider, so it stops billing, and the session moves to Sessions. Reopen starts a fresh browser with the same notebook and memory; logins do not carry over.',
        'Window size is set per integration (1920×1080 by default; 1600×900, 1440×900, 1366×768 or 1280×800).',
        'Test on the integration opens a real browser and closes it. Errors give the provider’s own reason (401/403 credentials, 402 credit, 429 limits), never your key.',
      ]} />
      <H>Self-hosted Playwright</H>
      <L items={[
        <>The first task starts a container named <C>desk-playwright</C> from Microsoft’s Playwright image, matching DeskAuto’s Playwright version, running <C>playwright run-server</C>. Its port is published on 127.0.0.1 only.</>,
        'The container keeps running between tasks and restarts with Docker. Every task connects and gets its own browser in it, closed when the task ends; tasks running at once do not see each other.',
        'If DeskAuto’s Playwright is upgraded, the container is replaced with the matching image on the next task.',
        <>Logs: <C>docker logs desk-playwright</C>.</>,
      ]} />
      <H>Browser Use on your server</H>
      <L items={[
        <>The first task builds an image from <C>docker/browseruse</C> (Chromium and <a href="https://github.com/browser-use/browser-use" className="text-primary underline underline-offset-4">browser-use</a> 1.0.12, MIT; a few minutes) and starts a container named <C>desk-browseruse</C>. Its API and each browser’s DevTools port are published on 127.0.0.1 only; it uses Docker’s default network, never the host’s.</>,
        'Every task gets its own headless Chromium in it (as many at once as MAX_BROWSER_SESSIONS), closed when the task ends. DeskAuto’s agent drives it with the usual browser tools.',
        <>The agent also gets <C>browser_use</C>: it hands a whole web task (research across sites, a long form) to the browser-use agent, which works in the same browser, with the same tabs and logins, and reports back. browser-use uses the task’s own model and key (Anthropic, OpenAI, Gemini, Azure OpenAI, Ollama Cloud or OpenAI-compatible; not Bedrock).</>,
        'browser-use cannot ask you questions or use the Vault: the agent signs in first with type_secret and never puts passwords in a browser_use task. Its own steps are not in DeskAuto’s trace; the task and its result are.',
        'browser-use writes and runs Python inside its container to drive the browser. Keep tools that change things on Ask for sensitive work, as with any agent that reads web pages.',
        <>Telemetry, update checks and sign-in prompts are switched off in the image. Logs: <C>docker logs desk-browseruse</C>.</>,
      ]} />
      <H>Cloudbrowser</H>
      <P>Create an API key in your Cloudbrowser account (not a CDP URL) and save it as a Browser integration. DeskAuto creates a new Chrome browser for the task, waits for it to run, and issues a browser-scoped CDP grant. It does not reuse or delete any existing browser in your account. The CDP URL is kept server-side. You can <a href="https://cloudbrowser.tv/browser-in-browser">open the Chrome desktop in your browser</a> from Cloudbrowser’s signed-in Console; DeskAuto does not embed its Live View or issue a share link.</P>
      <P>A CDP disconnect is not deletion. At task end, DeskAuto requests deletion and waits for the provider operation; deletion automatically revokes that browser’s grants. If cleanup cannot be confirmed, check the Console for the DeskAuto-named browser. Auto-pause is left enabled. A process crash can still leave a browser in your account; check the Console if the task ended unexpectedly. DeskAuto sets the page viewport through Playwright, not the hosted desktop’s native window size. The provider’s plan and browser-hour limits still apply. Reopening a DeskAuto task starts a fresh browser, not the previous saved profile.</P>
      <H>Cloudflare</H>
      <P>Cloudflare closes a browser after 10 minutes without activity (keep_alive); DeskAuto keeps it alive while the agent waits for your answer.</P>
    </>,
  },
  {
    slug: 'chrome-extension', title: 'Your own Chrome', summary: 'The DeskAuto Chrome extension: run a task in a tab you share, with your logins, from Chrome or the dashboard.',
    body: <>
      <P>The DeskAuto extension lets a task work in one tab of your own Chrome, signed in as you, while you watch. It needs Chrome 125 or later and a DeskAuto your browser can reach.</P>
      <H>Install</H>
      <L items={[
        <>Download it: <Link href="/chrome-extension" className="text-primary underline underline-offset-4">Chrome extension</Link>, or Account → Chrome extension when signed in (<C>/api/ext/download</C>, a zip of the repo’s <C>extension/</C> folder).</>,
        <>Unzip, open <C>chrome://extensions</C>, turn on Developer mode, Load unpacked, and pick the <C>deskauto</C> folder. (Chrome installs packaged .crx extensions only from the Web Store.)</>,
        'Click the DeskAuto icon to open the side panel, enter the address you open DeskAuto at, and Connect. DeskAuto asks you to sign in if needed, then to Approve.',
        'When you install it, Chrome lists what the extension may do: use the page debugger, read and change data on websites, show notifications, manage downloads, talk to helper apps on your computer, and manage tab groups. It only acts on a tab you share, and only while a task runs.',
        'Approve creates an API key named “Chrome extension” (Account → API keys). Revoking it disconnects the extension at once.',
        'To update: download again, unzip over the same folder, and click Reload on DeskAuto in chrome://extensions. (On a Mac, unzipping next to the old folder makes “deskauto 2”: remove the extension, delete the old folder, load the new one and Connect again.) The version is on the extension’s card and in the side panel’s menu.',
      ]} />
      <H>The side panel</H>
      <L items={[
        'A chat for the shared tab, built into the extension: your messages, the agent’s replies, and each run of its thinking and steps folded into one line (“Clicking… · 2 steps · 1s”) that opens to show every step in plain words.',
        'Questions come with quick replies, approvals with Allow and Deny; password requests open DeskAuto, where they go to the Vault. Type / for skills.',
        'Follow-ups continue the same task: the session stays open between tasks (it lets go of your tab when a task ends) and closes after 15 idle minutes. New chat (+) closes it and starts fresh.',
      ]} />
      <H>On the page</H>
      <L items={[
        'While a task works, the page glows orange and a “DeskAuto is working here · Stop” pill sits at the top; its Stop gives the tab back at once.',
        'An orange cursor glides to each button and field just before the agent clicks or types.',
        'The shared tab sits in an orange “DeskAuto” tab group while it is shared.',
        'You can use other tabs meanwhile: the extension keeps the shared tab drawn in the background (focus emulation and a tiny screencast, as Claude in Chrome does; on macOS it clicks from inside the page instead).',
        'After each click or typing step the agent waits for the page to settle and learns what changed (a dialog, a new page, a longer list, or nothing), so it does not click blindly.',
      ]} />
      <H>Run a task</H>
      <L items={[
        'From Chrome: share the tab (Let DeskAuto use this tab), then type what you want in the side panel.',
        'From DeskAuto: share a tab first (Let DeskAuto use this tab), then New task → Browser only → Your Chrome: ‹tab›. Or click Use my Chrome: Chrome shows a notification, and only Allow there shares your current tab (Deny, or 60 s, refuses).',
        'Either way the task is a normal session: it shows in Sessions with its steps, trace and costs, and you can switch sides halfway.',
        'The agent uses its usual browser tools in that tab only. It cannot open, close or switch tabs, open browser contexts, or close your browser; Chrome pages, the Web Store and your DeskAuto tab cannot be shared.',
      ]} />
      <H>Stopping</H>
      <L items={[
        'Stop in the side panel, the × on Chrome’s “started debugging this browser” banner, or closing the tab: the task stops with “You took your Chrome tab back.”',
        'A sleeping laptop, a closed browser or a lost network: the task stops with “Your Chrome went away.” after at most 60 seconds. Nothing replaces your browser.',
        'Stopping the task in DeskAuto detaches from the tab and leaves it open.',
      ]} />
      <H>How it works</H>
      <L items={[
        <>While signed in, the extension keeps a WebSocket to <C>/ext/connect</C> on your server (its key is the first message, never in a URL), pings every 20 s and reconnects on its own.</>,
        'The agent loop runs in the extension, next to the tab: only while a task runs does it attach chrome.debugger, and it reads, clicks and types with direct DevTools commands (no Playwright), each with a time limit.',
        'The model stays on your server: each model call goes over the WebSocket to DeskAuto, which makes it with the session’s model and keys and streams the answer back. Keys never reach the browser; the session, its steps and costs are saved on your server.',
        <>The side panel is built into the extension (<C>pnpm build</C> bundles it from the dashboard’s components) and talks to your DeskAuto with a 12-hour token from <C>/api/ext/panel-token</C> that only works for this chat; revoking the key ends it at once.</>,
        <>Behind a reverse proxy, forward WebSocket upgrades for <C>/ext/connect</C> (nginx: <C>proxy_set_header Upgrade $http_upgrade</C>). The DevTools endpoint refuses anything that came through a proxy.</>,
      ]} />
    </>,
  },
  {
    slug: 'skills', title: 'Skills', summary: 'Know-how the agent loads when it needs it: built-in skills and your team’s own.',
    body: <>
      <P>A skill is a short playbook: when to use it, and how. The agent always sees the list of skills (name and “when to use it”) and loads one in full when it fits, the way a person checks a guide before a task.</P>
      <H>Built in</H>
      <L items={[
        <><C>computer-use</C>, <C>computer-use-e2b</C>, <C>browser-use</C>, <C>chrome-use</C>: how to work on each kind of session. The one for the session’s kind is always attached (Your Chrome gets <C>chrome-use</C> and <C>browser-use</C>).</>,
        <><C>site-search</C>: use the site’s own search and filters before any search engine. <C>research-and-compare</C>: open each result, extract the same fields, present a table. <C>sign-in</C>: Vault secrets by name. <C>fill-forms</C>: field by field, check, ask before anything irreversible.</>,
      ]} />
      <H>Your team’s skills</H>
      <L items={[
        'On the Skills page: a name (like linkedin-job-search), when to use it, the instructions in Markdown, and optional reference notes the agent reads only when it needs them.',
        'Shared with the whole team; anyone can add one, its author or an admin edits it. A skill’s text becomes agent instructions: add only skills you trust.',
      ]} />
      <H>Recipes: show it once</H>
      <L items={[
        'In the Chrome side panel, press Record and do a task yourself in the shared tab: each click, what you typed into which field, and every page you open is listed as you go. Passwords are never recorded.',
        'Press Stop: DeskAuto writes a recipe from your steps, a short how-to that names the page’s own buttons and fields, with your values as examples and personal details as placeholders. Read it, edit it, and save it.',
        'A recipe is a team skill for its site: every Chrome task on that site (linkedin.com, its subdomains too) gets it from the start. The Skills page shows which site each recipe is for.',
      ]} />
      <H>Attaching a skill</H>
      <L items={[
        <>Start a message with <C>/skill-name</C> (in the chat, New task, Chrome’s side panel, or over MCP): the skill is in force for the whole session, follow-ups and restarts included. Type <C>/</C> to see them.</>,
        'New task also has a skill picker; the session shows attached skills as chips you can remove.',
        <>Over MCP, <C>list_skills</C> lists them and <C>start_task</C> accepts <C>/skill-name</C> at the start of the task.</>,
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
    slug: 'integrations', title: 'Integrations', summary: 'MCP servers, web search, HTTP APIs, browsers and E2B desktops.',
    body: <>
      <L items={[
        'MCP servers: a URL (streamable HTTP) with headers, or a local command with environment variables.',
        'Web search: DuckDuckGo with no key, or Tavily, Brave, Serper or Exa; adds web_search and read_webpage.',
        'HTTP APIs: a base URL, allowed methods, a description the agent reads, and an optional secret header.',
        'Browsers: Cloudflare Browser Run, Browserbase, Browser Use, Cloudbrowser or self-hosted Playwright, where browser-only tasks run (see Browser-only runs).',
        'Desktops (E2B): run desktop tasks on E2B instead of this server (see Desktops).',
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
    slug: 'mcp', title: 'Connect over MCP', summary: 'Let Claude, Cursor or your own agent start and drive DeskAuto tasks.',
    body: <>
      <P>DeskAuto is an MCP server too. Another platform (Claude, Cursor, your own agent) connects to <C>/api/mcp</C> over Streamable HTTP with an API key, and can start tasks on desktops or browsers, follow them, answer their questions, stop and close them. It acts as the person who made the key: their sessions, profiles and Vault only.</P>
      <H>Connect</H>
      <L items={[
        'In DeskAuto, open Account → Connect over MCP, name a key after the platform, and create it. Copy it at once: it is shown only then (only a SHA-256 of it is stored).',
        'Give the platform the URL and the key as a bearer token. The page shows a ready configuration to copy.',
        'Revoke a key there at any time; a disabled or removed person’s keys stop working at once.',
      ]} />
      <Code>{`{
  "mcpServers": {
    "deskauto": {
      "type": "http",
      "url": "https://your-deskauto/api/mcp",
      "headers": { "Authorization": "Bearer dka_…" }
    }
  }
}`}</Code>
      <H>Tools</H>
      <L items={[
        <><C>list_options</C>: models, presets, templates, profiles, browsers and desktops (with ids), autonomy levels.</>,
        <><C>start_task</C>: a new session (desktop or browser, with an optional browser, desktop, profile, model, preset and autonomy) running the task; returns its id and a link to watch it.</>,
        <><C>list_sessions</C>, <C>get_session</C> (status, current action, what is waiting for you, the latest message, the notebook) and <C>get_steps</C>.</>,
        <><C>answer</C>: a question (or “Decide yourself”), an approval (allow true/false), or a password as <C>secret_value</C>, saved to your Vault and never shown to the agent.</>,
        <><C>send_message</C> (a follow-up), <C>stop_session</C>, <C>close_session</C>, <C>reopen_session</C>.</>,
      ]} />
      <H>A typical flow</H>
      <P>start_task → poll get_session every few seconds → when status is waiting_for_you, answer → when it is idle (a desktop) or closed (a browser), read last_message and the notebook. A person can open the session’s url to watch it live at any time.</P>
      <H>Clients</H>
      <P>Clients on the current MCP protocol and on the 2025 one (which open with initialize) both work; the 2025 ones are served statelessly, one request at a time.</P>
    </>,
  },
  {
    slug: 'architecture', title: 'Architecture', summary: 'How the pieces fit.',
    body: <>
      <L items={[
        <><C>server.mjs</C> runs Next.js and proxies each desktop’s live view at <C>/live/&lt;id&gt;/</C> on the same port, checking sign-in and ownership.</>,
        'Each run is a Mastra agent with the session’s model, memory and tools; its stream becomes the step log, sent to the browser over server-sent events.',
        'Desktops are Mastra sandboxes (screen, keyboard, shell): Docker containers on this server, or E2B desktops. Browser tools speak Playwright to the desktop’s Chrome, or to a browser from Cloudflare, Browserbase, Browser Use, Cloudbrowser or the self-hosted Playwright server.',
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
      <P>Check Docker is running, the image exists (<C>pnpm image</C>), and MAX_SESSIONS (desktops) is not reached. The session closes as failed with the reason in its step log.</P>
      <H>Could not start the cloud browser</H>
      <P>The reason comes from the provider: credentials (401/403), no credit or spending cap (402, Browser Use), or a limit (429: too many browsers at once, or Cloudflare’s free-plan daily browser time). The session closes as failed with the reason in its log.</P>
      <H>The Playwright server did not start</H>
      <P>The first task pulls Microsoft’s Playwright image and fetches Playwright inside the container, which can take a few minutes. Check <C>docker logs desk-playwright</C>; it is ready when it prints “Listening on ws://0.0.0.0:3000/”.</P>
      <H>The Browser Use server did not start</H>
      <P>The first task builds the image (Chromium and browser-use), which takes a few minutes; check <C>docker logs desk-browseruse</C>. If browser_use says a model cannot be used, pick a non-Bedrock model for the task.</P>
      <H>E2B desktop errors</H>
      <P>Check the API key with Test on the integration. E2B desktops have no browser tools; the agent uses web pages through the screen.</P>
      <H>Refusing to listen on 0.0.0.0</H>
      <P>Set APP_PASSWORD before exposing the app beyond localhost, and add the host name you use to ALLOWED_HOSTS (otherwise: Unknown host).</P>
    </>,
  },
];

export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);
