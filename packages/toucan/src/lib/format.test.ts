import { describe, expect, it } from 'vitest';
import {
  clamp,
  formatCheckedAt,
  formatCompact,
  formatCost,
  formatDecimal,
  formatPercent,
  formatTokens,
  greetingForHour,
  titleFromPrompt,
} from './format';

describe('titleFromPrompt', () => {
  it('collapses whitespace and trims', () => {
    expect(titleFromPrompt('  Map   this\n codebase  ')).toBe('Map this codebase');
  });

  it('falls back for empty prompts', () => {
    expect(titleFromPrompt('   ')).toBe('New session');
  });

  it('truncates long prompts with an ellipsis within the limit', () => {
    const title = titleFromPrompt('a'.repeat(80), 20);
    expect(title).toHaveLength(20);
    expect(title.endsWith('…')).toBe(true);
  });
});

describe('formatCheckedAt', () => {
  it('handles invalid timestamps', () => {
    expect(formatCheckedAt(Number.NaN)).toBe('just now');
  });

  it('formats a real timestamp', () => {
    const formatted = formatCheckedAt(1_798_066_224_167);
    expect(formatted.length).toBeGreaterThan(0);
    expect(formatted).not.toBe('just now');
  });
});

describe('greetingForHour', () => {
  it('greets morning, afternoon and evening', () => {
    expect(greetingForHour(8)).toBe('Good morning, flux');
    expect(greetingForHour(14)).toBe('Good afternoon, flux');
    expect(greetingForHour(21)).toBe('Good evening, flux');
    expect(greetingForHour(0)).toBe('Good evening, flux');
    expect(greetingForHour(4)).toBe('Good evening, flux');
    expect(greetingForHour(5)).toBe('Good morning, flux');
  });
});

describe('number formatting', () => {
  it('formats compact counts and tokens', () => {
    expect(formatCompact(943)).toBe('943');
    expect(formatCompact(12_600)).toBe('12.6K');
    expect(formatCompact(34_657)).toBe('34.7K');
    expect(formatCompact(12_200_000_000)).toBe('12.2B');
    expect(formatTokens(170_300_000)).toBe('170.3M');
    expect(formatTokens(33_600)).toBe('33.6K');
    expect(formatTokens(0)).toBe('0');
  });

  it('formats cost, decimals and percentages', () => {
    expect(formatCost(12.6)).toBe('$12.60');
    expect(formatCost(0)).toBe('$0.00');
    expect(formatDecimal(232.64, 1)).toBe('232.6');
    expect(formatDecimal(Number.NaN, 1)).toBe('—');
    expect(formatPercent(98.63, 1)).toBe('98.6%');
    expect(formatPercent(100, 0)).toBe('100%');
  });
});

describe('clamp', () => {
  it('keeps values inside the range', () => {
    expect(clamp(-4, 0, 100)).toBe(0);
    expect(clamp(41, 0, 100)).toBe(41);
    expect(clamp(140, 0, 100)).toBe(100);
  });
});
