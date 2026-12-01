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
