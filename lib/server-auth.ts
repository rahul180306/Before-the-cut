import firebaseConfig from '@/firebase-applet-config.json';

const AUTH_LOOKUP_TIMEOUT_MS = 10_000;

export class ServerAuthError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ServerAuthError';
    this.status = status;
  }
}

export interface VerifiedShopSession {
  uid: string;
}

interface IdentityToolkitLookupResponse {
  users?: Array<{
    localId?: string;
    emailVerified?: boolean;
    disabled?: boolean;
  }>;
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
  if (!match?.[1]) return null;
  const token = match[1].trim();
  if (token.length < 20 || token.length > 8192) return null;
  return token;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedShopSession> {
  const apiKey = typeof firebaseConfig?.apiKey === 'string' ? firebaseConfig.apiKey.trim() : '';
  if (!apiKey) {
    throw new ServerAuthError(503, 'Firebase authentication is not configured on this server.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AUTH_LOOKUP_TIMEOUT_MS);

  try {
    const response = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      throw new ServerAuthError(401, 'Your shop session could not be verified. Please sign in again.');
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('json')) {
      throw new ServerAuthError(502, 'Authentication service returned an unexpected response. Please try again.');
    }

    const data = (await response.json()) as IdentityToolkitLookupResponse;
    const user = Array.isArray(data?.users) ? data.users[0] : undefined;

    if (!user?.localId || user.disabled === true || user.emailVerified !== true) {
      throw new ServerAuthError(
        401,
        'A verified Google shop account is required to use voice intake.'
      );
    }

    return { uid: user.localId };
  } catch (err) {
    if (err instanceof ServerAuthError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ServerAuthError(504, 'Authentication check timed out. Please try again.');
    }
    throw new ServerAuthError(401, 'Could not verify your shop session right now.');
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyRequestAuth(
  req: Request,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedShopSession> {
  const token = extractBearerToken(req.headers.get('authorization'));
  if (!token) {
    throw new ServerAuthError(401, 'Sign in to your shop workspace to use voice intake.');
  }
  return verifyFirebaseIdToken(token, fetchImpl);
}
