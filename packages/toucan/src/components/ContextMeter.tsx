import { useEffect, useState } from 'react';
import { useClickOutside } from '../lib/hooks';
import type { ContextFixture, ContextTone } from '../types';

const TONE_CLASS: Record<ContextTone, string> = {
  messages: 'ctx-tone--messages',
  tools: 'ctx-tone--tools',
  system: 'ctx-tone--system',
  reasoning: 'ctx-tone--reasoning',
};

export function ContextMeter({ context }: { context: ContextFixture }) {
  const [open, setOpen] = useState(false);
  const anchor = useClickOutside<HTMLDivElement>(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);
  const pct = Math.max(0, Math.min(100, context.usedPct));
  if (pct === 0) return null;
  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const dash = circumference * (1 - pct / 100);

  return (
    <div className="context-meter-anchor" ref={anchor}>
      <button
        type="button"
        className={`context-meter ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-label={`${pct}% context used`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${pct}% context used · ${context.usedLabel} of ${context.limitLabel} tokens`}
      >
        <svg viewBox="0 0 22 22" width="16" height="16" aria-hidden="true">
          <circle
            cx="11"
            cy="11"
            r={radius}
            fill="none"
            stroke="var(--ctx-free)"
            strokeWidth="2.6"
          />
          {pct > 0 && (
            <circle
              cx="11"
              cy="11"
              r={radius}
              fill="none"
              stroke="var(--text-secondary)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeDasharray={`${circumference}`}
              strokeDashoffset={`${dash}`}
              transform="rotate(-90 11 11)"
            />
          )}
        </svg>
        <span className="context-meter__label">{context.usedLabel}</span>
      </button>

      {open && (
        <div className="context-popover" role="dialog" aria-label="Context usage">
          <div className="context-popover__head">
            <h3>Context</h3>
            <span>{pct}%</span>
          </div>
          {pct === 0 ? (
            <p className="sum-empty">A fresh context window is ready.</p>
          ) : (
            <>
              <div className="ctx-bar" aria-hidden="true">
                {context.buckets.map((bucket) => (
                  <span
                    key={bucket.label}
                    className={`ctx-seg ${TONE_CLASS[bucket.tone]}`}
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
                    <span className={`ctx-dot ${TONE_CLASS[bucket.tone]}`} />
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
              <p className="context-popover__note">{context.compaction}</p>
            </>
          )}
          <div className="context-popover__foot">
            <span>Cache hit</span>
            <strong>{context.cacheHitPct}%</strong>
          </div>
        </div>
      )}
    </div>
  );
}
