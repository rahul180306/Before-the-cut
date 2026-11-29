import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

interface SwMessageEvent {
  data?: { type?: string };
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  skipWaiting: () => Promise<void>;
  addEventListener: (type: 'message', listener: (event: SwMessageEvent) => void) => void;
}

const sw = self as unknown as SwGlobalScope;
const OFFLINE_DASHBOARD_SHELL_URL = '/offline-dashboard';

// Activate updated production builds cleanly
sw.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});

void sw.skipWaiting();
clientsClaim();

// Remove stale caches from previous production builds automatically
cleanupOutdatedCaches();

// Precache ONLY the allowlisted revisioned static assets + /offline-dashboard shell
// injected at production build time by workbox-build injectManifest.
precacheAndRoute((self as unknown as SwGlobalScope).__WB_MANIFEST);

/**
 * Navigation-only offline fallback strictly scoped to `/dashboard` document navigations.
 * Never intercepts or caches RSC flight requests, `/api/*`, Firestore, Firebase Auth,
 * authenticated HTML responses, audio uploads, or Ask Luna responses.
 */
const dashboardNavigationRoute = new NavigationRoute(
  async ({ request }) => {
    const isRscRequest =
      request.headers.has('RSC') ||
      request.headers.has('Next-Router-State-Tree') ||
      request.headers.has('Next-Router-Prefetch');

    if (isRscRequest) {
      return fetch(request);
    }

    try {
      // Network-only for live authenticated HTML (never written into Cache Storage)
      return await fetch(request);
    } catch {
      const cachedShell = await matchPrecache(OFFLINE_DASHBOARD_SHELL_URL);
      if (cachedShell) {
        return cachedShell;
      }
      return new Response(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — Before the Cut</title></head><body style="font-family:system-ui,sans-serif;background:#FBF8E9;color:#1E1C1A;padding:2rem;"><h1>You are offline</h1><p>Reconnect to open your live Before the Cut dashboard.</p></body></html>',
        {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }
      );
    }
  },
  {
    allowlist: [/^\/dashboard\/?$/],
    denylist: [/^\/api\//, /^\/_next\//],
  }
);

registerRoute(dashboardNavigationRoute);
