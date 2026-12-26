import { openRuntimeWebSocket } from '@openchamber/ui/lib/relay/runtime-socket';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';
import { getRuntimeUrlResolver } from '@openchamber/ui/lib/runtime-url';
import {
  createGatewayHost,
  type GatewayEventFrame,
  type GatewayEventStreamHandlers,
  type GatewayRequestInit,
  type GatewayRuntime,
} from './gateway';

declare const __TOUCAN_VERSION__: string;
declare const __APP_VERSION__: string;

const DEFAULT_TIMEOUT_MS = 30_000;
const LONG_TIMEOUT_MS = 120_000;

function errorMessageFrom(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim()) return record.message.trim();
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim();
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) return nested.message.trim();
    }
  }
  return fallback;
}

function statusCodeFor(status: number): string {
  if (status === 401 || status === 403) return 'opencode_auth';
  if (status === 404) return 'opencode_not_found';
  if (status === 400 || status === 422) return 'opencode_bad_request';
  if (status === 408 || status === 504) return 'opencode_timeout';
  if (status === 502 || status === 503) return 'opencode_unreachable';
  return `opencode_http_${status}`;
}

function timeoutFor(path: string, init: GatewayRequestInit): number {
  const method = init.method ?? 'GET';
  if (
    method === 'POST' &&
    (/\/(prompt|command|shell|interrupt|worktree)$/.test(path) ||
      /\/(form|permission)\/[^/]+\/reply$/.test(path))
  ) {
    return LONG_TIMEOUT_MS;
  }
  return DEFAULT_TIMEOUT_MS;
}

async function requestJson(path: string, init: GatewayRequestInit = {}): Promise<unknown> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init.headers ?? {}),
  };
  let body: string | undefined;
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  let response: Response;
  try {
    response = await runtimeFetch(path, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutFor(path, init)),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    throw new Error(
      `${timedOut ? 'opencode_timeout' : 'opencode_unreachable'}: ${
        timedOut ? 'The OpenChamber gateway timed out.' : message || 'The OpenChamber gateway is unreachable.'
      }`,
    );
  }
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) {
    const message = errorMessageFrom(parsed, text || response.statusText || 'Request failed');
    throw new Error(`${statusCodeFor(response.status)}: ${message.replace(/\s+/g, ' ').slice(0, 400)}`);
  }
  return parsed;
}

function connectEventStream(handlers: GatewayEventStreamHandlers, cursor: string | undefined): () => void {
  let closed = false;
  let socket: ReturnType<typeof openRuntimeWebSocket>;
  const query: Record<string, string> = { heartbeat: '15000', scopedGaps: '1' };
  if (cursor) query.lastEventId = cursor;
  try {
    const url = getRuntimeUrlResolver().websocket('/api/global/event/ws', query);
    socket = openRuntimeWebSocket(url);
  } catch (error) {
    handlers.onError(
      `Could not open the OpenChamber event stream: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    handlers.onClose('OpenChamber event stream unavailable.');
    return () => undefined;
  }

  socket.onmessage = (event) => {
    if (closed) return;
    let frame: GatewayEventFrame;
    try {
      const parsed = JSON.parse(String(event.data)) as unknown;
      if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) return;
      frame = parsed as GatewayEventFrame;
    } catch {
      return;
    }
    handlers.onFrame(frame);
  };
  socket.onerror = () => {
    if (!closed) handlers.onError('OpenChamber event stream connection failed.');
  };
  socket.onclose = () => {
    if (!closed) handlers.onClose('OpenChamber event stream disconnected.');
  };
  return () => {
    closed = true;
    try {
      socket.close();
    } catch {
      // The socket was already closed.
    }
  };
}

/**
 * Read the workspace list that OpenChamber's classic UI stores on this origin.
 * Paths are resolved through the gateway; no credentials or store internals leave
 * the browser.
 */
function readOpenChamberProjects(): { path: string; label?: string; active?: boolean }[] {
  try {
    const raw = window.localStorage.getItem('projects');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const activeId = window.localStorage.getItem('activeProjectId') || '';
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const record = entry as Record<string, unknown>;
      if (typeof record.path !== 'string' || !record.path.trim()) return [];
      const label = typeof record.label === 'string' && record.label.trim() ? record.label.trim() : undefined;
      return [
        {
          path: record.path.trim(),
          ...(label ? { label } : {}),
          ...(activeId && record.id === activeId ? { active: true } : {}),
        },
      ];
    });
  } catch {
    return [];
  }
}

export interface InstalledGatewayHost {
  dispose: () => void;
}

export function installToucanGatewayHost(): InstalledGatewayHost {
  const runtime: GatewayRuntime = {
    requestJson,
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'web',
    version: typeof __TOUCAN_VERSION__ === 'string' ? __TOUCAN_VERSION__ : '0.0.0',
    configuredProjects: readOpenChamberProjects,
  };
  const host = createGatewayHost({
    runtime,
    eventStream: connectEventStream,
    gatewayVersion: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : undefined,
  });
  window.toucanHost = host;
  const dispose = () => host.dispose();
  window.addEventListener('pagehide', dispose, { once: true });
  return { dispose };
}
