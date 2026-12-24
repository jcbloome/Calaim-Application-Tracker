'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { collection, getDocs } from 'firebase/firestore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useAuth, useFirestore } from '@/firebase';
import { Loader2, Download, RefreshCw } from 'lucide-react';
import {
  annotateIlsMifRowsWithCaspioMembers,
  ILS_MIF_MASTER_COLLECTION,
  isIlsMifCaspioAuthorizedStatus,
  isIlsMifCaspioPendingStatus,
  isIlsMifNotInterestedStatus,
  isIlsMifSourcedMasterRow,
  pickIlsMifCaspioCalAimStatus,
  pickIlsMifCaspioKaiserStatus,
  parseIlsMifSpreadsheetWorkbook,
  type IlsMifMasterRow,
} from '@/lib/ils-mif-parse';
import {
  CS_ENGAGEMENT_LABELS,
  defaultRtfProductionDate,
  defaultRtfReportingPeriod,
  deriveHasMemberBeenHoused,
  fillIlsRtfWorkbook,
  formatRtfDate,
  mapKaiserStatusToCsEngagement,
  OUTREACH_METHOD_LABELS,
  OUTREACH_METHOD_TELEPHONIC,
  parseIlsRtfTemplateFromWorkbook,
  pickFirstAndLastNotes,
  PROVIDER_TYPE_NON_CLINICAL,
  type CsMemberEngagementCode,
  type IlsRtfRowValues,
  type IlsRtfTemplate,
} from '@/lib/ils-mif-rtf-cs';
import { canonicalInactiveCalaimStatus } from '@/lib/inactive-calaim-status';
import { fetchKaiserMembers } from '@/lib/fetch-kaiser-members';
import { normalizeKaiserStatusName } from '@/lib/kaiser-status-progression';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { extractIdentitySignals, identityTokenLookupKeys } from '@/lib/member-identity';
import {
  fetchLatestIlsMifWorkbookFile,
  fetchLatestIlsMifWorkbookMeta,
  saveIlsMifWorkbookCopy,
} from '@/lib/ils-mif-workbook-client';

/** RTF return: Authorized + Not interested + Member Died / other inactive CalAIM outcomes. */
const isMonthlyReportReturnRow = (row: {
  caspioExists: boolean;
  caspioCalAIMStatus?: string;
  caspioKaiserStatus?: string;
}) => {
  if (!row.caspioExists) return false;
  if (isIlsMifNotInterestedStatus(row.caspioCalAIMStatus) || isIlsMifNotInterestedStatus(row.caspioKaiserStatus)) {
    return true;
  }
  if (canonicalInactiveCalaimStatus(row.caspioCalAIMStatus)) return true;
  return isIlsMifCaspioAuthorizedStatus(row.caspioCalAIMStatus);
};

const masterRowLookupKeys = (row: Pick<IlsMifMasterRow, 'memberMrn' | 'memberMediCalNum' | 'clientId2' | 'caspioMatchedClientId2'>) => {
  const keys = new Set<string>();
  identityTokenLookupKeys(row.memberMrn).forEach((k) => keys.add(`mrn:${k}`));
  identityTokenLookupKeys(row.memberMediCalNum).forEach((k) => keys.add(`cin:${k}`));
  identityTokenLookupKeys(row.clientId2 || row.caspioMatchedClientId2).forEach((k) =>
    keys.add(`id2:${k}`)
  );
  return keys;
};

/** Overlay consolidator-master Caspio flags onto uploaded monthly MIF rows (identity match). */
function mergeUploadedMifWithConsolidatorMaster(
  uploaded: IlsMifMasterRow[],
  masterRows: IlsMifMasterRow[]
): { merged: IlsMifMasterRow[]; masterHits: number } {
  const byKey = new Map<string, IlsMifMasterRow>();
  for (const master of masterRows) {
    for (const key of masterRowLookupKeys(master)) {
      if (!byKey.has(key)) byKey.set(key, master);
    }
  }

  let masterHits = 0;
  const merged = uploaded.map((row) => {
    let hit: IlsMifMasterRow | undefined;
    for (const key of masterRowLookupKeys(row)) {
      hit = byKey.get(key);
      if (hit) break;
    }
    if (!hit) {
      const signals = extractIdentitySignals(row as any, {
        firstNameFields: ['memberFirstName'],
        lastNameFields: ['memberLastName'],
        mrnFields: ['memberMrn'],
        mediCalFields: ['memberMediCalNum'],
        clientId2Fields: ['clientId2', 'caspioMatchedClientId2'],
      });
      if (signals.firstNameToken && signals.lastNameToken) {
        const nameKey = `${signals.lastNameToken}|${signals.firstNameToken}`;
        hit = masterRows.find((m) => {
          const mSignals = extractIdentitySignals(m as any, {
            firstNameFields: ['memberFirstName'],
            lastNameFields: ['memberLastName'],
          });
          return (
            mSignals.firstNameToken === signals.firstNameToken &&
            mSignals.lastNameToken === signals.lastNameToken
          );
        });
        void nameKey;
      }
    }
    if (!hit) return row;
    masterHits += 1;
    return {
      ...row,
      clientId2: String(hit.clientId2 || row.clientId2 || '').trim(),
      caspioExists: Boolean(hit.caspioExists || row.caspioExists),
      caspioMatchLabel: String(hit.caspioMatchLabel || row.caspioMatchLabel || ''),
      caspioMatchedClientId2: String(
        hit.caspioMatchedClientId2 || hit.clientId2 || row.caspioMatchedClientId2 || ''
      ).trim(),
      caspioMatchedBy: (hit.caspioMatchedBy || row.caspioMatchedBy || '') as IlsMifMasterRow['caspioMatchedBy'],
      caspioCalAIMStatus: String(hit.caspioCalAIMStatus || row.caspioCalAIMStatus || ''),
      caspioKaiserStatus: String(hit.caspioKaiserStatus || row.caspioKaiserStatus || ''),
      caspioKaiserUserAssignment: String(
        hit.caspioKaiserUserAssignment || row.caspioKaiserUserAssignment || ''
      ),
      caspioAuthorizationStartT2038: String(
        hit.caspioAuthorizationStartT2038 || row.caspioAuthorizationStartT2038 || ''
      ),
      caspioAuthorizationEndT2038: String(
        hit.caspioAuthorizationEndT2038 || row.caspioAuthorizationEndT2038 || ''
      ),
      authorizationNumberT2038: String(
        hit.authorizationNumberT2038 || row.authorizationNumberT2038 || ''
      ),
      authorizationEndT2038: String(hit.authorizationEndT2038 || row.authorizationEndT2038 || ''),
      skeletonApplicationId: String(hit.skeletonApplicationId || row.skeletonApplicationId || ''),
      statusNote: hit.caspioExists
        ? `Matched consolidator master (${hit.caspioMatchedBy || 'master'})${
            row.statusNote ? ` · ${row.statusNote}` : ''
          }`
        : row.statusNote,
    };
  });
  return { merged, masterHits };
}

type MemberNote = {
  id: string;
  clientId2: string;
  noteText: string;
  createdAt: string;
  createdByName?: string;
};

type CaspioMemberLookup = {
  rcfeName: string;
  authorizationNumber: string;
  authorizationEndT2038: string;
  kaiserStatus: string;
};

type MonthlyReportRow = {
  rowId: string;
  memberFirstName: string;
  memberLastName: string;
  memberMrn: string;
  memberMediCalNum: string;
  caspioExists: boolean;
  caspioMatchedBy: string;
  caspioMatchedClientId2: string;
  caspioKaiserStatus: string;
  caspioCalAIMStatus: string;
  rcfeName: string;
  authorizationNumber: string;
  authorizationEndT2038: string;
  /** '' = Kaiser_Status is blank in Caspio, so no code is guessed (member is flagged "Needs Kaiser_Status"). */
  engagementCode: CsMemberEngagementCode | '';
  outreachMethod: 1 | 2 | 3;
  providerType: 1 | 2;
  hasMemberBeenHoused: 0 | 1 | '';
  dateOfOutreachAttempt: string;
  firstOutreachDate: string;
  firstOutreachNote: string;
  lastContactDate: string;
  lastContactNote: string;
};

type NotesProgress = {
  total: number;
  complete: number;
  success: number;
  failed: number;
  currentMember: string;
};

const memberDisplayName = (row: Pick<MonthlyReportRow, 'memberLastName' | 'memberFirstName'>) =>
  `${row.memberLastName}, ${row.memberFirstName}`.trim().replace(/^,\s*/, '');

const pickCaspioAuthNumber = (member: Record<string, unknown> | undefined) =>
  String(
    member?.Authorization_Number_T038 ||
      member?.Authorization_Number_T2038 ||
      member?.authorizationNumberT2038 ||
      ''
  ).trim();

const pickCaspioAuthEnd = (member: Record<string, unknown> | undefined) =>
  String(
    member?.Authorization_End_Date_T2038 ||
      member?.Authorization_End_T2038 ||
      member?.Authorization_End_T038 ||
      member?.authorizationEndT2038 ||
      ''
  ).trim();

function buildCaspioLookupMap(members: any[]): Map<string, CaspioMemberLookup> {
  const map = new Map<string, CaspioMemberLookup>();
  for (const member of members) {
    const clientId2 = String(member?.client_ID2 || member?.Client_ID2 || '').trim();
    if (!clientId2) continue;
    const raw = (member?.caspioRaw || member || {}) as Record<string, unknown>;
    map.set(clientId2, {
      // Caspio RCFE_Name only — ISP current location is not the RCFE and must not mark a member housed.
      rcfeName: String(member?.RCFE_Name || raw?.RCFE_Name || '').trim(),
      authorizationNumber: pickCaspioAuthNumber(raw),
      authorizationEndT2038: pickCaspioAuthEnd(raw),
      kaiserStatus: String(member?.Kaiser_Status || member?.Kaiser_ID_Status || '').trim(),
    });
  }
  return map;
}

function buildReportRowFromMif(
  mifRow: IlsMifMasterRow,
  notes: MemberNote[] = [],
  caspioLookup?: CaspioMemberLookup
): MonthlyReportRow {
  const noteSummary = pickFirstAndLastNotes(notes);
  // Standardized label (e.g. "T2038 Received, Need First Contact") even if Caspio has spacing/case variants.
  const kaiserStatus = normalizeKaiserStatusName(
    String(mifRow.caspioKaiserStatus || caspioLookup?.kaiserStatus || '').trim()
  );
  const calAimStatus = String(mifRow.caspioCalAIMStatus || '').trim();
  const rcfeName = String(caspioLookup?.rcfeName || '').trim();
  // Not interested / Member Died / other inactive CalAIM → Services Discontinued (code 4).
  const inactiveCalAim = canonicalInactiveCalaimStatus(calAimStatus);
  const engagementCode =
    inactiveCalAim ||
    isIlsMifNotInterestedStatus(calAimStatus) ||
    isIlsMifNotInterestedStatus(kaiserStatus)
      ? 4
      : mapKaiserStatusToCsEngagement(kaiserStatus);
  const authorizationNumber =
    String(mifRow.authorizationNumberT2038 || '').trim() ||
    String(caspioLookup?.authorizationNumber || '').trim();
  const authorizationEndT2038 =
    formatRtfDate(mifRow.authorizationEndT2038) ||
    formatRtfDate(caspioLookup?.authorizationEndT2038) ||
    '';

  return {
    rowId: mifRow.rowId,
    memberFirstName: mifRow.memberFirstName,
    memberLastName: mifRow.memberLastName,
    memberMrn: mifRow.memberMrn,
    memberMediCalNum: mifRow.memberMediCalNum,
    caspioExists: Boolean(mifRow.caspioExists),
    caspioMatchedBy: String(mifRow.caspioMatchedBy || ''),
    caspioMatchedClientId2: String(mifRow.caspioMatchedClientId2 || ''),
    caspioKaiserStatus: kaiserStatus,
    caspioCalAIMStatus: calAimStatus,
    rcfeName,
    authorizationNumber,
    authorizationEndT2038,
    engagementCode,
    outreachMethod: OUTREACH_METHOD_TELEPHONIC,
    providerType: PROVIDER_TYPE_NON_CLINICAL,
    hasMemberBeenHoused: deriveHasMemberBeenHoused(rcfeName, kaiserStatus),
    dateOfOutreachAttempt: noteSummary.lastNoteDate,
    firstOutreachDate: noteSummary.firstNoteDate,
    firstOutreachNote: noteSummary.firstNoteText,
    lastContactDate: noteSummary.lastNoteDate,
    lastContactNote: noteSummary.lastNoteText,
  };
}

/** Compact list of the Kaiser_Status values (with counts) a stat card is pulling from. */
function StatusMix({
  label,
  entries,
  activeStatus,
  onSelectStatus,
}: {
  label: string;
  entries: Array<{ status: string; count: number }>;
  activeStatus?: string;
  onSelectStatus?: (status: string) => void;
}) {
  if (!entries.length) return null;
  return (
    <div className="mt-2 border-t pt-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <ul className="mt-1 space-y-0.5 text-[11px] leading-snug text-muted-foreground">
        {entries.map((entry) => (
          <li key={entry.status}>
            <button
              type="button"
              className={`flex w-full justify-between gap-2 rounded px-1 text-left hover:bg-muted ${
                activeStatus === entry.status ? 'bg-muted font-semibold text-foreground' : ''
              }`}
              onClick={(event) => {
                event.stopPropagation();
                onSelectStatus?.(entry.status);
              }}
              title={`Show ${entry.count} member(s) with ${entry.status}`}
            >
              <span>{entry.status}</span>
              <span className="font-medium text-foreground">{entry.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type ReportCardFilter = 'housed' | 'pending' | 'delivering' | 'discontinued' | 'needsStatus';

/** Blank Caspio Kaiser_Status — these members must be given a status in Caspio before they can be coded. */
const rowNeedsKaiserStatus = (row: Pick<MonthlyReportRow, 'caspioKaiserStatus'>) => !row.caspioKaiserStatus.trim();

const REPORT_CARD_FILTER_LABELS: Record<ReportCardFilter, string> = {
  housed: 'Has been housed',
  pending: 'Pending outreach (Code 1)',
  delivering: 'Delivering service (Code 3)',
  discontinued: 'Services discontinued (Code 4)',
  needsStatus: 'Needs Kaiser_Status (blank in Caspio)',
};

/** Fields the user edits by hand in the preview — remembered per member so they survive reloads/refreshes. */
const EDITABLE_ROW_FIELDS = ['engagementCode', 'outreachMethod', 'dateOfOutreachAttempt', 'authorizationNumber'] as const;
type EditableRowField = (typeof EDITABLE_ROW_FIELDS)[number];
type RowEdits = Record<string, Partial<Pick<MonthlyReportRow, EditableRowField>>>;

type SavedReportSnapshot = {
  savedAtIso: string;
  sourceFileName: string;
  masterOnlyLoaded: boolean;
  consolidatorMatchLabel: string;
  /** Server-side saved time (ms) of the workbook this report was built from. */
  workbookStampMs: number;
  rows: MonthlyReportRow[];
};

/** Browser-side cache so you can leave the page and pick up where you left off (per signed-in user). */
const reportCacheKey = (kind: 'snapshot' | 'edits' | 'meta', uid: string) => `ils-mif-rtf-v1:${kind}:${uid}`;

function readReportCache<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeReportCache(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full/blocked — the report still works, it just won't be remembered.
  }
}

function clearReportCache(uid: string) {
  try {
    (['snapshot', 'edits', 'meta'] as const).forEach((kind) => window.localStorage.removeItem(reportCacheKey(kind, uid)));
  } catch {
    // ignore
  }
}

function rowMatchesCardFilter(row: MonthlyReportRow, filter: ReportCardFilter | null): boolean {
  switch (filter) {
    case 'housed':
      return row.hasMemberBeenHoused === 1;
    case 'pending':
      return row.engagementCode === 1;
    case 'delivering':
      return row.engagementCode === 3;
    case 'discontinued':
      return row.engagementCode === 4;
    case 'needsStatus':
      return rowNeedsKaiserStatus(row);
    default:
      return true;
  }
}

export default function IlsMifMonthlyReportPage() {
  const { toast } = useToast();
  const auth = useAuth();
  const firestore = useFirestore();

  const [accessLoading, setAccessLoading] = useState(true);
  const [canAccessIlsTools, setCanAccessIlsTools] = useState(false);
  const [sourceFileName, setSourceFileName] = useState('');
  const [consolidatorMatchLabel, setConsolidatorMatchLabel] = useState('');
  const [rows, setRows] = useState<MonthlyReportRow[]>([]);
  const [search, setSearch] = useState('');
  const [cardFilter, setCardFilter] = useState<ReportCardFilter | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [loadingMif, setLoadingMif] = useState(false);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** True when the report was built from the consolidator's latest master list (no workbook uploaded). */
  const [masterOnlyLoaded, setMasterOnlyLoaded] = useState(false);
  const [notesProgress, setNotesProgress] = useState<NotesProgress | null>(null);
  const [rtfProductionDate, setRtfProductionDate] = useState(defaultRtfProductionDate());
  const [rtfReportingPeriod, setRtfReportingPeriod] = useState(defaultRtfReportingPeriod());

  /** Hand edits per member (engagement code, outreach method/date, auth #) — re-applied after every load. */
  const editsRef = useRef<RowEdits>({});
  /** Server-side saved time (ms) of the workbook currently loaded. */
  const workbookStampRef = useRef(0);
  const autoLoadStartedRef = useRef(false);
  const cacheHydratedRef = useRef(false);
  const [restoredAtIso, setRestoredAtIso] = useState('');
  const [refreshingRowId, setRefreshingRowId] = useState('');
  const [autoLoading, setAutoLoading] = useState(false);

  const notesByClientIdRef = useRef<Record<string, MemberNote[]>>({});
  const caspioLookupRef = useRef<Map<string, CaspioMemberLookup>>(new Map());
  const originalWorkbookRef = useRef<ArrayBuffer | null>(null);
  const mifSourceMembersRef = useRef<IlsMifMasterRow[]>([]);
  const consolidatorMasterRef = useRef<IlsMifMasterRow[]>([]);
  const rtfTemplateRef = useRef<IlsRtfTemplate | null>(null);
  const stopNotesRef = useRef(false);

  const loadConsolidatorLatestMaster = useCallback(async (): Promise<IlsMifMasterRow[]> => {
    if (!firestore) return [];
    const snap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
    const rowsOut: IlsMifMasterRow[] = [];
    snap.forEach((docSnap) => {
      if (docSnap.id === '_meta') return;
      const data = docSnap.data() as IlsMifMasterRow;
      if (!isIlsMifSourcedMasterRow(data)) return;
      if (!data?.memberFirstName || !data?.memberLastName) return;
      rowsOut.push({
        ...data,
        rowId: String(data.rowId || docSnap.id),
      });
    });
    consolidatorMasterRef.current = rowsOut;
    return rowsOut;
  }, [firestore]);

  const checkIlsToolsAccess = useCallback(async () => {
    if (!auth?.currentUser) {
      setCanAccessIlsTools(false);
      setAccessLoading(false);
      return;
    }
    setAccessLoading(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/admin/ils-member-access', {
        headers: { authorization: `Bearer ${idToken}` },
      });
      const data = await res.json().catch(() => ({} as any));
      setCanAccessIlsTools(Boolean(res.ok && data?.success && data?.canAccessIlsMembersPage));
    } catch {
      setCanAccessIlsTools(false);
    } finally {
      setAccessLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    void checkIlsToolsAccess();
  }, [checkIlsToolsAccess]);

  const fetchMemberNotes = useCallback(async (clientId2: string, signal?: AbortSignal) => {
    const query = new URLSearchParams({
      clientId2,
      forceSync: 'false',
      skipSync: 'true',
      repairIfEmpty: 'true',
      // RTF only needs oldest + newest note; avoid loading full note histories.
      extremesOnly: 'true',
    });
    const res = await fetch(`/api/member-notes?${query.toString()}`, { signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Failed to load notes for ${clientId2}`);
    }
    const notes = Array.isArray(data?.notes) ? (data.notes as MemberNote[]) : [];
    notesByClientIdRef.current[clientId2] = notes;
    return notes;
  }, []);

  const editsScopeRef = useRef('');

  const persistEdits = useCallback(() => {
    const uid = auth?.currentUser?.uid;
    if (!uid) return;
    writeReportCache(reportCacheKey('edits', uid), { scope: editsScopeRef.current, edits: editsRef.current });
  }, [auth]);

  /** Hand edits belong to one workbook/report — a different one starts clean so old edits can't leak in. */
  const applyEditsScope = useCallback(
    (scope: string) => {
      if (editsScopeRef.current === scope) return;
      editsScopeRef.current = scope;
      editsRef.current = {};
      persistEdits();
    },
    [persistEdits]
  );

  const buildRowsFromAnnotated = useCallback((annotated: IlsMifMasterRow[]) => {
    return annotated.map((row) => {
      const clientId2 = String(row.caspioMatchedClientId2 || '').trim();
      const notes = clientId2 ? notesByClientIdRef.current[clientId2] || [] : [];
      const lookup = clientId2 ? caspioLookupRef.current.get(clientId2) : undefined;
      const built = buildReportRowFromMif(row, notes, lookup);
      const edits = editsRef.current[built.rowId];
      return edits ? { ...built, ...edits } : built;
    });
  }, []);

  const loadNotesForRows = useCallback(
    async (mifRows: IlsMifMasterRow[]) => {
      const matched = mifRows.filter((row) => String(row.caspioMatchedClientId2 || '').trim());
      if (!matched.length) return;

      stopNotesRef.current = false;
      setLoadingNotes(true);
      setNotesProgress({
        total: matched.length,
        complete: 0,
        success: 0,
        failed: 0,
        currentMember: '',
      });

      const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      let idx = 0;
      const concurrency = 3;

      const worker = async () => {
        while (true) {
          if (stopNotesRef.current) return;
          const i = idx;
          idx += 1;
          if (i >= matched.length) return;

          const mifRow = matched[i];
          const clientId2 = String(mifRow.caspioMatchedClientId2 || '').trim();
          setNotesProgress((prev) =>
            prev
              ? {
                  ...prev,
                  currentMember: memberDisplayName({
                    memberFirstName: mifRow.memberFirstName,
                    memberLastName: mifRow.memberLastName,
                  }),
                }
              : prev
          );

          try {
            await fetchMemberNotes(clientId2);
            setNotesProgress((prev) =>
              prev ? { ...prev, complete: prev.complete + 1, success: prev.success + 1 } : prev
            );
          } catch {
            setNotesProgress((prev) =>
              prev ? { ...prev, complete: prev.complete + 1, failed: prev.failed + 1 } : prev
            );
          }
          await delay(80);
        }
      };

      try {
        await Promise.all(Array.from({ length: concurrency }, () => worker()));
      } finally {
        setLoadingNotes(false);
        setNotesProgress((prev) => (prev ? { ...prev, currentMember: '' } : prev));
      }
    },
    [fetchMemberNotes]
  );

  const handleUploadMif = useCallback(
    async (file: File, options?: { skipSave?: boolean; workbookStampMs?: number }) => {
      setLoadingMif(true);
      try {
        setRestoredAtIso('');
        applyEditsScope(options?.skipSave ? `wb:${options.workbookStampMs || 0}` : `upload:${Date.now()}`);
        // Save a copy so "Pull latest ILS MIF" works next time without re-uploading.
        if (options?.skipSave) {
          if (options.workbookStampMs) workbookStampRef.current = options.workbookStampMs;
        } else {
          void saveIlsMifWorkbookCopy(file).then((meta) => {
            const ms = meta ? Date.parse(meta.uploadedAtIso) : NaN;
            if (Number.isFinite(ms)) workbookStampRef.current = ms;
          });
        }
        const workbookBuffer = await file.arrayBuffer();
        originalWorkbookRef.current = workbookBuffer;
        mifSourceMembersRef.current = [];
        setMasterOnlyLoaded(false);
        setConsolidatorMatchLabel('');

        const parsed = await parseIlsMifSpreadsheetWorkbook(file);
        const wb = XLSX.read(workbookBuffer, { type: 'array', cellDates: true });
        rtfTemplateRef.current = parseIlsRtfTemplateFromWorkbook(wb, XLSX, file.name);

        const [masterRows, res] = await Promise.all([
          loadConsolidatorLatestMaster(),
          fetch('/api/kaiser-members'),
        ]);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `Failed to load Caspio members (HTTP ${res.status})`);
        }

        const members = Array.isArray(data?.members) ? data.members : [];
        caspioLookupRef.current = buildCaspioLookupMap(members);

        const { merged, masterHits } = mergeUploadedMifWithConsolidatorMaster(
          parsed.members,
          masterRows
        );
        mifSourceMembersRef.current = merged;
        // Live Kaiser cache still refreshes status/RCFE after consolidator overlay.
        const annotated = annotateIlsMifRowsWithCaspioMembers(merged, members);
        setConsolidatorMatchLabel(
          masterRows.length
            ? `${masterHits} of ${parsed.members.length} matched consolidator master (${masterRows.length} master rows)`
            : 'Consolidator master empty — matched Caspio only'
        );

        notesByClientIdRef.current = {};
        setSourceFileName(file.name);
        setRows(buildRowsFromAnnotated(annotated));

        toast({
          title: 'MIF loaded',
          description: `Parsed ${annotated.length} members from ${file.name}. Matched ${masterHits} via consolidator master. Loading notes…`,
        });

        await loadNotesForRows(annotated);
        setRows(buildRowsFromAnnotated(annotated));

        toast({
          title: 'Report ready',
          description: `Matched ${annotated.filter((r) => r.caspioExists).length} of ${annotated.length} to Caspio (via consolidator master + Kaiser cache).`,
        });
      } catch (error: any) {
        toast({
          title: 'Upload failed',
          description: error?.message || 'Could not parse the ILS MIF file.',
          variant: 'destructive',
        });
      } finally {
        setLoadingMif(false);
      }
    },
    [applyEditsScope, buildRowsFromAnnotated, loadConsolidatorLatestMaster, loadNotesForRows, toast]
  );

  /** Pull the latest saved ILS MIF workbook (RTF tab included) and run the normal load — no upload needed. */
  const pullLatestIlsMif = useCallback(async () => {
    setLoadingMif(true);
    let file: File;
    try {
      file = await fetchLatestIlsMifWorkbookFile();
    } catch (error: any) {
      setLoadingMif(false);
      toast({
        title: 'No saved ILS MIF found',
        description: error?.message || 'Upload the original ILS CS MIF workbook once, then pull it on demand.',
        variant: 'destructive',
      });
      return false;
    }
    setLoadingMif(false);
    setRestoredAtIso('');
    await handleUploadMif(file, { skipSave: true, workbookStampMs: file.lastModified });
    return true;
  }, [handleUploadMif, toast]);

  /** Re-attach the saved workbook (RTF tab + source members) to a restored report without rebuilding it. */
  const attachSavedWorkbook = useCallback(async (file: File) => {
    const workbookBuffer = await file.arrayBuffer();
    const parsed = await parseIlsMifSpreadsheetWorkbook(file);
    const wb = XLSX.read(workbookBuffer, { type: 'array', cellDates: true });
    originalWorkbookRef.current = workbookBuffer;
    rtfTemplateRef.current = parseIlsRtfTemplateFromWorkbook(wb, XLSX, file.name);
    mifSourceMembersRef.current = parsed.members;
    workbookStampRef.current = file.lastModified;
  }, []);

  /** Without an uploaded workbook only the return-list members need notes (keeps the pull fast). */
  const notesTargetRows = useCallback(
    (annotated: IlsMifMasterRow[]) =>
      originalWorkbookRef.current ? annotated : annotated.filter((row) => isMonthlyReportReturnRow(row)),
    []
  );

  /**
   * Build the report straight from the MIF Consolidator's latest master list (+ live Caspio status + notes)
   * on demand — no workbook upload needed. Upload the original workbook afterwards only to export the RTF.
   */
  const loadLatestMasterOnDemand = useCallback(async () => {
    setRefreshing(true);
    try {
      const [masterRows, res] = await Promise.all([
        loadConsolidatorLatestMaster(),
        fetch('/api/kaiser-members'),
      ]);
      if (!masterRows.length) {
        throw new Error('The MIF Consolidator master list is empty. Upload MIFs in the consolidator first.');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to load Caspio members (HTTP ${res.status})`);
      }
      const members = Array.isArray(data?.members) ? data.members : [];
      caspioLookupRef.current = buildCaspioLookupMap(members);

      // No workbook is attached to a master-only report; clear any previous upload so export can't mix them.
      setRestoredAtIso('');
      applyEditsScope('master');
      workbookStampRef.current = 0;
      originalWorkbookRef.current = null;
      rtfTemplateRef.current = null;
      setSourceFileName('');
      mifSourceMembersRef.current = masterRows;
      notesByClientIdRef.current = {};

      const annotated = annotateIlsMifRowsWithCaspioMembers(masterRows, members);
      setMasterOnlyLoaded(true);
      setConsolidatorMatchLabel(`Latest consolidator master: ${masterRows.length} members`);
      setRows(buildRowsFromAnnotated(annotated));
      toast({
        title: 'Latest master list loaded',
        description: `${masterRows.length} members · ${annotated.filter((r) => isMonthlyReportReturnRow(r)).length} on the return list. Loading notes…`,
      });

      await loadNotesForRows(notesTargetRows(annotated));
      setRows(buildRowsFromAnnotated(annotated));
      toast({
        title: 'Master list ready',
        description: 'Upload the original ILS MIF workbook when you are ready to download the filled RTF.',
      });
    } catch (error: any) {
      toast({
        title: 'Could not load master list',
        description: error?.message || 'Failed to load the consolidator master list.',
        variant: 'destructive',
      });
    } finally {
      setRefreshing(false);
    }
  }, [applyEditsScope, buildRowsFromAnnotated, loadConsolidatorLatestMaster, loadNotesForRows, notesTargetRows, toast]);

  const refreshCaspioAndNotes = useCallback(async () => {
    const baseMembers = mifSourceMembersRef.current;
    if (!baseMembers.length || !originalWorkbookRef.current) {
      // Nothing loaded yet, or a master-only report — re-pull the latest master list on demand
      // (picks up members added to the consolidator since) instead of requiring an upload.
      await loadLatestMasterOnDemand();
      return;
    }

    setRefreshing(true);
    try {
      const [masterRows, res] = await Promise.all([
        loadConsolidatorLatestMaster(),
        fetch('/api/kaiser-members'),
      ]);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to load Caspio members (HTTP ${res.status})`);
      }

      const members = Array.isArray(data?.members) ? data.members : [];
      caspioLookupRef.current = buildCaspioLookupMap(members);
      const { merged, masterHits } = mergeUploadedMifWithConsolidatorMaster(baseMembers, masterRows);
      mifSourceMembersRef.current = merged;
      const annotated = annotateIlsMifRowsWithCaspioMembers(merged, members);
      setConsolidatorMatchLabel(
        masterRows.length
          ? `${masterHits} of ${merged.length} matched consolidator master (${masterRows.length} master rows)`
          : 'Consolidator master empty — matched Caspio only'
      );
      notesByClientIdRef.current = {};
      setRows(buildRowsFromAnnotated(annotated));

      toast({
        title: 'Caspio + consolidator refreshed',
        description: `Re-matched ${annotated.filter((r) => r.caspioExists).length} of ${annotated.length} (${masterHits} via master). Loading notes…`,
      });

      await loadNotesForRows(notesTargetRows(annotated));
      setRows(buildRowsFromAnnotated(annotated));

      toast({
        title: 'Refresh complete',
        description: 'Kaiser status, RCFE, auth #, and outreach dates updated from consolidator master / Caspio / notes.',
      });
    } catch (error: any) {
      toast({
        title: 'Refresh failed',
        description: error?.message || 'Could not refresh Caspio or notes.',
        variant: 'destructive',
      });
    } finally {
      setRefreshing(false);
    }
  }, [buildRowsFromAnnotated, loadConsolidatorLatestMaster, loadLatestMasterOnDemand, loadNotesForRows, notesTargetRows, toast]);

  const updateRow = useCallback((rowId: string, patch: Partial<MonthlyReportRow>) => {
    const editPatch: RowEdits[string] = {};
    for (const field of EDITABLE_ROW_FIELDS) {
      if (field in patch) (editPatch as Record<string, unknown>)[field] = patch[field];
    }
    if (Object.keys(editPatch).length) {
      editsRef.current = { ...editsRef.current, [rowId]: { ...editsRef.current[rowId], ...editPatch } };
      persistEdits();
    }
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = { ...row, ...patch };
        if ('rcfeName' in patch || 'caspioKaiserStatus' in patch) {
          next.hasMemberBeenHoused = deriveHasMemberBeenHoused(next.rcfeName, next.caspioKaiserStatus);
        }
        return next;
      })
    );
  }, [persistEdits]);

  /**
   * Re-pull ONE member live from Caspio (Kaiser_Status, CalAIM_Status, RCFE, auth) and recode just that row —
   * used after staff enter a missing Kaiser_Status in Caspio, without re-running the whole report.
   */
  const refreshRowFromCaspio = useCallback(
    async (row: MonthlyReportRow) => {
      const clientId2 = String(row.caspioMatchedClientId2 || '').trim();
      if (!clientId2) {
        toast({
          variant: 'destructive',
          title: 'No Caspio Client_ID2',
          description: `${memberDisplayName(row)} is not matched to a Caspio member, so there is nothing to refresh.`,
        });
        return;
      }
      setRefreshingRowId(row.rowId);
      try {
        const { members, meta } = await fetchKaiserMembers<Record<string, any>>({
          source: 'caspio',
          refresh: true,
          requireNonEmpty: true,
          headers: await firebaseAuthHeaders().catch(() => ({})),
          clientId2,
          retryAction: 'click Refresh on this member again',
        });
        const member =
          members.find((m) => String(m?.client_ID2 || m?.Client_ID2 || '').trim() === clientId2) ||
          (members.length === 1 ? members[0] : undefined);
        if (!member) throw new Error(`Caspio returned no member for Client_ID2 ${clientId2}.`);

        const fromCache = String(meta?.source || '').toLowerCase().includes('firestore');
        const kaiserStatus = normalizeKaiserStatusName(pickIlsMifCaspioKaiserStatus(member));
        const calAimStatus = pickIlsMifCaspioCalAimStatus(member);
        const lookup = buildCaspioLookupMap([member]).get(clientId2);
        if (lookup) caspioLookupRef.current.set(clientId2, lookup);

        // Keep the source rows in step so a later rebuild doesn't bring the old status back.
        mifSourceMembersRef.current = mifSourceMembersRef.current.map((source) =>
          source.rowId === row.rowId
            ? { ...source, caspioKaiserStatus: kaiserStatus, caspioCalAIMStatus: calAimStatus }
            : source
        );

        const inactive =
          canonicalInactiveCalaimStatus(calAimStatus) ||
          isIlsMifNotInterestedStatus(calAimStatus) ||
          isIlsMifNotInterestedStatus(kaiserStatus);
        const nextEngagement: MonthlyReportRow['engagementCode'] = inactive
          ? 4
          : mapKaiserStatusToCsEngagement(kaiserStatus);
        const rcfeName = String(lookup?.rcfeName || '').trim();

        setRows((prev) =>
          prev.map((r) => {
            if (r.rowId !== row.rowId) return r;
            const next: MonthlyReportRow = {
              ...r,
              caspioKaiserStatus: kaiserStatus,
              caspioCalAIMStatus: calAimStatus,
              rcfeName,
              authorizationNumber: r.authorizationNumber || lookup?.authorizationNumber || '',
              authorizationEndT2038: r.authorizationEndT2038 || formatRtfDate(lookup?.authorizationEndT2038),
              engagementCode: nextEngagement,
              hasMemberBeenHoused: deriveHasMemberBeenHoused(rcfeName, kaiserStatus),
            };
            const edits = editsRef.current[r.rowId];
            return edits ? { ...next, ...edits } : next;
          })
        );

        const stillOnReturnList = isMonthlyReportReturnRow({
          caspioExists: true,
          caspioCalAIMStatus: calAimStatus,
          caspioKaiserStatus: kaiserStatus,
        });
        toast({
          title: `${memberDisplayName(row)} refreshed from Caspio`,
          description: !kaiserStatus
            ? 'Kaiser_Status is still blank in Caspio — enter it there, then refresh again.' +
              (fromCache ? ' (Live Caspio was unavailable, so saved cache was used.)' : '')
            : `Kaiser_Status: ${kaiserStatus}${calAimStatus ? ` · CalAIM_Status: ${calAimStatus}` : ''}` +
              (nextEngagement ? ` → Code ${nextEngagement} (${CS_ENGAGEMENT_LABELS[nextEngagement]})` : '') +
              (stillOnReturnList ? '' : ' · no longer on the return list') +
              (fromCache ? ' (Live Caspio was unavailable, so saved cache was used.)' : ''),
        });
      } catch (error: any) {
        toast({
          variant: 'destructive',
          title: 'Could not refresh from Caspio',
          description: error?.message || `Failed to refresh ${memberDisplayName(row)}.`,
        });
      } finally {
        setRefreshingRowId('');
      }
    },
    [toast]
  );

  /** Latest saved workbook → full pull; otherwise fall back to the consolidator master list. */
  const loadLatestAvailable = useCallback(async () => {
    const latest = await fetchLatestIlsMifWorkbookMeta();
    if (latest) await pullLatestIlsMif();
    else await loadLatestMasterOnDemand();
  }, [loadLatestMasterOnDemand, pullLatestIlsMif]);

  /**
   * On open: restore the report you were working on instantly from this browser's cache (rows, notes, your edits,
   * RTF dates), then check whether a newer ILS MIF was saved (e.g. uploaded in the MIF Consolidator). Nothing
   * cached yet → auto-pull the latest saved ILS MIF.
   */
  useEffect(() => {
    if (!canAccessIlsTools || !firestore || autoLoadStartedRef.current) return;
    const uid = auth?.currentUser?.uid;
    if (!uid) return;
    autoLoadStartedRef.current = true;

    const savedEdits = readReportCache<{ scope?: string; edits?: RowEdits }>(reportCacheKey('edits', uid));
    if (savedEdits?.edits) {
      editsRef.current = savedEdits.edits;
      editsScopeRef.current = savedEdits.scope || '';
    }
    const meta = readReportCache<{ rtfProductionDate?: string; rtfReportingPeriod?: string }>(
      reportCacheKey('meta', uid)
    );
    if (meta?.rtfProductionDate) setRtfProductionDate(meta.rtfProductionDate);
    if (meta?.rtfReportingPeriod) setRtfReportingPeriod(meta.rtfReportingPeriod);
    cacheHydratedRef.current = true;

    const snapshot = readReportCache<SavedReportSnapshot>(reportCacheKey('snapshot', uid));
    void (async () => {
      setAutoLoading(true);
      try {
        if (snapshot?.rows?.length) {
          setRows(snapshot.rows);
          setSourceFileName(snapshot.sourceFileName || '');
          setMasterOnlyLoaded(Boolean(snapshot.masterOnlyLoaded));
          setConsolidatorMatchLabel(snapshot.consolidatorMatchLabel || '');
          setRestoredAtIso(snapshot.savedAtIso || '');
          workbookStampRef.current = snapshot.workbookStampMs || 0;

          const latest = await fetchLatestIlsMifWorkbookMeta();
          if (!latest) return; // nothing saved on the server — keep the restored report as is
          const latestMs = Date.parse(latest.uploadedAtIso);
          if (snapshot.sourceFileName && latestMs === snapshot.workbookStampMs) {
            // Same ILS MIF as the cached report: just re-attach the workbook (RTF tab) so Export works.
            await attachSavedWorkbook(await fetchLatestIlsMifWorkbookFile());
            return;
          }
          // A newer ILS MIF was saved since — rebuild from it (hand edits only carry over to the same workbook).
          await pullLatestIlsMif();
          return;
        }
        await loadLatestAvailable();
      } catch (error) {
        console.warn('ILS MIF RTF auto-load failed:', error);
      } finally {
        setAutoLoading(false);
      }
    })();
  }, [attachSavedWorkbook, auth, canAccessIlsTools, firestore, loadLatestAvailable, pullLatestIlsMif]);

  /** Remember the report (rows, notes, status) so leaving and coming back restores it instantly. */
  useEffect(() => {
    if (!cacheHydratedRef.current || !rows.length || loadingMif || refreshing || loadingNotes) return;
    const uid = auth?.currentUser?.uid;
    if (!uid) return;
    const timer = window.setTimeout(() => {
      const snapshot: SavedReportSnapshot = {
        savedAtIso: new Date().toISOString(),
        sourceFileName,
        masterOnlyLoaded,
        consolidatorMatchLabel,
        workbookStampMs: workbookStampRef.current,
        rows,
      };
      writeReportCache(reportCacheKey('snapshot', uid), snapshot);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [auth, consolidatorMatchLabel, loadingMif, loadingNotes, masterOnlyLoaded, refreshing, rows, sourceFileName]);

  const persistRtfMeta = useCallback(
    (next: { rtfProductionDate: string; rtfReportingPeriod: string }) => {
      const uid = auth?.currentUser?.uid;
      if (uid) writeReportCache(reportCacheKey('meta', uid), next);
    },
    [auth]
  );

  /** Throw away the remembered report + hand edits and rebuild from the latest saved ILS MIF. */
  const discardSavedWork = useCallback(async () => {
    const uid = auth?.currentUser?.uid;
    if (uid) clearReportCache(uid);
    editsRef.current = {};
    editsScopeRef.current = '';
    setRestoredAtIso('');
    setRows([]);
    setCardFilter(null);
    setStatusFilter('');
    await loadLatestAvailable();
  }, [auth, loadLatestAvailable]);

  /** RTF return: Authorized members, plus Not interested / no longer interested (Services Discontinued). */
  const reportRows = useMemo(() => rows.filter((row) => isMonthlyReportReturnRow(row)), [rows]);
  const excludedCounts = useMemo(() => {
    const pending = rows.filter(
      (row) =>
        row.caspioExists &&
        isIlsMifCaspioPendingStatus(row.caspioCalAIMStatus) &&
        !isIlsMifNotInterestedStatus(row.caspioCalAIMStatus) &&
        !isIlsMifNotInterestedStatus(row.caspioKaiserStatus)
    ).length;
    const notInCaspio = rows.filter((row) => !row.caspioExists).length;
    return { pending, notInCaspio, other: rows.length - reportRows.length - pending - notInCaspio };
  }, [rows, reportRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reportRows.filter((row) => {
      if (!rowMatchesCardFilter(row, cardFilter)) return false;
      if (statusFilter && (row.caspioKaiserStatus.trim() || '(blank)') !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        row.memberFirstName,
        row.memberLastName,
        `${row.memberFirstName} ${row.memberLastName}`,
        `${row.memberLastName}, ${row.memberFirstName}`,
        row.memberMrn,
        row.memberMediCalNum,
        row.caspioMatchedClientId2,
        row.caspioKaiserStatus,
        row.caspioCalAIMStatus,
        row.rcfeName,
        row.authorizationNumber,
        // RTF status: the engagement code/label and housed flag shown in the report.
        row.engagementCode === ''
          ? 'needs kaiser status blank'
          : `${row.engagementCode} ${CS_ENGAGEMENT_LABELS[row.engagementCode] || ''} code ${row.engagementCode}`,
        row.hasMemberBeenHoused === 1 ? 'housed' : '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [reportRows, search, cardFilter, statusFilter]);

  const filterActive = Boolean(cardFilter || statusFilter || search.trim());

  const applyCardFilter = useCallback((filter: ReportCardFilter, status = '') => {
    setCardFilter(filter);
    setStatusFilter(status);
    window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }, []);

  const clearFilters = useCallback(() => {
    setCardFilter(null);
    setStatusFilter('');
    setSearch('');
  }, []);

  const stats = useMemo(() => {
    const matched = rows.filter((r) => r.caspioExists).length;
    const unmatched = rows.length - matched;
    const housed = reportRows.filter((r) => r.hasMemberBeenHoused === 1).length;
    const byEngagement = reportRows.reduce(
      (acc, row) => {
        if (row.engagementCode !== '') acc[row.engagementCode] = (acc[row.engagementCode] || 0) + 1;
        return acc;
      },
      {} as Record<number, number>
    );
    return { matched, unmatched, housed, byEngagement };
  }, [rows, reportRows]);

  /** Which Caspio Kaiser_Status values feed each stat card (with counts), shown under the cards. */
  const statusMixes = useMemo(() => {
    const mix = (include: (row: MonthlyReportRow) => boolean) => {
      const counts = new Map<string, number>();
      for (const row of reportRows) {
        if (!include(row)) continue;
        const key = row.caspioKaiserStatus.trim() || '(blank)';
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return Array.from(counts.entries())
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count);
    };
    return {
      housed: mix((row) => row.hasMemberBeenHoused === 1),
      pending: mix((row) => row.engagementCode === 1),
      delivering: mix((row) => row.engagementCode === 3),
      discontinued: mix((row) => row.engagementCode === 4),
    };
  }, [reportRows]);

  /** Kaiser_Status mix on the return list — shows exactly why Code 3 / Housed are what they are. */
  const kaiserStatusBreakdown = useMemo(() => {
    const byStatus = new Map<string, { count: number; withRcfe: number; codes: Set<string> }>();
    for (const row of reportRows) {
      const key = row.caspioKaiserStatus.trim() || '(blank)';
      const entry = byStatus.get(key) || { count: 0, withRcfe: 0, codes: new Set<string>() };
      entry.count += 1;
      if (row.rcfeName.trim()) entry.withRcfe += 1;
      entry.codes.add(row.engagementCode === '' ? 'Needs Kaiser_Status' : String(row.engagementCode));
      byStatus.set(key, entry);
    }
    return Array.from(byStatus.entries())
      .map(([status, v]) => ({ status, count: v.count, withRcfe: v.withRcfe, code: Array.from(v.codes).sort().join(', ') }))
      .sort((a, b) => b.count - a.count);
  }, [reportRows]);

  /** Return-list members with no Kaiser_Status in Caspio — staff must enter one so they can be coded correctly. */
  const needsStatusRows = useMemo(() => reportRows.filter((row) => rowNeedsKaiserStatus(row)), [reportRows]);

  const exportFilledWorkbook = useCallback(() => {
    if (!originalWorkbookRef.current) {
      toast({
        title: 'Original MIF required',
        description: 'Upload the original ILS MIF workbook to download the filled RTF (the master list alone has no workbook to fill).',
        variant: 'destructive',
      });
      return;
    }
    if (!reportRows.length) {
      toast({ title: 'Nothing to export', description: 'Load a MIF and build the report first.' });
      return;
    }

    try {
      // Always export the full return list — card/search filters only change what you see on screen.
      const reportValues: IlsRtfRowValues[] = reportRows.map((row) => ({
        mrn: row.memberMrn,
        cin: row.memberMediCalNum,
        engagementCode: row.engagementCode,
        authorizationNumber: row.authorizationNumber,
        outreachMethod: row.outreachMethod,
        providerType: row.providerType,
        dateOfOutreachAttempt: row.dateOfOutreachAttempt,
        contactOutcome: row.caspioKaiserStatus,
        hasMemberBeenHoused: row.hasMemberBeenHoused,
        communitySupportsServicesEndDate: row.authorizationEndT2038,
        rtfProductionDate,
        rtfReportingPeriod,
      }));

      const filled = fillIlsRtfWorkbook(
        originalWorkbookRef.current,
        reportValues,
        rtfTemplateRef.current,
        XLSX
      );

      const blob = new Blob([filled], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      const stamp = new Date().toISOString().slice(0, 10);
      anchor.download = `ILS_MIF_RTF_Filled_${stamp}.xlsx`;
      anchor.click();
      URL.revokeObjectURL(url);

      const uncoded = reportRows.filter((row) => row.engagementCode === '').length;
      toast({
        title: 'Workbook exported',
        description:
          `Filled RTF fields for ${reportValues.length} members. MIF tab unchanged.` +
          (uncoded
            ? ` ${uncoded} member(s) have no Kaiser_Status in Caspio, so their engagement code was left blank — enter their Kaiser_Status and re-export.`
            : ''),
      });
    } catch (error: any) {
      toast({
        title: 'Export failed',
        description: error?.message || 'Could not fill the RTF workbook.',
        variant: 'destructive',
      });
    }
  }, [reportRows, rtfProductionDate, rtfReportingPeriod, toast]);

  if (accessLoading) {
    return (
      <div className="container mx-auto p-6">
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          Checking ILS tools access...
        </div>
      </div>
    );
  }

  if (!canAccessIlsTools) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardHeader>
            <CardTitle>Access Denied</CardTitle>
            <CardDescription>You need ILS tools access to use the monthly MIF RTF report.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">ILS Monthly MIF → RTF</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Pull the latest ILS CS MIF workbook (saved from the MIF Consolidator / previous uploads, RTF tab included),
            match it to the consolidator master list + live Caspio, auto-fill RTF response fields only, then download
            the same workbook with RTF populated. Includes Authorized, Not interested, and Member Died / other
            inactive CalAIM statuses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={loadingMif || loadingNotes || refreshing || autoLoading}
            onClick={() => void pullLatestIlsMif()}
          >
            {loadingMif ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Download className="h-4 w-4 mr-2" />
            )}
            Pull latest ILS MIF
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={loadingMif || loadingNotes || refreshing || autoLoading}
            onClick={() => void loadLatestMasterOnDemand()}
          >
            {refreshing || loadingNotes ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4 mr-2" />
            )}
            Load latest master list
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={(!sourceFileName && !masterOnlyLoaded) || loadingMif || loadingNotes || refreshing || autoLoading}
            onClick={() => void refreshCaspioAndNotes()}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh Caspio + consolidator + notes
          </Button>
          <Button type="button" disabled={!reportRows.length || !sourceFileName} onClick={exportFilledWorkbook}>
            <Download className="h-4 w-4 mr-2" />
            Download filled MIF/RTF
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Original ILS MIF workbook</CardTitle>
          <CardDescription>
            The latest saved ILS MIF loads automatically when you open this page (every workbook uploaded here or in the
            MIF Consolidator is saved). Your report and edits are remembered in this browser, so you can leave and come
            back. You only need to choose a file below for a MIF that hasn&apos;t been uploaded anywhere yet.
            &ldquo;Pull latest ILS MIF&rdquo; re-pulls it on demand; &ldquo;Load latest master list&rdquo; previews the
            report without a workbook. RTF columns come from the workbook&apos;s RTF tab.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input
            type="file"
            accept=".xlsx,.xls,.csv"
            disabled={loadingMif || loadingNotes || refreshing || autoLoading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadMif(file);
              e.currentTarget.value = '';
            }}
          />
          <p className="text-xs text-muted-foreground">
            {autoLoading && !rows.length
              ? 'Loading the latest saved ILS MIF…'
              : loadingMif
              ? 'Loading MIF…'
              : sourceFileName
                ? `Loaded: ${sourceFileName}${
                    rtfTemplateRef.current ? ` · RTF tab: ${rtfTemplateRef.current.sheetName}` : ''
                  }${consolidatorMatchLabel ? ` · ${consolidatorMatchLabel}` : ''}`
                : masterOnlyLoaded
                  ? `Showing latest consolidator master${consolidatorMatchLabel ? ` · ${consolidatorMatchLabel}` : ''} — upload the workbook to download the filled RTF`
                  : 'No MIF loaded yet — click "Pull latest ILS MIF" (or upload a workbook)'}
          </p>
          {restoredAtIso ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                Restored your saved report from {new Date(restoredAtIso).toLocaleString()}
                {autoLoading ? ' · checking for a newer ILS MIF…' : ' · statuses are as of then — use Refresh Caspio to update'}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                disabled={autoLoading || loadingMif || loadingNotes || refreshing}
                onClick={() => void discardSavedWork()}
              >
                Discard saved work &amp; reload
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">On return list</CardTitle>
            <CardDescription>
              Authorized + Not interested + Member Died / inactive · {rows.length} on MIF
              {rows.length > reportRows.length
                ? ` · excluded ${excludedCounts.pending} Pending, ${excludedCounts.notInCaspio} not in Caspio` +
                  (excludedCounts.other > 0 ? `, ${excludedCounts.other} other status` : '')
                : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{reportRows.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Caspio matched</CardTitle>
            <CardDescription>{stats.unmatched} unmatched</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.matched}</div>
          </CardContent>
        </Card>
        {(
          [
            {
              key: 'housed',
              title: 'Has been housed',
              description: 'Cover Sheet status + RCFE_Name',
              count: stats.housed,
            },
            {
              key: 'pending',
              title: 'Pending outreach',
              description: 'Code 1 · T2038 Received, Need First Contact',
              count: stats.byEngagement[1] || 0,
            },
            {
              key: 'delivering',
              title: 'Delivering service',
              description: 'Code 3',
              count: stats.byEngagement[3] || 0,
            },
            {
              key: 'discontinued',
              title: 'Services discontinued',
              description: 'Code 4 · Not interested / Member Died',
              count: stats.byEngagement[4] || 0,
            },
          ] as Array<{
            key: Exclude<ReportCardFilter, 'needsStatus'>;
            title: string;
            description: string;
            count: number;
          }>
        ).map((card) => (
          <Card
            key={card.key}
            className={`cursor-pointer transition-colors hover:border-primary ${
              cardFilter === card.key ? 'border-primary ring-1 ring-primary' : ''
            }`}
            onClick={() => applyCardFilter(card.key)}
          >
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{card.title}</CardTitle>
              <CardDescription>{card.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{card.count}</div>
              <StatusMix
                label="Kaiser_Status — click to filter"
                entries={statusMixes[card.key]}
                activeStatus={cardFilter === card.key ? statusFilter : undefined}
                onSelectStatus={(status) => applyCardFilter(card.key, status)}
              />
            </CardContent>
          </Card>
        ))}
      </div>

      {needsStatusRows.length ? (
        <Card className="border-amber-300 bg-amber-50/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-amber-900">
              {needsStatusRows.length} member{needsStatusRows.length === 1 ? '' : 's'} need a Kaiser_Status in Caspio
            </CardTitle>
            <CardDescription>
              These members have a blank Kaiser_Status, so they are not counted as Pending outreach and no engagement
              code is guessed for them. Members whose CalAIM_Status is Denied, Member Died, Not Interested, Non-Active
              or Closed are already coded 4. Services Discontinued (see RTF code). Enter their Kaiser_Status in Caspio,
              then use Refresh from Caspio to update them.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => applyCardFilter('needsStatus')}
            >
              Show these members in the report
            </Button>
            <div className="max-h-48 overflow-y-auto rounded-md border bg-background">
              <table className="min-w-full text-xs">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-medium">Member</th>
                    <th className="px-3 py-1.5 text-left font-medium">MRN</th>
                    <th className="px-3 py-1.5 text-left font-medium">Caspio Client_ID2</th>
                    <th className="px-3 py-1.5 text-left font-medium">CalAIM status</th>
                    <th className="px-3 py-1.5 text-left font-medium">RCFE</th>
                    <th className="px-3 py-1.5 text-left font-medium">RTF code</th>
                    <th className="px-3 py-1.5 text-right font-medium">Caspio</th>
                  </tr>
                </thead>
                <tbody>
                  {needsStatusRows.map((row) => (
                    <tr key={row.rowId} className="border-t">
                      <td className="px-3 py-1.5 whitespace-nowrap">{memberDisplayName(row)}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{row.memberMrn || '—'}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{row.caspioMatchedClientId2 || '—'}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{row.caspioCalAIMStatus || '—'}</td>
                      <td className="px-3 py-1.5">{row.rcfeName || '—'}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        {row.engagementCode === '' ? (
                          <span className="font-semibold text-amber-700">Blank — needs Kaiser_Status</span>
                        ) : (
                          `${row.engagementCode}. ${CS_ENGAGEMENT_LABELS[row.engagementCode]}`
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={refreshingRowId === row.rowId || !row.caspioMatchedClientId2}
                          onClick={() => void refreshRowFromCaspio(row)}
                        >
                          {refreshingRowId === row.rowId ? (
                            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="mr-1 h-3 w-3" />
                          )}
                          Refresh from Caspio
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {kaiserStatusBreakdown.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Kaiser status breakdown (return list)</CardTitle>
            <CardDescription>
              Code 1 (Pending outreach) = T2038 Received, Need First Contact only (or a blank Kaiser_Status).
              T2038 Not Requested / Doc Collection / Request Ready / Requested are not Code 1. Code 2 = T2038 received, Unreachable. Code 3 (Delivering service) = every other status
              showing activity. Code 4 = Not interested / Member Died / inactive. Has Been Housed = a Cover Sheet
              status (Package Needed / Sent to ILS / Returned from ILS / with H2022 Sent to RCFE) with an RCFE_Name in
              Caspio.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="min-w-full text-xs">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-medium">Kaiser_Status (Caspio)</th>
                    <th className="px-3 py-1.5 text-right font-medium">Members</th>
                    <th className="px-3 py-1.5 text-right font-medium">With RCFE name</th>
                    <th className="px-3 py-1.5 text-left font-medium">Engagement code</th>
                  </tr>
                </thead>
                <tbody>
                  {kaiserStatusBreakdown.map((entry) => (
                    <tr
                      key={entry.status}
                      className="cursor-pointer border-t hover:bg-muted/50"
                      onClick={() => {
                        setCardFilter(null);
                        setStatusFilter(entry.status);
                        window.setTimeout(
                          () => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                          50
                        );
                      }}
                    >
                      <td className="px-3 py-1.5">{entry.status}</td>
                      <td className="px-3 py-1.5 text-right">{entry.count}</td>
                      <td className="px-3 py-1.5 text-right">{entry.withRcfe}</td>
                      <td className="px-3 py-1.5">{entry.code}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">RTF metadata</CardTitle>
          <CardDescription>Applied to every exported RTF row</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground">RTF Production Date (MM/DD/YYYY)</label>
            <Input
              value={rtfProductionDate}
              onChange={(e) => {
                setRtfProductionDate(e.target.value);
                persistRtfMeta({ rtfProductionDate: e.target.value, rtfReportingPeriod });
              }}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Reporting Period (MM/DD/YYYY.MM/DD/YYYY)</label>
            <Input
              value={rtfReportingPeriod}
              onChange={(e) => {
                setRtfReportingPeriod(e.target.value);
                persistRtfMeta({ rtfProductionDate, rtfReportingPeriod: e.target.value });
              }}
            />
          </div>
        </CardContent>
      </Card>

      {notesProgress ? (
        <Card>
          <CardContent className="py-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">Notes progress</span>
              <span>
                {notesProgress.complete}/{notesProgress.total}
              </span>
            </div>
            <div className="h-2 rounded bg-slate-200 overflow-hidden">
              <div
                className="h-2 bg-blue-600"
                style={{
                  width: `${notesProgress.total > 0 ? (notesProgress.complete / notesProgress.total) * 100 : 0}%`,
                }}
              />
            </div>
            <div className="text-xs text-muted-foreground">
              Success: {notesProgress.success} • Failed: {notesProgress.failed}
              {notesProgress.currentMember ? ` • ${notesProgress.currentMember}` : ''}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div ref={previewRef} />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Report preview</CardTitle>
          <CardDescription>
            Provider Type defaults to 2 (non-clinical). Outreach method defaults to 2 (Telephonic). Contact Outcome
            writes the member&apos;s Kaiser status. Has Member Been Housed = 1 for a Cover Sheet status
            (Package Needed / Sent to ILS / Returned from ILS / with H2022 Sent to RCFE) when Caspio has an RCFE_Name.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search member name, MRN, CIN, RCFE, Kaiser status, RTF status (e.g. Pending Outreach, Code 3, housed)…"
          />
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>
              Showing {filteredRows.length} of {reportRows.length} on return list
            </span>
            {cardFilter ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">
                {REPORT_CARD_FILTER_LABELS[cardFilter]}
              </span>
            ) : null}
            {statusFilter ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">Kaiser_Status: {statusFilter}</span>
            ) : null}
            {filterActive ? (
              <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
            <span className="ml-auto">Export always includes the full return list.</span>
          </div>
          <div className="overflow-x-auto rounded-md border">
            <table className="min-w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Member</th>
                  <th className="px-3 py-2 text-left font-medium">MRN</th>
                  <th className="px-3 py-2 text-left font-medium">CalAIM status</th>
                  <th className="px-3 py-2 text-left font-medium">Kaiser status</th>
                  <th className="px-3 py-2 text-left font-medium">RCFE</th>
                  <th className="px-3 py-2 text-left font-medium">Engagement</th>
                  <th className="px-3 py-2 text-left font-medium">Outreach</th>
                  <th className="px-3 py-2 text-left font-medium">Provider</th>
                  <th className="px-3 py-2 text-left font-medium">Housed</th>
                  <th className="px-3 py-2 text-left font-medium">First outreach</th>
                  <th className="px-3 py-2 text-left font-medium">Last contact</th>
                  <th className="px-3 py-2 text-left font-medium">Auth #</th>
                  <th className="px-3 py-2 text-left font-medium">Match</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="px-3 py-8 text-center text-muted-foreground">
                      {reportRows.length > 0
                        ? 'No members match the current filters.'
                        : 'Click “Pull latest ILS MIF” (or upload the original ILS CS MIF workbook) to begin.'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr
                      key={row.rowId}
                      className={`border-t align-top ${rowNeedsKaiserStatus(row) ? 'bg-amber-50' : ''}`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap">{memberDisplayName(row)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{row.memberMrn || '—'}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-xs">{row.caspioCalAIMStatus || '—'}</td>
                      <td className="px-3 py-2 min-w-[180px]">
                        {rowNeedsKaiserStatus(row) ? (
                          <div className="space-y-1">
                            <span className="text-xs font-semibold text-amber-700">Needs Kaiser_Status in Caspio</span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[11px]"
                              disabled={refreshingRowId === row.rowId || !row.caspioMatchedClientId2}
                              onClick={() => void refreshRowFromCaspio(row)}
                            >
                              {refreshingRowId === row.rowId ? (
                                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                              ) : (
                                <RefreshCw className="mr-1 h-3 w-3" />
                              )}
                              Refresh from Caspio
                            </Button>
                          </div>
                        ) : (
                          row.caspioKaiserStatus
                        )}
                      </td>
                      <td className="px-3 py-2 min-w-[120px] text-xs">{row.rcfeName || '—'}</td>
                      <td className="px-3 py-2">
                        <select
                          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                          value={row.engagementCode}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              engagementCode: e.target.value
                                ? (Number(e.target.value) as CsMemberEngagementCode)
                                : '',
                            })
                          }
                        >
                          <option value="">— Needs Kaiser_Status —</option>
                          {(Object.entries(CS_ENGAGEMENT_LABELS) as [string, string][]).map(([code, label]) => (
                            <option key={code} value={code}>
                              {code}. {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                          value={row.outreachMethod}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              outreachMethod: Number(e.target.value) as 1 | 2 | 3,
                            })
                          }
                        >
                          {(Object.entries(OUTREACH_METHOD_LABELS) as [string, string][]).map(([code, label]) => (
                            <option key={code} value={code}>
                              {code}. {label}
                            </option>
                          ))}
                        </select>
                        <Input
                          className="mt-1 h-8 text-xs"
                          value={row.dateOfOutreachAttempt}
                          onChange={(e) => updateRow(row.rowId, { dateOfOutreachAttempt: e.target.value })}
                          placeholder="MM/DD/YYYY"
                        />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-xs">2 — Non-clinical</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {row.hasMemberBeenHoused === 1 ? (
                          <span className="text-green-700">1 — Yes</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 min-w-[200px]">
                        <div className="text-xs text-muted-foreground">{row.firstOutreachDate || '—'}</div>
                        <div className="text-xs line-clamp-3">{row.firstOutreachNote || '—'}</div>
                      </td>
                      <td className="px-3 py-2 min-w-[200px]">
                        <div className="text-xs text-muted-foreground">{row.lastContactDate || '—'}</div>
                        <div className="text-xs line-clamp-3">{row.lastContactNote || '—'}</div>
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          className="h-8 w-28 text-xs"
                          value={row.authorizationNumber}
                          onChange={(e) => updateRow(row.rowId, { authorizationNumber: e.target.value })}
                        />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {row.caspioExists ? (
                          <span className="text-green-700">{row.caspioMatchedBy || 'matched'}</span>
                        ) : (
                          <span className="text-amber-700">Unmatched</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
