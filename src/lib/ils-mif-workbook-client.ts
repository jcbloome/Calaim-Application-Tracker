import { firebaseAuthHeaders } from '@/lib/admin-fetch';

/** Client helpers for the saved original ILS CS MIF workbook (has the RTF return tab). */
const WORKBOOK_API = '/api/admin/ils-mif/workbook';

export type SavedIlsMifWorkbookMeta = {
  id: string;
  fileName: string;
  uploadedAtIso: string;
  uploadedBy: string;
  mifDateKey: string;
  sizeBytes: number;
  hasRtfTab: boolean;
  rtfSheetName: string;
};

const isExcelFile = (name: string) => /\.(xlsx|xlsm|xls)$/i.test(name);

/**
 * Save an uploaded MIF workbook as the newest copy so it can be pulled on demand later.
 * Best-effort: never throws (a failed save must not block the upload it piggybacks on).
 */
export async function saveIlsMifWorkbookCopy(file: File): Promise<SavedIlsMifWorkbookMeta | null> {
  try {
    if (!isExcelFile(file.name)) return null;
    const res = await fetch(WORKBOOK_API, {
      method: 'POST',
      headers: {
        ...(await firebaseAuthHeaders()),
        'Content-Type': 'application/octet-stream',
        'x-file-name': encodeURIComponent(file.name),
      },
      body: await file.arrayBuffer(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      console.warn('Could not save ILS MIF workbook copy:', data?.error || res.status);
      return null;
    }
    return data.workbook as SavedIlsMifWorkbookMeta;
  } catch (error) {
    console.warn('Could not save ILS MIF workbook copy:', error);
    return null;
  }
}

/** Pull the latest saved workbook (with RTF tab) as a File. Throws with a readable message when none is saved. */
export async function fetchLatestIlsMifWorkbookFile(): Promise<File> {
  const res = await fetch(WORKBOOK_API, { cache: 'no-store', headers: await firebaseAuthHeaders() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || `Could not load the latest ILS MIF workbook (HTTP ${res.status})`);
  }
  const fileName = decodeURIComponent(res.headers.get('X-File-Name') || 'ILS_MIF.xlsx');
  const blob = await res.blob();
  const uploadedAtMs = Date.parse(res.headers.get('X-Uploaded-At') || '');
  return new File([blob], fileName, {
    type: blob.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    // Carries the server-side saved time so callers can tell whether a newer workbook has been saved.
    ...(Number.isFinite(uploadedAtMs) ? { lastModified: uploadedAtMs } : {}),
  });
}

/** Metadata of the latest saved workbook (no download). Returns null when none is saved or on any error. */
export async function fetchLatestIlsMifWorkbookMeta(): Promise<SavedIlsMifWorkbookMeta | null> {
  try {
    const res = await fetch(`${WORKBOOK_API}?meta=1`, { cache: 'no-store', headers: await firebaseAuthHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) return null;
    return data.workbook as SavedIlsMifWorkbookMeta;
  } catch {
    return null;
  }
}
