import { describe, expect, it } from 'vitest';
import {
  effortLabelForVariant,
  formAnswerFromQuestion,
  mapAgents,
  mapContextUsage,
  mapDiffEntries,
  mapModels,
  mapTranscript,
  mapUsageLimits,
  modelRefFor,
  parseUnifiedPatch,
  permissionReplyFromQuestion,
  questionsFromForm,
  questionFromPermission,
} from './mapping';
import type { LiveCatalog, WireMessage } from './wire';
import type { AssistantMessage, QuestionPart } from '../../types';

const catalog: LiveCatalog = {
  providers: [{ id: 'opencode-go', name: 'OpenCode Go' }, { id: 'opencode', name: 'OpenCode API' }],
  defaultModel: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'max' },
  models: [
    {
      id: 'deepseek-v4.1-flash',
      modelID: 'deepseek-v4.1-flash',
      providerID: 'opencode-go',
      name: 'DeepSeek V4.1 Flash 1214',
      status: 'active',
      enabled: true,
      variants: [{ id: 'low' }, { id: 'high' }, { id: 'max' }],
      defaultVariant: null,
      capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
      limit: { context: 1000000, output: 384000 },
      reasoning: true,
    },
    {
      id: 'big-pickle',
      modelID: 'big-pickle',
      providerID: 'opencode',
      name: 'Big Pickle',
      status: 'active',
      enabled: true,
      variants: [],
      defaultVariant: null,
      capabilities: { tools: true, input: ['text'], output: ['text'] },
      limit: { context: 200000, output: 32000 },
      reasoning: false,
    },
    {
      id: 'gpt-6-luna',
      modelID: 'gpt-6-luna',
      providerID: 'openai',
      name: 'GPT-6 Luna',
      status: 'active',
      enabled: true,
      variants: [{ id: 'none' }, { id: 'minimal' }, { id: 'low' }, { id: 'medium' }, { id: 'high' }, { id: 'xhigh' }, { id: 'max' }],
      defaultVariant: 'high',
      capabilities: { tools: true, input: ['text', 'image', 'pdf'], output: ['text'] },
      limit: { context: 400000, output: 128000 },
      reasoning: true,
    },
  ],
  agents: [
    { id: 'build', name: 'Build', mode: 'primary', hidden: false, description: 'Default' },
    { id: 'explore', name: 'Explore', mode: 'subagent', hidden: false },
    { id: 'plan', name: 'Plan', mode: 'primary', hidden: false, description: 'Read only' },
    { id: 'title', name: 'Title', mode: 'primary', hidden: true },
  ],
  commands: [],
  skills: [],
  mcp: [],
  usageLimits: null,
};

describe('live OpenCode mapping', () => {
  it('maps real models, variants, providers and capabilities', () => {
    expect(effortLabelForVariant('xhigh')).toBe('Extra High');
    expect(effortLabelForVariant('none')).toBe('None');
    const models = mapModels(catalog);
    expect(models).toHaveLength(3);
    const flash = models.find((model) => model.id === 'opencode-go/deepseek-v4.1-flash')!;
    expect(flash.provider).toBe('OpenCode Go');
    expect(flash.efforts).toEqual(['Low', 'High', 'Max']);
    expect(flash.variant).toBe('Max');
    expect(flash.capabilities).toMatchObject({ image: true, pdf: false, reasoning: true, tools: true });
    expect(flash.context).toBe('1,000,000');
    expect(modelRefFor(flash, 'Low')).toEqual({
      id: 'deepseek-v4.1-flash',
      providerID: 'opencode-go',
      variant: 'low',
    });

    const pickle = models.find((model) => model.id === 'opencode/big-pickle')!;
    expect(pickle.efforts).toEqual(['Default']);
    expect(pickle.variant).toBe('Default');
    expect(modelRefFor(pickle, 'Default')).toEqual({ id: 'big-pickle', providerID: 'opencode' });

    const gpt = models.find((model) => model.id === 'openai/gpt-6-luna')!;
    expect(gpt.variant).toBe('High');
    expect(gpt.efforts).toEqual(['None', 'Minimal', 'Low', 'Medium', 'High', 'Extra High', 'Max']);
    expect(gpt.capabilities.pdf).toBe(true);
  });

  it('keeps only visible primary agents', () => {
    expect(mapAgents(catalog).map((agent) => agent.id)).toEqual(['build', 'plan']);
  });

  it('parses unified patches with line numbers and gaps', () => {
    const patch = [
      'diff --git a/a.txt b/a.txt',
      '--- a/a.txt',
      '+++ b/a.txt',
      '@@ -3,4 +3,5 @@',
      ' context',
      '-old',
      '+new',
      '+added',
      ' tail',
      '@@ -20,2 +21,2 @@',
      ' x',
      '-y',
      '+z',
    ].join('\n');
    const parsed = parseUnifiedPatch(patch);
    expect(parsed.additions).toBe(3);
    expect(parsed.deletions).toBe(2);
    const gap = parsed.lines.find((line) => line.kind === 'gap');
    expect(gap).toMatchObject({ kind: 'gap', count: 2 });
    const added = parsed.lines.find((line) => line.kind === 'add');
    expect(added).toMatchObject({ kind: 'add', newNo: 4, text: 'new' });
    const secondGap = parsed.lines.filter((line) => line.kind === 'gap')[1];
    expect(secondGap).toMatchObject({ kind: 'gap', count: 14 });
    const files = mapDiffEntries([
      { file: 'src/a.ts', patch, additions: 3, deletions: 2, status: 'modified' },
      { file: 'gone.ts', patch: '', additions: 0, deletions: 4, status: 'deleted' },
    ]);
    expect(files.files[0]).toMatchObject({ id: 'src/a.ts', change: 'modified', additions: 3, deletions: 2 });
    expect(files.files[1].change).toBe('deleted');
  });

  it('maps context usage buckets, percentages and cache hit', () => {
    const context = mapContextUsage({
      sessionID: 's1',
      estimatedTotal: 12532,
      window: { measured: 11776, limit: 100000, compactionTrigger: 85000 },
      cache: {
        last: { input: 0, cacheRead: 0, cacheWrite: 0 },
        session: { input: 9344, cacheRead: 2432, cacheWrite: 0 },
      },
      buckets: [
        { id: 'chat', tokens: 5000 },
        { id: 'shell', tokens: 2000 },
        { id: 'cm_catalog', tokens: 10000 },
        { id: 'reasoning', tokens: 1000 },
      ],
    });
    expect(context.usedPct).toBeCloseTo(11.8, 1);
    expect(context.usedLabel).toBe('11.8k');
    expect(context.limitLabel).toBe('100k');
    expect(context.buckets.map((bucket) => [bucket.tone, bucket.tokens])).toEqual([
      ['messages', '5k'],
      ['tools', '2k'],
      ['system', '10k'],
      ['reasoning', '1k'],
    ]);
    expect(context.cacheHitPct).toBe(21);
    expect(context.compaction).toContain('85k');
    expect(context.freePct).toBeLessThan(100);
  });

  it('maps OpenCode Go usage limit windows and reset copy', () => {
    const now = 1_000_000_000;
    const usage = mapUsageLimits(
      {
        workspace: { id: 'org', name: 'Personal' },
        go: {
          rolling: { percent: 11.2, limited: false, resetsAt: now + 90 * 60_000 },
          weekly: { percent: 55, limited: false, resetsAt: now + 3 * 24 * 60 * 60_000 },
          monthly: { percent: 77, limited: false, resetsAt: now + 10 * 24 * 60 * 60_000 },
        },
        budgets: [],
      },
      now,
    );
    expect(usage.plan).toBe('OpenCode Go');
    expect(usage.tier).toBe('Personal');
    expect(usage.windows).toEqual([
      { label: '5-hour', pct: 11.2 },
      { label: 'Weekly', pct: 55 },
      { label: 'Monthly', pct: 77 },
    ]);
    expect(usage.resets).toBe('Resets in 1h 30m');
  });

  it('maps a transcript turn with tools, todowrite plan, changes and timing', () => {
    const patch =
      '@@ -1,2 +1,2 @@\n-old\n+new\n keep';
    const messages: WireMessage[] = [
      {
        id: 'u1',
        type: 'user',
        time: { created: 1000 },
        text: 'Update the file',
      },
      {
        id: 'a1',
        type: 'assistant',
        time: { created: 2000, completed: 4000 },
        agent: 'build',
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'high' },
        content: [
          { type: 'reasoning', text: 'I should edit the file.', time: { created: 2000, completed: 3000 } },
          {
            type: 'tool',
            id: 'call_1',
            name: 'edit',
            state: {
              status: 'completed',
              input: { path: 'C:\\repo\\src\\a.ts', oldString: 'old', newString: 'new' },
              metadata: { files: [{ file: 'src/a.ts', patch }] },
            },
          },
          { type: 'text', text: 'Updated a.ts.' },
          {
            type: 'tool',
            id: 'call_2',
            name: 'todowrite',
            state: {
              status: 'completed',
              input: {
                todos: [
                  { content: 'Read code', status: 'completed' },
                  { content: 'Write change', status: 'in_progress' },
                ],
              },
            },
          },
        ],
      },
      { id: 'idle1', type: 'idle', time: { created: 5000 }, outcome: 'succeeded' },
    ];
    const mapped = mapTranscript(messages, 'C:\\repo', {
      modelName: () => 'DeepSeek V4.1 Flash 1214',
      agentName: () => 'Build',
      variantName: () => 'High',
    });
    expect(mapped.messages).toHaveLength(2);
    const assistant = mapped.messages[1] as AssistantMessage;
    expect(assistant.duration).toBe('3s');
    expect(assistant.footer).toBe('DeepSeek V4.1 Flash 1214 · high · Build · 3s');
    expect(assistant.parts.some((part) => part.kind === 'reasoning' && part.label === 'Thought for 1s')).toBe(true);
    const tools = assistant.parts.find((part) => part.kind === 'tools');
    expect(tools && tools.kind === 'tools' ? tools.items[0] : null).toMatchObject({
      kind: 'edit',
      target: 'src/a.ts',
      additions: 1,
      deletions: 1,
      callId: 'call_1',
      status: 'completed',
    });
    expect(assistant.changes?.files[0]).toMatchObject({ path: 'src/a.ts', additions: 1, deletions: 1 });
    const text = assistant.parts.find((part) => part.kind === 'text');
    expect(text).toMatchObject({ kind: 'text', text: 'Updated a.ts.', final: true });
    expect(mapped.plan.tasks).toEqual([
      { id: 'task-1', title: 'Read code', done: true, current: false },
      { id: 'task-2', title: 'Write change', done: false, current: true },
    ]);
  });

  it('labels an interrupted turn as interrupted rather than failed', () => {
    const mapped = mapTranscript([
      { id: 'u1', type: 'user', time: { created: 1000 }, text: 'Long task' },
      {
        id: 'a1',
        type: 'assistant',
        time: { created: 2000, completed: 3000 },
        agent: 'build',
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'max' },
        content: [{ type: 'reasoning', text: 'Still working' }],
      },
      {
        id: 'idle1',
        type: 'idle',
        time: { created: 4000 },
        outcome: 'interrupted',
        error: { message: 'Step interrupted' },
      },
    ]);
    const assistant = mapped.messages[1] as AssistantMessage;
    expect(assistant.footer).toContain('Interrupted');
    expect(assistant.footer).not.toContain('Failed');
  });

  it('maps forms and permissions onto AskUserCard questions and replies', () => {
    const questions = questionsFromForm({
      id: 'frm_1',
      sessionID: 's1',
      title: 'Pick one',
      fields: [
        {
          key: 'choice',
          type: 'string',
          title: 'Choose an option',
          description: 'Which path?',
          options: [
            { value: 'a', label: 'Option A', description: 'first' },
            { value: 'b', label: 'Option B' },
          ],
          custom: true,
        },
      ],
    });
    expect(questions).toHaveLength(1);
    const question = questions[0];
    expect(question).toMatchObject({
      source: 'form',
      formId: 'frm_1',
      fieldKey: 'choice',
      title: 'Choose an option',
      allowCustom: true,
    });
    expect(question.options).toEqual([
      { id: 'a', label: 'Option A', hint: 'first' },
      { id: 'b', label: 'Option B', hint: undefined },
    ]);
    expect(formAnswerFromQuestion(question, { optionId: 'a', label: 'Option A' })).toEqual({ choice: 'a' });
    expect(formAnswerFromQuestion(question, { label: 'custom', custom: true })).toEqual({ choice: 'custom' });

    const permission = questionFromPermission({
      id: 'per_1',
      sessionID: 's1',
      action: 'edit',
      resources: ['hello.txt'],
      message: 'Allow editing hello.txt?',
    });
    expect(permission.source).toBe('permission');
    expect(permission.permissionId).toBe('per_1');
    expect(permission.options.map((option) => option.id)).toEqual(['once', 'always', 'reject']);
    expect(permissionReplyFromQuestion(permission, { optionId: 'always', label: 'Always allow' })).toEqual({
      decision: 'always',
    });
    expect(permissionReplyFromQuestion(permission, { label: 'no thanks', custom: true })).toEqual({
      decision: 'reject',
      message: 'no thanks',
    });
    const boolQuestion = questionsFromForm({
      id: 'frm_2',
      sessionID: 's1',
      title: 'Enable it?',
      fields: [{ key: 'enabled', type: 'boolean' }],
    })[0] as QuestionPart;
    expect(formAnswerFromQuestion(boolQuestion, { optionId: 'true', label: 'Yes' })).toEqual({ enabled: true });
  });
});
