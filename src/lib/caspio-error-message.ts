/**
 * Turns raw Caspio failures (often an HTML "503 Service Temporarily Unavailable" page)
 * into a short message staff can act on. Safe to use on the client or server.
 */
export type FriendlyCaspioError = {
  /** True when Caspio itself is down / throttled (HTTP 5xx or an HTML error page). */
  unavailable: boolean;
  /** HTTP status when it could be detected. */
  status?: number;
  message: string;
};

export function friendlyCaspioError(raw: unknown, fallback = 'Could not reach Caspio.'): FriendlyCaspioError {
  const text = String((raw as any)?.message ?? raw ?? '').trim();
  if (!text) return { unavailable: false, message: fallback };

  const statusMatch = text.match(/Caspio[^()]*\((5\d\d)\)/i) || text.match(/\bHTTP (5\d\d)\b/i);
  const looksLikeHtml = /<\s*html|<\s*title>|<\s*body/i.test(text);
  const status = statusMatch ? Number(statusMatch[1]) : undefined;

  if (status && status >= 500 && status <= 504 && (/caspio/i.test(text) || looksLikeHtml)) {
    return {
      unavailable: true,
      status,
      message: `Caspio is temporarily unavailable (HTTP ${status}). Showing the last cached data — try again in a few minutes. If it keeps failing, check Caspio's status or API usage limits.`,
    };
  }

  if (looksLikeHtml) {
    const stripped = text
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { unavailable: false, message: stripped.slice(0, 200) || fallback };
  }

  return { unavailable: false, message: text };
}
