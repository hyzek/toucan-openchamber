import {
  STATS_RANGES,
  type HistoryGroup,
  type LegendItem,
  type StatsDataset,
  type StatsModel,
  type StatsRange,
} from '../../data/stats';
import type { DemoSession, Project } from '../../types';
import type { LiveStats } from './wire';
import { effortLabelForVariant } from './mapping';

const PALETTE = [
  '#4da3e0',
  '#5bb98b',
  '#d6a044',
  '#d97757',
  '#a596e0',
  '#e27ba6',
  '#64c7d6',
  '#e28f63',
];

export function statsTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function statsRangeBounds(
  range: StatsRange,
  now = Date.now(),
): { from: number; to: number } {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === '7d') start.setDate(start.getDate() - 6);
  if (range === '30d') start.setDate(start.getDate() - 29);
  if (range === '90d') start.setDate(start.getDate() - 89);
  return { from: start.getTime(), to: end.getTime() };
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dayLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

interface Bucket {
  keys: string[];
  label: string;
}

function buildBuckets(range: StatsRange, now: number): Bucket[] {
  const dayMs = 86_400_000;
  const base = new Date(now);
  base.setHours(12, 0, 0, 0);
  if (range === 'today') {
    const date = new Date(base);
    return [{ keys: [dateKey(date)], label: 'Today' }];
  }
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const groupSize = range === '90d' ? 3 : 1;
  const buckets: Bucket[] = [];
  for (let index = 0; index < days; index += groupSize) {
    const keys: string[] = [];
    let endDate = new Date(base.getTime() - (days - 1 - index) * dayMs);
    for (let offset = 0; offset < groupSize; offset += 1) {
      const dayIndex = index + offset;
      if (dayIndex >= days) break;
      const date = new Date(base.getTime() - (days - 1 - dayIndex) * dayMs);
      keys.push(dateKey(date));
      endDate = date;
    }
    buckets.push({ keys, label: dayLabel(endDate) });
  }
  return buckets;
}

function totalTokens(tokens: {
  input: number;
  output: number;
  reasoning: number;
  cache: { read: number; write: number } | { cacheRead: number; cacheWrite: number };
}): number {
  const cacheRead = 'read' in tokens.cache ? tokens.cache.read : tokens.cache.cacheRead;
  const cacheWrite = 'write' in tokens.cache ? tokens.cache.write : tokens.cache.cacheWrite;
  return tokens.input + tokens.output + tokens.reasoning + cacheRead + cacheWrite;
}

export interface LiveStatsInput {
  range: StatsRange;
  raw: LiveStats;
  sessions: DemoSession[];
  projects: Project[];
  providerNames: Map<string, string>;
  modelNames: Map<string, string>;
  now?: number;
}

export function mapLiveStatsDataset(input: LiveStatsInput): StatsDataset {
  const { range, raw, sessions, projects, providerNames, modelNames } = input;
  const now = input.now ?? Date.now();
  const buckets = buildBuckets(range, now);
  const stepsByDate = new Map((raw.activity ?? []).map((point) => [point.date, point.steps]));
  const costByDate = new Map<string, number>();
  for (const session of sessions) {
    if (session.isNew) continue;
    const updated = session.live?.updatedAt ?? session.live?.busyAt;
    if (!updated) continue;
    const key = dateKey(new Date(updated));
    costByDate.set(key, (costByDate.get(key) ?? 0) + (session.live?.cost ?? 0));
  }
  const activity = buckets.map((bucket) => ({
    label: bucket.label,
    steps: bucket.keys.reduce((sum, key) => sum + (stepsByDate.get(key) ?? 0), 0),
    tokens: 0,
  }));
  const history = buckets.map((bucket) => ({
    label: bucket.label,
    cost: Number(
      bucket.keys
        .reduce((sum, key) => sum + (costByDate.get(key) ?? 0), 0)
        .toFixed(4),
    ),
  }));

  const providerTotals = new Map<string, { tokens: number; cost: number }>();
  const modelTotals = new Map<string, { tokens: number; cost: number; label: string }>();
  for (const entry of raw.models ?? []) {
    const tokens = totalTokens(entry.tokens);
    const provider = entry.model.providerID;
    const providerEntry = providerTotals.get(provider) ?? { tokens: 0, cost: 0 };
    providerEntry.tokens += tokens;
    providerEntry.cost += entry.cost;
    providerTotals.set(provider, providerEntry);

    const modelKey = `${entry.model.providerID}/${entry.model.id}`;
    const variant = entry.model.variant
      ? effortLabelForVariant(entry.model.variant).toLowerCase()
      : undefined;
    const baseName = modelNames.get(modelKey) ?? entry.model.id;
    const label = variant ? `${baseName} · ${variant}` : baseName;
    const modelEntry = modelTotals.get(modelKey + (variant ? `:${variant}` : '')) ?? {
      tokens: 0,
      cost: 0,
      label,
    };
    modelEntry.tokens += tokens;
    modelEntry.cost += entry.cost;
    modelTotals.set(modelKey + (variant ? `:${variant}` : ''), modelEntry);
  }

  const toLegend = (
    entries: { label: string; tokens: number; cost: number }[],
  ): LegendItem[] =>
    entries
      .sort((a, b) => b.tokens - a.tokens || b.cost - a.cost)
      .slice(0, 8)
      .map((entry, index) => ({
        label: entry.label,
        tokens: entry.tokens,
        cost: entry.cost,
        color: PALETTE[index % PALETTE.length],
      }));

  const providerLegends = toLegend(
    Array.from(providerTotals.entries()).map(([provider, totals]) => ({
      label: providerNames.get(provider) ?? provider,
      ...totals,
    })),
  );
  const modelLegends = toLegend(
    Array.from(modelTotals.values()).map((entry) => ({
      label: entry.label,
      tokens: entry.tokens,
      cost: entry.cost,
    })),
  );

  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const projectTotals = new Map<string, { tokens: number; cost: number }>();
  for (const session of sessions) {
    if (session.isNew || !session.projectId) continue;
    const tokens = session.live?.tokens
      ? session.live.tokens.input +
        session.live.tokens.output +
        session.live.tokens.reasoning +
        session.live.tokens.cacheRead +
        session.live.tokens.cacheWrite
      : 0;
    const entry = projectTotals.get(session.projectId) ?? { tokens: 0, cost: 0 };
    entry.tokens += tokens;
    entry.cost += session.live?.cost ?? 0;
    projectTotals.set(session.projectId, entry);
  }
  const projectLegends = toLegend(
    Array.from(projectTotals.entries()).map(([projectId, totals]) => ({
      label: projectNames.get(projectId) ?? projectId,
      ...totals,
    })),
  );

  const models: StatsModel[] = (raw.models ?? [])
    .map((entry, index) => {
      const key = `${entry.model.providerID}/${entry.model.id}`;
      const variant = entry.model.variant
        ? effortLabelForVariant(entry.model.variant).toLowerCase()
        : 'default';
      return {
        id: `${key}:${variant}:${index}`,
        name: modelNames.get(key) ?? entry.model.id,
        variant,
        provider: providerNames.get(entry.model.providerID) ?? entry.model.providerID,
        tokens: totalTokens(entry.tokens),
        cost: entry.cost,
        steps: entry.steps,
        color: PALETTE[index % PALETTE.length],
      };
    })
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 12);

  const tokensOut = (raw.tokens?.output ?? 0) + (raw.tokens?.reasoning ?? 0);
  const tokensIn = raw.tokens?.input ?? 0;
  const tokensCacheRead = raw.tokens?.cache?.read ?? 0;
  const tokensCacheWrite = raw.tokens?.cache?.write ?? 0;
  const tokensTotal = tokensIn + tokensOut + tokensCacheRead + tokensCacheWrite;
  const reasoning = raw.tokens?.reasoning ?? 0;
  const rangeMeta = STATS_RANGES.find((entry) => entry.id === range);
  const firstDate = new Date(raw.range?.from ?? now);
  const lastDate = new Date(raw.range?.to ?? now);
  const legs: Record<HistoryGroup, LegendItem[]> = {
    provider: providerLegends,
    model: modelLegends,
    project: projectLegends,
  };

  return {
    range,
    rangeLabel: rangeMeta?.longLabel ?? range,
    sessions: raw.sessions ?? 0,
    subagents: raw.subagents ?? 0,
    prompts: raw.prompts ?? 0,
    tokensIn,
    tokensOut,
    tokensCacheRead,
    tokensCacheWrite,
    tokensTotal,
    cost: raw.cost ?? 0,
    activeDays: raw.activeDays ?? 0,
    longestStreak: raw.streak ?? 0,
    reasoningSharePct:
      tokensOut > 0 ? Math.round((reasoning / tokensOut) * 1000) / 10 : 0,
    stepsPerSession:
      raw.sessions > 0 ? Math.round(((raw.steps ?? 0) / raw.sessions) * 10) / 10 : 0,
    activity,
    activityAxis: [dayLabel(firstDate), dayLabel(lastDate)],
    history,
    historyAxis: [dayLabel(firstDate), dayLabel(lastDate)],
    historyLegends: legs,
    models,
    tools: (raw.tools?.usage ?? []).map((tool) => ({
      name: tool.name,
      calls: tool.calls,
    })),
  };
}
