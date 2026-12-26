import {
  Archive,
  BarChart3,
  CalendarClock,
  Check,
  ChevronRight,
  GitPullRequest,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Plug,
  RotateCcw,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useClickOutside } from '../lib/hooks';
import { isBooleanRecord, usePersistedPreference, useStoredState } from '../lib/persist';
import type {
  AppView,
  ComposerMode,
  DemoSession,
  Project,
  ServerStatus,
} from '../types';
import { AppMenu } from './AppMenu';
import { ModeSwitch } from './ModeSwitch';
import { ScrollOverlay } from './OverlayScroll';
import { ServerPopover, serverCopy } from './ServerPopover';

interface SidebarProps {
  view: AppView;
  onNavigate: (view: AppView) => void;
  sessions: DemoSession[];
  activeId: string;
  projects: Project[];
  mode: ComposerMode;
  sidebarWidth: number;
  onResizeWidth: (width: number) => void;
  onModeChange: (mode: ComposerMode) => void;
  onSelectSession: (id: string) => void;
  onFinishToggle: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onNewSession: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onToggleSidebar: () => void;
  onAddProject: () => void;
  onStartProjectChat: (projectId: string) => void;
  server: ServerStatus | null;
  serverRefreshing: boolean;
  onRefreshServer: () => Promise<ServerStatus | null>;
  live?: boolean;
}

const NAV_ITEMS: {
  view: AppView;
  label: string;
  icon: typeof Search;
}[] = [
  { view: 'issues', label: 'Issues & PRs', icon: GitPullRequest },
  { view: 'schedules', label: 'Scheduled tasks', icon: CalendarClock },
  { view: 'archive', label: 'Archive', icon: Archive },
  { view: 'stats', label: 'Statistics', icon: BarChart3 },
  { view: 'integrations', label: 'Integrations', icon: Plug },
];

const SECTION_STATES = ['open', 'closed'] as const;

function ChatRow({
  session,
  active,
  onSelect,
  onFinishToggle,
  onDeleteSession,
}: {
  session: DemoSession;
  active: boolean;
  onSelect: (id: string) => void;
  onFinishToggle: (id: string) => void;
  onDeleteSession: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const anchor = useClickOutside<HTMLDivElement>(menuOpen, () => setMenuOpen(false));
  const running = session.status === 'active';
  const unread = session.status === 'ready' && !active;
  const live = Boolean(session.isLiveDemo);

  return (
    <div
      className={`chat-row ${active ? 'is-active' : ''} ${menuOpen ? 'is-menu-open' : ''} ${live ? 'chat-row--live' : ''}`}
      ref={anchor}
    >
      <button
        type="button"
        className="chat-row__open"
        onClick={() => onSelect(session.id)}
        aria-current={active ? 'page' : undefined}
      >
        <span className="chat-row__title">{session.title}</span>
      </button>
      <span className="chat-row__slot">
        {running ? (
          <span
            className="chat-row__signal chat-row__spinner is-spinning"
            role="status"
            aria-label={live ? 'Always-on demo running' : 'Working'}
            title="Working"
          />
        ) : unread ? (
          <span
            className="chat-row__signal chat-row__unread"
            role="status"
            aria-label="Ready for review"
            title="Ready for review"
          />
        ) : null}
        {!live && (
          <button
            type="button"
            className={`row-more ${menuOpen ? 'is-open' : ''}`}
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Chat options for ${session.title}`}
            title="Chat options"
          >
            <MoreHorizontal size={16} strokeWidth={1.9} />
          </button>
        )}
      </span>
      {menuOpen && !live && (
        <div className="chat-menu" role="menu" aria-label={`Options for ${session.title}`}>
          <button
            type="button"
            role="menuitem"
            className="chat-menu__item"
            onClick={() => {
              setMenuOpen(false);
              onFinishToggle(session.id);
            }}
          >
            <Check size={14} strokeWidth={2} />
            <span>Finish</span>
          </button>
          <div className="chat-menu__divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="chat-menu__item chat-menu__item--danger"
            onClick={() => {
              setMenuOpen(false);
              onDeleteSession(session.id);
            }}
          >
            <Trash2 size={14} strokeWidth={1.9} />
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );
}

function ProjectTaskRow({
  session,
  active,
  onSelect,
  onFinishToggle,
  onDeleteSession,
}: {
  session: DemoSession;
  active: boolean;
  onSelect: (id: string) => void;
  onFinishToggle: (id: string) => void;
  onDeleteSession: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const anchor = useClickOutside<HTMLDivElement>(menuOpen, () => setMenuOpen(false));

  return (
    <div
      className={`project-task ${active ? 'is-active' : ''} ${menuOpen ? 'is-menu-open' : ''}`}
      ref={anchor}
    >
      <button
        type="button"
        className="project-task__open"
        onClick={() => onSelect(session.id)}
        aria-current={active ? 'page' : undefined}
      >
        <Check size={13} strokeWidth={2.2} />
        <span className="project-task__title">{session.title}</span>
      </button>
      <button
        type="button"
        className={`row-more row-more--small ${menuOpen ? 'is-open' : ''}`}
        onClick={() => setMenuOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Task options for ${session.title}`}
        title="Task options"
      >
        <MoreHorizontal size={15} strokeWidth={1.9} />
      </button>
      {menuOpen && (
        <div className="chat-menu" role="menu" aria-label={`Options for ${session.title}`}>
          <button
            type="button"
            role="menuitem"
            className="chat-menu__item"
            onClick={() => {
              setMenuOpen(false);
              onFinishToggle(session.id);
            }}
          >
            <RotateCcw size={14} strokeWidth={1.9} />
            <span>Reopen</span>
          </button>
          <div className="chat-menu__divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="chat-menu__item chat-menu__item--danger"
            onClick={() => {
              setMenuOpen(false);
              onDeleteSession(session.id);
            }}
          >
            <Trash2 size={14} strokeWidth={1.9} />
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  view,
  onNavigate,
  sessions,
  activeId,
  projects,
  mode,
  sidebarWidth,
  onResizeWidth,
  onModeChange,
  onSelectSession,
  onFinishToggle,
  onDeleteSession,
  onNewSession,
  onOpenPalette,
  onOpenSettings,
  onToggleSidebar,
  onAddProject,
  onStartProjectChat,
  server,
  serverRefreshing,
  onRefreshServer,
  live = false,
}: SidebarProps) {
  const inSession = view === 'session';
  const scrollRef = useRef<HTMLDivElement>(null);
  const chats = sessions.filter((session) => !session.isNew && !session.finished);
  const [statusOpen, setStatusOpen] = useState(false);
  const statusAnchor = useClickOutside<HTMLDivElement>(statusOpen, () =>
    setStatusOpen(false),
  );
  const statusPill = serverCopy(server);
  const statusDot =
    statusPill.state === 'connected'
      ? 'ok'
      : statusPill.state === 'unavailable'
        ? 'error'
        : 'idle';
  const [chatsState, setChatsState] = usePersistedPreference<'open' | 'closed'>(
    'toucan.sidebar.chats',
    SECTION_STATES,
    'open',
  );
  const [projectsState, setProjectsState] = usePersistedPreference<'open' | 'closed'>(
    'toucan.sidebar.projects',
    SECTION_STATES,
    'open',
  );
  const [collapsedProjects, setCollapsedProjects] = useStoredState<
    Record<string, boolean>
  >('toucan.sidebar.projectCollapsed', {}, isBooleanRecord);
  const chatsOpen = chatsState === 'open';
  const projectsOpen = projectsState === 'open';

  const toggleProject = (projectId: string) => {
    setCollapsedProjects((previous) => ({
      ...previous,
      [projectId]: !previous[projectId],
    }));
  };

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    document.body.classList.add('is-resizing-sidebar');
    const onMove = (moveEvent: PointerEvent) => {
      onResizeWidth(startWidth + (moveEvent.clientX - startX));
    };
    const onEnd = () => {
      document.body.classList.remove('is-resizing-sidebar');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const onResizerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onResizeWidth(sidebarWidth - 16);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onResizeWidth(sidebarWidth + 16);
    }
  };

  return (
    <aside className="sidebar" aria-label="Navigation">
      <div className="sidebar__top" data-no-drag>
        <div className="sidebar__top-left">
          <AppMenu
            mode={mode}
            view={view}
            onNewSession={onNewSession}
            onAddProject={onAddProject}
            onOpenSettings={onOpenSettings}
            onModeChange={onModeChange}
            onNavigate={onNavigate}
            onRefreshServer={onRefreshServer}
          />
          <button
            type="button"
            className="titlebar__btn"
            onClick={onToggleSidebar}
            aria-label="Hide sidebar"
            title="Hide sidebar (Ctrl B)"
          >
            <PanelLeft size={17} strokeWidth={1.8} />
          </button>
        </div>
        <ModeSwitch mode={mode} onModeChange={onModeChange} />
      </div>

      <div ref={scrollRef} className="sidebar__scroll">
        <nav className="side-nav" aria-label="Workspace">
          <button type="button" className="side-item" onClick={onNewSession}>
            <Plus size={16} strokeWidth={1.9} />
            <span>New session</span>
            <kbd className="keycap side-item__key">Ctrl N</kbd>
          </button>
          <button type="button" className="side-item" onClick={onOpenPalette}>
            <Search size={16} strokeWidth={1.8} />
            <span>Search</span>
            <kbd className="keycap side-item__key">Ctrl K</kbd>
          </button>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.view;
            return (
              <button
                key={item.view}
                type="button"
                className={`side-item ${active ? 'is-active' : ''}`}
                onClick={() => onNavigate(item.view)}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={16} strokeWidth={1.8} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <section className="side-section" aria-label="Chats">
          <div className="side-section__bar">
            <button
              type="button"
              className="side-section__head"
              onClick={() => setChatsState(chatsOpen ? 'closed' : 'open')}
              aria-expanded={chatsOpen}
              aria-controls="sidebar-chats"
            >
              <ChevronRight
                size={14}
                strokeWidth={1.9}
                className={`side-section__chevron ${chatsOpen ? 'is-open' : ''}`}
              />
              <span>Chats</span>
              <span className="side-section__count">{chats.length}</span>
            </button>
          </div>
          {chatsOpen && (
            <div className="chat-list" id="sidebar-chats">
              {chats.length === 0 ? (
                <p className="side-empty">No working chats</p>
              ) : (
                chats.map((session) => (
                  <ChatRow
                    key={session.id}
                    session={session}
                    active={inSession && session.id === activeId}
                    onSelect={onSelectSession}
                    onFinishToggle={onFinishToggle}
                    onDeleteSession={onDeleteSession}
                  />
                ))
              )}
            </div>
          )}
        </section>

        <section className="side-section" aria-label="Projects">
          <div className="side-section__bar">
            <button
              type="button"
              className="side-section__head"
              onClick={() => setProjectsState(projectsOpen ? 'closed' : 'open')}
              aria-expanded={projectsOpen}
              aria-controls="sidebar-projects"
            >
              <ChevronRight
                size={14}
                strokeWidth={1.9}
                className={`side-section__chevron ${projectsOpen ? 'is-open' : ''}`}
              />
              <span>Projects</span>
              <span className="side-section__count">{projects.length}</span>
            </button>
            <button
              type="button"
              className="side-section__add"
              onClick={onAddProject}
              aria-label="Add project"
              title="Add project"
            >
              <Plus size={15} strokeWidth={1.9} />
            </button>
          </div>
          {projectsOpen && (
            <div className="project-list" id="sidebar-projects">
              {projects.map((project) => {
                const expanded = !collapsedProjects[project.id];
                const done = sessions.filter(
                  (session) => session.finished && session.projectId === project.id,
                );
                return (
                  <div className="project-group" key={project.id}>
                    <div
                      className={`project-head ${expanded ? 'is-expanded' : ''}`}
                    >
                      <button
                        type="button"
                        className="project-row"
                        onClick={() => toggleProject(project.id)}
                        aria-expanded={expanded}
                        title={`${expanded ? 'Collapse' : 'Expand'} ${project.name} · ${project.branch}`}
                      >
                        <span className="project-glyph" aria-hidden="true">
                          {project.glyph}
                        </span>
                        <span className="project-row__name">{project.name}</span>
                        {done.length > 0 && (
                          <span
                            className="project-row__count"
                            title={`${done.length} finished ${done.length === 1 ? 'task' : 'tasks'}`}
                          >
                            {done.length}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="project-row__add"
                        onClick={() => onStartProjectChat(project.id)}
                        aria-label={`New chat in ${project.name}`}
                        title={`New chat in ${project.name}`}
                      >
                        <Plus size={14} strokeWidth={1.9} />
                      </button>
                    </div>
                    {expanded && (
                      <div className="project-tasks">
                        {done.length === 0 ? (
                          <p className="project-empty">No finished tasks yet</p>
                        ) : (
                          done.map((session) => (
                            <ProjectTaskRow
                              key={session.id}
                              session={session}
                              active={inSession && session.id === activeId}
                              onSelect={onSelectSession}
                              onFinishToggle={onFinishToggle}
                              onDeleteSession={onDeleteSession}
                            />
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <ScrollOverlay targetRef={scrollRef} />

      <footer className="sidebar__footer">
        <div className="profile-anchor" ref={statusAnchor}>
          <button
            type="button"
            className={`server-chip ${statusOpen ? 'is-open' : ''}`}
            onClick={() => setStatusOpen((open) => !open)}
            aria-haspopup="dialog"
            aria-expanded={statusOpen}
            title={server?.detail ?? 'Local OpenCode server status'}
          >
            <span className={`status-dot status-dot--${statusDot}`} />
            <span className="server-chip__name">OpenCode</span>
            <span className="dot-sep" aria-hidden="true">
              ·
            </span>
            <span className="server-chip__meta">
              {statusPill.label}
              {statusPill.meta ? ` ${statusPill.meta}` : ''}
            </span>
          </button>
          {statusOpen && (
            <ServerPopover
              status={server}
              refreshing={serverRefreshing}
              onRefresh={() => void onRefreshServer()}
              onClose={() => setStatusOpen(false)}
              live={live}
            />
          )}
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          aria-label="Open settings"
          title="Settings (Ctrl ,)"
        >
          <Settings size={17} strokeWidth={1.8} />
        </button>
      </footer>

      <div
        className="sidebar__resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        title="Drag to resize sidebar"
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={onResizerKeyDown}
      />
    </aside>
  );
}
