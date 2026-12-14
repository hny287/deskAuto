import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Ban, Camera, Cookie, Database, EyeOff, Globe, KeyRound, Lock, Monitor, ScrollText, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead, Section, Tiles } from '@/components/site/shell';

export const metadata: Metadata = {
  title: 'Security · DeskAuto',
  description: 'How DeskAuto keeps secrets out of prompts, logs and traces, who can see what, and what it does not do for you.',
};

const flow: [string, string][] = [
  ['You type it into the Vault', 'The agent asks with a password box. The value never goes through the chat.'],
  ['Sealed at rest', 'AES-256-GCM, with a key derived from APP_SECRET by scrypt (memory-hard).'],
  ['Typed by name', 'type_secret fills the field by its reference in one step. The model only ever sees the secret’s name.'],
  ['Blanked everywhere', 'Any stored value that turns up in a page, the step log, saved events or a trace becomes [secret].'],
];

export default function Security() {
  return (
    <>
      <PageHead eyebrow="Security" title="Your server, your data, your secrets.">
        DeskAuto is self-hosted: it runs on your machine, with your own Postgres. This page covers what it protects, and what it leaves to you.
      </PageHead>

      <Section eyebrow="The Vault" title="The agent uses passwords it never sees.">
        <ol className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {flow.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border bg-card p-6">
              <span className="font-mono text-sm text-primary">0{i + 1}</span>
              <h3 className="mt-3 font-display text-lg font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 flex gap-3 text-sm text-muted-foreground"><Ban className="mt-0.5 size-4 shrink-0 text-destructive" />The browser fill tool refuses password fields. Whatever the agent tried to type there is blanked from the live log, stored events and the rest of the run. Screenshots taken right after a secret is typed are withheld from the model and the log.</p>
      </Section>

      <Section eyebrow="What is stored" title="Less than you might think.">
        <Tiles items={[
          ['No screenshots in the database', 'They live in memory while a desktop is open and are gone when it closes.', <Camera key="i" />],
          ['Traces without prompts', 'Before a trace is written, model prompts, processor copies of the prompt, streaming chunks, images and Vault values are dropped or blanked.', <ScrollText key="i" />],
          ['Everything in your Postgres', 'Sessions, steps, notebooks, memory, traces and sealed keys, in the database you point it at.', <Database key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Who sees what" title="Accounts, roles and private work.">
        <Tiles items={[
          ['Accounts and roles', 'Owner, admins and members. Passwords hashed with scrypt; invites are one-time links valid for 7 days.', <Users key="i" />],
          ['Signed sessions', 'A cookie signed with HMAC-SHA256, valid for 30 days. Signing out everywhere invalidates every old cookie.', <Cookie key="i" />],
          ['Private by default', 'Sessions, profiles, memory and the Vault belong to one person. Models, integrations and presets are shared by the team.', <EyeOff key="i" />],
          ['Live view checks', 'The live desktop needs a signed-in user, and only the session’s owner can open it.', <Monitor key="i" />],
          ['Host allow-list', 'Requests for any other host name are refused (ALLOWED_HOSTS adds yours), and so are cross-site writes, so other websites cannot drive DeskAuto.', <Globe key="i" />],
          ['No exposure by accident', 'The server refuses to listen beyond localhost until an owner setup code (APP_PASSWORD) is set.', <Lock key="i" />],
        ]} />
      </Section>

      <Section eyebrow="The agent itself" title="Guard rails, and their limits.">
        <Tiles cols="sm:grid-cols-2" items={[
          ['Command blocklist', 'The agent’s shell commands may not install software (pip, npm, apt and others) or start a browser of its own. A pattern list: enough for a model told the rule, not a sandbox against a hostile one.', <Ban key="i" />],
          ['Approvals for tools', 'Each integration tool can be set to Auto, Ask or Off. Ask stops the agent for your approval before every call.', <ShieldCheck key="i" />],
        ]} />
        <div className="mt-4 flex gap-4 rounded-2xl border border-needs-you/40 bg-needs-you/10 p-6">
          <AlertTriangle className="size-5 shrink-0 text-needs-you" />
          <div className="text-sm leading-relaxed">
            <p className="font-semibold">Prompt injection is real.</p>
            <p className="mt-1 text-muted-foreground">The agent reads untrusted web pages, and a page can try to give it instructions. Keep tools that change things on Ask, choose “Also before irreversible actions” for sensitive tasks, and give it only the logins the task needs.</p>
          </div>
        </div>
      </Section>

      <Section eyebrow="Your own Chrome" title="The extension reaches only the tab you share.">
        <Tiles items={[
          ['One tab, shared by you', 'Nothing is reachable until you click “Let DeskAuto use this tab” or allow a request in Chrome. The agent cannot open, close or switch tabs, or close your browser.', <Monitor key="i" />],
          ['Never DeskAuto itself', 'Your DeskAuto tab, Chrome pages and the Web Store cannot be shared, so the agent never drives its own dashboard.', <Ban key="i" />],
          ['A key you can revoke', 'The extension signs in through an approval page and gets its own API key, kept in Chrome’s local storage and sent only to your server. Revoking it disconnects the extension at once.', <KeyRound key="i" />],
          ['DevTools only while working', 'The debugger is attached only while a task runs in the tab, so Chrome’s “debugging this browser” banner shows exactly then. Its × takes the tab back.', <ShieldCheck key="i" />],
          ['Not reachable from outside', 'The relay’s DevTools endpoint answers only this machine, with a one-time address that expires in 30 seconds, and refuses anything that came through a proxy.', <Lock key="i" />],
          ['Your logins, your call', 'In your own Chrome the agent acts with your real sessions. Share a tab signed in to only what the task needs, and keep approvals on for sensitive work.', <AlertTriangle key="i" />],
        ]} />
      </Section>

      <Section eyebrow="Your part" title="What DeskAuto does not do for you.">
        <Tiles cols="sm:grid-cols-3" items={[
          ['HTTPS', 'Not built in. Put DeskAuto behind a TLS proxy (nginx, Caddy, a tunnel) before using it over the internet.', <Lock key="i" />],
          ['APP_SECRET', 'Keep it secret and unchanged: it signs sessions and seals every stored key.', <KeyRound key="i" />],
          ['Backups', 'Back up your Postgres. That is where everything lives.', <Database key="i" />],
        ]} />
        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/faq">FAQ</Link></Button>
        </div>
      </Section>
    </>
  );
}
