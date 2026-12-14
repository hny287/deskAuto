'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Plus, Send, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { PendingCard } from '@/components/desk/ask';
import { SkillChips, SlashSuggest, useSkillList } from '@/components/desk/skill-picker';
import { StatusBadge } from '@/components/desk/status';
import { StepFeed } from '@/components/desk/steps';
import { useEvents } from '@/components/desk/use-events';
import { api, apiUrl, setApiToken, type SessionView } from '@/lib/client';
import { summarize } from '@/lib/steps';
import { parseAttached } from '@/lib/skills/rules';

type Auth = { token: string; name: string; expiresAt: string };
const QUICK = ['Continue', 'What have you done so far?', 'Wrap up and report'];

/** Ask the extension's side panel (our parent frame) for a fresh token; it answers with a deskauto-token message. */
const askParent = () => window.parent.postMessage({ type: 'deskauto-token-request' }, '*');

/**
 * The Chrome side panel's chat (/ext/panel): the Your Chrome session of one shared tab, as a conversation: messages,
 * each step as a trace, the agent's thinking, questions and approvals inline, and a prompt box with /skills. Signed
 * in with the extension's scoped token (lib/panel-auth.ts), never a cookie.
 */
export function PanelChat() {
  const [auth, setAuthState] = useState<Auth | null>(null);
  // Set the token for requests at once: the chat's own effects run before this component's.
  const setAuth = (a: Auth) => { setApiToken(a.token, askParent); setAuthState(a); };
  const [share, setShare] = useState('');
  const [failed, setFailed] = useState(false);

  // The token arrives in the URL fragment (never sent to the server), then from the parent frame when it is renewed.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setShare(q.get('share') ?? '');
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('t')) setAuth({ token: h.get('t')!, name: h.get('n') ?? '', expiresAt: h.get('x') ?? '' });
    history.replaceState(null, '', location.pathname + location.search);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || e.data?.type !== 'deskauto-token') return;
      if (e.data.token) setAuth({ token: e.data.token, name: e.data.name ?? '', expiresAt: e.data.expiresAt ?? '' });
      else setFailed(true);
    };
    window.addEventListener('message', onMessage);
    if (!h.get('t')) askParent();
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!auth) return;
    setFailed(false);
    const left = Date.parse(auth.expiresAt) - Date.now() - 10 * 60_000; // renew 10 minutes early
    const t = Number.isFinite(left) ? setTimeout(askParent, Math.max(left, 30_000)) : undefined;
    return () => clearTimeout(t);
  }, [auth]);

  if (failed) return <Notice>Connect again in the extension.</Notice>;
  if (!auth) return <Notice><Spinner /> Signing in…</Notice>;
  if (!share) return <Notice>Share a tab with DeskAuto to start.</Notice>;
  return <Chat key={share} share={share} name={auth.name} />;
}

function Notice({ children }: { children: React.ReactNode }) {
  return <main className="grid h-dvh place-items-center p-6 text-center text-sm text-muted-foreground"><p className="flex items-center gap-2">{children}</p></main>;
}

/**
 * The chat of one shared tab: its Your Chrome session (or the last one this panel used), live events, sending
 * (new chat, follow-up, reopen, answering), stop and new chat. Used by the extension's native panel and /ext/panel.
 */
/** startWith: extra fields for a new chat's session (the extension's settings: model, preset, connections, skills). */
export function usePanelChat(share: string, startWith?: () => Record<string, unknown>) {
  const browserId = `ext:${share}`;
  const memo = `deskauto-panel-${share}`; // the chat's session for this share, across panel reloads
  const [session, setSession] = useState<SessionView | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(() => (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(memo) : null));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const allSkills = useSkillList();
  const { events, status } = useEvents(sessionId);
  const sum = summarize(events);
  const waiting = sum.pending[0];
  const answering = waiting?.kind === 'ask' && !waiting.secretName ? waiting : null;
  const live = status ?? session?.status ?? null;
  const running = !!session && (live === 'running' || live === 'waiting_for_user');

  /** The open session of this tab, else the last one this panel used (its history stays visible). */
  const refresh = useCallback(async () => {
    const open = (await api<SessionView[]>('/api/sessions').catch(() => [])).find((s) => s.browserId === browserId) ?? null;
    setSession(open);
    if (open) { setSessionId(open.id); sessionStorage.setItem(memo, open.id); }
  }, [browserId, memo]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (live && live !== 'running' && live !== 'waiting_for_user') void refresh(); }, [live, refresh]); // a finished browser task closes its session

  async function send(quick?: string) {
    const msg = (quick ?? text).trim();
    if (!msg) return;
    setBusy(true);
    try {
      if (answering && !quick) {
        await api(`/api/approvals/${encodeURIComponent(answering.callId)}`, { method: 'POST', json: { answer: msg } });
      } else {
        let id = session?.id;
        if (!id && sessionId) { // a follow-up after the task ended: the same session again, same history and memory
          id = await api<SessionView>(`/api/sessions/${sessionId}/reopen`, { method: 'POST' }).then((s) => s.id, () => undefined);
        }
        if (!id) { // a new chat
          const parsed = parseAttached(msg, (n) => allSkills.some((x) => x.name === n));
          const extra = startWith?.() ?? {};
          const s = await api<SessionView>('/api/sessions', { method: 'POST', json: {
            ...extra, kind: 'browser', browserId, title: (parsed.text || msg).split(/\s+/).slice(0, 7).join(' '),
            skills: [...new Set([...((extra.skills as string[] | undefined) ?? []), ...parsed.names])],
          } });
          id = s.id;
        }
        sessionStorage.setItem(memo, id);
        setSessionId(id);
        await api(`/api/sessions/${id}/messages`, { method: 'POST', json: { text: msg } });
        await refresh();
      }
      if (!quick) setText('');
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  /** A fresh chat: the current session closes (a Your Chrome session stays open between tasks otherwise). */
  async function newChat() {
    if (session) await api(`/api/sessions/${session.id}`, { method: 'DELETE' }).catch(() => {});
    sessionStorage.removeItem(memo);
    setSessionId(null);
    setSession(null);
  }
  const stop = () => (session ? api(`/api/sessions/${session.id}/stop`, { method: 'POST' }).catch((e) => toast.error((e as Error).message)) : undefined);
  return { session, setSession, sessionId, text, setText, busy, events, live, running, sum, waiting, answering, send, newChat, stop, quick: QUICK };
}

function Chat({ share, name }: { share: string; name: string }) {
  const { session, setSession, sessionId, text, setText, busy, events, live, running, sum, waiting, answering, send, newChat } = usePanelChat(share);
  const scroller = useRef<HTMLDivElement>(null);

  return (
    <main className="flex h-dvh flex-col bg-background">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <div className="grid min-w-0 flex-1">
          <span className="truncate text-sm font-semibold">{session?.title ?? (sessionId ? 'Last task in this tab' : 'New chat in this tab')}</span>
          <span className="truncate text-[11px] text-muted-foreground">Signed in as {name || 'you'} · {location.host}</span>
        </div>
        {live && sessionId && <StatusBadge status={sum.pending.length ? 'waiting_for_user' : live} closed={!session} />}
        {running && <Button size="icon-sm" variant="ghost" aria-label="Stop" onClick={() => api(`/api/sessions/${session!.id}/stop`, { method: 'POST' }).catch((e) => toast.error(e.message))}><Square /></Button>}
        {sessionId && <Button size="icon-sm" variant="ghost" aria-label="Open in DeskAuto" asChild><a href={apiUrl(`/s/${sessionId}`)} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>}
        <Button size="icon-sm" variant="ghost" aria-label="New chat" onClick={newChat} disabled={running}><Plus /></Button>
      </header>
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col">
        {sessionId
          ? <StepFeed sessionId={sessionId} events={events} running={live === 'running'} pendingBelow className="min-h-0 flex-1 px-3" />
          : <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">Ask DeskAuto to do something in this tab. It starts from the page you are on.</div>}
      </div>
      <div className="relative grid gap-2 border-t p-3">
        {session && <SkillChips sessionId={session.id} skills={session.skills} defaultSkill={session.defaultSkill} onChange={(skills) => setSession({ ...session, skills })} />}
        {waiting && <PendingCard item={waiting} title="Needs you" compact />}
        {sessionId && !running && (
          <div className="flex flex-wrap gap-1.5" aria-label="Quick replies">
            {QUICK.map((q) => <Button key={q} size="xs" variant="outline" disabled={busy} onClick={() => void send(q)}>{q}</Button>)}
          </div>
        )}
        {!answering && <SlashSuggest text={text} onPick={setText} kind="chrome" className="absolute inset-x-3 bottom-full mb-1" />}
        <form className="flex items-end gap-2 rounded-2xl border bg-background p-1.5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label htmlFor="ask" className="sr-only">{answering ? 'Answer the agent' : 'Message DeskAuto'}</label>
          <Textarea id="ask" rows={2} value={text} onChange={(e) => setText(e.target.value)} disabled={running && !answering}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder={answering ? 'Type your answer…' : running ? 'DeskAuto is working. Stop it to change course.' : 'Ask DeskAuto to do something in this tab… (/ for skills)'}
            className="min-h-0 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent" />
          <Button type="submit" size="icon" aria-label="Send" disabled={busy || (running && !answering) || !text.trim()}>{busy ? <Spinner /> : <Send />}</Button>
        </form>
      </div>
    </main>
  );
}
