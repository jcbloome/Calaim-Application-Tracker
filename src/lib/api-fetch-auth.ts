import { firebaseAuthHeaders } from '@/lib/admin-fetch';

const INSTALLED = Symbol.for('calaim.apiFetchAuth');

/** Same-origin `/api/` URL, or null for anything else (external hosts never get the token). */
function sameOriginApiUrl(input: RequestInfo | URL): URL | null {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin !== window.location.origin) return null;
    return url.pathname.startsWith('/api/') ? url : null;
  } catch {
    return null;
  }
}

/**
 * Attaches the signed-in user's Firebase ID token to same-origin `/api/` requests that
 * don't already send an Authorization header, so API routes can require sign-in without
 * every call site building headers. No-op when nobody is signed in.
 */
export function installApiFetchAuth(): void {
  if (typeof window === 'undefined') return;
  const w = window as typeof window & { [INSTALLED]?: boolean };
  if (w[INSTALLED]) return;
  w[INSTALLED] = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!sameOriginApiUrl(input)) return originalFetch(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.has('authorization')) return originalFetch(input, init);

    let authHeaders: Record<string, string> = {};
    try {
      authHeaders = await firebaseAuthHeaders();
    } catch {
      // Token refresh failures fall through; the route answers 401 as usual.
    }
    if (!authHeaders.Authorization) return originalFetch(input, init);

    headers.set('Authorization', authHeaders.Authorization);
    if (input instanceof Request && !init) return originalFetch(new Request(input, { headers }));
    return originalFetch(input, { ...init, headers });
  };
}
