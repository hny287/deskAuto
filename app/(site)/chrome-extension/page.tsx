import type { Metadata } from 'next';
import { Bell, Ban, Brain, Check, Clapperboard, ClipboardList, Download, Eye, FileText, Gauge, Hand, Keyboard, KeyRound, Layers, MousePointer2, MousePointerClick, PanelRight, Plug, Radar, RotateCcw, ScanText, ShieldCheck, Sparkles, SquareStack, Timer, Video, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Tiles } from '@/components/site/shell';
import { Spot } from '@/components/site/bits';

export const metadata: Metadata = {
  title: 'Chrome extension · DeskAuto',
  description: 'Let your DeskAuto agent work in a Chrome tab you share, with your logins, while you watch. Start, follow and answer tasks from Chrome or the dashboard.',
};

// On your own DeskAuto the server hands out its copy; the static site (GitHub Pages) ships one built at deploy time.
const STATIC = !!process.env.NEXT_PUBLIC_SITE_STATIC;
const DOWNLOAD = STATIC ? `${process.env.NEXT_PUBLIC_BASE_PATH}/deskauto-chrome-extension.zip` : '/api/ext/download';

const steps: [string, string][] = [
  ['Download and load it', 'Unzip, open chrome://extensions, turn on Developer mode, Load unpacked, and pick the deskauto folder.'],
  ['Point it at your DeskAuto', 'Click the DeskAuto icon, enter the address you open DeskAuto at, Connect. Sign in if asked, then Approve.'],
  ['Share a tab', 'On any normal page: Let DeskAuto use this tab. Nothing is shared until you click it (or allow a request).'],
  ['Run a task', 'Type a goal in Chrome’s side panel, or start one in DeskAuto and pick Your Chrome. Watch it work in your tab.'],
];

const BASE = process.env.NEXT_PUBLIC_BASE_PATH;
// Panel screenshots: the real side panel, with example data (no real accounts).
const shots: [string, string, string][] = [
  ['chrome-chat', 'The chat', 'Each run folds into one line with its pictures; the clipboard chip holds what it collected.'],
  ['chrome-trace', 'The trace', 'Every step in plain words, what it changed, and where the time went (“slow: 2.7 s waiting for the page”).'],
  ['chrome-replay', 'Session replay', 'Any run, or a whole session, as a film of the tab, with a ring where it clicked.'],
  ['chrome-recipe', 'Recipes by recording', 'Do a task once while recording; DeskAuto writes a recipe and uses it on that site from then on.'],
];

// Measured in real Chrome (headless, the extension loaded unpacked) on local test pages, and on live sites with a small model.
const numbers: [string, string][] = [
  ['75', 'checks pass in real Chrome'],
  ['3 s', 'an 8-step task end to end, with a scripted model'],
  ['4.9 s', 'a live Wikipedia lookup with a small model'],
  ['0', 'page resizes from reading, clicking and pictures'],
];
const proofs: [string, string[]][] = [
  ['Clicks that know what happened', [
    'A click says the page changed, opened a dialog, or navigated',
    'A covered button says what covers it (“Cookie banner”); nothing is clicked',
    'A button the site redrew is found again by what it was',
    'A button far below the screen is clicked without scrolling',
    'The spotlight rings the element being clicked',
  ]],
  ['Typing that lands exactly', [
    'Key by key with a person’s uneven rhythm, or all at once',
    'Punctuation and URLs come out exactly; the page never sees a Delete key',
    'Tab and Enter fill a sheet’s cells and rows',
    'A real paste: a table arrives as cells',
  ]],
  ['Seeing the page', [
    'One read holds the whole page, with an id for every control',
    'DeskAuto’s own pill and cursor are never part of what it reads',
    'A click on the picture lands on the same point of the page',
    'A hidden upload field is found, and the attached file goes into it',
  ]],
  ['Letting go', [
    'Stop ends the run and gives the tab back',
    'The debugger lets go of every tab when the task ends',
    'It can never close the tab you shared',
    'If Chrome lets go mid-task, the next step reattaches and works',
    'It stays connected between tasks; closing the session lets go of every tab',
  ]],
];

const sides: [string, string, string][] = [
  ['Share a tab', 'Asks your browser: Use my Chrome', 'Let DeskAuto use this tab'],
  ['Start a task', 'New task → Browser only → Your Chrome', 'Goal box → Run, in the side panel'],
  ['Follow it', 'Steps, trace, costs', 'Latest steps in the side panel, and the tab itself'],
  ['Answer its questions', 'Quick replies, approvals, the Vault', 'Quick replies and approvals (passwords go to the Vault in DeskAuto)'],
  ['Stop it', 'Stop', 'Stop in the side panel or on the page’s corner card, the × on Chrome’s banner, or close the tab'],
  ['Look back', 'Replay · N steps on the session page', 'Replay and GIF under each finished run'],
];

export default function ChromeExtension() {
  return (
    <>
      <PageHead eyebrow="Chrome extension" title="Your own Chrome, your logins, one tab at a time.">
        <p>
          Some work needs the browser you are already signed in to. Share one tab with DeskAuto and the agent works in it, right inside the extension,
          while you watch. It reads the whole page in one go, clicks and types like a person, and tells you what each step did. Take the tab back whenever you like.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg"><a href={DOWNLOAD} download><Download />Download the extension (.zip)</a></Button>
          <Button asChild size="lg" variant="outline"><a href="#install">How to install</a></Button>
        </div>
        <p className="mt-4 text-sm">Chrome 125 or later. Works with any self-hosted DeskAuto you can reach from your browser.</p>
      </PageHead>

      <section className="mx-auto max-w-7xl px-6 pt-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${process.env.NEXT_PUBLIC_BASE_PATH}/site/chrome-extension.png`} width={1440} height={820}
          alt="A job site in Chrome while DeskAuto works: an orange glow inside the page edge, an orange ring around the Easy apply button with DeskAuto's cursor on it, and in the bottom-right corner a DeskAuto button beside a card reading Clicking “Easy apply”, step 4 · 7.2 s, with a Stop button"
          className="w-full rounded-2xl border shadow-2xl" />
        <p className="mt-3 text-center text-sm text-muted-foreground">The glow, the ring on the element it is acting on, its cursor, and the corner card with the step in words and Stop. Example data.</p>
      </section>

      <Section eyebrow="Inside the panel" title="See every step, then watch it again.">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {shots.map(([file, title, caption]) => (
            <figure key={file} className="grid content-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${BASE}/site/${file}.png`} width={420} height={900} loading="lazy" alt={`DeskAuto side panel: ${title}. ${caption}`} className="w-full rounded-2xl border shadow-xl" />
              <figcaption><span className="font-display font-semibold">{title}</span><span className="block text-sm leading-relaxed text-muted-foreground">{caption}</span></figcaption>
            </figure>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">The extension’s real side panel. Example data.</p>
      </Section>

      <Section eyebrow="Watch it work" title="You always see what it is doing.">
        <Tiles items={[
          ['A cursor you can follow', 'An orange pointer glides to each button and field just before the agent clicks or types, with a ripple on each click.', <MousePointer2 key="i" />],
          ['A glow, a spotlight and a corner card', 'While it works, the page edge glows orange, the element it is about to click or type into gets an orange ring, and a card in the bottom-right corner says the step in words (“Clicking Easy apply”) with its number, the time and Stop.', <Sparkles key="i" />],
          ['Its own tab group', 'The shared tab moves into an orange “DeskAuto” group, and back out when you stop sharing.', <Layers key="i" />],
          ['Works while you use other tabs', 'Like Claude in Chrome, it keeps the shared tab drawn in the background, so it can click and type while you do something else.', <Eye key="i" />],
          ['Knows what each click did', 'After every click it waits for the page to settle and notes what changed: a dialog, a new page, a longer list, or nothing. No blind clicking.', <Radar key="i" />],
          ['One chat per tab, always connected', 'Follow-ups continue the same task with its memory, and DeskAuto stays connected to the tab between them, so the next message starts at once. Closing the session is what lets go. New chat starts fresh.', <RotateCcw key="i" />],
          ['Session replay', 'Every step’s picture is kept for 30 days, for you only. Replay a run or a whole session, step by step or at 1×, 2× or 4×, with a ring where it clicked.', <Clapperboard key="i" />],
          ['A GIF of any run', 'One click turns a finished run into an animated GIF, made in your browser, to drop into a bug report or a chat.', <Video key="i" />],
          ['Where the time went', 'Each step shows its time split into acting, waiting for the page, reading and the picture, and flags a slow site.', <Timer key="i" />],
        ]} />
      </Section>

      <Section eyebrow="What it can do" title="Built for real sites, including the hard ones.">
        <Tiles items={[
          ['The whole page in one read, with your request', 'It reads the page as one list of controls and text, top to bottom, and sends it along with your message, so the first step can already act. It rarely needs to scroll; a click brings its target into view.', <ScanText key="i" />],
          ['Types like a person', 'A hand-like mouse path and key-by-key typing with a natural rhythm, for sites that watch for robots. Turn it off in Settings for speed.', <Keyboard key="i" />],
          ['Recipes from one recording', 'Press Record, do the task once, Stop. DeskAuto writes a recipe (personal details become placeholders) and attaches it on that site from then on.', <ClipboardList key="i" />],
          ['Your memory, your clipboard', 'It uses your DeskAuto memory and saves each chat. It collects rows into its own clipboard and pastes them with a real paste, so a table lands as cells in Google Sheets.', <Brain key="i" />],
          ['Your files', 'Attach files in the panel: it reads text, JSON and CSV in parts, and uploads files into a site’s upload field, hidden ones included.', <FileText key="i" />],
          ['Tabs of its own', 'It can open pages in new tabs inside its orange DeskAuto group to compare them, and close them again. Your other tabs stay untouched.', <Layers key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Proof" title="Tested in real Chrome." intro="Before each release the extension runs in real Chrome against test pages built to break agents: covered buttons, redrawn lists, a canvas spreadsheet, hidden upload fields, a page that redraws under the cursor.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {numbers.map(([v, k]) => (
            <Spot key={k}><p className="font-display text-4xl font-bold">{v}</p><p className="mt-2 text-sm text-muted-foreground">{k}</p></Spot>
          ))}
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {proofs.map(([title, items]) => (
            <div key={title} className="rounded-2xl border bg-card p-6">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold"><Gauge className="size-4 text-primary" />{title}</h3>
              <ul className="mt-3 grid gap-2 text-sm text-muted-foreground">
                {items.map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-500" />{t}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-6 text-sm text-muted-foreground">
          Live tasks with a small model, measured during development: a Wikipedia lookup in 4.9 s, a Hacker News read in 5.5 s, a web form filled and sent in 8.0 s.
          Plus 395 unit tests on every push. Run the real-Chrome checks yourself: scripts/e2e-chrome.mjs in the repository.
        </p>
      </Section>

      <Section eyebrow="Install" title="Four steps, about a minute." id="install">
        <ol className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {steps.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border bg-card p-6">
              <span className="font-mono text-sm text-primary">0{i + 1}</span>
              <h3 className="mt-3 font-display text-lg font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-sm text-muted-foreground">
          Chrome only installs packaged (.crx) extensions from the Chrome Web Store, so for now it loads unpacked. Signed in to DeskAuto, the same download is
          under Account → Chrome extension.
        </p>
      </Section>

      <Section eyebrow="Both sides" title="Drive it from Chrome or from DeskAuto.">
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-muted-foreground">
              <tr><th className="p-4 font-medium" /><th className="p-4 font-medium">In DeskAuto</th><th className="p-4 font-medium">In Chrome</th></tr>
            </thead>
            <tbody>
              {sides.map(([what, desk, chrome]) => (
                <tr key={what} className="border-b last:border-0">
                  <th className="p-4 font-semibold">{what}</th>
                  <td className="p-4 text-muted-foreground">{desk}</td>
                  <td className="p-4 text-muted-foreground">{chrome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">A task started in Chrome shows up in DeskAuto with its steps and trace, so you can switch sides halfway through.</p>
      </Section>

      <Section eyebrow="You stay in charge" title="It reaches only what you share.">
        <Tiles items={[
          ['One tab, your choice', 'The agent drives the tab you shared, and tabs it opens in its own DeskAuto group. It cannot touch your other tabs, close the tab you shared, or close your browser.', <SquareStack key="i" />],
          ['Only you say yes', 'DeskAuto can ask to use your current tab; Chrome shows a notification, and only Allow there shares it. Deny, or 60 seconds of silence, refuses.', <Bell key="i" />],
          ['Visible while it is connected', 'Chrome’s “started debugging this browser” banner shows while the session is open; the glow and the corner card show while a task is working.', <Eye key="i" />],
          ['Take it back any time', 'Stop in the side panel, the × on the banner, or close the tab: the task stops and says so.', <Hand key="i" />],
          ['Never DeskAuto itself', 'Chrome pages, the Web Store and your DeskAuto tab cannot be shared, so the agent never drives its own dashboard.', <Ban key="i" />],
          ['Passwords stay in the Vault', 'Password requests open DeskAuto, where the value goes straight to the Vault. The agent types it by name and never sees it.', <KeyRound key="i" />],
        ]} />
      </Section>

      <Section eyebrow="How it works" title="A tab, a socket, the same tools.">
        <Tiles items={[
          ['Signs in with a key', 'Connect opens your DeskAuto’s approval page and returns an API key named “Chrome extension”. Revoke it under Account to disconnect at once.', <Plug key="i" />],
          ['The agent runs in the extension', 'The agent’s loop and its browser tools run inside the extension, right next to the tab, through Chrome’s debugger. Only the model calls and DeskAuto’s own tools (questions, memory, the Vault) go over one WebSocket to your DeskAuto.', <MousePointerClick key="i" />],
          ['A native side panel', 'The chat is built into the extension: your messages, the agent’s replies, its steps folded into one line you can open, questions and approvals. It talks to your DeskAuto with a 12-hour token that only works for this chat.', <PanelRight key="i" />],
          ['Nothing leaves your servers', 'The extension talks only to the DeskAuto address you gave it. No accounts, no third parties, no telemetry.', <ShieldCheck key="i" />],
          ['If the tab goes, the task stops', 'Closed tab, sleeping laptop, lost network: the task stops with a clear reason instead of hanging. A shared tab is kept awake while it is shared.', <X key="i" />],
          ['Settings in the panel', 'Pick the model, autonomy, connections, skills and which browser tools it may use, per browser, from the panel’s Settings.', <Sparkles key="i" />],
        ]} />
      </Section>
    </>
  );
}
