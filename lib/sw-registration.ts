export interface SwRegistrationEnv {
  nodeEnv: string | undefined;
  protocol: string;
  hostname: string;
  hasServiceWorker: boolean;
}

const DEV_PREVIEW_HOST_RE = /^ais-dev-/i;

/**
 * Strictly restricts Service Worker registration to production builds on secure
 * origins and excludes AI Studio development preview hosts (`ais-dev-*`).
 */
export function shouldRegisterServiceWorker(env: SwRegistrationEnv): boolean {
  if (env.nodeEnv !== 'production') return false;
  if (!env.hasServiceWorker) return false;
  const host = (env.hostname || '').trim().toLowerCase();
  if (!host) return false;
  if (DEV_PREVIEW_HOST_RE.test(host)) return false;

  const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  const isHttps = env.protocol === 'https:';
  return isHttps || isLocalhost;
}

export async function unregisterStaleServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((reg) => reg.unregister()));
  } catch {
    // Ignore errors in restricted environments
  }
}

export async function syncServiceWorkerRegistration(): Promise<'registered' | 'unregistered' | 'skipped'> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'skipped';
  }

  const allowed = shouldRegisterServiceWorker({
    nodeEnv: process.env.NODE_ENV,
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    hasServiceWorker: 'serviceWorker' in navigator,
  });

  if (!allowed) {
    // Clean up any leftover SW from prior builds when running in dev or ais-dev-* preview
    await unregisterStaleServiceWorkers();
    return 'unregistered';
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });

    // Proactively check for updated production builds
    void registration.update().catch(() => {});

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          installing.postMessage({ type: 'SKIP_WAITING' });
        }
      });
    });

    return 'registered';
  } catch {
    return 'skipped';
  }
}
