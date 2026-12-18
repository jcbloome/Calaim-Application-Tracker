import type { ConsolidatorState } from './components/use-consolidator-state';
import { ConsolidationRunSummary, DeclinedMemberRecord, NorthernDeclineBatchMember, NorthernDeclineBatchRecord, buildIlsMifDedupeKey } from './components/consolidator-types';
import { ILS_DECISION_CC, ILS_DECISION_TO } from '@/lib/ils-decision-email';
import { ILS_MIF_AUDIT_COLLECTION, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, ILS_MIF_DECLINED_COLLECTION, ILS_MIF_MASTER_COLLECTION, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION, ILS_MIF_REMOVED_COLLECTION, ILS_MIF_UPLOADED_FILES_COLLECTION, IlsMifMasterRow, IlsMifUploadedFileRecord, compareMifFileNamesByGeneratedDate, extractMifGeneratedDateKey, formatMifGeneratedDateLabel, mergeFreshIlsMifUploadIntoRows, resolveIlsMifAuthorizationFields, sortMifFileNamesByGeneratedDate, withResolvedIlsMifMasterRowDate } from '@/lib/ils-mif-parse';
import { type QuerySnapshot, collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { collectPossibleDeclinedDocIds, firestoreValueToIso, formatIsoLocal, pickLatestIso } from './components/consolidator-helpers';
import { useEffect, useMemo } from 'react';
import { useFirestore } from '@/firebase';

export function useConsolidatorRunsView({ state, firestore }: { state: ConsolidatorState; firestore: ReturnType<typeof useFirestore> }) {
  const { mifDateSortDesc, runs, uploadedFiles, sourceFiles, setMifDateSortDesc, setRemovedKeys, setAuditEvents, setRuns, setDeclinedMembers, setDeclinedKeys, setSelectedDeclinedMemberIds, setDeclinedCaspioStatusById, setNorthernDeclineBatches, setUploadedFiles, setUploadDateWarnings, setMasterListCreatedAtIso, setLastCaspioCheckAtIso, masterListCreatedAtIso, lastCaspioCheckAtIso, rows, setSpreadsheetDuplicateLines, setRows, setHasCheckedCaspio, setLastMatchedLabel, filter, setFilter, setSelected } = state;

  const mifDateSortDirection: 'asc' | 'desc' = mifDateSortDesc ? 'desc' : 'asc';

  const latestConsolidationRun = runs[0] || null;
  const latestRunMifFiles = useMemo(
    () => sortMifFileNamesByGeneratedDate(latestConsolidationRun?.sourceFiles || [], mifDateSortDirection),
    [latestConsolidationRun, mifDateSortDirection]
  );

  const sortedUploadedFiles = useMemo(() => {
    const sorted = [...uploadedFiles].sort((a, b) =>
      compareMifFileNamesByGeneratedDate(a.fileName, b.fileName)
    );
    return mifDateSortDesc ? sorted.reverse() : sorted;
  }, [uploadedFiles, mifDateSortDesc]);

  const sortedSessionFiles = useMemo(
    () => sortMifFileNamesByGeneratedDate(sourceFiles, mifDateSortDirection),
    [sourceFiles, mifDateSortDirection]
  );

  const toggleMifDateSort = () => setMifDateSortDesc((prev) => !prev);

  const loadRunsAndDeclined = async () => {
    if (!firestore) return;
    try {
      const [runsSnap, declinedSnap, uploadsSnap, metaSnap, removedSnap, auditSnap] = await Promise.all([
        getDocs(
          query(collection(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION), orderBy('createdAtIso', 'desc'), limit(25))
        ),
        getDocs(
          query(collection(firestore, ILS_MIF_DECLINED_COLLECTION), orderBy('declinedAtIso', 'desc'), limit(500))
        ),
        getDocs(
          query(collection(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION), orderBy('uploadedAtIso', 'desc'), limit(200))
        ),
        getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta')),
        getDocs(query(collection(firestore, ILS_MIF_REMOVED_COLLECTION), limit(2000))),
        getDocs(query(collection(firestore, ILS_MIF_AUDIT_COLLECTION), orderBy('atIso', 'desc'), limit(40))),
      ]);

      let declineBatchesSnap: QuerySnapshot | null = null;
      try {
        declineBatchesSnap = await getDocs(
          query(
            collection(firestore, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION),
            orderBy('sentAtIso', 'desc'),
            limit(100)
          )
        );
      } catch (error) {
        console.warn('Unable to load northern decline batch log (deploy firestore rules if needed):', error);
      }
      const nextRemoved = new Set<string>();
      removedSnap.forEach((docSnap) => {
        nextRemoved.add(docSnap.id);
        const dedupeKey = String(docSnap.data()?.dedupeKey || '').trim();
        if (dedupeKey) nextRemoved.add(dedupeKey);
      });
      setRemovedKeys(nextRemoved);

      const nextAudit: Array<{
        id: string;
        action: string;
        summary: string;
        atIso: string;
        actor: string;
        details: Record<string, unknown>;
      }> = [];
      auditSnap.forEach((docSnap) => {
        const data = (docSnap.data() || {}) as Record<string, unknown>;
        const {
          action,
          summary,
          atIso,
          actor,
          atServer: _atServer,
          ...rest
        } = data;
        nextAudit.push({
          id: docSnap.id,
          action: String(action || ''),
          summary: String(summary || ''),
          atIso: String(atIso || ''),
          actor: String(actor || ''),
          details: rest,
        });
      });
      setAuditEvents(nextAudit);

      const nextRuns: ConsolidationRunSummary[] = [];
      runsSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        nextRuns.push({
          id: docSnap.id,
          createdAtIso: String(data.createdAtIso || ''),
          label: String(data.label || docSnap.id),
          sourceFiles: Array.isArray(data.sourceFiles) ? data.sourceFiles.map(String) : [],
          totals: {
            total: Number(data?.totals?.total || 0),
            unique: Number(data?.totals?.unique || 0),
            caspio: Number(data?.totals?.caspio || 0),
            duplicates: Number(data?.totals?.duplicates || 0),
            incomplete: Number(data?.totals?.incomplete || 0),
            northern: Number(data?.totals?.northern || 0),
          },
          newMemberCount: Number(data.newMemberCount || data?.totals?.unique || 0),
          memberCount: Number(data.memberCount || data?.totals?.total || 0),
          caspioMemberCount: Number(data.caspioMemberCount || data?.totals?.caspio || 0),
          northernMemberCount: Number(data.northernMemberCount || data?.totals?.northern || 0),
          declinedMemberCount: Number(data.declinedMemberCount || 0),
        });
      });
      setRuns(nextRuns);

      const nextDeclined: DeclinedMemberRecord[] = [];
      const keys = new Set<string>();
      declinedSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const record: DeclinedMemberRecord = {
          id: docSnap.id,
          memberFirstName: String(data.memberFirstName || ''),
          memberLastName: String(data.memberLastName || ''),
          memberMrn: String(data.memberMrn || ''),
          memberCounty: String(data.memberCounty || ''),
          memberMediCalNum: String(data.memberMediCalNum || ''),
          memberDob: String(data.memberDob || ''),
          clientId2: String(data.clientId2 || data.caspioMatchedClientId2 || ''),
          dedupeKey: String(data.dedupeKey || ''),
          sourceFileName: String(data.sourceFileName || ''),
          sourceType: String(data.sourceType || (data.bulkDecline ? 'mif_consolidator_bulk' : '')),
          declinedAtIso: String(data.declinedAtIso || ''),
          emailSubject: String(data.emailSubject || ''),
          emailBodyText: String(data.emailBodyText || ''),
          customText: String(data.customText || ''),
          actedByEmail: String(data.actedByEmail || ''),
          to: Array.isArray(data.to) ? data.to.map(String) : [...ILS_DECISION_TO],
          cc: Array.isArray(data.cc) ? data.cc.map(String) : [...ILS_DECISION_CC],
        };
        nextDeclined.push(record);
        collectPossibleDeclinedDocIds(record).forEach((id) => keys.add(id));
        // Keep consolidator northern filters keyed by raw memberKey as well.
        const rawKey = buildIlsMifDedupeKey({
          clientId2: record.clientId2,
          memberMrn: record.memberMrn,
          memberMediCalNum: record.memberMediCalNum,
          memberFirstName: record.memberFirstName,
          memberLastName: record.memberLastName,
          memberDob: record.memberDob,
        });
        if (rawKey) keys.add(rawKey);
      });
      setDeclinedMembers(nextDeclined);
      setDeclinedKeys(keys);
      setSelectedDeclinedMemberIds((prev) => {
        const next: Record<string, boolean> = {};
        nextDeclined.forEach((row) => {
          if (prev[row.id]) next[row.id] = true;
        });
        return next;
      });
      setDeclinedCaspioStatusById((prev) => {
        const next: Record<string, { inCaspio: boolean; label: string }> = {};
        nextDeclined.forEach((row) => {
          if (prev[row.id]) next[row.id] = prev[row.id];
        });
        return next;
      });

      const nextBatches: NorthernDeclineBatchRecord[] = [];
      declineBatchesSnap?.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const members: NorthernDeclineBatchMember[] = Array.isArray(data.members)
          ? data.members.map((member: any) => ({
              memberFirstName: String(member?.memberFirstName || ''),
              memberLastName: String(member?.memberLastName || ''),
              memberMrn: String(member?.memberMrn || ''),
              memberCounty: String(member?.memberCounty || ''),
              memberMediCalNum: String(member?.memberMediCalNum || ''),
              dedupeKey: String(member?.dedupeKey || ''),
            }))
          : [];
        nextBatches.push({
          id: docSnap.id,
          sentAtIso: String(data.sentAtIso || ''),
          subject: String(data.subject || data.emailSubject || ''),
          emailBodyText: String(data.emailBodyText || ''),
          customText: String(data.customText || ''),
          memberCount: Number(data.memberCount || members.length || 0),
          members,
          actedByEmail: String(data.actedByEmail || ''),
          to: Array.isArray(data.to) ? data.to.map(String) : [...ILS_DECISION_TO],
          cc: Array.isArray(data.cc) ? data.cc.map(String) : [...ILS_DECISION_CC],
          runId: String(data.runId || ''),
        });
      });
      setNorthernDeclineBatches(nextBatches);

      const nextUploads: IlsMifUploadedFileRecord[] = [];
      uploadsSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        nextUploads.push({
          id: docSnap.id,
          fileName: String(data.fileName || docSnap.id),
          uploadedAtIso: String(data.uploadedAtIso || ''),
          rowCount: Number(data.rowCount || 0),
          uploadedBy: String(data.uploadedBy || ''),
          runId: String(data.runId || ''),
          mifDateKey: String(data.mifDateKey || extractMifGeneratedDateKey(data.fileName || '')),
          mifDateLabel:
            String(data.mifDateLabel || '') ||
            formatMifGeneratedDateLabel(String(data.mifDateKey || extractMifGeneratedDateKey(data.fileName || ''))),
        });
      });
      setUploadedFiles(nextUploads);
      if (!nextUploads.length) setUploadDateWarnings([]);

      const metaData = metaSnap.exists() ? metaSnap.data() || {} : {};
      setMasterListCreatedAtIso(
        pickLatestIso(metaData.updatedAt, metaData.updatedAtServer, metaData.latestRunAtIso, nextRuns[0]?.createdAtIso)
      );
      setLastCaspioCheckAtIso(firestoreValueToIso(metaData.lastCaspioCheckAtIso));
    } catch (error) {
      console.warn('Failed to load consolidator history:', error);
    }
  };

  useEffect(() => {
    void loadRunsAndDeclined();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firestore]);

  const lastMifUpload = useMemo((): IlsMifUploadedFileRecord | null => {
    let latestMs = 0;
    let latest: IlsMifUploadedFileRecord | null = null;
    for (const file of uploadedFiles) {
      const iso = String(file.uploadedAtIso || '').trim();
      if (!iso) continue;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms) || ms < latestMs) continue;
      // Prefer newer upload time; if equal, keep the first seen (list is often desc-sorted).
      if (ms === latestMs && latest) continue;
      latestMs = ms;
      latest = file;
    }
    return latest;
  }, [uploadedFiles]);
  const lastMifUploadedAtIso = String(lastMifUpload?.uploadedAtIso || '').trim();
  const lastMifUploadedFileName = String(lastMifUpload?.fileName || '').trim();
  const lastMifUploadedRowCount = Number(lastMifUpload?.rowCount || 0);
  const lastMifUploadedLabel = useMemo(() => {
    if (!lastMifUploadedAtIso) return '';
    try {
      return new Date(lastMifUploadedAtIso).toLocaleString();
    } catch {
      return lastMifUploadedAtIso;
    }
  }, [lastMifUploadedAtIso]);
  const lastMifUploadedSummary = useMemo(() => {
    if (!lastMifUploadedLabel) return '';
    const name = lastMifUploadedFileName || 'Unknown MIF file';
    const members =
      Number.isFinite(lastMifUploadedRowCount) && lastMifUploadedRowCount > 0
        ? ` · ${lastMifUploadedRowCount} member${lastMifUploadedRowCount === 1 ? '' : 's'}`
        : '';
    return `${name} · ${lastMifUploadedLabel}${members}`;
  }, [lastMifUploadedFileName, lastMifUploadedLabel, lastMifUploadedRowCount]);
  const masterListUpdatedLabel = useMemo(
    () => formatIsoLocal(masterListCreatedAtIso),
    [masterListCreatedAtIso]
  );
  const lastCaspioCheckLabel = useMemo(
    () => formatIsoLocal(lastCaspioCheckAtIso),
    [lastCaspioCheckAtIso]
  );
  const rawMembersAcrossUploadedMifs = useMemo(
    () => uploadedFiles.reduce((sum, file) => sum + (Number(file.rowCount) || 0), 0),
    [uploadedFiles]
  );

  const mergeParsedRows = (incoming: IlsMifMasterRow[]) => {
    const { masterRows, spreadsheetDuplicateLines: duplicateLines } = mergeFreshIlsMifUploadIntoRows(
      rows,
      incoming
    );
    setSpreadsheetDuplicateLines(duplicateLines);
    setRows(masterRows.map((row) => withResolvedIlsMifMasterRowDate({ ...row, ...resolveIlsMifAuthorizationFields(row) })));
    setHasCheckedCaspio(false);
    setLastMatchedLabel('');
    if (filter === 'new' || filter === 'caspio' || filter === 'status-updates' || filter === 'not-in-caspio' || filter === 'caspio-pending' || filter === 'duplicates') {
      setFilter('all');
    }
    setSelected((prev) => {
      const next = { ...prev };
      masterRows.forEach((row) => {
        if (next[row.rowId] === undefined) {
          next[row.rowId] = false;
        }
      });
      return next;
    });
    return masterRows;
  };

  return {
    mifDateSortDirection,
    latestConsolidationRun,
    latestRunMifFiles,
    sortedUploadedFiles,
    sortedSessionFiles,
    toggleMifDateSort,
    loadRunsAndDeclined,
    lastMifUpload,
    lastMifUploadedAtIso,
    lastMifUploadedFileName,
    lastMifUploadedRowCount,
    lastMifUploadedLabel,
    lastMifUploadedSummary,
    masterListUpdatedLabel,
    lastCaspioCheckLabel,
    rawMembersAcrossUploadedMifs,
    mergeParsedRows,
  };
}
