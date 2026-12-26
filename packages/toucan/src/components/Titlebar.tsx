import { Copy, Minus, PanelLeft, PanelRight, Square, X } from 'lucide-react';
import {
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { controlWindow, host } from '../lib/bridge';
import { AppMenu, type AppMenuProps } from './AppMenu';

export interface TitlebarChat {
  title: string;
  branch: string;
  finished: boolean;
  showSummaryToggle: boolean;
  summaryOpen: boolean;
  onToggleSummary: () => void;
}

interface TitlebarProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  chat: TitlebarChat | null;
  menu: AppMenuProps;
}

const RESIZE_DIRECTIONS = [
  { direction: 'North', className: 'resize-handle--n' },
  { direction: 'South', className: 'resize-handle--s' },
  { direction: 'East', className: 'resize-handle--e' },
  { direction: 'West', className: 'resize-handle--w' },
  { direction: 'NorthEast', className: 'resize-handle--ne' },
  { direction: 'NorthWest', className: 'resize-handle--nw' },
  { direction: 'SouthEast', className: 'resize-handle--se' },
  { direction: 'SouthWest', className: 'resize-handle--sw' },
] as const;

export function ResizeHandles() {
  if (!host.windowControls) return null;
  return (
    <>
      {RESIZE_DIRECTIONS.map(({ direction, className }) => (
        <div
          key={direction}
          className={`resize-handle ${className}`}
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            void controlWindow('resize', { direction });
          }}
        />
      ))}
    </>
  );
}

export function Titlebar({ sidebarOpen, onToggleSidebar, chat, menu }: TitlebarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    return host.on('window:state', (payload) => {
      if (payload && typeof payload === 'object' && 'maximized' in payload) {
        setMaximized(Boolean((payload as { maximized?: boolean }).maximized));
      }
    });
  }, []);

  const beginDrag = (event: ReactMouseEvent<HTMLElement>) => {
    if (!host.windowControls || event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-no-drag]')) return;
    if (event.detail === 2) {
      void controlWindow('toggle-maximize').then((result) =>
        setMaximized(Boolean(result.maximized)),
      );
    } else {
      void controlWindow('drag');
    }
  };

  const toggleMaximize = async () => {
    const result = await controlWindow('toggle-maximize');
    if (result.ok) setMaximized(Boolean(result.maximized));
  };

  return (
    <header
      className={`titlebar ${chat ? 'titlebar--chat' : 'titlebar--bare'}`}
      onMouseDown={beginDrag}
    >
      {!sidebarOpen && (
        <div className="titlebar__left" data-no-drag>
          <AppMenu {...menu} />
          <button
            type="button"
            className="titlebar__btn"
            onClick={onToggleSidebar}
            aria-label="Show sidebar"
            title="Show sidebar (Ctrl B)"
          >
            <PanelLeft size={17} strokeWidth={1.8} />
          </button>
        </div>
      )}

      {chat && (
        <div className="titlebar__session" data-no-drag>
          <span className="titlebar__session-title">{chat.title}</span>
          <span className="titlebar__session-branch">{chat.branch}</span>
          {chat.finished && <span className="finished-tag">Finished</span>}
        </div>
      )}

      <div className="titlebar__spacer" />

      {chat?.showSummaryToggle && (
        <div className="titlebar__actions" data-no-drag>
          <button
            type="button"
            className="icon-btn"
            onClick={chat.onToggleSummary}
            aria-pressed={chat.summaryOpen}
            aria-label={chat.summaryOpen ? 'Hide summary' : 'Show summary'}
            title={chat.summaryOpen ? 'Hide summary' : 'Show summary'}
          >
            <PanelRight size={16} strokeWidth={1.8} />
          </button>
        </div>
      )}

      {host.windowControls && (
        <div className="window-controls" role="group" aria-label="Window">
          <button
            type="button"
            className="window-btn"
            onClick={() => void controlWindow('minimize')}
            aria-label="Minimise window"
            title="Minimise"
          >
            <Minus size={15} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="window-btn"
            onClick={() => void toggleMaximize()}
            aria-label={maximized ? 'Restore window' : 'Maximise window'}
            title={maximized ? 'Restore' : 'Maximise'}
          >
            {maximized ? (
              <Copy size={12.5} strokeWidth={1.6} />
            ) : (
              <Square size={12} strokeWidth={1.6} />
            )}
          </button>
          <button
            type="button"
            className="window-btn window-btn--close"
            onClick={() => void controlWindow('close')}
            aria-label="Close window"
            title="Close"
          >
            <X size={16} strokeWidth={1.7} />
          </button>
        </div>
      )}
    </header>
  );
}
