import { adminDb } from '@/firebase-admin';
import {
  hitsFromAdminDocs,
  mrnQueryValues,
  type ApplicationDuplicateHit,
} from '@/lib/application-duplicate-check';
import { identityTokenLookupKeys } from '@/lib/member-identity';

type AdminDoc = {
  id: string;
  ref: { path: string };
  data: () => Record<string, unknown>;
};

function toAdminDoc(docSnap: { id: string; ref: { path: string }; data: () => Record<string, unknown> }): AdminDoc {
  return {
    id: docSnap.id,
    ref: { path: docSnap.ref.path },
    data: () => docSnap.data() as Record<string, unknown>,
  };
}

function mrnKeysFromData(data: Record<string, unknown>): Set<string> {
  const keys = new Set<string>();
  for (const field of ['memberMrn', 'confirmMemberMrn', 'Member_MRN']) {
    identityTokenLookupKeys(data[field]).forEach((key) => keys.add(key));
    const raw = String(data[field] || '').trim();
    if (raw) keys.add(raw);
  }
  return keys;
}

function docMatchesMrn(data: Record<string, unknown>, values: string[]): boolean {
  const keys = mrnKeysFromData(data);
  return values.some((value) => keys.has(value) || keys.has(value.toLowerCase()) || keys.has(value.toUpperCase()));
}

async function queryExact(
  collectionRef: { where: (field: string, op: '==', value: string) => { limit: (n: number) => { get: () => Promise<{ docs: Array<{ id: string; ref: { path: string }; data: () => Record<string, unknown> }> }> } } },
  field: string,
  values: string[]
): Promise<AdminDoc[]> {
  const out: AdminDoc[] = [];
  for (const value of values.slice(0, 8)) {
    const snap = await collectionRef.where(field, '==', value).limit(25).get();
    snap.docs.forEach((docSnap) => out.push(toAdminDoc(docSnap)));
  }
  return out;
}

async function scanCollectionGroupForMrn(values: string[]): Promise<AdminDoc[]> {
  const snap = await adminDb.collectionGroup('applications').get();
  return snap.docs.filter((docSnap) => docMatchesMrn(docSnap.data() as Record<string, unknown>, values)).map(toAdminDoc);
}

/**
 * Finds applications with this MRN in both the admin collection and user copies.
 * User-started applications often live only under users/{uid}/applications, and the
 * collection-group MRN index is currently missing, so a scan fallback is required.
 */
export async function lookupApplicationDuplicateHits(memberMrn: unknown): Promise<ApplicationDuplicateHit[]> {
  const values = mrnQueryValues(memberMrn);
  if (values.length === 0) return [];

  const root = adminDb.collection('applications');
  const group = adminDb.collectionGroup('applications');
  const [rootMrn, rootConfirm] = await Promise.all([
    queryExact(root, 'memberMrn', values),
    queryExact(root, 'confirmMemberMrn', values),
  ]);

  let groupDocs: AdminDoc[] = [];
  try {
    const [groupMrn, groupConfirm] = await Promise.all([
      queryExact(group, 'memberMrn', values),
      queryExact(group, 'confirmMemberMrn', values),
    ]);
    groupDocs = [...groupMrn, ...groupConfirm];
  } catch (error) {
    console.warn('[application-duplicate-lookup] collection group MRN query failed; scanning applications.', error);
    groupDocs = await scanCollectionGroupForMrn(values);
  }

  return hitsFromAdminDocs([...rootMrn, ...rootConfirm, ...groupDocs]);
}

export async function loadApplicationRecord(
  hit: ApplicationDuplicateHit
): Promise<Record<string, unknown> | null> {
  const path = String(hit.path || '').trim();
  if (path) {
    const snap = await adminDb.doc(path).get();
    if (snap.exists) return (snap.data() || {}) as Record<string, unknown>;
  }
  const root = await adminDb.doc(`applications/${hit.applicationId}`).get();
  if (root.exists) return (root.data() || {}) as Record<string, unknown>;
  return null;
}
