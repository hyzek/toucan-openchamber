/**
 * OpenChamber gateway host for the Toucan Charcoal UI.
 *
 * Toucan's original desktop shell exposed a typed `window.toucanHost` backed by
 * Rust. In this fork the OpenChamber server owns discovery, credentials, the
 * OpenCode proxy and the coalesced global event hub. This module implements the
 * same typed host contract over that gateway and keeps Toucan's sanitisation
 * rules: provider settings/headers, raw config documents, skill bodies and
 * other provider secrets never reach the browser UI.
 */
import type { HostInfo, ServerStatus } from '@toucan/ui/types';
import type {
  LiveAgent,
  LiveCatalog,
  LiveCommand,
  LiveMcp,
  LiveMeter,
  LiveModel,
  LiveProvider,
  LiveSkill,
  LiveUsageLimits,
  WireEvent,
  WireInboxItem,
} from '@toucan/ui/lib/opencode/wire';

type JsonRecord = Record<string, unknown>;

export interface GatewayRequestInit {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

/** Transport seam: production uses OpenChamber's runtimeFetch, tests inject a fake. */
export interface GatewayRuntime {
  requestJson(path: string, init?: GatewayRequestInit): Promise<unknown>;
  platform?: string;
  version?: string;
  now?: () => number;
  /** OpenChamber's configured workspace list (from its own client store). */
  configuredProjects?: () => { path: string; label?: string; active?: boolean }[];
}

export interface GatewayEventFrame {
  type: 'ready' | 'event' | 'error' | 'backpressure' | 'upstream-unavailable';
  payload?: unknown;
  eventId?: string;
  directory?: string;
  replayReset?: boolean;
  replayed?: boolean;
  cursor?: string;
  message?: string;
}

export interface GatewayEventStreamHandlers {
  onFrame: (frame: GatewayEventFrame) => void;
  onClose: (detail: string) => void;
  onError: (detail: string) => void;
}

/** Stream seam: production uses `/api/global/event/ws`; tests inject a fake. */
export type GatewayEventStream = (
  handlers: GatewayEventStreamHandlers,
  cursor: string | undefined,
) => () => void;

export interface GatewayHostOptions {
  runtime: GatewayRuntime;
  eventStream?: GatewayEventStream;
  /** Gateway version injected by the web bootstrap (falls back to /api/version). */
  gatewayVersion?: string;
}

export interface ToucanGatewayHostBridge {
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  on(name: string, callback: (payload: unknown) => void): () => void;
  surface: 'gateway';
  windowControls: false;
  dispose: () => void;
}

export interface DiscoveredProject {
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

const MAX_PATH_PARAM = 512;
const MAX_SESSION_PAGES = 8;
const MAX_MESSAGE_PAGES = 20;
const MAX_WORKTREES = 24;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function rawData(value: unknown): unknown {
  if (isRecord(value) && 'data' in value) return value.data;
  return value;
}

export function encodeComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function locationQuery(directory: string): string {
  return `location%5Bdirectory%5D=${encodeComponent(directory)}`;
}

export function withLocation(path: string, directory?: string | null): string {
  if (!directory) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${locationQuery(directory)}`;
}

function optionalString(params: JsonRecord, key: string): string | undefined {
  const value = asString(params[key])?.trim();
  return value ? value : undefined;
}

function optionalDirectory(params: JsonRecord): string | undefined {
  return optionalString(params, 'directory');
}

function requiredString(params: JsonRecord, key: string): string {
  const value = optionalString(params, key);
  if (!value) throw new Error(`opencode_bad_request: Missing required parameter “${key}”.`);
  return value;
}

function pathParam(value: string): string {
  if (!value || value.length > MAX_PATH_PARAM) {
    throw new Error('opencode_bad_request: Invalid identifier.');
  }
  return encodeComponent(value);
}

function sessionPath(sessionID: string, suffix = ''): string {
  return `/api/session/${pathParam(sessionID)}${suffix}`;
}

function pickFields(value: unknown, fields: readonly string[]): JsonRecord {
  const out: JsonRecord = {};
  if (!isRecord(value)) return out;
  for (const field of fields) {
    if (value[field] !== undefined && value[field] !== null) out[field] = value[field];
  }
  return out;
}

function pickStrings(value: unknown, key: string): string[] {
  if (!isRecord(value)) return [];
  return asArray(value[key]).filter((entry): entry is string => typeof entry === 'string');
}

function sanitizeModelRef(value: unknown): JsonRecord | null {
  if (!isRecord(value)) return null;
  const id = asString(value.id);
  const providerID = asString(value.providerID);
  if (!id || !providerID) return null;
  const out: JsonRecord = { id, providerID };
  const variant = asString(value.variant);
  if (variant) out.variant = variant;
  return out;
}

export function sanitizeSession(value: unknown): JsonRecord {
  const out = pickFields(value, [
    'id',
    'parentID',
    'projectID',
    'agent',
    'cost',
    'tokens',
    'outcome',
    'time',
    'title',
    'subpath',
    'location',
  ]);
  if (isRecord(value)) {
    const model = sanitizeModelRef(value.model);
    if (model) out.model = model;
    if (isRecord(value.fork) && typeof value.fork.sessionID === 'string') {
      out.fork = { sessionID: value.fork.sessionID };
    }
  }
  return out;
}

function sanitizeVcs(value: unknown): JsonRecord {
  const data = isRecord(value) && 'data' in value ? value.data : value;
  const source = isRecord(data) ? data : {};
  const out: JsonRecord = {};
  const provider = asString(source.provider);
  if (provider) out.provider = provider;
  const branch = isRecord(source.branch) ? source.branch : null;
  if (branch) {
    const clean: JsonRecord = {};
    const current = asString(branch.current);
    const fallback = asString(branch.default);
    if (current) clean.current = current;
    if (fallback) clean.default = fallback;
    out.branch = clean;
  } else {
    out.branch = {};
  }
  return out;
}

function sanitizeWorktrees(value: unknown): JsonRecord[] {
  const raw = rawData(value);
  return asArray(raw)
    .map((item) => {
      if (!isRecord(item)) return null;
      const directory = asString(item.directory);
      if (!directory) return null;
      const out: JsonRecord = { directory };
      const strategy = asString(item.strategy);
      if (strategy !== undefined) out.strategy = strategy;
      return out;
    })
    .filter((item): item is JsonRecord => item !== null);
}

export function sanitizeModels(value: unknown): LiveModel[] {
  return asArray(rawData(value))
    .map((model): LiveModel | null => {
      if (!isRecord(model)) return null;
      const id = asString(model.id);
      const providerID = asString(model.providerID);
      if (!id || !providerID) return null;
      const modelID = asString(model.modelID) ?? id;
      const capabilities = isRecord(model.capabilities) ? model.capabilities : {};
      const limit = isRecord(model.limit) ? model.limit : {};
      const variants = asArray(model.variants)
        .map((variant) => {
          const variantId = isRecord(variant) ? asString(variant.id) : undefined;
          return variantId ? { id: variantId } : null;
        })
        .filter((variant): variant is { id: string } => variant !== null);
      const experimental = isRecord(model.experimental) ? model.experimental : {};
      const compatibility = isRecord(model.compatibility) ? model.compatibility : {};
      return {
        id,
        modelID,
        providerID,
        name: asString(model.name) ?? modelID,
        status: asString(model.status) ?? 'active',
        enabled: asBoolean(model.enabled) ?? true,
        variants,
        defaultVariant: asString(experimental.defaultVariant) ?? null,
        capabilities: {
          tools: asBoolean(capabilities.tools) ?? false,
          input: pickStrings(capabilities, 'input'),
          output: pickStrings(capabilities, 'output'),
        },
        limit: {
          context: asNumber(limit.context) ?? 0,
          output: asNumber(limit.output) ?? 0,
        },
        reasoning:
          asArray(model.variants).length > 0 || compatibility.reasoningField !== undefined,
      };
    })
    .filter((model): model is LiveModel => model !== null);
}

export function sanitizeProviders(value: unknown): LiveProvider[] {
  return asArray(rawData(value))
    .map((provider): LiveProvider | null => {
      if (!isRecord(provider)) return null;
      const id = asString(provider.id);
      if (!id) return null;
      const out: LiveProvider = { id };
      const name = asString(provider.name);
      const integrationID = asString(provider.integrationID);
      const activation = asString(provider.activation);
      if (name !== undefined) out.name = name;
      if (integrationID !== undefined) out.integrationID = integrationID;
      if (activation !== undefined) out.activation = activation;
      return out;
    })
    .filter((provider): provider is LiveProvider => provider !== null);
}

export function sanitizeAgents(value: unknown): LiveAgent[] {
  return asArray(rawData(value))
    .map((agent): LiveAgent | null => {
      if (!isRecord(agent)) return null;
      const id = asString(agent.id);
      if (!id) return null;
      const out: LiveAgent = { id, name: asString(agent.name) ?? id };
      const mode = asString(agent.mode);
      const hidden = asBoolean(agent.hidden);
      const description = asString(agent.description);
      const model = sanitizeModelRef(agent.model);
      if (mode !== undefined) out.mode = mode;
      if (hidden !== undefined) out.hidden = hidden;
      if (description !== undefined) out.description = description;
      if (model) out.model = model as unknown as LiveAgent['model'];
      return out;
    })
    .filter((agent): agent is LiveAgent => agent !== null);
}

export function sanitizeCommands(value: unknown): LiveCommand[] {
  return asArray(rawData(value))
    .map((command): LiveCommand | null => {
      if (!isRecord(command)) return null;
      const name = asString(command.name);
      if (!name) return null;
      return { name, description: asString(command.description) ?? null };
    })
    .filter((command): command is LiveCommand => command !== null);
}

export function sanitizeSkills(value: unknown): LiveSkill[] {
  return asArray(rawData(value))
    .map((skill): LiveSkill | null => {
      if (!isRecord(skill)) return null;
      const id = asString(skill.id);
      if (!id) return null;
      return {
        id,
        name: asString(skill.name) ?? id,
        description: asString(skill.description) ?? null,
        autoinvoke: asBoolean(skill.autoinvoke) ?? null,
      };
    })
    .filter((skill): skill is LiveSkill => skill !== null);
}

/** Extract only the MCP fields Summary needs. Env, headers, OAuth and settings never leave the gateway. */
export function sanitizeConfigMcp(config: unknown): Record<string, JsonRecord> {
  const servers: Record<string, JsonRecord> = {};
  for (const document of asArray(config)) {
    if (!isRecord(document)) continue;
    const info = isRecord(document.info) ? document.info : {};
    const mcp = isRecord(info.mcp) ? info.mcp : {};
    const entries = isRecord(mcp.servers) ? mcp.servers : {};
    for (const [name, entry] of Object.entries(entries)) {
      if (!isRecord(entry)) continue;
      const type = asString(entry.type) ?? 'remote';
      const clean: JsonRecord = { type };
      const disabled = asBoolean(entry.disabled);
      if (disabled !== undefined) clean.disabled = disabled;
      if (type === 'local') {
        const command = asArray(entry.command).filter(
          (part): part is string => typeof part === 'string',
        );
        if (command.length > 0) clean.command = command;
      } else {
        const url = asString(entry.url);
        if (url) clean.url = url;
      }
      servers[name] = clean;
    }
  }
  return servers;
}

export function sanitizeMcp(status: unknown, config: unknown): LiveMcp[] {
  const configs = sanitizeConfigMcp(config);
  const seen = new Set<string>();
  const out: LiveMcp[] = [];
  for (const entry of asArray(rawData(status))) {
    if (!isRecord(entry)) continue;
    const name = asString(entry.name);
    if (!name) continue;
    seen.add(name);
    const statusObject = isRecord(entry.status) ? entry.status : {};
    const state = asString(statusObject.status) ?? 'disabled';
    const error = asString(statusObject.error);
    const configEntry = configs[name];
    const type = asString(configEntry?.type) ?? 'remote';
    const row: LiveMcp = {
      id: name,
      name,
      title: asString(entry.title) ?? name,
      type,
      enabled: state !== 'disabled',
      status: state,
    };
    if (error) row.statusError = error;
    const integrationID = asString(entry.integrationID);
    if (integrationID) row.integrationID = integrationID;
    if (configEntry?.command !== undefined) row.command = configEntry.command as string[];
    if (typeof configEntry?.url === 'string') row.url = configEntry.url;
    out.push(row);
  }
  for (const [name, entry] of Object.entries(configs)) {
    if (seen.has(name)) continue;
    const type = asString(entry.type) ?? 'remote';
    const disabled = asBoolean(entry.disabled) ?? false;
    const row: LiveMcp = {
      id: name,
      name,
      title: name,
      type,
      enabled: !disabled,
      status: disabled ? 'disabled' : 'pending',
    };
    if (entry.command !== undefined) row.command = entry.command as string[];
    if (typeof entry.url === 'string') row.url = entry.url;
    out.push(row);
  }
  return out;
}

export function sanitizeUsageLimits(value: unknown): LiveUsageLimits | null {
  const data = rawData(value);
  if (!isRecord(data)) return null;
  const workspace = isRecord(data.workspace)
    ? (pickFields(data.workspace, ['id', 'name', 'usageURL']) as unknown as {
        id: string;
        name?: string;
        usageURL?: string;
      })
    : null;
  let go: LiveUsageLimits['go'] = null;
  if (isRecord(data.go)) {
    const meter = (name: string): LiveMeter | null => {
      const entry = data.go && isRecord(data.go) ? data.go[name] : undefined;
      return isRecord(entry) ? (pickFields(entry, ['percent', 'limited', 'resetsAt']) as unknown as LiveMeter) : null;
    };
    go = {
      rolling: meter('rolling'),
      weekly: meter('weekly'),
      monthly: meter('monthly'),
    };
  }
  const budgets = asArray(data.budgets).map((budget) => {
    const out = pickFields(budget, ['id', 'limit', 'spent', 'scope', 'per', 'coverage', 'resetsAt']);
    if (isRecord(budget) && Array.isArray(budget.models)) {
      out.models = budget.models.map((model) =>
        pickFields(model, ['providerID', 'modelID', 'name', 'spent']),
      );
    }
    return out;
  });
  return {
    workspace,
    go,
    budgets: budgets as unknown as LiveUsageLimits['budgets'],
  };
}

export function defaultModel(value: unknown): { id: string; providerID: string; variant?: string } | null {
  const data = rawData(value);
  return sanitizeModelRef(data) as { id: string; providerID: string; variant?: string } | null;
}

export function sanitizeInbox(value: unknown): WireInboxItem[] {
  return asArray(rawData(value))
    .map((item): WireInboxItem | null => {
      if (!isRecord(item)) return null;
      const id = asString(item.id);
      const sessionID = asString(item.sessionID);
      if (!id || !sessionID) return null;
      const type = asString(item.type) ?? 'user';
      const delivery = asString(item.delivery) === 'queue' ? 'queue' : 'steer';
      const payload = isRecord(item.payload) ? item.payload : {};
      return {
        id,
        sessionID,
        type,
        delivery,
        time: (item.time ?? null) as WireInboxItem['time'],
        text: type === 'user' ? (asString(payload.text) ?? '') : '',
      };
    })
    .filter((item): item is WireInboxItem => item !== null);
}

function thrownMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/\s+/g, ' ').trim().slice(0, 400);
}

function isNotFound(error: unknown): boolean {
  return thrownMessage(error).startsWith('opencode_not_found');
}

function unwrapData(value: unknown): unknown {
  if (isRecord(value) && 'data' in value) return value.data;
  return value;
}

async function dispatchCatalog(runtime: GatewayRuntime, params: JsonRecord): Promise<LiveCatalog> {
  const directory = optionalDirectory(params);
  const [models, providers, defaultDoc, agents, commands, skills, config, mcpStatus] =
    await Promise.all([
      runtime.requestJson(withLocation('/api/model?types=chat', directory)),
      runtime.requestJson(withLocation('/api/provider', directory)),
      runtime.requestJson(withLocation('/api/model/default', directory)).catch(() => null),
      runtime.requestJson(withLocation('/api/agent', directory)),
      runtime.requestJson(withLocation('/api/command', directory)),
      runtime.requestJson(withLocation('/api/skill', directory)),
      runtime.requestJson(withLocation('/api/config', directory)),
      runtime.requestJson(withLocation('/api/mcp', directory)),
    ]);
  const usage = await runtime
    .requestJson(withLocation('/api/experimental/usage/limits', directory))
    .catch(() => null);
  return {
    models: sanitizeModels(models),
    providers: sanitizeProviders(providers),
    defaultModel: defaultModel(defaultDoc),
    agents: sanitizeAgents(agents),
    commands: sanitizeCommands(commands),
    skills: sanitizeSkills(skills),
    mcp: sanitizeMcp(mcpStatus, config),
    usageLimits: sanitizeUsageLimits(usage),
  };
}

async function projectVcs(runtime: GatewayRuntime, directory: string): Promise<JsonRecord> {
  return sanitizeVcs(
    await runtime.requestJson(`/api/vcs?${locationQuery(directory)}`).catch(() => null),
  );
}

async function projectWorktrees(
  runtime: GatewayRuntime,
  directory: string,
  projectID?: string,
): Promise<{ directory: string; strategy?: string | null; branch?: string }[]> {
  // OpenChamber's git runtime lists real checkouts with their branch and
  // filters prunable/stale entries, so no follow-up VCS reads are needed.
  try {
    const listed = await runtime.requestJson(
      `/api/git/worktrees?directory=${encodeComponent(directory)}`,
    );
    const entries = asArray(listed).flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const path = asString(entry.path) ?? asString(entry.directory);
      if (!path || entry.prunable === true) return [];
      return [
        {
          directory: path,
          strategy: 'git',
          branch: asString(entry.branch) ?? '',
        },
      ];
    });
    if (entries.length > 0) return entries.slice(0, MAX_WORKTREES);
  } catch {
    // Non-git folders and old servers fall back to OpenCode's worktree list.
  }
  if (!projectID) return [];
  const raw = rawData(
    await runtime
      .requestJson(`/api/worktree?projectID=${encodeComponent(projectID)}`)
      .catch(() => []),
  );
  return sanitizeWorktrees(raw)
    .slice(0, MAX_WORKTREES)
    .flatMap((entry) => {
      const path = asString(entry.directory);
      if (!path) return [];
      return [
        {
          directory: path,
          strategy: asString(entry.strategy) ?? null,
          branch: '',
        },
      ];
    });
}

async function dispatchProjectEnsure(runtime: GatewayRuntime, params: JsonRecord): Promise<JsonRecord> {
  const directory = requiredString(params, 'directory');
  const location = await runtime.requestJson(`/api/location?${locationQuery(directory)}`);
  const resolved = asString(isRecord(location) ? location.directory : undefined) ?? directory;
  const project = isRecord(location) && isRecord(location.project) ? location.project : {};
  const vcs = await projectVcs(runtime, resolved);
  const projectID = asString(project.id);
  const worktrees = await projectWorktrees(runtime, resolved, projectID);
  return {
    directory: resolved,
    project: pickFields(project, ['id', 'canonical', 'vcs', 'name']),
    vcs,
    worktrees,
  };
}

/**
 * Discover workspaces that already exist in OpenChamber / OpenCode so the
 * Toucan surface opens with the user's projects instead of an empty list.
 */
async function dispatchProjectsDiscover(
  runtime: GatewayRuntime,
): Promise<{ data: DiscoveredProject[]; activePath?: string }> {
  const configured = (runtime.configuredProjects?.() ?? []).filter(
    (entry) => typeof entry.path === 'string' && entry.path.trim().length > 0,
  );

  type Candidate = { directory: string; label?: string; active?: boolean; updated?: number };
  let candidates: Candidate[] = [];
  if (configured.length > 0) {
    // Respect the workspace list the OpenChamber UI already owns.
    candidates = configured.slice(0, 24).map((entry) => ({
      directory: entry.path,
      ...(entry.label ? { label: entry.label } : {}),
      ...(entry.active ? { active: true } : {}),
    }));
  } else {
    // Fresh origin: surface recent git workspaces from OpenCode, heavily capped.
    const raw = await runtime.requestJson('/api/project');
    const list = asArray(rawData(raw));
    candidates = list
      .flatMap((entry): Candidate[] => {
        if (!isRecord(entry)) return [];
        const id = asString(entry.id);
        const canonical = asString(entry.canonical) ?? asString(entry.directory);
        if (!id || !canonical || asString(entry.vcs) !== 'git') return [];
        const updated = isRecord(entry.time) ? (asNumber(entry.time.updated) ?? 0) : 0;
        return [{ directory: canonical, updated }];
      })
      .sort((left, right) => (right.updated ?? 0) - (left.updated ?? 0))
      .slice(0, 8);
  }

  const activeCandidate = candidates.find((candidate) => candidate.active);
  const settled = await Promise.all(
    candidates.map(async (candidate) => {
      try {
        const ensured = await dispatchProjectEnsure(runtime, { directory: candidate.directory });
        const project = isRecord(ensured.project) ? ensured.project : {};
        const canonical = asString(project.canonical) ?? asString(ensured.directory) ?? candidate.directory;
        const label = candidate.label?.trim() || asString(project.name)?.trim();
        const out: DiscoveredProject['project'] = {
          id: asString(project.id) ?? '',
          canonical,
          ...(asString(project.vcs) ? { vcs: asString(project.vcs) } : {}),
          ...(label ? { name: label } : {}),
        };
        if (!out.id) return null;
        return {
          directory: asString(ensured.directory) ?? candidate.directory,
          project: out,
          vcs: ensured.vcs as DiscoveredProject['vcs'],
          worktrees: ensured.worktrees as DiscoveredProject['worktrees'],
        } satisfies DiscoveredProject;
      } catch {
        return null;
      }
    }),
  );
  const data = settled.filter((entry): entry is DiscoveredProject => entry !== null);
  let activePath: string | undefined;
  if (activeCandidate) {
    const match = data.find(
      (entry) => entry.directory.toLowerCase() === activeCandidate.directory.toLowerCase(),
    );
    activePath = match?.directory;
  }
  return activePath ? { data, activePath } : { data };
}

async function dispatchSessionsList(runtime: GatewayRuntime, params: JsonRecord): Promise<{ data: JsonRecord[] }> {
  const filters: string[] = [];
  const projectID = optionalString(params, 'projectID');
  const directory = optionalDirectory(params);
  if (projectID) filters.push(`project=${encodeComponent(projectID)}`);
  else if (directory) filters.push(`directory=${encodeComponent(directory)}`);
  const archived = asBoolean(params.archived);
  if (archived !== undefined) filters.push(`archived=${archived}`);
  const filterQuery = filters.length ? `&${filters.join('&')}` : '';
  const all: JsonRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_SESSION_PAGES; page += 1) {
    const path = cursor
      ? `/api/session?limit=100${filterQuery}&cursor=${encodeComponent(cursor)}`
      : `/api/session?limit=100&order=desc${filterQuery}`;
    const response = await runtime.requestJson(path);
    for (const item of asArray(isRecord(response) ? response.data : undefined)) {
      all.push(sanitizeSession(item));
    }
    const next = isRecord(response) && isRecord(response.cursor) ? asString(response.cursor.next) : undefined;
    cursor = next;
    if (!cursor) break;
  }
  return { data: all };
}

async function dispatchSessionMessages(runtime: GatewayRuntime, params: JsonRecord): Promise<{ data: unknown[] }> {
  const sessionID = requiredString(params, 'sessionID');
  const base = sessionPath(sessionID, '/message');
  const all: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_MESSAGE_PAGES; page += 1) {
    const path = cursor
      ? `${base}?limit=100&cursor=${encodeComponent(cursor)}`
      : `${base}?order=asc&limit=100`;
    const response = await runtime.requestJson(path);
    all.push(...asArray(isRecord(response) ? response.data : undefined));
    const next = isRecord(response) && isRecord(response.cursor) ? asString(response.cursor.next) : undefined;
    cursor = next;
    if (!cursor) break;
  }
  return { data: all };
}

async function dispatchSessionCreate(runtime: GatewayRuntime, params: JsonRecord): Promise<JsonRecord> {
  const directory = requiredString(params, 'directory');
  const body: JsonRecord = { location: { directory } };
  for (const key of ['id', 'parentID', 'title', 'agent'] as const) {
    const value = optionalString(params, key);
    if (value) body[key] = value;
  }
  const model = sanitizeModelRef(params.model);
  if (model) body.model = model;
  const response = await runtime.requestJson('/api/session', { method: 'POST', body });
  const session = isRecord(response) && response.data !== undefined ? response.data : null;
  return { data: session ? sanitizeSession(session) : null };
}

async function dispatchSessionUpdate(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const sessionID = requiredString(params, 'sessionID');
  const body: JsonRecord = {};
  if (typeof params.title === 'string') body.title = params.title;
  if (typeof params.archived === 'boolean') body.archived = params.archived;
  if (isRecord(params.metadata)) body.metadata = params.metadata;
  const response = await runtime.requestJson(sessionPath(sessionID), { method: 'PATCH', body });
  return response === null || response === undefined ? { ok: true } : response;
}

async function dispatchSessionPrompt(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const sessionID = requiredString(params, 'sessionID');
  const text = optionalString(params, 'text');
  if (!text) throw new Error('opencode_bad_request: Missing required parameter “text”.');
  const body: JsonRecord = { text: params.text };
  for (const key of ['id', 'delivery'] as const) {
    const value = asString(params[key]);
    if (value) body[key] = value;
  }
  for (const key of ['files', 'agents', 'skills', 'metadata'] as const) {
    if (params[key] !== undefined && params[key] !== null) body[key] = params[key];
  }
  if (typeof params.resume === 'boolean') body.resume = params.resume;
  return runtime.requestJson(sessionPath(sessionID, '/prompt'), { method: 'POST', body });
}

async function dispatchSessionCommand(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const sessionID = requiredString(params, 'sessionID');
  const name = requiredString(params, 'name');
  const body: JsonRecord = { name, text: asString(params.text) ?? '' };
  for (const key of ['files', 'agents', 'skills', 'delivery'] as const) {
    if (params[key] !== undefined && params[key] !== null) body[key] = params[key];
  }
  const result = await runtime.requestJson(sessionPath(sessionID, '/command'), {
    method: 'POST',
    body,
  });
  return result === null || result === undefined ? { ok: true } : result;
}

async function dispatchSessionShell(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const sessionID = requiredString(params, 'sessionID');
  const command = requiredString(params, 'command');
  const body: JsonRecord = { command };
  const id = optionalString(params, 'id');
  if (id) body.id = id;
  const result = await runtime.requestJson(sessionPath(sessionID, '/shell'), {
    method: 'POST',
    body,
  });
  return result === null || result === undefined ? { ok: true } : result;
}

async function dispatchEmptyMutation(
  runtime: GatewayRuntime,
  method: GatewayRequestInit['method'],
  path: string,
  body?: unknown,
): Promise<unknown> {
  const result = await runtime.requestJson(path, {
    method,
    ...(body !== undefined ? { body } : {}),
  });
  return result === null || result === undefined ? { ok: true } : result;
}

async function dispatchSessionContext(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const sessionID = requiredString(params, 'sessionID');
  try {
    return await runtime.requestJson(
      `/api/experimental/session/${pathParam(sessionID)}/context/usage`,
    );
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function dispatchMcpSet(runtime: GatewayRuntime, params: JsonRecord): Promise<JsonRecord> {
  const name = requiredString(params, 'name');
  if (typeof params.enabled !== 'boolean') {
    throw new Error('opencode_bad_request: enabled must be a boolean.');
  }
  const enabled = params.enabled;
  const directory = optionalDirectory(params);
  const action = enabled ? 'connect' : 'disconnect';
  // Persist through OpenChamber's own config layer first so the choice survives
  // an OpenCode restart even when the runtime connect attempt fails or stalls.
  let persisted = false;
  try {
    const query = directory ? `?directory=${encodeComponent(directory)}` : '';
    await runtime.requestJson(`/api/config/mcp/${pathParam(name)}${query}`, {
      method: 'PATCH',
      body: { disabled: !enabled },
    });
    persisted = true;
  } catch {
    persisted = false;
  }
  let response: unknown;
  try {
    response = await runtime.requestJson(
      withLocation(`/api/experimental/mcp/${pathParam(name)}/${action}`, directory),
      { method: 'POST', body: {} },
    );
  } catch (error) {
    if (persisted) {
      throw new Error(
        `opencode_runtime_warning: Saved the MCP config, but runtime ${action} failed (${thrownMessage(error)}).`,
      );
    }
    throw error;
  }
  const out: JsonRecord = isRecord(response) ? { ...response } : {};
  if (response === null || response === undefined) out.ok = true;
  out.persisted = persisted;
  return out;
}

async function dispatchMcpRefresh(runtime: GatewayRuntime, params: JsonRecord): Promise<{ mcp: LiveMcp[] }> {
  const directory = optionalDirectory(params);
  const [config, status] = await Promise.all([
    runtime.requestJson(withLocation('/api/config', directory)),
    runtime.requestJson(withLocation('/api/mcp', directory)),
  ]);
  return { mcp: sanitizeMcp(status, config) };
}

async function dispatchUsageLimits(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const directory = optionalDirectory(params);
  const value = await runtime.requestJson(
    withLocation('/api/experimental/usage/limits', directory),
  );
  return sanitizeUsageLimits(value);
}

async function dispatchStats(runtime: GatewayRuntime, params: JsonRecord): Promise<unknown> {
  const query: string[] = [`tools=${optionalString(params, 'tools') === 'summary' ? 'summary' : 'detail'}`];
  for (const key of ['from', 'to', 'project', 'timezone'] as const) {
    const value = params[key];
    const text =
      typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
    if (text) query.push(`${key}=${encodeComponent(text)}`);
  }
  return runtime.requestJson(`/api/experimental/session/stats?${query.join('&')}`);
}

export async function dispatchGatewayMethod(
  runtime: GatewayRuntime,
  method: string,
  params: JsonRecord,
): Promise<unknown> {
  switch (method) {
    case 'opencode.catalog':
      return dispatchCatalog(runtime, params);
    case 'opencode.projects.discover':
      return dispatchProjectsDiscover(runtime);
    case 'opencode.project.ensure':
      return dispatchProjectEnsure(runtime, params);
    case 'opencode.worktree.create': {
      const projectID = requiredString(params, 'projectID');
      const body: JsonRecord = { projectID };
      for (const key of ['from', 'branch', 'directory', 'name'] as const) {
        const value = optionalString(params, key);
        if (value) body[key] = value;
      }
      return runtime.requestJson('/api/worktree', { method: 'POST', body });
    }
    case 'opencode.sessions.list':
      return dispatchSessionsList(runtime, params);
    case 'opencode.sessions.active': {
      const response = await runtime.requestJson('/api/session/active');
      return { data: (isRecord(response) ? response.data : undefined) ?? {} };
    }
    case 'opencode.session.get': {
      const sessionID = requiredString(params, 'sessionID');
      const response = await runtime.requestJson(sessionPath(sessionID));
      const raw = unwrapData(response);
      return { data: isRecord(raw) ? sanitizeSession(raw) : null };
    }
    case 'opencode.session.create':
      return dispatchSessionCreate(runtime, params);
    case 'opencode.session.update':
      return dispatchSessionUpdate(runtime, params);
    case 'opencode.session.delete': {
      const sessionID = requiredString(params, 'sessionID');
      return dispatchEmptyMutation(runtime, 'DELETE', sessionPath(sessionID));
    }
    case 'opencode.session.agent': {
      const sessionID = requiredString(params, 'sessionID');
      const agent = requiredString(params, 'agent');
      return dispatchEmptyMutation(runtime, 'POST', sessionPath(sessionID, '/agent'), { agent });
    }
    case 'opencode.session.model': {
      const sessionID = requiredString(params, 'sessionID');
      const model = sanitizeModelRef(params.model);
      if (!model) throw new Error('opencode_bad_request: model needs id and providerID.');
      return dispatchEmptyMutation(runtime, 'POST', sessionPath(sessionID, '/model'), { model });
    }
    case 'opencode.session.move': {
      const sessionID = requiredString(params, 'sessionID');
      const directory = requiredString(params, 'directory');
      const body: JsonRecord = { directory };
      const delivery = optionalString(params, 'delivery');
      if (delivery) body.delivery = delivery;
      return dispatchEmptyMutation(runtime, 'POST', sessionPath(sessionID, '/move'), body);
    }
    case 'opencode.session.messages':
      return dispatchSessionMessages(runtime, params);
    case 'opencode.session.prompt':
      return dispatchSessionPrompt(runtime, params);
    case 'opencode.session.command':
      return dispatchSessionCommand(runtime, params);
    case 'opencode.session.shell':
      return dispatchSessionShell(runtime, params);
    case 'opencode.session.interrupt': {
      const sessionID = requiredString(params, 'sessionID');
      return dispatchEmptyMutation(runtime, 'POST', sessionPath(sessionID, '/interrupt'));
    }
    case 'opencode.session.inbox': {
      const sessionID = requiredString(params, 'sessionID');
      const response = await runtime.requestJson(sessionPath(sessionID, '/inbox'));
      return { data: sanitizeInbox(response) };
    }
    case 'opencode.session.inbox.cancel': {
      const sessionID = requiredString(params, 'sessionID');
      const inboxID = requiredString(params, 'inboxID');
      return dispatchEmptyMutation(
        runtime,
        'DELETE',
        sessionPath(sessionID, `/inbox/${pathParam(inboxID)}`),
      );
    }
    case 'opencode.session.inbox.delivery': {
      const sessionID = requiredString(params, 'sessionID');
      const inboxID = requiredString(params, 'inboxID');
      const delivery = requiredString(params, 'delivery');
      if (delivery !== 'steer' && delivery !== 'queue') {
        throw new Error('opencode_bad_request: delivery must be steer or queue.');
      }
      return dispatchEmptyMutation(
        runtime,
        'PATCH',
        sessionPath(sessionID, `/inbox/${pathParam(inboxID)}`),
        { delivery },
      );
    }
    case 'opencode.session.forms': {
      const sessionID = requiredString(params, 'sessionID');
      return runtime.requestJson(sessionPath(sessionID, '/form'));
    }
    case 'opencode.session.form.reply': {
      const sessionID = requiredString(params, 'sessionID');
      const formID = requiredString(params, 'formID');
      if (!isRecord(params.answer)) {
        throw new Error('opencode_bad_request: answer must be an object.');
      }
      return dispatchEmptyMutation(
        runtime,
        'POST',
        sessionPath(sessionID, `/form/${pathParam(formID)}/reply`),
        { answer: params.answer },
      );
    }
    case 'opencode.session.permissions': {
      const sessionID = requiredString(params, 'sessionID');
      return runtime.requestJson(sessionPath(sessionID, '/permission'));
    }
    case 'opencode.session.permission.reply': {
      const sessionID = requiredString(params, 'sessionID');
      const requestID = requiredString(params, 'requestID');
      const decision = requiredString(params, 'decision');
      if (decision !== 'once' && decision !== 'always' && decision !== 'reject') {
        throw new Error('opencode_bad_request: decision must be once, always or reject.');
      }
      const body: JsonRecord = { decision };
      const message = asString(params.message);
      if (message?.trim()) body.message = message;
      return dispatchEmptyMutation(
        runtime,
        'POST',
        sessionPath(sessionID, `/permission/${pathParam(requestID)}/reply`),
        body,
      );
    }
    case 'opencode.session.diff': {
      const sessionID = requiredString(params, 'sessionID');
      return runtime.requestJson(sessionPath(sessionID, '/diff'));
    }
    case 'opencode.session.context':
      return dispatchSessionContext(runtime, params);
    case 'opencode.usage.limits':
      return dispatchUsageLimits(runtime, params);
    case 'opencode.mcp.set':
      return dispatchMcpSet(runtime, params);
    case 'opencode.mcp.refresh':
      return dispatchMcpRefresh(runtime, params);
    case 'opencode.stats':
      return dispatchStats(runtime, params);
    default:
      throw new Error(`Unknown host method: ${method}`);
  }
}

export const TOUCAN_GATEWAY_INFO: Omit<HostInfo, 'version' | 'platform' | 'gatewayVersion'> = {
  name: 'Toucan',
  debug: false,
  native: true,
};

function statusFromParts(
  health: unknown,
  info: unknown,
  system: unknown,
  fallbackVersion: string | undefined,
  now: number,
): ServerStatus {
  const healthRecord = isRecord(health) ? health : {};
  const infoRecord = isRecord(info) ? info : {};
  const systemRecord = isRecord(system) ? system : {};
  const gatewayVersion =
    asString(systemRecord.openchamberVersion) ??
    asString(healthRecord.openchamberVersion) ??
    asString(fallbackVersion) ??
    undefined;
  const gateway = {
    version: gatewayVersion,
    runtime: asString(systemRecord.runtime) ?? asString(healthRecord.runtime),
    opencodeVersion: asString(infoRecord.version) ?? null,
  };
  const capabilities = isRecord(infoRecord.capabilities)
    ? { persistentPty: Boolean(infoRecord.capabilities.persistentPty) }
    : null;
  const ready =
    healthRecord.status === 'ok' &&
    healthRecord.isOpenCodeReady === true &&
    Boolean(asString(infoRecord.version));
  const detail = ready
    ? `OpenChamber${gatewayVersion ? ` ${gatewayVersion}` : ''} gateway · OpenCode service ready.`
    : healthRecord.status === 'ok'
      ? `OpenChamber${gatewayVersion ? ` ${gatewayVersion}` : ''} is running, but OpenCode is not ready yet.`
      : 'The OpenChamber gateway did not report a healthy OpenCode service.';
  return {
    state: ready ? 'connected' : 'unavailable',
    detail,
    url: typeof window !== 'undefined' ? window.location.origin : null,
    version: asString(infoRecord.version) ?? null,
    pid: asNumber(infoRecord.pid) ?? asNumber(systemRecord.pid) ?? null,
    capabilities,
    checkedAt: now,
    gateway,
  };
}

export function createGatewayHost(options: GatewayHostOptions): ToucanGatewayHostBridge {
  const { runtime } = options;
  const now = runtime.now ?? (() => Date.now());
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let disposeEvents: (() => void) | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let streamStarted = false;
  let seq = 0;
  let pending: WireEvent[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let lastConnectionState = '';

  const emit = (name: string, payload: unknown) => {
    const set = listeners.get(name);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(payload);
      } catch {
        // A broken listener must not stop the host bridge.
      }
    }
  };

  const emitConnection = (state: string, detail: string) => {
    const key = `${state}:${detail}`;
    if (state !== 'reconnecting' && key === lastConnectionState) return;
    lastConnectionState = key;
    emit('opencode:connection', { state, detail, at: now() });
  };

  const flushEvents = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pending.length === 0) return;
    const events = pending;
    pending = [];
    seq += 1;
    emit('opencode:events', { seq, at: now(), events });
  };

  const queueEvent = (event: WireEvent) => {
    pending.push(event);
    if (flushTimer !== null) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushEvents();
    }, 16);
  };

  const ensureStream = () => {
    if (!options.eventStream || streamStarted) return;
    streamStarted = true;
    let cursor: string | undefined;
    const connect = () => {
      disposeEvents = options.eventStream?.(
        {
          onFrame: (frame) => {
            switch (frame.type) {
              case 'ready':
                if (frame.replayReset) cursor = undefined;
                if (frame.replayed !== true && frame.cursor) cursor = frame.cursor;
                emitConnection('ready', 'Connected to the OpenChamber event stream.');
                break;
              case 'event': {
                if (frame.eventId) cursor = frame.eventId;
                if (isRecord(frame.payload)) queueEvent(frame.payload as WireEvent);
                break;
              }
              case 'upstream-unavailable':
                flushEvents();
                emitConnection('unavailable', 'OpenCode event stream is unavailable.');
                break;
              case 'error':
                flushEvents();
                emitConnection('reconnecting', frame.message || 'OpenChamber event stream error.');
                disposeEvents?.();
                disposeEvents = null;
                scheduleReconnect();
                break;
              case 'backpressure':
                flushEvents();
                break;
              default:
                break;
            }
          },
          onError: (detail) => {
            flushEvents();
            emitConnection('reconnecting', detail);
          },
          onClose: (detail) => {
            flushEvents();
            emitConnection('reconnecting', detail);
            scheduleReconnect();
          },
        },
        cursor,
      ) ?? null;
    };
    const scheduleReconnect = () => {
      if (reconnectTimer !== null || !streamStarted) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!streamStarted) return;
        disposeEvents?.();
        disposeEvents = null;
        connect();
      }, 1500);
    };
    connect();
  };

  const requestStatus = async (): Promise<ServerStatus> => {
    const [health, info, system] = await Promise.allSettled([
      runtime.requestJson('/health'),
      runtime.requestJson('/api/info'),
      runtime.requestJson('/api/system/info'),
    ]);
    if (health.status === 'rejected' && info.status === 'rejected' && system.status === 'rejected') {
      const reason = thrownMessage(health.reason);
      return {
        state: 'unavailable',
        detail: `The OpenChamber gateway is unreachable${reason ? `: ${reason}` : '.'}`,
        url: typeof window !== 'undefined' ? window.location.origin : null,
        version: null,
        pid: null,
        capabilities: null,
        checkedAt: now(),
      };
    }
    return statusFromParts(
      health.status === 'fulfilled' ? health.value : null,
      info.status === 'fulfilled' ? info.value : null,
      system.status === 'fulfilled' ? system.value : null,
      options.gatewayVersion ?? runtime.version,
      now(),
    );
  };

  const hostBridge: ToucanGatewayHostBridge = {
    surface: 'gateway',
    windowControls: false,
    async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      const safeParams = isRecord(params) ? params : {};
      switch (method) {
        case 'host.info': {
          const info: HostInfo = {
            ...TOUCAN_GATEWAY_INFO,
            version: runtime.version ?? '0.1.0',
            platform: runtime.platform ?? (typeof navigator !== 'undefined' ? navigator.platform : 'web'),
            gatewayVersion: options.gatewayVersion ?? null,
          };
          return info as T;
        }
        case 'server.status':
          return (await requestStatus()) as T;
        case 'opencode.events.start':
          ensureStream();
          return { ok: true } as T;
        case 'opencode.projects.discover':
          return (await dispatchProjectsDiscover(runtime)) as T;
        case 'window.control':
          return { ok: false, gateway: true } as T;
        default:
          return (await dispatchGatewayMethod(runtime, method, safeParams)) as T;
      }
    },
    on(name: string, callback: (payload: unknown) => void): () => void {
      let set = listeners.get(name);
      if (!set) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(callback);
      return () => {
        set?.delete(callback);
        if (set && set.size === 0) listeners.delete(name);
      };
    },
    dispose() {
      streamStarted = false;
      if (flushTimer !== null) clearTimeout(flushTimer);
      flushTimer = null;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      pending = [];
      disposeEvents?.();
      disposeEvents = null;
      listeners.clear();
    },
  };
  return hostBridge;
}

export function statusFromGatewayParts(
  health: unknown,
  info: unknown,
  system: unknown,
  fallbackVersion: string | undefined,
  now = Date.now(),
): ServerStatus {
  return statusFromParts(health, info, system, fallbackVersion, now);
}
