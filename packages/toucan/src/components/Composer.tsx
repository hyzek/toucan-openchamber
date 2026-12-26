import {
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  GripVertical,
  Plus,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AGENTS } from '../data/demo';
import { useClickOutside } from '../lib/hooks';
import type {
  AgentOption,
  ComposerAttachment,
  ComposerMode,
  ContextFixture,
  Effort,
  ModelOption,
  QueuedPrompt,
} from '../types';
import { ContextMeter } from './ContextMeter';
import { ModelPicker } from './ModelPicker';

interface ComposerProps {
  mode: ComposerMode;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  agentId: string;
  modelId: string;
  effort: Effort;
  onAgentChange: (id: string) => void;
  onModelChange: (id: string) => void;
  onEffortChange: (effort: Effort) => void;
  context: ContextFixture | null;
  pending: boolean;
  showHint?: boolean;
  queue?: QueuedPrompt[];
  /** False for the always-running live demo chat (no queue/steer/stop). */
  queueEnabled?: boolean;
  /** Preserve inbox order (OpenCode's inbox has no reorder route). */
  queueReorderable?: boolean;
  onSteer?: () => void;
  onStop?: () => void;
  onQueueSteer?: (id: string) => void;
  onQueueReturn?: (id: string) => void;
  onQueueDelete?: (id: string) => void;
  onQueueReorder?: (orderedIds: string[]) => void;
  /** Live catalog + attachment controls. Omitted in demo mode. */
  models?: ModelOption[];
  agents?: AgentOption[];
  live?: boolean;
  catalogLoading?: boolean;
  hintLabel?: string;
  attachments?: ComposerAttachment[];
  onAddFiles?: (files: File[]) => void;
  onRemoveAttachment?: (id: string) => void;
}

type MenuKind = 'agent' | null;

interface AttachedFile {
  id: string;
  name: string;
}

function AttachmentChips({
  files,
  onRemove,
}: {
  files: AttachedFile[];
  onRemove: (id: string) => void;
}) {
  return (
    <div className="composer__files" aria-label="Attached files">
      {files.map((file) => (
        <span key={file.id} className="composer-file">
          <FileText size={13} strokeWidth={1.8} />
          <span className="composer-file__name">{file.name}</span>
          <button
            type="button"
            className="composer-file__remove"
            onClick={() => onRemove(file.id)}
            aria-label={`Remove ${file.name}`}
            title="Remove file"
          >
            <X size={12} strokeWidth={2} />
          </button>
        </span>
      ))}
    </div>
  );
}

/** Queued follow-up rows attached above the composer, OpenCode-style. */
function QueueList({
  queue,
  onSteer,
  onReturn,
  onDelete,
  onReorder,
  reorderable,
}: {
  queue: QueuedPrompt[];
  onSteer: (id: string) => void;
  onReturn: (id: string) => void;
  onDelete: (id: string) => void;
  onReorder: (orderedIds: string[]) => void;
  reorderable: boolean;
}) {
  const [dragId, setDragId] = useState<string | null>(null);

  const moveBy = (id: string, delta: number) => {
    const from = queue.findIndex((item) => item.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= queue.length) return;
    const ids = queue.map((item) => item.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    onReorder(ids);
  };

  return (
    <div className="composer-queue" aria-label="Queued messages">
      {queue.map((item, index) => (
        <div
          key={item.id}
          className={`queue-item ${dragId === item.id ? 'is-dragging' : ''}`}
          onDragOver={(event) => {
            if (!dragId || dragId === item.id) return;
            event.preventDefault();
            const from = queue.findIndex((entry) => entry.id === dragId);
            if (from < 0 || from === index) return;
            const ids = queue.map((entry) => entry.id);
            const [moved] = ids.splice(from, 1);
            ids.splice(index, 0, moved);
            onReorder(ids);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragId(null);
          }}
        >
          {reorderable ? (
            <span
              className="queue-item__grip"
              role="button"
              tabIndex={0}
              draggable
              aria-label={`Reorder queued message ${index + 1}`}
              title="Drag to reorder · Arrow keys"
              onDragStart={(event) => {
                setDragId(item.id);
                event.dataTransfer.effectAllowed = 'move';
                try {
                  event.dataTransfer.setData('text/plain', item.id);
                } catch {
                  // DataTransfer can be read-only in synthetic drags.
                }
              }}
              onDragEnd={() => setDragId(null)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveBy(item.id, -1);
                } else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveBy(item.id, 1);
                }
              }}
            >
              <GripVertical size={15} strokeWidth={1.9} />
            </span>
          ) : (
            <span
              className="queue-item__grip queue-item__grip--static"
              aria-hidden="true"
              title="Delivery order is managed by the OpenCode inbox"
            >
              <GripVertical size={15} strokeWidth={1.9} />
            </span>
          )}
          <span className="queue-item__text">{item.text}</span>
          <span className="queue-item__actions">
            <button
              type="button"
              className="queue-action queue-action--steer"
              onClick={() => onSteer(item.id)}
              title="Send now"
            >
              <ArrowUp size={13} strokeWidth={2} />
              <span>Steer</span>
            </button>
            <button
              type="button"
              className="queue-action queue-action--icon"
              onClick={() => onReturn(item.id)}
              aria-label="Return queued message to composer"
              title="Return to composer"
            >
              <Undo2 size={14} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="queue-action queue-action--icon"
              onClick={() => onDelete(item.id)}
              aria-label="Delete queued message"
              title="Delete"
            >
              <X size={14} strokeWidth={2} />
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

export function Composer({
  mode,
  value,
  onChange,
  onSend,
  agentId,
  modelId,
  effort,
  onAgentChange,
  onModelChange,
  onEffortChange,
  context,
  pending,
  showHint = true,
  queue = [],
  queueEnabled = true,
  queueReorderable = true,
  onSteer,
  onStop,
  onQueueSteer,
  onQueueReturn,
  onQueueDelete,
  onQueueReorder,
  models,
  agents,
  live = false,
  catalogLoading = false,
  hintLabel,
  attachments,
  onAddFiles,
  onRemoveAttachment,
}: ComposerProps) {
  const [menu, setMenu] = useState<MenuKind>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [localFiles, setLocalFiles] = useState<AttachedFile[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nextFileId = useRef(1);
  const agentRef = useClickOutside<HTMLDivElement>(menu === 'agent', () =>
    setMenu(null),
  );
  const plusRef = useClickOutside<HTMLDivElement>(plusOpen, () =>
    setPlusOpen(false),
  );

  const availableAgents = agents ?? AGENTS;
  const agent = availableAgents.find((item) => item.id === agentId) ?? availableAgents[0];
  const files: AttachedFile[] =
    attachments !== undefined
      ? attachments.map((file) => ({ id: file.id, name: file.name }))
      : localFiles;
  const isCode = mode === 'code';
  const liveLocked = pending && !queueEnabled;
  const canSteer = pending && queueEnabled && value.trim().length > 0;
  const canSend = value.trim().length > 0 && (!pending || queueEnabled);
  const showStop = pending && queueEnabled && value.trim().length === 0;
  const showQueue = queue.length > 0 && queueEnabled;

  useEffect(() => {
    setMenu(null);
    setPlusOpen(false);
  }, [mode]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, isCode ? 190 : 132)}px`;
  }, [value, mode, isCode]);

  useEffect(() => {
    const onFocusRequest = () => textareaRef.current?.focus();
    window.addEventListener('toucan:focus-composer', onFocusRequest);
    return () =>
      window.removeEventListener('toucan:focus-composer', onFocusRequest);
  }, []);

  const addFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const selected = Array.from(list);
    if (onAddFiles) {
      onAddFiles(selected);
      return;
    }
    const next = selected.map((file) => ({
      id: `local-${nextFileId.current++}`,
      name: file.name,
    }));
    setLocalFiles((previous) => [...previous, ...next]);
  };

  const removeFile = (id: string) => {
    if (onRemoveAttachment) {
      onRemoveAttachment(id);
      return;
    }
    setLocalFiles((previous) => previous.filter((file) => file.id !== id));
  };

  const appendPrompt = (token: string) => {
    onChange(value ? `${value}${token}` : token);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && !event.shiftKey) {
      if (pending && queueEnabled && value.trim().length > 0) {
        event.preventDefault();
        onSteer?.();
      }
      return;
    }
    if (event.shiftKey) return;
    event.preventDefault();
    if (!canSend) return;
    if (liveLocked) return;
    onSend();
  };

  const sendControl = showStop ? (
    <button
      type="button"
      className="send-btn send-btn--stop"
      onClick={onStop}
      aria-label="Stop"
      title="Stop"
    >
      <Square size={11} strokeWidth={0} fill="currentColor" />
    </button>
  ) : liveLocked ? (
    <button
      type="button"
      className="send-btn"
      disabled
      aria-label="Live demo is running"
      title="Live demo is running"
    >
      <ArrowUp size={16} strokeWidth={2.2} />
    </button>
  ) : (
    <div className="composer__send-cluster">
      {canSteer && (
        <button
          type="button"
          className="steer-btn"
          onClick={() => onSteer?.()}
          title="Steer · send now (Ctrl+Enter)"
        >
          <span>Steer</span>
          <kbd className="keycap">Ctrl</kbd>
          <kbd className="keycap">↵</kbd>
        </button>
      )}
      <button
        type="button"
        className={`send-btn ${canSend ? 'is-ready' : ''}`}
        onClick={onSend}
        disabled={!canSend}
        aria-label={pending && queueEnabled ? 'Queue message' : 'Send prompt'}
        title={
          pending && queueEnabled ? 'Queue message (Enter)' : 'Send (Enter)'
        }
      >
        <ArrowUp size={16} strokeWidth={2.2} />
      </button>
    </div>
  );

  const placeholder = liveLocked
    ? 'Live demo is running…'
    : pending && queueEnabled
      ? 'Add follow-up…'
      : isCode
        ? 'Work with Toucan…'
        : 'Message Toucan…';

  const addFileControl = (
    <div className="composer__menu-anchor" ref={plusRef}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="visually-hidden"
        tabIndex={-1}
        onChange={(event) => {
          addFiles(event.currentTarget.files);
          event.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        className={`composer__tool ${plusOpen ? 'is-open' : ''}`}
        onClick={() => {
          if (isCode) {
            setPlusOpen((open) => !open);
          } else {
            fileInputRef.current?.click();
          }
        }}
        aria-label="Add files"
        aria-haspopup={isCode ? 'menu' : undefined}
        aria-expanded={isCode ? plusOpen : undefined}
        title={isCode ? 'Add files (Ctrl U)' : 'Add files'}
      >
        <Plus size={18} strokeWidth={1.9} />
      </button>
      {isCode && plusOpen && (
        <div className="menu composer-plus-menu" role="menu" aria-label="Add to prompt">
          <button
            type="button"
            role="menuitem"
            className="menu__item composer-plus-menu__item"
            onClick={() => {
              setPlusOpen(false);
              fileInputRef.current?.click();
            }}
          >
            <span>Images and files</span>
            <kbd className="keycap">Ctrl U</kbd>
          </button>
          <div className="menu__divider" role="separator" />
          {[
            { label: 'Commands', token: '/', hint: '/' },
            { label: 'Context', token: '@', hint: '@' },
            { label: 'Shell command', token: '!', hint: '!' },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="menu__item composer-plus-menu__item"
              onClick={() => {
                setPlusOpen(false);
                appendPrompt(item.token);
              }}
            >
              <span>{item.label}</span>
              <kbd className="keycap">{item.hint}</kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`composer-wrap composer-wrap--${mode} ${showQueue ? 'has-queue' : ''}`}
    >
      {showQueue && (
        <QueueList
          queue={queue}
          reorderable={queueReorderable}
          onSteer={(id) => onQueueSteer?.(id)}
          onReturn={(id) => onQueueReturn?.(id)}
          onDelete={(id) => onQueueDelete?.(id)}
          onReorder={(ids) => onQueueReorder?.(ids)}
        />
      )}
      <div className={`composer composer--${mode} ${pending ? 'is-pending' : ''}`}>
        {isCode ? (
          <>
            <textarea
              ref={textareaRef}
              id="composer-input"
              className="composer__input composer__input--code"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              readOnly={liveLocked}
              onKeyDown={(event) => {
                if (
                  (event.ctrlKey || event.metaKey) &&
                  event.key.toLowerCase() === 'u'
                ) {
                  event.preventDefault();
                  fileInputRef.current?.click();
                  return;
                }
                handleKeyDown(event);
              }}
              rows={2}
              placeholder={placeholder}
              aria-label="Prompt"
              spellCheck={false}
            />

            {files.length > 0 && (
              <AttachmentChips files={files} onRemove={removeFile} />
            )}

            <div className="composer__bar">
              <div className="composer__left">
                {addFileControl}
                <div className="composer__menu-anchor" ref={agentRef}>
                  <button
                    type="button"
                    disabled={!agent}
                    className={`composer-text-btn composer-text-btn--agent ${menu === 'agent' ? 'is-open' : ''}`}
                    onClick={() => setMenu(menu === 'agent' ? null : 'agent')}
                    aria-haspopup="listbox"
                    aria-expanded={menu === 'agent'}
                    title={agent?.hint || undefined}
                  >
                    {agent?.name ?? (catalogLoading ? 'Loading…' : 'Agent')}
                    <ChevronDown size={13} strokeWidth={1.9} />
                  </button>
                  {menu === 'agent' && agent && (
                    <div
                      className="menu composer-menu composer-agent-menu"
                      role="listbox"
                      aria-label="Agent"
                    >
                      {availableAgents.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={item.id === agent.id}
                          className={`menu__item composer-agent-item ${item.id === agent.id ? 'is-selected' : ''}`}
                          onClick={() => {
                            onAgentChange(item.id);
                            setMenu(null);
                          }}
                          title={item.hint || undefined}
                        >
                          <span className="composer-agent-item__name">{item.name}</span>
                          {item.id === agent.id && (
                            <Check size={13} strokeWidth={2.1} className="menu__check" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="composer__right">
                {context && <ContextMeter context={context} />}
                <ModelPicker
                  modelId={modelId}
                  effort={effort}
                  onModelChange={onModelChange}
                  onEffortChange={onEffortChange}
                  models={models}
                  live={live}
                  loading={catalogLoading}
                />
                {sendControl}
              </div>
            </div>
          </>
        ) : (
          <>
            {files.length > 0 && (
              <AttachmentChips files={files} onRemove={removeFile} />
            )}
            <div className="composer__chat-row">
              {addFileControl}
              <textarea
                ref={textareaRef}
                id="composer-input"
                className="composer__input composer__input--chat"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                readOnly={liveLocked}
                onKeyDown={handleKeyDown}
                rows={1}
                placeholder={placeholder}
                aria-label="Prompt"
                spellCheck={false}
              />
              <div className="composer__right">
                {context && <ContextMeter context={context} />}
                <ModelPicker
                  modelId={modelId}
                  effort={effort}
                  onModelChange={onModelChange}
                  onEffortChange={onEffortChange}
                  models={models}
                  live={live}
                  loading={catalogLoading}
                />
                {sendControl}
              </div>
            </div>
          </>
        )}
      </div>

      {showHint && (
        <div className="composer-hint">
          <span>{hintLabel ?? (live ? 'Live · local OpenCode' : 'Demo mode · prompts stay in this prototype')}</span>
          <span className="composer-hint__keys">
            {pending && queueEnabled ? (
              <>
                <kbd className="keycap">Enter</kbd> queue
                <span className="dot-sep">·</span>
                <kbd className="keycap">Ctrl Enter</kbd> steer
              </>
            ) : (
              <>
                <kbd className="keycap">Enter</kbd> send
                <span className="dot-sep">·</span>
                <kbd className="keycap">Shift Enter</kbd> newline
              </>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
