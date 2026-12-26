import type {
  AssistantMessage,
  AssistantPart,
  DemoSession,
  Message,
  QuestionAnswer,
  QuestionPart,
  ReasoningPart,
  TextPart,
  ToolItem,
  UserMessage,
} from '../../types';
import {
  effortLabelForVariant,
  mapToolContent,
  questionFromPermission,
  questionsFromForm,
  type TranscriptLabels,
} from './mapping';
import type {
  WireEvent,
  WireForm,
  WireModelRef,
  WirePermission,
  WireToolContent,
} from './wire';

export interface EventContext {
  toolNames: Map<string, string>;
  toolInputs: Map<string, { name: string; input: Record<string, unknown> }>;
  inbox: Map<string, { text: string; delivery: 'steer' | 'queue' }>;
  reasoningStarts: Map<string, number>;
  labels?: TranscriptLabels;
  now: () => number;
}

export function createEventContext(): EventContext {
  return {
    toolNames: new Map(),
    toolInputs: new Map(),
    inbox: new Map(),
    reasoningStarts: new Map(),
    now: () => Date.now(),
  };
}

export interface SessionEffects {
  refreshDetails?: boolean;
  refreshDiff?: boolean;
  refreshUsage?: boolean;
  refreshCatalog?: boolean;
  refreshMcp?: boolean;
  refreshList?: boolean;
  notify?: { text: string; tone?: 'neutral' | 'success' | 'warning' }[];
}

function emptyEffects(): SessionEffects {
  return {};
}

export function mergeEffects(
  target: SessionEffects,
  extra?: SessionEffects,
): SessionEffects {
  if (!extra) return target;
  if (extra.refreshDetails) target.refreshDetails = true;
  if (extra.refreshDiff) target.refreshDiff = true;
  if (extra.refreshUsage) target.refreshUsage = true;
  if (extra.refreshCatalog) target.refreshCatalog = true;
  if (extra.refreshMcp) target.refreshMcp = true;
  if (extra.refreshList) target.refreshList = true;
  if (extra.notify) target.notify = [...(target.notify ?? []), ...extra.notify];
  return target;
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function clip(value: string, max = 74): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatDuration(ms: number): string {
  return `${Math.max(1, Math.round(ms / 1000))}s`;
}

function nowClock(now: number): string {
  return new Date(now).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function modelRef(value: unknown): WireModelRef | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const object = value as Record<string, unknown>;
  const id = stringValue(object.id);
  const providerID = stringValue(object.providerID);
  if (!id || !providerID) return undefined;
  const variant = stringValue(object.variant) || undefined;
  return variant ? { id, providerID, variant } : { id, providerID };
}

function findAssistantIndex(
  messages: Message[],
  wireMessageID?: string,
  opts: { create?: boolean; idForNew?: string; meta?: string; startedAt?: number; now?: number } = {},
): number {
  if (wireMessageID) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role !== 'assistant') continue;
      if (message.id === wireMessageID || message.wireIds?.includes(wireMessageID)) {
        return index;
      }
    }
  }
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (last && last.role === 'assistant' && last.running) return lastIndex;
  if (opts.create === false) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'assistant') return index;
    }
    return -1;
  }
  const now = opts.now ?? Date.now();
  const created: AssistantMessage = {
    id: wireMessageID || opts.idForNew || `turn-${now}`,
    role: 'assistant',
    meta: opts.meta ?? 'Assistant',
    time: nowClock(now),
    parts: [],
    running: true,
    startedAt: opts.startedAt ?? now,
    activity: 'Thinking',
    activityDetail: '',
    wireIds: wireMessageID ? [wireMessageID] : [],
  };
  messages.push(created);
  return messages.length - 1;
}

function ensureRunningAssistant(
  session: DemoSession,
  assistantMessageID: string | undefined,
  opts: {
    meta?: string;
    startedAt?: number;
    now: number;
    create?: boolean;
  },
): { session: DemoSession; index: number } {
  const messages = [...session.messages];
  let index = findAssistantIndex(messages, assistantMessageID, {
    create: opts.create !== false,
    idForNew: assistantMessageID,
    meta: opts.meta,
    startedAt: opts.startedAt,
    now: opts.now,
  });
  if (index < 0) {
    return { session, index };
  }
  const existing = messages[index];
  if (existing.role !== 'assistant') {
    return { session, index };
  }
  const wireIds = [...(existing.wireIds ?? [])];
  if (assistantMessageID && !wireIds.includes(assistantMessageID)) {
    wireIds.push(assistantMessageID);
  }
  const startedAt =
    typeof opts.startedAt === 'number'
      ? existing.startedAt !== undefined
        ? Math.min(existing.startedAt, opts.startedAt)
        : opts.startedAt
      : existing.startedAt;
  const next: AssistantMessage = {
    ...existing,
    running: true,
    activity: existing.activity ?? 'Thinking',
    ...(wireIds.length > 0 ? { wireIds } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(opts.meta && existing.meta === 'Assistant' ? { meta: opts.meta } : {}),
  };
  messages[index] = next;
  return {
    session: { ...session, messages, status: 'active', updatedLabel: 'now' },
    index,
  };
}

function updateAssistant(
  session: DemoSession,
  index: number,
  update: (message: AssistantMessage) => AssistantMessage,
): DemoSession {
  const messages = [...session.messages];
  const current = messages[index];
  if (!current || current.role !== 'assistant') return session;
  messages[index] = update(current);
  return { ...session, messages };
}

function cloneParts(parts: AssistantPart[]): AssistantPart[] {
  return parts.map((part) => {
    if (part.kind === 'tools') return { ...part, items: [...part.items] };
    if (part.kind === 'reasoning') return { ...part, body: [...part.body] };
    return { ...part };
  });
}

function appendReasoningDelta(part: ReasoningPart, delta: string) {
  const existing = part.body.join('\n');
  const combined = existing + delta;
  part.body = combined.split('\n');
}

function reasoningExcerpt(part: ReasoningPart): string {
  const text = part.body.join(' ').replace(/\s+/g, ' ').trim();
  return clip(text, 54);
}

function appendPart(parts: AssistantPart[], part: AssistantPart) {
  if (part.kind === 'tools') {
    const last = parts[parts.length - 1];
    if (last && last.kind === 'tools') {
      parts[parts.length - 1] = { ...last, items: [...last.items, ...part.items] };
      return;
    }
  }
  parts.push(part);
}

function findToolItem(
  message: AssistantMessage,
  callId: string,
): { partIndex: number; itemIndex: number } | null {
  for (let partIndex = message.parts.length - 1; partIndex >= 0; partIndex -= 1) {
    const part = message.parts[partIndex];
    if (part.kind !== 'tools') continue;
    for (let itemIndex = part.items.length - 1; itemIndex >= 0; itemIndex -= 1) {
      const item = part.items[itemIndex];
      if (item.callId === callId) return { partIndex, itemIndex };
    }
  }
  return null;
}

function updateToolItem(
  message: AssistantMessage,
  callId: string,
  updater: (item: ToolItem) => ToolItem,
): AssistantMessage {
  const location = findToolItem(message, callId);
  if (!location) return message;
  const parts = cloneParts(message.parts);
  const part = parts[location.partIndex];
  if (!part || part.kind !== 'tools') return message;
  const items = [...part.items];
  items[location.itemIndex] = updater(items[location.itemIndex]);
  parts[location.partIndex] = { ...part, items };
  return { ...message, parts };
}

function activityForTool(item: ToolItem): { activity: string; detail: string } {
  if (item.kind === 'run') {
    return { activity: 'Waiting for shell', detail: clip(item.target) };
  }
  if (item.kind === 'read') {
    return { activity: 'Working', detail: `Reading ${clip(item.target, 48)}` };
  }
  if (item.kind === 'edit') {
    return { activity: 'Working', detail: `Editing ${clip(item.target, 48)}` };
  }
  if (item.kind === 'search') {
    return { activity: 'Working', detail: `Searching ${clip(item.target, 44)}` };
  }
  return { activity: 'Working', detail: `${item.verb} ${clip(item.target, 44)}`.trim() };
}

function questionAlreadyPresent(messages: Message[], partId: string): boolean {
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    if (message.parts.some((part) => part.kind === 'question' && part.id === partId)) {
      return true;
    }
  }
  return false;
}

function attachQuestionParts(
  session: DemoSession,
  questions: QuestionPart[],
  hintMessageID?: string,
): DemoSession {
  const fresh = questions.filter((question) => !questionAlreadyPresent(session.messages, question.id));
  if (fresh.length === 0) return session;
  const messages = [...session.messages];
  let index = -1;
  if (hintMessageID) {
    index = findAssistantIndex(messages, hintMessageID, { create: false });
  }
  if (index < 0) {
    index = findAssistantIndex(messages, undefined, { create: false });
  }
  if (index < 0) {
    const created: AssistantMessage = {
      id: `question-${fresh[0].id}`,
      role: 'assistant',
      meta: 'OpenCode',
      time: nowClock(Date.now()),
      parts: fresh,
    };
    messages.push(created);
  } else {
    const existing = messages[index];
    if (existing.role === 'assistant') {
      messages[index] = { ...existing, parts: [...existing.parts, ...fresh] };
    }
  }
  return { ...session, messages, status: 'active', updatedLabel: 'now' };
}

function findQuestionPart(
  session: DemoSession,
  predicate: (part: QuestionPart) => boolean,
): { messageIndex: number; partIndex: number } | null {
  for (let messageIndex = session.messages.length - 1; messageIndex >= 0; messageIndex -= 1) {
    const message = session.messages[messageIndex];
    if (message.role !== 'assistant') continue;
    for (let partIndex = message.parts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = message.parts[partIndex];
      if (part.kind === 'question' && predicate(part)) {
        return { messageIndex, partIndex };
      }
    }
  }
  return null;
}

function answerQuestionPart(
  session: DemoSession,
  messageIndex: number,
  partIndex: number,
  answer: QuestionAnswer,
): DemoSession {
  const messages = [...session.messages];
  const message = messages[messageIndex];
  if (!message || message.role !== 'assistant') return session;
  const parts = cloneParts(message.parts);
  const part = parts[partIndex];
  if (!part || part.kind !== 'question') return session;
  parts[partIndex] = { ...part, answer };
  messages[messageIndex] = { ...message, parts };
  return { ...session, messages };
}

/**
 * Apply one OpenCode wire event to a single session's live UI state.
 * Returns the same session object when the event does not touch it.
 */
export function applySessionEvent(
  session: DemoSession,
  event: WireEvent,
  context: EventContext,
): { session: DemoSession; effects: SessionEffects } {
  const effects = emptyEffects();
  const type = event.type;
  const data = (event.data ?? {}) as Record<string, unknown>;
  const now = numberValue(event.created) ?? context.now();
  const sessionID = session.id;

  switch (type) {
    case 'session.execution.started': {
      return {
        session: {
          ...session,
          status: 'active',
          updatedLabel: 'now',
          live: session.live
            ? { ...session.live, outcome: undefined }
            : session.live,
        },
        effects,
      };
    }
    case 'session.step.started': {
      const assistantMessageID = stringValue(data.assistantMessageID);
      const agent = stringValue(data.agent);
      const model = modelRef(data.model);
      const startedAt = numberValue(data.started) ?? now;
      const ensured = ensureRunningAssistant(session, assistantMessageID || undefined, {
        meta: model?.id ?? agent ?? 'Assistant',
        startedAt,
        now,
      });
      if (ensured.index < 0) return { session: ensured.session, effects };
      const next = updateAssistant(ensured.session, ensured.index, (message) => ({
        ...message,
        wireModel: model ?? message.wireModel,
        wireAgent: agent || message.wireAgent,
      }));
      return { session: next, effects };
    }
    case 'session.reasoning.started': {
      const mid = stringValue(data.assistantMessageID);
      const ordinal = numberValue(data.ordinal) ?? 0;
      const ensured = ensureRunningAssistant(session, mid || undefined, { now });
      if (ensured.index < 0) return { session, effects };
      const key = `${mid}:r:${ordinal}`;
      context.reasoningStarts.set(key, now);
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        if (message.parts.some((part) => part.kind === 'reasoning' && part.wireKey === key)) {
          return message;
        }
        const parts = cloneParts(message.parts);
        const part: ReasoningPart = {
          kind: 'reasoning',
          label: 'Thinking',
          body: [],
          wireKey: key,
        };
        appendPart(parts, part);
        return { ...message, parts, activity: 'Thinking', activityDetail: '' };
      });
      return { session: next, effects };
    }
    case 'session.reasoning.delta': {
      const mid = stringValue(data.assistantMessageID);
      const ordinal = numberValue(data.ordinal) ?? 0;
      const delta = stringValue(data.delta);
      if (!delta) return { session, effects };
      const ensured = ensureRunningAssistant(session, mid || undefined, { now });
      if (ensured.index < 0) return { session, effects };
      const key = `${mid}:r:${ordinal}`;
      context.reasoningStarts.set(key, context.reasoningStarts.get(key) ?? now);
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        const parts = cloneParts(message.parts);
        let index = parts.findIndex(
          (part) => part.kind === 'reasoning' && part.wireKey === key,
        );
        if (index < 0) {
          const created: ReasoningPart = {
            kind: 'reasoning',
            label: 'Thinking',
            body: [],
            wireKey: key,
          };
          appendPart(parts, created);
          index = parts.length - 1;
        }
        const part = parts[index];
        if (!part || part.kind !== 'reasoning') return message;
        const updated: ReasoningPart = { ...part, body: [...part.body] };
        appendReasoningDelta(updated, delta);
        parts[index] = updated;
        return {
          ...message,
          parts,
          activity: 'Thinking',
          activityDetail: reasoningExcerpt(updated),
        };
      });
      return { session: next, effects };
    }
    case 'session.reasoning.ended': {
      const mid = stringValue(data.assistantMessageID);
      const ordinal = numberValue(data.ordinal) ?? 0;
      const key = `${mid}:r:${ordinal}`;
      const text = stringValue(data.text);
      const ensured = ensureRunningAssistant(session, mid || undefined, { now, create: false });
      if (ensured.index < 0) return { session, effects };
      const started = context.reasoningStarts.get(key);
      context.reasoningStarts.delete(key);
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        const parts = cloneParts(message.parts);
        const index = parts.findIndex(
          (part) => part.kind === 'reasoning' && part.wireKey === key,
        );
        if (index < 0) {
          if (!text.trim()) return message;
          const seconds = started ? formatDuration(now - started) : undefined;
          appendPart(parts, {
            kind: 'reasoning',
            label: seconds ? `Thought for ${seconds}` : 'Thought',
            body: text.trim().split(/\n+/).filter(Boolean),
            wireKey: key,
          });
          return { ...message, parts };
        }
        const part = parts[index];
        if (!part || part.kind !== 'reasoning') return message;
        const body = text.trim() ? text.trim().split(/\n+/).filter(Boolean) : part.body;
        const seconds = started ? formatDuration(now - started) : undefined;
        parts[index] = {
          ...part,
          body,
          label: seconds ? `Thought for ${seconds}` : 'Thought',
        };
        return { ...message, parts };
      });
      return { session: next, effects };
    }
    case 'session.text.started': {
      const mid = stringValue(data.assistantMessageID);
      const ordinal = numberValue(data.ordinal) ?? 0;
      const key = `${mid}:t:${ordinal}`;
      const ensured = ensureRunningAssistant(session, mid || undefined, { now });
      if (ensured.index < 0) return { session, effects };
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        const parts = cloneParts(message.parts);
        for (const part of parts) {
          if (part.kind === 'text') part.final = false;
        }
        let index = parts.findIndex(
          (part) => part.kind === 'text' && part.wireKey === key,
        );
        if (index < 0) {
          const created: TextPart = {
            kind: 'text',
            text: '',
            final: true,
            wireKey: key,
          };
          parts.push(created);
          index = parts.length - 1;
        } else {
          const [existing] = parts.splice(index, 1);
          index = parts.length;
          parts.push({ ...(existing as TextPart), final: true });
        }
        return { ...message, parts, activity: 'Working', activityDetail: '' };
      });
      return { session: next, effects };
    }
    case 'session.text.delta': {
      const mid = stringValue(data.assistantMessageID);
      const ordinal = numberValue(data.ordinal) ?? 0;
      const delta = stringValue(data.delta);
      if (!delta) return { session, effects };
      const key = `${mid}:t:${ordinal}`;
      const ensured = ensureRunningAssistant(session, mid || undefined, { now });
      if (ensured.index < 0) return { session, effects };
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        const parts = cloneParts(message.parts);
        for (const part of parts) {
          if (part.kind === 'text') part.final = false;
        }
        let index = parts.findIndex(
          (part) => part.kind === 'text' && part.wireKey === key,
        );
        let part: TextPart;
        if (index < 0) {
          part = { kind: 'text', text: delta, final: true, wireKey: key };
          parts.push(part);
        } else {
          const [existing] = parts.splice(index, 1);
          part =
            existing && existing.kind === 'text'
              ? { ...existing, text: existing.text + delta, final: true }
              : { kind: 'text', text: delta, final: true, wireKey: key };
          parts.push(part);
        }
        return { ...message, parts, activity: 'Working', activityDetail: '' };
      });
      return {
        session: { ...next, status: 'active', updatedLabel: 'now' },
        effects,
      };
    }
    case 'session.text.ended': {
      const mid = stringValue(data.assistantMessageID);
      const ordinal = numberValue(data.ordinal) ?? 0;
      const key = `${mid}:t:${ordinal}`;
      const text = stringValue(data.text);
      const ensured = ensureRunningAssistant(session, mid || undefined, { now, create: false });
      if (ensured.index < 0) return { session, effects };
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        const parts = cloneParts(message.parts);
        const index = parts.findIndex(
          (part) => part.kind === 'text' && part.wireKey === key,
        );
        const existing = index >= 0 ? parts[index] : undefined;
        if (existing && existing.kind === 'text') {
          parts[index] = {
            ...existing,
            text: text || existing.text,
            final: true,
          };
        } else if (text) {
          parts.push({ kind: 'text', text, final: true, wireKey: key });
        }
        return { ...message, parts };
      });
      return { session: next, effects };
    }
    case 'session.tool.input.started': {
      const callID = stringValue(data.id);
      const name = stringValue(data.name);
      if (callID && name) context.toolNames.set(`${sessionID}:${callID}`, name);
      return { session, effects };
    }
    case 'session.tool.called': {
      const callID = stringValue(data.id);
      const name =
        stringValue(data.name) || context.toolNames.get(`${sessionID}:${callID}`) || 'tool';
      const rawInput = data.input;
      const input =
        rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
          ? (rawInput as Record<string, unknown>)
          : {};
      if (callID) context.toolInputs.set(`${sessionID}:${callID}`, { name, input });
      const mid = stringValue(data.assistantMessageID) || undefined;
      const ensured = ensureRunningAssistant(session, mid, { now });
      if (ensured.index < 0) return { session, effects };
      const fake: WireToolContent = {
        type: 'tool',
        id: callID,
        name,
        state: { status: 'running', input, metadata: {} },
      };
      const mapped = mapToolContent(fake, session.live?.directory);
      if (!mapped.item) return { session, effects };
      const activity = activityForTool(mapped.item);
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        const parts = cloneParts(message.parts);
        const last = parts[parts.length - 1];
        if (last && last.kind === 'tools') {
          parts[parts.length - 1] = { ...last, items: [...last.items, mapped.item as ToolItem] };
        } else {
          parts.push({ kind: 'tools', items: [mapped.item as ToolItem] });
        }
        return {
          ...message,
          parts,
          activity: activity.activity,
          activityDetail: activity.detail,
        };
      });
      return { session: next, effects };
    }
    case 'session.tool.success': {
      const callID = stringValue(data.id);
      const mid = stringValue(data.assistantMessageID) || undefined;
      const ensured = ensureRunningAssistant(session, mid, { now, create: false });
      if (ensured.index < 0) return { session, effects };
      const stored = context.toolInputs.get(`${sessionID}:${callID}`);
      const name = stored?.name ?? context.toolNames.get(`${sessionID}:${callID}`) ?? 'tool';
      const fake: WireToolContent = {
        type: 'tool',
        id: callID,
        name,
        state: {
          status: 'completed',
          input: stored?.input ?? {},
          content: Array.isArray(data.content)
            ? (data.content as WireToolContent['state']['content'])
            : [],
          metadata:
            data.metadata && typeof data.metadata === 'object'
              ? (data.metadata as Record<string, unknown>)
              : {},
        },
      };
      const mapped = mapToolContent(fake, session.live?.directory);
      const downstream = name === 'edit' || name === 'write' || name === 'create';
      if (downstream) effects.refreshDiff = true;
      const next = updateAssistant(ensured.session, ensured.index, (message) => {
        if (!mapped.item) return message;
        const updated = updateToolItem(message, callID, () => mapped.item as ToolItem);
        return updated;
      });
      return { session: next, effects };
    }
    case 'session.tool.failed': {
      const callID = stringValue(data.id);
      const mid = stringValue(data.assistantMessageID) || undefined;
      const ensured = ensureRunningAssistant(session, mid, { now, create: false });
      if (ensured.index < 0) return { session, effects };
      const errorObject = data.error as Record<string, unknown> | undefined;
      const errorMessage =
        stringValue(errorObject?.message) || stringValue(data.error) || 'Tool failed';
      const next = updateAssistant(ensured.session, ensured.index, (message) =>
        updateToolItem(message, callID, (item) => {
          if (item.kind === 'run') {
            return { ...item, ok: false, status: 'error', meta: clip(errorMessage, 60) };
          }
          if (item.kind === 'tool') {
            return { ...item, ok: false, status: 'error', meta: clip(errorMessage, 60) };
          }
          return { ...item, status: 'error', meta: clip(errorMessage, 60) };
        }),
      );
      return { session: next, effects };
    }
    case 'session.retry.scheduled': {
      const ensured = ensureRunningAssistant(session, undefined, { now, create: false });
      if (ensured.index < 0) return { session, effects };
      const attempt = numberValue(data.attempt) ?? 1;
      const errorObject = data.error as Record<string, unknown> | undefined;
      const message = stringValue(errorObject?.message);
      const next = updateAssistant(ensured.session, ensured.index, (assistant) => ({
        ...assistant,
        activity: 'Working',
        activityDetail: `Retry ${attempt}${message ? ` · ${clip(message, 48)}` : ''}`,
      }));
      return { session: next, effects };
    }
    case 'session.execution.succeeded':
    case 'session.execution.failed':
    case 'session.execution.interrupted': {
      const failed = type === 'session.execution.failed';
      const interrupted = type === 'session.execution.interrupted';
      const outcome = failed ? 'failed' : interrupted ? 'interrupted' : 'succeeded';
      const finishedAt = now;
      let next: DemoSession = {
        ...session,
        status: 'ready',
        updatedLabel: 'now',
        live: session.live ? { ...session.live, outcome } : session.live,
      };
      const messages = [...next.messages];
      let changed = false;
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        const message = messages[index];
        if (message.role !== 'assistant' || !message.running) continue;
        const duration =
          message.startedAt !== undefined && finishedAt >= message.startedAt
            ? formatDuration(finishedAt - message.startedAt)
            : message.duration;
        const errorObject = data.error as Record<string, unknown> | undefined;
        const errorMessage = stringValue(errorObject?.message);
        const labels = context.labels;
        const modelName =
          labels?.modelName?.(message.wireModel) ?? message.wireModel?.id ?? message.meta;
        const variant =
          labels?.variantName?.(message.wireModel?.variant) ?? message.wireModel?.variant;
        const agentName = labels?.agentName?.(message.wireAgent) ?? message.wireAgent;
        const footerBits = [
          modelName,
          variant ? variant.toLowerCase() : undefined,
          agentName,
          duration,
        ]
          .filter((bit): bit is string => Boolean(bit && bit.trim().length > 0))
          .join(' · ');
        messages[index] = {
          ...message,
          running: false,
          activity: undefined,
          activityDetail: undefined,
          duration,
          footer: failed
            ? `${footerBits}${errorMessage ? ` · Failed · ${errorMessage}` : ' · Failed'}`
            : interrupted
              ? `${footerBits} · Interrupted`
              : footerBits,
        };
        changed = true;
        break;
      }
      if (changed) next = { ...next, messages };
      effects.refreshDetails = true;
      effects.refreshUsage = true;
      if (failed) {
        const errorObject = data.error as Record<string, unknown> | undefined;
        const message = stringValue(errorObject?.message) || 'Session run failed';
        effects.notify = [{ text: `OpenCode run failed: ${message}`, tone: 'warning' }];
      }
      return { session: next, effects };
    }
    case 'session.inbox.enqueued': {
      const inboxID = stringValue(data.inboxID) || stringValue(data.id);
      const item = (data.item ?? {}) as Record<string, unknown>;
      const kind = stringValue(item.type) || 'user';
      const payload = (item.payload ?? {}) as Record<string, unknown>;
      const delivery = stringValue(item.delivery) === 'queue' ? 'queue' : 'steer';
      if (kind === 'user' && inboxID) {
        const text = stringValue(payload.text);
        context.inbox.set(inboxID, { text, delivery });
        if (delivery === 'queue') {
          const queue = [...(session.queue ?? [])];
          if (!queue.some((entry) => entry.id === inboxID)) {
            queue.push({ id: inboxID, text });
          }
          return {
            session: { ...session, queue, updatedLabel: 'now' },
            effects,
          };
        }
        const exists = session.messages.some(
          (message) => message.role === 'user' && message.id === inboxID,
        );
        if (!exists) {
          const pending = session.status === 'active';
          const user: UserMessage = {
            id: inboxID,
            role: 'user',
            time: nowClock(context.now()),
            text,
            ...(pending ? { pending: true } : {}),
          };
          return {
            session: {
              ...session,
              messages: [...session.messages, user],
              updatedLabel: 'now',
            },
            effects,
          };
        }
      } else if (kind !== 'user') {
        effects.refreshList = true;
      }
      return { session, effects };
    }
    case 'session.inbox.delivered': {
      const inboxID = stringValue(data.inboxID) || stringValue(data.id);
      if (!inboxID) return { session, effects };
      const info = context.inbox.get(inboxID);
      context.inbox.delete(inboxID);
      const queue = (session.queue ?? []).filter((entry) => entry.id !== inboxID);
      const messages = [...session.messages];
      const existingIndex = messages.findIndex(
        (message) => message.role === 'user' && message.id === inboxID,
      );
      if (existingIndex >= 0) {
        const existing = messages[existingIndex];
        if (existing.role === 'user') {
          messages[existingIndex] = { ...existing, pending: false };
        }
      } else if (info?.text) {
        const user: UserMessage = {
          id: inboxID,
          role: 'user',
          time: nowClock(context.now()),
          text: info.text,
        };
        // Place after the previous assistant turn if one exists and is still
        // running/queued; appending at the tail is the correct transcript order.
        messages.push(user);
      }
      return {
        session: {
          ...session,
          queue,
          messages,
          status: 'active',
          updatedLabel: 'now',
        },
        effects,
      };
    }
    case 'session.inbox.cancelled': {
      const inboxID = stringValue(data.inboxID) || stringValue(data.id);
      if (!inboxID) return { session, effects };
      const info = context.inbox.get(inboxID);
      context.inbox.delete(inboxID);
      return {
        session: {
          ...session,
          queue: (session.queue ?? []).filter((entry) => entry.id !== inboxID),
          messages: session.messages.filter(
            (message) => !(message.role === 'user' && message.id === inboxID && info),
          ),
        },
        effects,
      };
    }
    case 'session.inbox.delivery.changed': {
      const inboxID = stringValue(data.inboxID) || stringValue(data.id);
      const delivery = stringValue(data.delivery) === 'queue' ? 'queue' : 'steer';
      if (!inboxID) return { session, effects };
      const info = context.inbox.get(inboxID);
      if (info) context.inbox.set(inboxID, { ...info, delivery });
      if (delivery === 'steer') {
        const queueRow = (session.queue ?? []).find((entry) => entry.id === inboxID);
        const text = queueRow?.text ?? info?.text ?? '';
        const queue = (session.queue ?? []).filter((entry) => entry.id !== inboxID);
        const exists = session.messages.some(
          (message) => message.role === 'user' && message.id === inboxID,
        );
        const messages = exists
          ? session.messages
          : [
              ...session.messages,
              {
                id: inboxID,
                role: 'user' as const,
                time: nowClock(context.now()),
                text,
                pending: true,
              },
            ];
        return {
          session: { ...session, queue, messages, updatedLabel: 'now' },
          effects,
        };
      }
      return { session, effects };
    }
    case 'session.agent.selected': {
      const agent = stringValue(data.agent) || stringValue(data.agentID);
      if (!agent) return { session, effects };
      return { session: { ...session, agentId: agent }, effects };
    }
    case 'session.model.selected': {
      const model = modelRef(data.model);
      if (!model) return { session, effects };
      return {
        session: {
          ...session,
          modelId: `${model.providerID}/${model.id}`,
          effort: model.variant ? effortLabelForVariant(model.variant) : session.effort,
        },
        effects,
      };
    }
    case 'session.renamed': {
      const title = stringValue(data.title);
      if (!title) return { session, effects };
      return { session: { ...session, title, updatedLabel: 'now' }, effects };
    }
    case 'session.archived': {
      return { session: { ...session, finished: true }, effects };
    }
    case 'session.unarchived': {
      return { session: { ...session, finished: false }, effects };
    }
    case 'session.moved': {
      const location = (data.location ?? {}) as Record<string, unknown>;
      const directory = stringValue(location.directory);
      if (!directory || !session.live) return { session, effects };
      effects.refreshDetails = true;
      effects.refreshList = true;
      return { session: { ...session, live: { ...session.live, directory } }, effects };
    }
    case 'session.usage.updated': {
      const tokens = (data.tokens ?? {}) as Record<string, unknown>;
      const cache = (tokens.cache ?? {}) as Record<string, unknown>;
      effects.refreshUsage = true;
      if (!session.live) return { session, effects };
      return {
        session: {
          ...session,
          live: {
            ...session.live,
            cost: numberValue(data.cost) ?? session.live.cost,
            tokens: {
              input: numberValue(tokens.input) ?? 0,
              output: numberValue(tokens.output) ?? 0,
              reasoning: numberValue(tokens.reasoning) ?? 0,
              cacheRead: numberValue(cache.read) ?? 0,
              cacheWrite: numberValue(cache.write) ?? 0,
            },
          },
        },
        effects,
      };
    }
    case 'session.shell.ended': {
      effects.refreshDetails = true;
      return { session, effects };
    }
    case 'permission.asked': {
      const permission: WirePermission = {
        id: stringValue(data.id),
        sessionID: stringValue(data.sessionID) || session.id,
        action: stringValue(data.action),
        resources: Array.isArray(data.resources)
          ? data.resources.filter((entry): entry is string => typeof entry === 'string')
          : [],
        save: Array.isArray(data.save)
          ? data.save.filter((entry): entry is string => typeof entry === 'string')
          : undefined,
        message: stringValue(data.message) || undefined,
        metadata:
          data.metadata && typeof data.metadata === 'object'
            ? (data.metadata as Record<string, unknown>)
            : undefined,
        source:
          data.source && typeof data.source === 'object'
            ? (data.source as WirePermission['source'])
            : undefined,
      };
      if (!permission.id) return { session, effects };
      const question = questionFromPermission(permission);
      return {
        session: attachQuestionParts(session, [question], permission.source?.messageID),
        effects,
      };
    }
    case 'permission.replied': {
      const requestID = stringValue(data.requestID) || stringValue(data.id);
      if (!requestID) return { session, effects };
      const location = findQuestionPart(
        session,
        (part) => part.permissionId === requestID,
      );
      if (!location) return { session, effects };
      const part = (session.messages[location.messageIndex] as AssistantMessage).parts[
        location.partIndex
      ];
      if (part && part.kind === 'question' && part.answer) {
        return { session, effects };
      }
      return {
        session: answerQuestionPart(session, location.messageIndex, location.partIndex, {
          label: 'Replied',
          custom: true,
        }),
        effects,
      };
    }
    case 'form.created': {
      const form = data.form as WireForm | undefined;
      if (!form || !form.id) return { session, effects };
      const questions = questionsFromForm(form);
      return { session: attachQuestionParts(session, questions), effects };
    }
    case 'form.replied': {
      const formID = stringValue(data.id) || stringValue(data.formID);
      if (!formID) return { session, effects };
      const answer = data.answer as Record<string, unknown> | undefined;
      let next = session;
      for (;;) {
        const location = findQuestionPart(
          next,
          (part) =>
            part.source === 'form' &&
            part.formId === formID &&
            !part.answer,
        );
        if (!location) break;
        const message = next.messages[location.messageIndex] as AssistantMessage;
        const part = message.parts[location.partIndex];
        if (!part || part.kind !== 'question') break;
        const raw = answer && part.fieldKey ? answer[part.fieldKey] : undefined;
        const rawText = raw === undefined ? '' : String(raw);
        const option = part.options.find((entry) => entry.id === rawText);
        const resolved: QuestionAnswer = {
          ...(option ? { optionId: option.id } : {}),
          label: option?.label ?? rawText ?? part.options[0]?.label ?? 'Answered',
          ...(option ? {} : { custom: true }),
        };
        next = answerQuestionPart(next, location.messageIndex, location.partIndex, resolved);
      }
      return { session: next, effects };
    }
    case 'form.cancelled': {
      const formID = stringValue(data.id) || stringValue(data.formID);
      if (!formID) return { session, effects };
      let next = session;
      for (;;) {
        const location = findQuestionPart(
          next,
          (part) => part.source === 'form' && part.formId === formID && !part.answer,
        );
        if (!location) break;
        next = answerQuestionPart(next, location.messageIndex, location.partIndex, {
          label: 'Cancelled',
          custom: true,
        });
      }
      return { session: next, effects };
    }
    default:
      break;
  }

  return { session, effects: mergeEffects(effects) };
}
