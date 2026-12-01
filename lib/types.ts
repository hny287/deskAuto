// Placeholders; later tasks replace these with real shapes.
export type ModelConfig = unknown;
export type IntegrationConfig = unknown;
export type Preset = unknown;
export type Template = unknown;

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
