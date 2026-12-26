import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  FileText,
  MoreHorizontal,
  PencilLine,
  Search,
  SquareTerminal,
  Wrench,
  X,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  AssistantMessage,
  ChangedFile,
  DemoSession,
  Message,
  QuestionAnswer,
  QuestionPart,
  ReasoningPart,
  ToastTone,
  ToolItem,
  UserMessage,
} from '../types';
import { AskUserCard } from './AskUserCard';
import { DiffView } from './DiffView';
import { ScrollOverlay } from './OverlayScroll';
import { RichText } from './RichText';

interface ThreadProps {
  session: DemoSession;
  pending: boolean;
  onOpenChanges: () => void;
  onOpenFile: (fileId: string) => void;
  onNotify: (text: string, tone?: ToastTone) => void;
  onAnswerQuestion: (
    messageId: string,
    questionId: string,
    answer: QuestionAnswer,
  ) => void;
  live?: boolean;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function diffPair(additions: number, deletions: number) {
  return (
    <span className="diff-pair">
      <span className="diff-add">+{additions}</span>
      <span className="diff-del">−{deletions}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Changed files table (post-turn)                                     */
/* ------------------------------------------------------------------ */

function ChangedFileRow({
  file,
  open,
  onToggle,
  onOpenFile,
  onNotify,
}: {
  file: ChangedFile;
  open: boolean;
  onToggle: () => void;
  onOpenFile: (fileId: string) => void;
  onNotify: (text: string, tone?: ToastTone) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Opening a file pins its header at the top of the thread and starts the
  // reader at the top of the diff rather than wherever the table was.
  useEffect(() => {
    if (!open) return;
    const row = rowRef.current;
    const scroller = row?.closest<HTMLElement>('.thread');
    if (!row || !scroller) return;
    const frame = window.requestAnimationFrame(() => {
      const rowRect = row.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const target = scroller.scrollTop + rowRect.top - scrollerRect.top;
      scroller.scrollTo({ top: Math.max(0, target), behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useLayoutEffect(() => {
    if (!menuOpen) {
      setMenuPos(null);
      return;
    }
    const button = moreRef.current;
    const menu = menuRef.current;
    if (!button || !menu) return;
    const rect = button.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const placeBelow = spaceBelow >= height + 4 || spaceBelow >= rect.top - 8;
    const top = placeBelow ? rect.bottom + 4 : rect.top - height - 4;
    const left = Math.min(
      window.innerWidth - width - 8,
      Math.max(8, rect.right - width + 2),
    );
    setMenuPos({ top: Math.max(8, top), left });
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rowRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
      }
    };
    const close = () => setMenuOpen(false);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menuOpen]);

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(file.path);
      onNotify(`Copied ${file.path}`, 'success');
    } catch {
      onNotify('Clipboard is unavailable in this preview', 'warning');
    }
  };

  return (
    <li className="changed-files__item">
      <div
        className={`changed-files__row ${open ? 'is-open' : ''} ${menuOpen ? 'is-menu-open' : ''}`}
        ref={rowRef}
      >
        <button
          type="button"
          className="changed-files__toggle"
          onClick={onToggle}
          aria-expanded={open}
        >
          <span className="changed-files__icon" aria-hidden="true">
            {file.change === 'added' ? (
              <FilePlus2 size={15} strokeWidth={1.8} />
            ) : (
              <FileText size={15} strokeWidth={1.8} />
            )}
          </span>
          <span className="changed-files__meta">
            <span className="changed-files__path">{file.path}</span>
            {file.change === 'added' ? (
              <span className="changed-files__created">Created</span>
            ) : file.change === 'deleted' ? (
              <span className="changed-files__created">Deleted</span>
            ) : (
              diffPair(file.additions, file.deletions)
            )}
          </span>
        </button>
        <button
          ref={moreRef}
          type="button"
          className={`row-more changed-files__more ${menuOpen ? 'is-open' : ''}`}
          onClick={() => setMenuOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`File options for ${file.path}`}
          title="File options"
        >
          <MoreHorizontal size={15} strokeWidth={1.9} />
        </button>
        <ChevronRight
          size={14}
          strokeWidth={1.9}
          className={`changed-files__chevron ${open ? 'is-open' : ''}`}
          aria-hidden="true"
        />
        {menuOpen &&
          createPortal(
            <div
              ref={menuRef}
              className="chat-menu changed-file-menu changed-file-menu--portal"
              role="menu"
              aria-label={`Options for ${file.path}`}
              style={
                menuPos
                  ? { top: `${menuPos.top}px`, left: `${menuPos.left}px` }
                  : undefined
              }
            >
              <button
                type="button"
                role="menuitem"
                className="chat-menu__item"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenFile(file.id);
                }}
              >
                <FileText size={13} strokeWidth={1.8} />
                <span>Open file</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="chat-menu__item"
                onClick={() => {
                  setMenuOpen(false);
                  void copyPath();
                }}
              >
                <Copy size={13} strokeWidth={1.8} />
                <span>Copy path</span>
              </button>
            </div>,
            document.body,
          )}
      </div>
      {open && <DiffView file={file} />}
    </li>
  );
}

function ChangedFilesTable({
  files,
  onOpenChanges,
  onOpenFile,
  onNotify,
}: {
  files: ChangedFile[];
  onOpenChanges: () => void;
  onOpenFile: (fileId: string) => void;
  onNotify: (text: string, tone?: ToastTone) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);

  return (
    <section className="changed-files" aria-label="Changed files">
      <header className="changed-files__head">
        <span className="changed-files__title">
          {files.length} Changed {files.length === 1 ? 'file' : 'files'}
        </span>
        {diffPair(additions, deletions)}
        <button
          type="button"
          className="changed-files__all"
          onClick={onOpenChanges}
        >
          Show all
        </button>
      </header>
      <div className="changed-files__table">
        <ul className="changed-files__list">
          {files.map((file) => (
            <ChangedFileRow
              key={file.id}
              file={file}
              open={expanded === file.id}
              onToggle={() => setExpanded(expanded === file.id ? null : file.id)}
              onOpenFile={onOpenFile}
              onNotify={onNotify}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Compact tool log                                                    */
/* ------------------------------------------------------------------ */

function ActivityLine({ item }: { item: ToolItem }) {
  const failed = item.status === 'error';
  const failedIcon = failed ? (
    <X size={14} strokeWidth={2.1} className="activity-line__fail" />
  ) : null;
  if (item.kind === 'run') {
    return (
      <div className={`activity-line ${item.ok || item.status === 'running' ? '' : 'activity-line--fail'}`}>
        <SquareTerminal size={14} strokeWidth={1.8} />
        <span className="activity-line__verb">{item.verb}</span>
        <span className="activity-line__target">{item.target}</span>
        <span className="activity-line__meta">{item.meta}</span>
        {item.status === 'running' ? null : item.ok ? (
          <Check size={14} strokeWidth={2.1} className="activity-line__ok" />
        ) : (
          <X size={14} strokeWidth={2.1} className="activity-line__fail" />
        )}
      </div>
    );
  }
  if (item.kind === 'read') {
    return (
      <div className={`activity-line ${failed ? 'activity-line--fail' : ''}`}>
        <FileText size={14} strokeWidth={1.8} />
        <span className="activity-line__verb">{item.verb}</span>
        <span className="activity-line__target">{item.target}</span>
        <span className="activity-line__meta">{item.meta}</span>
        {failedIcon}
      </div>
    );
  }
  if (item.kind === 'search') {
    return (
      <div className={`activity-line ${failed ? 'activity-line--fail' : ''}`}>
        <Search size={14} strokeWidth={1.8} />
        <span className="activity-line__verb">{item.verb}</span>
        <span className="activity-line__target">{item.target}</span>
        <span className="activity-line__meta">{item.meta}</span>
        {failedIcon}
      </div>
    );
  }
  if (item.kind === 'tool') {
    return (
      <div className={`activity-line ${item.ok ? '' : 'activity-line--fail'}`}>
        <Wrench size={14} strokeWidth={1.8} />
        <span className="activity-line__verb">{item.verb}</span>
        <span className="activity-line__target">{item.target}</span>
        <span className="activity-line__meta">{item.meta}</span>
        {item.status === 'running' ? null : item.ok ? (
          <Check size={14} strokeWidth={2.1} className="activity-line__ok" />
        ) : (
          <X size={14} strokeWidth={2.1} className="activity-line__fail" />
        )}
      </div>
    );
  }
  return (
    <div className={`activity-line ${failed ? 'activity-line--fail' : ''}`}>
      <PencilLine size={14} strokeWidth={1.8} />
      <span className="activity-line__verb">{item.verb}</span>
      <span className="activity-line__target">{item.target}</span>
      {diffPair(item.additions, item.deletions)}
      {failedIcon}
    </div>
  );
}

/** One flat, compact log for all tool calls in a batch (OpenCode-style). */
function ToolLog({ items }: { items: ToolItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="tool-log" aria-label="Tool calls">
      {items.map((item, index) => (
        <ActivityLine key={index} item={item} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reasoning + assistant text                                          */
/* ------------------------------------------------------------------ */

function ReasoningBlock({ part }: { part: ReasoningPart }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="thought">
      <button
        type="button"
        className="thought__toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <ChevronRight
          size={14}
          strokeWidth={1.9}
          className={`thought__chevron ${open ? 'is-open' : ''}`}
        />
        {part.label}
      </button>
      {open && (
        <div className="thought__body">
          {part.body.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function AssistantText({ text }: { text: string }) {
  const paragraphs = text.split(/\n\s*\n/).filter((part) => part.trim().length > 0);
  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="assistant-text">
          <RichText text={paragraph} />
        </p>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Turns                                                               */
/* ------------------------------------------------------------------ */

interface TurnBit {
  text: string;
  stats?: { additions: number; deletions: number };
}

/**
 * Static-position shimmer for the live status label (Thinking/Working/…).
 * Each letter stays in place; only its opacity travels in a light band.
 */
function ShimmerText({ text }: { text: string }) {
  return (
    <span className="shimmer-text" aria-hidden="true">
      {Array.from(text).map((char, index) => (
        <span
          key={index}
          className="shimmer-letter"
          style={{ '--shimmer-index': index } as CSSProperties}
        >
          {char === ' ' ? '\u00a0' : char}
        </span>
      ))}
    </span>
  );
}

/**
 * One compact tool summary line: `Edited 1 file +5 −2 · Ran 2 commands ·
 * Read 1 file, 1 search`. While running the Worked prefix is omitted so no
 * second working indicator or timer appears in the header.
 */
function turnSummaryBits(
  message: AssistantMessage,
  session: DemoSession,
  includeWorked: boolean,
  live: boolean,
): TurnBit[] {
  const bits: TurnBit[] = [];
  if (includeWorked) {
    bits.push({
      text: message.duration
        ? `Worked for ${message.duration}`
        : live
          ? 'Response'
          : 'Prototype response',
    });
  }

  let reads = 0;
  let runs = 0;
  let searches = 0;
  let editItems = 0;
  for (const part of message.parts) {
    if (part.kind !== 'tools') continue;
    for (const item of part.items) {
      if (item.kind === 'read') reads += 1;
      if (item.kind === 'run') runs += 1;
      if (item.kind === 'search') searches += 1;
      if (item.kind === 'edit') editItems += 1;
    }
  }

  if (message.parts.some((part) => part.kind === 'question')) {
    bits.push({ text: 'Asked a question' });
  }
  if (editItems > 0) {
    const files = (message.changes ?? session.changes).files;
    if (files.length > 0) {
      bits.push({
        text: `Edited ${plural(files.length, 'file')}`,
        stats: {
          additions: files.reduce((sum, file) => sum + file.additions, 0),
          deletions: files.reduce((sum, file) => sum + file.deletions, 0),
        },
      });
    }
  }
  if (runs > 0) bits.push({ text: `Ran ${plural(runs, 'command')}` });
  if (reads > 0 && searches > 0) {
    bits.push({
      text: `Read ${plural(reads, 'file')}, ${plural(searches, 'search', 'searches')}`,
    });
  } else if (reads > 0) {
    bits.push({ text: `Read ${plural(reads, 'file')}` });
  } else if (searches > 0) {
    bits.push({ text: `Searched ${plural(searches, 'pattern')}` });
  }
  return bits;
}

function UserTurn({ message }: { message: UserMessage }) {
  return (
    <article
      className={`turn turn--user ${message.pending ? 'turn--user--pending' : ''}`}
      aria-label="Your message"
    >
      <div className="user-bubble">
        <RichText text={message.text} />
      </div>
      {message.pending && <span className="user-pending">Pending</span>}
    </article>
  );
}

function AssistantTurn({
  message,
  session,
  onOpenChanges,
  onOpenFile,
  onNotify,
  onAnswerQuestion,
  live,
}: {
  message: AssistantMessage;
  session: DemoSession;
  onOpenChanges: () => void;
  onOpenFile: (fileId: string) => void;
  onNotify: (text: string, tone?: ToastTone) => void;
  onAnswerQuestion: (
    messageId: string,
    questionId: string,
    answer: QuestionAnswer,
  ) => void;
  live: boolean;
}) {
  const running = Boolean(message.running);
  const [open, setOpen] = useState(false);

  const headerBits = turnSummaryBits(message, session, !running, live);
  const showHeader = !running || headerBits.length > 0;
  const hasEdits = message.parts.some(
    (part) =>
      part.kind === 'tools' &&
      part.items.some((item) => item.kind === 'edit'),
  );
  const finalText = [...message.parts]
    .reverse()
    .find((part) => part.kind === 'text' && part.text.trim().length > 0);
  const finalStream = message.parts.find(
    (part) => part.kind === 'text' && part.final && part.text.length > 0,
  );
  const questionParts = message.parts.filter(
    (part): part is QuestionPart => part.kind === 'question',
  );
  const lastPart = message.parts[message.parts.length - 1];
  // A visible streaming text part pulls the thread padding in so new words
  // enter through the bottom fade and glide upward; hidden intermediate text
  // in compact view does not trigger it.
  const streamingText =
    running && lastPart?.kind === 'text' && (open || Boolean(lastPart.final));
  // While the assistant is printing that message there is no working
  // indicator above it — Working only covers the thinking/tool phase before
  // the answer starts (other statuses such as Asking a question still show).
  const printingMessage =
    streamingText && (message.activity ?? 'Thinking') === 'Working';
  const files = (message.changes ?? session.changes).files;
  const renderQuestion = (part: QuestionPart) => (
    <AskUserCard
      key={part.id}
      part={part}
      onSubmit={(answer) => onAnswerQuestion(message.id, part.id, answer)}
    />
  );

  return (
    <article
      className={`turn turn--assistant ${running ? 'is-running' : ''}`}
      aria-label="Toucan"
      aria-busy={running || undefined}
    >
      {showHeader && (
        <button
          type="button"
          className={`turn-worked ${running ? 'turn-worked--running' : ''}`}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          <ChevronDown
            size={15}
            strokeWidth={1.9}
            className={`turn-worked__chevron ${open ? 'is-open' : ''}`}
          />
          <span className="turn-worked__label">
            {headerBits.map((bit, index) => (
              <span key={bit.text} className="turn-worked__bit">
                {index > 0 && <span className="dot-sep">·</span>}
                <span>{bit.text}</span>
                {bit.stats && diffPair(bit.stats.additions, bit.stats.deletions)}
              </span>
            ))}
          </span>
        </button>
      )}

      {running && !printingMessage && (
        <div className="turn-status" role="status" aria-live="polite">
          <span className="thinking-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span
            className="turn-status__label"
            aria-label={message.activity ?? 'Thinking'}
          >
            <ShimmerText text={message.activity ?? 'Thinking'} />
          </span>
          {message.activityDetail && (
            <span className="turn-status__detail">{message.activityDetail}</span>
          )}
        </div>
      )}

      {open ? (
        <div className="turn-body">
          {message.parts.map((part, index) => {
            if (part.kind === 'reasoning') {
              return <ReasoningBlock key={index} part={part} />;
            }
            if (part.kind === 'tools') {
              return <ToolLog key={index} items={part.items} />;
            }
            if (part.kind === 'question') {
              return renderQuestion(part);
            }
            return (
              <div key={index} className="turn-message">
                <AssistantText text={part.text} />
              </div>
            );
          })}
        </div>
      ) : running ? (
        (finalStream || questionParts.length > 0) && (
          <div className="turn-compact">
            {finalStream && finalStream.kind === 'text' && (
              <AssistantText text={finalStream.text} />
            )}
            {questionParts.map(renderQuestion)}
          </div>
        )
      ) : (
        (finalText || questionParts.length > 0) && (
          <div className="turn-final">
            {finalText && finalText.kind === 'text' && (
              <AssistantText text={finalText.text} />
            )}
            {questionParts.map(renderQuestion)}
          </div>
        )
      )}

      {printingMessage && (
        <span className="stream-sentinel" aria-hidden="true" />
      )}

      {!running && hasEdits && files.length > 0 && (
        <ChangedFilesTable
          files={files}
          onOpenChanges={onOpenChanges}
          onOpenFile={onOpenFile}
          onNotify={onNotify}
        />
      )}

      {message.footer && !running && (
        <div className="turn-meta">{message.footer}</div>
      )}
    </article>
  );
}

function MessageView({
  message,
  session,
  onOpenChanges,
  onOpenFile,
  onNotify,
  onAnswerQuestion,
  live,
}: {
  message: Message;
  session: DemoSession;
  onOpenChanges: () => void;
  onOpenFile: (fileId: string) => void;
  onNotify: (text: string, tone?: ToastTone) => void;
  onAnswerQuestion: (
    messageId: string,
    questionId: string,
    answer: QuestionAnswer,
  ) => void;
  live: boolean;
}) {
  if (message.role === 'user') {
    return <UserTurn message={message} />;
  }
  return (
    <AssistantTurn
      message={message}
      session={session}
      onOpenChanges={onOpenChanges}
      onOpenFile={onOpenFile}
      onNotify={onNotify}
      onAnswerQuestion={onAnswerQuestion}
      live={live}
    />
  );
}

function threadStreamTick(messages: Message[]): string {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant') return '';
  const textLength = last.parts.reduce(
    (sum, part) =>
      sum +
      (part.kind === 'text'
        ? part.text.length
        : part.kind === 'tools'
          ? part.items.length
          : 1),
    0,
  );
  return `${last.parts.length}:${textLength}:${last.activity ?? ''}:${last.activityDetail ?? ''}:${last.running ? 1 : 0}`;
}

export function Thread({
  session,
  pending,
  onOpenChanges,
  onOpenFile,
  onNotify,
  onAnswerQuestion,
  live = false,
}: ThreadProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastView = useRef<{ sessionId: string; count: number } | null>(null);
  const prevPending = useRef(pending);
  const followRef = useRef(true);
  const glideRef = useRef<number | null>(null);
  const streamTick = threadStreamTick(session.messages);

  const cancelGlide = () => {
    if (glideRef.current !== null) {
      window.cancelAnimationFrame(glideRef.current);
      glideRef.current = null;
    }
  };

  // Fluid bottom-follow: each streamed chunk moves the scroll position toward
  // the growing bottom over a few frames instead of jumping line by line, so
  // new words glide up out of the bottom fade.
  const glideToBottom = (node: HTMLDivElement) => {
    const reduced =
      document.documentElement.dataset.motion === 'reduced' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      cancelGlide();
      node.scrollTop = node.scrollHeight;
      return;
    }
    if (glideRef.current !== null) return;
    let current = node.scrollTop;
    let lastTime = performance.now();
    const step = (now: number) => {
      const target = Math.max(0, node.scrollHeight - node.clientHeight);
      const delta = Math.min(64, Math.max(0, now - lastTime));
      lastTime = now;
      const catchUp = 1 - Math.exp(-delta / 75);
      current += (target - current) * catchUp;
      if (Math.abs(target - current) < 0.5) {
        node.scrollTop = target;
        glideRef.current = null;
        return;
      }
      node.scrollTop = current;
      current = node.scrollTop;
      glideRef.current = window.requestAnimationFrame(step);
    };
    glideRef.current = window.requestAnimationFrame(step);
  };

  useEffect(
    () => () => {
      if (glideRef.current !== null) {
        window.cancelAnimationFrame(glideRef.current);
        glideRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const previous = lastView.current;
    const switched = previous?.sessionId !== session.id;
    const grew =
      previous?.sessionId === session.id &&
      session.messages.length > previous.count;
    const finished = prevPending.current && !pending && !switched;
    prevPending.current = pending;

    if (switched) {
      cancelGlide();
      followRef.current = true;
      node.scrollTo({ top: pending ? node.scrollHeight : 0, behavior: 'auto' });
    } else if (grew) {
      cancelGlide();
      node.scrollTo({ top: node.scrollHeight, behavior: 'auto' });
    } else if (pending && followRef.current) {
      glideToBottom(node);
    } else if (finished) {
      followRef.current = true;
      glideToBottom(node);
    }
    lastView.current = { sessionId: session.id, count: session.messages.length };
    // glideToBottom/cancelGlide are recreated per render; the watched values
    // below are what drive scroll follow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, session.messages.length, pending, streamTick]);

  return (
    <>
      <div
        ref={scrollRef}
        className="thread"
        tabIndex={-1}
        onScroll={(event) => {
          const node = event.currentTarget;
          const following =
            node.scrollHeight - node.scrollTop - node.clientHeight < 140;
          followRef.current = following;
          if (!following) cancelGlide();
        }}
      >
        <div className="thread__inner">
          {session.messages.map((message) => (
            <MessageView
              key={message.id}
              message={message}
              session={session}
              onOpenChanges={onOpenChanges}
              onOpenFile={onOpenFile}
              onNotify={onNotify}
              onAnswerQuestion={onAnswerQuestion}
              live={live}
            />
          ))}
        </div>
      </div>
      <ScrollOverlay targetRef={scrollRef} />
    </>
  );
}
