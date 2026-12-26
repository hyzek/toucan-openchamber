/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __TOUCAN_VERSION__: string;

interface ToucanHostBridge {
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  on(name: string, callback: (payload: unknown) => void): () => void;
  /** Where this host bridge lives. Omitted by the original Rust desktop host. */
  surface?: 'desktop' | 'gateway';
  /** Native window controls are only present in the Rust desktop host. */
  windowControls?: boolean;
  dispose?: () => void;
}

interface Window {
  toucanHost?: ToucanHostBridge;
  __toucanReceive?: (message: {
    id: number;
    ok: boolean;
    result?: unknown;
    error?: string;
  }) => void;
  __toucanEmit?: (name: string, payload: unknown) => void;
  ipc?: {
    postMessage: (message: string) => void;
  };
}
