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
import { extractIdentitySignals, identityTokenLookupKeys } from '@/lib/member-identity';
import { fetchLatestIlsMifWorkbookFile, saveIlsMifWorkbookCopy } from '@/lib/ils-mif-workbook-client';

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
  engagementCode: CsMemberEngagementCode;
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
      rcfeName: String(member?.RCFE_Name || member?.ispFacilityName || '').trim(),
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
  const kaiserStatus = String(
    mifRow.caspioKaiserStatus || caspioLookup?.kaiserStatus || ''
  ).trim();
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
  const [loadingMif, setLoadingMif] = useState(false);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** True when the report was built from the consolidator's latest master list (no workbook uploaded). */
  const [masterOnlyLoaded, setMasterOnlyLoaded] = useState(false);
  const [notesProgress, setNotesProgress] = useState<NotesProgress | null>(null);
  const [rtfProductionDate, setRtfProductionDate] = useState(defaultRtfProductionDate());
  const [rtfReportingPeriod, setRtfReportingPeriod] = useState(defaultRtfReportingPeriod());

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

  const buildRowsFromAnnotated = useCallback((annotated: IlsMifMasterRow[]) => {
    return annotated.map((row) => {
      const clientId2 = String(row.caspioMatchedClientId2 || '').trim();
      const notes = clientId2 ? notesByClientIdRef.current[clientId2] || [] : [];
      const lookup = clientId2 ? caspioLookupRef.current.get(clientId2) : undefined;
      return buildReportRowFromMif(row, notes, lookup);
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
    async (file: File, options?: { skipSave?: boolean }) => {
      setLoadingMif(true);
      try {
        // Save a copy so "Pull latest ILS MIF" works next time without re-uploading.
        if (!options?.skipSave) void saveIlsMifWorkbookCopy(file);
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
    [buildRowsFromAnnotated, loadConsolidatorLatestMaster, loadNotesForRows, toast]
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
      return;
    }
    setLoadingMif(false);
    await handleUploadMif(file, { skipSave: true });
  }, [handleUploadMif, toast]);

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
  }, [buildRowsFromAnnotated, loadConsolidatorLatestMaster, loadNotesForRows, notesTargetRows, toast]);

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
  }, []);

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
    if (!q) return reportRows;
    return reportRows.filter((row) => {
      const hay = [
        row.memberFirstName,
        row.memberLastName,
        row.memberMrn,
        row.memberMediCalNum,
        row.caspioMatchedClientId2,
        row.caspioKaiserStatus,
        row.rcfeName,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [reportRows, search]);

  const stats = useMemo(() => {
    const matched = rows.filter((r) => r.caspioExists).length;
    const unmatched = rows.length - matched;
    const housed = reportRows.filter((r) => r.hasMemberBeenHoused === 1).length;
    const byEngagement = reportRows.reduce(
      (acc, row) => {
        acc[row.engagementCode] = (acc[row.engagementCode] || 0) + 1;
        return acc;
      },
      {} as Record<number, number>
    );
    return { matched, unmatched, housed, byEngagement };
  }, [rows, reportRows]);

  const exportFilledWorkbook = useCallback(() => {
    if (!originalWorkbookRef.current) {
      toast({
        title: 'Original MIF required',
        description: 'Upload the original ILS MIF workbook to download the filled RTF (the master list alone has no workbook to fill).',
        variant: 'destructive',
      });
      return;
    }
    if (!filteredRows.length) {
      toast({ title: 'Nothing to export', description: 'Load a MIF and build the report first.' });
      return;
    }

    try {
      const reportValues: IlsRtfRowValues[] = filteredRows.map((row) => ({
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

      toast({
        title: 'Workbook exported',
        description: `Filled RTF fields for ${reportValues.length} members. MIF tab unchanged.`,
      });
    } catch (error: any) {
      toast({
        title: 'Export failed',
        description: error?.message || 'Could not fill the RTF workbook.',
        variant: 'destructive',
      });
    }
  }, [filteredRows, rtfProductionDate, rtfReportingPeriod, toast]);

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
            disabled={loadingMif || loadingNotes || refreshing}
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
            disabled={loadingMif || loadingNotes || refreshing}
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
            disabled={(!sourceFileName && !masterOnlyLoaded) || loadingMif || loadingNotes || refreshing}
            onClick={() => void refreshCaspioAndNotes()}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh Caspio + consolidator + notes
          </Button>
          <Button type="button" disabled={!filteredRows.length || !sourceFileName} onClick={exportFilledWorkbook}>
            <Download className="h-4 w-4 mr-2" />
            Download filled MIF/RTF
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Original ILS MIF workbook</CardTitle>
          <CardDescription>
            Click &ldquo;Pull latest ILS MIF&rdquo; to load the most recent saved workbook (every workbook uploaded here or
            in the MIF Consolidator is saved automatically). You only need to choose a file below for a MIF that hasn&apos;t
            been uploaded anywhere yet. &ldquo;Load latest master list&rdquo; previews the report without a workbook. RTF
            columns come from the workbook&apos;s RTF tab.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input
            type="file"
            accept=".xlsx,.xls,.csv"
            disabled={loadingMif || loadingNotes || refreshing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadMif(file);
              e.currentTarget.value = '';
            }}
          />
          <p className="text-xs text-muted-foreground">
            {loadingMif
              ? 'Loading MIF…'
              : sourceFileName
                ? `Loaded: ${sourceFileName}${
                    rtfTemplateRef.current ? ` · RTF tab: ${rtfTemplateRef.current.sheetName}` : ''
                  }${consolidatorMatchLabel ? ` · ${consolidatorMatchLabel}` : ''}`
                : masterOnlyLoaded
                  ? `Showing latest consolidator master${consolidatorMatchLabel ? ` · ${consolidatorMatchLabel}` : ''} — upload the workbook to download the filled RTF`
                  : 'No MIF loaded yet — click "Pull latest ILS MIF" (or upload a workbook)'}
          </p>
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
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Has been housed</CardTitle>
            <CardDescription>RCFE + Final/Placed/H2022</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.housed}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Pending outreach</CardTitle>
            <CardDescription>Code 1</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.byEngagement[1] || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Delivering service</CardTitle>
            <CardDescription>Code 3</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.byEngagement[3] || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Services discontinued</CardTitle>
            <CardDescription>Code 4 · Not interested / Member Died</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.byEngagement[4] || 0}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">RTF metadata</CardTitle>
          <CardDescription>Applied to every exported RTF row</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground">RTF Production Date (MM/DD/YYYY)</label>
            <Input value={rtfProductionDate} onChange={(e) => setRtfProductionDate(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Reporting Period (MM/DD/YYYY.MM/DD/YYYY)</label>
            <Input value={rtfReportingPeriod} onChange={(e) => setRtfReportingPeriod(e.target.value)} />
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

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Report preview</CardTitle>
          <CardDescription>
            Provider Type defaults to 2 (non-clinical). Outreach method defaults to 2 (Telephonic). Contact Outcome
            writes the member&apos;s Kaiser status. Has Member Been Housed = 1 when RCFE is set and status is Final-
            Member at RCFE, Placed, or On H2022 Revisits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, MRN, CIN, RCFE, Kaiser status…"
          />
          <div className="overflow-x-auto rounded-md border">
            <table className="min-w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Member</th>
                  <th className="px-3 py-2 text-left font-medium">MRN</th>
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
                    <td colSpan={12} className="px-3 py-8 text-center text-muted-foreground">
                      Click &ldquo;Pull latest ILS MIF&rdquo; (or upload the original ILS CS MIF workbook) to begin.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.rowId} className="border-t align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{memberDisplayName(row)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{row.memberMrn || '—'}</td>
                      <td className="px-3 py-2 min-w-[180px]">{row.caspioKaiserStatus || '—'}</td>
                      <td className="px-3 py-2 min-w-[120px] text-xs">{row.rcfeName || '—'}</td>
                      <td className="px-3 py-2">
                        <select
                          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                          value={row.engagementCode}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              engagementCode: Number(e.target.value) as CsMemberEngagementCode,
                            })
                          }
                        >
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
