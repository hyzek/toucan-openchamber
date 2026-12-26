import { Check, ChevronDown, GitBranch, X } from 'lucide-react';
import {
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { CHANGE_ACTIONS } from '../lib/changeActions';
import { useScrollEdges } from '../lib/hooks';
import type { ContextTone, DemoSession, McpServerConfig } from '../types';

interface SummaryPanelProps {
  session: DemoSession;
  mcpServers: McpServerConfig[];
  summaryWidth: number;
  onResizeWidth: (width: number) => void;
  onToggleMcp: (id: string) => void;
  onToggleTask: (taskId: string) => void;
  onClose: () => void;
  onOpenChanges: () => void;
  onAsk: (prompt: string) => void;
  live?: boolean;
  skillCount?: number;
}

const CONTEXT_TONE_CLASS: Record<ContextTone, string> = {
  messages: 'ctx-tone--messages',
  tools: 'ctx-tone--tools',
  system: 'ctx-tone--system',
  reasoning: 'ctx-tone--reasoning',
};

export function SummaryPanel({
  session,
  mcpServers,
  summaryWidth,
  onResizeWidth,
  onToggleMcp,
  onToggleTask,
  onClose,
  onOpenChanges,
  onAsk,
  live = false,
  skillCount,
}: SummaryPanelProps) {
  const [changesOpen, setChangesOpen] = useState(true);
  const [mcpOpen, setMcpOpen] = useState(false);
  const scrollRef = useScrollEdges<HTMLDivElement>();
  const mcpEnabled = mcpServers.filter((server) => server.enabled).length;
  const { changes, plan, context, usage } = session;

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = summaryWidth;
    document.body.classList.add('is-resizing-sidebar');
    const onMove = (moveEvent: PointerEvent) => {
      onResizeWidth(startWidth - (moveEvent.clientX - startX));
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
      onResizeWidth(summaryWidth + 16);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onResizeWidth(summaryWidth - 16);
    }
  };
  const additions = changes.files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = changes.files.reduce((sum, file) => sum + file.deletions, 0);
  const taskTotal = plan.tasks.length;
  const taskDone = plan.tasks.filter((task) => task.done).length;
  const taskPct = taskTotal === 0 ? 0 : Math.round((taskDone / taskTotal) * 100);

  return (
    <aside className="summary-panel" aria-label="Session summary">
      <header className="summary-panel__head">
        <h2>Summary</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close summary"
          title="Close summary"
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </header>

      <div ref={scrollRef} className="summary-panel__scroll">
        <section className="sum-section">
          <div className="sum-head">
            <h3>Changes</h3>
            <span>
              {changes.files.length}{' '}
              {changes.files.length === 1 ? 'file' : 'files'}
            </span>
          </div>
          {changes.files.length === 0 ? (
            <p className="sum-empty">No changes yet.</p>
          ) : (
            <>
              <button
                type="button"
                className="sum-toggle sum-toggle--worktree"
                onClick={() => setChangesOpen((open) => !open)}
                aria-expanded={changesOpen}
                aria-controls="summary-change-info"
                title={changesOpen ? 'Collapse changes' : 'Expand changes'}
              >
                <span className="sum-toggle__worktree">
                  <GitBranch size={14} strokeWidth={1.8} />
                  <span>{session.branch}</span>
                </span>
                <span className="sum-toggle__meta">
                  <span className="diff-pair change-worktree__stats">
                    <span className="diff-add">+{additions}</span>
                    <span className="diff-del">−{deletions}</span>
                  </span>
                  <ChevronDown
                    size={15}
                    strokeWidth={1.9}
                    className={`sum-toggle__chevron ${changesOpen ? 'is-open' : ''}`}
                  />
                </span>
              </button>

              {changesOpen && (
                <div className="change-expanded" id="summary-change-info">
                  <div className="changes-actions">
                    <span className="changes-actions__label">Ask AI</span>
                    {CHANGE_ACTIONS.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        className="changes-action"
                        onClick={() => onAsk(action.prompt)}
                      >
                        {action.label}
                      </button>
                    ))}
                  </div>

                  <ul className="sum-file-list">
                    {changes.files.map((file) => (
                      <li key={file.id}>
                        <span className="sum-file-list__path">{file.path}</span>
                        <span className="diff-pair">
                          <span className="diff-add">+{file.additions}</span>
                          <span className="diff-del">−{file.deletions}</span>
                        </span>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    className="sum-link"
                    onClick={onOpenChanges}
                  >
                    Open full changes view
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <section className="sum-section">
          <div className="sum-head">
            <h3>Plan</h3>
            <span>{taskTotal ? `${taskDone} of ${taskTotal}` : 'Empty'}</span>
          </div>
          {taskTotal === 0 ? (
            <p className="sum-empty">No plan yet for this session.</p>
          ) : (
            <>
              {plan.goal && <p className="sum-goal">{plan.goal}</p>}
              <div
                className="bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={taskTotal}
                aria-valuenow={taskDone}
                aria-label="Plan progress"
              >
                <span style={{ width: `${taskPct}%` }} />
              </div>
              <ul className="task-list">
                {plan.tasks.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={task.done}
                      className={`task-row ${task.done ? 'is-done' : ''}`}
                      disabled={live}
                      title={live ? 'Plan is reported by OpenCode' : undefined}
                      onClick={() => {
                        if (!live) onToggleTask(task.id);
                      }}
                    >
                      <span className="task-check" aria-hidden="true">
                        {task.done && <Check size={11} strokeWidth={2.8} />}
                      </span>
                      <span className="task-row__text">
                        <span className="task-row__title">{task.title}</span>
                        {task.current && !task.done && (
                          <span className="task-row__now">In progress</span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="sum-section">
          <div className="sum-head">
            <h3>Context</h3>
            <span>{context.usedPct}%</span>
          </div>
          {context.usedPct === 0 ? (
            <p className="sum-empty">A fresh context window is ready.</p>
          ) : (
            <>
              <div className="ctx-bar" aria-hidden="true">
                {context.buckets.map((bucket) => (
                  <span
                    key={bucket.label}
                    className={`ctx-seg ${CONTEXT_TONE_CLASS[bucket.tone]}`}
                    style={{ width: `${bucket.pct}%` }}
                  />
                ))}
                <span
                  className="ctx-seg ctx-seg--free"
                  style={{ width: `${context.freePct}%` }}
                />
              </div>
              <ul className="ctx-legend">
                {context.buckets.map((bucket) => (
                  <li key={bucket.label}>
                    <span className={`ctx-dot ${CONTEXT_TONE_CLASS[bucket.tone]}`} />
                    <span className="ctx-legend__label">{bucket.label}</span>
                    <span className="ctx-legend__pct">{bucket.pct}%</span>
                  </li>
                ))}
              </ul>
              <div className="sum-footline">
                <span>
                  {context.usedLabel} of {context.limitLabel} tokens
                </span>
                <span>{context.freePct}% free</span>
              </div>
            </>
          )}
        </section>

        <section className="sum-section">
          <div className="sum-head">
            <h3>Usage</h3>
            <span>
              {usage.plan} · {usage.tier}
            </span>
          </div>
          {usage.windows.length === 0 ? (
            <p className="sum-empty">No usage limits reported by OpenCode.</p>
          ) : (
            <>
              <div className="usage-list">
                {usage.windows.map((window) => (
                  <div key={window.label} className="usage-row">
                    <div className="usage-row__top">
                      <span>{window.label}</span>
                      <span>{window.pct}%</span>
                    </div>
                    <div className="bar bar--thin" aria-hidden="true">
                      <span style={{ width: `${window.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="sum-footline">
                <span>{usage.resets}</span>
                <span>{usage.credits === '—' ? 'OpenCode Go quota' : `Credits ${usage.credits}`}</span>
              </div>
            </>
          )}
        </section>

        <section className="sum-section">
          <div className="sum-head">
            <h3>Session</h3>
            <span>{live ? 'live' : 'demo'}</span>
          </div>
          <dl className="sum-facts">
            <div>
              <dt>Context sources</dt>
              <dd>
                {skillCount !== undefined
                  ? `${skillCount} ${skillCount === 1 ? 'skill' : 'skills'}`
                  : live
                    ? '—'
                    : '32 skills'}
              </dd>
            </div>
            <div>
              <dt>Cache hit</dt>
              <dd>{context.cacheHitPct}%</dd>
            </div>
          </dl>
        </section>

        <section className="sum-section">
          <button
            type="button"
            className="sum-toggle"
            onClick={() => setMcpOpen((open) => !open)}
            aria-expanded={mcpOpen}
            aria-controls="summary-mcp-list"
          >
            <h3>MCP servers</h3>
            <span className="sum-toggle__meta">
              {mcpEnabled} / {mcpServers.length} enabled
              <ChevronDown
                size={15}
                strokeWidth={1.9}
                className={`sum-toggle__chevron ${mcpOpen ? 'is-open' : ''}`}
              />
            </span>
          </button>

          {mcpOpen && (
            <div className="mcp-panel" id="summary-mcp-list">
              <ul className="mcp-list">
                {mcpServers.length === 0 ? (
                  <li className="sum-empty">No MCP servers configured.</li>
                ) : null}
                {mcpServers.map((server) => {
                  const endpoint =
                    server.type === 'local'
                      ? (server.command ?? []).join(' ')
                      : (server.url ?? '');
                  const detail = live
                    ? [server.type, server.status, endpoint].filter(Boolean).join(' · ')
                    : `${server.type} · ${endpoint}`;
                  return (
                    <li key={server.id} className="mcp-row">
                      <div className="mcp-row__text">
                        <span className="mcp-row__name">{server.name}</span>
                        <span
                          className="mcp-row__detail mono"
                          title={server.statusError || detail}
                        >
                          {detail}
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={server.enabled}
                        aria-label={`${server.enabled ? 'Disable' : 'Enable'} ${server.name} MCP server`}
                        className={`switch ${server.enabled ? 'is-on' : ''}`}
                        onClick={() => onToggleMcp(server.id)}
                      >
                        <span />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="mcp-note">
                {live
                  ? 'Live OpenCode MCP servers · switches connect or disconnect them on the local service and save the OpenChamber config.'
                  : 'Demo config in OpenCode shape · toggles save locally; live config sync is not wired yet.'}
              </p>
            </div>
          )}
        </section>
      </div>

      <div
        className="summary-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize summary"
        title="Drag to resize summary"
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={onResizerKeyDown}
      />
    </aside>
  );
}
