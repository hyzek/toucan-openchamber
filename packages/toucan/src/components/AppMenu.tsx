import { Check, ChevronRight, Menu } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useClickOutside } from '../lib/hooks';
import type { AppView, ComposerMode, ServerStatus } from '../types';

export interface AppMenuProps {
  mode: ComposerMode;
  view: AppView;
  onNewSession: () => void;
  onAddProject: () => void;
  onOpenSettings: () => void;
  onModeChange: (mode: ComposerMode) => void;
  onNavigate: (view: AppView) => void;
  onRefreshServer: () => Promise<ServerStatus | null>;
}

interface MenuAction {
  id: string;
  label: string;
  run: () => void;
  checked?: boolean;
}

interface MenuSection {
  id: string;
  label: string;
  actions: MenuAction[];
}

export function AppMenu({
  mode,
  view,
  onNewSession,
  onAddProject,
  onOpenSettings,
  onModeChange,
  onNavigate,
  onRefreshServer,
}: AppMenuProps) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<string | null>(null);
  const rootRef = useClickOutside<HTMLDivElement>(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        setSection(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const navItem = (id: AppView, label: string): MenuAction => ({
    id: `go-${id}`,
    label,
    run: () => onNavigate(id),
    checked: view === id,
  });

  const sections: MenuSection[] = [
    {
      id: 'file',
      label: 'File',
      actions: [
        { id: 'file-new', label: 'New session', run: onNewSession },
        { id: 'file-project', label: 'Add project…', run: onAddProject },
        { id: 'file-settings', label: 'Settings', run: onOpenSettings },
      ],
    },
    {
      id: 'view',
      label: 'View',
      actions: [
        {
          id: 'view-chat',
          label: 'Chat mode',
          run: () => onModeChange('chat'),
          checked: mode === 'chat',
        },
        {
          id: 'view-code',
          label: 'Code mode',
          run: () => onModeChange('code'),
          checked: mode === 'code',
        },
      ],
    },
    {
      id: 'go',
      label: 'Go',
      actions: [
        navItem('stats', 'Statistics'),
        navItem('changes', 'Changes'),
        navItem('issues', 'Issues & PRs'),
        navItem('schedules', 'Scheduled tasks'),
        navItem('archive', 'Archive'),
        navItem('integrations', 'Integrations'),
      ],
    },
    {
      id: 'help',
      label: 'Help',
      actions: [
        {
          id: 'help-shortcuts',
          label: 'Keyboard shortcuts',
          run: onOpenSettings,
        },
        {
          id: 'help-refresh',
          label: 'Refresh server status',
          run: () => void onRefreshServer(),
        },
      ],
    },
  ];

  const close = () => {
    setOpen(false);
    setSection(null);
  };

  return (
    <div className="app-menu" ref={rootRef}>
      <button
        type="button"
        className={`titlebar__btn app-menu__trigger ${open ? 'is-open' : ''}`}
        onClick={() => {
          setOpen((value) => !value);
          setSection(null);
        }}
        aria-label="Application menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Menu"
      >
        <Menu size={17} strokeWidth={1.8} />
      </button>

      {open && (
        <div className="app-menu__popup" role="menu" aria-label="Application menu">
          <div className="app-menu__title">Toucan</div>
          {sections.map((item) => {
            const expanded = section === item.id;
            return (
              <div
                key={item.id}
                className="app-menu__section"
                onMouseEnter={() => setSection(item.id)}
              >
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={expanded}
                  className={`app-menu__item ${expanded ? 'is-open' : ''}`}
                  onClick={() => setSection(expanded ? null : item.id)}
                >
                  <span>{item.label}</span>
                  <ChevronRight size={14} strokeWidth={1.9} />
                </button>
                {expanded && (
                  <div
                    className="app-menu__submenu"
                    role="menu"
                    aria-label={item.label}
                  >
                    {item.actions.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        role="menuitem"
                        className={`app-menu__subitem ${action.checked ? 'is-checked' : ''}`}
                        onClick={() => {
                          close();
                          action.run();
                        }}
                      >
                        <span>{action.label}</span>
                        {action.checked && <Check size={13} strokeWidth={2.1} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
