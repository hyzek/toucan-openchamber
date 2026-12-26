interface BrandMarkProps {
  size?: number;
  className?: string;
}

/** Flat toucan head mark. No gradients, no tile unless the surface provides one. */
export function BrandMark({ size = 20, className }: BrandMarkProps) {
  return (
    <span
      className={`brand-mark ${className ?? ''}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <circle cx="10.5" cy="13.2" r="6.6" fill="currentColor" />
        <path
          d="M13.5 29c-3.8 0-6.8-3.4-7-7.8-.1-2 .3-4 .8-5.6 1 4.1 3.5 7.3 6.6 9.6.2 1.8 1.3 3.8-.4 3.8Z"
          fill="currentColor"
        />
        <path
          d="M15.1 9.3c5.2-1.8 10.4.5 13.4 6.7 1.7 3.5 1 7-1.8 7.8-5.2 1.4-10.8-1.6-14-6.7-1.1-1.8-1.1-4.4.3-5.7.6-.6 1.3-1.1 2.1-1.5Z"
          fill="currentColor"
        />
        <path
          d="M17.8 10.3c3.9 2.4 7.7 4.9 11.4 7.2"
          fill="none"
          stroke="var(--bg, #1f1f1f)"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.55"
        />
        <circle cx="10.2" cy="13.2" r="2.7" fill="var(--bg, #1f1f1f)" />
        <circle cx="10.9" cy="12.8" r="1.05" fill="currentColor" />
        <path
          d="M7.8 6.1c-.4-1.5 0-3 1.1-4.2.8 1.1 1.2 2.3 1.2 3.5"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}
