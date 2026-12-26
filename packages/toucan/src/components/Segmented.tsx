import type { CSSProperties, ReactNode } from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label?: string;
  icon?: ReactNode;
  ariaLabel?: string;
  title?: string;
}

interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
  size?: 'sm' | 'md';
  wide?: boolean;
}

/** Unified borderless segmented control with a sliding thumb (Mode switch, Statistics, Settings). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
  size = 'md',
  wide = false,
}: SegmentedProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );
  const style = {
    '--seg-count': options.length,
    '--seg-index': activeIndex,
  } as CSSProperties;

  return (
    <div
      className={`segmented ${size === 'sm' ? 'segmented--sm' : ''} ${wide ? 'segmented--wide' : ''} ${className}`.trim()}
      role="group"
      aria-label={label}
      style={style}
    >
      <span className="segmented__thumb" aria-hidden="true" />
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            className={`segmented__btn ${active ? 'is-active' : ''}`}
            onClick={() => onChange(option.id)}
            aria-pressed={active}
            aria-label={option.ariaLabel}
            title={option.title}
          >
            {option.icon}
            {option.label && <span>{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
