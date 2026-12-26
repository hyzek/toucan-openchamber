import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

export function pickAllowed<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  return value && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function readPreference<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  try {
    return pickAllowed(window.localStorage.getItem(key), allowed, fallback);
  } catch {
    return fallback;
  }
}

export function writePreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be disabled or full; the in-memory preference still applies.
  }
}

/** Persisted, validated UI preference. Only string-literal options are supported. */
export function usePersistedPreference<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() =>
    typeof window === 'undefined'
      ? fallback
      : readPreference(key, allowed, fallback),
  );

  useEffect(() => {
    writePreference(key, value);
  }, [key, value]);

  const update = useCallback((next: T) => setValue(next), []);
  return [value, update];
}

export function isBooleanRecord(value: unknown): value is Record<string, boolean> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'boolean')
  );
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

export function readStored<T>(
  key: string,
  fallback: T,
  validate: (value: unknown) => value is T,
): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return validate(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be disabled or full; the in-memory state still applies.
  }
}

/** JSON-backed UI state with a validator so stale or hand-edited data is ignored. */
export function useStoredState<T>(
  key: string,
  fallback: T,
  validate: (value: unknown) => value is T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    typeof window === 'undefined' ? fallback : readStored(key, fallback, validate),
  );

  useEffect(() => {
    writeStored(key, value);
  }, [key, value]);

  return [value, setValue];
}
