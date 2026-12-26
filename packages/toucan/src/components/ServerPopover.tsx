import { RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { formatCheckedAt } from '../lib/format';
import type { ServerStatus } from '../types';

export function serverCopy(status: ServerStatus | null) {
  if (!status) {
    return { label: 'Checking…', meta: '', state: 'loading' };
  }
  if (status.state === 'connected') {
    return {
      label: 'Local',
      meta: status.version ? `v${status.version}` : '',
      state: 'connected',
    };
  }
  if (status.state === 'unavailable') {
    return { label: 'Server offline', meta: '', state: 'unavailable' };
  }
  return { label: 'Preview', meta: '', state: 'preview' };
}

export function ServerPopover({
  status,
  refreshing,
  onRefresh,
  onClose,
  live = false,
}: {
  status: ServerStatus | null;
  refreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
  live?: boolean;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const connected = status?.state === 'connected';
  const unavailable = status?.state === 'unavailable';
  const preview = status?.state === 'preview';
  const gateway = status?.gateway ?? null;

  return (
    <div
      className="server-popover"
      role="dialog"
      aria-label="Local OpenCode server status"
    >
      <div className="server-popover__head">
        <span
          className={`status-dot status-dot--${connected ? 'ok' : unavailable ? 'error' : 'idle'}`}
        />
        <div>
          <div className="server-popover__title">
            {connected
              ? gateway
                ? 'OpenChamber gateway'
                : 'OpenCode server'
              : unavailable
                ? 'Server unavailable'
                : preview
                  ? 'Browser preview'
                  : 'Checking host…'}
          </div>
          <div className="server-popover__sub">
            {connected
              ? gateway
                ? 'OpenCode service ready behind the gateway'
                : 'Local background service'
              : unavailable
                ? gateway
                  ? 'The gateway is running, but OpenCode is not ready'
                  : 'The host could not verify a service'
                : preview
                  ? 'Host bridge not attached'
                  : 'Probing through the host'}
          </div>
        </div>
      </div>

      {preview ? (
        <p className="server-popover__copy">
          You are viewing the UI in a browser. Run the desktop host or the
          OpenChamber fork gateway and the UI will probe the local OpenCode
          service.
        </p>
      ) : unavailable ? (
        <p className="server-popover__copy">
          {status?.detail || 'No registered OpenCode service was reachable.'}
          {!gateway && (
            <>
              {' '}
              Start it with <code className="inline-code">opencode service start</code>.
            </>
          )}
        </p>
      ) : connected && status ? (
        <>
          <dl className="server-facts">
            <div>
              <dt>Endpoint</dt>
              <dd className="mono">{status.url}</dd>
            </div>
            {gateway?.version && (
              <div>
                <dt>Gateway</dt>
                <dd className="mono">OpenChamber {gateway.version}</dd>
              </div>
            )}
            <div>
              <dt>OpenCode</dt>
              <dd className="mono">{status.version ?? 'unknown'}</dd>
            </div>
            <div>
              <dt>Process</dt>
              <dd className="mono">PID {status.pid ?? '—'}</dd>
            </div>
            <div>
              <dt>Auth</dt>
              <dd>{gateway ? 'Handled by the OpenChamber host' : 'Local password, held in Rust'}</dd>
            </div>
            <div>
              <dt>Terminals</dt>
              <dd>
                {status.capabilities?.persistentPty
                  ? 'Persistent PTY'
                  : 'Not advertised'}
              </dd>
            </div>
          </dl>
          <p className="server-popover__hint">
            {live
              ? 'Projects, sessions, streaming, models, MCP and usage are live from OpenCode.'
              : 'Only status is live. Sessions remain demo fixtures.'}
          </p>
        </>
      ) : (
        <p className="server-popover__copy">Probing the local service…</p>
      )}

      <div className="server-popover__foot">
        <span>
          {status ? `Checked ${formatCheckedAt(status.checkedAt)}` : 'Waiting'}
        </span>
        {!preview && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={13} className={refreshing ? 'is-spinning' : ''} />
            Refresh
          </button>
        )}
      </div>
    </div>
  );
}
