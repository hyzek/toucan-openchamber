import { describe, expect, it } from 'vitest';
import { mapLiveStatsDataset, statsRangeBounds } from './stats';
import { emptyLiveSession } from './mapping';
import type { LiveStats } from './wire';

describe('live statistics mapping', () => {
  it('maps OpenCode session stats into the Stats dashboard dataset', () => {
    const now = new Date(2026, 11, 24, 12, 0, 0).getTime();
    const raw: LiveStats = {
      range: { from: now - 86_400_000 * 29, to: now },
      sessions: 10,
      subagents: 2,
      prompts: 30,
      steps: 100,
      tokens: {
        input: 1000,
        output: 400,
        reasoning: 100,
        cache: { read: 500, write: 50 },
      },
      cost: 1.25,
      tools: {
        mode: 'detail',
        usage: [
          { name: 'shell', calls: 12 },
          { name: 'read', calls: 8 },
        ],
      },
      activeDays: 4,
      streak: 3,
      activity: [{ date: '2026-12-24', steps: 40 }],
      models: [
        {
          model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'max' },
          steps: 60,
          tokens: {
            input: 600,
            output: 300,
            reasoning: 80,
            cache: { read: 400, write: 0 },
          },
          cost: 0.5,
        },
        {
          model: { id: 'big-pickle', providerID: 'opencode' },
          steps: 40,
          tokens: {
            input: 400,
            output: 100,
            reasoning: 20,
            cache: { read: 100, write: 50 },
          },
          cost: 0,
        },
      ],
    };
    const project = { id: 'p1', name: 'toucan-desktop', glyph: 'T', branch: 'dev', path: 'C:\\repo' };
    const session = emptyLiveSession('s1', { projectId: 'p1' });
    session.isNew = false;
    session.live = {
      directory: 'C:\\repo',
      updatedAt: new Date(2026, 11, 24, 9, 0, 0).getTime(),
      cost: 0.75,
      tokens: { input: 100, output: 50, reasoning: 10, cacheRead: 20, cacheWrite: 0 },
    };
    const dataset = mapLiveStatsDataset({
      range: '30d',
      raw,
      sessions: [session],
      projects: [project],
      providerNames: new Map([
        ['opencode-go', 'OpenCode Go'],
        ['opencode', 'OpenCode API'],
      ]),
      modelNames: new Map([
        ['opencode-go/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash 1214'],
        ['opencode/big-pickle', 'Big Pickle'],
      ]),
      now,
    });
    expect(dataset.sessions).toBe(10);
    expect(dataset.subagents).toBe(2);
    expect(dataset.prompts).toBe(30);
    expect(dataset.tokensIn).toBe(1000);
    expect(dataset.tokensOut).toBe(500);
    expect(dataset.tokensCacheRead).toBe(500);
    expect(dataset.tokensCacheWrite).toBe(50);
    expect(dataset.tokensTotal).toBe(2050);
    expect(dataset.cost).toBe(1.25);
    expect(dataset.stepsPerSession).toBe(10);
    expect(dataset.reasoningSharePct).toBe(20);
    expect(dataset.activity).toHaveLength(30);
    expect(dataset.activity[dataset.activity.length - 1]).toMatchObject({
      label: 'Dec 24',
      steps: 40,
      tokens: 0,
    });
    expect(dataset.history[dataset.history.length - 1].cost).toBe(0.75);
    expect(dataset.historyLegends.provider.map((item) => item.label)).toEqual([
      'OpenCode Go',
      'OpenCode API',
    ]);
    expect(dataset.historyLegends.project[0]).toMatchObject({ label: 'toucan-desktop', cost: 0.75 });
    expect(dataset.models[0]).toMatchObject({
      name: 'DeepSeek V4.1 Flash 1214',
      provider: 'OpenCode Go',
      variant: 'max',
      tokens: 1380,
      cost: 0.5,
    });
    expect(dataset.models[1]).toMatchObject({
      name: 'Big Pickle',
      provider: 'OpenCode API',
      variant: 'default',
    });
    expect(dataset.tools).toEqual([
      { name: 'shell', calls: 12 },
      { name: 'read', calls: 8 },
    ]);
  });

  it('computes bounds for each range', () => {
    const now = new Date(2026, 11, 24, 12, 0, 0).getTime();
    const today = statsRangeBounds('today', now);
    const week = statsRangeBounds('7d', now);
    const month = statsRangeBounds('30d', now);
    const quarter = statsRangeBounds('90d', now);
    expect(new Date(today.from).getHours()).toBe(0);
    expect(Math.round((week.to - week.from) / 86_400_000)).toBe(7);
    expect(Math.round((month.to - month.from) / 86_400_000)).toBe(30);
    expect(Math.round((quarter.to - quarter.from) / 86_400_000)).toBe(90);
  });
});
