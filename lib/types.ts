// Placeholders; later tasks replace these with real shapes.
export type ModelConfig = {
  id: string;
  name: string;
  provider: string;
  model: string;
  /** values are sealed (enc:v1:…) at rest */
  credentials: Record<string, string>;
  /** prices are US dollars per million tokens; unset = the built-in list price */
  params: { temperature?: number; maxOutputTokens?: number; timeoutMs?: number; maxRetries?: number; inputPrice?: number; outputPrice?: number; cachedPrice?: number; /** DeskAuto for Mac may import this model's key (its owner's choice) */ allowMac?: boolean };
  priority: number;
  enabled: boolean;
  vision: boolean;
  contextWindow: number;
};
export type Role = 'agent' | 'observer' | 'embedder';
export type IntegrationConfig = unknown;
export type Budgets = { steps?: number; minutes?: number; tokens?: number };
/** A reusable way of working: extra instructions, models per role, integrations, tool rules, budgets. */
export type Preset = {
  id: string;
  name?: string;
  isDefault?: boolean;
  instructions?: string;
  roles?: Partial<Record<Role, string>>;
  /** integration ids; empty or missing = all enabled */
  integrations?: string[];
  /** per tool name: turn off, or require approval */
  toolOverrides?: Record<string, { enabled?: boolean; requireApproval?: boolean }>;
  budgets?: Budgets;
  /** when the agent involves the user; sessions default to the preset's, else 'blocked' */
  autonomy?: import('./autonomy').Autonomy;
};
export type Template = { id: string; name: string; body: string };

/** Where a session's agent works: a full Linux desktop, or only a cloud headless browser (Cloudflare). */
export type SessionKind = 'desktop' | 'browser';

export type SessionStatus =
  | 'starting' | 'idle' | 'running' | 'waiting_for_user' | 'stopped'
  | 'budget_exhausted' | 'error' | 'dead';

export type SessionEvent = { seq: number; at: string } & (
  | { type: 'status'; status: SessionStatus }
  | { type: 'user'; text: string }
  /** the session came back: reopened by its owner, or resumed after a restart; where: on what (older events: a desktop) */
  | { type: 'desktop'; reason: 'reopened' | 'resumed'; where?: 'desktop' | 'browser' | 'chrome' }
  | { type: 'text'; delta: string }
  /** the model's (summarised) reasoning before it acts */
  | { type: 'thinking'; delta: string }
  | { type: 'tool'; callId: string; name: string; args: unknown }
  | { type: 'clipboard'; columns: string[]; rows: string[][]; text: string }
  | { type: 'tool_result'; callId: string; ok: boolean; summary: string; screenshotId?: string; /** Your Chrome: where the step's time went, in ms (act, settle, look, picture, total) */ timing?: Record<string, number>; /** where it clicked, with the page's size (for the replay) */ pointer?: { x: number; y: number; vw: number; vh: number } }
  | { type: 'approval'; callId: string; name: string; args: unknown }
  | { type: 'ask_user'; callId: string; question: string; choices?: string[]; secretName?: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number; step: number; cachedTokens?: number; cacheWriteTokens?: number; reasoningTokens?: number; model?: string; ms?: number }
  | { type: 'compaction'; before: number; after: number; folded: number }
  | { type: 'notebook'; markdown: string }
  | { type: 'error'; message: string }
);

/** Omit that distributes over a union, so each event variant keeps its own fields. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewEvent = DistributiveOmit<SessionEvent, 'seq' | 'at'>;
