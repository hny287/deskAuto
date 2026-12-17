import type { Metadata } from 'next';
import { ChevronDown } from 'lucide-react';
import { PageHead } from '@/components/site/shell';

export const metadata: Metadata = { title: 'FAQ · DeskAuto', description: 'Answers about DeskAuto: desktops, browsers and your own Chrome, models, data, secrets, limits and costs.' };

const faq: [string, React.ReactNode][] = [
  ['What is DeskAuto?', 'A self-hosted web app that gives an AI agent its own computer for each task: a full Ubuntu 24.04 desktop (GNOME, Chrome, LibreOffice, a shell) in a Docker container or on E2B, or just a browser (Cloudflare, Browserbase, Browser Use, or Playwright or Browser Use on your own machine), or a tab you share in your own Chrome. You watch it work live, answer its questions, and see every step it took.'],
  ['Desktop or browser only: which should I pick?', 'Desktop when the task needs apps, files or the shell, or when you want to take over the mouse; it stays open for follow-ups. Browser only for web tasks: it needs no Docker capacity on your server and closes as soon as the task is done.'],
  ['Which models can drive it?', 'Anthropic, OpenAI, Azure OpenAI, Google Gemini, Amazon Bedrock, Ollama Cloud and any OpenAI-compatible server. The agent’s model must be able to see images. Keys are added on the Models page, encrypted, and tested before use.'],
  ['Does it need a GPU?', 'No. The models run at the provider; your server runs the app, Postgres and the desktops (about 1 GB of memory per desktop in use, capped at 3 GB and 2 CPUs by default).'],
  ['Where does my data live?', 'In your own Postgres: accounts, settings, sessions, every step of the log, notebooks, agent memory and traces. Screenshots are never stored: they live in memory while a desktop is open and are gone when it closes.'],
  ['Are my passwords safe?', 'Secrets sit in the Vault, sealed with AES-256-GCM. The agent types them by name with type_secret and never sees the value; they are blanked from the step log, stored events and traces. It is not allowed to type into a password field itself.'],
  ['Can I take over?', 'On a desktop, yes: Take over gives you the mouse and keyboard in the live view, and Give control back hands it back. Browser-only sessions are watched, not driven.'],
  ['What happens when it needs me?', 'It asks with a question card, usually with quick replies and always with “Decide yourself”. Codes and choices are a tap; passwords go straight into the Vault. Autonomy decides how often it asks: only when truly blocked (the default), before anything irreversible, or often.'],
  ['How long can a task run?', 'There is no step limit by default: it runs until the goal is met or you press Stop. A preset can set step, time or token budgets.'],
  ['Does a browser session close itself?', 'A cloud browser does: when its task ends (done, failed or stopped) the browser is ended at the provider, so billing stops, and the session moves to Sessions; reopen starts a fresh browser with the same notebook and memory. A local browser (Playwright, Browser Use local) stays open with its pages and logins until you close the session. Each browser has an After a task setting on the Integrations page to change this.'],
  ['What happens if the server restarts?', 'Runs that were working or waiting on you resume on a fresh desktop or browser, with the same session, notebook and memory. Whatever was open on the old screen is gone.'],
  ['How many tasks can run at once?', 'Desktops and browsers are counted separately: MAX_SESSIONS for desktops (3 by default) and MAX_BROWSER_SESSIONS for browser-only tasks (30 by default), both in .env. Providers add their own limits: Cloudflare’s free plan allows 3 browsers at once and 10 browser-minutes a day; Browser Use starts projects at 10 at once. The self-hosted Playwright server runs as many browsers as your machine can hold.'],
  ['Can I see what it costs?', 'Yes. Every session has a Metrics tab (cost, turns, average cost per turn, tokens, cache share) and a trace page; the Observability page adds totals per day, model, tool and person. Prices come from a built-in list or the prices you set on a model.'],
  ['Which browser providers can I use?', 'In the cloud: Cloudflare Browser Run, Browserbase or Browser Use. On your own server: Playwright (a fresh browser for every task in one container) or Browser Use (open-source browser-use, which the agent can hand whole web tasks to). Add them on Integrations; with several, New task lets you pick one.'],
  ['Can it use my own browser and logins?', 'Yes, with the DeskAuto Chrome extension: share one tab and the agent works in it with its usual browser tools, while you watch. Start, follow and answer tasks from Chrome’s side panel or from DeskAuto, and take the tab back any time (Stop, the × on Chrome’s banner, or close the tab). It cannot reach tabs you did not share, open or close tabs, or close your browser. Download it from the Chrome extension page or Account → Chrome extension.'],
  ['What are skills?', 'Know-how the agent loads when it needs it, like a person checking a playbook: how to use a desktop, a browser or your own Chrome, how to search a site, sign in, fill forms or compare results. Your team adds its own on the Skills page (say, “LinkedIn job search”). The agent picks fitting skills itself; start a message with /skill-name to attach one for the whole session.'],
  ['How do I update the extension?', 'Download it again from your DeskAuto (Account → Chrome extension), unzip it over the same folder, and click Reload on DeskAuto in chrome://extensions. On a Mac, double-clicking the zip next to the old folder makes a new “deskauto 2” folder instead: then remove the extension, delete the old folder, and load the new one (Connect once more). The version is on the extension’s card and in the side panel’s menu.'],
  ['Why is the extension a .zip and not in the Chrome Web Store?', 'Chrome on Windows and macOS installs packaged extensions only from the Web Store, so for now you load it unpacked: unzip, chrome://extensions, Developer mode, Load unpacked. Each DeskAuto serves its own copy, so it always matches your server.'],
  ['Can desktops run somewhere else than my server?', 'Yes, on E2B: add your E2B API key on Integrations (Desktop (E2B)) and pick it in New task. E2B’s desktop is Ubuntu 22.04 with XFCE at 1280×720, with screen and shell tools but no browser tools and no profiles.'],
  ['Which Cloudflare token permission does a browser need?', 'Browser Run → Edit on the account you enter (older docs call it Browser Rendering – Edit). Read is not enough: starting a browser is a write. Test on the integration opens and closes a real browser to check.'],
  ['Does it support HTTPS?', 'Not by itself yet: the app serves plain HTTP. Put it behind a reverse proxy that terminates TLS and add its host name to ALLOWED_HOSTS.'],
];

export default function Faq() {
  return (
    <>
      <PageHead eyebrow="FAQ" title="Questions people ask before they give an agent a computer." />
      <div className="mx-auto grid max-w-4xl gap-3 px-6 py-16">
        {faq.map(([q, a]) => (
          <details key={q} className="group rounded-2xl border bg-card">
            <summary className="flex cursor-pointer list-none items-center gap-4 p-5 font-display text-lg font-semibold">
              {q}<ChevronDown className="ml-auto size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-5 pb-5 leading-relaxed text-muted-foreground">{a}</div>
          </details>
        ))}
      </div>
    </>
  );
}
