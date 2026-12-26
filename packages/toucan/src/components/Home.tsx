import {
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  GitBranch,
  GitCompareArrows,
  ListChecks,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { CHAT_STARTERS, DEMO_SCENARIOS, type StarterIcon } from '../data/demo';
import { greetingForHour } from '../lib/format';
import { useClickOutside } from '../lib/hooks';
import type {
  AgentOption,
  ComposerAttachment,
  ComposerMode,
  Effort,
  ModelOption,
  Project,
  Worktree,
} from '../types';
import { BrandMark } from './BrandMark';
import { Composer } from './Composer';
import { ScrollOverlay } from './OverlayScroll';

interface HomeProps {
  mode: ComposerMode;
  composerText: string;
  onComposerTextChange: (value: string) => void;
  onSend: () => void;
  agentId: string;
  modelId: string;
  effort: Effort;
  onAgentChange: (id: string) => void;
  onModelChange: (id: string) => void;
  onEffortChange: (effort: Effort) => void;
  pending: boolean;
  onUseStarter: (prompt: string) => void;
  projects: Project[];
  projectId: string | undefined;
  branch: string;
  worktrees: Worktree[];
  onProjectChange: (projectId: string) => void;
  onBranchChange: (branch: string) => void;
  onCreateWorktree: () => void;
  onAddProject: () => void;
  models?: ModelOption[];
  agents?: AgentOption[];
  live?: boolean;
  catalogLoading?: boolean;
  hintLabel?: string;
  attachments?: ComposerAttachment[];
  onAddFiles?: (files: File[]) => void;
  onRemoveAttachment?: (id: string) => void;
}

const STARTER_ICONS: Record<StarterIcon, typeof BookOpen> = {
  book: BookOpen,
  list: ListChecks,
  diff: GitCompareArrows,
  wrench: Wrench,
  question: CircleHelp,
};

export function Home({
  mode,
  composerText,
  onComposerTextChange,
  onSend,
  agentId,
  modelId,
  effort,
  onAgentChange,
  onModelChange,
  onEffortChange,
  pending,
  onUseStarter,
  projects,
  projectId,
  branch,
  worktrees,
  onProjectChange,
  onBranchChange,
  onCreateWorktree,
  onAddProject,
  models,
  agents,
  live = false,
  catalogLoading = false,
  hintLabel,
  attachments,
  onAddFiles,
  onRemoveAttachment,
}: HomeProps) {
  const greeting = greetingForHour(new Date().getHours());
  const [projectMenu, setProjectMenu] = useState(false);
  const [branchMenu, setBranchMenu] = useState(false);
  const [worktreeQuery, setWorktreeQuery] = useState('');
  const homeRef = useRef<HTMLDivElement>(null);
  const projectAnchor = useClickOutside<HTMLDivElement>(projectMenu, () =>
    setProjectMenu(false),
  );
  const branchAnchor = useClickOutside<HTMLDivElement>(branchMenu, () =>
    setBranchMenu(false),
  );
  const project =
    projects.find((item) => item.id === projectId) ?? projects[0] ?? null;
  const activeBranch = branch || project?.branch || 'main';
  const activeWorktree = worktrees.find((worktree) => worktree.branch === activeBranch);
  const workspacePath = live
    ? activeWorktree?.path ?? project?.path ?? null
    : project?.path ?? null;
  const needle = worktreeQuery.trim().toLowerCase();
  const filteredWorktrees = worktrees.filter((worktree) => {
    if (!needle) return true;
    return [worktree.branch, worktree.path]
      .join(' ')
      .toLowerCase()
      .includes(needle);
  });

  return (
    <>
      <div ref={homeRef} className="home">
      <div className="home__inner">
        <h1 className="home__greeting">
          <BrandMark size={34} className="home__mark" />
          <span>{greeting}</span>
        </h1>

        <Composer
          mode={mode}
          value={composerText}
          onChange={onComposerTextChange}
          onSend={onSend}
          agentId={agentId}
          modelId={modelId}
          effort={effort}
          onAgentChange={onAgentChange}
          onModelChange={onModelChange}
          onEffortChange={onEffortChange}
          context={null}
          pending={pending}
          showHint={false}
          models={models}
          agents={agents}
          live={live}
          catalogLoading={catalogLoading}
          hintLabel={hintLabel}
          attachments={attachments}
          onAddFiles={onAddFiles}
          onRemoveAttachment={onRemoveAttachment}
        />

        {mode === 'code' ? (
          <>
          <div className="home__project-row">
            <div className="home__project-controls">
              <div className="project-select__anchor" ref={projectAnchor}>
                <button
                  type="button"
                  className={`project-select ${projectMenu ? 'is-open' : ''}`}
                  onClick={() => setProjectMenu((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={projectMenu}
                  aria-label="Project for new chat"
                >
                  {project ? (
                    <>
                      <span className="project-glyph" aria-hidden="true">
                        {project.glyph}
                      </span>
                      <span className="project-select__name">{project.name}</span>
                    </>
                  ) : (
                    <span className="project-select__name">Add a project</span>
                  )}
                  <ChevronDown size={14} strokeWidth={1.9} />
                </button>

                {projectMenu && (
                  <div
                    className="menu project-menu"
                    role="listbox"
                    aria-label="Project"
                  >
                    <div className="menu__label">Project</div>
                    {projects.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={project?.id === item.id}
                        className={`menu__item ${project?.id === item.id ? 'is-selected' : ''}`}
                        onClick={() => {
                          onProjectChange(item.id);
                          setProjectMenu(false);
                        }}
                      >
                        <span className="project-glyph" aria-hidden="true">
                          {item.glyph}
                        </span>
                        <span className="menu__text">
                          <strong>{item.name}</strong>
                          <span>{item.branch}</span>
                        </span>
                        {project?.id === item.id && (
                          <Check size={14} className="menu__check" />
                        )}
                      </button>
                    ))}
                    <div className="menu__divider" />
                    <button
                      type="button"
                      className="menu__item"
                      onClick={() => {
                        setProjectMenu(false);
                        onAddProject();
                      }}
                    >
                      <Plus size={15} strokeWidth={1.9} />
                      <span className="menu__text">
                        <strong>Add project…</strong>
                        <span>
                          {live
                            ? 'Use a local folder with OpenCode'
                            : 'Group finished chats under a project'}
                        </span>
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {project && (
                <div className="project-select__anchor" ref={branchAnchor}>
                  <button
                    type="button"
                    className={`branch-select ${branchMenu ? 'is-open' : ''}`}
                    onClick={() => {
                      setBranchMenu((open) => !open);
                      setWorktreeQuery('');
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={branchMenu}
                    aria-label="Branch or worktree"
                    title="Switch branch or worktree"
                  >
                    <GitBranch size={14} strokeWidth={1.9} />
                    <span className="branch-select__name">{activeBranch}</span>
                    <span className="branch-select__dot" aria-hidden="true" />
                  </button>

                  {branchMenu && (
                    <div
                      className="menu worktree-menu"
                      role="listbox"
                      aria-label="Worktrees"
                    >
                      <div className="worktree-menu__search">
                        <Search size={14} strokeWidth={1.9} />
                        <input
                          value={worktreeQuery}
                          onChange={(event) => setWorktreeQuery(event.target.value)}
                          placeholder="Search worktrees"
                          aria-label="Search worktrees"
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                        />
                      </div>
                      <div className="menu__label">Run session in</div>
                      {filteredWorktrees.length === 0 ? (
                        <p className="worktree-menu__empty">
                          No worktrees match “{worktreeQuery.trim()}”.
                        </p>
                      ) : (
                        filteredWorktrees.map((worktree) => {
                          const selected = worktree.branch === activeBranch;
                          return (
                            <button
                              key={worktree.id}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={`menu__item worktree-item ${selected ? 'is-selected' : ''}`}
                              onClick={() => {
                                onBranchChange(worktree.branch);
                                setBranchMenu(false);
                              }}
                            >
                              <span className="worktree-item__main">
                                <span className="worktree-item__title">
                                  <span className="worktree-item__project">
                                    {project.name}
                                  </span>
                                  <span className="worktree-item__branch">
                                    <GitBranch size={13} strokeWidth={1.9} />
                                    {worktree.branch}
                                  </span>
                                </span>
                                <span className="worktree-item__path">
                                  {worktree.path}
                                </span>
                              </span>
                              {selected && (
                                <Check size={14} className="menu__check" />
                              )}
                            </button>
                          );
                        })
                      )}
                      <div className="menu__divider" />
                      <button
                        type="button"
                        className="menu__item"
                        onClick={() => {
                          setBranchMenu(false);
                          onCreateWorktree();
                        }}
                      >
                        <Plus size={15} strokeWidth={1.9} />
                        <span className="menu__text">
                          <strong>New worktree</strong>
                          <span>Creates isolated copy from current checkout</span>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <span
              className="home__workspace-path"
              title={workspacePath ?? undefined}
            >
              {workspacePath ?? 'No project selected'}
            </span>
          </div>
          <div
            className="home__demo-prompts"
            aria-label={live ? 'Prompts' : 'Demo prompts'}
          >
            <span className="home__demo-label">{live ? 'Prompts' : 'Demo prompts'}</span>
            <div className="home__demo-list">
              {CHAT_STARTERS.map((starter) => {
                const Icon = STARTER_ICONS[starter.icon];
                const hint = DEMO_SCENARIOS.find((item) => item.id === starter.id)?.hint;
                return (
                  <button
                    key={starter.id}
                    type="button"
                    className="starter-chip starter-chip--sm"
                    onClick={() => onUseStarter(starter.prompt)}
                    title={hint}
                  >
                    <Icon size={14} strokeWidth={1.8} />
                    {starter.title}
                  </button>
                );
              })}
            </div>
          </div>
          </>
        ) : (
          <div className="home__starters" aria-label="Conversation starters">
            {CHAT_STARTERS.map((starter) => {
              const Icon = STARTER_ICONS[starter.icon];
              return (
                <button
                  key={starter.id}
                  type="button"
                  className="starter-chip"
                  onClick={() => onUseStarter(starter.prompt)}
                >
                  <Icon size={15} strokeWidth={1.8} />
                  {starter.title}
                </button>
              );
            })}
          </div>
        )}
        </div>
      </div>
      <ScrollOverlay targetRef={homeRef} />
    </>
  );
}
