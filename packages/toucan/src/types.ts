export type Theme = 'ink' | 'paper';
export type MotionPref = 'full' | 'reduced';
export type ComposerMode = 'chat' | 'code';
export type AppView =
  | 'session'
  | 'changes'
  | 'stats'
  | 'schedules'
  | 'archive'
  | 'issues'
  | 'integrations';
export type SessionStatus = 'new' | 'active' | 'ready' | 'done';

export interface AgentOption {
  id: string;
  name: string;
  hint: string;
}

export const EFFORT_LEVELS = [
  'Low',
  'Medium',
  'High',
  'Extra High',
  'Max',
  'Ultra',
] as const;

/** Display labels for model variants; live OpenCode models may add stages. */
export type Effort =
  | (typeof EFFORT_LEVELS)[number]
  | 'None'
  | 'Minimal'
  | 'Default'
  | 'Persistent'
  | 'Thinking'
  | (string & {});

export type AccentColor = 'clay' | 'blue' | 'green' | 'violet' | 'amber' | 'rose';

export interface ModelCapabilities {
  image: boolean;
  pdf: boolean;
  audio: boolean;
  video: boolean;
  reasoning: boolean;
  tools: boolean;
}

export interface ModelOption {
  id: string;
  name: string;
  variant: Effort;
  efforts: Effort[];
  provider: string;
  hint: string;
  context: string;
  recent?: boolean;
  capabilities: ModelCapabilities;
  /** Live OpenCode wire identifiers. Absent on demo fixtures. */
  live?: {
    providerID: string;
    modelID: string;
    /** Display Effort label -> raw variant id (undefined when model has no variants). */
    variantIds: Record<string, string | undefined>;
    defaultVariantId?: string;
    status?: string;
  };
}

export interface PlanTask {
  id: string;
  title: string;
  done: boolean;
  current?: boolean;
}

export interface PlanFixture {
  goal: string | null;
  goalMeta: string;
  goalStatus: string;
  tasks: PlanTask[];
}

export type DiffLineKind = 'context' | 'add' | 'del' | 'hunk' | 'gap';

export interface DiffGapLine {
  oldNo: number;
  newNo: number;
  text: string;
}

export interface DiffTextLine {
  kind: 'context' | 'add' | 'del' | 'hunk';
  oldNo?: number;
  newNo?: number;
  text: string;
}

/** Collapsed run of unchanged lines, rendered as a static non-interactive bar. */
export interface DiffGap {
  kind: 'gap';
  count: number;
  lines: DiffGapLine[];
}

export type DiffLine = DiffTextLine | DiffGap;

export interface ChangedFile {
  id: string;
  path: string;
  change: 'added' | 'modified' | 'deleted';
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface ChangesFixture {
  files: ChangedFile[];
}

export type ContextTone = 'messages' | 'tools' | 'system' | 'reasoning';

export interface ContextBucket {
  label: string;
  pct: number;
  tokens: string;
  tone: ContextTone;
}

export interface ContextFixture {
  usedPct: number;
  usedLabel: string;
  limitLabel: string;
  buckets: ContextBucket[];
  freePct: number;
  cacheHitPct: number;
  compaction: string;
}

export interface UsageWindow {
  label: string;
  pct: number;
}

export interface UsageFixture {
  plan: string;
  tier: string;
  resets: string;
  credits: string;
  windows: UsageWindow[];
}

export interface UserMessage {
  id: string;
  role: 'user';
  time?: string;
  text: string;
  /** Steered while a turn was running: shown dimmed with a Pending label until it starts. */
  pending?: boolean;
}

export interface QueuedPrompt {
  id: string;
  text: string;
}

export interface ComposerAttachment {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
  size: number;
}

export interface ReasoningPart {
  kind: 'reasoning';
  label: string;
  body: string[];
  /** Live OpenCode stream identity (assistantMessageID:r:ordinal). */
  wireKey?: string;
}

export interface TextPart {
  kind: 'text';
  text: string;
  /** Marks the latest answer/status text part streamed while a turn runs. */
  final?: boolean;
  /** Live OpenCode stream identity (assistantMessageID:t:ordinal). */
  wireKey?: string;
}

export type ToolStatus = 'running' | 'completed' | 'error';

export type ToolItem =
  | {
      kind: 'read';
      verb: 'Read';
      target: string;
      meta: string;
      callId?: string;
      status?: ToolStatus;
    }
  | {
      kind: 'edit';
      verb: 'Edit';
      target: string;
      additions: number;
      deletions: number;
      opensChanges?: boolean;
      callId?: string;
      status?: ToolStatus;
    }
  | {
      kind: 'run';
      verb: 'Run';
      target: string;
      meta: string;
      ok: boolean;
      callId?: string;
      status?: ToolStatus;
    }
  | {
      kind: 'search';
      verb: 'Search';
      target: string;
      meta: string;
      callId?: string;
      status?: ToolStatus;
    }
  | {
      kind: 'tool';
      verb: string;
      target: string;
      meta: string;
      ok: boolean;
      callId?: string;
      status?: ToolStatus;
    };

export interface ToolsPart {
  kind: 'tools';
  items: ToolItem[];
}

export interface QuestionOption {
  id: string;
  label: string;
  hint?: string;
}

export interface QuestionAnswer {
  optionId?: string;
  label: string;
  custom?: boolean;
}

export interface QuestionPart {
  kind: 'question';
  id: string;
  title: string;
  description?: string;
  options: QuestionOption[];
  allowCustom?: boolean;
  customPlaceholder?: string;
  submitLabel?: string;
  answer?: QuestionAnswer;
  /** Live OpenCode source; absent on demo fixtures. */
  source?: 'demo' | 'form' | 'permission';
  formId?: string;
  fieldKey?: string;
  permissionId?: string;
  /** Permission action/resources for the answered label. */
  permissionAction?: string;
  permissionResources?: string[];
}

export type AssistantPart =
  | ReasoningPart
  | TextPart
  | ToolsPart
  | QuestionPart;

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  meta: string;
  time?: string;
  parts: AssistantPart[];
  /** Short turn duration shown in the Worked summary bar, e.g. "42s". */
  duration?: string;
  /** Scenario changes shown in the thread table and synced into the Summary. */
  changes?: ChangesFixture;
  footer?: string;
  /** True while a scripted demo turn is still playing out step by step. */
  running?: boolean;
  /** Epoch ms when the running turn started (used for partial duration on Stop). */
  startedAt?: number;
  /** Short live status label shown in front of the working indicator. */
  activity?: string;
  /** Muted inline detail next to the status label (thought excerpt or command). */
  activityDetail?: string;
  /** OpenCode assistant message ids merged into this UI turn (live). */
  wireIds?: string[];
  wireModel?: { id: string; providerID: string; variant?: string };
  wireAgent?: string;
}

export type Message = UserMessage | AssistantMessage;

export interface DemoSession {
  id: string;
  title: string;
  branch: string;
  agentId: string;
  modelId: string;
  effort?: Effort;
  status: SessionStatus;
  updatedLabel: string;
  isNew?: boolean;
  /** Finished chats leave Chats and live under their project's done tasks. */
  finished?: boolean;
  /** Always-present looping demo chat pinned to Chats; cannot be finished or deleted. */
  isLiveDemo?: boolean;
  /** Follow-up prompts queued while a turn runs; processed in order when it ends. */
  queue?: QueuedPrompt[];
  projectId?: string;
  messages: Message[];
  plan: PlanFixture;
  changes: ChangesFixture;
  context: ContextFixture;
  usage: UsageFixture;
  /** Live OpenCode session fields. */
  live?: {
    directory: string;
    projectID?: string;
    archived?: boolean;
    transcriptLoaded?: boolean;
    outcome?: string;
    /** Last execution start from the server session record (epoch ms). */
    busyAt?: number;
    /** Last update time from the server session record (epoch ms). */
    updatedAt?: number;
    cost?: number;
    tokens?: {
      input: number;
      output: number;
      reasoning: number;
      cacheRead: number;
      cacheWrite: number;
    };
  };
}

export interface Project {
  id: string;
  name: string;
  glyph: string;
  branch: string;
  path: string;
  /** Live OpenCode project registration (client-added project). */
  live?: {
    projectId: string;
    canonical: string;
    vcs?: string;
  };
}

export interface Worktree {
  id: string;
  branch: string;
  path: string;
  strategy?: string;
}

/** Mirrors the shape of an entry in OpenCode's `mcp` config. */
export interface McpServerConfig {
  id: string;
  name: string;
  type: 'local' | 'remote';
  command?: string[];
  url?: string;
  enabled: boolean;
  title?: string;
  status?: string;
  statusError?: string;
  integrationID?: string;
}

export type ServerState = 'connected' | 'unavailable' | 'preview';

export interface ServerStatus {
  state: ServerState;
  detail: string;
  url: string | null;
  version: string | null;
  pid: number | null;
  capabilities: {
    persistentPty: boolean;
  } | null;
  checkedAt: number;
  /** Present when the UI is served through the OpenChamber gateway fork. */
  gateway?: {
    version?: string;
    runtime?: string;
    opencodeVersion?: string | null;
  } | null;
}

export interface HostInfo {
  name: string;
  version: string;
  platform: string;
  debug: boolean;
  native: boolean;
  /** OpenChamber gateway version when the UI runs in the OpenChamber fork. */
  gatewayVersion?: string | null;
}

export type ToastTone = 'neutral' | 'success' | 'warning';

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}
