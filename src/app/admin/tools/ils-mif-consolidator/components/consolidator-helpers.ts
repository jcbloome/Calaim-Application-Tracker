// Pure helpers extracted from the ILS MIF consolidator page. No React state, no side effects.
import { IlsMifMasterRow, extractMifGeneratedDateKey, formatMifGeneratedDateLabel, hydrateIlsMifRowFromOriginalColumns, ilsMifRowNeedsAuthorizedUpdate, ilsMifRowPendingAuthAlreadyOnFile, resolveIlsMifAuthorizationFields, resolveIlsMifMasterRowDateLabel, withResolvedIlsMifMasterRowDate } from '@/lib/ils-mif-parse';
import { buildIlsMifDedupeKey } from './consolidator-types';

export const memberKey = (row: Pick<IlsMifMasterRow, 'memberMrn' | 'memberMediCalNum' | 'memberFirstName' | 'memberLastName'>) =>
  buildIlsMifDedupeKey(row);

export const mifDateLabelForRow = (
  row: Pick<
    IlsMifMasterRow,
    | 'sourceFileName'
    | 'mifDateKey'
    | 'mifDateLabel'
    | 'dateReceivedRequestForAuthorization'
    | 'dateOfReferralAuthorizationDecision'
    | 'mifOriginalColumns'
  >
) => resolveIlsMifMasterRowDateLabel(row).mifDateLabel;

/** Restore auth / Service Delivery fields from saved original MIF columns before display. */
export const forDisplay = (row: IlsMifMasterRow): IlsMifMasterRow =>
  withResolvedIlsMifMasterRowDate({
    ...hydrateIlsMifRowFromOriginalColumns(row),
    ...resolveIlsMifAuthorizationFields(row),
  });

/** Prefer file-name / upload-history dates when a saved row lost mifDate* fields. */
export const enrichMasterRowsWithMifDates = (
  masterRows: IlsMifMasterRow[],
  fileHints: Array<{ fileName?: string; mifDateKey?: string; mifDateLabel?: string }> = []
): IlsMifMasterRow[] => {
  const byFile = new Map<string, { mifDateKey: string; mifDateLabel: string }>();
  fileHints.forEach((file) => {
    const name = String(file.fileName || '').trim().toLowerCase();
    if (!name) return;
    const key =
      String(file.mifDateKey || '').trim() || extractMifGeneratedDateKey(file.fileName || '');
    const label =
      String(file.mifDateLabel || '').trim() || formatMifGeneratedDateLabel(key) || key;
    if (!key && !label) return;
    byFile.set(name, { mifDateKey: key, mifDateLabel: label });
  });
  return masterRows.map((row) => {
    const resolved = resolveIlsMifMasterRowDateLabel(row);
    if (resolved.mifDateLabel) {
      return withResolvedIlsMifMasterRowDate({
        ...row,
        mifDateKey: resolved.mifDateKey || row.mifDateKey,
        mifDateLabel: resolved.mifDateLabel,
      });
    }
    const fileName = String(row.sourceFileName || '').trim().toLowerCase();
    const hint = fileName ? byFile.get(fileName) : undefined;
    if (!hint) return withResolvedIlsMifMasterRowDate(row);
    return withResolvedIlsMifMasterRowDate({
      ...row,
      mifDateKey: hint.mifDateKey || row.mifDateKey,
      mifDateLabel: hint.mifDateLabel || row.mifDateLabel,
    });
  });
};

export const sanitizeIlsMifDocId = (key: string) =>
  String(key || '')
    .replace(/[\/#?[\]]/g, '_')
    .slice(0, 700);

export const collectPossibleDeclinedDocIds = (input: {
  id?: string;
  dedupeKey?: string;
  clientId2?: string;
  memberMrn?: string;
  memberMediCalNum?: string;
  memberFirstName?: string;
  memberLastName?: string;
  memberDob?: string;
}) => {
  const ids = new Set<string>();
  const add = (value: unknown) => {
    const raw = String(value || '').trim();
    if (!raw) return;
    ids.add(raw);
    const sanitized = sanitizeIlsMifDocId(raw);
    if (sanitized) ids.add(sanitized);
  };
  add(input.id);
  add(input.dedupeKey);
  add(
    buildIlsMifDedupeKey({
      clientId2: input.clientId2 || '',
      memberMrn: input.memberMrn || '',
      memberMediCalNum: input.memberMediCalNum || '',
      memberFirstName: input.memberFirstName || '',
      memberLastName: input.memberLastName || '',
      memberDob: input.memberDob || '',
    })
  );
  return Array.from(ids);
};

export const isServiceDeliveryEligibleRow = (row: IlsMifMasterRow) =>
  row.mergeStatus !== 'duplicate_in_batch' && row.mergeStatus !== 'incomplete';

export const declinedDocIdForRow = (row: Pick<IlsMifMasterRow, 'rowId' | 'memberMrn' | 'memberMediCalNum' | 'memberFirstName' | 'memberLastName' | 'memberDob' | 'clientId2'>) =>
  sanitizeIlsMifDocId(buildIlsMifDedupeKey(row)) || row.rowId;

export const isCaspioTokenError = (error: unknown) => {
  const message = String((error as { message?: string })?.message || error || '').toLowerCase();
  return (
    message.includes('failed to get caspio token') ||
    message.includes('invalid_client') ||
    message.includes('/oauth/token')
  );
};

export const isFirebaseCredentialError = (error: unknown) => {
  const message = String((error as { message?: string })?.message || error || '').toLowerCase();
  return (
    message.includes('could not load the default credentials') ||
    message.includes('default firebase app does not exist')
  );
};

/** Pending members that still need CalAIM_Status → Authorized (newer MIF end or auth already on file). */
export const needsAuthorizeStatusPush = (row: IlsMifMasterRow) =>
  ilsMifRowNeedsAuthorizedUpdate(row) || ilsMifRowPendingAuthAlreadyOnFile(row);

export const stubMasterRowFromDeclinedIdentity = (input: {
  memberFirstName?: string;
  memberLastName?: string;
  memberMrn?: string;
  memberCounty?: string;
  memberMediCalNum?: string;
  sourceFileName?: string;
  rowId?: string;
}): IlsMifMasterRow => {
  const memberFirstName = String(input.memberFirstName || '').trim();
  const memberLastName = String(input.memberLastName || '').trim();
  const memberMrn = String(input.memberMrn || '').trim();
  const memberCounty = String(input.memberCounty || '').trim();
  const rowId =
    String(input.rowId || '').trim() ||
    `resend_${memberMrn || `${memberLastName}_${memberFirstName}`}_${Date.now()}`;
  return {
    rowId,
    sourceFileName: String(input.sourceFileName || 'resend'),
    memberFirstName,
    memberLastName,
    memberMrn,
    memberMediCalNum: String(input.memberMediCalNum || ''),
    memberSex: '',
    clientId2: '',
    memberAddress: '',
    memberCity: '',
    memberZip: '',
    memberState: '',
    memberCounty,
    memberDob: '',
    memberPhone: '',
    memberEmail: '',
    contactPhone: '',
    contactEmail: '',
    referringOrganization: '',
    emergencyContactName: '',
    emergencyContactRelationship: '',
    emergencyContactPhone: '',
    emergencyContactEmail: '',
    careManagerName: '',
    careManagerPhone: '',
    careManagerEmail: '',
    authorizationNumberT2038: '',
    authorizationStartT2038: '',
    authorizationEndT2038: '',
    dateReceivedRequestForAuthorization: '',
    dateOfReferralAuthorizationDecision: '',
    extraAdminNotes: '',
    caspioExists: false,
    caspioMatchLabel: '',
    caspioMatchedClientId2: '',
    caspioMatchedBy: '',
    batchDuplicate: false,
    mergeStatus: 'unique',
    statusNote: '',
  };
};

export /** Parse Firestore Timestamp / ISO / Date into an ISO string (avoids String(Timestamp) → "[object Object]"). */
function firestoreValueToIso(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s || s === '[object Object]') return '';
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  }
  if (typeof value === 'object') {
    const v = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof v.toDate === 'function') {
      try {
        const d = v.toDate();
        if (d && Number.isFinite(d.getTime())) return d.toISOString();
      } catch {
        /* ignore */
      }
    }
    const seconds = Number(v._seconds ?? v.seconds ?? 0);
    if (Number.isFinite(seconds) && seconds > 0) return new Date(seconds * 1000).toISOString();
  }
  return '';
}

export function pickLatestIso(...values: unknown[]): string {
  let best = '';
  let bestMs = 0;
  for (const value of values) {
    const iso = firestoreValueToIso(value);
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms) || ms < bestMs) continue;
    bestMs = ms;
    best = iso;
  }
  return best;
}

export function formatIsoLocal(iso: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}
