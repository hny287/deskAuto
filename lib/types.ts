// Placeholders; later tasks replace these with real shapes.
export type ModelConfig = {
  id: string;
  name: string;
  provider: string;
  model: string;
  /** values are sealed (enc:v1:…) at rest */
  credentials: Record<string, string>;
  params: { temperature?: number; maxOutputTokens?: number; timeoutMs?: number; maxRetries?: number };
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
};
export type Template = { id: string; name: string; body: string };

export type AppConfig = {
  models: ModelConfig[];
  integrations: IntegrationConfig[];
  presets: Preset[];
  templates: Template[];
  secrets: Record<string, string>;
  profiles: string[];
};

export type SessionStatus =
  | 'starting' | 'idle' | 'running' | 'waiting_for_user' | 'stopped'
  | 'budget_exhausted' | 'error' | 'dead';

export type SessionEvent = { seq: number; at: string } & (
  | { type: 'status'; status: SessionStatus }
  | { type: 'text'; delta: string }
  | { type: 'tool'; callId: string; name: string; args: unknown }
  | { type: 'tool_result'; callId: string; ok: boolean; summary: string; screenshotId?: string }
  | { type: 'approval'; callId: string; name: string; args: unknown }
  | { type: 'ask_user'; callId: string; question: string; choices?: string[] }
  | { type: 'usage'; inputTokens: number; outputTokens: number; step: number }
  | { type: 'compaction'; before: number; after: number; folded: number }
  | { type: 'notebook'; markdown: string }
  | { type: 'error'; message: string }
);

/** Omit that distributes over a union, so each event variant keeps its own fields. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewEvent = DistributiveOmit<SessionEvent, 'seq' | 'at'>;
