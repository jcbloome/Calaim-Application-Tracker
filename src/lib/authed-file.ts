import { firebaseAuthHeaders } from '@/lib/admin-fetch';

/**
 * Same-origin `/api/` routes now require a Firebase ID token. Browser navigations (`<iframe src>`,
 * `window.open`, `<a href download>`, `location.href`) cannot send an Authorization header, so PDF routes
 * are fetched with the token and handed to the browser as a blob URL instead.
 */

export type AuthedFileResult = {
  blob: Blob;
  filename: string;
};

function filenameFromDisposition(header: string | null): string {
  if (!header) return '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || '';
}

export async function fetchAuthedFile(url: string, init?: { signal?: AbortSignal }): Promise<AuthedFileResult> {
  const authHeaders = await firebaseAuthHeaders();
  const response = await fetch(url, { cache: 'no-store', headers: authHeaders, signal: init?.signal });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let message = '';
    try {
      const parsed = JSON.parse(text);
      message = String(parsed?.error || parsed?.message || '').trim();
    } catch {
      message = text.trim().slice(0, 300);
    }
    throw new Error(message || `Request failed (HTTP ${response.status})`);
  }
  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(response.headers.get('content-disposition')),
  };
}

/** Fetches a PDF with the signed-in token and returns an object URL (caller must `URL.revokeObjectURL`). */
export async function fetchAuthedBlobUrl(url: string, init?: { signal?: AbortSignal }): Promise<string> {
  const { blob } = await fetchAuthedFile(url, init);
  return URL.createObjectURL(blob);
}

/** Saves a blob through a temporary link. */
export function saveBlobAs(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

/** Authenticated download; uses the server's filename unless `fallbackName` is given and the server sent none. */
export async function downloadAuthedFile(url: string, fallbackName: string): Promise<void> {
  const { blob, filename } = await fetchAuthedFile(url);
  saveBlobAs(blob, filename || fallbackName);
}
