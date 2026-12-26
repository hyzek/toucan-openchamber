import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGatewayHost,
  defaultModel,
  dispatchGatewayMethod,
  encodeComponent,
  locationQuery,
  sanitizeAgents,
  sanitizeCommands,
  sanitizeConfigMcp,
  sanitizeInbox,
  sanitizeMcp,
  sanitizeModels,
  sanitizeProviders,
  sanitizeSession,
  sanitizeSkills,
  sanitizeUsageLimits,
  statusFromGatewayParts,
  withLocation,
  type GatewayEventFrame,
  type GatewayEventStreamHandlers,
  type GatewayRequestInit,
  type GatewayRuntime,
} from './gateway';

type Handler = (path: string, init?: GatewayRequestInit) => unknown;

function runtimeWith(handler: Handler, extra: Partial<GatewayRuntime> = {}) {
  const calls: { path: string; init?: GatewayRequestInit }[] = [];
  const runtime: GatewayRuntime = {
    requestJson: vi.fn(async (path: string, init?: GatewayRequestInit) => {
      calls.push({ path, init });
      return handler(path, init);
    }),
    platform: 'Win32',
    version: '0.1.0',
    ...extra,
  };
  return { runtime, calls };
}

describe('gateway query helpers', () => {
  it('encodes paths and location queries like the Rust host contract', () => {
    expect(encodeComponent("a b!'()*~")).toBe('a%20b%21%27%28%29%2A~');
    expect(locationQuery('C:\\work\\a b')).toBe(
      'location%5Bdirectory%5D=C%3A%5Cwork%5Ca%20b',
    );
    expect(withLocation('/api/model?types=chat', 'C:\\x')).toBe(
      '/api/model?types=chat&location%5Bdirectory%5D=C%3A%5Cx',
    );
    expect(withLocation('/api/config', null)).toBe('/api/config');
  });
});

describe('gateway sanitizers', () => {
  it('keeps model metadata but strips provider settings and credentials', () => {
    const rawModels = {
      location: { directory: '/work' },
      data: [
        {
          id: 'provider/model',
          modelID: 'model',
          providerID: 'provider',
          name: 'Model',
          status: 'active',
          enabled: true,
          settings: { apiKey: 'sk-secret-model' },
          headers: { Authorization: 'Bearer secret-model' },
          variants: [{ id: 'low', settings: { apiKey: 'secret-variant' } }, { id: 'high' }],
          capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
          limit: { context: 100000, output: 8000 },
          compatibility: { reasoningField: 'reasoning_content' },
          experimental: { defaultVariant: 'high' },
        },
        { id: 'missing-provider' },
      ],
    };
    const models = sanitizeModels(rawModels);
    expect(models).toHaveLength(1);
    expect(models[0]).toEqual({
      id: 'provider/model',
      modelID: 'model',
      providerID: 'provider',
      name: 'Model',
      status: 'active',
      enabled: true,
      variants: [{ id: 'low' }, { id: 'high' }],
      defaultVariant: 'high',
      capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
      limit: { context: 100000, output: 8000 },
      reasoning: true,
    });
    expect(JSON.stringify(models)).not.toContain('secret');
  });

  it('limits providers, agents, commands and skills to display fields', () => {
    const providers = sanitizeProviders({
      data: [
        {
          id: 'openrouter',
          name: 'OpenRouter',
          integrationID: 'openrouter',
          activation: 'enabled',
          settings: { baseURL: 'https://secret.example', apiKey: 'sk-live-secret' },
          headers: { Authorization: 'Bearer provider-secret' },
          env: ['SECRET_ENV'],
        },
      ],
    });
    expect(providers).toEqual([
      {
        id: 'openrouter',
        name: 'OpenRouter',
        integrationID: 'openrouter',
        activation: 'enabled',
      },
    ]);

    const agents = sanitizeAgents({
      data: [
        {
          id: 'build',
          name: 'Build',
          mode: 'primary',
          hidden: false,
          description: 'Default agent',
          model: { id: 'm', providerID: 'p', variant: 'max', apiKey: 'secret-agent-key' },
          request: { headers: { Authorization: 'secret' } },
        },
      ],
    });
    expect(agents).toEqual([
      {
        id: 'build',
        name: 'Build',
        mode: 'primary',
        hidden: false,
        description: 'Default agent',
        model: { id: 'm', providerID: 'p', variant: 'max' },
      },
    ]);

    expect(
      sanitizeCommands({
        data: [{ name: 'review', description: 'review code', template: 'secret template' }],
      }),
    ).toEqual([{ name: 'review', description: 'review code' }]);

    expect(
      sanitizeSkills({
        data: [
          { id: 's', name: 'Skill', description: 'desc', autoinvoke: true, content: 'secret skill body' },
        ],
      }),
    ).toEqual([{ id: 's', name: 'Skill', description: 'desc', autoinvoke: true }]);

    expect(
      JSON.stringify({ providers, agents }),
    ).not.toContain('secret');
  });

  it('extracts only MCP definitions, never env, headers or OAuth secrets', () => {
    const config = [
      {
        path: 'C:\\config.json',
        info: {
          mcp: {
            servers: {
              local: {
                type: 'local',
                command: ['npx', '-y', 'server'],
                environment: { TOKEN: 'secret-env-token' },
                disabled: true,
              },
              remote: {
                type: 'remote',
                url: 'https://mcp.example/sse',
                headers: { Authorization: 'Bearer secret-mcp-token' },
              },
            },
          },
        },
      },
    ];
    const configMcp = sanitizeConfigMcp(config);
    expect(configMcp).toEqual({
      local: { type: 'local', disabled: true, command: ['npx', '-y', 'server'] },
      remote: { type: 'remote', url: 'https://mcp.example/sse' },
    });
    const status = {
      data: [
        { name: 'local', status: { status: 'failed', error: 'boom' }, title: 'Local MCP' },
        { name: 'extra', status: { status: 'connected' }, integrationID: 'mcp_1', headers: { x: 'secret' } },
      ],
    };
    const mcp = sanitizeMcp(status, config);
    expect(mcp).toEqual([
      {
        id: 'local',
        name: 'local',
        title: 'Local MCP',
        type: 'local',
        enabled: true,
        status: 'failed',
        statusError: 'boom',
        command: ['npx', '-y', 'server'],
      },
      {
        id: 'extra',
        name: 'extra',
        title: 'extra',
        type: 'remote',
        enabled: true,
        status: 'connected',
        integrationID: 'mcp_1',
      },
      {
        id: 'remote',
        name: 'remote',
        title: 'remote',
        type: 'remote',
        enabled: true,
        status: 'pending',
        url: 'https://mcp.example/sse',
      },
    ]);
    expect(JSON.stringify(mcp)).not.toContain('secret');
  });

  it('sanitizes sessions, inbox rows, usage limits and the default model', () => {
    expect(
      sanitizeSession({
        id: 'ses_1',
        title: 'Hello',
        metadata: { secret: 'hidden' },
        model: { id: 'm', providerID: 'p', variant: 'high', apiKey: 'secret' },
        fork: { sessionID: 'ses_0', extra: 'hidden' },
      }),
    ).toEqual({
      id: 'ses_1',
      title: 'Hello',
      model: { id: 'm', providerID: 'p', variant: 'high' },
      fork: { sessionID: 'ses_0' },
    });

    expect(
      sanitizeInbox({
        data: [
          {
            id: 'in_1',
            sessionID: 'ses_1',
            type: 'user',
            delivery: 'queue',
            payload: { text: 'queued', secret: 'hidden' },
            time: { created: 1 },
          },
          { id: 'in_2', sessionID: 'ses_1', type: 'synthetic', payload: { text: 'hidden' } },
          { id: 'missing-session' },
        ],
      }),
    ).toEqual([
      {
        id: 'in_1',
        sessionID: 'ses_1',
        type: 'user',
        delivery: 'queue',
        time: { created: 1 },
        text: 'queued',
      },
      {
        id: 'in_2',
        sessionID: 'ses_1',
        type: 'synthetic',
        delivery: 'steer',
        time: null,
        text: '',
      },
    ]);

    expect(
      sanitizeUsageLimits({
        data: {
          account: { secret: 'hidden' },
          workspace: { id: 'ws', name: 'Personal', usageURL: 'https://x', token: 'hidden' },
          go: {
            rolling: { percent: 5, limited: false, resetsAt: 10, extra: 'hidden' },
            weekly: { percent: 50, limited: false, resetsAt: 20 },
            monthly: null,
          },
          budgets: [
            {
              id: 'b',
              limit: 10,
              spent: 2,
              models: [{ providerID: 'p', modelID: 'm', name: 'M', spent: 2, secret: 'hidden' }],
            },
          ],
        },
      }),
    ).toEqual({
      workspace: { id: 'ws', name: 'Personal', usageURL: 'https://x' },
      go: {
        rolling: { percent: 5, limited: false, resetsAt: 10 },
        weekly: { percent: 50, limited: false, resetsAt: 20 },
        monthly: null,
      },
      budgets: [{ id: 'b', limit: 10, spent: 2, models: [{ providerID: 'p', modelID: 'm', name: 'M', spent: 2 }] }],
    });

    expect(
      defaultModel({
        data: { id: 'm', providerID: 'p', variant: 'max', settings: { apiKey: 'secret' } },
      }),
    ).toEqual({ id: 'm', providerID: 'p', variant: 'max' });
  });
});

describe('gateway catalog and project discovery', () => {
  it('loads a full catalog through location-scoped gateway paths without leaking secrets', async () => {
    const { runtime, calls } = runtimeWith((path) => {
      if (path.startsWith('/api/model?types=chat')) {
        return { data: [{ id: 'p/m', providerID: 'p', name: 'M' }] };
      }
      if (path.startsWith('/api/model/default')) {
        return { data: { id: 'm', providerID: 'p', apiKey: 'secret' } };
      }
      if (path.startsWith('/api/provider')) {
        return { data: [{ id: 'p', name: 'P', settings: { apiKey: 'secret-provider-key' } }] };
      }
      if (path.startsWith('/api/agent')) return { data: [{ id: 'build', name: 'Build' }] };
      if (path.startsWith('/api/command')) return { data: [{ name: 'review' }] };
      if (path.startsWith('/api/skill')) return { data: [{ id: 'skill', content: 'secret-skill' }] };
      if (path.startsWith('/api/config')) {
        return [
          {
            info: {
              mcp: {
                servers: {
                  docs: { type: 'remote', url: 'https://docs.example', headers: { Authorization: 'secret' } },
                },
              },
            },
          },
        ];
      }
      if (path.startsWith('/api/mcp')) return { data: [{ name: 'docs', status: { status: 'connected' } }] };
      if (path.startsWith('/api/experimental/usage/limits')) {
        return { data: { workspace: { id: 'ws' }, go: { rolling: { percent: 1, limited: false, resetsAt: 2 } }, budgets: [] } };
      }
      throw new Error('unexpected ' + path);
    });
    const catalog = await dispatchGatewayMethod(runtime, 'opencode.catalog', {
      directory: 'C:\\work\\a',
    });
    expect(catalog).toMatchObject({
      defaultModel: { id: 'm', providerID: 'p' },
      providers: [{ id: 'p', name: 'P' }],
      agents: [{ id: 'build', name: 'Build' }],
      commands: [{ name: 'review', description: null }],
      skills: [{ id: 'skill', name: 'skill', description: null, autoinvoke: null }],
      mcp: [{ id: 'docs', enabled: true, status: 'connected', type: 'remote', url: 'https://docs.example' }],
    });
    expect(calls.every((call) => call.path.includes('location%5Bdirectory%5D=C%3A%5Cwork%5Ca'))).toBe(true);
    const serialized = JSON.stringify(catalog);
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('Authorization');
  });

  it('discovers OpenChamber configured workspaces first and honors the active one', async () => {
    const { runtime, calls } = runtimeWith(
      (path) => {
        if (path.startsWith('/api/location?')) {
          const dir = decodeURIComponent(path.split('location%5Bdirectory%5D=')[1] ?? '');
          return { directory: dir, project: { id: dir.endsWith('a') ? 'aaa111111111' : 'bbb222222222', canonical: dir, vcs: 'git' } };
        }
        if (path.startsWith('/api/vcs?')) return { data: { provider: 'git', branch: { current: 'dev', default: 'main' } } };
        if (path.startsWith('/api/git/worktrees?')) {
          return [
            { path: 'C:/work/a', branch: 'dev', prunable: false },
            { path: 'C:/work/a-wt', branch: 'feature/x', prunable: false },
            { path: 'C:/work/a-stale', branch: 'old', prunable: true },
          ];
        }
        throw new Error('unexpected ' + path);
      },
      {
        configuredProjects: () => [
          { path: 'C:\\work\\a', label: 'Alpha', active: false },
          { path: 'C:\\work\\b', label: 'Beta', active: true },
        ],
      },
    );
    const result = (await dispatchGatewayMethod(runtime, 'opencode.projects.discover', {})) as {
      data: { directory: string; project: { name?: string }; worktrees: { directory: string; branch?: string }[] }[];
      activePath?: string;
    };
    expect(calls.some((call) => call.path === '/api/project')).toBe(false);
    expect(result.activePath).toBe('C:\\work\\b');
    expect(result.data.map((entry) => entry.project.name)).toEqual(['Alpha', 'Beta']);
    expect(result.data[0].worktrees).toEqual([
      { directory: 'C:/work/a', strategy: 'git', branch: 'dev' },
      { directory: 'C:/work/a-wt', strategy: 'git', branch: 'feature/x' },
    ]);
  });

  it('falls back to at most eight recent git workspaces when no workspace is configured', async () => {
    const projects = Array.from({ length: 11 }, (_, index) => ({
      id: `p${index}`,
      canonical: `C:\\work\\p${index}`,
      vcs: 'git',
      time: { updated: index },
    }));
    projects.push({ id: 'chat', canonical: 'C:\\chats', vcs: '', time: { updated: 99 } } as never);
    const { runtime, calls } = runtimeWith(
      (path, init) => {
        if (path === '/api/project') return projects;
        if (path.startsWith('/api/location?')) {
          const dir = decodeURIComponent(path.split('location%5Bdirectory%5D=')[1] ?? '');
          return { directory: dir, project: { id: `id-${dir}`, canonical: dir, vcs: 'git' } };
        }
        if (path.startsWith('/api/vcs?')) return { data: { provider: 'git', branch: { current: 'main' } } };
        if (path.startsWith('/api/git/worktrees?')) return [];
        if (path.startsWith('/api/worktree?projectID=')) {
          expect(init?.method).toBeUndefined();
          return [];
        }
        throw new Error('unexpected ' + path);
      },
    );
    const result = (await dispatchGatewayMethod(runtime, 'opencode.projects.discover', {})) as {
      data: { directory: string }[];
    };
    expect(result.data.map((entry) => entry.directory)).toEqual(
      Array.from({ length: 8 }, (_, index) => `C:\\work\\p${10 - index}`),
    );
    expect(calls.filter((call) => call.path.startsWith('/api/location')).length).toBe(8);
  });
});

describe('gateway session methods', () => {
  it('paginates sessions and messages and sanitizes session records', async () => {
    const { runtime, calls } = runtimeWith((path) => {
      if (path.includes('/message') && !path.includes('cursor=')) {
        return { data: [{ id: 'm1', type: 'user', text: 'one', extra: 'kept' }], cursor: { next: 'msg-page-2' } };
      }
      if (path.includes('/message') && path.includes('cursor=msg-page-2')) {
        return { data: [{ id: 'm2', type: 'assistant' }] };
      }
      if (path.includes('cursor=page-2')) {
        return { data: [{ id: 'ses_2', title: 'Two', secret: 'drop' }] };
      }
      if (path.startsWith('/api/session?limit=100')) {
        return { data: [{ id: 'ses_1', title: 'One', secret: 'drop' }], cursor: { next: 'page-2' } };
      }
      throw new Error('unexpected ' + path);
    });

    const sessions = await dispatchGatewayMethod(runtime, 'opencode.sessions.list', {
      projectID: 'proj 1',
      archived: false,
    });
    expect(sessions).toEqual({
      data: [
        { id: 'ses_1', title: 'One' },
        { id: 'ses_2', title: 'Two' },
      ],
    });
    expect(calls[0].path).toBe(
      '/api/session?limit=100&order=desc&project=proj%201&archived=false',
    );
    expect(calls[1].path).toBe('/api/session?limit=100&project=proj%201&archived=false&cursor=page-2');

    const messages = await dispatchGatewayMethod(runtime, 'opencode.session.messages', {
      sessionID: 'ses 1',
    });
    expect(messages).toEqual({
      data: [
        { id: 'm1', type: 'user', text: 'one', extra: 'kept' },
        { id: 'm2', type: 'assistant' },
      ],
    });
    expect(calls[2].path).toBe('/api/session/ses%201/message?order=asc&limit=100');
    expect(calls[3].path).toBe('/api/session/ses%201/message?limit=100&cursor=msg-page-2');
  });

  it('maps session lifecycle and prompt mutations to fixed gateway routes', async () => {
    const { runtime, calls } = runtimeWith((path, init) => {
      if (path === '/api/session' && init?.method === 'POST') {
        return { data: { id: 'ses_new', title: 'New', secret: 'drop' } };
      }
      if (path.endsWith('/prompt')) return { data: { id: 'inbox_1' } };
      if (path.endsWith('/interrupt')) return null;
      if (path.endsWith('/diff')) return { data: [] };
      if (path.includes('/context/usage')) throw new Error('opencode_not_found: missing');
      return { ok: 'raw' };
    });

    expect(
      await dispatchGatewayMethod(runtime, 'opencode.session.create', {
        directory: 'C:\\work',
        title: 'New',
        agent: 'build',
        model: { id: 'm', providerID: 'p', variant: 'max', apiKey: 'secret' },
      }),
    ).toEqual({ data: { id: 'ses_new', title: 'New' } });
    expect(calls.at(-1)?.init).toEqual({
      method: 'POST',
      body: {
        location: { directory: 'C:\\work' },
        title: 'New',
        agent: 'build',
        model: { id: 'm', providerID: 'p', variant: 'max' },
      },
    });

    await dispatchGatewayMethod(runtime, 'opencode.session.prompt', {
      sessionID: 'ses_new',
      text: 'hello',
      delivery: 'queue',
      files: [{ uri: 'data:text/plain;base64,QQ==', name: 'a.txt' }],
      resume: true,
    });
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/ses_new/prompt',
      init: {
        method: 'POST',
        body: {
          text: 'hello',
          delivery: 'queue',
          files: [{ uri: 'data:text/plain;base64,QQ==', name: 'a.txt' }],
          resume: true,
        },
      },
    });

    await dispatchGatewayMethod(runtime, 'opencode.session.update', {
      sessionID: 'ses_new',
      archived: true,
    });
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/ses_new',
      init: { method: 'PATCH', body: { archived: true } },
    });

    expect(
      await dispatchGatewayMethod(runtime, 'opencode.session.interrupt', { sessionID: 'ses_new' }),
    ).toEqual({ ok: true });
    await dispatchGatewayMethod(runtime, 'opencode.session.inbox.delivery', {
      sessionID: 'ses_new',
      inboxID: 'in_1',
      delivery: 'steer',
    });
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/ses_new/inbox/in_1',
      init: { method: 'PATCH', body: { delivery: 'steer' } },
    });
    await dispatchGatewayMethod(runtime, 'opencode.session.inbox.cancel', {
      sessionID: 'ses_new',
      inboxID: 'in_1',
    });
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/ses_new/inbox/in_1',
      init: { method: 'DELETE' },
    });
    await dispatchGatewayMethod(runtime, 'opencode.session.permission.reply', {
      sessionID: 'ses_new',
      requestID: 'perm_1',
      decision: 'once',
    });
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/ses_new/permission/perm_1/reply',
      init: { method: 'POST', body: { decision: 'once' } },
    });
    await dispatchGatewayMethod(runtime, 'opencode.session.form.reply', {
      sessionID: 'ses_new',
      formID: 'form_1',
      answer: { choice: 'a' },
    });
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/ses_new/form/form_1/reply',
      init: { method: 'POST', body: { answer: { choice: 'a' } } },
    });

    expect(
      await dispatchGatewayMethod(runtime, 'opencode.session.context', { sessionID: 'ses_new' }),
    ).toBeNull();
    expect(
      await dispatchGatewayMethod(runtime, 'opencode.session.diff', { sessionID: 'ses_new' }),
    ).toEqual({ data: [] });
  });

  it('rejects bad inputs before touching the network', async () => {
    const { runtime, calls } = runtimeWith(() => {
      throw new Error('should not request');
    });
    await expect(
      dispatchGatewayMethod(runtime, 'opencode.session.prompt', { sessionID: 'x', text: '  ' }),
    ).rejects.toThrow('opencode_bad_request');
    await expect(
      dispatchGatewayMethod(runtime, 'opencode.session.inbox.delivery', {
        sessionID: 'x',
        inboxID: 'i',
        delivery: 'later',
      }),
    ).rejects.toThrow('delivery must be steer or queue');
    await expect(
      dispatchGatewayMethod(runtime, 'opencode.session.permission.reply', {
        sessionID: 'x',
        requestID: 'p',
        decision: 'maybe',
      }),
    ).rejects.toThrow('decision must be once, always or reject');
    await expect(
      dispatchGatewayMethod(runtime, 'opencode.session.form.reply', {
        sessionID: 'x',
        formID: 'f',
        answer: 'nope',
      }),
    ).rejects.toThrow('answer must be an object');
    await expect(
      dispatchGatewayMethod(runtime, 'opencode.session.model', { sessionID: 'x', model: {} }),
    ).rejects.toThrow('model needs id and providerID');
    expect(calls).toHaveLength(0);
  });

  it('persists MCP enablement through OpenChamber config while keeping runtime connect/disconnect', async () => {
    const { runtime, calls } = runtimeWith((path, init) => {
      if (path.startsWith('/api/experimental/mcp/')) return null;
      if (path.startsWith('/api/config/mcp/')) {
        if (init?.method === 'PATCH') return { ok: true };
      }
      throw new Error('unexpected ' + path);
    });
    const result = await dispatchGatewayMethod(runtime, 'opencode.mcp.set', {
      name: 'cloudflare',
      enabled: false,
      directory: 'C:\\work\\a',
    });
    expect(result).toEqual({ ok: true, persisted: true });
    expect(calls[0]).toEqual({
      path: '/api/config/mcp/cloudflare?directory=C%3A%5Cwork%5Ca',
      init: { method: 'PATCH', body: { disabled: true } },
    });
    expect(calls[1]).toEqual({
      path: '/api/experimental/mcp/cloudflare/disconnect?location%5Bdirectory%5D=C%3A%5Cwork%5Ca',
      init: { method: 'POST', body: {} },
    });

    const failing = runtimeWith((path) => {
      if (path.startsWith('/api/experimental/mcp/')) return { ok: true };
      throw new Error('config locked');
    });
    expect(
      await dispatchGatewayMethod(failing.runtime, 'opencode.mcp.set', {
        name: 'cloudflare',
        enabled: true,
      }),
    ).toEqual({ ok: true, persisted: false });

    const stalled = runtimeWith((path) => {
      if (path.startsWith('/api/config/mcp/')) return { success: true };
      throw new Error('opencode_timeout: connect stalled');
    });
    await expect(
      dispatchGatewayMethod(stalled.runtime, 'opencode.mcp.set', {
        name: 'cloudflare',
        enabled: true,
      }),
    ).rejects.toThrow('Saved the MCP config, but runtime connect failed');
    expect(stalled.calls[0].path).toContain('/api/config/mcp/cloudflare');
  });

  it('requests usage limits and stats through the gateway with sanitized output', async () => {
    const { runtime, calls } = runtimeWith((path) => {
      if (path.startsWith('/api/experimental/usage/limits')) {
        return { data: { workspace: { id: 'ws', secret: 'x' }, go: null, budgets: [] } };
      }
      if (path.startsWith('/api/experimental/session/stats')) {
        return { data: { sessions: 3 } };
      }
      throw new Error('unexpected ' + path);
    });
    expect(
      await dispatchGatewayMethod(runtime, 'opencode.usage.limits', { directory: 'C:\\w' }),
    ).toEqual({ workspace: { id: 'ws' }, go: null, budgets: [] });
    expect(
      await dispatchGatewayMethod(runtime, 'opencode.stats', {
        from: 10,
        to: 20,
        timezone: 'UTC',
        tools: 'summary',
      }),
    ).toEqual({ data: { sessions: 3 } });
    expect(calls[1].path).toBe(
      '/api/experimental/session/stats?tools=summary&from=10&to=20&timezone=UTC',
    );
  });
});

describe('gateway host bridge and event stream', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function streamHarness() {
    const opened: { handlers: GatewayEventStreamHandlers; cursor: string | undefined; closed: boolean }[] = [];
    const eventStream = (handlers: GatewayEventStreamHandlers, cursor: string | undefined) => {
      const entry = { handlers, cursor, closed: false };
      opened.push(entry);
      return () => {
        entry.closed = true;
      };
    };
    return { opened, eventStream };
  }

  it('starts one event stream, batches wire events, and reconnects from the last cursor', async () => {
    vi.useFakeTimers();
    const { runtime } = runtimeWith(() => ({}));
    const { opened, eventStream } = streamHarness();
    const host = createGatewayHost({ runtime, eventStream, gatewayVersion: '2.12.0' });
    const connections: unknown[] = [];
    const batches: unknown[] = [];
    host.on('opencode:connection', (payload) => connections.push(payload));
    host.on('opencode:events', (payload) => batches.push(payload));

    await host.call('opencode.events.start');
    await host.call('opencode.events.start');
    expect(opened).toHaveLength(1);
    // The first connect is not a reconnect: no connection frame until ready.
    expect(connections).toHaveLength(0);

    opened[0].handlers.onFrame({ type: 'ready', cursor: 'cur-0' });
    expect(connections.at(-1)).toMatchObject({ state: 'ready' });

    const frame = (eventId: string, type: string, data: Record<string, unknown> = {}) =>
      ({ type: 'event', eventId, payload: { id: eventId, type, data } }) satisfies GatewayEventFrame;
    opened[0].handlers.onFrame(frame('evt-1', 'session.text.delta', { delta: 'a' }));
    opened[0].handlers.onFrame(frame('evt-2', 'session.text.delta', { delta: 'b' }));
    expect(batches).toHaveLength(0);
    vi.advanceTimersByTime(16);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({
      seq: 1,
      events: [
        { id: 'evt-1', type: 'session.text.delta' },
        { id: 'evt-2', type: 'session.text.delta' },
      ],
    });

    opened[0].handlers.onFrame({ type: 'upstream-unavailable' });
    expect(connections.at(-1)).toMatchObject({ state: 'unavailable' });

    opened[0].handlers.onClose('connection lost');
    expect(opened[0].closed).toBe(false);
    vi.advanceTimersByTime(1500);
    expect(opened).toHaveLength(2);
    expect(opened[0].closed).toBe(true);
    expect(opened[1].cursor).toBe('evt-2');

    opened[1].handlers.onFrame({ type: 'ready', replayReset: true, cursor: 'cur-new' });
    expect(connections.at(-1)).toMatchObject({ state: 'ready' });
    opened[1].handlers.onClose('closed again');
    host.dispose();
    vi.advanceTimersByTime(5000);
    expect(opened).toHaveLength(2);
  });

  it('reports host info and connected/unavailable status honestly', async () => {
    const now = 1234;
    const { runtime } = runtimeWith(
      (path) => {
        if (path === '/health') {
          return { status: 'ok', openchamberVersion: '2.12.0', runtime: 'web', isOpenCodeReady: true };
        }
        if (path === '/api/info') {
          return { version: '2.6.7', pid: 42, capabilities: { persistentPty: true } };
        }
        if (path === '/api/system/info') {
          return { openchamberVersion: '2.12.0', runtime: 'web', pid: 7 };
        }
        throw new Error('unexpected ' + path);
      },
      { now: () => now },
    );
    const host = createGatewayHost({ runtime, gatewayVersion: '2.12.0' });
    expect(await host.call('host.info')).toEqual({
      name: 'Toucan',
      debug: false,
      native: true,
      version: '0.1.0',
      platform: 'Win32',
      gatewayVersion: '2.12.0',
    });
    expect(await host.call('server.status')).toEqual({
      state: 'connected',
      detail: 'OpenChamber 2.12.0 gateway · OpenCode service ready.',
      url: null,
      version: '2.6.7',
      pid: 42,
      capabilities: { persistentPty: true },
      checkedAt: 1234,
      gateway: { version: '2.12.0', runtime: 'web', opencodeVersion: '2.6.7' },
    });
    expect(await host.call('window.control', { action: 'close' })).toEqual({ ok: false, gateway: true });
    await expect(host.call('opencode.unknown')).rejects.toThrow('Unknown host method');
  });

  it('labels gateway outages as unavailable and never reports a false connected state', () => {
    const waiting = statusFromGatewayParts(
      { status: 'ok', openchamberVersion: '2.12.0', isOpenCodeReady: false },
      null,
      { openchamberVersion: '2.12.0', runtime: 'web' },
      '2.12.0',
      5,
    );
    expect(waiting).toMatchObject({
      state: 'unavailable',
      version: null,
      checkedAt: 5,
      gateway: { version: '2.12.0', runtime: 'web', opencodeVersion: null },
    });
    expect(waiting.detail).toContain('not ready');

    const down = statusFromGatewayParts(null, null, null, undefined, 6);
    expect(down).toMatchObject({
      state: 'unavailable',
      version: null,
      checkedAt: 6,
    });
    expect(down.detail).toContain('gateway did not report a healthy OpenCode service');
  });

  it('rejects bad JSON payloads from the event stream without emitting garbage', () => {
    const { runtime } = runtimeWith(() => ({}));
    const { opened, eventStream } = streamHarness();
    const host = createGatewayHost({ runtime, eventStream });
    const batches: unknown[] = [];
    host.on('opencode:events', (payload) => batches.push(payload));
    void host.call('opencode.events.start');
    opened[0].handlers.onFrame({ type: 'event', payload: null });
    opened[0].handlers.onFrame({ type: 'event', payload: 'not-an-event' });
    opened[0].handlers.onFrame({ type: 'ready' });
    expect(batches).toHaveLength(0);
    host.dispose();
  });
});
