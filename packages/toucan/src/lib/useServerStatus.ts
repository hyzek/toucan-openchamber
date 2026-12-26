import { useCallback, useEffect, useRef, useState } from 'react';
import type { ServerStatus } from '../types';
import { getServerStatus } from './bridge';

const POLL_INTERVAL_MS = 30_000;

interface ServerStatusState {
  status: ServerStatus | null;
  refreshing: boolean;
  refresh: () => Promise<ServerStatus | null>;
}

/**
 * Live local OpenCode service status, polled through the Rust host.
 * In browser preview the host bridge returns an explicit "preview" status.
 */
export function useServerStatus(): ServerStatusState {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const requestId = useRef(0);

  const refresh = useCallback(async (): Promise<ServerStatus | null> => {
    const id = ++requestId.current;
    setRefreshing(true);
    try {
      const next = await getServerStatus();
      if (id === requestId.current) {
        setStatus(next);
      }
      return next;
    } catch (error) {
      if (id === requestId.current) {
        setStatus({
          state: 'unavailable',
          detail:
            error instanceof Error
              ? error.message
              : 'The host did not return server status.',
          url: null,
          version: null,
          pid: null,
          capabilities: null,
          checkedAt: Date.now(),
        });
      }
      return null;
    } finally {
      if (id === requestId.current) {
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  return { status, refreshing, refresh };
}
