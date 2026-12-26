import { describe, expect, it } from 'vitest';
import { isBooleanRecord, isStringArray, pickAllowed } from './persist';

const THEMES = ['ink', 'paper'] as const;

describe('pickAllowed', () => {
  it('accepts stored values that are allowed', () => {
    expect(pickAllowed('paper', THEMES, 'ink')).toBe('paper');
    expect(pickAllowed('ink', THEMES, 'paper')).toBe('ink');
  });

  it('falls back on missing, empty or unknown values', () => {
    expect(pickAllowed(null, THEMES, 'ink')).toBe('ink');
    expect(pickAllowed(undefined, THEMES, 'ink')).toBe('ink');
    expect(pickAllowed('', THEMES, 'ink')).toBe('ink');
    expect(pickAllowed('midnight', THEMES, 'ink')).toBe('ink');
    expect(pickAllowed('PAPER', THEMES, 'ink')).toBe('ink');
  });
});

describe('isBooleanRecord', () => {
  it('accepts plain boolean maps only', () => {
    expect(isBooleanRecord({ playwright: true, sentry: false })).toBe(true);
    expect(isBooleanRecord({})).toBe(true);
    expect(isBooleanRecord(null)).toBe(false);
    expect(isBooleanRecord(['true'])).toBe(false);
    expect(isBooleanRecord({ playwright: 'yes' })).toBe(false);
    expect(isBooleanRecord({ playwright: 1 })).toBe(false);
  });
});

describe('isStringArray', () => {
  it('accepts arrays of strings only', () => {
    expect(isStringArray(['deepseek-v4.1'])).toBe(true);
    expect(isStringArray([])).toBe(true);
    expect(isStringArray(['a', 2])).toBe(false);
    expect(isStringArray('a')).toBe(false);
    expect(isStringArray(null)).toBe(false);
  });
});
