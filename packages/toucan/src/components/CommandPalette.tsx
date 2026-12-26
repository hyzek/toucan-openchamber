import {
  Archive,
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  FileText,
  Folder,
  GitPullRequest,
  MessageSquareText,
  Palette,
  PanelLeft,
  PanelRight,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  PALETTE_GROUP_ORDER,
  PALETTE_TABS,
  filterCommands,
  type PaletteCommand,
  type PaletteIcon,
  type PaletteTab,
} from '../lib/commands';
import { ScrollOverlay } from './OverlayScroll';

interface CommandPaletteProps {
  commands: PaletteCommand[];
  onClose: () => void;
}

const ICONS: Record<PaletteIcon, LucideIcon> = {
  session: MessageSquareText,
  project: Folder,
  plus: Plus,
  mode: ArrowLeftRight,
  sidebar: PanelLeft,
  summary: PanelRight,
  changes: FileText,
  stats: BarChart3,
  calendar: CalendarClock,
  archive: Archive,
  issues: GitPullRequest,
  integrations: Plug,
  refresh: RefreshCw,
  settings: Settings,
  theme: Palette,
};

export function CommandPalette({ commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<PaletteTab>('All');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const filtered = useMemo(
    () => filterCommands(commands, query, tab),
    [commands, query, tab],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, tab]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const active = filtered[activeIndex];
    if (!active) return;
    document
      .getElementById(`palette-item-${active.id}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, filtered]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const runCommand = (command: PaletteCommand | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) =>
        filtered.length === 0 ? 0 : (index + 1) % filtered.length,
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) =>
        filtered.length === 0
          ? 0
          : (index - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      runCommand(filtered[activeIndex]);
    }
  };

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette__search">
          <Search size={16} strokeWidth={1.9} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search sessions, actions, pages and projects…"
            aria-label="Search commands and sessions"
            aria-controls="palette-results"
            aria-activedescendant={
              filtered[activeIndex] ? `palette-item-${filtered[activeIndex].id}` : undefined
            }
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="keycap">Esc</kbd>
        </div>

        <div className="palette__tabs" role="tablist" aria-label="Search filters">
          {PALETTE_TABS.map((option) => {
            const active = tab === option;
            return (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="palette-results"
                className={`palette__tab ${active ? 'is-active' : ''}`}
                onClick={() => setTab(option)}
              >
                {option}
              </button>
            );
          })}
        </div>

        <div
          ref={resultsRef}
          className="palette__results"
          id="palette-results"
          role="tabpanel"
          aria-label={`${tab} results`}
        >
          {filtered.length === 0 ? (
            <div className="palette__empty">
              {query.trim()
                ? `No ${tab === 'All' ? 'results' : tab.toLowerCase()} match “${query.trim()}”.`
                : `Nothing in ${tab === 'All' ? 'this workspace' : tab.toLowerCase()} yet.`}
            </div>
          ) : (
            PALETTE_GROUP_ORDER.map((group) => {
              const items = filtered
                .map((command, index) => ({ command, index }))
                .filter((entry) => entry.command.group === group);
              if (items.length === 0) return null;
              return (
                <section key={group} className="palette__group">
                  <div className="palette__group-label">{group}</div>
                  {items.map(({ command, index }) => {
                    const Icon = ICONS[command.icon];
                    const active = index === activeIndex;
                    return (
                      <button
                        key={command.id}
                        id={`palette-item-${command.id}`}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`palette__item ${active ? 'is-active' : ''}`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => runCommand(command)}
                      >
                        <Icon size={15} strokeWidth={1.8} className="palette__item-icon" />
                        <span className="palette__item-text">
                          <span className="palette__item-label">{command.label}</span>
                          {command.detail && (
                            <span className="palette__item-detail">{command.detail}</span>
                          )}
                        </span>
                        {command.hint && (
                          <kbd className="keycap palette__item-hint">{command.hint}</kbd>
                        )}
                      </button>
                    );
                  })}
                </section>
              );
            })
          )}
        </div>
        <ScrollOverlay targetRef={resultsRef} />

        <footer className="palette__foot">
          <span>
            <kbd className="keycap">↑</kbd>
            <kbd className="keycap">↓</kbd> navigate
          </span>
          <span>
            <kbd className="keycap">↵</kbd> open
          </span>
          <span>
            <kbd className="keycap">esc</kbd> close
          </span>
        </footer>
      </div>
    </div>
  );
}
