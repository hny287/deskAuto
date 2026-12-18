/**
 * The agent loop in the app (spec 7, 7.0): an AI SDK loop like the Chrome extension's, with the Mac tools in Rust.
 * One request goes: instant command (no model) → otherwise the planner, with the window sent along with the request.
 * Steps the planner writes as a plan with targets in words are resolved by System 1: the step cache, then a clear
 * text match, then the decider; any doubt hands back to the planner with the reason. Approvals and escalation to
 * Drive round-trip through Rust (the tool says what it needs; the loop asks, then calls again).
 * No timers here: every wait is a Rust command.
 */
import { jsonSchema, stepCountIs, streamText, tool, type LanguageModel, type ModelMessage, type ToolSet } from 'ai';
import { ask, clearWinner, decisionsDecider, jevDecider, rank, rulesDecider, THRESHOLDS, type Decider, type Fetch } from '@/lib/decide';
import type { Call, MacIo, ToolResult } from './io';
import { parseInstant } from './instant';
import { macPrompt, stepWords } from './prompt';
import { modelFor, type ModelChoice, type Setup } from './providers';
import { shrinkReads } from './window';

export type RunRequest = { text: string; mode: 'do' | 'show' | 'confirm'; source: 'local' | 'phone' | 'mcp'; client?: string | null; setup?: Setup; history?: ModelMessage[]; maxSteps?: number };
export type RunStatus = 'done' | 'not_verified' | 'stopped' | 'error' | 'stuck';
export type RunOutcome = { status: RunStatus; summary: string; messages: ModelMessage[]; run?: string };

type PlanStep = { tool: string; args?: Record<string, unknown>; target?: string; expect?: string };

const BROWSERS = /^(safari|google chrome|chrome|arc|firefox|brave browser|microsoft edge|orion|vivaldi)$/i;
const WALL_CLOCK_MS = 15 * 60_000;
const fail = (text: string, extra: Partial<ToolResult> = {}): ToolResult => ({ ok: false, text, timing: { act_ms: 0, settle_ms: 0, look_ms: 0 }, pointer: null, change: null, screenshot: null, needs: null, data: null, ...extra });
const firstLine = (s: string) => s.split('\n')[0];
const actionOf = (t: string): 'click' | 'type' | 'select' => (t === 'mac_type' || t === 'mac_fill' || t === 'mac_paste' ? 'type' : t === 'mac_select' ? 'select' : 'click');

function deciderFor(setup: Setup | null, io: MacIo): Decider {
  if (setup?.kind !== 'decoupled' || setup.decider === 'rules') return rulesDecider();
  const f: Fetch = (url, init) => io.fetch(init.provider)(url, init);
  return setup.decider === 'jev' ? jevDecider(f) : decisionsDecider(f);
}

export function createMacRunner(io: MacIo, opts: { model?: (m?: ModelChoice) => LanguageModel; decider?: () => Decider } = {}) {
  let ac: AbortController | null = null;
  let current: string | null = null;
  let lastInstant: Call[] | undefined;
  const escalated = new Set<string>();

  async function run(req: RunRequest): Promise<RunOutcome> {
    const info = await io.runBegin({ text: req.text, mode: req.mode, source: req.source, client: req.client ?? null });
    const run = info.run;
    current = run;
    const t0 = Date.now();
    let n = 0;
    let status: RunStatus = 'done';
    let summary = '';
    let messages: ModelMessage[] = [];
    let lastChange: string | null = null;
    let stuck = false;
    const controller = new AbortController();
    ac = controller;
    const save = (e: Record<string, unknown>, pic?: string) => io.stepSave(run, e, pic).catch(() => {});
    const card = (text: string) => io.overlay({ type: 'card', text, n: ++n, t0_ms: t0 }).catch(() => {});

    const aborted = new Promise<'cancelled'>((res) => controller.signal.addEventListener('abort', () => res('cancelled'), { once: true }));
    const halt = () => { if (controller.signal.aborted) throw new DOMException('Stopped.', 'AbortError'); };

    /**
     * One tool call, resolving what it needs: an approval, an OK (ask before each step), escalation to Drive, or
     * something only the person can do. A plan that stopped part-way resumes at that step, never repeating earlier ones.
     */
    async function callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
      let escalations = 0;
      for (let round = 0; round < 200; round++) {
        halt();
        let r: ToolResult;
        try {
          r = await io.tool(run, { name, args });
        } catch (e) {
          // the person took over: wait (in Rust) until they say continue, then carry on with the same step
          if (/^Paused/.test(e instanceof Error ? e.message : String(e))) { await Promise.race([io.waitMs(500), aborted]); continue; }
          throw e;
        }
        halt();
        const need = r.needs;
        if (!need) return r;
        const resume = (key: '_approval' | '_drive' | '_confirmed', value: unknown) => {
          if (name === 'mac_do' && r.data && typeof r.data.stopped_at === 'number') {
            const steps = (args.steps as PlanStep[]).slice(r.data.stopped_at);
            steps[0] = { ...steps[0], args: { ...(steps[0].args ?? {}), [key]: value } };
            args = { ...args, steps };
          } else args = { ...args, [key]: value };
        };
        if (need.need === 'approval') {
          const o = await Promise.race([io.approvalWait(run, need.id), aborted]);
          halt();
          if (o !== 'approved') return fail(`Not done: ${o === 'cancelled' ? 'you cancelled it' : 'no answer came, so it was not done'}. (${need.summary})`);
          resume('_approval', need.id);
          continue;
        }
        if (need.need === 'confirm') {
          if (!(await Promise.race([io.confirm(run, `${need.what}?`), aborted.then(() => false)]))) { halt(); return fail(`You said no to: ${need.what}. Not done.`); }
          resume('_confirmed', true);
          continue;
        }
        if (need.need === 'escalate') {
          if (++escalations > 2) return fail(`${r.text} It still did nothing after taking over; stopped this step.`);
          const yes = escalated.has(need.app) || (await io.confirm(run, `Let DeskAuto bring ${need.app} forward?`));
          if (!yes) return fail(`${r.text} You chose to keep ${need.app} in the background, so this step was not done.`);
          if (req.source === 'local') escalated.add(need.app);
          resume('_drive', true);
          continue;
        }
        await io.tell(run, need.message);
        return r;
      }
      return fail('This step kept needing something; stopped.');
    }

    try {
      // instant commands: no model at all
      const front = { app: info.app, browser: BROWSERS.test(info.app) };
      const instant = parseInstant(req.text, front, lastInstant);
      if (instant && req.mode === 'do') {
        await save({ type: 'user', text: req.text });
        for (const c of instant) {
          await card(stepWords(c.name, c.args));
          const r = await callTool(c.name, c.args);
          await save({ type: 'tool_result', callId: `i${n}`, ok: r.ok, summary: firstLine(r.text), timing: r.timing });
          summary = firstLine(r.text);
          if (!r.ok) { status = 'error'; break; }
        }
        lastInstant = instant;
        return { status, summary, messages, run };
      }

      const setup: Setup | null = req.setup ?? (await io.setting<Setup>('setup'));
      const planner = setup ? (setup.kind === 'one' ? setup.model : setup.planner) : undefined;
      if (!planner && !opts.model) throw new Error('Choose an AI first: Settings › AI.');
      const model = opts.model ? opts.model(planner) : modelFor(planner!, io);
      const decider = opts.decider ? opts.decider() : deciderFor(setup, io);

      /** System 1: which element a step's words mean, or why it is not sure. */
      async function resolve(wording: string, action: 'click' | 'type' | 'select'): Promise<number | string> {
        const cached = await io.cacheFind(run, wording).catch(() => null);
        if (cached != null) return cached;
        const lines = (await io.tool(run, { name: 'mac_read', args: { full: true } })).text.split('\n');
        const ranked = rank(wording, lines, action);
        const winner = clearWinner(ranked);
        if (winner) return Number(winner);
        const top = ranked.slice(0, 8);
        if (top.length) {
          const c = await decider.choose({ evidence: { text: lines.join('\n') }, question: ask('target', { target: wording }), choices: top.map((r) => ({ value: r.id, description: r.line })) }).catch(() => ({ value: '', confidence: 0, ms: 0 }));
          if (c.confidence >= THRESHOLDS.choose && top.some((r) => r.id === c.value)) return Number(c.value);
        }
        return `Not sure which element is "${wording}". Closest: ${top.slice(0, 3).map((r) => r.line).join(' | ') || 'none'}. Give its id.`;
      }

      /** A plan with targets in words or expectations: run here, step by step, so System 1 can resolve and check. */
      async function runPlan(steps: PlanStep[]): Promise<ToolResult> {
        const lines: string[] = [];
        let last: ToolResult | null = null;
        for (const [i, st] of steps.entries()) {
          const args = { ...(st.args ?? {}) };
          let id: number | null = null;
          if (st.target && args.id == null) {
            const got = await resolve(st.target, actionOf(st.tool));
            if (typeof got === 'string') return fail(`${lines.join('\n')}\nStopped at step ${i + 1}: ${got}`.trim(), { data: { done: i, stopped_at: i } });
            id = got;
            args.id = got;
          }
          const r = await callTool(st.tool, args);
          lines.push(`${i + 1}. ${firstLine(r.text)}`);
          last = r;
          if (!r.ok) return { ...r, text: `${lines.join('\n')}\nStopped at step ${i + 1}.`, data: { done: i, stopped_at: i } };
          if (st.target && id != null) await io.cacheLearn(run, st.target, id).catch(() => {});
          if (st.expect) {
            const c = await decider.check({ evidence: { text: r.text }, statement: ask('done', { expect: st.expect }) }).catch(() => ({ probability: 0, ms: 0 }));
            if (c.probability < THRESHOLDS.check) return { ...r, ok: false, text: `${lines.join('\n')}\nStopped after step ${i + 1}: not sure “${st.expect}” is true now. ${r.text.split('\n').slice(1).join('\n')}`, data: { done: i + 1, stopped_at: i + 1 } };
          }
          if (/opened|window is now/.test(r.change ?? '') && i + 1 < steps.length) return { ...r, text: `${lines.join('\n')}\nStopped after step ${i + 1} because ${r.change}: read before going on.`, data: { done: i + 1 } };
        }
        return { ...(last ?? fail('No steps.')), ok: true, text: lines.join('\n'), data: { done: steps.length } };
      }

      async function exec(name: string, args: Record<string, unknown>, callId: string): Promise<ToolResult> {
        await save({ type: 'tool', callId, name, args });
        await card(stepWords(name, args));
        const steps = name === 'mac_do' ? (args.steps as PlanStep[] | undefined) : undefined;
        const r = steps?.some((s) => s.target || s.expect) ? await runPlan(steps) : await callTool(name, args);
        await save({ type: 'tool_result', callId, ok: r.ok, summary: firstLine(r.text), timing: r.timing, ...(r.pointer ? { pointer: { x: r.pointer[0], y: r.pointer[1], vw: 0, vh: 0 } } : {}) }, r.screenshot?.data_b64);
        if (r.change) lastChange = r.change;
        if (r.text.includes('Stuck:')) { stuck = true; controller.abort(); }
        return r;
      }

      const specs = await io.toolSpecs();
      const tools: ToolSet = Object.fromEntries(Object.entries(specs).map(([name, spec]) => [name, tool({
        description: spec.description,
        inputSchema: jsonSchema<Record<string, unknown>>(spec.inputSchema as never),
        execute: (args, { toolCallId }) => exec(name, args, toolCallId),
        toModelOutput: ({ output }) => {
          const r = output as ToolResult;
          return r.screenshot
            ? { type: 'content', value: [{ type: 'text', text: r.text }, { type: 'image-data', data: r.screenshot.data_b64, mediaType: r.screenshot.media_type }] }
            : { type: 'text', value: r.text };
        },
      })]));
      tools.memory_update = tool({
        description: 'Replace your notes about this person (their preferences, people, places) with an updated version. Keep it short.',
        inputSchema: jsonSchema<{ notes: string }>({ type: 'object', properties: { notes: { type: 'string' } }, required: ['notes'] }),
        execute: async ({ notes }) => { await io.notesSet(notes); return 'Saved.'; },
      });

      const first = await callTool('mac_read', { full: true });
      const text = `${req.text}\n\n(The window you are working in, read just before your first step: act on it directly; read again only after it changes.)\n${first.text}`;
      await save({ type: 'user', text: req.text });
      void io.waitMs(WALL_CLOCK_MS).then(() => controller.abort());
      const result = streamText({
        model,
        system: macPrompt({ apps: info.app, mode: req.mode, notes: await io.notesGet().catch(() => '') }),
        messages: [...(req.history ?? []), { role: 'user', content: text }],
        tools,
        stopWhen: stepCountIs(req.maxSteps ?? 200),
        maxRetries: 1,
        abortSignal: controller.signal,
        prepareStep: ({ messages: m }) => ({ messages: shrinkReads(m) }),
      });
      let said = '';
      for await (const part of result.fullStream as AsyncIterable<{ type: string; text?: string; delta?: string; error?: unknown }>) {
        if (part.type === 'text-delta') said += part.text ?? part.delta ?? '';
        if (part.type === 'error') throw part.error instanceof Error ? part.error : new Error(String(part.error));
      }
      messages = (await result.response).messages as ModelMessage[];
      summary = said.trim();
      if (said.trim()) await save({ type: 'text', delta: said.trim() });
      status = stuck ? 'stuck' : lastChange === 'no change' ? 'not_verified' : 'done';
    } catch (e) {
      status = stuck ? 'stuck' : controller.signal.aborted ? 'stopped' : 'error';
      summary = status === 'error' ? (e instanceof Error ? e.message : String(e)) : summary;
      if (status === 'error') await save({ type: 'error', message: summary });
    } finally {
      if (ac === controller) { ac = null; current = null; }
      await io.runEnd(run, status).catch(() => {});
    }
    return { status, summary, messages, run };
  }

  return {
    run,
    /** Stop the run in progress (esc esc, Stop, or a remote stop). */
    stop() {
      ac?.abort();
      if (current) void io.stop?.(current).catch(() => {});
    },
    /** The run in progress (to resume it after the person took over). */
    get current() { return current; },
    get busy() { return ac !== null; },
  };
}
