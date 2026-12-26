import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { CommandPalette } from './components/CommandPalette';
import { Composer } from './components/Composer';
import { Home } from './components/Home';
import { NewProjectDialog } from './components/NewProjectDialog';
import { ChangesPage } from './components/pages/ChangesPage';
import { StatsPage } from './components/pages/StatsPage';
import { UnderConstructionPage } from './components/pages/UnderConstructionPage';
import { SettingsSheet } from './components/SettingsSheet';
import { LiveStudio } from './components/LiveStudio';
import { Sidebar } from './components/Sidebar';
import { SummaryPanel } from './components/SummaryPanel';
import { Thread } from './components/Thread';
import {
  ResizeHandles,
  Titlebar,
  type TitlebarChat,
} from './components/Titlebar';
import { Toast } from './components/Toasts';
import {
  AGENTS,
  DEMO_SESSIONS,
  LIVE_DEMO_QUEUE,
  LIVE_DEMO_QUESTION_ANSWER,
  MODELS,
  applyDemoStep,
  createDemoScript,
  createLiveDemoSession,
  createNewSession,
  createQuestionFollowUpScript,
  type DemoScript,
} from './data/demo';
import {
  DEMO_MCP_SERVERS,
  DEMO_PROJECTS,
  DEMO_WORKTREES,
  defaultMcpEnabled,
} from './data/workspace';
import { ACCENT_IDS } from './lib/accents';
import { getHostInfo, isNativeHost } from './lib/bridge';
import type { PaletteCommand } from './lib/commands';
import { nowClock, titleFromPrompt } from './lib/format';
import { isBooleanRecord, usePersistedPreference, useStoredState } from './lib/persist';
import { useServerStatus } from './lib/useServerStatus';
import type {
  AccentColor,
  AppView,
  AssistantMessage,
  ComposerMode,
  DemoSession,
  Effort,
  HostInfo,
  McpServerConfig,
  MotionPref,
  Project,
  QueuedPrompt,
  QuestionAnswer,
  QuestionPart,
  ServerStatus,
  Theme,
  ToastMessage,
  ToastTone,
  UserMessage,
  Worktree,
} from './types';

const THEMES = ['ink', 'paper'] as const;
const MOTIONS = ['full', 'reduced'] as const;
const LIVE_DEMO_ID = 'live-demo';
const LIVE_DEMO_PAUSE_MS = 1600;
const LIVE_DEMO_QUESTION_PAUSE_MS = 2100;
const LIVE_DEMO_HISTORY = 10;
const MCP_DEFAULT_ENABLED = defaultMcpEnabled();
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

function initialSessions(): DemoSession[] {
  const project = DEMO_PROJECTS[0];
  return [
    createNewSession('new-initial', project?.id, project?.branch ?? 'main'),
    createLiveDemoSession(),
    ...DEMO_SESSIONS,
  ];
}

function initialWorktrees(): Record<string, Worktree[]> {
  const result: Record<string, Worktree[]> = {};
  for (const [projectId, list] of Object.entries(DEMO_WORKTREES)) {
    result[projectId] = list.map((worktree) => ({ ...worktree }));
  }
  return result;
}

function agentName(agentId: string): string {
  return AGENTS.find((agent) => agent.id === agentId)?.name ?? 'Build';
}

function serverToast(status: ServerStatus | null): [string, ToastTone] {
  if (status?.state === 'connected') {
    return [
      `Local server ${status.version ? `v${status.version}` : ''} is healthy`.trim(),
      'success',
    ];
  }
  if (status?.state === 'unavailable') {
    return ['Local OpenCode server is not reachable', 'warning'];
  }
  return ['Desktop host not attached in browser preview', 'neutral'];
}

export function App() {
  return isNativeHost ? <LiveStudio /> : <DemoApp />;
}

function DemoApp() {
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
  const [mode, setMode] = useState<ComposerMode>('code');
  const [view, setView] = useState<AppView>('session');
  const [changesFileId, setChangesFileId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [sessions, setSessions] = useState<DemoSession[]>(initialSessions);
  const [projects, setProjects] = useState<Project[]>(() =>
    DEMO_PROJECTS.map((project) => ({ ...project })),
  );
  const [worktrees, setWorktrees] = useState<Record<string, Worktree[]>>(initialWorktrees);
  const [selectedProjectId, setSelectedProjectId] = useState(
    DEMO_PROJECTS[0]?.id ?? '',
  );
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [mcpEnabled, setMcpEnabled] = useStoredState<Record<string, boolean>>(
    'toucan.mcp.demo',
    MCP_DEFAULT_ENABLED,
    isBooleanRecord,
  );
  const [activeId, setActiveId] = useState('new-initial');
  const [agentId, setAgentId] = useState('build');
  const [modelId, setModelId] = useState('deepseek-v4.1');
  const [effort, setEffort] = useState<Effort>(MODELS[0]?.variant ?? 'Max');
  const [composerText, setComposerText] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [info, setInfo] = useState<HostInfo | null>(null);

  const { status: server, refreshing: serverRefreshing, refresh: refreshServer } =
    useServerStatus();

  const toastTimer = useRef<number | null>(null);
  const enteringTimer = useRef<number | null>(null);
  const replyTimers = useRef<number[]>([]);
  const newSessionCounter = useRef(1);
  const sendFlip = useRef<{ sessionId: string; startTop: number } | null>(null);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const liveQueueIndex = useRef(0);
  const activeRunsRef = useRef<Record<string, string>>({});
  const cancelledRunsRef = useRef<Set<string>>(new Set());
  const advanceQueueRef = useRef<(sessionId: string) => void>(() => undefined);

  const activeSession = sessions.find((session) => session.id === activeId) ?? sessions[0];
  const pending = activeSession.status === 'active';
  const isHome = view === 'session' && Boolean(activeSession.isNew);
  const showSummary =
    view === 'session' && mode === 'code' && !activeSession.isNew && summaryOpen;
  const mcpServers = useMemo<McpServerConfig[]>(
    () =>
      DEMO_MCP_SERVERS.map((server) => ({
        ...server,
        enabled: mcpEnabled[server.id] ?? server.enabled,
      })),
    [mcpEnabled],
  );

  const notify = useCallback((text: string, tone: ToastTone = 'neutral') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const schedule = useCallback((fn: () => void, delay: number) => {
    const id = window.setTimeout(() => {
      replyTimers.current = replyTimers.current.filter((timer) => timer !== id);
      fn();
    }, delay);
    replyTimers.current.push(id);
    return id;
  }, []);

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
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      if (enteringTimer.current !== null) window.clearTimeout(enteringTimer.current);
      replyTimers.current.forEach((timer) => window.clearTimeout(timer));
      replyTimers.current = [];
    };
  }, []);

  /**
   * Play a progressive scripted reply: a running assistant shell is appended
   * immediately and each `DemoStep` lands on its own timer, so thinking, text,
   * tools and changed files arrive step by step like a real agent loop.
   */
  const startScript = useCallback(
    (
      sessionId: string,
      script: DemoScript,
      opts: {
        keepActive?: boolean;
        onDone?: () => void;
      } = {},
    ) => {
      const startedAt = Date.now();
      const messageId = `${script.reply.id}-${startedAt}-${newSessionCounter.current++}`;
      activeRunsRef.current[sessionId] = messageId;
      const shell: AssistantMessage = {
        id: messageId,
        role: 'assistant',
        meta: script.reply.meta,
        time: nowClock(),
        startedAt,
        running: true,
        parts: [],
        footer: script.reply.footer,
      };
      setSessions((previous) =>
        previous.map((session) =>
          session.id === sessionId
            ? {
                ...session,
                status: 'active',
                updatedLabel: 'now',
                messages: [...session.messages, shell],
              }
            : session,
        ),
      );

      let elapsed = 0;
      for (const step of script.steps) {
        elapsed += step.delay;
        schedule(() => {
          if (cancelledRunsRef.current.has(messageId)) return;
          setSessions((previous) =>
            previous.map((session) => {
              if (session.id !== sessionId) return session;
              const messages = session.messages.map((message) =>
                message.id === messageId && message.role === 'assistant'
                  ? applyDemoStep(message, step)
                  : message,
              );
              const changes =
                step.kind === 'changes' ? step.changes : session.changes;
              const status =
                step.kind === 'finish' && !opts.keepActive
                  ? 'ready'
                  : session.status;
              return {
                ...session,
                status,
                updatedLabel: 'now',
                messages,
                changes,
              };
            }),
          );
        }, elapsed);
      }
      if (opts.onDone) {
        schedule(() => {
          if (cancelledRunsRef.current.has(messageId)) return;
          opts.onDone?.();
        }, elapsed + 60);
      }
      return { messageId, totalDelay: elapsed };
    },
    [schedule],
  );

  // Slide the composer from its centred Home position down into the thread dock
  // when a draft becomes a real chat. Respects reduced-motion.
  useLayoutEffect(() => {
    const flip = sendFlip.current;
    if (!flip || flip.sessionId !== activeId || activeSession.isNew) return;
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
  }, [activeId, activeSession.isNew]);

  const focusComposer = useCallback((delay = 40) => {
    window.setTimeout(() => {
      window.dispatchEvent(new Event('toucan:focus-composer'));
    }, delay);
  }, []);

  const modelEffort = useCallback((session: DemoSession): Effort => {
    if (session.effort) return session.effort;
    return MODELS.find((model) => model.id === session.modelId)?.variant ?? 'Max';
  }, []);

  const selectSession = useCallback(
    (id: string) => {
      const session = sessions.find((item) => item.id === id);
      if (!session) return;
      setActiveId(id);
      setAgentId(session.agentId);
      setModelId(session.modelId);
      setEffort(modelEffort(session));
      setComposerText('');
      setView('session');
    },
    [modelEffort, sessions],
  );

  const selectedProject = useCallback(
    (projectId: string | undefined) =>
      projects.find((project) => project.id === projectId) ?? projects[0],
    [projects],
  );

  const createSession = useCallback(() => {
    setView('session');
    const draft = sessions.find((session) => session.isNew);
    if (draft) {
      if (draft.id !== activeId) {
        setActiveId(draft.id);
        setAgentId(draft.agentId);
        setModelId(draft.modelId);
        setEffort(modelEffort(draft));
        setComposerText('');
      }
      focusComposer();
      return;
    }
    const id = `new-${Date.now()}-${newSessionCounter.current++}`;
    const project = selectedProject(selectedProjectId);
    const fresh = createNewSession(id, project?.id, project?.branch ?? 'main');
    setSessions((previous) => [fresh, ...previous]);
    setActiveId(id);
    setAgentId(fresh.agentId);
    setModelId(fresh.modelId);
    setEffort(modelEffort(fresh));
    setComposerText('');
    focusComposer(60);
  }, [activeId, focusComposer, modelEffort, selectedProject, selectedProjectId, sessions]);

  const startProjectChat = useCallback(
    (projectId: string) => {
      const project = projects.find((item) => item.id === projectId);
      if (!project) return;
      setMode('code');
      setView('session');
      setSelectedProjectId(projectId);
      const draft = sessions.find((session) => session.isNew);
      if (draft) {
        setSessions((previous) =>
          previous.map((session) =>
            session.id === draft.id
              ? { ...session, projectId: project.id, branch: project.branch }
              : session,
          ),
        );
        setActiveId(draft.id);
        setAgentId(draft.agentId);
        setModelId(draft.modelId);
        setEffort(modelEffort(draft));
        setComposerText('');
        focusComposer();
        return;
      }
      const id = `new-${Date.now()}-${newSessionCounter.current++}`;
      const fresh = createNewSession(id, project.id, project.branch);
      setSessions((previous) => [fresh, ...previous]);
      setActiveId(id);
      setAgentId(fresh.agentId);
      setModelId(fresh.modelId);
      setEffort(modelEffort(fresh));
      setComposerText('');
      focusComposer(60);
    },
    [focusComposer, modelEffort, projects, sessions],
  );

  const handleModeChange = useCallback((next: ComposerMode) => {
    setMode(next);
    setView('session');
  }, []);

  const handleResizeWidth = useCallback(
    (next: number) => {
      setSidebarWidth(clampSidebarWidth(next));
    },
    [setSidebarWidth],
  );

  const handleResizeSummaryWidth = useCallback(
    (next: number) => {
      setSummaryWidth(clampSummaryWidth(next));
    },
    [setSummaryWidth],
  );

  const handleDraftProjectChange = useCallback(
    (projectId: string) => {
      const project = projects.find((item) => item.id === projectId);
      if (!project) return;
      setSelectedProjectId(projectId);
      setSessions((previous) =>
        previous.map((session) =>
          session.id === activeId && session.isNew
            ? { ...session, projectId: project.id, branch: project.branch }
            : session,
        ),
      );
    },
    [activeId, projects],
  );

  const handleDraftBranchChange = useCallback(
    (branch: string) => {
      setSessions((previous) =>
        previous.map((session) =>
          session.id === activeId && session.isNew
            ? { ...session, branch }
            : session,
        ),
      );
    },
    [activeId],
  );

  const handleCreateWorktree = useCallback(() => {
    const project =
      selectedProject(activeSession.isNew ? activeSession.projectId : selectedProjectId);
    if (!project) return;
    const existing =
      worktrees[project.id] ?? [
        { id: `${project.id}-${project.branch}`, branch: project.branch, path: project.path },
      ];
    const branches = new Set(existing.map((worktree) => worktree.branch));
    let counter = existing.length + 1;
    let branch = `worktree-${counter}`;
    while (branches.has(branch)) {
      counter += 1;
      branch = `worktree-${counter}`;
    }
    const created: Worktree = {
      id: `${project.id}-${branch}`,
      branch,
      path: `C:\\repos\\${project.id}-${branch}`,
    };
    setWorktrees((previous) => ({
      ...previous,
      [project.id]: [...existing, created],
    }));
    setSessions((previous) =>
      previous.map((session) =>
        session.id === activeId && session.isNew
          ? { ...session, projectId: project.id, branch }
          : session,
      ),
    );
    notify(`Worktree ${branch} created · demo state`, 'success');
  }, [activeId, activeSession.isNew, activeSession.projectId, notify, selectedProject, selectedProjectId, worktrees]);

  const handleCreateProject = useCallback(
    (name: string, branch: string) => {
      const slugBase =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'project';
      let id = slugBase;
      let counter = 2;
      while (projects.some((project) => project.id === id)) {
        id = `${slugBase}-${counter++}`;
      }
      const project: Project = {
        id,
        name,
        glyph: name.charAt(0).toUpperCase() || 'P',
        branch: branch.trim() || 'main',
        path: `C:\\repos\\${id}`,
      };
      const firstWorktree: Worktree = {
        id: `${id}-${project.branch}`,
        branch: project.branch,
        path: project.path,
      };
      setProjects((previous) => [...previous, project]);
      setWorktrees((previous) => ({ ...previous, [id]: [firstWorktree] }));
      setSelectedProjectId(project.id);
      setSessions((previous) =>
        previous.map((session) =>
          session.id === activeId && session.isNew
            ? { ...session, projectId: project.id, branch: project.branch }
            : session,
        ),
      );
      setProjectDialogOpen(false);
      notify(`Project “${project.name}” added`, 'success');
    },
    [activeId, notify, projects],
  );

  const handleToggleFinished = useCallback(
    (sessionId: string) => {
      const session = sessions.find((item) => item.id === sessionId);
      if (!session || session.isNew || session.isLiveDemo) return;
      const nextFinished = !session.finished;
      const projectId =
        session.projectId ?? selectedProjectId ?? projects[0]?.id ?? '';
      const project = projects.find((item) => item.id === projectId);
      setSessions((previous) =>
        previous.map((item) =>
          item.id === sessionId
            ? {
                ...item,
                finished: nextFinished,
                projectId: nextFinished ? projectId : item.projectId,
              }
            : item,
        ),
      );
      if (nextFinished) {
        notify(`Finished · moved under ${project?.name ?? 'Projects'}`, 'success');
      } else {
        notify('Reopened · moved back to Chats', 'neutral');
      }
    },
    [notify, projects, selectedProjectId, sessions],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      const target = sessions.find((session) => session.id === sessionId);
      if (!target || target.isNew || target.isLiveDemo) return;
      const remaining = sessions.filter((session) => session.id !== sessionId);
      let nextSessions = remaining;
      if (!remaining.some((session) => session.isNew)) {
        const project = selectedProject(selectedProjectId);
        const fresh = createNewSession(
          `new-${Date.now()}-${newSessionCounter.current++}`,
          project?.id,
          project?.branch ?? 'main',
        );
        nextSessions = [fresh, ...remaining];
      }
      setSessions(nextSessions);
      if (activeId === sessionId) {
        const next = nextSessions.find((session) => session.isNew) ?? nextSessions[0];
        setActiveId(next.id);
        setAgentId(next.agentId);
        setModelId(next.modelId);
        setEffort(modelEffort(next));
        setComposerText('');
        setView('session');
      }
      notify(`Deleted “${target.title}”`, 'neutral');
    },
    [activeId, modelEffort, notify, selectedProject, selectedProjectId, sessions],
  );

  const handleToggleMcp = useCallback(
    (id: string) => {
      const server = DEMO_MCP_SERVERS.find((item) => item.id === id);
      if (!server) return;
      const currentlyEnabled = mcpEnabled[id] ?? server.enabled;
      setMcpEnabled((previous) => ({
        ...previous,
        [id]: !(previous[id] ?? server.enabled),
      }));
      notify(
        `${server.name} MCP ${currentlyEnabled ? 'disabled' : 'enabled'} · demo state`,
        'neutral',
      );
    },
    [mcpEnabled, notify, setMcpEnabled],
  );

  const handleAgentChange = useCallback(
    (id: string) => {
      setAgentId(id);
      setSessions((previous) =>
        previous.map((session) =>
          session.id === activeId ? { ...session, agentId: id } : session,
        ),
      );
    },
    [activeId],
  );

  const handleModelChange = useCallback(
    (id: string) => {
      const nextEffort = MODELS.find((model) => model.id === id)?.variant ?? effort;
      setModelId(id);
      setEffort(nextEffort);
      setSessions((previous) =>
        previous.map((session) =>
          session.id === activeId
            ? { ...session, modelId: id, effort: nextEffort }
            : session,
        ),
      );
    },
    [activeId, effort],
  );

  const handleEffortChange = useCallback(
    (next: Effort) => {
      setEffort(next);
      setSessions((previous) =>
        previous.map((session) =>
          session.id === activeId ? { ...session, effort: next } : session,
        ),
      );
    },
    [activeId],
  );

  const handleToggleTask = useCallback(
    (taskId: string) => {
      setSessions((previous) =>
        previous.map((session) => {
          if (session.id !== activeId) return session;
          return {
            ...session,
            plan: {
              ...session.plan,
              tasks: session.plan.tasks.map((task) =>
                task.id === taskId ? { ...task, done: !task.done } : task,
              ),
            },
          };
        }),
      );
    },
    [activeId],
  );

  const handleAsk = useCallback(
    (prompt: string) => {
      setComposerText(prompt);
      focusComposer();
    },
    [focusComposer],
  );

  const handleUseStarter = handleAsk;

  /** After a turn ends, start a steered pending message, else the next queued prompt. */
  const advanceQueue = useCallback(
    (sessionId: string) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      if (!session) return;
      const pendingUser = session.messages.find(
        (message): message is UserMessage =>
          message.role === 'user' && Boolean(message.pending),
      );
      if (pendingUser) {
        setSessions((previous) =>
          previous.map((item) =>
            item.id === sessionId
              ? {
                  ...item,
                  status: 'active',
                  updatedLabel: 'now',
                  messages: item.messages.map((message) =>
                    message.id === pendingUser.id && message.role === 'user'
                      ? { ...message, pending: false }
                      : message,
                  ),
                }
              : item,
          ),
        );
        startScript(
          sessionId,
          createDemoScript(
            pendingUser.text,
            session.agentId,
            session.modelId,
            Date.now(),
          ),
          { onDone: () => advanceQueueRef.current(sessionId) },
        );
        return;
      }
      const queued = session.queue?.[0];
      if (queued) {
        const userMessage: UserMessage = {
          id: `user-${Date.now()}-${newSessionCounter.current++}`,
          role: 'user',
          time: nowClock(),
          text: queued.text,
        };
        setSessions((previous) =>
          previous.map((item) =>
            item.id === sessionId
              ? {
                  ...item,
                  queue: (item.queue ?? []).slice(1),
                  status: 'active',
                  updatedLabel: 'now',
                  messages: [...item.messages, userMessage],
                }
              : item,
          ),
        );
        startScript(
          sessionId,
          createDemoScript(
            queued.text,
            session.agentId,
            session.modelId,
            Date.now(),
          ),
          { onDone: () => advanceQueueRef.current(sessionId) },
        );
        return;
      }
      setSessions((previous) =>
        previous.map((item) =>
          item.id === sessionId && item.status === 'active'
            ? { ...item, status: 'ready', updatedLabel: 'now' }
            : item,
        ),
      );
    },
    [startScript],
  );
  advanceQueueRef.current = advanceQueue;

  const handleSteer = useCallback(() => {
    const text = composerText.trim();
    if (!text) return;
    const session = sessionsRef.current.find((item) => item.id === activeId);
    if (!session || session.status !== 'active' || session.isLiveDemo) return;
    const userMessage: UserMessage = {
      id: `user-${Date.now()}-${newSessionCounter.current++}`,
      role: 'user',
      time: nowClock(),
      text,
      pending: true,
    };
    setSessions((previous) =>
      previous.map((item) =>
        item.id === session.id
          ? {
              ...item,
              updatedLabel: 'now',
              messages: [...item.messages, userMessage],
            }
          : item,
      ),
    );
    setComposerText('');
  }, [activeId, composerText]);

  const handleStop = useCallback(
    (sessionId: string) => {
      const messageId = activeRunsRef.current[sessionId];
      if (!messageId) return;
      cancelledRunsRef.current.add(messageId);
      delete activeRunsRef.current[sessionId];
      setSessions((previous) =>
        previous.map((session) => {
          if (session.id !== sessionId) return session;
          const messages = session.messages.flatMap((message) => {
            if (message.id !== messageId || message.role !== 'assistant') {
              return [message];
            }
            if (message.parts.length === 0) return [];
            const elapsed = message.startedAt
              ? Math.max(1, Math.round((Date.now() - message.startedAt) / 1000))
              : 1;
            return [
              {
                ...message,
                running: false,
                activity: undefined,
                activityDetail: undefined,
                duration: `${elapsed}s`,
              },
            ];
          });
          return { ...session, messages, status: 'ready', updatedLabel: 'now' };
        }),
      );
      schedule(() => advanceQueueRef.current(sessionId), 80);
    },
    [schedule],
  );

  const handleSteerQueued = useCallback((sessionId: string, itemId: string) => {
    const session = sessionsRef.current.find((item) => item.id === sessionId);
    const queued = session?.queue?.find((item) => item.id === itemId);
    if (!session || !queued) return;
    const userMessage: UserMessage = {
      id: `user-${Date.now()}-${newSessionCounter.current++}`,
      role: 'user',
      time: nowClock(),
      text: queued.text,
      pending: true,
    };
    setSessions((previous) =>
      previous.map((item) =>
        item.id === sessionId
          ? {
              ...item,
              queue: (item.queue ?? []).filter((entry) => entry.id !== itemId),
              updatedLabel: 'now',
              messages: [...item.messages, userMessage],
            }
          : item,
      ),
    );
  }, []);

  const handleReturnQueued = useCallback(
    (sessionId: string, itemId: string) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      const queued = session?.queue?.find((item) => item.id === itemId);
      if (!session || !queued) return;
      setSessions((previous) =>
        previous.map((item) =>
          item.id === sessionId
            ? {
                ...item,
                queue: (item.queue ?? []).filter((entry) => entry.id !== itemId),
              }
            : item,
        ),
      );
      setComposerText((previous) =>
        previous.trim().length > 0 ? `${previous}\n${queued.text}` : queued.text,
      );
      focusComposer();
    },
    [focusComposer],
  );

  const handleDeleteQueued = useCallback((sessionId: string, itemId: string) => {
    setSessions((previous) =>
      previous.map((item) =>
        item.id === sessionId
          ? {
              ...item,
              queue: (item.queue ?? []).filter((entry) => entry.id !== itemId),
            }
          : item,
      ),
    );
  }, []);

  const handleReorderQueue = useCallback(
    (sessionId: string, orderedIds: string[]) => {
      setSessions((previous) =>
        previous.map((item) => {
          if (item.id !== sessionId) return item;
          const current = item.queue ?? [];
          const map = new Map(current.map((entry) => [entry.id, entry]));
          const next = orderedIds
            .map((id) => map.get(id))
            .filter((entry): entry is QueuedPrompt => Boolean(entry));
          return next.length === current.length ? { ...item, queue: next } : item;
        }),
      );
    },
    [],
  );

  const handleSend = useCallback(() => {
    const text = composerText.trim();
    if (!text) return;
    if (activeSession.isLiveDemo) return;
    const sessionId = activeSession.id;
    if (pending) {
      const queued: QueuedPrompt = {
        id: `queued-${Date.now()}-${newSessionCounter.current++}`,
        text,
      };
      setSessions((previous) =>
        previous.map((session) =>
          session.id === sessionId
            ? {
                ...session,
                updatedLabel: 'now',
                queue: [...(session.queue ?? []), queued],
              }
            : session,
        ),
      );
      setComposerText('');
      return;
    }

    const fromHome = Boolean(activeSession.isNew) && view === 'session';
    if (fromHome) {
      const rect = document
        .querySelector<HTMLElement>('.composer-wrap')
        ?.getBoundingClientRect();
      if (rect) sendFlip.current = { sessionId, startTop: rect.top };
      setEnteringId(sessionId);
      if (enteringTimer.current !== null) window.clearTimeout(enteringTimer.current);
      enteringTimer.current = window.setTimeout(() => setEnteringId(null), 360);
    }

    const projectId =
      activeSession.projectId ??
      (mode === 'code'
        ? selectedProjectId || projects[0]?.id
        : undefined);
    const project = projects.find((item) => item.id === projectId);
    const branch = activeSession.isNew
      ? activeSession.branch || project?.branch || 'main'
      : activeSession.branch;
    const userMessage: UserMessage = {
      id: `user-${Date.now()}-${newSessionCounter.current++}`,
      role: 'user',
      time: nowClock(),
      text,
    };

    setSessions((previous) =>
      previous.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              title: session.isNew ? titleFromPrompt(text) : session.title,
              isNew: false,
              status: 'active',
              updatedLabel: 'now',
              projectId: projectId ?? session.projectId,
              branch,
              messages: [...session.messages, userMessage],
            }
          : session,
      ),
    );
    setComposerText('');
    const script = createDemoScript(text, agentId, modelId, Date.now());
    startScript(sessionId, script, {
      onDone: () => advanceQueueRef.current(sessionId),
    });
  }, [
    activeSession,
    agentId,
    composerText,
    mode,
    modelId,
    pending,
    projects,
    selectedProjectId,
    startScript,
    view,
  ]);

  const runQuestionFollowUp = useCallback(
    (
      sessionId: string,
      messageId: string,
      questionId: string,
      answer: QuestionAnswer,
      opts: { keepActive?: boolean; onDone?: () => void } = {},
    ) => {
      const session = sessionsRef.current.find((item) => item.id === sessionId);
      const modelId = session?.modelId ?? 'deepseek-v4.1';
      setSessions((previous) =>
        previous.map((item) =>
          item.id === sessionId
            ? {
                ...item,
                status: 'active',
                updatedLabel: 'now',
                messages: item.messages.map((message) =>
                  message.id === messageId && message.role === 'assistant'
                    ? {
                        ...message,
                        parts: message.parts.map((part) =>
                          part.kind === 'question' && part.id === questionId
                            ? { ...part, answer }
                            : part,
                        ),
                      }
                    : message,
                ),
              }
            : item,
        ),
      );
      startScript(
        sessionId,
        createQuestionFollowUpScript(questionId, answer, modelId, Date.now()),
        opts,
      );
    },
    [startScript],
  );

  const handleAnswerQuestion = useCallback(
    (
      sessionId: string,
      messageId: string,
      questionId: string,
      answer: QuestionAnswer,
    ) => {
      runQuestionFollowUp(sessionId, messageId, questionId, answer, {
        onDone: () => advanceQueueRef.current(sessionId),
      });
    },
    [runQuestionFollowUp],
  );

  // Always-on standard chat: loops through the demo queue forever, showing the
  // agentic loop step by step (thinking, tools, streamed text, edits, Ask-User).
  useEffect(() => {
    const play = () => {
      const entry = LIVE_DEMO_QUEUE[liveQueueIndex.current % LIVE_DEMO_QUEUE.length];
      if (!entry) return;
      const cyclePos = liveQueueIndex.current % LIVE_DEMO_QUEUE.length;
      liveQueueIndex.current += 1;
      const session = sessionsRef.current.find((item) => item.id === LIVE_DEMO_ID);
      if (!session) return;
      const script = createDemoScript(entry.prompt, 'build', 'deepseek-v4.1', Date.now());
      const question = script.reply.parts.find(
        (part): part is QuestionPart => part.kind === 'question',
      );
      const userMessage: UserMessage = {
        id: `live-user-${Date.now()}-${newSessionCounter.current++}`,
        role: 'user',
        time: nowClock(),
        text: entry.prompt,
      };
      setSessions((previous) =>
        previous.map((item) =>
          item.id === LIVE_DEMO_ID
            ? {
                ...item,
                status: 'active',
                updatedLabel: 'now',
                plan: {
                  ...item.plan,
                  tasks: item.plan.tasks.map((task, index) => ({
                    ...task,
                    done: index < cyclePos,
                    current: index === cyclePos,
                  })),
                },
                messages: [...item.messages.slice(-LIVE_DEMO_HISTORY), userMessage],
              }
            : item,
        ),
      );
      const next = () => {
        setSessions((previous) =>
          previous.map((item) =>
            item.id === LIVE_DEMO_ID
              ? {
                  ...item,
                  plan: {
                    ...item.plan,
                    tasks: item.plan.tasks.map((task, index) => ({
                      ...task,
                      done: index <= cyclePos ? true : task.done,
                      current: false,
                    })),
                  },
                }
              : item,
          ),
        );
        schedule(() => play(), LIVE_DEMO_PAUSE_MS);
      };
      const { messageId, totalDelay } = startScript(LIVE_DEMO_ID, script, {
        keepActive: true,
        ...(question ? {} : { onDone: next }),
      });
      if (question) {
        schedule(() => {
          runQuestionFollowUp(
            LIVE_DEMO_ID,
            messageId,
            question.id,
            LIVE_DEMO_QUESTION_ANSWER,
            { keepActive: true, onDone: next },
          );
        }, totalDelay + LIVE_DEMO_QUESTION_PAUSE_MS);
      }
    };
    const timer = window.setTimeout(() => play(), 650);
    replyTimers.current.push(timer);
    return () => {
      window.clearTimeout(timer);
      replyTimers.current = replyTimers.current.filter((item) => item !== timer);
    };
  }, [runQuestionFollowUp, schedule, startScript]);

  const refreshWithToast = useCallback(async () => {
    const next = await refreshServer();
    const [text, tone] = serverToast(next);
    notify(text, tone);
    return next;
  }, [notify, refreshServer]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const sessionCommands: PaletteCommand[] = sessions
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
        detail: 'Group finished chats under a project',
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
        detail: 'Probe the registered OpenCode service through the Rust host',
        icon: 'refresh',
        keywords: ['opencode', 'host', 'probe', 'health'],
        run: () => void refreshWithToast(),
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
        detail: 'Under construction · MCP servers live in Summary for now',
        icon: 'integrations',
        keywords: ['mcp', 'plugins', 'catalog'],
        run: () => setView('integrations'),
      },
    ];

    if (activeSession.changes.files.length > 0) {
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

    const projectCommands: PaletteCommand[] = projects.map((project) => {
      const done = sessions.filter(
        (session) => session.finished && session.projectId === project.id,
      ).length;
      return {
        id: `project-${project.id}`,
        group: 'Projects',
        label: project.name,
        detail: `${project.branch} · ${done} finished`,
        icon: 'project',
        keywords: ['project', 'start chat', 'workspace', project.branch],
        run: () => startProjectChat(project.id),
      };
    });

    return [
      ...sessionCommands,
      ...actionCommands,
      ...pageCommands,
      ...projectCommands,
    ];
  }, [
    activeSession,
    createSession,
    handleModeChange,
    isHome,
    mode,
    projects,
    refreshWithToast,
    selectSession,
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

  const renderMain = () => {
    if (view === 'stats') return <StatsPage />;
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
          onBack={() => {
            setChangesFileId(null);
            setView('session');
          }}
        />
      );
    }

    if (isHome) {
      const homeProject =
        projects.find((project) => project.id === (activeSession.projectId ?? selectedProjectId)) ??
        projects[0] ??
        null;
      const homeWorktrees = homeProject
        ? worktrees[homeProject.id] ?? [
            {
              id: `${homeProject.id}-default`,
              branch: homeProject.branch,
              path: homeProject.path,
            },
          ]
        : [];
      return (
        <div className="stage stage--home">
          <Home
            mode={mode}
            composerText={composerText}
            onComposerTextChange={setComposerText}
            onSend={handleSend}
            agentId={agentId}
            modelId={modelId}
            effort={effort}
            onAgentChange={handleAgentChange}
            onModelChange={handleModelChange}
            onEffortChange={handleEffortChange}
            pending={pending}
            onUseStarter={handleUseStarter}
            projects={projects}
            projectId={homeProject?.id}
            branch={activeSession.branch || homeProject?.branch || 'main'}
            worktrees={homeWorktrees}
            onProjectChange={handleDraftProjectChange}
            onBranchChange={handleDraftBranchChange}
            onCreateWorktree={handleCreateWorktree}
            onAddProject={() => setProjectDialogOpen(true)}
          />
        </div>
      );
    }

    return (
      <div className={`stage ${enteringId === activeSession.id ? 'stage--entering' : ''}`}>
        <Thread
          session={activeSession}
          pending={pending}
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
            agentId={agentId}
            modelId={modelId}
            effort={effort}
            onAgentChange={handleAgentChange}
            onModelChange={handleModelChange}
            onEffortChange={handleEffortChange}
            context={activeSession.context}
            pending={pending}
            queue={activeSession.queue ?? []}
            queueEnabled={!activeSession.isLiveDemo}
            onSteer={handleSteer}
            onStop={() => handleStop(activeSession.id)}
            onQueueSteer={(id) => handleSteerQueued(activeSession.id, id)}
            onQueueReturn={(id) => handleReturnQueued(activeSession.id, id)}
            onQueueDelete={(id) => handleDeleteQueued(activeSession.id, id)}
            onQueueReorder={(ids) => handleReorderQueue(activeSession.id, ids)}
          />
        </div>
      </div>
    );
  };

  const titlebarChat: TitlebarChat | null =
    view === 'session' && !activeSession.isNew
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
          activeId={activeSession.id}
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

      {showSummary && (
        <SummaryPanel
          session={activeSession}
          mcpServers={mcpServers}
          onToggleMcp={handleToggleMcp}
          onToggleTask={handleToggleTask}
          summaryWidth={summaryWidth}
          onResizeWidth={handleResizeSummaryWidth}
          onClose={() => setSummaryOpen(false)}
          onOpenChanges={() => {
            setChangesFileId(null);
            setView('changes');
          }}
          onAsk={handleAsk}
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
        />
      )}

      {projectDialogOpen && (
        <NewProjectDialog
          existingNames={projects.map((project) => project.name)}
          onCreate={handleCreateProject}
          onClose={() => setProjectDialogOpen(false)}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
