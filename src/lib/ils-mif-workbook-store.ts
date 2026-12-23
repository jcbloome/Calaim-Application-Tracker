import * as XLSX from 'xlsx';
import { getAdminBucket } from '@/firebase-admin';
import { extractMifGeneratedDateKey } from '@/lib/ils-mif-parse';
import { findRtfSheetName } from '@/lib/ils-mif-rtf-cs';

/**
 * Server-only: keeps the original ILS CS MIF workbook (which has the RTF return tab) so the Monthly
 * MIF → RTF report can pull the latest one on demand instead of requiring a re-upload.
 * Bytes live in the default Storage bucket; metadata lives in Firestore.
 */
export const ILS_MIF_WORKBOOKS_COLLECTION = 'ils_mif_workbooks';
const STORAGE_PREFIX = 'ils-mif-workbooks';
export const ILS_MIF_WORKBOOK_MAX_BYTES = 25 * 1024 * 1024;

export type IlsMifWorkbookMeta = {
  id: string;
  fileName: string;
  storagePath: string;
  uploadedAtIso: string;
  uploadedBy: string;
  mifDateKey: string;
  sizeBytes: number;
  hasRtfTab: boolean;
  rtfSheetName: string;
};

const safeName = (value: string) =>
  String(value || 'mif.xlsx')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .slice(0, 160) || 'mif.xlsx';

/** Sheet names only (cheap) → whether the workbook has an RTF return tab. */
export function detectRtfTab(buffer: Buffer): { hasRtfTab: boolean; rtfSheetName: string } {
  try {
    const wb = XLSX.read(buffer, { type: 'buffer', bookSheets: true });
    const rtfSheetName = findRtfSheetName(wb.SheetNames || []);
    return { hasRtfTab: Boolean(rtfSheetName), rtfSheetName };
  } catch {
    return { hasRtfTab: false, rtfSheetName: '' };
  }
}

export async function saveIlsMifWorkbook(params: {
  adminDb: any;
  fileName: string;
  buffer: Buffer;
  uploadedBy: string;
}): Promise<IlsMifWorkbookMeta> {
  const { adminDb, buffer } = params;
  const fileName = String(params.fileName || '').trim() || 'ILS_MIF.xlsx';
  const { hasRtfTab, rtfSheetName } = detectRtfTab(buffer);
  const uploadedAtIso = new Date().toISOString();
  const id = `${Date.now()}_${safeName(fileName)}`.slice(0, 200);
  const storagePath = `${STORAGE_PREFIX}/${id}`;

  await getAdminBucket().file(storagePath).save(buffer, {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    resumable: false,
  });

  const meta: IlsMifWorkbookMeta = {
    id,
    fileName,
    storagePath,
    uploadedAtIso,
    uploadedBy: params.uploadedBy,
    mifDateKey: extractMifGeneratedDateKey(fileName) || '',
    sizeBytes: buffer.byteLength,
    hasRtfTab,
    rtfSheetName,
  };
  await adminDb.collection(ILS_MIF_WORKBOOKS_COLLECTION).doc(id).set(meta);
  return meta;
}

/** Newest workbook that has an RTF tab (by MIF generated date, then upload time). */
export async function getLatestIlsMifWorkbookMeta(adminDb: any): Promise<IlsMifWorkbookMeta | null> {
  const snap = await adminDb
    .collection(ILS_MIF_WORKBOOKS_COLLECTION)
    .orderBy('uploadedAtIso', 'desc')
    .limit(60)
    .get();
  const items = snap.docs
    .map((d: any) => d.data() as IlsMifWorkbookMeta)
    .filter((m: IlsMifWorkbookMeta) => m?.hasRtfTab && m?.storagePath);
  if (!items.length) return null;
  items.sort((a: IlsMifWorkbookMeta, b: IlsMifWorkbookMeta) => {
    const byDate = String(b.mifDateKey || '').localeCompare(String(a.mifDateKey || ''));
    if (byDate) return byDate;
    return String(b.uploadedAtIso || '').localeCompare(String(a.uploadedAtIso || ''));
  });
  return items[0];
}

export async function readIlsMifWorkbookBytes(meta: IlsMifWorkbookMeta): Promise<Buffer> {
  const [bytes] = await getAdminBucket().file(meta.storagePath).download();
  return bytes;
}
