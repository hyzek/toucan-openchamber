import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { CommandPalette } from './CommandPalette';
import { Composer } from './Composer';
import { Home } from './Home';
import { NewProjectDialog } from './NewProjectDialog';
import { ChangesPage } from './pages/ChangesPage';
import { StatsPage } from './pages/StatsPage';
import { UnderConstructionPage } from './pages/UnderConstructionPage';
import { SettingsSheet } from './SettingsSheet';
import { Sidebar } from './Sidebar';
import { SummaryPanel } from './SummaryPanel';
import { Thread } from './Thread';
import {
  ResizeHandles,
  Titlebar,
  type TitlebarChat,
} from './Titlebar';
import { Toast } from './Toasts';
import { ACCENT_IDS } from '../lib/accents';
import { getHostInfo, host } from '../lib/bridge';
import { mergeDiscoveredProjects } from '../lib/opencode/discover';
import type { PaletteCommand } from '../lib/commands';
import type { StatsRange } from '../data/stats';
import { titleFromPrompt } from '../lib/format';
import { usePersistedPreference, useStoredState } from '../lib/persist';
import { useServerStatus } from '../lib/useServerStatus';
import { opencodeClient } from '../lib/opencode/client';
import {
  applySessionEvent,
  createEventContext,
  mergeEffects,
  type EventContext,
  type SessionEffects,
} from '../lib/opencode/events';
import { mapLiveStatsDataset, statsRangeBounds, statsTimeZone } from '../lib/opencode/stats';
import {
  emptyLiveSession,
  effortLabelForVariant,
  formAnswerFromQuestion,
  makeLiveSession,
  mapAgents,
  mapContextUsage,
  mapDiffEntries,
  mapMcpServers,
  mapModels,
  mapTranscript,
  mapUsageLimits,
  modelRefFor,
  permissionReplyFromQuestion,
  questionsFromForm,
  questionFromPermission,
  type TranscriptLabels,
} from '../lib/opencode/mapping';
import type {
  ConnectionFrame,
  EventBatch,
  LiveCatalog,
  LiveStats,
  WireEvent,
  WireForm,
  WireInboxItem,
  WireMessage,
  WirePermission,
  WireProjectEnsure,
  WireSessionInfo,
} from '../lib/opencode/wire';
import type {
  AccentColor,
  AppView,
  AssistantMessage,
  ChangedFile,
  ChangesFixture,
  ComposerAttachment,
  ComposerMode,
  ContextFixture,
  DemoSession,
  Effort,
  HostInfo,
  Message,
  MotionPref,
  Project,
  QueuedPrompt,
  QuestionAnswer,
  QuestionPart,
  Theme,
  ToastMessage,
  ToastTone,
  UserMessage,
  Worktree,
} from '../types';

const THEMES = ['ink', 'paper'] as const;
const MOTIONS = ['full', 'reduced'] as const;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
const SIDEBAR_DEFAULT_WIDTH = 280;
const SUMMARY_MIN_WIDTH = 240;
const SUMMARY_MAX_WIDTH = 480;
const SUMMARY_DEFAULT_WIDTH = 300;

function isValidSidebarWidth(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= SIDEBAR_MIN_WIDTH &&
    value <= SIDEBAR_MAX_WIDTH
  );
}

function isValidSummaryWidth(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= SUMMARY_MIN_WIDTH &&
    value <= SUMMARY_MAX_WIDTH
  );
}

function clampSidebarWidth(value: number): number {
  const viewportMax =
    typeof window === 'undefined'
      ? SIDEBAR_MAX_WIDTH
      : Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, window.innerWidth - 560));
  return Math.round(Math.min(Math.max(value, SIDEBAR_MIN_WIDTH), viewportMax));
}

function clampSummaryWidth(value: number): number {
  const viewportMax =
    typeof window === 'undefined'
      ? SUMMARY_MAX_WIDTH
      : Math.max(SUMMARY_MIN_WIDTH, Math.min(SUMMARY_MAX_WIDTH, window.innerWidth - 640));
  return Math.round(Math.min(Math.max(value, SUMMARY_MIN_WIDTH), viewportMax));
}

function isProjectList(value: unknown): value is Project[] {
  if (!Array.isArray(value)) return false;
  return value.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const project = entry as Record<string, unknown>;
    return (
      typeof project.id === 'string' &&
      typeof project.name === 'string' &&
      typeof project.glyph === 'string' &&
      typeof project.branch === 'string' &&
      typeof project.path === 'string'
    );
  });
}

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^[a-z_]+:\s*/, '');
}

function normalizePath(value: string): string {
  return value.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function compactText(value: string, max = 60): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function resolveBranchFromEnsure(result: WireProjectEnsure): string {
  return result.vcs.branch?.current || result.vcs.branch?.default || '';
}

function worktreesFromEnsure(
  projectId: string,
  projectPath: string,
  branch: string,
  result: WireProjectEnsure,
): Worktree[] {
  const mainPath = result.project.canonical || result.directory || projectPath;
  const list: Worktree[] = [
    {
      id: `${projectId}-main`,
      branch: resolveBranchFromEnsure(result) || branch || 'main',
      path: mainPath,
      strategy: 'main',
    },
  ];
  for (const entry of result.worktrees) {
    if (!entry.directory) continue;
    if (normalizePath(entry.directory) === normalizePath(mainPath)) continue;
    const fallback = entry.directory.split(/[\\/]/).filter(Boolean).pop() || 'worktree';
    list.push({
      id: `${projectId}-${entry.directory}`,
      branch: entry.branch || fallback,
      path: entry.directory,
      strategy: entry.strategy ?? undefined,
    });
  }
  return list;
}

function aggregateChanges(messages: Message[]): ChangesFixture {
  const byPath = new Map<string, ChangedFile>();
  for (const message of messages) {
    if (message.role !== 'assistant' || !message.changes) continue;
    for (const file of message.changes.files) {
      byPath.set(file.path, file);
    }
  }
  return { files: Array.from(byPath.values()) };
}

function mergeInboxIntoSession(
  session: DemoSession,
  inbox: WireInboxItem[],
  messages: Message[],
): { messages: Message[]; queue: QueuedPrompt[] } {
  const nextMessages = [...messages];
  const queue: QueuedPrompt[] = [];
  for (const item of inbox) {
    if (item.type !== 'user' || !item.text) continue;
    if (item.delivery === 'queue') {
      queue.push({ id: item.id, text: item.text });
    } else if (!nextMessages.some((message) => message.id === item.id)) {
      nextMessages.push({
        id: item.id,
        role: 'user',
        text: item.text,
        pending: session.status === 'active',
      });
    }
  }
  return { messages: nextMessages, queue };
}

function attachPendingQuestions(messages: Message[], questions: QuestionPart[]): Message[] {
  if (questions.length === 0) return messages;
  const next = [...messages];
  let index = -1;
  for (let cursor = next.length - 1; cursor >= 0; cursor -= 1) {
    if (next[cursor].role === 'assistant') {
      index = cursor;
      break;
    }
  }
  const fresh = questions.filter((question) => {
    for (const message of next) {
      if (
        message.role === 'assistant' &&
        message.parts.some((part) => part.kind === 'question' && part.id === question.id)
      ) {
        return false;
      }
    }
    return true;
  });
  if (fresh.length === 0) return messages;
  if (index < 0) {
    next.push({
      id: `pending-${fresh[0].id}`,
      role: 'assistant',
      meta: 'OpenCode',
      time: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      parts: fresh,
    });
  } else {
    const message = next[index];
    if (message.role === 'assistant') {
      next[index] = { ...message, parts: [...message.parts, ...fresh] };
    }
  }
  return next;
}

function markRunningTurn(messages: Message[], startedAt?: number): Message[] {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'assistant') continue;
    const lastPart = message.parts[message.parts.length - 1];
    const hasFinalText =
      lastPart?.kind === 'text' && lastPart.text.trim().length > 0;
    const runningTool =
      lastPart?.kind === 'tools'
        ? [...lastPart.items].reverse().find((item) => item.status === 'running')
        : undefined;
    let activity = 'Thinking';
    let activityDetail = '';
    if (hasFinalText) {
      activity = 'Working';
    } else if (runningTool) {
      if (runningTool.kind === 'run') {
        activity = 'Waiting for shell';
        activityDetail = compactText(runningTool.target);
      } else if (runningTool.kind === 'read') {
        activity = 'Working';
        activityDetail = `Reading ${compactText(runningTool.target, 44)}`;
      } else if (runningTool.kind === 'edit') {
        activity = 'Working';
        activityDetail = `Editing ${compactText(runningTool.target, 44)}`;
      } else if (runningTool.kind === 'search') {
        activity = 'Working';
        activityDetail = `Searching ${compactText(runningTool.target, 40)}`;
      }
    }
    const copy = [...messages];
    copy[index] = {
      ...message,
      running: true,
      startedAt: message.startedAt ?? startedAt ?? Date.now(),
      activity,
      activityDetail,
    };
    return copy;
  }
  return messages;
}

function parseSlashCommand(
  text: string,
  commands: string[],
): { name: string; args: string } | null {
  if (!text.startsWith('/') || text.startsWith('//')) return null;
  const match = /^\/([A-Za-z0-9_.-]+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return null;
  const name = match[1];
  if (!commands.includes(name)) return null;
  return { name, args: match[2]?.trim() ?? '' };
}

function parseShellCommand(text: string): string | null {
  if (!text.startsWith('!') || text.startsWith('!!')) return null;
  const command = text.slice(1).trim();
  return command.length > 0 ? command : null;
}

function iconGlyph(name: string): string {
  const clean = name.trim();
  return clean ? clean.charAt(0).toUpperCase() : 'P';
}

function localClock(epochMs?: number): string | undefined {
  if (!epochMs) return undefined;
  return new Date(epochMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function LiveStudio() {
  const [theme, setTheme] = usePersistedPreference<Theme>('toucan.theme', THEMES, 'ink');
  const [accent, setAccent] = usePersistedPreference<AccentColor>(
    'toucan.accent',
    ACCENT_IDS,
    'clay',
  );
  const [motion, setMotion] = usePersistedPreference<MotionPref>(
    'toucan.motion',
    MOTIONS,
    'full',
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useStoredState<number>(
    'toucan.sidebarWidth',
    SIDEBAR_DEFAULT_WIDTH,
    isValidSidebarWidth,
  );
  const [summaryWidth, setSummaryWidth] = useStoredState<number>(
    'toucan.summaryWidth',
    SUMMARY_DEFAULT_WIDTH,
    isValidSummaryWidth,
  );
  const [projects, setProjects] = useStoredState<Project[]>(
    'toucan.projects',
    [],
    isProjectList,
  );
  const [selectedProjectId, setSelectedProjectId] = useStoredState<string>(
    'toucan.selectedProject',
    '',
    (value): value is string => typeof value === 'string',
  );
  const [worktrees, setWorktrees] = useState<Record<string, Worktree[]>>({});
  const [sessions, setSessions] = useState<DemoSession[]>(() => [
    emptyLiveSession('new-initial', { agentId: 'build' }),
  ]);
  const [activeId, setActiveId] = useState('new-initial');
  const [mode, setMode] = useState<ComposerMode>('code');
  const [view, setView] = useState<AppView>('session');
  const [changesFileId, setChangesFileId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [info, setInfo] = useState<HostInfo | null>(null);
  const [catalog, setCatalog] = useState<LiveCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [, setConnection] = useState<ConnectionFrame | null>(null);
  const [statsRange, setStatsRange] = useState<StatsRange>('30d');
  const [statsRaw, setStatsRaw] = useState<LiveStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const statsToken = useRef(0);

  const { status: server, refreshing: serverRefreshing, refresh: refreshServer } =
    useServerStatus();
  const connected = server?.state === 'connected';

  const toastTimer = useRef<number | null>(null);
  const enteringTimer = useRef<number | null>(null);
  const sendFlip = useRef<{ sessionId: string; startTop: number } | null>(null);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const worktreesRef = useRef(worktrees);
  worktreesRef.current = worktrees;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const composerTextRef = useRef(composerText);
  composerTextRef.current = composerText;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const connectedRef = useRef(connected);
  connectedRef.current = connected;
  const chatCounter = useRef(1);
  const attachmentCounter = useRef(1);
  const sendCounter = useRef(1);
  const detailTokens = useRef<Record<string, number>>({});
  const eventContextRef = useRef<EventContext>(createEventContext());
  const connectionRef = useRef<ConnectionFrame | null>(null);
  const ensureTokenRef = useRef(0);
  const syncTokenRef = useRef(0);
  const catalogTokenRef = useRef(0);
  const mcpTokenRef = useRef(0);
  const lastSyncErrorRef = useRef<string | null>(null);
  const ensureAllRef = useRef<() => Promise<void>>(async () => undefined);
  const loadSessionDetailsRef = useRef<
    ((sessionId: string, opts?: { quiet?: boolean }) => Promise<void>) | null
  >(null);
  const refreshCatalogRef = useRef<
    ((directory: string | null, opts?: { quiet?: boolean }) => Promise<void>) | null
  >(null);
  const refreshUsageRef = useRef<(() => Promise<void>) | null>(null);
  const refreshDiffRef = useRef<((sessionId: string) => Promise<void>) | null>(null);
  const syncSessionsRef = useRef<(() => Promise<void>) | null>(null);
  const refreshMcpRef = useRef<(() => Promise<void>) | null>(null);
  const ensureDraftRef = useRef<() => DemoSession>(() => sessionsRef.current[0]);
  const eventHandlerRef = useRef<(batch: EventBatch) => void>(() => undefined);
  const connectionHandlerRef = useRef<(frame: ConnectionFrame) => void>(() => undefined);
  const detailTimers = useRef<Record<string, number>>({});
  const diffTimers = useRef<Record<string, number>>({});
  const listTimer = useRef<number | null>(null);
  const usageTimer = useRef<number | null>(null);
  const catalogTimer = useRef<number | null>(null);
  const mcpTimer = useRef<number | null>(null);

  const activeSession = sessions.find((session) => session.id === activeId) ?? sessions[0];
  const pending = activeSession?.status === 'active';
  const isHome = view === 'session' && Boolean(activeSession?.isNew);
  const showSummary =
    view === 'session' &&
    mode === 'code' &&
    activeSession !== undefined &&
    !activeSession.isNew &&
    summaryOpen;

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? projects[0] ?? null,
    [projects, selectedProjectId],
  );

  const models = useMemo(() => (catalog ? mapModels(catalog) : []), [catalog]);
  const agents = useMemo(() => (catalog ? mapAgents(catalog) : []), [catalog]);
  const mcpServers = useMemo(
    () => (catalog ? mapMcpServers(catalog) : []),
    [catalog],
  );
  const usageFixture = useMemo(
    () => mapUsageLimits(catalog?.usageLimits ?? null),
    [catalog?.usageLimits],
  );
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const mcpServersRef = useRef(mcpServers);
  mcpServersRef.current = mcpServers;

  const draftProject = useMemo(() => {
    if (!activeSession) return selectedProject;
    if (!activeSession.isNew) {
      return projects.find((project) => project.id === activeSession.projectId) ?? selectedProject;
    }
    return (
      projects.find((project) => project.id === activeSession.projectId) ??
      selectedProject ??
      null
    );
  }, [activeSession, projects, selectedProject]);

  const catalogDirectory = useMemo(() => {
    if (!activeSession) return null;
    const sessionDirectory = activeSession.live?.directory;
    if (activeSession.isNew) {
      return (
        sessionDirectory ||
        draftProject?.live?.canonical ||
        draftProject?.path ||
        null
      );
    }
    return sessionDirectory || draftProject?.live?.canonical || draftProject?.path || null;
  }, [activeSession, draftProject]);
  const catalogDirectoryRef = useRef(catalogDirectory);
  catalogDirectoryRef.current = catalogDirectory;

  const transcriptLabels = useMemo<TranscriptLabels>(() => {
    const byModel = new Map(models.map((model) => [model.id, model]));
    const byAgent = new Map(agents.map((agent) => [agent.id, agent]));
    return {
      modelName: (ref) => {
        if (!ref) return 'Assistant';
        const model = byModel.get(`${ref.providerID}/${ref.id}`);
        return model?.name ?? ref.id;
      },
      agentName: (agentId) => (agentId ? byAgent.get(agentId)?.name ?? agentId : undefined),
      variantName: (variant) => (variant ? effortLabelForVariant(variant) : undefined),
    };
  }, [models, agents]);
  const transcriptLabelsRef = useRef(transcriptLabels);
  transcriptLabelsRef.current = transcriptLabels;
  eventContextRef.current.labels = transcriptLabels;

  const activeModelOption =
    models.find((model) => model.id === activeSession?.modelId) ?? models[0];
  const activeAgentId =
    activeSession?.agentId ||
    agents.find((agent) => agent.id === 'build')?.id ||
    agents[0]?.id ||
    'build';
  const activeEffort: Effort =
    activeSession?.effort ?? activeModelOption?.variant ?? 'High';

  const notify = useCallback((text: string, tone: ToastTone = 'neutral') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const focusComposer = useCallback((delay = 40) => {
    window.setTimeout(() => {
      window.dispatchEvent(new Event('toucan:focus-composer'));
    }, delay);
  }, []);

  const commitSessions = useCallback((next: DemoSession[]) => {
    sessionsRef.current = next;
    setSessions(next);
  }, []);

  const updateSession = useCallback(
    (sessionId: string, updater: (session: DemoSession) => DemoSession) => {
      let changed = false;
      const next = sessionsRef.current.map((session) => {
        if (session.id !== sessionId) return session;
        const updated = updater(session);
        if (updated !== session) changed = true;
        return updated;
      });
      if (changed) commitSessions(next);
    },
    [commitSessions],
  );

  const makeDraft = useCallback(
    (project?: Project | null): DemoSession => {
      const id = `new-${Date.now()}-${chatCounter.current++}`;
      const chosen = project ?? projectsRef.current.find((item) => item.id === selectedProjectIdRef.current) ?? projectsRef.current[0] ?? null;
      const worktreeList = chosen ? worktreesRef.current[chosen.id] ?? [] : [];
      const mainPath = worktreeList[0]?.path || chosen?.live?.canonical || chosen?.path;
      const modelId = activeModelOption?.id ?? '';
      const effort = activeModelOption?.variant ?? 'High';
      return emptyLiveSession(id, {
        projectId: chosen?.id,
        branch: worktreeList[0]?.branch || chosen?.branch || 'main',
        directory: mainPath,
        agentId:
          agentsRef.current.find((agent) => agent.id === 'build')?.id ??
          agentsRef.current[0]?.id ??
          'build',
        modelId,
        effort,
      });
    },
    [activeModelOption],
  );
  ensureDraftRef.current = () => makeDraft();

  /* ------------------------------------------------------------------ */
  /* Data loading                                                        */
  /* ------------------------------------------------------------------ */

  const refreshCatalog = useCallback(async (
    directory: string | null,
    opts: { quiet?: boolean } = {},
  ) => {
    const token = ++catalogTokenRef.current;
    if (!opts.quiet || catalogRef.current === null) setCatalogLoading(true);
    try {
      const next = await opencodeClient.catalog(directory);
      if (token !== catalogTokenRef.current) return;
      setCatalog(next);
    } catch (error) {
      if (token === catalogTokenRef.current && !opts.quiet) {
        notify(`Could not load OpenCode catalog: ${errorText(error)}`, 'warning');
      }
    } finally {
      if (token === catalogTokenRef.current) setCatalogLoading(false);
    }
  }, [notify]);
  refreshCatalogRef.current = refreshCatalog;

  const refreshUsage = useCallback(async () => {
    try {
      const limits = await opencodeClient.usageLimits(catalogDirectoryRef.current);
      setCatalog((previous) =>
        previous ? { ...previous, usageLimits: limits } : previous,
      );
    } catch {
      // Usage limits are optional; keep the last known values.
    }
  }, []);
  refreshUsageRef.current = refreshUsage;

  const refreshMcp = useCallback(async () => {
    const token = ++mcpTokenRef.current;
    try {
      const response = await opencodeClient.mcpRefresh(catalogDirectoryRef.current);
      if (token !== mcpTokenRef.current) return;
      setCatalog((previous) =>
        previous ? { ...previous, mcp: response.mcp } : previous,
      );
    } catch {
      // The next catalog refresh will catch up.
    }
  }, []);
  refreshMcpRef.current = refreshMcp;

  const refreshSessionDiff = useCallback(
    async (sessionId: string) => {
      try {
        const response = await opencodeClient.sessionDiff(sessionId);
        const mapped = mapDiffEntries(response.data ?? []);
        updateSession(sessionId, (session) => {
          const changes = mapped.files.length > 0 ? mapped : aggregateChanges(session.messages);
          if (changes.files.length === 0 && session.changes.files.length === 0) return session;
          return { ...session, changes };
        });
      } catch {
        // Keep the last known changes when the read fails.
      }
    },
    [updateSession],
  );
  refreshDiffRef.current = refreshSessionDiff;

  const loadSessionDetails = useCallback(
    async (sessionId: string, opts: { quiet?: boolean } = {}) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      if (!session || session.isNew || !session.live) return;
      const token = (detailTokens.current[sessionId] ?? 0) + 1;
      detailTokens.current[sessionId] = token;
      const directory = session.live.directory;
      try {
        const [messagesResult, diffResult, contextResult, inboxResult, formsResult, permissionsResult] =
          await Promise.allSettled([
            opencodeClient.sessionMessages(sessionId),
            opencodeClient.sessionDiff(sessionId),
            opencodeClient.sessionContext(sessionId),
            opencodeClient.inboxList(sessionId),
            opencodeClient.formsList(sessionId),
            opencodeClient.permissionsList(sessionId),
          ]);
        if (detailTokens.current[sessionId] !== token) return;
        if (messagesResult.status !== 'fulfilled') {
          throw messagesResult.reason;
        }
        const mapped = mapTranscript(
          messagesResult.value.data as WireMessage[],
          directory,
          transcriptLabelsRef.current,
        );
        let messages = mapped.messages;
        const forms: WireForm[] =
          formsResult.status === 'fulfilled' ? formsResult.value.data ?? [] : [];
        const permissions: WirePermission[] =
          permissionsResult.status === 'fulfilled' ? permissionsResult.value.data ?? [] : [];
        const questions: QuestionPart[] = [
          ...forms.flatMap(questionsFromForm),
          ...permissions.map(questionFromPermission),
        ];
        messages = attachPendingQuestions(messages, questions);
        const inbox: WireInboxItem[] =
          inboxResult.status === 'fulfilled' ? inboxResult.value.data ?? [] : [];
        const current = sessionsRef.current.find((item) => item.id === sessionId) ?? session;
        const inboxMerged = mergeInboxIntoSession(current, inbox, messages);
        messages = inboxMerged.messages;
        const running = current.status === 'active';
        if (running) {
          messages = markRunningTurn(messages, current.live?.busyAt);
        }
        const diffChanges =
          diffResult.status === 'fulfilled'
            ? mapDiffEntries(diffResult.value.data ?? [])
            : current.changes;
        const changes =
          diffChanges.files.length > 0 ? diffChanges : aggregateChanges(messages);
        const context: ContextFixture =
          contextResult.status === 'fulfilled'
            ? mapContextUsage(contextResult.value?.data ?? null)
            : current.context;
        updateSession(sessionId, (existing) => ({
          ...existing,
          messages,
          plan: mapped.plan,
          changes,
          context,
          queue: inboxMerged.queue,
          modelId:
            existing.modelId ||
            (mapped.lastModel
              ? `${mapped.lastModel.providerID}/${mapped.lastModel.id}`
              : existing.modelId),
          effort:
            existing.effort ??
            (mapped.lastModel?.variant
              ? effortLabelForVariant(mapped.lastModel.variant)
              : existing.effort),
          agentId:
            existing.agentId && existing.agentId !== 'build'
              ? existing.agentId
              : mapped.lastAgent ?? existing.agentId,
          live: { ...existing.live!, transcriptLoaded: true },
        }));
      } catch (error) {
        if (detailTokens.current[sessionId] !== token) return;
        if (!opts.quiet) {
          notify(`Could not load session: ${errorText(error)}`, 'warning');
        }
      }
    },
    [notify, updateSession],
  );
  loadSessionDetailsRef.current = loadSessionDetails;

  const syncSessions = useCallback(async () => {
    const token = ++syncTokenRef.current;
    const currentProjects = projectsRef.current;
    const ensuredProjects = currentProjects.filter((project) => project.live?.projectId);
    if (ensuredProjects.length === 0) {
      const prev = sessionsRef.current;
      if (!prev.some((session) => session.isNew)) {
        const draft = ensureDraftRef.current();
        commitSessions([draft, ...prev]);
        activeIdRef.current = draft.id;
        setActiveId(draft.id);
      }
      return;
    }
    let activeMap: Record<string, { type?: string }> = {};
    try {
      const activeResponse = await opencodeClient.activeSessions();
      activeMap = activeResponse.data ?? {};
    } catch {
      activeMap = {};
    }
    const lists = await Promise.all(
      ensuredProjects.map(async (project) => {
        try {
          const response = await opencodeClient.sessionsList({
            projectID: project.live!.projectId,
          });
          return { project, sessions: response.data ?? [] };
        } catch {
          return { project, sessions: [] as WireSessionInfo[] };
        }
      }),
    );
    if (token !== syncTokenRef.current) return;
    ensureTokenRef.current = Math.max(ensureTokenRef.current, token);
    const now = Date.now();
    const mapped: DemoSession[] = [];
    for (const { project, sessions: list } of lists) {
      const currentProject = projectsRef.current.find((entry) => entry.id === project.id) ?? project;
      const worktreeList = worktreesRef.current[currentProject.id] ?? [];
      for (const info of list) {
        if (info.parentID) continue;
        const directory = info.location?.directory ?? currentProject.live?.canonical ?? currentProject.path;
        const worktree = worktreeList.find(
          (entry) => normalizePath(entry.path) === normalizePath(directory),
        );
        const branch = worktree?.branch || currentProject.branch || 'main';
        const modelId = info.model ? `${info.model.providerID}/${info.model.id}` : '';
        const effort = info.model?.variant
          ? effortLabelForVariant(info.model.variant)
          : undefined;
        const running = Boolean(activeMap[info.id]);
        mapped.push(
          makeLiveSession(info, {
            projectId: currentProject.id,
            branch,
            running,
            modelId,
            agentId: info.agent ?? 'build',
            effort,
          }),
        );
      }
    }
    const previous = sessionsRef.current;
    // Newest live sessions first so a freshly created chat lands at the top of
    // Chats even when its project was added later than the others.
    mapped.sort((left, right) => (right.live?.updatedAt ?? 0) - (left.live?.updatedAt ?? 0));
    const previousById = new Map(
      previous.filter((session) => !session.isNew).map((session) => [session.id, session]),
    );
    const runningChanges: string[] = [];
    const merged = mapped.map((session) => {
      const old = previousById.get(session.id);
      const keepLiveState =
        old &&
        (old.live?.transcriptLoaded ||
          old.messages.length > 0 ||
          old.status === 'active' ||
          session.status === 'active');
      if (!old || !keepLiveState) return session;
      if (old.status === 'active' && session.status !== 'active' && old.live?.transcriptLoaded) {
        runningChanges.push(session.id);
      }
      return {
        ...old,
        title: session.title,
        branch: session.branch,
        projectId: session.projectId,
        status: session.status,
        updatedLabel: session.updatedLabel || old.updatedLabel,
        finished: session.finished,
        agentId: old.agentId || session.agentId,
        modelId: old.modelId || session.modelId,
        effort: old.effort ?? session.effort,
        live: {
          ...old.live,
          ...session.live,
          transcriptLoaded: Boolean(old.live?.transcriptLoaded),
        },
      } as DemoSession;
    });
    let draft = previous.find((session) => session.isNew);
    if (!draft) {
      draft = ensureDraftRef.current();
    }
    const next = [draft, ...merged];
    commitSessions(next);
    if (runningChanges.length > 0) {
      for (const id of runningChanges) {
        window.setTimeout(() => {
          void loadSessionDetailsRef.current?.(id, { quiet: true });
        }, 60);
      }
    }
    if (!next.some((session) => session.id === activeIdRef.current)) {
      activeIdRef.current = draft.id;
      setActiveId(draft.id);
    }
    void now;
  }, [commitSessions]);
  syncSessionsRef.current = syncSessions;

  const ensureAll = useCallback(async () => {
    const token = ++ensureTokenRef.current;
    if (host.gateway) {
      try {
        const discovered = await opencodeClient.discoverProjects();
        if (token !== ensureTokenRef.current) return;
        const merged = mergeDiscoveredProjects({
          projects: projectsRef.current,
          worktrees: worktreesRef.current,
          selectedProjectId: selectedProjectIdRef.current,
          discovered: discovered.data ?? [],
          activePath: discovered.activePath,
        });
        if (merged.changed) {
          projectsRef.current = merged.projects;
          worktreesRef.current = merged.worktrees;
          setProjects(merged.projects);
          setWorktrees(merged.worktrees);
          if (merged.selectedProjectId !== selectedProjectIdRef.current) {
            selectedProjectIdRef.current = merged.selectedProjectId;
            setSelectedProjectId(merged.selectedProjectId);
          }
        }
      } catch {
        // Workspace discovery is best-effort; locally added projects still sync.
      }
    }
    const currentProjects = projectsRef.current;
    const results = await Promise.all(
      currentProjects.map(async (project) => {
        try {
          const result = await opencodeClient.projectEnsure(project.path);
          return { project, result, error: null as string | null };
        } catch (error) {
          return { project, result: null, error: errorText(error) };
        }
      }),
    );
    if (token !== ensureTokenRef.current) return;
    let nextProjects = projectsRef.current;
    const nextWorktrees = { ...worktreesRef.current };
    let changed = false;
    let firstError: string | null = null;
    for (const entry of results) {
      if (entry.error || !entry.result) {
        firstError = firstError ?? entry.error;
        continue;
      }
      const result = entry.result;
      const canonical = result.project.canonical || result.directory || entry.project.path;
      const branch =
        resolveBranchFromEnsure(result) ||
        entry.project.branch ||
        'main';
      const updated: Project = {
        ...entry.project,
        branch,
        path: canonical,
        live: {
          projectId: result.project.id,
          canonical,
          vcs: result.vcs.provider,
        },
      };
      if (
        updated.branch !== entry.project.branch ||
        updated.path !== entry.project.path ||
        updated.live?.projectId !== entry.project.live?.projectId
      ) {
        nextProjects = nextProjects.map((project) =>
          project.id === entry.project.id ? updated : project,
        );
        changed = true;
      }
      nextWorktrees[entry.project.id] = worktreesFromEnsure(
        entry.project.id,
        canonical,
        branch,
        result,
      );
    }
    if (changed) {
      projectsRef.current = nextProjects;
      setProjects(nextProjects);
    }
    worktreesRef.current = nextWorktrees;
    setWorktrees(nextWorktrees);
    if (firstError) {
      if (lastSyncErrorRef.current !== firstError) {
        lastSyncErrorRef.current = firstError;
        notify(`OpenCode project sync: ${firstError}`, 'warning');
      }
    } else {
      lastSyncErrorRef.current = null;
    }
    await syncSessionsRef.current?.();
  }, [notify, setProjects, setSelectedProjectId]);
  ensureAllRef.current = ensureAll;

  const scheduleDetails = useCallback((sessionId: string, delay = 80) => {
    const existing = detailTimers.current[sessionId];
    if (existing) window.clearTimeout(existing);
    detailTimers.current[sessionId] = window.setTimeout(() => {
      delete detailTimers.current[sessionId];
      void loadSessionDetailsRef.current?.(sessionId, { quiet: true });
    }, delay);
  }, []);

  const scheduleDiffRefresh = useCallback((sessionId: string, delay = 140) => {
    const existing = diffTimers.current[sessionId];
    if (existing) window.clearTimeout(existing);
    diffTimers.current[sessionId] = window.setTimeout(() => {
      delete diffTimers.current[sessionId];
      void refreshDiffRef.current?.(sessionId);
    }, delay);
  }, []);

  const scheduleList = useCallback((delay = 150) => {
    if (listTimer.current !== null) window.clearTimeout(listTimer.current);
    listTimer.current = window.setTimeout(() => {
      listTimer.current = null;
      void syncSessionsRef.current?.();
    }, delay);
  }, []);

  const scheduleUsage = useCallback((delay = 320) => {
    if (usageTimer.current !== null) window.clearTimeout(usageTimer.current);
    usageTimer.current = window.setTimeout(() => {
      usageTimer.current = null;
      void refreshUsageRef.current?.();
    }, delay);
  }, []);

  const scheduleCatalog = useCallback((delay = 380) => {
    if (catalogTimer.current !== null) window.clearTimeout(catalogTimer.current);
    catalogTimer.current = window.setTimeout(() => {
      catalogTimer.current = null;
      void refreshCatalogRef.current?.(catalogDirectoryRef.current, { quiet: true });
    }, delay);
  }, []);

  const scheduleMcp = useCallback((delay = 120) => {
    if (mcpTimer.current !== null) window.clearTimeout(mcpTimer.current);
    mcpTimer.current = window.setTimeout(() => {
      mcpTimer.current = null;
      void refreshMcpRef.current?.();
    }, delay);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Live event handling                                                 */
  /* ------------------------------------------------------------------ */

  const handleEventBatch = useCallback(
    (batch: EventBatch) => {
      let working = sessionsRef.current;
      let changed = false;
      const detailIds = new Set<string>();
      const diffIds = new Set<string>();
      const globalEffects: SessionEffects = {};
      const context = eventContextRef.current;
      for (const event of batch.events) {
        const type = event.type;
        const data = (event.data ?? {}) as Record<string, unknown>;
        if (type === 'session.deleted') {
          const sessionId = typeof data.sessionID === 'string' ? data.sessionID : '';
          if (sessionId) {
            const next = working.filter((session) => session.id !== sessionId);
            if (next.length !== working.length) {
              working = next;
              changed = true;
            }
          }
          continue;
        }
        if (type === 'session.created' || type === 'session.forked') {
          mergeEffects(globalEffects, { refreshList: true });
          continue;
        }
        if (type === 'mcp.status.changed') {
          mergeEffects(globalEffects, { refreshMcp: true });
          continue;
        }
        if (
          type === 'config.updated' ||
          type === 'model.updated' ||
          type === 'agent.updated' ||
          type === 'command.updated' ||
          type === 'skill.updated' ||
          type === 'vcs.branch.updated' ||
          type === 'project.updated' ||
          type === 'worktree.updated' ||
          type === 'worktree.resolved'
        ) {
          mergeEffects(globalEffects, { refreshCatalog: true });
          continue;
        }
        let sessionId = typeof data.sessionID === 'string' ? data.sessionID : '';
        if (!sessionId && type === 'form.created') {
          const form = data.form as Record<string, unknown> | undefined;
          if (form && typeof form.sessionID === 'string') sessionId = form.sessionID;
        }
        if (!sessionId) continue;
        const index = working.findIndex((session) => session.id === sessionId);
        if (index < 0) continue;
        const result = applySessionEvent(working[index], event as WireEvent, context);
        if (result.session !== working[index]) {
          if (!changed) working = [...working];
          working[index] = result.session;
          changed = true;
        }
        mergeEffects(globalEffects, result.effects);
        if (result.effects.refreshDetails) detailIds.add(sessionId);
        if (result.effects.refreshDiff) diffIds.add(sessionId);
      }
      if (changed) {
        sessionsRef.current = working;
        setSessions(working);
      }
      if (!working.some((session) => session.id === activeIdRef.current)) {
        const draft = working.find((session) => session.isNew) ?? working[0];
        if (draft) {
          activeIdRef.current = draft.id;
          setActiveId(draft.id);
          setView('session');
        }
      }
      for (const notification of globalEffects.notify ?? []) {
        notify(notification.text, notification.tone ?? 'neutral');
      }
      for (const id of detailIds) scheduleDetails(id);
      for (const id of diffIds) scheduleDiffRefresh(id);
      if (globalEffects.refreshList) scheduleList();
      if (globalEffects.refreshUsage) scheduleUsage();
      if (globalEffects.refreshCatalog) scheduleCatalog();
      if (globalEffects.refreshMcp) scheduleMcp();
    },
    [notify, scheduleCatalog, scheduleDetails, scheduleDiffRefresh, scheduleList, scheduleMcp, scheduleUsage],
  );
  eventHandlerRef.current = handleEventBatch;

  const handleConnection = useCallback(
    (frame: ConnectionFrame) => {
      const previous = connectionRef.current;
      connectionRef.current = frame;
      setConnection(frame);
      if (frame.state === 'ready') {
        if (previous && previous.state !== 'ready') {
          void ensureAllRef.current();
          void refreshCatalogRef.current?.(catalogDirectoryRef.current, { quiet: true });
          const current = sessionsRef.current.find((session) => session.id === activeIdRef.current);
          if (current && !current.isNew) {
            void loadSessionDetailsRef.current?.(current.id, { quiet: true });
          }
          if (previous.state === 'reconnecting') {
            notify('OpenCode event stream reconnected', 'success');
          }
        }
      } else if (frame.state === 'reconnecting' || frame.state === 'unavailable') {
        if (previous?.state === 'ready') {
          notify(`OpenCode stream ${frame.state}: ${frame.detail}`, 'warning');
        }
      }
    },
    [notify],
  );
  connectionHandlerRef.current = handleConnection;

  /* ------------------------------------------------------------------ */
  /* Global effects                                                      */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'ink' ? '#191919' : '#f1efe9');
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.accent = accent;
  }, [accent]);

  useEffect(() => {
    document.documentElement.dataset.motion = motion;
  }, [motion]);

  useEffect(() => {
    let alive = true;
    getHostInfo()
      .then((next) => {
        if (alive) setInfo(next);
      })
      .catch(() => undefined);
    const offEvents = opencodeClient.onEvents((batch) => eventHandlerRef.current(batch));
    const offConnection = opencodeClient.onConnection((frame) =>
      connectionHandlerRef.current(frame),
    );
    void opencodeClient.eventsStart().catch(() => undefined);
    return () => {
      alive = false;
      offEvents();
      offConnection();
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      if (enteringTimer.current !== null) window.clearTimeout(enteringTimer.current);
      for (const timer of Object.values(detailTimers.current)) window.clearTimeout(timer);
      for (const timer of Object.values(diffTimers.current)) window.clearTimeout(timer);
      if (listTimer.current !== null) window.clearTimeout(listTimer.current);
      if (usageTimer.current !== null) window.clearTimeout(usageTimer.current);
      if (catalogTimer.current !== null) window.clearTimeout(catalogTimer.current);
      if (mcpTimer.current !== null) window.clearTimeout(mcpTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!connected) return;
    void ensureAllRef.current();
  }, [connected]);

  useEffect(() => {
    if (!connected) return;
    void refreshCatalogRef.current?.(catalogDirectory, {
      quiet: catalogRef.current !== null,
    });
  }, [connected, catalogDirectory]);

  useEffect(() => {
    if (projects.length === 0) return;
    if (!projects.some((project) => project.id === selectedProjectId)) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId, setSelectedProjectId]);

  useEffect(() => {
    if (projects.length === 0) return;
    const targetProject =
      projects.find((project) => project.id === selectedProject?.id) ?? projects[0];
    if (!targetProject) return;
    const current = sessionsRef.current.find((session) => session.id === activeIdRef.current);
    if (!current || !current.isNew) return;
    const validProject = projects.find((project) => project.id === current.projectId);
    if (validProject) return;
    const worktreeList = worktreesRef.current[targetProject.id] ?? [];
    const mainPath =
      worktreeList[0]?.path ||
      targetProject.live?.canonical ||
      targetProject.path;
    updateSession(current.id, (session) => ({
      ...session,
      projectId: targetProject.id,
      branch: worktreeList[0]?.branch || targetProject.branch || 'main',
      live: {
        ...(session.live ?? { directory: '' }),
        directory: mainPath,
      },
    }));
  }, [projects, selectedProject, worktrees, setSelectedProjectId, updateSession]);

  useEffect(() => {
    if (!catalog) return;
    if (models.length === 0 && agents.length === 0) return;
    const defaultModel =
      (catalog.defaultModel
        ? models.find(
            (model) =>
              model.live?.providerID === catalog.defaultModel?.providerID &&
              model.live?.modelID === catalog.defaultModel?.id,
          )
        : undefined) ?? models[0];
    setSessions((previous) => {
      let changed = false;
      const next = previous.map((session) => {
        let modelId = session.modelId;
        let effort = session.effort;
        let agentId = session.agentId;
        if (!modelId || (session.isNew && !models.some((model) => model.id === modelId))) {
          const pick = defaultModel ?? models[0];
          modelId = pick?.id ?? modelId;
          effort = pick?.variant ?? effort;
        } else if (!effort) {
          const pick = models.find((model) => model.id === modelId);
          effort = pick?.variant ?? effort;
        }
        if (!agentId || (session.isNew && !agents.some((agent) => agent.id === agentId))) {
          agentId =
            agents.find((agent) => agent.id === 'build')?.id ??
            agents[0]?.id ??
            agentId;
        }
        if (modelId !== session.modelId || effort !== session.effort || agentId !== session.agentId) {
          changed = true;
          return { ...session, modelId, effort, agentId };
        }
        return session;
      });
      if (changed) sessionsRef.current = next;
      return changed ? next : previous;
    });
  }, [catalog, models, agents]);

  // Slide the composer down when a live draft becomes a real session.
  useLayoutEffect(() => {
    const flip = sendFlip.current;
    if (!flip || flip.sessionId !== activeId || activeSession?.isNew) return;
    sendFlip.current = null;
    if (document.documentElement.dataset.motion === 'reduced') return;
    const wrap = document.querySelector<HTMLElement>('.composer-wrap');
    if (!wrap || typeof wrap.animate !== 'function') return;
    const endRect = wrap.getBoundingClientRect();
    const delta = flip.startTop - endRect.top;
    if (Math.abs(delta) < 8) return;
    wrap.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
      { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [activeId, activeSession?.isNew]);

  /* ------------------------------------------------------------------ */
  /* Navigation and session actions                                      */
  /* ------------------------------------------------------------------ */

  const selectSession = useCallback(
    (id: string) => {
      const session = sessionsRef.current.find((item) => item.id === id);
      if (!session) return;
      setActiveId(id);
      activeIdRef.current = id;
      if (session.projectId) setSelectedProjectId(session.projectId);
      setComposerText('');
      setAttachments([]);
      setView('session');
      if (!session.isNew) {
        void loadSessionDetailsRef.current?.(id, { quiet: true });
      }
    },
    [setSelectedProjectId],
  );

  const createSession = useCallback(() => {
    setView('session');
    const draft = sessionsRef.current.find((session) => session.isNew);
    if (draft) {
      if (draft.id !== activeIdRef.current) selectSession(draft.id);
      else focusComposer();
      return;
    }
    const fresh = makeDraft();
    commitSessions([fresh, ...sessionsRef.current]);
    setActiveId(fresh.id);
    activeIdRef.current = fresh.id;
    setComposerText('');
    setAttachments([]);
    focusComposer(60);
  }, [commitSessions, focusComposer, makeDraft, selectSession]);

  const bindDraftToProject = useCallback(
    (project: Project, branch?: string) => {
      const list = worktreesRef.current[project.id] ?? [];
      const chosen =
        (branch ? list.find((worktree) => worktree.branch === branch) : undefined) ??
        list[0];
      const directory =
        chosen?.path ||
        project.live?.canonical ||
        project.path;
      const nextBranch = branch || chosen?.branch || project.branch || 'main';
      setSelectedProjectId(project.id);
      selectedProjectIdRef.current = project.id;
      const draft = sessionsRef.current.find((session) => session.isNew);
      if (draft) {
        updateSession(draft.id, (session) => ({
          ...session,
          projectId: project.id,
          branch: nextBranch,
          live: {
            ...(session.live ?? { directory: '' }),
            directory,
          },
        }));
        setActiveId(draft.id);
        activeIdRef.current = draft.id;
        setComposerText('');
        setAttachments([]);
        focusComposer();
      } else {
        const fresh = emptyLiveSession(`new-${Date.now()}-${chatCounter.current++}`, {
          projectId: project.id,
          branch: nextBranch,
          directory,
          agentId:
            agentsRef.current.find((agent) => agent.id === 'build')?.id ??
            agentsRef.current[0]?.id ??
            'build',
          modelId: activeModelOption?.id ?? '',
          effort: activeModelOption?.variant ?? 'High',
        });
        commitSessions([fresh, ...sessionsRef.current]);
        setActiveId(fresh.id);
        activeIdRef.current = fresh.id;
        focusComposer(60);
      }
    },
    [activeModelOption, commitSessions, focusComposer, setSelectedProjectId, updateSession],
  );

  const startProjectChat = useCallback(
    (projectId: string) => {
      const project = projectsRef.current.find((entry) => entry.id === projectId);
      if (!project) return;
      setMode('code');
      setView('session');
      bindDraftToProject(project);
    },
    [bindDraftToProject],
  );

  const handleDraftProjectChange = useCallback(
    (projectId: string) => {
      const project = projectsRef.current.find((entry) => entry.id === projectId);
      if (!project) return;
      bindDraftToProject(project);
    },
    [bindDraftToProject],
  );

  const handleDraftBranchChange = useCallback(
    (branch: string) => {
      const current = sessionsRef.current.find((session) => session.id === activeIdRef.current);
      if (!current || !current.isNew) return;
      const projectId = current.projectId ?? selectedProjectIdRef.current;
      const list = worktreesRef.current[projectId] ?? [];
      const worktree = list.find((entry) => entry.branch === branch);
      updateSession(current.id, (session) => ({
        ...session,
        branch,
        live: worktree
          ? { ...(session.live ?? { directory: '' }), directory: worktree.path }
          : session.live,
      }));
    },
    [updateSession],
  );

  const handleCreateWorktree = useCallback(() => {
    const current = sessionsRef.current.find((session) => session.id === activeIdRef.current);
    const project =
      projectsRef.current.find((entry) => entry.id === (current?.projectId ?? selectedProjectIdRef.current)) ??
      selectedProject ??
      projectsRef.current[0];
    if (!project) return;
    if (!project.live?.projectId) {
      notify('Add the project folder first so OpenCode can create a worktree.', 'warning');
      return;
    }
    const existing = worktreesRef.current[project.id] ?? [];
    const branches = new Set(existing.map((entry) => entry.branch));
    let counter = existing.length;
    let branch = `worktree-${counter}`;
    while (branches.has(branch)) {
      counter += 1;
      branch = `worktree-${counter}`;
    }
    void (async () => {
      try {
        const createdResponse = await opencodeClient.worktreeCreate({
          projectID: project.live!.projectId,
          name: branch,
        });
        const result = await opencodeClient.projectEnsure(project.path);
        const nextProjects = projectsRef.current.map((entry) =>
          entry.id === project.id
            ? {
                ...entry,
                path: result.project.canonical || result.directory || entry.path,
                branch: resolveBranchFromEnsure(result) || entry.branch,
                live: {
                  projectId: result.project.id,
                  canonical: result.project.canonical || result.directory || entry.path,
                  vcs: result.vcs.provider,
                },
              }
            : entry,
        );
        projectsRef.current = nextProjects;
        setProjects(nextProjects);
        const nextList = worktreesFromEnsure(project.id, project.path, project.branch, result);
        const nextWorktrees = { ...worktreesRef.current, [project.id]: nextList };
        worktreesRef.current = nextWorktrees;
        setWorktrees(nextWorktrees);
        const createdDirectory = createdResponse.directory;
        const created =
          (createdDirectory
            ? nextList.find(
                (entry) => normalizePath(entry.path) === normalizePath(createdDirectory),
              )
            : undefined) ??
          nextList.find((entry) => entry.branch === branch) ??
          nextList[nextList.length - 1];
        if (created) {
          const draft = sessionsRef.current.find((session) => session.isNew);
          if (draft) {
            updateSession(draft.id, (session) => ({
              ...session,
              projectId: project.id,
              branch: created.branch,
              live: { ...(session.live ?? { directory: '' }), directory: created.path },
            }));
          }
        }
        notify(`Worktree ${branch} created`, 'success');
      } catch (error) {
        notify(`Could not create worktree: ${errorText(error)}`, 'warning');
      }
    })();
  }, [notify, selectedProject, setProjects, updateSession]);

  const handleCreateProject = useCallback(
    (name: string, branch: string, path?: string) => {
      if (!path || !path.trim()) return;
      void (async () => {
        try {
          const result = await opencodeClient.projectEnsure(path.trim());
          const canonical = result.project.canonical || result.directory || path.trim();
          if (
            projectsRef.current.some(
              (project) => normalizePath(project.path) === normalizePath(canonical),
            )
          ) {
            notify(`Project folder already added: ${canonical}`, 'warning');
            return;
          }
          const slugBase =
            name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'project';
          let id = slugBase;
          let counter = 2;
          while (projectsRef.current.some((project) => project.id === id)) {
            id = `${slugBase}-${counter++}`;
          }
          const resolvedBranch =
            resolveBranchFromEnsure(result) || branch.trim() || 'main';
          const project: Project = {
            id,
            name,
            glyph: iconGlyph(name),
            branch: resolvedBranch,
            path: canonical,
            live: {
              projectId: result.project.id,
              canonical,
              vcs: result.vcs.provider,
            },
          };
          const nextProjects = [...projectsRef.current, project];
          projectsRef.current = nextProjects;
          setProjects(nextProjects);
          const list = worktreesFromEnsure(id, canonical, resolvedBranch, result);
          const nextWorktrees = { ...worktreesRef.current, [id]: list };
          worktreesRef.current = nextWorktrees;
          setWorktrees(nextWorktrees);
          setProjectDialogOpen(false);
          bindDraftToProject(project);
          notify(`Project “${name}” added and registered with OpenCode`, 'success');
          void refreshCatalogRef.current?.(list[0]?.path || canonical, { quiet: false });
          void syncSessionsRef.current?.();
        } catch (error) {
          notify(`Could not add project: ${errorText(error)}`, 'warning');
        }
      })();
    },
    [bindDraftToProject, notify, setProjects],
  );

  const handleToggleFinished = useCallback(
    (sessionId: string) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      if (!session || session.isNew) return;
      const nextFinished = !session.finished;
      updateSession(sessionId, (item) => ({ ...item, finished: nextFinished }));
      void (async () => {
        try {
          await opencodeClient.sessionUpdate({ sessionID: sessionId, archived: nextFinished });
          if (nextFinished) {
            const project = projectsRef.current.find((entry) => entry.id === session.projectId);
            notify(`Finished · moved under ${project?.name ?? 'Projects'}`, 'success');
          } else {
            notify('Reopened · moved back to Chats', 'neutral');
          }
        } catch (error) {
          updateSession(sessionId, (item) => ({ ...item, finished: !nextFinished }));
          notify(`Could not update session: ${errorText(error)}`, 'warning');
        }
      })();
    },
    [notify, updateSession],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      const target = sessionsRef.current.find((session) => session.id === sessionId);
      if (!target || target.isNew) return;
      void (async () => {
        try {
          await opencodeClient.sessionDelete(sessionId);
          let next = sessionsRef.current.filter((session) => session.id !== sessionId);
          if (!next.some((session) => session.isNew)) {
            next = [makeDraft(), ...next];
          }
          commitSessions(next);
          if (activeIdRef.current === sessionId) {
            const draft = next.find((session) => session.isNew) ?? next[0];
            if (draft) {
              activeIdRef.current = draft.id;
              setActiveId(draft.id);
              setComposerText('');
              setAttachments([]);
              setView('session');
            }
          }
          notify(`Deleted “${target.title}”`, 'neutral');
        } catch (error) {
          notify(`Could not delete session: ${errorText(error)}`, 'warning');
        }
      })();
    },
    [commitSessions, makeDraft, notify],
  );

  const handleModeChange = useCallback((next: ComposerMode) => {
    setMode(next);
    setView('session');
  }, []);

  const handleResizeWidth = useCallback(
    (next: number) => setSidebarWidth(clampSidebarWidth(next)),
    [setSidebarWidth],
  );
  const handleResizeSummaryWidth = useCallback(
    (next: number) => setSummaryWidth(clampSummaryWidth(next)),
    [setSummaryWidth],
  );

  const handleAgentChange = useCallback(
    (id: string) => {
      const session = sessionsRef.current.find((item) => item.id === activeIdRef.current);
      if (!session) return;
      const previous = session.agentId;
      updateSession(session.id, (item) => ({ ...item, agentId: id }));
      if (!session.isNew && connectedRef.current) {
        void opencodeClient.sessionAgent(session.id, id).catch((error) => {
          updateSession(session.id, (item) => ({ ...item, agentId: previous }));
          notify(`Could not switch agent: ${errorText(error)}`, 'warning');
        });
      }
    },
    [notify, updateSession],
  );

  const handleModelChange = useCallback(
    (id: string) => {
      const session = sessionsRef.current.find((item) => item.id === activeIdRef.current);
      if (!session) return;
      const model = modelsRef.current.find((item) => item.id === id);
      const previous = { modelId: session.modelId, effort: session.effort };
      const effort = model?.variant ?? session.effort;
      updateSession(session.id, (item) => ({ ...item, modelId: id, effort }));
      if (!session.isNew && connectedRef.current) {
        const ref = modelRefFor(model, effort ?? 'Default');
        if (!ref) return;
        void opencodeClient.sessionModel(session.id, ref).catch((error) => {
          updateSession(session.id, (item) => ({
            ...item,
            modelId: previous.modelId,
            effort: previous.effort,
          }));
          notify(`Could not switch model: ${errorText(error)}`, 'warning');
        });
      }
    },
    [notify, updateSession],
  );

  const handleEffortChange = useCallback(
    (next: Effort) => {
      const session = sessionsRef.current.find((item) => item.id === activeIdRef.current);
      if (!session) return;
      const model = modelsRef.current.find((item) => item.id === session.modelId) ?? modelsRef.current[0];
      const previous = session.effort;
      updateSession(session.id, (item) => ({ ...item, effort: next }));
      if (!session.isNew && connectedRef.current && model) {
        const ref = modelRefFor(model, next);
        if (!ref) return;
        void opencodeClient.sessionModel(session.id, ref).catch((error) => {
          updateSession(session.id, (item) => ({ ...item, effort: previous }));
          notify(`Could not change effort: ${errorText(error)}`, 'warning');
        });
      }
    },
    [notify, updateSession],
  );

  const handleAsk = useCallback(
    (prompt: string) => {
      setComposerText(prompt);
      focusComposer();
    },
    [focusComposer],
  );

  const handleToggleMcp = useCallback(
    (id: string) => {
      const serverEntry = mcpServersRef.current.find((entry) => entry.id === id);
      if (!serverEntry) return;
      const nextEnabled = !serverEntry.enabled;
      void (async () => {
        try {
          const result = await opencodeClient.mcpSet(
            id,
            nextEnabled,
            catalogDirectoryRef.current,
          );
          const persistenceNote =
            result.persisted === false ? ' · runtime only (config not rewritten)' : '';
          try {
            const token = ++mcpTokenRef.current;
            const response = await opencodeClient.mcpRefresh(catalogDirectoryRef.current);
            if (token === mcpTokenRef.current) {
              setCatalog((previous) =>
                previous ? { ...previous, mcp: response.mcp } : previous,
              );
            }
            const updated = response.mcp.find((entry) => entry.id === id);
            if (
              nextEnabled &&
              updated &&
              (updated.status === 'failed' || updated.status === 'needs_auth')
            ) {
              notify(
                `${serverEntry.name} MCP ${updated.status}${updated.statusError ? `: ${updated.statusError}` : ''}${persistenceNote}`,
                'warning',
              );
            } else {
              notify(
                `${serverEntry.name} MCP ${nextEnabled ? 'enabled' : 'disabled'}${persistenceNote}`,
                nextEnabled ? 'success' : 'neutral',
              );
            }
          } catch {
            void refreshCatalogRef.current?.(catalogDirectoryRef.current, { quiet: true });
            notify(
              `${serverEntry.name} MCP ${nextEnabled ? 'enabled' : 'disabled'}${persistenceNote}`,
              'neutral',
            );
          }
        } catch (error) {
          notify(`MCP ${nextEnabled ? 'enable' : 'disable'} failed: ${errorText(error)}`, 'warning');
        }
      })();
    },
    [notify],
  );

  /* ------------------------------------------------------------------ */
  /* Attachments                                                         */
  /* ------------------------------------------------------------------ */

  const addFiles = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl) return;
          const attachment: ComposerAttachment = {
            id: `att-${Date.now()}-${attachmentCounter.current++}`,
            name: file.name,
            mime: file.type || 'application/octet-stream',
            dataUrl,
            size: file.size,
          };
          setAttachments((previous) => [...previous, attachment]);
        };
        reader.onerror = () => notify(`Could not read ${file.name}`, 'warning');
        reader.readAsDataURL(file);
      }
    },
    [notify],
  );

  const removeAttachment = useCallback((id: string) => {
    setAttachments((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const promptFilesFrom = (list: ComposerAttachment[]) =>
    list.map((file) => ({ uri: file.dataUrl, name: file.name }));

  /* ------------------------------------------------------------------ */
  /* Prompting, queue and stop                                           */
  /* ------------------------------------------------------------------ */

  const markSessionActive = useCallback(
    (sessionId: string) => {
      updateSession(sessionId, (session) => ({
        ...session,
        status: 'active',
        updatedLabel: 'now',
      }));
    },
    [updateSession],
  );

  const addUserMessage = useCallback(
    (sessionId: string, id: string, text: string, pending: boolean) => {
      updateSession(sessionId, (session) => {
        const existing = session.messages.findIndex(
          (message) => message.role === 'user' && message.id === id,
        );
        if (existing >= 0) {
          const messages = [...session.messages];
          const message = messages[existing] as UserMessage;
          messages[existing] = { ...message, text, pending: pending || undefined };
          return { ...session, messages, updatedLabel: 'now' };
        }
        const message: UserMessage = {
          id,
          role: 'user',
          time: localClock(Date.now()),
          text,
          ...(pending ? { pending: true } : {}),
        };
        return {
          ...session,
          messages: [...session.messages, message],
          updatedLabel: 'now',
        };
      });
    },
    [updateSession],
  );

  const handleSend = useCallback(() => {
    const text = composerTextRef.current.trim();
    if (!text) return;
    const attachmentSnapshot = attachmentsRef.current;
    const files = promptFilesFrom(attachmentSnapshot);
    const session = sessionsRef.current.find((item) => item.id === activeIdRef.current);
    if (!session) return;
    const clearComposer = () => {
      setComposerText('');
      attachmentsRef.current = [];
      setAttachments([]);
    };
    if (!connectedRef.current) {
      notify('The local OpenCode server is offline.', 'warning');
      return;
    }
    if (!session.isNew && session.status === 'active') {
      const commands = (catalogRef.current?.commands ?? []).map((command) => command.name);
      const command = parseSlashCommand(text, commands);
      void (async () => {
        try {
          let inboxID: string | undefined;
          if (command) {
            await opencodeClient.sessionCommand({
              sessionID: session.id,
              name: command.name,
              text: command.args,
              ...(files.length ? { files } : {}),
              delivery: 'queue',
            });
          } else {
            const response = await opencodeClient.sessionPrompt({
              sessionID: session.id,
              text,
              ...(files.length ? { files } : {}),
              delivery: 'queue',
            });
            inboxID = response.data?.id;
          }
          clearComposer();
          if (inboxID) {
            updateSession(session.id, (item) => {
              const queue = item.queue ?? [];
              if (queue.some((entry) => entry.id === inboxID)) return item;
              return { ...item, queue: [...queue, { id: inboxID!, text }], updatedLabel: 'now' };
            });
          }
        } catch (error) {
          notify(`Could not queue message: ${errorText(error)}`, 'warning');
        }
      })();
      return;
    }

    const project =
      projectsRef.current.find((entry) => entry.id === session.projectId) ??
      projectsRef.current.find((entry) => entry.id === selectedProjectIdRef.current) ??
      projectsRef.current[0];
    const directory =
      session.live?.directory ||
      project?.live?.canonical ||
      project?.path ||
      '';
    if (!directory) {
      notify('Add a project folder before sending.', 'warning');
      setProjectDialogOpen(true);
      focusComposer();
      return;
    }
    const model =
      modelsRef.current.find((entry) => entry.id === session.modelId) ??
      modelsRef.current[0];
    const effort = session.effort ?? model?.variant ?? 'High';
    const modelRef = modelRefFor(model, effort);
    const agentId =
      session.agentId ||
      agentsRef.current.find((agent) => agent.id === 'build')?.id ||
      agentsRef.current[0]?.id ||
      'build';
    const commands = (catalogRef.current?.commands ?? []).map((command) => command.name);
    const command = parseSlashCommand(text, commands);
    const shellCommand = parseShellCommand(text);
    const fromHome = Boolean(session.isNew) && view === 'session';
    if (fromHome) {
      const rect = document
        .querySelector<HTMLElement>('.composer-wrap')
        ?.getBoundingClientRect();
      if (rect) sendFlip.current = { sessionId: session.id, startTop: rect.top };
      setEnteringId(session.id);
      if (enteringTimer.current !== null) window.clearTimeout(enteringTimer.current);
      enteringTimer.current = window.setTimeout(() => setEnteringId(null), 360);
    }
    void (async () => {
      let targetId = session.id;
      let createdNew = false;
      try {
        if (session.isNew) {
          const response = await opencodeClient.sessionCreate({
            directory,
            title: titleFromPrompt(text),
            agent: agentId,
            ...(modelRef ? { model: modelRef } : {}),
          });
          const info = response.data;
          if (!info?.id) throw new Error('OpenCode did not return a session id.');
          const branch = session.branch || project?.branch || 'main';
          const created = makeLiveSession(info, {
            projectId: project?.id,
            branch,
            running: false,
            modelId: model ? `${model.live?.providerID}/${model.live?.modelID}` : session.modelId,
            agentId,
            effort,
          });
          created.title = titleFromPrompt(text);
          created.status = 'ready';
          created.live = {
            ...created.live!,
            directory: info.location?.directory || directory,
            transcriptLoaded: true,
          };
          const next = sessionsRef.current.map((item) =>
            item.id === session.id ? created : item,
          );
          const draftId = session.id;
          sendFlip.current = sendFlip.current
            ? { ...sendFlip.current, sessionId: info.id }
            : null;
          commitSessions(next);
          activeIdRef.current = info.id;
          setActiveId(info.id);
          targetId = info.id;
          createdNew = true;
          // Keep a reference to the draft id for cleanup if sending fails.
          void draftId;
        }

        if (shellCommand) {
          await opencodeClient.sessionShell(targetId, shellCommand);
          markSessionActive(targetId);
          addUserMessage(
            targetId,
            `local-${sendCounter.current++}`,
            text,
            false,
          );
          clearComposer();
          scheduleDetails(targetId, 500);
          return;
        }
        if (command) {
          await opencodeClient.sessionCommand({
            sessionID: targetId,
            name: command.name,
            text: command.args,
            ...(files.length ? { files } : {}),
          });
          markSessionActive(targetId);
          addUserMessage(targetId, `local-${sendCounter.current++}`, text, false);
          clearComposer();
          return;
        }
        const response = await opencodeClient.sessionPrompt({
          sessionID: targetId,
          text,
          ...(files.length ? { files } : {}),
        });
        markSessionActive(targetId);
        const inboxID = response.data?.id || `local-${sendCounter.current++}`;
        addUserMessage(targetId, inboxID, text, false);
        clearComposer();
      } catch (error) {
        if (createdNew) {
          updateSession(targetId, (item) => ({ ...item, status: 'ready' }));
        }
        notify(`Could not send: ${errorText(error)}`, 'warning');
        setComposerText((previous) => (previous.trim().length === 0 ? text : previous));
        if (attachmentSnapshot.length > 0 && attachmentsRef.current.length === 0) {
          attachmentsRef.current = attachmentSnapshot;
          setAttachments(attachmentSnapshot);
        }
      }
    })();
  }, [
    addUserMessage,
    commitSessions,
    focusComposer,
    markSessionActive,
    notify,
    scheduleDetails,
    updateSession,
    view,
  ]);

  const handleSteer = useCallback(() => {
    const text = composerTextRef.current.trim();
    if (!text) return;
    const session = sessionsRef.current.find((item) => item.id === activeIdRef.current);
    if (!session || session.isNew || session.status !== 'active') return;
    if (!connectedRef.current) {
      notify('The local OpenCode server is offline.', 'warning');
      return;
    }
    const attachmentSnapshot = attachmentsRef.current;
    const files = promptFilesFrom(attachmentSnapshot);
    const tempId = `local-${sendCounter.current++}`;
    addUserMessage(session.id, tempId, text, true);
    setComposerText('');
    attachmentsRef.current = [];
    setAttachments([]);
    void (async () => {
      try {
        const response = await opencodeClient.sessionPrompt({
          sessionID: session.id,
          text,
          ...(files.length ? { files } : {}),
          delivery: 'steer',
        });
        const realId = response.data?.id;
        if (realId) {
          updateSession(session.id, (item) => {
            const hasReal = item.messages.some(
              (message) => message.role === 'user' && message.id === realId,
            );
            if (hasReal) {
              return {
                ...item,
                messages: item.messages.filter(
                  (message) => !(message.role === 'user' && message.id === tempId),
                ),
              };
            }
            return {
              ...item,
              messages: item.messages.map((message) =>
                message.role === 'user' && message.id === tempId
                  ? { ...message, id: realId }
                  : message,
              ),
            };
          });
        }
      } catch (error) {
        updateSession(session.id, (item) => ({
          ...item,
          messages: item.messages.filter(
            (message) => !(message.role === 'user' && message.id === tempId),
          ),
        }));
        notify(`Could not steer: ${errorText(error)}`, 'warning');
        setComposerText((previous) => (previous.trim().length === 0 ? text : previous));
        if (attachmentSnapshot.length > 0 && attachmentsRef.current.length === 0) {
          attachmentsRef.current = attachmentSnapshot;
          setAttachments(attachmentSnapshot);
        }
      }
    })();
  }, [addUserMessage, notify, updateSession]);

  const handleStop = useCallback(
    (sessionId: string) => {
      void (async () => {
        try {
          await opencodeClient.sessionInterrupt(sessionId);
        } catch (error) {
          notify(`Could not stop: ${errorText(error)}`, 'warning');
        }
      })();
    },
    [notify],
  );

  const handleSteerQueued = useCallback(
    (sessionId: string, itemId: string) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      const item = session?.queue?.find((entry) => entry.id === itemId);
      if (!session || !item) return;
      updateSession(sessionId, (current) => ({
        ...current,
        queue: (current.queue ?? []).filter((entry) => entry.id !== itemId),
      }));
      const exists = session.messages.some(
        (message) => message.role === 'user' && message.id === itemId,
      );
      if (!exists) addUserMessage(sessionId, itemId, item.text, true);
      void opencodeClient
        .inboxDelivery(sessionId, itemId, 'steer')
        .catch((error) => {
          updateSession(sessionId, (current) => {
            const queue = current.queue ?? [];
            if (queue.some((entry) => entry.id === itemId)) return current;
            return { ...current, queue: [...queue, item] };
          });
          updateSession(sessionId, (current) => ({
            ...current,
            messages: current.messages.filter(
              (message) => !(message.role === 'user' && message.id === itemId),
            ),
          }));
          notify(`Could not steer queued message: ${errorText(error)}`, 'warning');
        });
    },
    [addUserMessage, notify, updateSession],
  );

  const handleReturnQueued = useCallback(
    (sessionId: string, itemId: string) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      const row = session?.queue?.find((entry) => entry.id === itemId);
      if (!session || !row) return;
      void (async () => {
        try {
          await opencodeClient.inboxCancel(sessionId, itemId);
          updateSession(sessionId, (current) => ({
            ...current,
            queue: (current.queue ?? []).filter((entry) => entry.id !== itemId),
          }));
          setComposerText((previous) =>
            previous.trim().length > 0 ? `${previous}\n${row.text}` : row.text,
          );
          focusComposer();
        } catch (error) {
          notify(`Could not return queued message: ${errorText(error)}`, 'warning');
        }
      })();
    },
    [focusComposer, notify, updateSession],
  );

  const handleDeleteQueued = useCallback(
    (sessionId: string, itemId: string) => {
      updateSession(sessionId, (current) => ({
        ...current,
        queue: (current.queue ?? []).filter((entry) => entry.id !== itemId),
      }));
      void opencodeClient.inboxCancel(sessionId, itemId).catch((error) => {
        notify(`Could not cancel queued message: ${errorText(error)}`, 'warning');
        void loadSessionDetailsRef.current?.(sessionId, { quiet: true });
      });
    },
    [notify, updateSession],
  );

  const handleAnswerQuestion = useCallback(
    (sessionId: string, messageId: string, questionId: string, answer: QuestionAnswer) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      if (!session) return;
      const message = session.messages.find(
        (entry): entry is AssistantMessage =>
          entry.id === messageId && entry.role === 'assistant',
      );
      const part = message?.parts.find(
        (entry): entry is QuestionPart => entry.kind === 'question' && entry.id === questionId,
      );
      if (!part) return;
      const applyAnswer = () => {
        updateSession(sessionId, (current) => ({
          ...current,
          messages: current.messages.map((entry) =>
            entry.id === messageId && entry.role === 'assistant'
              ? {
                  ...entry,
                  parts: entry.parts.map((candidate) =>
                    candidate.kind === 'question' && candidate.id === questionId
                      ? { ...candidate, answer }
                      : candidate,
                  ),
                }
              : entry,
          ),
        }));
      };
      if (part.source === 'form' && part.formId) {
        const formId = part.formId;
        const formParts = session.messages.flatMap((entry) =>
          entry.role === 'assistant'
            ? entry.parts.filter(
                (candidate): candidate is QuestionPart =>
                  candidate.kind === 'question' &&
                  candidate.source === 'form' &&
                  candidate.formId === formId,
              )
            : [],
        );
        const answeredParts = formParts.map((entry) =>
          entry.id === questionId ? { ...entry, answer } : entry,
        );
        const allAnswered = answeredParts.every((entry) => Boolean(entry.answer));
        applyAnswer();
        if (!allAnswered) return;
        const merged: Record<string, unknown> = {};
        for (const entry of answeredParts) {
          if (!entry.answer) continue;
          Object.assign(merged, formAnswerFromQuestion(entry, entry.answer));
        }
        void (async () => {
          try {
            await opencodeClient.formReply(sessionId, formId, merged);
          } catch (error) {
            notify(`Could not send form answer: ${errorText(error)}`, 'warning');
            void loadSessionDetailsRef.current?.(sessionId, { quiet: true });
          }
        })();
        return;
      }
      if (part.source === 'permission' && part.permissionId) {
        void (async () => {
          try {
            const reply = permissionReplyFromQuestion(part, answer);
            await opencodeClient.permissionReply(
              sessionId,
              part.permissionId!,
              reply.decision,
              reply.message,
            );
            applyAnswer();
          } catch (error) {
            notify(`Could not reply to permission: ${errorText(error)}`, 'warning');
          }
        })();
        return;
      }
      applyAnswer();
    },
    [notify, updateSession],
  );

  /* ------------------------------------------------------------------ */
  /* Palette, shortcuts, render                                          */
  /* ------------------------------------------------------------------ */

  const loadStats = useCallback(async () => {
    const token = ++statsToken.current;
    if (!connectedRef.current) {
      setStatsRaw(null);
      setStatsError('The local OpenCode server is offline.');
      setStatsLoading(false);
      return;
    }
    setStatsLoading(true);
    setStatsError(null);
    try {
      const bounds = statsRangeBounds(statsRange);
      const response = await opencodeClient.stats({
        from: bounds.from,
        to: bounds.to,
        timezone: statsTimeZone(),
        tools: 'detail',
      });
      if (token !== statsToken.current) return;
      setStatsRaw(response.data);
    } catch (error) {
      if (token !== statsToken.current) return;
      setStatsError(errorText(error));
    } finally {
      if (token === statsToken.current) setStatsLoading(false);
    }
  }, [statsRange]);

  useEffect(() => {
    if (view !== 'stats') return;
    void loadStats();
  }, [view, loadStats, connected]);

  const statsDataset = useMemo(() => {
    if (!statsRaw) return null;
    const providerNames = new Map(
      (catalog?.providers ?? []).map((provider) => [
        provider.id,
        provider.name || provider.id,
      ]),
    );
    const modelNames = new Map(models.map((model) => [model.id, model.name]));
    return mapLiveStatsDataset({
      range: statsRange,
      raw: statsRaw,
      sessions,
      projects,
      providerNames,
      modelNames,
    });
  }, [statsRaw, statsRange, sessions, projects, catalog?.providers, models]);

  const refreshWithToast = useCallback(async () => {
    const next = await refreshServer();
    if (next?.state === 'connected') {
      notify(
        host.gateway
          ? `OpenChamber gateway v${next.gateway?.version ?? next.version ?? ''} · OpenCode healthy`.trim()
          : `Local server ${next.version ? `v${next.version}` : ''} is healthy`.trim(),
        'success',
      );
    } else if (next?.state === 'unavailable') {
      notify(
        host.gateway
          ? 'OpenChamber gateway or OpenCode is not reachable'
          : 'Local OpenCode server is not reachable',
        'warning',
      );
    } else {
      notify('Host bridge not attached in browser preview', 'neutral');
    }
    return next;
  }, [notify, refreshServer]);

  const sessionCommands = useMemo<PaletteCommand[]>(() => {
    const agentName = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;
    return sessions
      .filter((session) => !session.isNew)
      .map((session) => ({
        id: `session-${session.id}`,
        group: 'Sessions',
        label: session.title,
        detail: `${agentName(session.agentId)} · ${session.updatedLabel} · ${session.branch}${session.finished ? ' · finished' : ''}`,
        icon: 'session',
        keywords: ['open', 'switch', session.branch],
        run: () => selectSession(session.id),
      }));
  }, [agents, selectSession, sessions]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const actionCommands: PaletteCommand[] = [
      {
        id: 'action-new-session',
        group: 'Actions',
        label: 'New session',
        detail: 'Start a fresh conversation',
        hint: 'Ctrl N',
        icon: 'plus',
        keywords: ['create', 'start'],
        run: createSession,
      },
      {
        id: 'action-add-project',
        group: 'Actions',
        label: 'Add project',
        detail: 'Register a local folder with OpenCode',
        icon: 'project',
        keywords: ['new', 'folder', 'workspace'],
        run: () => setProjectDialogOpen(true),
      },
      {
        id: 'action-toggle-mode',
        group: 'Actions',
        label: mode === 'code' ? 'Switch to Chat mode' : 'Switch to Code mode',
        detail:
          mode === 'code'
            ? 'Compact composer for quick questions'
            : 'Large composer with projects and the Summary panel',
        icon: 'mode',
        keywords: ['composer', 'chat', 'code'],
        run: () => handleModeChange(mode === 'code' ? 'chat' : 'code'),
      },
      {
        id: 'action-toggle-sidebar',
        group: 'Actions',
        label: sidebarOpen ? 'Hide sidebar' : 'Show sidebar',
        detail: 'More room for the thread',
        hint: 'Ctrl B',
        icon: 'sidebar',
        keywords: ['navigation', 'collapse'],
        run: () => setSidebarOpen((open) => !open),
      },
      {
        id: 'action-refresh-server',
        group: 'Actions',
        label: 'Refresh local server status',
        detail: host.gateway
          ? 'Probe OpenCode readiness through the OpenChamber gateway'
          : 'Probe the registered OpenCode service through the Rust host',
        icon: 'refresh',
        keywords: ['opencode', 'host', 'probe', 'health'],
        run: () => void refreshWithToast(),
      },
      {
        id: 'action-refresh-sessions',
        group: 'Actions',
        label: 'Reload live sessions',
        detail: 'Re-read sessions, transcripts and usage from OpenCode',
        icon: 'refresh',
        keywords: ['sync', 'reload', 'opencode'],
        run: () => {
          void ensureAllRef.current();
          void refreshCatalogRef.current?.(catalogDirectoryRef.current, { quiet: true });
          const current = sessionsRef.current.find((session) => session.id === activeIdRef.current);
          if (current && !current.isNew) {
            void loadSessionDetailsRef.current?.(current.id, { quiet: true });
          }
        },
      },
      {
        id: 'action-theme',
        group: 'Actions',
        label: theme === 'ink' ? 'Switch to Light theme' : 'Switch to Dark theme',
        detail: 'Appearance · saved on this device',
        icon: 'theme',
        keywords: ['dark', 'light', 'appearance', 'theme'],
        run: () => setTheme(theme === 'ink' ? 'paper' : 'ink'),
      },
      {
        id: 'action-settings',
        group: 'Actions',
        label: 'Open settings',
        detail: 'Appearance, motion, shortcuts and build info',
        hint: 'Ctrl ,',
        icon: 'settings',
        keywords: ['preferences'],
        run: () => setSettingsOpen(true),
      },
    ];
    if (mode === 'code' && !isHome) {
      actionCommands.splice(3, 0, {
        id: 'action-toggle-summary',
        group: 'Actions',
        label: summaryOpen ? 'Hide summary panel' : 'Show summary panel',
        detail: 'Changes, plan, context, usage and MCP servers',
        icon: 'summary',
        keywords: ['changes', 'plan', 'context', 'usage', 'mcp', 'sidebar'],
        run: () => {
          setView('session');
          setSummaryOpen((open) => !open);
        },
      });
    }
    const pageCommands: PaletteCommand[] = [
      {
        id: 'page-stats',
        group: 'Pages',
        label: 'Open Statistics',
        detail: 'Usage, activity, models and token composition',
        icon: 'stats',
        keywords: ['analytics', 'usage', 'tokens', 'cost', 'stats', 'statistics'],
        run: () => setView('stats'),
      },
      {
        id: 'page-schedules',
        group: 'Pages',
        label: 'Open Scheduled tasks',
        detail: 'Under construction',
        icon: 'calendar',
        keywords: ['automations', 'cron', 'schedule'],
        run: () => setView('schedules'),
      },
      {
        id: 'page-archive',
        group: 'Pages',
        label: 'Open Archive',
        detail: 'Under construction',
        icon: 'archive',
        keywords: ['history', 'closed'],
        run: () => setView('archive'),
      },
      {
        id: 'page-issues',
        group: 'Pages',
        label: 'Open Issues & PRs',
        detail: 'Under construction',
        icon: 'issues',
        keywords: ['github', 'pull request', 'review'],
        run: () => setView('issues'),
      },
      {
        id: 'page-integrations',
        group: 'Pages',
        label: 'Open Integrations',
        detail: 'Under construction · MCP servers live in Summary',
        icon: 'integrations',
        keywords: ['mcp', 'plugins', 'catalog'],
        run: () => setView('integrations'),
      },
    ];
    if (activeSession && activeSession.changes.files.length > 0) {
      const additions = activeSession.changes.files.reduce(
        (sum, file) => sum + file.additions,
        0,
      );
      const deletions = activeSession.changes.files.reduce(
        (sum, file) => sum + file.deletions,
        0,
      );
      pageCommands.unshift({
        id: 'page-changes',
        group: 'Pages',
        label: `Open Changes · ${activeSession.title}`,
        detail: `${activeSession.changes.files.length} files · +${additions} −${deletions}`,
        icon: 'changes',
        keywords: ['diff', 'files', 'review'],
        run: () => {
          setChangesFileId(null);
          setView('changes');
        },
      });
    }
    const projectCommands: PaletteCommand[] = projects.map((project) => ({
      id: `project-${project.id}`,
      group: 'Projects',
      label: project.name,
      detail: `${project.branch} · ${project.path}`,
      icon: 'project',
      keywords: ['project', 'start chat', 'workspace', project.branch, project.path],
      run: () => startProjectChat(project.id),
    }));
    return [...sessionCommands, ...actionCommands, ...pageCommands, ...projectCommands];
  }, [
    activeSession,
    agents, // eslint-disable-line react-hooks/exhaustive-deps
    createSession,
    handleModeChange,
    isHome,
    mode,
    projects,
    refreshWithToast,
    selectSession,
    sessionCommands,
    sessions,
    setTheme,
    sidebarOpen,
    startProjectChat,
    summaryOpen,
    theme,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (modifier && key === 'k') {
        event.preventDefault();
        setSettingsOpen(false);
        setPaletteOpen((open) => !open);
        return;
      }
      if (modifier && key === 'n' && !paletteOpen && !settingsOpen) {
        event.preventDefault();
        createSession();
        return;
      }
      if (modifier && key === 'b' && !paletteOpen && !settingsOpen) {
        event.preventDefault();
        setSidebarOpen((open) => !open);
        return;
      }
      if (modifier && event.key === ',') {
        event.preventDefault();
        setPaletteOpen(false);
        setSettingsOpen((open) => !open);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [createSession, paletteOpen, settingsOpen]);

  const openSettings = useCallback(() => {
    setPaletteOpen(false);
    setSettingsOpen(true);
  }, []);

  const summarySession = useMemo<DemoSession | undefined>(
    () => (activeSession ? { ...activeSession, usage: usageFixture } : undefined),
    [activeSession, usageFixture],
  );

  const renderMain = () => {
    if (!activeSession) return null;
    if (view === 'stats') {
      return (
        <StatsPage
          live
          range={statsRange}
          onRangeChange={setStatsRange}
          dataset={statsDataset}
          loading={statsLoading}
          error={statsError}
          onRefresh={() => void loadStats()}
        />
      );
    }
    if (
      view === 'issues' ||
      view === 'schedules' ||
      view === 'archive' ||
      view === 'integrations'
    ) {
      return <UnderConstructionPage view={view} />;
    }
    if (view === 'changes') {
      return (
        <ChangesPage
          session={activeSession}
          selectedFileId={changesFileId}
          live
          onBack={() => {
            setChangesFileId(null);
            setView('session');
          }}
        />
      );
    }
    const homeProject =
      projects.find((project) => project.id === (activeSession.projectId ?? selectedProjectId)) ??
      selectedProject ??
      projects[0] ??
      null;
    const homeWorktrees = homeProject
      ? worktrees[homeProject.id] ?? [
          {
            id: `${homeProject.id}-main`,
            branch: homeProject.branch,
            path: homeProject.live?.canonical || homeProject.path,
          },
        ]
      : [];
    if (isHome) {
      return (
        <div className="stage stage--home">
          <Home
            mode={mode}
            composerText={composerText}
            onComposerTextChange={setComposerText}
            onSend={handleSend}
            agentId={activeAgentId}
            modelId={activeSession.modelId || activeModelOption?.id || ''}
            effort={activeEffort}
            onAgentChange={handleAgentChange}
            onModelChange={handleModelChange}
            onEffortChange={handleEffortChange}
            pending={pending}
            onUseStarter={handleAsk}
            projects={projects}
            projectId={homeProject?.id}
            branch={activeSession.branch || homeProject?.branch || 'main'}
            worktrees={homeWorktrees}
            onProjectChange={handleDraftProjectChange}
            onBranchChange={handleDraftBranchChange}
            onCreateWorktree={handleCreateWorktree}
            onAddProject={() => setProjectDialogOpen(true)}
            models={models}
            agents={agents}
            live
            catalogLoading={catalogLoading && catalog === null}
            hintLabel={connected ? 'Live · local OpenCode' : 'OpenCode offline'}
            attachments={attachments}
            onAddFiles={addFiles}
            onRemoveAttachment={removeAttachment}
          />
        </div>
      );
    }
    return (
      <div className={`stage ${enteringId === activeSession.id ? 'stage--entering' : ''}`}>
        <Thread
          session={activeSession}
          pending={pending}
          live
          onOpenChanges={() => {
            setChangesFileId(null);
            setView('changes');
          }}
          onOpenFile={(fileId) => {
            setChangesFileId(fileId);
            setView('changes');
          }}
          onNotify={notify}
          onAnswerQuestion={(messageId, questionId, answer) =>
            handleAnswerQuestion(activeSession.id, messageId, questionId, answer)
          }
        />
        <div className="composer-dock">
          <Composer
            mode={mode}
            value={composerText}
            onChange={setComposerText}
            onSend={handleSend}
            agentId={activeAgentId}
            modelId={activeSession.modelId || activeModelOption?.id || ''}
            effort={activeEffort}
            onAgentChange={handleAgentChange}
            onModelChange={handleModelChange}
            onEffortChange={handleEffortChange}
            context={activeSession.context}
            pending={pending}
            queue={activeSession.queue ?? []}
            queueEnabled
            queueReorderable={false}
            onSteer={handleSteer}
            onStop={() => handleStop(activeSession.id)}
            onQueueSteer={(id) => handleSteerQueued(activeSession.id, id)}
            onQueueReturn={(id) => handleReturnQueued(activeSession.id, id)}
            onQueueDelete={(id) => handleDeleteQueued(activeSession.id, id)}
            models={models}
            agents={agents}
            live
            catalogLoading={catalogLoading && catalog === null}
            hintLabel={connected ? 'Live · local OpenCode' : 'OpenCode offline'}
            attachments={attachments}
            onAddFiles={addFiles}
            onRemoveAttachment={removeAttachment}
          />
        </div>
      </div>
    );
  };

  const titlebarChat: TitlebarChat | null =
    activeSession && view === 'session' && !activeSession.isNew
      ? {
          title: activeSession.title,
          branch: activeSession.branch,
          finished: Boolean(activeSession.finished),
          showSummaryToggle: mode === 'code',
          summaryOpen,
          onToggleSummary: () => setSummaryOpen((open) => !open),
        }
      : null;

  const appMenu = {
    mode,
    view,
    onNewSession: createSession,
    onAddProject: () => setProjectDialogOpen(true),
    onOpenSettings: openSettings,
    onModeChange: handleModeChange,
    onNavigate: setView,
    onRefreshServer: refreshWithToast,
  };

  return (
    <div
      className={`app ${sidebarOpen ? '' : 'app--sidebar-collapsed'}`}
      style={
        {
          '--sidebar-w': `${sidebarWidth}px`,
          '--summary-w': `${summaryWidth}px`,
        } as CSSProperties
      }
    >
      {sidebarOpen && (
        <Sidebar
          view={view}
          onNavigate={setView}
          sessions={sessions}
          activeId={activeSession?.id ?? ''}
          projects={projects}
          mode={mode}
          sidebarWidth={sidebarWidth}
          onResizeWidth={handleResizeWidth}
          onModeChange={handleModeChange}
          onSelectSession={selectSession}
          onFinishToggle={handleToggleFinished}
          onDeleteSession={handleDeleteSession}
          onNewSession={createSession}
          onOpenPalette={() => {
            setSettingsOpen(false);
            setPaletteOpen(true);
          }}
          onOpenSettings={openSettings}
          onToggleSidebar={() => setSidebarOpen(false)}
          onAddProject={() => setProjectDialogOpen(true)}
          onStartProjectChat={startProjectChat}
          server={server}
          serverRefreshing={serverRefreshing}
          onRefreshServer={refreshWithToast}
          live
        />
      )}

      <Titlebar
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        chat={titlebarChat}
        menu={appMenu}
      />

      <main className="main" aria-label="Main">
        {renderMain()}
      </main>

      {showSummary && summarySession && (
        <SummaryPanel
          session={summarySession}
          mcpServers={mcpServers}
          summaryWidth={summaryWidth}
          onResizeWidth={handleResizeSummaryWidth}
          onToggleMcp={handleToggleMcp}
          onToggleTask={() => undefined}
          onClose={() => setSummaryOpen(false)}
          onOpenChanges={() => {
            setChangesFileId(null);
            setView('changes');
          }}
          onAsk={handleAsk}
          live
          skillCount={catalog?.skills.length}
        />
      )}

      <ResizeHandles />

      {paletteOpen && (
        <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />
      )}

      {settingsOpen && (
        <SettingsSheet
          theme={theme}
          onThemeChange={setTheme}
          accent={accent}
          onAccentChange={setAccent}
          motion={motion}
          onMotionChange={setMotion}
          info={info}
          server={server}
          onClose={() => setSettingsOpen(false)}
          live
        />
      )}

      {projectDialogOpen && (
        <NewProjectDialog
          existingNames={projects.map((project) => project.name)}
          onCreate={handleCreateProject}
          onClose={() => setProjectDialogOpen(false)}
          live
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
