/** Collapse whitespace and trim a prompt into a usable session title. */
export function titleFromPrompt(prompt: string, maxLength = 44): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New session';
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

export function formatCheckedAt(epochMs: number): string {
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) return 'just now';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function nowClock(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatUpdatedAt(date: Date = new Date()): string {
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning, flux';
  if (hour >= 12 && hour < 18) return 'Good afternoon, flux';
  return 'Good evening, flux';
}

function trimFixed(value: number, digits: number): string {
  return value.toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

/** Compact token or count formatting: 12.2B, 170.3M, 81.6K. */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${trimFixed(value / 1e12, 1)}T`;
  if (abs >= 1e9) return `${trimFixed(value / 1e9, 1)}B`;
  if (abs >= 1e6) return `${trimFixed(value / 1e6, 1)}M`;
  if (abs >= 1e3) return `${trimFixed(value / 1e3, 1)}K`;
  return `${Math.round(value)}`;
}

/** Token counts use the same compact units as counts but allow decimals for small values. */
export function formatTokens(value: number): string {
  return formatCompact(value);
}

export function formatCost(value: number): string {
  return `$${value.toFixed(2)}`;
}

export function formatDecimal(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  return trimFixed(value, digits);
}

export function formatPercent(value: number, digits = 1): string {
  return `${trimFixed(value, digits)}%`;
}
