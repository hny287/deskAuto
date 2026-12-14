import type { Metadata } from 'next';
import { Bell, Ban, Download, Eye, Hand, KeyRound, Layers, MousePointer2, MousePointerClick, PanelRight, Plug, Radar, RotateCcw, ShieldCheck, Sparkles, SquareStack, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Tiles } from '@/components/site/shell';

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

const sides: [string, string, string][] = [
  ['Share a tab', 'Asks your browser: Use my Chrome', 'Let DeskAuto use this tab'],
  ['Start a task', 'New task → Browser only → Your Chrome', 'Goal box → Run, in the side panel'],
  ['Follow it', 'Steps, trace, costs', 'Latest steps in the side panel, and the tab itself'],
  ['Answer its questions', 'Quick replies, approvals, the Vault', 'Quick replies and approvals (passwords go to the Vault in DeskAuto)'],
  ['Stop it', 'Stop', 'Stop, the × on Chrome’s banner, or close the tab'],
];

export default function ChromeExtension() {
  return (
    <>
      <PageHead eyebrow="Chrome extension" title="Your own Chrome, your logins, one tab at a time.">
        <p>
          Some work needs the browser you are already signed in to. Share one tab with DeskAuto and the agent works in it with its usual browser tools,
          while you watch. Take it back whenever you like.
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
          alt="A job site in Chrome with an orange glow around the page, a 'DeskAuto is working here · Stop' pill at the top and DeskAuto's cursor on the Easy apply button; beside it, the DeskAuto side panel with the conversation and its steps folded into one line"
          className="w-full rounded-2xl border shadow-2xl" />
        <p className="mt-3 text-center text-sm text-muted-foreground">The halo, the “working here” pill and the agent’s cursor on the page; the chat in Chrome’s side panel. Example data.</p>
      </section>

      <Section eyebrow="Watch it work" title="You always see what it is doing.">
        <Tiles items={[
          ['A cursor you can follow', 'An orange pointer glides to each button and field just before the agent clicks or types, with a ripple on each click.', <MousePointer2 key="i" />],
          ['A halo and a Stop button', 'While it works, the page glows orange and a “DeskAuto is working here · Stop” pill sits at the top. Stop gives the tab back at once.', <Sparkles key="i" />],
          ['Its own tab group', 'The shared tab moves into an orange “DeskAuto” group, and back out when you stop sharing.', <Layers key="i" />],
          ['Works while you use other tabs', 'Like Claude in Chrome, it keeps the shared tab drawn in the background, so it can click and type while you do something else.', <Eye key="i" />],
          ['Knows what each click did', 'After every click it waits for the page to settle and notes what changed: a dialog, a new page, a longer list, or nothing. No blind clicking.', <Radar key="i" />],
          ['One chat per tab', 'Follow-ups continue the same task with its memory. New chat starts fresh.', <RotateCcw key="i" />],
        ]} />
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
          ['One tab, your choice', 'The agent drives the tab you shared and can navigate within it. It cannot open, close or switch to other tabs, or close your browser.', <SquareStack key="i" />],
          ['Only you say yes', 'DeskAuto can ask to use your current tab; Chrome shows a notification, and only Allow there shares it. Deny, or 60 seconds of silence, refuses.', <Bell key="i" />],
          ['Visible while it works', 'Chrome’s “started debugging this browser” banner shows only while a task is working in the tab.', <Eye key="i" />],
          ['Take it back any time', 'Stop in the side panel, the × on the banner, or close the tab: the task stops and says so.', <Hand key="i" />],
          ['Never DeskAuto itself', 'Chrome pages, the Web Store and your DeskAuto tab cannot be shared, so the agent never drives its own dashboard.', <Ban key="i" />],
          ['Passwords stay in the Vault', 'Password requests open DeskAuto, where the value goes straight to the Vault. The agent types it by name and never sees it.', <KeyRound key="i" />],
        ]} />
      </Section>

      <Section eyebrow="How it works" title="A tab, a socket, the same tools.">
        <Tiles items={[
          ['Signs in with a key', 'Connect opens your DeskAuto’s approval page and returns an API key named “Chrome extension”. Revoke it under Account to disconnect at once.', <Plug key="i" />],
          ['A bridge to your own server', 'The extension keeps one WebSocket to your DeskAuto. While a task runs it attaches Chrome’s debugger to the shared tab and relays the DevTools Protocol, so the agent’s usual browser tools work in your tab.', <MousePointerClick key="i" />],
          ['A native side panel', 'The chat is built into the extension: your messages, the agent’s replies, its steps folded into one line you can open, questions and approvals. It talks to your DeskAuto with a 12-hour token that only works for this chat.', <PanelRight key="i" />],
          ['Nothing leaves your servers', 'The extension talks only to the DeskAuto address you gave it. No accounts, no third parties, no telemetry.', <ShieldCheck key="i" />],
          ['If the tab goes, the task stops', 'Closed tab, sleeping laptop, lost network: the task stops with a clear reason instead of hanging. Nothing replaces your browser.', <X key="i" />],
        ]} />
      </Section>
    </>
  );
}
