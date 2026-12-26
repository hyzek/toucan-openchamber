import type { HostInfo, ServerStatus } from '../types';

const nativeBridge =
  typeof window !== 'undefined' ? window.toucanHost : undefined;

export const isNativeHost = Boolean(nativeBridge);
export const isGatewayHost = nativeBridge?.surface === 'gateway';
export const hasDesktopWindow = isNativeHost && nativeBridge?.windowControls !== false;

if (typeof document !== 'undefined') {
  document.documentElement.dataset.host = isGatewayHost
    ? 'gateway'
    : isNativeHost
      ? 'native'
      : 'preview';
  document.documentElement.dataset.windowControls = hasDesktopWindow ? 'native' : 'none';
}

function appVersion(): string {
  if (typeof __TOUCAN_VERSION__ === 'string') return __TOUCAN_VERSION__;
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
}

function previewInfo(): HostInfo {
  return {
    name: 'Toucan',
    version: appVersion(),
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'web',
    debug: false,
    native: false,
  };
}

function previewStatus(): ServerStatus {
  return {
    state: 'preview',
    detail:
      'Browser preview is not attached to the host. Launch the desktop app or the OpenChamber gateway to probe the local OpenCode service.',
    url: null,
    version: null,
    pid: null,
    capabilities: null,
    checkedAt: Date.now(),
  };
}

async function callPreview<T>(method: string): Promise<T> {
  switch (method) {
    case 'host.info':
      return previewInfo() as T;
    case 'server.status':
      return previewStatus() as T;
    case 'window.control':
      return { ok: false, preview: true } as T;
    default:
      throw new Error(`Host method "${method}" is not available in browser preview`);
  }
}

/**
 * Typed boundary between the React UI and its host.
 * The Rust desktop host and the OpenChamber gateway fork both implement
 * `window.toucanHost`; plain browser previews fall back to honest preview data.
 */
export const host = {
  native: isNativeHost,
  gateway: isGatewayHost,
  windowControls: hasDesktopWindow,

  call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (nativeBridge) {
      return nativeBridge.call<T>(method, params);
    }
    return callPreview<T>(method);
  },

  on(name: string, callback: (payload: unknown) => void): () => void {
    if (nativeBridge) {
      return nativeBridge.on(name, callback);
    }
    return () => undefined;
  },
};

export function getHostInfo(): Promise<HostInfo> {
  return host.call<HostInfo>('host.info');
}

export function getServerStatus(): Promise<ServerStatus> {
  return host.call<ServerStatus>('server.status');
}

export type WindowAction =
  | 'drag'
  | 'minimize'
  | 'toggle-maximize'
  | 'close'
  | 'resize';

export function controlWindow(
  action: WindowAction,
  extra: Record<string, unknown> = {},
): Promise<{ ok: boolean; maximized?: boolean }> {
  return host.call<{ ok: boolean; maximized?: boolean }>('window.control', {
    action,
    ...extra,
  });
}
