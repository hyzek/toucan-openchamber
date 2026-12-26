import { formatCompact } from '../format';
import type {
  AgentOption,
  AssistantMessage,
  AssistantPart,
  ChangedFile,
  ChangesFixture,
  ContextBucket,
  ContextFixture,
  ContextTone,
  DemoSession,
  DiffLine,
  Effort,
  McpServerConfig,
  Message,
  ModelCapabilities,
  ModelOption,
  PlanFixture,
  PlanTask,
  QuestionAnswer,
  QuestionPart,
  ReasoningPart,
  UsageFixture,
} from '../../types';
import type {
  LiveCatalog,
  LiveModel,
  LiveUsageLimits,
  WireAssistantMessage,
  WireAssistantContent,
  WireContextUsage,
  WireDiffEntry,
  WireForm,
  WireFormField,
  WireMessage,
  WireModelRef,
  WirePermission,
  WireReasoningContent,
  WireSessionInfo,
  WireShellMessage,
  WireTextContent,
  WireToolContent,
  WireUserMessage,
} from './wire';

export const EMPTY_CHANGES: ChangesFixture = { files: [] };

export function emptyPlan(): PlanFixture {
  return { goal: null, goalMeta: '', goalStatus: '', tasks: [] };
}

export function emptyContext(): ContextFixture {
  return {
    usedPct: 0,
    usedLabel: '0',
    limitLabel: '—',
    buckets: [],
    freePct: 100,
    cacheHitPct: 0,
    compaction: '',
  };
}

export function emptyUsage(): UsageFixture {
  return {
    plan: 'OpenCode',
    tier: '',
    resets: '',
    credits: '—',
    windows: [],
  };
}

/* ------------------------------------------------------------------ */
/* Models and agents                                                   */
/* ------------------------------------------------------------------ */

const VARIANT_LABELS: Record<string, Effort> = {
  none: 'None',
  off: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  'extra-high': 'Extra High',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
  thinking: 'Thinking',
};

export function effortLabelForVariant(variantId: string): Effort {
  const mapped = VARIANT_LABELS[variantId.toLowerCase()];
  if (mapped) return mapped;
  const words = variantId.replace(/[-_]+/g, ' ').trim();
  if (!words) return 'Default';
  return words
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function mapCapabilities(model: LiveModel): ModelCapabilities {
  const input = new Set(model.capabilities.input.map((item) => item.toLowerCase()));
  return {
    image: input.has('image'),
    pdf: input.has('pdf'),
    audio: input.has('audio'),
    video: input.has('video'),
    reasoning: Boolean(model.reasoning || model.variants.length > 0),
    tools: Boolean(model.capabilities.tools),
  };
}

export function mapModel(model: LiveModel, providerName: string): ModelOption {
  const variantIds: Record<string, string | undefined> = {};
  const efforts: Effort[] = [];
  for (const variant of model.variants) {
    const label = effortLabelForVariant(variant.id);
    if (!efforts.includes(label)) efforts.push(label);
    variantIds[label] = variant.id;
  }
  let variant: Effort;
  if (efforts.length === 0) {
    variant = 'Default';
    efforts.push('Default');
    variantIds.Default = undefined;
  } else if (model.defaultVariant) {
    const defaultLabel = effortLabelForVariant(model.defaultVariant);
    variant = efforts.includes(defaultLabel) ? defaultLabel : efforts[efforts.length - 1];
  } else {
    variant = efforts[efforts.length - 1];
  }
  const capabilities = mapCapabilities(model);
  const inputSummary = model.capabilities.input.join(', ') || 'text';
  return {
    id: `${model.providerID}/${model.id}`,
    name: model.name,
    variant,
    efforts,
    provider: providerName,
    hint: `${model.status} · ${inputSummary}`,
    context: model.limit.context.toLocaleString('en-US'),
    capabilities,
    live: {
      providerID: model.providerID,
      modelID: model.id,
      variantIds,
      defaultVariantId: model.defaultVariant ?? undefined,
      status: model.status,
    },
  };
}

export function mapModels(catalog: LiveCatalog): ModelOption[] {
  const providerNames = new Map(catalog.providers.map((provider) => [provider.id, provider.name || provider.id]));
  const models = catalog.models
    .filter((model) => model.enabled !== false && model.status !== 'deprecated')
    .map((model) => mapModel(model, providerNames.get(model.providerID) ?? model.providerID));
  models.sort((a, b) => {
    const provider = a.provider.localeCompare(b.provider);
    if (provider !== 0) return provider;
    return a.name.localeCompare(b.name);
  });
  return models;
}

export function mapAgents(catalog: LiveCatalog): AgentOption[] {
  const agents = catalog.agents.filter(
    (agent) => !agent.hidden && (agent.mode === 'primary' || agent.mode === 'all' || !agent.mode),
  );
  const mapped = agents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    hint: agent.description ?? '',
  }));
  if (mapped.length === 0) {
    return catalog.agents
      .filter((agent) => !agent.hidden)
      .map((agent) => ({
        id: agent.id,
        name: agent.name,
        hint: agent.description ?? '',
      }));
  }
  return mapped;
}

export function modelRefFor(
  model: ModelOption | undefined,
  effort: Effort,
): WireModelRef | undefined {
  if (!model?.live) return undefined;
  const variant = model.live.variantIds[effort];
  const ref: WireModelRef = {
    id: model.live.modelID,
    providerID: model.live.providerID,
  };
  if (variant && variant !== 'default') ref.variant = variant;
  return ref;
}

/* ------------------------------------------------------------------ */
/* Usage limits and context                                            */
/* ------------------------------------------------------------------ */

function roundPct(value: number): number {
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

function resetCopy(epochMs: number, now: number): string {
  const diff = epochMs - now;
  if (!Number.isFinite(diff)) return '';
  if (diff <= 0) return 'Resets soon';
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `Resets in ${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest > 0 ? `Resets in ${hours}h ${rest}m` : `Resets in ${hours}h`;
  const days = Math.floor(hours / 24);
  const extraHours = hours % 24;
  return extraHours > 0 ? `Resets in ${days}d ${extraHours}h` : `Resets in ${days}d`;
}

export function mapUsageLimits(
  limits: LiveUsageLimits | null,
  now = Date.now(),
): UsageFixture {
  const workspaceName = limits?.workspace?.name?.trim();
  if (!limits || (!limits.go && (!limits.budgets || limits.budgets.length === 0))) {
    return {
      plan: workspaceName || 'OpenCode',
      tier: 'Workspace',
      resets: '',
      credits: '—',
      windows: [],
    };
  }
  if (limits.go) {
    const meters: { label: string; meter: { percent: number; limited: boolean; resetsAt: number } | null }[] = [
      { label: '5-hour', meter: limits.go.rolling },
      { label: 'Weekly', meter: limits.go.weekly },
      { label: 'Monthly', meter: limits.go.monthly },
    ];
    const windows = meters
      .filter((entry): entry is { label: string; meter: { percent: number; limited: boolean; resetsAt: number } } => Boolean(entry.meter))
      .map((entry) => ({ label: entry.label, pct: roundPct(entry.meter.percent) }));
    const resetTimes = meters
      .map((entry) => entry.meter?.resetsAt)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    const nextReset = resetTimes.length > 0 ? Math.min(...resetTimes) : null;
    return {
      plan: 'OpenCode Go',
      tier: workspaceName || 'Personal',
      resets: nextReset ? resetCopy(nextReset, now) : '',
      credits: '—',
      windows,
    };
  }
  const windows = limits.budgets.map((budget, index) => ({
    label: limits.budgets.length === 1 ? 'Budget' : `Budget ${index + 1}`,
    pct: budget.limit > 0 ? roundPct((budget.spent / budget.limit) * 100) : 0,
  }));
  const resetTimes = limits.budgets
    .map((budget) => budget.resetsAt)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  return {
    plan: workspaceName || 'OpenCode',
    tier: 'Workspace',
    resets: resetTimes.length > 0 ? resetCopy(Math.min(...resetTimes), now) : '',
    credits: '—',
    windows,
  };
}

function compactLower(value: number): string {
  return formatCompact(value).replace(/K$/, 'k');
}

const BUCKET_TONES: Record<string, ContextTone> = {
  chat: 'messages',
  compaction: 'messages',
  files: 'messages',
  media: 'messages',
  codemode: 'tools',
  shell: 'tools',
  agents: 'tools',
  mcp: 'tools',
  skills: 'system',
  agents_global: 'system',
  agents_local: 'system',
  cm_catalog: 'system',
  baseline: 'system',
  notices: 'system',
  reasoning: 'reasoning',
};

const TONE_LABELS: Record<ContextTone, string> = {
  messages: 'Messages',
  tools: 'Tools',
  system: 'System',
  reasoning: 'Reasoning',
};

export function mapContextUsage(usage: WireContextUsage | null): ContextFixture {
  if (!usage) return emptyContext();
  const limit = usage.window?.limit || 0;
  const measured = usage.window?.measured || 0;
  const usedTokens = measured > 0 ? measured : usage.estimatedTotal || 0;
  if (limit <= 0) return emptyContext();
  const usedPct = roundPct((usedTokens / limit) * 100);
  const byTone = new Map<ContextTone, number>();
  for (const bucket of usage.buckets ?? []) {
    const tone = BUCKET_TONES[bucket.id] ?? 'tools';
    byTone.set(tone, (byTone.get(tone) ?? 0) + Math.max(0, bucket.tokens));
  }
  const order: ContextTone[] = ['messages', 'tools', 'system', 'reasoning'];
  const buckets: ContextBucket[] = order
    .filter((tone) => (byTone.get(tone) ?? 0) > 0)
    .map((tone) => {
      const tokens = byTone.get(tone) ?? 0;
      return {
        label: TONE_LABELS[tone],
        pct: roundPct((tokens / limit) * 100),
        tokens: compactLower(tokens),
        tone,
      };
    });
  const usedSum = buckets.reduce((sum, bucket) => sum + bucket.pct, 0);
  const freePct = Math.max(0, Math.round((100 - usedSum) * 10) / 10);
  const session = usage.cache?.session;
  const totalCacheTokens = session
    ? session.input + session.cacheRead + session.cacheWrite
    : 0;
  const cacheHitPct =
    session && totalCacheTokens > 0
      ? Math.round((session.cacheRead / totalCacheTokens) * 100)
      : 0;
  const trigger = usage.window?.compactionTrigger;
  const compaction = trigger
    ? `Compacts at ${compactLower(trigger)} tokens${usage.compacted ? ' · context compacted' : ''}`
    : usage.compacted
      ? 'Context compacted'
      : '';
  return {
    usedPct,
    usedLabel: compactLower(usedTokens),
    limitLabel: compactLower(limit),
    buckets,
    freePct,
    cacheHitPct,
    compaction,
  };
}

/* ------------------------------------------------------------------ */
/* Unified diff parsing                                                */
/* ------------------------------------------------------------------ */

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseUnifiedPatch(patch: string): {
  lines: DiffLine[];
  additions: number;
  deletions: number;
} {
  const rawLines = patch.split(/\r?\n/);
  const lines: DiffLine[] = [];
  let additions = 0;
  let deletions = 0;
  let inHunk = false;
  let oldNo = 0;
  let newNo = 0;
  let lastOldNo = 0;
  for (const raw of rawLines) {
    const hunk = HUNK_HEADER.exec(raw);
    if (hunk) {
      const oldStart = Number(hunk[1]);
      const newStart = Number(hunk[3]);
      const gap = oldStart - lastOldNo - 1;
      if (gap > 0) {
        lines.push({ kind: 'gap', count: gap, lines: [] });
      }
      lines.push({ kind: 'hunk', text: raw });
      oldNo = oldStart;
      newNo = newStart;
      lastOldNo = oldStart - 1;
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (raw.startsWith('\\')) continue;
    if (raw.startsWith('diff --git') || raw.startsWith('--- ') || raw.startsWith('+++ ')) {
      continue;
    }
    if (raw.startsWith('@@')) {
      inHunk = false;
      continue;
    }
    if (raw.startsWith('+')) {
      lines.push({ kind: 'add', newNo, text: raw.slice(1) });
      additions += 1;
      newNo += 1;
    } else if (raw.startsWith('-')) {
      lines.push({ kind: 'del', oldNo, text: raw.slice(1) });
      deletions += 1;
      oldNo += 1;
      lastOldNo = oldNo - 1;
    } else if (raw.startsWith(' ')) {
      lines.push({ kind: 'context', oldNo, newNo, text: raw.slice(1) });
      oldNo += 1;
      newNo += 1;
      lastOldNo = oldNo - 1;
    } else if (raw === '') {
      // A trailing newline after the last hunk line is not content.
      continue;
    }
  }
  return { lines, additions, deletions };
}

function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, '/');
}

export function relativePath(path: string, directory?: string): string {
  const cleanPath = normalizeSlashes(path);
  if (!directory) return cleanPath;
  const cleanDir = normalizeSlashes(directory).replace(/\/+$/, '');
  if (!cleanDir) return cleanPath;
  if (cleanPath.toLowerCase().startsWith(`${cleanDir.toLowerCase()}/`)) {
    return cleanPath.slice(cleanDir.length + 1);
  }
  return cleanPath;
}

export function mapDiffEntries(entries: WireDiffEntry[]): ChangesFixture {
  const files: ChangedFile[] = entries.map((entry) => {
    const parsed = parseUnifiedPatch(entry.patch ?? '');
    const change: ChangedFile['change'] =
      entry.status === 'added' ? 'added' : entry.status === 'deleted' ? 'deleted' : 'modified';
    return {
      id: normalizeSlashes(entry.file),
      path: normalizeSlashes(entry.file),
      change,
      additions: entry.additions ?? parsed.additions,
      deletions: entry.deletions ?? parsed.deletions,
      lines: parsed.lines,
    };
  });
  return { files };
}

function syntheticWriteLines(content: string): { lines: DiffLine[]; additions: number } {
  const sourceLines = content.split(/\r?\n/);
  if (sourceLines.length > 0 && sourceLines[sourceLines.length - 1] === '') sourceLines.pop();
  return {
    lines: sourceLines.map((text, index) => ({
      kind: 'add' as const,
      newNo: index + 1,
      text,
    })),
    additions: sourceLines.length,
  };
}

function syntheticWriteFile(path: string, content: string): ChangedFile {
  const { lines, additions } = syntheticWriteLines(content);
  return {
    id: path,
    path,
    change: 'added',
    additions,
    deletions: 0,
    lines,
  };
}

interface EditMetadataFile {
  file?: string;
  patch?: string;
  additions?: number;
  deletions?: number;
}

function parseEditMetadataFiles(metadata: Record<string, unknown> | undefined): EditMetadataFile[] {
  const files = metadata?.files;
  if (!Array.isArray(files)) return [];
  const result: EditMetadataFile[] = [];
  for (const entry of files) {
    if (!entry || typeof entry !== 'object') continue;
    const object = entry as Record<string, unknown>;
    const file = typeof object.file === 'string' ? object.file : undefined;
    const patch = typeof object.patch === 'string' ? object.patch : undefined;
    if (!file || !patch) continue;
    result.push({
      file,
      patch,
      additions: typeof object.additions === 'number' ? object.additions : undefined,
      deletions: typeof object.deletions === 'number' ? object.deletions : undefined,
    });
  }
  return result;
}

function changesForTool(
  toolName: string,
  input: Record<string, unknown>,
  metadata: Record<string, unknown> | undefined,
  directory?: string,
): ChangedFile[] {
  if (toolName === 'write' || toolName === 'create') {
    const rawPath = stringField(input, 'path') || stringField(input, 'filePath');
    const content = stringField(input, 'content');
    if (rawPath && content !== undefined) {
      return [syntheticWriteFile(relativePath(rawPath, directory), content)];
    }
  }
  if (toolName === 'edit' || toolName === 'patch' || toolName === 'apply_patch') {
    const metadataFiles = parseEditMetadataFiles(metadata);
    if (metadataFiles.length > 0) {
      return metadataFiles.flatMap((entry) => {
        if (!entry.file || !entry.patch) return [];
        const parsed = parseUnifiedPatch(entry.patch);
        const path = normalizeSlashes(entry.file);
        return [
          {
            id: relativePath(path, directory),
            path: relativePath(path, directory),
            change: 'modified' as const,
            additions: entry.additions ?? parsed.additions,
            deletions: entry.deletions ?? parsed.deletions,
            lines: parsed.lines,
          },
        ];
      });
    }
    const rawPath = stringField(input, 'path') || stringField(input, 'filePath');
    if (rawPath) {
      return [
        {
          id: relativePath(rawPath, directory),
          path: relativePath(rawPath, directory),
          change: 'modified',
          additions: 0,
          deletions: 0,
          lines: [],
        },
      ];
    }
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Tools                                                               */
/* ------------------------------------------------------------------ */

function stringField(
  object: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = object?.[key];
  return typeof value === 'string' ? value : undefined;
}

function numberOf(object: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = object?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toolInput(state: WireToolContent['state']): Record<string, unknown> {
  if (state.input && typeof state.input === 'object' && !Array.isArray(state.input)) {
    return state.input as Record<string, unknown>;
  }
  if (typeof state.input === 'string') {
    try {
      const parsed: unknown = JSON.parse(state.input);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function firstContentText(state: WireToolContent['state']): string {
  const first = (state.content ?? []).find((entry) => typeof entry.text === 'string');
  return first?.text?.trim() ?? '';
}

function toolStatus(state: WireToolContent['state']): 'running' | 'completed' | 'error' {
  if (state.status === 'error') return 'error';
  if (state.status === 'completed') return 'completed';
  return 'running';
}

function truncate(value: string, max = 78): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function mapToolContent(
  content: WireToolContent,
  directory?: string,
): { item: import('../../types').ToolItem | null; changes: ChangedFile[] } {
  const name = (content.name || 'tool').toLowerCase();
  const state = content.state ?? { status: 'completed' };
  const input = toolInput(state);
  const status = toolStatus(state);
  const callId = content.id;
  const metadata = state.metadata;
  const errorMessage = state.error?.message?.trim() || '';
  const metaText = metadata ?? undefined;

  if (name === 'todowrite') {
    return { item: null, changes: [] };
  }
  if (name === 'read') {
    const target = relativePath(
      stringField(input, 'path') || stringField(input, 'filePath') || 'file',
      directory,
    );
    const result = firstContentText(state);
    const linesMatch = /lines?\s+(\d+\s*[-–]\s*\d+|\d+)/i.exec(result);
    const meta =
      status === 'error'
        ? truncate(errorMessage || 'failed')
        : linesMatch
          ? `lines ${linesMatch[1].replace(/\s+/g, '')}`
          : status === 'running'
            ? 'reading'
            : 'read';
    return {
      item: { kind: 'read', verb: 'Read', target, meta, callId, status },
      changes: [],
    };
  }
  if (name === 'edit' || name === 'write' || name === 'create' || name === 'patch' || name === 'apply_patch') {
    const rawPath =
      stringField(input, 'path') ||
      stringField(input, 'filePath') ||
      parseEditMetadataFiles(metaText)[0]?.file ||
      'file';
    const target = relativePath(rawPath, directory);
    const changes = changesForTool(name, input, metaText, directory);
    let additions = changes.reduce((sum, file) => sum + file.additions, 0);
    let deletions = changes.reduce((sum, file) => sum + file.deletions, 0);
    if (additions === 0 && deletions === 0 && name === 'write') {
      const content = stringField(input, 'content');
      if (content) additions = syntheticWriteLines(content).additions;
    }
    return {
      item: {
        kind: 'edit',
        verb: 'Edit',
        target,
        additions,
        deletions,
        callId,
        status: status === 'error' ? 'error' : status,
      },
      changes,
    };
  }
  if (name === 'shell' || name === 'bash' || name === 'execute') {
    const command =
      stringField(input, 'command') || stringField(input, 'cmd') || stringField(input, 'script') || 'command';
    const exit = numberOf(metaText, 'exit');
    const ok = status === 'completed' && (exit === undefined || exit === 0);
    const meta =
      status === 'error'
        ? truncate(errorMessage || 'failed')
        : status === 'running'
          ? 'running'
          : exit !== undefined
            ? `exit ${exit}`
            : 'completed';
    return {
      item: {
        kind: 'run',
        verb: 'Run',
        target: command,
        meta,
        ok,
        callId,
        status,
      },
      changes: [],
    };
  }
  if (name === 'grep' || name === 'glob' || name === 'list' || name === 'find' || name === 'search') {
    const target =
      stringField(input, 'pattern') ||
      stringField(input, 'query') ||
      stringField(input, 'path') ||
      name;
    const matches = numberOf(metaText, 'matches');
    const result = firstContentText(state);
    const meta =
      status === 'error'
        ? truncate(errorMessage || 'failed')
        : matches !== undefined
          ? `${matches} ${matches === 1 ? 'match' : 'matches'}`
          : status === 'running'
            ? 'searching'
            : truncate(result.split('\n')[0] || 'searched', 48);
    return {
      item: {
        kind: 'search',
        verb: 'Search',
        target: truncate(target, 90),
        meta,
        callId,
        status,
      },
      changes: [],
    };
  }
  if (name === 'websearch' || name === 'webfetch') {
    const target =
      stringField(input, 'query') || stringField(input, 'url') || name;
    return {
      item: {
        kind: 'search',
        verb: 'Search',
        target: truncate(target, 90),
        meta: status === 'error' ? truncate(errorMessage || 'failed') : name === 'webfetch' ? 'fetched' : 'web search',
        callId,
        status,
      },
      changes: [],
    };
  }
  if (name === 'subagent' || name === 'task') {
    const target =
      stringField(input, 'description') || stringField(input, 'agent') || 'Subagent';
    return {
      item: {
        kind: 'tool',
        verb: 'Agent',
        target: truncate(target, 90),
        meta: status === 'error' ? truncate(errorMessage || 'failed') : stringField(input, 'agent') || status,
        ok: status !== 'error',
        callId,
        status,
      },
      changes: [],
    };
  }
  const targetCandidate =
    stringField(input, 'path') ||
    stringField(input, 'command') ||
    stringField(input, 'query') ||
    stringField(input, 'description') ||
    '';
  return {
    item: {
      kind: 'tool',
      verb: content.name || 'Tool',
      target: truncate(targetCandidate, 90),
      meta: status === 'error' ? truncate(errorMessage || 'failed') : status,
      ok: status !== 'error',
      callId,
      status,
    },
    changes: [],
  };
}

/* ------------------------------------------------------------------ */
/* Transcript                                                          */
/* ------------------------------------------------------------------ */

export interface TranscriptLabels {
  modelName?: (model: WireModelRef | undefined) => string;
  agentName?: (agentId: string | undefined) => string | undefined;
  variantName?: (variant: string | undefined) => string | undefined;
}

function reasoningLabel(content: WireReasoningContent): string {
  const created = content.time?.created;
  const completed = content.time?.completed;
  if (typeof created === 'number' && typeof completed === 'number' && completed >= created) {
    const seconds = Math.max(1, Math.round((completed - created) / 1000));
    return `Thought for ${seconds}s`;
  }
  return 'Thought';
}

function splitReasoningBody(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const lines = clean
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines : [clean];
}

function formatSeconds(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `${seconds}s`;
}

function parseTodos(value: unknown): PlanTask[] | null {
  if (!Array.isArray(value)) return null;
  const tasks: PlanTask[] = [];
  value.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const object = entry as Record<string, unknown>;
    const content =
      typeof object.content === 'string'
        ? object.content.trim()
        : typeof object.title === 'string'
          ? object.title.trim()
          : '';
    if (!content) return;
    const status = typeof object.status === 'string' ? object.status : 'pending';
    tasks.push({
      id: typeof object.id === 'string' && object.id ? object.id : `task-${index + 1}`,
      title: content,
      done: status === 'completed' || status === 'cancelled',
      current: status === 'in_progress',
    });
  });
  return tasks;
}

function appendPart(parts: AssistantPart[], part: AssistantPart) {
  if (part.kind === 'tools') {
    const last = parts[parts.length - 1];
    if (last && last.kind === 'tools') {
      last.items.push(...part.items);
      return;
    }
  }
  parts.push(part);
}

function buildFooter(
  model: WireModelRef | undefined,
  agent: string | undefined,
  duration: string | undefined,
  labels?: TranscriptLabels,
): string {
  const modelName = labels?.modelName?.(model) ?? model?.id;
  const variant = labels?.variantName?.(model?.variant) ?? model?.variant;
  const agentName = labels?.agentName?.(agent) ?? agent;
  const bits = [
    modelName,
    variant ? variant.toLowerCase() : undefined,
    agentName,
    duration,
  ].filter((bit): bit is string => Boolean(bit && bit.trim().length > 0));
  return bits.join(' · ');
}

function markFinalText(parts: AssistantPart[]) {
  let lastText: Extract<AssistantPart, { kind: 'text' }> | null = null;
  for (const part of parts) {
    if (part.kind === 'text') {
      part.final = false;
      if (part.text.trim().length > 0) lastText = part;
    }
  }
  if (lastText) lastText.final = true;
}

type TextPartInternal = Extract<AssistantPart, { kind: 'text' }>;

interface AssistantDraft {
  message: AssistantMessage;
  startedAt?: number;
  lastCompletedAt?: number;
  lastModel?: WireModelRef;
  lastAgent?: string;
  model?: WireModelRef;
  agent?: string;
  error?: string;
  interrupted?: boolean;
}

function appendAssistantContent(
  draft: AssistantDraft,
  wire: WireAssistantMessage,
  directory: string | undefined,
  turnChanges: Map<string, ChangedFile>,
  todoState: { tasks: PlanTask[] },
) {
  const { message } = draft;
  message.wireIds = [...(message.wireIds ?? []), wire.id];
  if (wire.model) {
    draft.model = wire.model;
    message.meta = wire.model.id;
  }
  if (wire.agent) draft.agent = wire.agent;
  const content = wire.content ?? [];
  let reasoningOrdinal = 0;
  let textOrdinal = 0;
  for (const entry of content as WireAssistantContent[]) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.type === 'reasoning') {
      const reasoning = entry as WireReasoningContent;
      const ordinal = reasoningOrdinal++;
      if (!reasoning.text?.trim()) continue;
      const part: ReasoningPart = {
        kind: 'reasoning',
        label: reasoningLabel(reasoning),
        body: splitReasoningBody(reasoning.text),
        wireKey: `${wire.id}:r:${ordinal}`,
      };
      appendPart(message.parts, part);
    } else if (entry.type === 'text') {
      const text = entry as WireTextContent;
      const ordinal = textOrdinal++;
      if (!text.text || text.text.trim().length === 0) continue;
      const part: TextPartInternal = {
        kind: 'text',
        text: text.text,
        wireKey: `${wire.id}:t:${ordinal}`,
      };
      appendPart(message.parts, part);
    } else if (entry.type === 'tool') {
      const tool = entry as WireToolContent;
      const lowered = (tool.name || '').toLowerCase();
      if (lowered === 'todowrite') {
        const input = toolInput(tool.state ?? { status: 'completed' });
        const todos = parseTodos(input.todos);
        if (todos) todoState.tasks = todos;
        continue;
      }
      const mapped = mapToolContent(tool, directory);
      if (mapped.item) {
        appendPart(message.parts, { kind: 'tools', items: [mapped.item] });
      }
      for (const file of mapped.changes) {
        turnChanges.set(file.path, file);
      }
    }
  }
  if (wire.error?.message) {
    draft.error = wire.error.message;
  }
  if (typeof wire.time?.created === 'number') {
    draft.startedAt =
      draft.startedAt === undefined
        ? wire.time.created
        : Math.min(draft.startedAt, wire.time.created);
  }
  if (typeof wire.time?.completed === 'number') {
    draft.lastCompletedAt = Math.max(draft.lastCompletedAt ?? 0, wire.time.completed);
  }
}

function finalizeDraft(
  draft: AssistantDraft,
  labels: TranscriptLabels | undefined,
  idleAt?: number,
) {
  markFinalText(draft.message.parts);
  if (draft.startedAt !== undefined) {
    const end = idleAt ?? draft.lastCompletedAt;
    if (end !== undefined && end >= draft.startedAt) {
      draft.message.duration = formatSeconds(end - draft.startedAt);
    }
  }
  const footerBits = buildFooter(
    draft.model,
    draft.agent,
    draft.message.duration,
    labels,
  );
  if (draft.error) {
    draft.message.footer = [footerBits, `Failed · ${draft.error}`]
      .filter(Boolean)
      .join(' · ');
  } else if (draft.interrupted) {
    draft.message.footer = [footerBits, 'Interrupted'].filter(Boolean).join(' · ');
  } else {
    draft.message.footer = footerBits || undefined;
  }
  draft.message.startedAt = draft.startedAt;
}

export function mapTranscript(
  wireMessages: WireMessage[],
  directory?: string,
  labels?: TranscriptLabels,
): {
  messages: Message[];
  plan: PlanFixture;
  lastModel?: WireModelRef;
  lastAgent?: string;
} {
  const messages: Message[] = [];
  let draft: AssistantDraft | null = null;
  let assistantOpen = false;
  const todoState = { tasks: [] as PlanTask[] };
  let lastModel: WireModelRef | undefined;
  let lastAgent: string | undefined;
  let pendingTurnChanges = new Map<string, ChangedFile>();

  const closeDraft = (idleAt?: number) => {
    if (!draft) return;
    if (pendingTurnChanges.size > 0) {
      draft.message.changes = { files: Array.from(pendingTurnChanges.values()) };
    }
    finalizeDraft(draft, labels, idleAt);
    if (draft.model) lastModel = draft.model;
    if (draft.agent) lastAgent = draft.agent;
  };

  for (const wire of wireMessages) {
    if (!wire || typeof wire !== 'object') continue;
    if (wire.type === 'user') {
      if (draft && assistantOpen) closeDraft();
      draft = null;
      assistantOpen = false;
      const user = wire as WireUserMessage;
      messages.push({
        id: user.id,
        role: 'user',
        time: user.time?.created
          ? new Date(user.time.created).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })
          : undefined,
        text: user.text ?? '',
      });
      continue;
    }
    if (wire.type === 'assistant') {
      const assistant = wire as WireAssistantMessage;
      if (!draft || !assistantOpen) {
        const message: AssistantMessage = {
          id: assistant.id,
          role: 'assistant',
          meta: assistant.model?.id ?? assistant.agent ?? 'Assistant',
          time: assistant.time?.created
            ? new Date(assistant.time.created).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })
            : undefined,
          parts: [],
          wireIds: [],
        };
        draft = { message };
        pendingTurnChanges = new Map();
        assistantOpen = true;
        messages.push(message);
      }
      appendAssistantContent(draft, assistant, directory, pendingTurnChanges, todoState);
      continue;
    }
    if (wire.type === 'idle') {
      const idle = wire as { type: 'idle'; time?: { created?: number }; outcome?: string; error?: { message?: string } };
      if (draft) {
        if (idle.outcome === 'interrupted') {
          draft.interrupted = true;
        } else if (idle.error?.message) {
          draft.error = idle.error.message;
        } else if (idle.outcome === 'failed') {
          draft.error = 'Session run failed';
        }
        closeDraft(idle.time?.created);
      }
      draft = null;
      assistantOpen = false;
      continue;
    }
    if (wire.type === 'shell') {
      const shell = wire as WireShellMessage;
      if (draft && assistantOpen) closeDraft();
      draft = null;
      assistantOpen = false;
      const ok = shell.status === 'exited' && (shell.exit === undefined || shell.exit === 0);
      const status = shell.status === 'running' ? 'running' : ok ? 'completed' : 'error';
      const output = shell.output?.output ?? '';
      const parts: AssistantPart[] = [
        {
          kind: 'tools',
          items: [
            {
              kind: 'run',
              verb: 'Run',
              target: shell.command,
              meta: shell.exit !== undefined ? `exit ${shell.exit}` : shell.status,
              ok,
              callId: shell.shellID,
              status,
            },
          ],
        },
      ];
      if (output.trim()) parts.push({ kind: 'text', text: output.trim() });
      const message: AssistantMessage = {
        id: shell.id,
        role: 'assistant',
        meta: 'Shell',
        time: shell.time?.created
          ? new Date(shell.time.created).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })
          : undefined,
        parts,
        footer: `Shell · ${shell.status}${shell.exit !== undefined ? ` · exit ${shell.exit}` : ''}`,
      };
      messages.push(message);
      continue;
    }
    if (wire.type === 'model-switched') {
      const object = wire as unknown as { model?: WireModelRef };
      if (object.model) lastModel = object.model;
      continue;
    }
    if (wire.type === 'agent-switched') {
      const object = wire as unknown as { agent?: string };
      if (object.agent) lastAgent = object.agent;
      continue;
    }
  }
  if (draft && assistantOpen) {
    closeDraft();
  }
  const plan: PlanFixture = {
    ...emptyPlan(),
    tasks: todoState.tasks,
    goalStatus: todoState.tasks.length
      ? `${todoState.tasks.filter((task) => task.done).length} of ${todoState.tasks.length}`
      : '',
  };
  return { messages, plan, lastModel, lastAgent };
}

/* ------------------------------------------------------------------ */
/* Forms and permissions                                               */
/* ------------------------------------------------------------------ */

function isFieldVisible(field: WireFormField): boolean {
  return !field.hidden && field.type !== 'external';
}

function questionFromField(form: WireForm, field: WireFormField): QuestionPart {
  const options: QuestionPart['options'] = (field.options ?? []).map((option) => ({
    id: option.value,
    label: option.label,
    hint: option.description,
  }));
  let allowCustom = Boolean(field.custom);
  let customPlaceholder = field.placeholder;
  if (field.type === 'boolean') {
    options.splice(
      0,
      options.length,
      { id: 'true', label: 'Yes' },
      { id: 'false', label: 'No' },
    );
    allowCustom = false;
  } else if (field.type === 'string' && options.length === 0) {
    allowCustom = true;
    customPlaceholder = field.placeholder || 'Type an answer…';
  } else if (field.type === 'number' || field.type === 'integer') {
    allowCustom = true;
    customPlaceholder = field.placeholder || 'Enter a number…';
  } else if (field.type === 'multiselect') {
    // The compact card supports one choice per submit; keep custom text for an
    // explicit additional value. The server validates the answer.
    allowCustom = Boolean(field.custom);
  }
  const hasFormTitle = Boolean(form.title.trim());
  const fieldTitle = field.title?.trim();
  const title =
    fieldTitle && form.fields.filter(isFieldVisible).length > 1
      ? `${form.title} · ${fieldTitle}`
      : fieldTitle || form.title || field.key;
  const description =
    field.description ||
    (hasFormTitle && fieldTitle && form.title !== fieldTitle ? form.title : undefined);
  return {
    kind: 'question',
    id: `form-${form.id}-${field.key}`,
    title,
    description,
    options,
    allowCustom,
    customPlaceholder,
    submitLabel: 'Continue',
    source: 'form',
    formId: form.id,
    fieldKey: field.key,
  };
}

export function questionsFromForm(form: WireForm): QuestionPart[] {
  const fields = form.fields.filter(isFieldVisible);
  if (fields.length === 0) return [];
  // One compact card per visible field. Hidden and conditional fields are
  // resolved by the server from the supplied answers.
  return fields.map((field) => questionFromField(form, field));
}

function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

export function questionFromPermission(permission: WirePermission): QuestionPart {
  const resources = permission.resources ?? [];
  const action = permission.action || 'action';
  const resourceText = resources.length > 0 ? resources.join(', ') : '';
  const title =
    permission.message?.trim() ||
    `${capitalize(action)} ${resourceText || 'request'}`;
  const options = [
    { id: 'once', label: 'Allow once', hint: resourceText || undefined },
    { id: 'always', label: 'Always allow', hint: 'Remember for this session' },
    { id: 'reject', label: 'Deny', hint: 'Reject this request' },
  ];
  return {
    kind: 'question',
    id: `perm-${permission.id}`,
    title,
    description:
      permission.message && resourceText
        ? resourceText
        : `OpenCode asks permission to ${action}.`,
    options,
    allowCustom: true,
    customPlaceholder: 'Or write a deny reason…',
    submitLabel: 'Reply',
    source: 'permission',
    permissionId: permission.id,
    permissionAction: action,
    permissionResources: resources,
  };
}

export function formAnswerFromQuestion(
  part: QuestionPart,
  answer: QuestionAnswer,
): Record<string, unknown> {
  const key = part.fieldKey ?? 'answer';
  if (part.source === 'form') {
    if (answer.custom) return { [key]: answer.label };
    const optionId = answer.optionId ?? answer.label;
    if (optionId === 'true') return { [key]: true };
    if (optionId === 'false') return { [key]: false };
    return { [key]: optionId };
  }
  return { [key]: answer.label };
}

export function permissionReplyFromQuestion(
  _part: QuestionPart,
  answer: QuestionAnswer,
): { decision: 'once' | 'always' | 'reject'; message?: string } {
  if (answer.custom) return { decision: 'reject', message: answer.label };
  const decision =
    answer.optionId === 'always' || answer.optionId === 'reject'
      ? answer.optionId
      : 'once';
  return { decision };
}

/* ------------------------------------------------------------------ */
/* Catalog helpers                                                     */
/* ------------------------------------------------------------------ */

export function mapMcpServers(catalog: LiveCatalog): McpServerConfig[] {
  return (catalog.mcp ?? []).map((server) => ({
    id: server.id,
    name: server.title || server.name,
    type: server.type === 'local' ? 'local' : 'remote',
    command: server.command,
    url: server.url,
    enabled: server.enabled,
    title: server.title,
    status: server.status,
    statusError: server.statusError,
    integrationID: server.integrationID,
  }));
}

export function sessionTitle(info: Pick<WireSessionInfo, 'title' | 'id'>): string {
  const title = info.title?.trim();
  return title && title.length > 0 ? title : 'Untitled session';
}

export function relativeUpdatedLabel(epochMs: number, now = Date.now()): string {
  const diff = Math.max(0, now - epochMs);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(epochMs).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function makeLiveSession(
  info: WireSessionInfo,
  opts: {
    projectId?: string;
    branch: string;
    running?: boolean;
    modelId?: string;
    agentId?: string;
    effort?: Effort;
  },
): DemoSession {
  const archived = Boolean(info.time?.archived);
  const model = info.model;
  return {
    id: info.id,
    title: sessionTitle(info),
    branch: opts.branch,
    agentId: info.agent ?? opts.agentId ?? 'build',
    modelId: opts.modelId ?? (model ? `${model.providerID}/${model.id}` : ''),
    effort: opts.effort,
    status: opts.running ? 'active' : 'ready',
    updatedLabel: relativeUpdatedLabel(info.time?.updated ?? info.time?.created ?? Date.now()),
    finished: archived,
    projectId: opts.projectId,
    messages: [],
    plan: emptyPlan(),
    changes: EMPTY_CHANGES,
    context: emptyContext(),
    usage: emptyUsage(),
    live: {
      directory: info.location?.directory ?? '',
      projectID: info.projectID,
      archived,
      transcriptLoaded: false,
      outcome: info.outcome,
      busyAt: info.time?.busy,
      updatedAt: info.time?.updated,
      cost: info.cost,
      tokens: info.tokens
        ? {
            input: info.tokens.input,
            output: info.tokens.output,
            reasoning: info.tokens.reasoning,
            cacheRead: info.tokens.cache.read,
            cacheWrite: info.tokens.cache.write,
          }
        : undefined,
    },
  };
}

export function emptyLiveSession(
  id: string,
  opts: { projectId?: string; branch?: string; directory?: string; agentId?: string; modelId?: string; effort?: Effort },
): DemoSession {
  return {
    id,
    title: 'New session',
    branch: opts.branch ?? 'main',
    agentId: opts.agentId ?? 'build',
    modelId: opts.modelId ?? '',
    effort: opts.effort,
    status: 'new',
    updatedLabel: 'now',
    isNew: true,
    projectId: opts.projectId,
    messages: [],
    plan: emptyPlan(),
    changes: EMPTY_CHANGES,
    context: emptyContext(),
    usage: emptyUsage(),
    live: {
      directory: opts.directory ?? '',
      transcriptLoaded: true,
    },
  };
}

export type { WireModelRef };
