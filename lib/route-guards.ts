export type RouteKind = 'landing' | 'sign-in' | 'protected';
export type AuthRouteStatus = 'loading' | 'signed-out' | 'signed-in';

export type RouteDecision =
  | { action: 'loading' }
  | { action: 'render' }
  | { action: 'redirect'; to: string };

export function safeWorkspaceNextPath(raw: string | null | undefined): string {
  if (!raw || raw === '/') return '/dashboard';
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/sign-in')) {
    return raw;
  }
  return '/dashboard';
}

/**
 * Single source of truth for route access based on Firebase auth status.
 * Guarantees:
 * - While auth is resolving ('loading'), every route shows a neutral loading screen (no flash).
 * - Signed-in visitors on '/' or '/sign-in' replace-navigate to '/dashboard' (or safe nextPath).
 * - Signed-out visitors on protected routes replace-navigate to '/'.
 * - Signed-in visitors on protected routes stay on their current URL (even if shop setup needs retry).
 */
export function resolveRouteAccess(
  routeKind: RouteKind,
  status: AuthRouteStatus,
  nextPath = '/dashboard'
): RouteDecision {
  if (status === 'loading') {
    return { action: 'loading' };
  }

  if (routeKind === 'landing') {
    return status === 'signed-in'
      ? { action: 'redirect', to: '/dashboard' }
      : { action: 'render' };
  }

  if (routeKind === 'sign-in') {
    return status === 'signed-in'
      ? { action: 'redirect', to: safeWorkspaceNextPath(nextPath) }
      : { action: 'render' };
  }

  return status === 'signed-out'
    ? { action: 'redirect', to: '/' }
    : { action: 'render' };
}
