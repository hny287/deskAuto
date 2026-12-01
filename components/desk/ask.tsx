'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Questionnaire, QuestionnaireActions, QuestionnaireChoice, QuestionnaireChoices, QuestionnaireInput, QuestionnaireItem,
  QuestionnaireSkip, QuestionnaireSubmit, QuestionnaireTitle,
} from '@/components/ui/questionnaire';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/client';
import type { Pending } from '@/lib/steps';
import { argText, toolLabel } from '@/lib/steps';
import { cn } from '@/lib/utils';

export const DECIDE_YOURSELF = 'Decide yourself: use your best judgement and continue.';

const answer = (callId: string, body: { answer: string } | { allow: boolean }) =>
  api(`/api/approvals/${encodeURIComponent(callId)}`, { method: 'POST', json: body });

/**
 * The agent is blocked and asks: its choices as a questionnaire, a free answer, or "Decide yourself"
 * (the skip), which hands the decision back to the agent.
 */
export function AskCard({ item, title, compact, className, onDone }: { item: Extract<Pending, { kind: 'ask' }>; title?: string; compact?: boolean; className?: string; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const send = async (text: string) => {
    if (!text.trim()) return;
    setBusy(true);
    try { await answer(item.callId, { answer: text.trim() }); onDone?.(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const choices = item.choices ?? [];
  if (item.secretName) return <SecretAsk item={item} title={title} className={className} onDone={onDone} />;
  return (
    <div className={cn('grid gap-3 rounded-xl border border-needs-you/40 bg-needs-you/10 p-3', className)}>
      {title && <span className="text-xs font-semibold text-needs-you">{title}</span>}
      <Questionnaire
        shortcuts={choices.length ? 'letters' : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          // A typed answer wins over a picked choice.
          const picked = new FormData(e.currentTarget).getAll('answer').map(String).find((v) => v && v !== typed);
          void send(typed.trim() || picked || '');
        }}
        className="gap-3"
      >
        <QuestionnaireItem name="answer" required={false}>
          <QuestionnaireTitle className={cn('mb-0! text-sm text-foreground', !compact && 'text-base')}>{item.question}</QuestionnaireTitle>
          {choices.length > 0 && (
            <QuestionnaireChoices>
              {choices.map((c) => <QuestionnaireChoice key={c} value={c}>{c}</QuestionnaireChoice>)}
            </QuestionnaireChoices>
          )}
          <QuestionnaireInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={choices.length ? 'Or write your own answer' : 'Your answer'} autoComplete="off" disabled={busy} />
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnaireSkip variant="ghost" onClick={(e) => { e.preventDefault(); void send(DECIDE_YOURSELF); }} disabled={busy}>Decide yourself</QuestionnaireSkip>
          <QuestionnaireSubmit disabled={busy}>{busy ? <Spinner /> : null}Send</QuestionnaireSubmit>
        </QuestionnaireActions>
      </Questionnaire>
    </div>
  );
}

/**
 * The agent needs a password or token: it goes straight into the Vault under the name the agent
 * chose, and the agent only hears that it is saved. Its value never enters the conversation.
 */
function SecretAsk({ item, title, className, onDone }: { item: Extract<Pending, { kind: 'ask' }>; title?: string; className?: string; onDone?: () => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const name = item.secretName!;
  const reply = async (text: string, save?: string) => {
    setBusy(true);
    try {
      if (save) await api('/api/secrets', { method: 'PUT', json: { name, value: save, note: item.question.slice(0, 200) } });
      await answer(item.callId, { answer: text }); onDone?.();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className={cn('grid gap-3 rounded-xl border border-needs-you/40 bg-needs-you/10 p-3', className)}>
      {title && <span className="text-xs font-semibold text-needs-you">{title}</span>}
      <p className="text-sm">{item.question}</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value) void reply(`Saved in the Vault as "${name}". Use type_secret with that name.`, value); }}>
        <Input type="password" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="new-password" placeholder={`Saved to your Vault as ${name}`} aria-label={`Value for ${name}`} disabled={busy} />
        <Button disabled={busy || !value}>{busy ? <Spinner /> : null}Save</Button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {(item.choices ?? []).map((c) => <Button key={c} size="sm" variant="outline" disabled={busy} onClick={() => reply(c)}>{c}</Button>)}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => reply("I don't have it. Find another way, or skip this step.")}>I don&apos;t have it</Button>
      </div>
      <p className="text-xs text-muted-foreground">The agent never sees the value. It types it into the desktop for you.</p>
    </div>
  );
}

/** A tool marked "Ask" wants to run: allow or deny. */
export function ApprovalCard({ item, title, className, onDone }: { item: Extract<Pending, { kind: 'approval' }>; title?: string; className?: string; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const decide = async (allow: boolean) => {
    setBusy(true);
    try { await answer(item.callId, { allow }); onDone?.(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className={cn('grid gap-3 rounded-xl border border-needs-you/40 bg-needs-you/10 p-3', className)}>
      <span className="text-xs font-semibold text-needs-you">{title ?? 'Wants your approval'}</span>
      <p className="text-sm">Run <span className="font-mono">{toolLabel(item.name)}</span>{argText(item.args) ? <> with <span className="font-mono text-muted-foreground">{argText(item.args)}</span></> : null}?</p>
      <div className="flex gap-2">
        <Button onClick={() => decide(true)} disabled={busy}>Allow</Button>
        <Button variant="outline" onClick={() => decide(false)} disabled={busy}>Deny</Button>
      </div>
    </div>
  );
}

export function PendingCard({ item, title, compact, className, onDone }: { item: Pending; title?: string; compact?: boolean; className?: string; onDone?: () => void }) {
  return item.kind === 'ask'
    ? <AskCard item={item} title={title} compact={compact} className={className} onDone={onDone} />
    : <ApprovalCard item={item} title={title} className={className} onDone={onDone} />;
}
