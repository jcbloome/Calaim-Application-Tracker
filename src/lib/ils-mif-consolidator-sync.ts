import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { identityTokenLookupKeys } from '@/lib/member-identity';
import {
  buildIlsMifDedupeKey,
  ilsMifMonthKeyFromIso,
  mergeIlsMifMonthlyAssigneeCounts,
  mergeIlsMifMonthlyCounts,
  parseIlsMifMonthlyAssigneeCounts,
  parseIlsMifMonthlyCounts,
  ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
  ILS_MIF_CREATE_APP_EXCLUDED_COLLECTION,
  ILS_MIF_DECLINED_COLLECTION,
  ILS_MIF_MASTER_COLLECTION,
  ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
  ILS_MIF_SKELETON_CREATES_COLLECTION,
} from '@/lib/ils-mif-parse';
import { invalidateIlsMifMasterCache } from '@/lib/ils-mif-master-cache';
import { addIlsMifAuditDoc } from '@/lib/log-change-event';

export function sanitizeIlsMifDocId(key: string): string {
  return String(key || '')
    .replace(/[\/#?[\]]/g, '_')
    .slice(0, 700);
}

export type IlsMifMemberIdentityInput = {
  memberFirstName?: string;
  memberLastName?: string;
  memberMrn?: string;
  memberMediCalNum?: string;
  memberDob?: string;
  clientId2?: string;
};

export function resolveIlsMifDedupeKey(
  identity: IlsMifMemberIdentityInput,
  preferredKey?: string
): string {
  const preferred = sanitizeIlsMifDocId(String(preferredKey || '').trim());
  if (preferred) return preferred;
  return sanitizeIlsMifDocId(
    buildIlsMifDedupeKey({
      memberFirstName: String(identity.memberFirstName || '').trim(),
      memberLastName: String(identity.memberLastName || '').trim(),
      memberMrn: String(identity.memberMrn || '').trim(),
      memberMediCalNum: String(identity.memberMediCalNum || '').trim(),
      memberDob: String(identity.memberDob || '').trim(),
      clientId2: String(identity.clientId2 || '').trim(),
    })
  );
}

/**
 * After a successful Caspio push, mark the member as already in Caspio on the
 * consolidator master list + optional run snapshot so they leave the "New / not in Caspio" lists.
 */
export async function markIlsMifMemberPushedToCaspio(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    consolidatorRunId?: string;
    ilsMifDedupeKey?: string;
    applicationId?: string;
    actor?: string;
  }
): Promise<{ dedupeKey: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  if (!dedupeKey) return { dedupeKey: '' };

  const patch: Record<string, unknown> = {
    ...identity,
    dedupeKey,
    caspioExists: true,
    caspioCalAIMStatus: 'Authorized',
    mergeStatus: 'already_in_caspio',
    statusNote: 'Pushed to Caspio from application',
    caspioMatchedClientId2: identity.clientId2 || '',
    pushedToCaspioAtIso: new Date().toISOString(),
    pushedToCaspioApplicationId: String(params.applicationId || '').trim(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey), patch, { merge: true });
  invalidateIlsMifMasterCache();

  const runId = String(params.consolidatorRunId || '').trim();
  if (runId) {
    await setDoc(
      doc(
        firestore,
        ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
        runId,
        ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
        dedupeKey
      ),
      { ...patch, runId },
      { merge: true }
    );
  }

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'caspio_push_cleared_from_new',
      summary: `Marked ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } as in Caspio after push (removed from New / non-Caspio list)`,
      atIso: new Date().toISOString(),
      atServer: serverTimestamp(),
      actor: String(params.actor || '').trim(),
      applicationId: String(params.applicationId || '').trim(),
      runId,
      dedupeKey,
      memberMrn: identity.memberMrn,
      clientId2: identity.clientId2,
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey };
}

/**
 * Saved run/master Caspio flags can stay "in Caspio" after a live recheck no longer
 * finds the member. Clear that stale flag so Create App and the consolidator agree.
 */
export async function clearIlsMifMemberStaleCaspioFlag(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    consolidatorRunId?: string;
    ilsMifDedupeKey?: string;
  }
): Promise<{ dedupeKey: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  if (!dedupeKey) return { dedupeKey: '' };

  const patch: Record<string, unknown> = {
    caspioExists: false,
    mergeStatus: 'unique',
    caspioMatchedClientId2: '',
    caspioMatchedBy: '',
    caspioMatchLabel: '',
    statusNote: 'Live Caspio check found no Kaiser match',
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey), patch, { merge: true });
  invalidateIlsMifMasterCache();

  const runId = String(params.consolidatorRunId || '').trim();
  if (runId) {
    await setDoc(
      doc(
        firestore,
        ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
        runId,
        ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
        dedupeKey
      ),
      patch,
      { merge: true }
    );
  }

  return { dedupeKey };
}

/**
 * After a successful MIF Pending → Authorized Caspio push, mark the member as
 * Authorized on the consolidator master list and clear status-update flags.
 */
export async function markIlsMifMemberAuthorizedFromMifPush(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    consolidatorRunId?: string;
    ilsMifDedupeKey?: string;
    actor?: string;
    authorizationNumberT2038?: string;
    authorizationStartT2038?: string;
    authorizationEndT2038?: string;
    caspioMatchedClientId2?: string;
    caspioPkId?: string;
  }
): Promise<{ dedupeKey: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || params.caspioMatchedClientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  if (!dedupeKey) return { dedupeKey: '' };

  const atIso = new Date().toISOString();
  const authNumber = String(params.authorizationNumberT2038 || '').trim();
  const authStart = String(params.authorizationStartT2038 || '').trim();
  const authEnd = String(params.authorizationEndT2038 || '').trim();
  const patch: Record<string, unknown> = {
    ...identity,
    dedupeKey,
    caspioExists: true,
    caspioCalAIMStatus: 'Authorized',
    caspioMatchedClientId2: String(params.caspioMatchedClientId2 || identity.clientId2 || '').trim(),
    needsAuthorizedUpdate: false,
    mergeStatus: 'already_in_caspio',
    statusNote: authNumber
      ? `Authorized in Caspio from MIF T2038 push · Auth ${authNumber}`
      : 'Authorized in Caspio from MIF push',
    authorizedFromMifAtIso: atIso,
    authorizedFromMifCaspioPkId: String(params.caspioPkId || '').trim() || null,
    updatedAt: serverTimestamp(),
  };
  if (authNumber) patch.authorizationNumberT2038 = authNumber;
  if (authStart) patch.authorizationStartT2038 = authStart;
  if (authEnd) patch.authorizationEndT2038 = authEnd;

  await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey), patch, { merge: true });
  invalidateIlsMifMasterCache();

  const runId = String(params.consolidatorRunId || '').trim();
  if (runId) {
    await setDoc(
      doc(
        firestore,
        ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
        runId,
        ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
        dedupeKey
      ),
      { ...patch, runId },
      { merge: true }
    );
  }

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'mif_pending_to_authorized_push',
      summary: `Authorized ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } in Caspio from MIF T2038 data${authNumber ? ` · Auth ${authNumber}` : ''}`,
      atIso,
      atServer: serverTimestamp(),
      actor: String(params.actor || '').trim(),
      runId,
      dedupeKey,
      memberMrn: identity.memberMrn,
      clientId2: identity.clientId2,
      authorizationNumberT2038: authNumber,
      authorizationStartT2038: authStart,
      authorizationEndT2038: authEnd,
      caspioPkId: String(params.caspioPkId || '').trim() || null,
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey };
}

/**
 * After pushing Kaiser_Status T2038 Requested → Received, doc collection,
 * clear the consolidator status-update flag for that member.
 */
export async function markIlsMifMemberT2038ReceivedFromMifPush(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    consolidatorRunId?: string;
    ilsMifDedupeKey?: string;
    actor?: string;
    previousKaiserStatus?: string;
    kaiserStatus?: string;
    caspioMatchedClientId2?: string;
    caspioPkId?: string;
  }
): Promise<{ dedupeKey: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || params.caspioMatchedClientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  if (!dedupeKey) return { dedupeKey: '' };

  const atIso = new Date().toISOString();
  const kaiserStatus = String(params.kaiserStatus || 'T2038 received, doc collection').trim();
  const previousKaiserStatus = String(params.previousKaiserStatus || '').trim();
  const patch: Record<string, unknown> = {
    ...identity,
    dedupeKey,
    caspioExists: true,
    caspioKaiserStatus: kaiserStatus,
    caspioMatchedClientId2: String(params.caspioMatchedClientId2 || identity.clientId2 || '').trim(),
    needsT2038ReceivedUpdate: false,
    statusNote: previousKaiserStatus
      ? `Kaiser_Status updated in Caspio: ${previousKaiserStatus} → ${kaiserStatus}`
      : `Kaiser_Status set to ${kaiserStatus} in Caspio from MIF consolidator`,
    t2038ReceivedFromMifAtIso: atIso,
    t2038ReceivedFromMifCaspioPkId: String(params.caspioPkId || '').trim() || null,
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey), patch, { merge: true });
  invalidateIlsMifMasterCache();

  const runId = String(params.consolidatorRunId || '').trim();
  if (runId) {
    await setDoc(
      doc(
        firestore,
        ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
        runId,
        ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
        dedupeKey
      ),
      { ...patch, runId },
      { merge: true }
    );
  }

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'mif_t2038_requested_to_received_push',
      summary: `Updated Kaiser_Status for ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } to ${kaiserStatus}${previousKaiserStatus ? ` (was ${previousKaiserStatus})` : ''}`,
      atIso,
      atServer: serverTimestamp(),
      actor: String(params.actor || '').trim(),
      runId,
      dedupeKey,
      memberMrn: identity.memberMrn,
      clientId2: identity.clientId2,
      previousKaiserStatus,
      kaiserStatus,
      caspioPkId: String(params.caspioPkId || '').trim() || null,
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey };
}

/**
 * After skeleton application create, mark the consolidator member so Create App
 * "Load new members" no longer includes them. Also tracks monthly skeleton counts
 * and assignee breakdown on consolidator _meta + skeleton create log.
 */
export async function markIlsMifMemberSkeletonCreated(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    consolidatorRunId?: string;
    ilsMifDedupeKey?: string;
    applicationId?: string;
    actor?: string;
    assignedStaffId?: string;
    assignedStaffName?: string;
  }
): Promise<{ dedupeKey: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  if (!dedupeKey) return { dedupeKey: '' };

  const applicationId = String(params.applicationId || '').trim();
  const assignedStaffId = String(params.assignedStaffId || '').trim();
  const assignedStaffName =
    String(params.assignedStaffName || '').trim() || (assignedStaffId ? 'Assigned staff' : 'Unassigned');
  const createdAtIso = new Date().toISOString();
  const monthKey = ilsMifMonthKeyFromIso(createdAtIso);

  // Avoid double-counting if this member already has a skeleton on the master.
  let alreadyCounted = false;
  try {
    const existingMaster = await getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey));
    if (existingMaster.exists() && String(existingMaster.data()?.skeletonApplicationId || '').trim()) {
      alreadyCounted = true;
    }
  } catch {
    // continue; still mark the member
  }

  const patch: Record<string, unknown> = {
    ...identity,
    dedupeKey,
    skeletonApplicationId: applicationId,
    skeletonCreatedAtIso: createdAtIso,
    skeletonCreatedMonthKey: monthKey,
    skeletonAssignedStaffId: assignedStaffId,
    skeletonAssignedStaffName: assignedStaffName,
    statusNote: applicationId
      ? `Skeleton created: ${applicationId}${assignedStaffName ? ` · ${assignedStaffName}` : ''}`
      : 'Skeleton created',
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey), patch, { merge: true });
  invalidateIlsMifMasterCache();

  const runId = String(params.consolidatorRunId || '').trim();
  if (runId) {
    await setDoc(
      doc(
        firestore,
        ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
        runId,
        ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
        dedupeKey
      ),
      { ...patch, runId },
      { merge: true }
    );
  }

  try {
    await addDoc(collection(firestore, ILS_MIF_SKELETON_CREATES_COLLECTION), {
      applicationId,
      dedupeKey,
      runId,
      memberFirstName: identity.memberFirstName,
      memberLastName: identity.memberLastName,
      memberMrn: identity.memberMrn,
      assignedStaffId,
      assignedStaffName,
      createdAtIso,
      monthKey,
      actor: String(params.actor || '').trim(),
      createdAtServer: serverTimestamp(),
    });
  } catch {
    // log is best-effort
  }

  if (!alreadyCounted) {
    try {
      const metaRef = doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta');
      const metaSnap = await getDoc(metaRef);
      const meta = metaSnap.exists() ? metaSnap.data() || {} : {};
      const monthlySkeletonCreates = mergeIlsMifMonthlyCounts(
        parseIlsMifMonthlyCounts(meta.monthlySkeletonCreates),
        { [monthKey]: 1 }
      );
      const monthlySkeletonByAssignee = mergeIlsMifMonthlyAssigneeCounts(
        parseIlsMifMonthlyAssigneeCounts(meta.monthlySkeletonByAssignee),
        monthKey,
        assignedStaffName,
        1
      );
      await setDoc(
        metaRef,
        {
          monthlySkeletonCreates,
          monthlySkeletonByAssignee,
          monthlySkeletonUpdatedAtIso: createdAtIso,
        },
        { merge: true }
      );
    } catch {
      // monthly rollup is best-effort
    }
  }

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'skeleton_create_cleared_from_new',
      summary: `Marked ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } skeleton-created (removed from Create App new-member list)${
        assignedStaffName && assignedStaffName !== 'Unassigned' ? ` · assigned ${assignedStaffName}` : ''
      }`,
      atIso: createdAtIso,
      atServer: serverTimestamp(),
      actor: String(params.actor || '').trim(),
      applicationId,
      runId,
      dedupeKey,
      memberMrn: identity.memberMrn,
      assignedStaffId,
      assignedStaffName,
      monthKey,
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey };
}

export type ExistingApplicationMatch = {
  applicationId: string;
  memberFirstName: string;
  memberLastName: string;
  memberMrn: string;
  memberMediCalNum: string;
  status: string;
  matchedBy: 'mrn' | 'medi_cal';
};

/** Same soft-delete rules as the Applications list — deleted apps must not block skeleton create. */
export function isInactiveApplicationForDuplicateCheck(data: Record<string, unknown> | null | undefined) {
  if (!data || typeof data !== 'object') return true;
  const status = String((data as any)?.status || '')
    .trim()
    .toLowerCase();
  if (status === 'deleted' || status === 'cancelled' || status === 'canceled') return true;
  if (Boolean((data as any)?.isDeleted)) return true;
  if (String((data as any)?.deletedAt || '').trim()) return true;
  return false;
}

export function formatExistingApplicationMatchLabel(match: ExistingApplicationMatch): string {
  const name = [match.memberFirstName, match.memberLastName].filter(Boolean).join(' ').trim();
  const id = String(match.applicationId || '').trim();
  const by = match.matchedBy === 'medi_cal' ? 'Medi-Cal/CIN' : 'MRN';
  if (name) return `${name} · ${id} (by ${by})`;
  return `${id} (by ${by})`;
}

const normalizePersonNameToken = (value: unknown) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/**
 * True when both sides have enough name data to conclude they are different people
 * (e.g. Kenyatta White vs Penny Tatoowi sharing a bad/parsed MRN).
 */
export function applicationNamesClearlyDifferent(
  incoming: { memberFirstName?: string; memberLastName?: string },
  existing: { memberFirstName?: string; memberLastName?: string }
): boolean {
  const inFirst = normalizePersonNameToken(incoming.memberFirstName);
  const inLast = normalizePersonNameToken(incoming.memberLastName);
  const exFirst = normalizePersonNameToken(existing.memberFirstName);
  const exLast = normalizePersonNameToken(existing.memberLastName);
  if (!inLast || !exLast) return false;
  if (inLast !== exLast) return true;
  if (inFirst && exFirst && inFirst !== exFirst && !inFirst.startsWith(exFirst) && !exFirst.startsWith(inFirst)) {
    return true;
  }
  return false;
}

/** Split MRN/CIN hits into same-person blocks vs differently named collisions. */
export function partitionExistingApplicationMatches(
  matches: ExistingApplicationMatch[],
  incoming: { memberFirstName?: string; memberLastName?: string }
): {
  samePersonMatches: ExistingApplicationMatch[];
  differentNameMatches: ExistingApplicationMatch[];
} {
  const samePersonMatches: ExistingApplicationMatch[] = [];
  const differentNameMatches: ExistingApplicationMatch[] = [];
  for (const match of matches) {
    if (applicationNamesClearlyDifferent(incoming, match)) {
      differentNameMatches.push(match);
    } else {
      samePersonMatches.push(match);
    }
  }
  return { samePersonMatches, differentNameMatches };
}

const uniqueNonEmpty = (values: Array<string | undefined>) =>
  Array.from(new Set(values.map((value) => String(value || '').trim()).filter(Boolean)));

const firestoreIdentityQueryValues = (raw: unknown): string[] => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  const alnum = trimmed.replace(/[^a-zA-Z0-9]/g, '');
  const stripped = alnum.replace(/^0+/, '') || alnum;
  const padded12 = /^\d+$/.test(stripped) && stripped.length < 12 ? stripped.padStart(12, '0') : '';
  return uniqueNonEmpty([
    trimmed,
    alnum,
    stripped,
    padded12,
    trimmed.toUpperCase(),
    trimmed.toLowerCase(),
    alnum.toUpperCase(),
    alnum.toLowerCase(),
  ]);
};

export type ExistingApplicationIdentityIndex = {
  byKey: Map<string, ExistingApplicationMatch>;
};

export async function loadExistingApplicationIdentityIndex(
  firestore: Firestore
): Promise<ExistingApplicationIdentityIndex> {
  const byKey = new Map<string, ExistingApplicationMatch>();
  const snap = await getDocs(collection(firestore, 'applications'));
  snap.forEach((docSnap) => {
    const data = docSnap.data() as any;
    if (isInactiveApplicationForDuplicateCheck(data)) return;
    const status = String(data?.status || '').trim();
    const match: ExistingApplicationMatch = {
      applicationId: docSnap.id,
      memberFirstName: String(data?.memberFirstName || '').trim(),
      memberLastName: String(data?.memberLastName || '').trim(),
      memberMrn: String(data?.memberMrn || data?.confirmMemberMrn || data?.Member_MRN || '').trim(),
      memberMediCalNum: String(
        data?.memberMediCalNum || data?.confirmMemberMediCalNum || ''
      ).trim(),
      status,
      matchedBy: 'mrn',
    };
    const add = (key: string, matchedBy: 'mrn' | 'medi_cal') => {
      if (!key || byKey.has(key)) return;
      byKey.set(key, { ...match, matchedBy });
    };
    identityTokenLookupKeys(data?.memberMrn).forEach((key) => add(`mrn:${key}`, 'mrn'));
    identityTokenLookupKeys(data?.confirmMemberMrn).forEach((key) => add(`mrn:${key}`, 'mrn'));
    identityTokenLookupKeys(data?.Member_MRN).forEach((key) => add(`mrn:${key}`, 'mrn'));
    identityTokenLookupKeys(data?.memberMediCalNum).forEach((key) => add(`cin:${key}`, 'medi_cal'));
    identityTokenLookupKeys(data?.confirmMemberMediCalNum).forEach((key) => add(`cin:${key}`, 'medi_cal'));
  });
  return { byKey };
}

export function matchIdentityToExistingApplications(
  index: ExistingApplicationIdentityIndex,
  identity: {
    memberFirstName?: string;
    memberLastName?: string;
    memberMrn?: string;
    memberMediCalNum?: string;
  }
): ExistingApplicationMatch[] {
  const byId = new Map<string, ExistingApplicationMatch>();
  const consider = (key: string) => {
    const hit = index.byKey.get(key);
    if (hit) byId.set(hit.applicationId, hit);
  };
  identityTokenLookupKeys(identity.memberMrn).forEach((key) => consider(`mrn:${key}`));
  identityTokenLookupKeys(identity.memberMediCalNum).forEach((key) => consider(`cin:${key}`));
  return Array.from(byId.values());
}

/**
 * Find existing Firestore applications for the same MRN and/or Medi-Cal/CIN.
 * Used to block duplicate skeleton creates.
 */
export async function findExistingApplicationsForMember(
  firestore: Firestore,
  params: {
    memberMrn?: string;
    memberMediCalNum?: string;
    excludeApplicationId?: string;
  }
): Promise<ExistingApplicationMatch[]> {
  const mrn = String(params.memberMrn || '').trim();
  const mediCal = String(params.memberMediCalNum || '').trim();
  const excludeId = String(params.excludeApplicationId || '').trim();
  if (!mrn && !mediCal) return [];

  const byId = new Map<string, ExistingApplicationMatch>();

  const ingest = (docSnap: { id: string; data: () => any }, matchedBy: 'mrn' | 'medi_cal') => {
    if (excludeId && docSnap.id === excludeId) return;
    const data = docSnap.data() as any;
    if (isInactiveApplicationForDuplicateCheck(data)) return;
    const status = String(data?.status || '').trim();
    byId.set(docSnap.id, {
      applicationId: docSnap.id,
      memberFirstName: String(data?.memberFirstName || data?.confirmMemberFirstName || '').trim(),
      memberLastName: String(data?.memberLastName || data?.confirmMemberLastName || '').trim(),
      memberMrn: String(data?.memberMrn || data?.confirmMemberMrn || '').trim(),
      memberMediCalNum: String(data?.memberMediCalNum || data?.confirmMemberMediCalNum || '').trim(),
      status,
      matchedBy,
    });
  };

  const queryField = async (field: string, values: string[], matchedBy: 'mrn' | 'medi_cal') => {
    for (const value of values) {
      const snap = await getDocs(query(collection(firestore, 'applications'), where(field, '==', value)));
      snap.docs.forEach((d) => ingest(d, matchedBy));
    }
  };

  if (mrn) {
    const mrnValues = firestoreIdentityQueryValues(mrn);
    await queryField('memberMrn', mrnValues, 'mrn');
    await queryField('confirmMemberMrn', mrnValues, 'mrn');
  }
  if (mediCal) {
    const cinValues = firestoreIdentityQueryValues(mediCal);
    await queryField('memberMediCalNum', cinValues, 'medi_cal');
    await queryField('confirmMemberMediCalNum', cinValues, 'medi_cal');
  }

  try {
    const groupSnap = await getDocs(collectionGroup(firestore, 'applications'));
    const mrnKeys = new Set(mrn ? firestoreIdentityQueryValues(mrn) : []);
    const cinKeys = new Set(mediCal ? firestoreIdentityQueryValues(mediCal) : []);
    groupSnap.docs.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const mrnHit = [...mrnKeys].some((value) =>
        firestoreIdentityQueryValues(data.memberMrn).includes(value) ||
        firestoreIdentityQueryValues(data.confirmMemberMrn).includes(value)
      );
      const cinHit = [...cinKeys].some((value) =>
        firestoreIdentityQueryValues(data.memberMediCalNum).includes(value) ||
        firestoreIdentityQueryValues(data.confirmMemberMediCalNum).includes(value)
      );
      if (mrnHit) ingest(docSnap, 'mrn');
      else if (cinHit) ingest(docSnap, 'medi_cal');
    });
  } catch (groupError) {
    console.warn('User-application duplicate scan skipped:', groupError);
  }

  return Array.from(byId.values());
}

/**
 * Hide a member from Create Application runs only.
 * Does not remove them from the consolidator master list / full consolidated view.
 */
/**
 * After ILS is notified that we deny services (single-auth, Create App, or consolidator),
 * record the member on the Declined list so monthly MIF consolidator runs still show them
 * with Denied service + date (while keeping them out of Create Application).
 */
export async function markIlsMifMemberServiceDeclined(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    ilsMifDedupeKey?: string;
    memberCounty?: string;
    sourceType?: string;
    sourceFileName?: string;
    emailSubject?: string;
    emailBodyText?: string;
    customText?: string;
    declineReason?: string;
    decisionLogId?: string;
    actorEmail?: string;
    actorUid?: string;
    to?: string[];
    cc?: string[];
  }
): Promise<{ dedupeKey: string; declinedAtIso: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  const declinedAtIso = new Date().toISOString();
  if (!dedupeKey) return { dedupeKey: '', declinedAtIso };

  const memberName = `${identity.memberFirstName} ${identity.memberLastName}`.trim();
  const sourceType = String(params.sourceType || '').trim() || 'service_decline';
  const payload = {
    rowId: dedupeKey,
    dedupeKey,
    sourceType,
    sourceFileName: String(params.sourceFileName || '').trim(),
    memberName,
    memberFirstName: identity.memberFirstName,
    memberLastName: identity.memberLastName,
    memberMrn: identity.memberMrn,
    memberMediCalNum: identity.memberMediCalNum,
    memberDob: identity.memberDob,
    memberCounty: String(params.memberCounty || '').trim(),
    clientId2: identity.clientId2,
    caspioMatchedClientId2: identity.clientId2,
    declinedAtIso,
    declinedAtServer: serverTimestamp(),
    emailSubject: String(params.emailSubject || '').trim(),
    emailBodyText: String(params.emailBodyText || '').trim(),
    customText: String(params.customText || '').trim(),
    declineReason: String(params.declineReason || '').trim(),
    decisionLogId: String(params.decisionLogId || '').trim(),
    bulkDecline: false,
    actedByEmail: String(params.actorEmail || '').trim(),
    actedByUid: String(params.actorUid || '').trim(),
    to: Array.isArray(params.to) ? params.to.map(String) : [],
    cc: Array.isArray(params.cc) ? params.cc.map(String) : [],
  };

  await setDoc(doc(firestore, ILS_MIF_DECLINED_COLLECTION, dedupeKey), payload, { merge: true });

  try {
    await setDoc(
      doc(firestore, ILS_MIF_MASTER_COLLECTION, dedupeKey),
      {
        declined: true,
        declinedAtIso,
        declinedSourceType: sourceType,
        lastUpdatedAtIso: declinedAtIso,
        lastUpdatedAtServer: serverTimestamp(),
      },
      { merge: true }
    );
    invalidateIlsMifMasterCache();
  } catch {
    // Master row may not exist yet (e.g. single-auth decline before MIF upload).
  }

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'member_service_declined',
      summary: `Denied services for ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } (${sourceType})`,
      atIso: declinedAtIso,
      atServer: serverTimestamp(),
      actor: String(params.actorEmail || params.actorUid || '').trim(),
      dedupeKey,
      memberMrn: identity.memberMrn,
      sourceType,
      decisionLogId: String(params.decisionLogId || '').trim() || null,
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey, declinedAtIso };
}

/** Candidate Firestore doc ids for a declined-member identity (dedupe key + aliases). */
export function collectIlsMifDeclinedDocIds(
  identity: IlsMifMemberIdentityInput & { id?: string; dedupeKey?: string; ilsMifDedupeKey?: string }
): string[] {
  const ids = new Set<string>();
  const add = (value: unknown) => {
    const raw = String(value || '').trim();
    if (!raw) return;
    ids.add(raw);
    const sanitized = sanitizeIlsMifDocId(raw);
    if (sanitized) ids.add(sanitized);
  };
  add(identity.id);
  add(identity.dedupeKey);
  add(identity.ilsMifDedupeKey);
  add(
    buildIlsMifDedupeKey({
      clientId2: String(identity.clientId2 || '').trim(),
      memberMrn: String(identity.memberMrn || '').trim(),
      memberMediCalNum: String(identity.memberMediCalNum || '').trim(),
      memberFirstName: String(identity.memberFirstName || '').trim(),
      memberLastName: String(identity.memberLastName || '').trim(),
      memberDob: String(identity.memberDob || '').trim(),
    })
  );
  return Array.from(ids);
}

/**
 * Remove a member from the Northern CA / service declined list so Create Application
 * and consolidator "not in Caspio" can use them again. Does not recall any decline email.
 */
export async function undeclineIlsMifMemberService(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    ilsMifDedupeKey?: string;
    declinedDocIds?: string[];
    actorEmail?: string;
    actorUid?: string;
    consolidatorRunId?: string;
  }
): Promise<{ dedupeKey: string; deletedDeclinedDocs: number }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  const candidateIds = new Set<string>([
    ...collectIlsMifDeclinedDocIds({ ...identity, ilsMifDedupeKey: params.ilsMifDedupeKey || dedupeKey }),
    ...(Array.isArray(params.declinedDocIds) ? params.declinedDocIds.map((id) => String(id || '').trim()) : []),
  ]);
  candidateIds.delete('');

  // Also match any declined docs whose stored fields resolve to the same dedupe key / MRN / CIN.
  const declinedSnap = await getDocs(collection(firestore, ILS_MIF_DECLINED_COLLECTION));
  const matchedDocIds = new Set<string>();
  declinedSnap.forEach((docSnap) => {
    const data = (docSnap.data() || {}) as Record<string, unknown>;
    const keyFromFields = resolveIlsMifDedupeKey({
      memberFirstName: String(data.memberFirstName || ''),
      memberLastName: String(data.memberLastName || ''),
      memberMrn: String(data.memberMrn || ''),
      memberMediCalNum: String(data.memberMediCalNum || ''),
      memberDob: String(data.memberDob || ''),
      clientId2: String(data.clientId2 || data.caspioMatchedClientId2 || ''),
    });
    const storedDedupe = String(data.dedupeKey || data.rowId || '').trim();
    const storedMrn = String(data.memberMrn || '').trim().toLowerCase();
    const storedCin = String(data.memberMediCalNum || '').trim().toLowerCase();
    const identityMrn = identity.memberMrn.trim().toLowerCase();
    const identityCin = identity.memberMediCalNum.trim().toLowerCase();
    const idMatch = candidateIds.has(docSnap.id) || (storedDedupe && candidateIds.has(storedDedupe));
    const keyMatch = Boolean(dedupeKey && (keyFromFields === dedupeKey || storedDedupe === dedupeKey));
    const mrnMatch = Boolean(identityMrn && storedMrn && identityMrn === storedMrn);
    const cinMatch = Boolean(identityCin && storedCin && identityCin === storedCin);
    if (idMatch || keyMatch || mrnMatch || cinMatch) {
      matchedDocIds.add(docSnap.id);
      if (storedDedupe) matchedDocIds.add(sanitizeIlsMifDocId(storedDedupe));
      if (keyFromFields) matchedDocIds.add(keyFromFields);
    }
  });
  candidateIds.forEach((id) => matchedDocIds.add(id));
  matchedDocIds.delete('');

  const undeclinedAtIso = new Date().toISOString();
  const undeclinedBy = String(params.actorEmail || params.actorUid || '').trim();
  const clearDeclinedPayload = {
    declined: false,
    undeclinedAtIso,
    undeclinedBy,
    lastUpdatedAtIso: undeclinedAtIso,
    lastUpdatedAtServer: serverTimestamp(),
  };

  let deletedDeclinedDocs = 0;
  for (const id of matchedDocIds) {
    try {
      const declinedRef = doc(firestore, ILS_MIF_DECLINED_COLLECTION, id);
      const declinedDoc = await getDoc(declinedRef);
      if (declinedDoc.exists()) {
        await deleteDoc(declinedRef);
        deletedDeclinedDocs += 1;
      }
    } catch {
      // best-effort per id
    }
    try {
      const masterRef = doc(firestore, ILS_MIF_MASTER_COLLECTION, id);
      const masterDoc = await getDoc(masterRef);
      if (masterDoc.exists()) {
        await setDoc(masterRef, clearDeclinedPayload, { merge: true });
        invalidateIlsMifMasterCache();
      }
    } catch {
      // master may not exist
    }
    const runId = String(params.consolidatorRunId || '').trim();
    if (runId) {
      try {
        const runMemberRef = doc(
          firestore,
          ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
          runId,
          ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
          id
        );
        const runMemberDoc = await getDoc(runMemberRef);
        if (runMemberDoc.exists()) {
          await setDoc(runMemberRef, clearDeclinedPayload, { merge: true });
        }
      } catch {
        // run snapshot optional
      }
    }
  }

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'member_undecline',
      summary: `Undeclined ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } from Create Application (removed from Northern declined list)`,
      atIso: undeclinedAtIso,
      atServer: serverTimestamp(),
      actor: undeclinedBy,
      dedupeKey,
      memberMrn: identity.memberMrn,
      deletedDeclinedDocs,
      source: 'create_application',
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey, deletedDeclinedDocs };
}

export async function excludeIlsMifMemberFromCreateApp(
  firestore: Firestore,
  params: IlsMifMemberIdentityInput & {
    ilsMifDedupeKey?: string;
    reason?: string;
    actor?: string;
    consolidatorRunId?: string;
  }
): Promise<{ dedupeKey: string }> {
  const identity = {
    memberFirstName: String(params.memberFirstName || '').trim(),
    memberLastName: String(params.memberLastName || '').trim(),
    memberMrn: String(params.memberMrn || '').trim(),
    memberMediCalNum: String(params.memberMediCalNum || '').trim(),
    memberDob: String(params.memberDob || '').trim(),
    clientId2: String(params.clientId2 || '').trim(),
  };
  const dedupeKey = resolveIlsMifDedupeKey(identity, params.ilsMifDedupeKey);
  if (!dedupeKey) return { dedupeKey: '' };

  const reason =
    String(params.reason || '').trim() ||
    'Excluded from Create Application (kept on consolidator master list)';
  const atIso = new Date().toISOString();

  await setDoc(
    doc(firestore, ILS_MIF_CREATE_APP_EXCLUDED_COLLECTION, dedupeKey),
    {
      ...identity,
      dedupeKey,
      reason,
      excludedAtIso: atIso,
      excludedAtServer: serverTimestamp(),
      excludedBy: String(params.actor || '').trim() || null,
      consolidatorRunId: String(params.consolidatorRunId || '').trim() || null,
      keepOnConsolidatorMaster: true,
    },
    { merge: true }
  );

  try {
    await addIlsMifAuditDoc(firestore, {
      action: 'create_app_exclude',
      summary: `Excluded ${identity.memberLastName || '—'}, ${
        identity.memberFirstName || '—'
      } from Create Application (kept on consolidator list)`,
      atIso,
      atServer: serverTimestamp(),
      actor: String(params.actor || '').trim(),
      runId: String(params.consolidatorRunId || '').trim(),
      dedupeKey,
      memberMrn: identity.memberMrn,
      reason,
    });
  } catch {
    // audit is best-effort
  }

  return { dedupeKey };
}

export async function loadCreateAppExcludedDedupeKeys(firestore: Firestore): Promise<Set<string>> {
  const keys = new Set<string>();
  const snap = await getDocs(collection(firestore, ILS_MIF_CREATE_APP_EXCLUDED_COLLECTION));
  snap.forEach((docSnap) => {
    keys.add(docSnap.id);
    const data = docSnap.data() as any;
    const dedupeKey = String(data?.dedupeKey || '').trim();
    if (dedupeKey) keys.add(dedupeKey);
    const fromFields = resolveIlsMifDedupeKey({
      memberFirstName: String(data?.memberFirstName || ''),
      memberLastName: String(data?.memberLastName || ''),
      memberMrn: String(data?.memberMrn || ''),
      memberMediCalNum: String(data?.memberMediCalNum || ''),
      memberDob: String(data?.memberDob || ''),
      clientId2: String(data?.clientId2 || ''),
    });
    if (fromFields) keys.add(fromFields);
  });
  return keys;
}
