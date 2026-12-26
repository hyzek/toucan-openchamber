import { Check, Moon, Sun, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { ACCENTS } from '../lib/accents';
import type { AccentColor, HostInfo, MotionPref, ServerStatus, Theme } from '../types';
import { ScrollOverlay } from './OverlayScroll';
import { Segmented } from './Segmented';

interface SettingsSheetProps {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  accent: AccentColor;
  onAccentChange: (accent: AccentColor) => void;
  motion: MotionPref;
  onMotionChange: (motion: MotionPref) => void;
  info: HostInfo | null;
  server: ServerStatus | null;
  onClose: () => void;
  live?: boolean;
}

const BASE_SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['Ctrl', 'K'], label: 'Command palette' },
  { keys: ['Ctrl', 'N'], label: 'New session' },
  { keys: ['Ctrl', 'B'], label: 'Toggle sidebar' },
  { keys: ['Ctrl', ','], label: 'Open settings' },
  { keys: ['Esc'], label: 'Close palette, settings or popover' },
  { keys: ['Enter'], label: 'Send prompt' },
  { keys: ['Shift', 'Enter'], label: 'New line in prompt' },
];

const LIVE_SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['Ctrl', 'K'], label: 'Command palette' },
  { keys: ['Ctrl', 'N'], label: 'New session' },
  { keys: ['Ctrl', 'B'], label: 'Toggle sidebar' },
  { keys: ['Ctrl', ','], label: 'Open settings' },
  { keys: ['Ctrl', 'U'], label: 'Add files from the Code composer' },
  { keys: ['Esc'], label: 'Close palette, settings or popover' },
  { keys: ['Enter'], label: 'Send prompt / queue while running' },
  { keys: ['Ctrl', 'Enter'], label: 'Steer while running' },
  { keys: ['Shift', 'Enter'], label: 'New line in prompt' },
];

const THEME_OPTIONS: {
  id: Theme;
  name: string;
  hint: string;
  icon: typeof Moon;
}[] = [
  { id: 'ink', name: 'Dark', hint: 'Charcoal', icon: Moon },
  { id: 'paper', name: 'Light', hint: 'Paper', icon: Sun },
];

const MOTION_OPTIONS: { id: MotionPref; name: string; hint: string }[] = [
  { id: 'full', name: 'Full', hint: 'Short fades and working indicators are on.' },
  { id: 'reduced', name: 'Reduced', hint: 'Transitions and pulses are switched off.' },
];

export function SettingsSheet({
  theme,
  onThemeChange,
  accent,
  onAccentChange,
  motion,
  onMotionChange,
  info,
  server,
  onClose,
  live = false,
}: SettingsSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previous?.focus?.();
    };
  }, [onClose]);

  const serverLabel = !server
    ? 'Checking…'
    : server.state === 'connected'
      ? server.gateway?.version
        ? `OpenChamber ${server.gateway.version} · OpenCode ${server.version ? `v${server.version}` : 'ready'}`
        : `Local · ${server.version ? `v${server.version}` : 'ready'}`
      : server.state === 'unavailable'
        ? 'Offline'
        : 'Browser preview';
  const serverDot =
    server?.state === 'connected' ? 'ok' : server?.state === 'unavailable' ? 'error' : 'idle';

  return (
    <div
      className="overlay overlay--sheet"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="settings-sheet" role="dialog" aria-modal="true" aria-label="Settings">
        <header className="settings-sheet__head">
          <h2>Settings</h2>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </header>

        <div ref={bodyRef} className="settings-sheet__body">
          <section className="settings-section">
            <h3>Appearance</h3>
            <div className="theme-grid" role="group" aria-label="Theme">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = option.id === theme;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`theme-card ${active ? 'is-active' : ''}`}
                    onClick={() => onThemeChange(option.id)}
                    aria-pressed={active}
                  >
                    <span className={`theme-swatch theme-swatch--${option.id}`} aria-hidden="true">
                      <i className="theme-swatch__side" />
                      <i className="theme-swatch__bar" />
                      <i className="theme-swatch__bar theme-swatch__bar--short" />
                    </span>
                    <span className="theme-card__text">
                      <span className="theme-card__name">
                        <Icon size={13} strokeWidth={1.9} />
                        {option.name}
                      </span>
                      <span className="theme-card__hint">{option.hint}</span>
                    </span>
                    {active && (
                      <span className="theme-card__check" aria-hidden="true">
                        <Check size={11} strokeWidth={2.8} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="settings-field">
              <div className="settings-field__label">Accent color</div>
              <div className="accent-swatches" role="group" aria-label="Accent color">
                {ACCENTS.map((option) => {
                  const active = option.id === accent;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`accent-swatch ${active ? 'is-active' : ''}`}
                      onClick={() => onAccentChange(option.id)}
                      aria-pressed={active}
                      aria-label={`${option.label} accent`}
                      title={option.label}
                    >
                      <span
                        className="accent-swatch__dot"
                        style={{
                          background:
                            theme === 'paper' ? option.lightSwatch : option.swatch,
                        }}
                      >
                        {active && <Check size={12} strokeWidth={3} />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="settings-field__hint">
                {ACCENTS.find((option) => option.id === accent)?.label ?? 'Terracotta'} accent
                · used for selection, send and focus
              </p>
            </div>

            <div className="settings-field">
              <div className="settings-field__label">Motion</div>
              <Segmented
                label="Motion"
                wide
                options={MOTION_OPTIONS.map((option) => ({
                  id: option.id,
                  label: option.name,
                }))}
                value={motion}
                onChange={onMotionChange}
              />
              <p className="settings-field__hint">
                {MOTION_OPTIONS.find((option) => option.id === motion)?.hint}
              </p>
            </div>
          </section>

          <section className="settings-section">
            <h3>Keyboard</h3>
            <ul className="shortcut-list">
              {(live ? LIVE_SHORTCUTS : BASE_SHORTCUTS).map((shortcut) => (
                <li key={shortcut.label}>
                  <span>{shortcut.label}</span>
                  <span className="shortcut-list__keys">
                    {shortcut.keys.map((key) => (
                      <kbd key={key} className="keycap">
                        {key}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="settings-section">
            <h3>This build</h3>
            <dl className="settings-facts">
              <div>
                <dt>Version</dt>
                <dd className="mono">{info?.version ?? '0.0.0'}</dd>
              </div>
              <div>
                <dt>Host</dt>
                <dd>
                  {info?.gatewayVersion
                    ? `OpenChamber gateway v${info.gatewayVersion}`
                    : info?.native
                      ? 'Rust desktop host (tao + wry)'
                      : 'Browser preview'}
                </dd>
              </div>
              <div>
                <dt>Platform</dt>
                <dd>{info?.platform || 'web'}</dd>
              </div>
              <div>
                <dt>Local server</dt>
                <dd>
                  <span className={`status-dot status-dot--${serverDot}`} />
                  {serverLabel}
                </dd>
              </div>
              <div>
                <dt>Renderer</dt>
                <dd>
                  {info?.gatewayVersion
                    ? 'React 19 · OpenChamber gateway'
                    : 'System WebView · React 19'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
        <ScrollOverlay targetRef={bodyRef} />

        <footer className="settings-sheet__foot">
          <span>
            Toucan {info?.version ?? info?.gatewayVersion ?? ''} · Charcoal
          </span>
          <span>{live ? 'Live local OpenCode data' : 'Demo data inside'}</span>
        </footer>
      </aside>
    </div>
  );
}
