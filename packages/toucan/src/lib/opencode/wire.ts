/** Sanitized OpenCode wire payloads delivered by the Rust host. */

export interface WireModelRef {
  id: string;
  providerID: string;
  variant?: string;
}

export interface LiveModel {
  id: string;
  modelID: string;
  providerID: string;
  name: string;
  status: string;
  enabled: boolean;
  variants: { id: string }[];
  defaultVariant?: string | null;
  capabilities: {
    tools: boolean;
    input: string[];
    output: string[];
  };
  limit: {
    context: number;
    output: number;
  };
  reasoning: boolean;
}

export interface LiveProvider {
  id: string;
  name?: string;
  integrationID?: string;
  activation?: string;
}

export interface LiveAgent {
  id: string;
  name: string;
  mode?: string;
  hidden?: boolean;
  description?: string;
  model?: WireModelRef;
}

export interface LiveCommand {
  name: string;
  description?: string | null;
}

export interface LiveSkill {
  id: string;
  name: string;
  description?: string | null;
  autoinvoke?: boolean | null;
}

export interface LiveMcp {
  id: string;
  name: string;
  title?: string;
  type: 'local' | 'remote' | string;
  enabled: boolean;
  status: string;
  statusError?: string;
  integrationID?: string;
  command?: string[];
  url?: string;
}

export interface LiveMeter {
  percent: number;
  limited: boolean;
  resetsAt: number;
}

export interface LiveUsageLimits {
  workspace: { id: string; name?: string; usageURL?: string } | null;
  go: {
    rolling: LiveMeter | null;
    weekly: LiveMeter | null;
    monthly: LiveMeter | null;
  } | null;
  budgets: {
    id: string;
    limit: number;
    spent: number;
    scope?: string;
    per?: string;
    coverage?: string;
    resetsAt?: number;
    models?: { providerID: string; modelID: string; name?: string; spent?: number }[];
  }[];
}

export interface LiveCatalog {
  models: LiveModel[];
  providers: LiveProvider[];
  defaultModel: WireModelRef | null;
  agents: LiveAgent[];
  commands: LiveCommand[];
  skills: LiveSkill[];
  mcp: LiveMcp[];
  usageLimits: LiveUsageLimits | null;
}

export interface WireSessionInfo {
  id: string;
  parentID?: string;
  projectID?: string;
  agent?: string;
  model?: WireModelRef;
  cost?: number;
  tokens?: {
    input: number;
    output: number;
    reasoning: number;
    cache: { read: number; write: number };
  };
  outcome?: string;
  time: {
    created: number;
    updated: number;
    busy?: number;
    idle?: number;
    viewed?: number;
    archived?: number;
  };
  title?: string;
  subpath?: string;
  location?: { directory?: string };
}

export interface WireToolState {
  status: 'streaming' | 'running' | 'completed' | 'error' | string;
  input?: Record<string, unknown> | string;
  content?: { type: string; text?: string; uri?: string; mime?: string; name?: string }[];
  metadata?: Record<string, unknown>;
  error?: { type?: string; message?: string };
}

export interface WireToolContent {
  type: 'tool';
  id: string;
  name: string;
  executed?: boolean;
  state: WireToolState;
  time?: { created?: number; ran?: number; completed?: number };
}

export interface WireReasoningContent {
  type: 'reasoning';
  text: string;
  time?: { created?: number; completed?: number };
}

export interface WireTextContent {
  type: 'text';
  text: string;
}

export type WireAssistantContent =
  | WireToolContent
  | WireReasoningContent
  | WireTextContent
  | { type: string; [key: string]: unknown };

export interface WireFileAttachment {
  data?: string;
  mime?: string;
  source?: { type: 'inline' } | { type: 'uri'; uri: string };
  name?: string;
  description?: string;
  mention?: { start: number; end: number; text: string };
}

export interface WireUserMessage {
  id: string;
  type: 'user';
  time: { created: number };
  text: string;
  files?: WireFileAttachment[];
}

export interface WireAssistantMessage {
  id: string;
  type: 'assistant';
  time: { created: number; firstToken?: number; streamed?: number; completed?: number };
  agent?: string;
  model?: WireModelRef;
  content?: WireAssistantContent[];
  finish?: string;
  error?: { type?: string; message?: string };
  retry?: { attempt: number; at: number; error?: { message?: string } };
  cost?: number;
  tokens?: {
    input: number;
    output: number;
    reasoning: number;
    cache: { read: number; write: number };
  };
}

export interface WireShellMessage {
  id: string;
  type: 'shell';
  time: { created: number; completed?: number };
  shellID?: string;
  command: string;
  status: string;
  exit?: number;
  output?: { output: string; cursor?: number; size?: number; truncated?: boolean };
}

export interface WireIdleMessage {
  id: string;
  type: 'idle';
  time: { created: number };
  outcome: string;
  error?: { message?: string };
}

export interface WireOtherMessage {
  id: string;
  type: string;
  time?: { created?: number };
  [key: string]: unknown;
}

export type WireMessage =
  | WireUserMessage
  | WireAssistantMessage
  | WireShellMessage
  | WireIdleMessage
  | WireOtherMessage;

export interface WireInboxItem {
  id: string;
  sessionID: string;
  type: string;
  delivery: 'steer' | 'queue';
  time?: { created?: number };
  text?: string;
}

export interface WireFormOption {
  value: string;
  label: string;
  description?: string;
}

export interface WireFormField {
  key: string;
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'multiselect' | 'external' | string;
  placeholder?: string;
  default?: string | number | boolean | string[];
  options?: WireFormOption[];
  custom?: boolean;
}

export interface WireForm {
  id: string;
  sessionID: string;
  title: string;
  fields: WireFormField[];
}

export interface WirePermission {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  save?: string[];
  message?: string;
  metadata?: Record<string, unknown>;
  source?: { type: 'tool'; messageID: string; id: string };
}

export interface WireDiffEntry {
  file: string;
  patch: string;
  additions: number;
  deletions: number;
  status: 'added' | 'deleted' | 'modified' | string;
  more?: boolean;
}

export interface WireContextUsage {
  sessionID: string;
  throughSeq?: number;
  compacted?: boolean;
  compactionCount?: number;
  estimatedTotal: number;
  window: {
    measured: number;
    limit: number;
    compactionTrigger?: number;
    reserve?: number;
    lastOutput?: number;
    lastReasoning?: number;
    model?: WireModelRef;
  };
  cache: {
    last: { input: number; cacheRead: number; cacheWrite: number };
    session: { input: number; cacheRead: number; cacheWrite: number };
    misses?: number;
  };
  buckets: { id: string; tokens: number; count?: number }[];
  steps?: unknown[];
}

export interface WireDiscoveredProject {
  directory: string;
  project: {
    id: string;
    canonical?: string;
    vcs?: string;
    name?: string;
  };
  vcs: {
    provider?: string;
    branch?: { current?: string; default?: string };
  };
  worktrees: { directory: string; strategy?: string | null; branch?: string }[];
}

export interface WireProjectEnsure {
  directory: string;
  project: { id: string; canonical: string; vcs?: string; name?: string };
  vcs: {
    provider?: string;
    branch?: { current?: string; default?: string };
  };
  worktrees: { directory: string; strategy?: string | null; branch?: string }[];
}

export interface LiveStatsModel {
  model: { id: string; providerID: string; variant?: string };
  steps: number;
  tokens: {
    input: number;
    output: number;
    reasoning: number;
    cache: { read: number; write: number };
  };
  cost: number;
}

export interface LiveStats {
  range: { from: number; to: number };
  sessions: number;
  subagents: number;
  prompts: number;
  steps: number;
  tokens: {
    input: number;
    output: number;
    reasoning: number;
    cache: { read: number; write: number };
  };
  cost: number;
  tools: {
    mode?: string;
    totals?: { calls?: number; succeeded?: number; failed?: number; unfinished?: number };
    usage?: { name: string; calls: number; succeeded?: number; failed?: number; unfinished?: number; durationP50?: number }[];
  };
  activeDays: number;
  streak: number;
  activity: { date: string; steps: number }[];
  models: LiveStatsModel[];
}

export interface WireEvent {
  id?: string;
  type: string;
  created?: number;
  location?: { directory?: string };
  data?: Record<string, unknown>;
  durable?: { aggregateID?: string; seq?: number; version?: number };
  [key: string]: unknown;
}

export interface EventBatch {
  seq: number;
  at: number;
  events: WireEvent[];
}

export interface ConnectionFrame {
  state: 'ready' | 'reconnecting' | 'unavailable' | string;
  detail: string;
  at: number;
}
