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
 * Single source of truth for route access based on Firebase auth status and an
 * optional isolated local guest demo session.
 * Guarantees:
 * - Real Firebase 'signed-in' status always takes precedence over guest mode.
 * - An active local guest session immediately allows protected routes (even if
 *   Firebase auth is still loading or unavailable) and redirects '/sign-in' to nextPath.
 * - While auth is resolving ('loading') with no active guest session, every route
 *   shows a neutral loading screen (no flash).
 * - Signed-out visitors without a guest session on protected routes replace-navigate to '/'.
 * - Signed-in visitors on '/' or '/sign-in' replace-navigate to '/dashboard' (or safe nextPath).
 */
export function resolveRouteAccess(
  routeKind: RouteKind,
  status: AuthRouteStatus,
  nextPath = '/dashboard',
  isGuest = false
): RouteDecision {
  if (status === 'signed-in') {
    if (routeKind === 'landing') {
      return { action: 'redirect', to: '/dashboard' };
    }
    if (routeKind === 'sign-in') {
      return { action: 'redirect', to: safeWorkspaceNextPath(nextPath) };
    }
    return { action: 'render' };
  }

  if (isGuest) {
    if (routeKind === 'sign-in') {
      return { action: 'redirect', to: safeWorkspaceNextPath(nextPath) };
    }
    return { action: 'render' };
  }

  if (status === 'loading') {
    return { action: 'loading' };
  }

  if (routeKind === 'landing' || routeKind === 'sign-in') {
    return { action: 'render' };
  }

  return { action: 'redirect', to: '/' };
}
