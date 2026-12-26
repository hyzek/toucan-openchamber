import { createConfiguredWebAPIs, getDesktopRelayRestoreReady } from './runtimeConfig';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';
import { importAtStartup, startApp } from '@openchamber/ui/lib/chunkLoadRecovery';
import { installToucanGatewayHost } from './toucan/install';

// Toucan is the primary UI of this fork. Older OpenChamber builds registered a
// service worker that would keep serving the previous shell from cache, so
// unregister any existing worker before mounting the Charcoal surface.
const unregisterLegacyServiceWorkers = (): void => {
  if (!('serviceWorker' in navigator)) return;
  void navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
    .catch(() => undefined);
};

/**
 * Password, passkey and account sign-in stay on OpenChamber's classic auth
 * gate. When the gateway requires a session, hand off there and return to the
 * Toucan surface immediately after sign-in.
 */
const needsSignIn = async (): Promise<boolean> => {
  try {
    const response = await runtimeFetch('/auth/session', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (response.status === 401 || response.status === 403) return true;
    if (!response.ok) return false;
    const payload = (await response.json().catch(() => null)) as { authenticated?: boolean } | null;
    return payload?.authenticated === false;
  } catch {
    return false;
  }
};

const start = async (): Promise<void> => {
  unregisterLegacyServiceWorkers();
  // Initialise OpenChamber's runtime URL, auth headers, fetch bridge and
  // OpenCode client base URL. The gateway host uses the same runtimeFetch and
  // WebSocket resolver, so sessions, cookies and URL tokens work unchanged.
  createConfiguredWebAPIs();
  await getDesktopRelayRestoreReady();
  if (await needsSignIn()) {
    const next = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.location.replace(`/classic.html?next=${encodeURIComponent(next)}`);
    return;
  }
  installToucanGatewayHost();
  await importAtStartup(() => import('@toucan/ui/main'));
};

startApp(start);
