// Create Application: load new members from the shared MIF master list.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useSearchParams } from 'next/navigation';
import type { useFirestore, useUser, } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { useEffect } from 'react';
import { KaiserIlsImportRow } from './components/kaiser-ils-import-helpers';
import { getDocs, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, ILS_MIF_RUN_MEMBERS_SUBCOLLECTION, ILS_MIF_DECLINED_COLLECTION, ILS_MIF_REMOVED_COLLECTION, ILS_MIF_MASTER_COLLECTION, buildIlsMifDedupeKey, isIlsMifRowSouthernNotInCaspio, type IlsMifMasterRow, isIlsMifCreateAppCandidate, isNorthernCounty, normalizeIlsMifCalAimStatus } from '@/lib/ils-mif-parse';
import { loadCreateAppExcludedDedupeKeys, markIlsMifMemberPushedToCaspio, clearIlsMifMemberStaleCaspioFlag } from '@/lib/ils-mif-consolidator-sync';
import { buildDeclinedKeySet, buildRemovedKeySet, isServedCountyForDeclineExemption } from '@/lib/ils-create-app-declined';
import { type SkeletonNeedsCaspioPushRow } from './components/create-application-types';
import { addIlsMifAuditDoc } from '@/lib/log-change-event';
import type { CreateAppState } from './use-create-app-state';
import type { useCreateAppIlsImport } from './use-create-app-ils-import';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppMifNewParams = {
  state: CreateAppState;
  ilsImport: ReturnType<typeof useCreateAppIlsImport>;
  searchParams: NonNullable<ReturnType<typeof useSearchParams>> | URLSearchParams;
  toast: Toast;
  firestore: ReturnType<typeof useFirestore>;
  user: ReturnType<typeof useUser>['user'];
};

export function useCreateAppMifNew({ state, ilsImport, searchParams, toast, firestore, user }: UseCreateAppMifNewParams) {
  const {
    intakeType,
    kaiserIlsPath,
    setIlsImportRows,
    setIlsImportSelected,
    setPickedIlsRowId,
    consolidatorRuns,
    selectedConsolidatorRunId,
    setSelectedConsolidatorRunId,
    createAppLoadedRunId,
    setCreateAppLoadedRunId,
    setCreateAppLoadedAtIso,
    setIsLoadingCreateAppMifList,
    beginCaspioExistingCheck,
    endCaspioExistingCheck,
    createAppAutoLoadStartedRef,
    setCreateAppLoadSkipStats,
    setSkeletonNeedsCaspioPushRows,
  } = state;
  const {
    loadSharedMasterMemberRows,
    annotateRowsWithCaspioExists,
    verifySkeletonExistsInCaspio,
    applyIlsRowsFromConsolidator,
    loadConsolidatorRunsForCreate,
  } = ilsImport;

useEffect(() => {
    if (intakeType !== 'kaiser_auth_received_via_ils') return;
    void loadConsolidatorRunsForCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intakeType, firestore]);

  // Pull from MIF should show the live master count, not the saved run total.
  useEffect(() => {
    if (intakeType !== 'kaiser_auth_received_via_ils') return;
    if (kaiserIlsPath !== 'pull_from_mif') return;
    if (!firestore) return;
    if (createAppLoadedRunId || createAppAutoLoadStartedRef.current) return;
    createAppAutoLoadStartedRef.current = true;
    void loadNewMembersFromMifMasterList(undefined, { silent: true, preferLatest: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intakeType, kaiserIlsPath, firestore, createAppLoadedRunId]);

  const loadNewMembersFromMifMasterList = async (
    runId?: string,
    options?: { silent?: boolean; preferLatest?: boolean }
  ): Promise<KaiserIlsImportRow[]> => {
    if (!firestore) {
      if (!options?.silent) {
        toast({ variant: 'destructive', title: 'Firestore unavailable' });
      }
      return [];
    }
    setIsLoadingCreateAppMifList(true);
    beginCaspioExistingCheck();
    try {
      const runs = await loadConsolidatorRunsForCreate();
      const latestRunId = String(runs[0]?.id || '').trim();
      let preferredRunId = String(runId || '').trim();
      if (options?.preferLatest || !preferredRunId) {
        if (options?.preferLatest && latestRunId) {
          preferredRunId = latestRunId;
        } else if (!preferredRunId) {
          preferredRunId = String(
            selectedConsolidatorRunId || createAppLoadedRunId || searchParams.get('consolidatorRunId') || latestRunId || ''
          ).trim();
        }
      } else {
        preferredRunId = String(
          preferredRunId || selectedConsolidatorRunId || createAppLoadedRunId || searchParams.get('consolidatorRunId') || ''
        ).trim();
      }
      if (!preferredRunId) {
        if (!options?.silent) {
          toast({
            title: 'No consolidation run yet',
            description: 'Save a dated run in ILS MIF Consolidator, then refresh this filtered Create App list.',
          });
        }
        return [];
      }
      setSelectedConsolidatorRunId(preferredRunId);

      // Latest Create App refresh uses the shared master, same as consolidator Load Latest.
      // A dated run snapshot can omit master members that are still not in Caspio.
      const useSharedMaster = !latestRunId || preferredRunId === latestRunId;
      const [memberSnapInitial, declinedSnap, removedSnap, createAppExcludedKeys] = await Promise.all([
        useSharedMaster
          ? Promise.resolve(null)
          : getDocs(
              collection(
                firestore,
                ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                preferredRunId,
                ILS_MIF_RUN_MEMBERS_SUBCOLLECTION
              )
            ),
        getDocs(collection(firestore, ILS_MIF_DECLINED_COLLECTION)),
        getDocs(collection(firestore, ILS_MIF_REMOVED_COLLECTION)),
        loadCreateAppExcludedDedupeKeys(firestore),
      ]);

      const declinedKeys = buildDeclinedKeySet(declinedSnap);
      const removedKeys = buildRemovedKeySet(removedSnap);

      let usedRunSnapshot = !useSharedMaster;
      const memberDocs: Array<{ id: string; data: any }> = [];
      if (useSharedMaster) {
        const masterRows = await loadSharedMasterMemberRows();
        masterRows.forEach((row) => {
          memberDocs.push({ id: String(row.rowId || ''), data: row });
        });
      } else if (memberSnapInitial) {
        memberSnapInitial.forEach((docSnap) => {
          memberDocs.push({ id: docSnap.id, data: docSnap.data() });
        });
        if (!memberDocs.length) {
          usedRunSnapshot = false;
          const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
          masterSnap.forEach((docSnap) => {
            if (docSnap.id === '_meta') return;
            memberDocs.push({ id: docSnap.id, data: docSnap.data() });
          });
        }
      }

      const skeletonByKey = new Map<string, string>();
      if (usedRunSnapshot) {
        const masterSnap = await getDocs(
          query(collection(firestore, ILS_MIF_MASTER_COLLECTION), where('skeletonApplicationId', '>', ''))
        );
        masterSnap.forEach((docSnap) => {
          if (docSnap.id === '_meta') return;
          const data = docSnap.data() || {};
          const skeletonId = String(data.skeletonApplicationId || '').trim();
          if (!skeletonId) return;
          const remember = (key: string) => {
            if (key && !skeletonByKey.has(key)) skeletonByKey.set(key, skeletonId);
          };
          remember(docSnap.id);
          remember(String(data.dedupeKey || '').trim());
          remember(
            buildIlsMifDedupeKey({
              clientId2: String(data.clientId2 || ''),
              memberMrn: String(data.memberMrn || ''),
              memberMediCalNum: String(data.memberMediCalNum || ''),
              memberFirstName: String(data.memberFirstName || ''),
              memberLastName: String(data.memberLastName || ''),
              memberDob: String(data.memberDob || ''),
              memberAddress: '',
              memberZip: '',
              authorizationNumberT2038: '',
            })
              .replace(/[\/#?[\]]/g, '_')
              .slice(0, 700)
          );
        });
      }

      const rows: KaiserIlsImportRow[] = [];
      const snapshotCaspioRowIds = new Set<string>();
      const skeletonAwaitingPush: SkeletonNeedsCaspioPushRow[] = [];
      let skippedDeclined = 0;
      let skippedRemoved = 0;
      let skippedCreateAppExcluded = 0;
      let skippedSkeleton = 0;
      let skippedInCaspio = 0;
      let skippedOther = 0;
      memberDocs.forEach((docSnap) => {
        if (docSnap.id === '_meta') return;
        const data = docSnap.data as any;
        if (!data?.memberFirstName || !data?.memberLastName) return;
        if (!usedRunSnapshot && !useSharedMaster && String(data.runId || '') !== preferredRunId) return;

        const dedupeKey = buildIlsMifDedupeKey({
          clientId2: String(data.clientId2 || ''),
          memberMrn: String(data.memberMrn || ''),
          memberMediCalNum: String(data.memberMediCalNum || ''),
          memberFirstName: String(data.memberFirstName || ''),
          memberLastName: String(data.memberLastName || ''),
          memberDob: String(data.memberDob || ''),
          memberAddress: '',
          memberZip: '',
          authorizationNumberT2038: '',
        }).replace(/[\/#?[\]]/g, '_').slice(0, 700);

        const mergeStatus = String(data.mergeStatus || 'unique');
        const snapshotCaspioExists =
          Boolean(data.caspioExists) || mergeStatus === 'already_in_caspio';
        // Snapshot Caspio flags are often stale. Live checks below decide the real match.
        const caspioOtherPlanExists = Boolean(data.caspioOtherPlanExists);
        const skeletonApplicationId = String(
          data.skeletonApplicationId ||
            skeletonByKey.get(dedupeKey) ||
            skeletonByKey.get(docSnap.id) ||
            ''
        ).trim();
        const memberCounty = String(data.memberCounty || '');
        let isDeclined =
          declinedKeys.has(docSnap.id) || (dedupeKey ? declinedKeys.has(dedupeKey) : false);
        if (isDeclined && isServedCountyForDeclineExemption(data.memberCounty, data.memberCity)) {
          isDeclined = false;
        }

        // Southern / Sacramento rows that already have a skeleton still need a live Caspio check.
        // A saved "in Caspio" flag must not hide them from the push list.
        const mergeStatusForLiveCheck =
          mergeStatus === 'already_in_caspio' ? 'unique' : mergeStatus;
        if (
          skeletonApplicationId &&
          !isDeclined &&
          isIlsMifRowSouthernNotInCaspio({
            mergeStatus: mergeStatusForLiveCheck as IlsMifMasterRow['mergeStatus'],
            caspioExists: false,
            caspioOtherPlanExists,
            memberCounty,
          })
        ) {
          skeletonAwaitingPush.push({
            skeletonApplicationId,
            memberFirstName: String(data.memberFirstName || ''),
            memberLastName: String(data.memberLastName || ''),
            memberMrn: String(data.memberMrn || ''),
            memberMediCalNum: String(data.memberMediCalNum || ''),
            memberCounty,
            memberDob: String(data.memberDob || ''),
            clientId2: String(data.clientId2 || ''),
            snapshotSaidInCaspio: snapshotCaspioExists,
          });
        }

        // Same rules as consolidator Send → Create App (unique + incomplete / missing CIN).
        // Ignore the saved Caspio flag here; the live check drops members who are actually in Caspio.
        if (
          !isIlsMifCreateAppCandidate(
            {
              mergeStatus: mergeStatusForLiveCheck as IlsMifMasterRow['mergeStatus'],
              caspioExists: false,
              skeletonApplicationId,
              caspioOtherPlanExists,
            },
            isDeclined
          )
        ) {
          if (skeletonApplicationId) skippedSkeleton += 1;
          else if (isDeclined) skippedDeclined += 1;
          else if (snapshotCaspioExists) skippedInCaspio += 1;
          else skippedOther += 1;
          return;
        }
        if (snapshotCaspioExists && isNorthernCounty(memberCounty)) {
          skippedInCaspio += 1;
          return;
        }
        if (removedKeys.has(docSnap.id) || (dedupeKey && removedKeys.has(dedupeKey))) {
          skippedRemoved += 1;
          return;
        }
        if (
          createAppExcludedKeys.has(docSnap.id) ||
          (dedupeKey && createAppExcludedKeys.has(dedupeKey))
        ) {
          skippedCreateAppExcluded += 1;
          return;
        }
        if (snapshotCaspioExists) snapshotCaspioRowIds.add(String(data.rowId || docSnap.id));

        rows.push({
          rowId: String(data.rowId || docSnap.id),
          sourceType: 'spreadsheet',
          sourceFileName: String(data.sourceFileName || 'MIF Master List'),
          memberFirstName: String(data.memberFirstName || ''),
          memberLastName: String(data.memberLastName || ''),
          memberMrn: String(data.memberMrn || ''),
          memberMediCalNum: String(data.memberMediCalNum || ''),
          memberSex: String(data.memberSex || ''),
          clientId2: String(data.clientId2 || ''),
          memberAddress: String(data.memberAddress || ''),
          memberCity: String(data.memberCity || ''),
          memberZip: String(data.memberZip || ''),
          memberState: String(data.memberState || ''),
          memberCounty: String(data.memberCounty || ''),
          memberDob: String(data.memberDob || ''),
          memberPhone: String(data.memberPhone || ''),
          memberEmail: String(data.memberEmail || ''),
          contactPhone: String(data.contactPhone || ''),
          contactEmail: String(data.contactEmail || ''),
          referringOrganization: String(data.referringOrganization || ''),
          emergencyContactName: String(data.emergencyContactName || ''),
          emergencyContactRelationship: String(data.emergencyContactRelationship || ''),
          emergencyContactPhone: String(data.emergencyContactPhone || ''),
          emergencyContactEmail: String(data.emergencyContactEmail || '')
            .trim()
            .toLowerCase(),
          careManagerName: String(data.careManagerName || ''),
          careManagerPhone: String(data.careManagerPhone || ''),
          careManagerEmail: String(data.careManagerEmail || ''),
          eligibilityCheckStatus: 'Pending',
          authorizationNumberT2038: String(data.authorizationNumberT2038 || ''),
          authorizationStartT2038: String(data.authorizationStartT2038 || ''),
          authorizationEndT2038: String(data.authorizationEndT2038 || ''),
          kaiserStatus: '',
          dateReceivedRequestForAuthorization: String(data.dateReceivedRequestForAuthorization || ''),
          dateOfReferralAuthorizationDecision: String(data.dateOfReferralAuthorizationDecision || ''),
          cptCode: '',
          diagnosticCode: '',
          assignedStaffId: '',
          assignedStaffName: '',
          createStatus: 'idle',
          pushStatus: 'idle',
          deleteStatus: 'idle',
          statusNote: String(data.statusNote || ''),
          applicationId: '',
          pushedClientId2: '',
          caspioExists: false,
          caspioMatchLabel: String(data.caspioMatchLabel || ''),
          caspioMatchedClientId2: String(data.caspioMatchedClientId2 || data.clientId2 || ''),
          caspioMatchedBy: (data.caspioMatchedBy as KaiserIlsImportRow['caspioMatchedBy']) || '',
          caspioCalAIMStatus: normalizeIlsMifCalAimStatus(data.caspioCalAIMStatus || data.CalAIM_Status || ''),
          needsAuthorizedUpdate: false,
          mifMasterExists: true,
          mifMasterMatchLabel: `${String(data.memberLastName || '').trim()}, ${String(data.memberFirstName || '').trim()}`.trim(),
          mifMasterMatchedBy: 'name',
          extraAdminNotes: String(data.extraAdminNotes || ''),
        });
      });
      // Verify skeletons against Kaiser cache (live refresh often 429s) + targeted Caspio lookup.
      // Snapshot caspioExists is frequently stale after a push outside Create App / before re-check.
      let skeletonStillNeedPush = skeletonAwaitingPush;
      let liveClearedSkeletonCaspio = 0;
      if (skeletonAwaitingPush.length) {
        try {
          const probes: KaiserIlsImportRow[] = skeletonAwaitingPush.map((s) => ({
            rowId: s.skeletonApplicationId,
            sourceType: 'spreadsheet',
            sourceFileName: 'Skeleton Caspio verify',
            memberFirstName: s.memberFirstName,
            memberLastName: s.memberLastName,
            memberMrn: s.memberMrn,
            memberMediCalNum: s.memberMediCalNum,
            memberSex: '',
            clientId2: '',
            memberAddress: '',
            memberCity: '',
            memberZip: '',
            memberState: '',
            memberCounty: s.memberCounty,
            memberDob: String(s.memberDob || ''),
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
            eligibilityCheckStatus: 'Pending',
            authorizationNumberT2038: '',
            authorizationStartT2038: '',
            authorizationEndT2038: '',
            kaiserStatus: '',
            dateReceivedRequestForAuthorization: '',
            dateOfReferralAuthorizationDecision: '',
            cptCode: '',
            diagnosticCode: '',
            assignedStaffId: '',
            assignedStaffName: '',
            createStatus: 'idle',
            pushStatus: 'idle',
            deleteStatus: 'idle',
            statusNote: '',
            applicationId: s.skeletonApplicationId,
            pushedClientId2: '',
            caspioExists: false,
            caspioMatchLabel: '',
            caspioMatchedClientId2: '',
            caspioMatchedBy: '',
            caspioCalAIMStatus: '',
            needsAuthorizedUpdate: false,
            mifMasterExists: true,
            mifMasterMatchLabel: '',
            mifMasterMatchedBy: '',
            extraAdminNotes: '',
          }));
          const annotatedSkeletons = await annotateRowsWithCaspioExists(probes);
          const stillNeedAfterCache: SkeletonNeedsCaspioPushRow[] = [];
          for (let i = 0; i < annotatedSkeletons.length; i += 1) {
            const annotated = annotatedSkeletons[i];
            const original = skeletonAwaitingPush[i];
            const identityMatch =
              Boolean(annotated?.caspioExists) &&
              (annotated?.caspioMatchedBy === 'mrn' || annotated?.caspioMatchedBy === 'medi_cal');
            if (identityMatch) {
              liveClearedSkeletonCaspio += 1;
              if (firestore) {
                try {
                  await markIlsMifMemberPushedToCaspio(firestore, {
                    memberFirstName: original.memberFirstName,
                    memberLastName: original.memberLastName,
                    memberMrn: original.memberMrn,
                    memberMediCalNum: original.memberMediCalNum,
                    memberDob: String(original.memberDob || ''),
                    clientId2:
                      String(annotated.caspioMatchedClientId2 || original.clientId2 || '').trim(),
                    consolidatorRunId: preferredRunId,
                    applicationId: original.skeletonApplicationId,
                    actor: user?.email || user?.uid || '',
                  });
                } catch (flagError) {
                  console.warn('Failed to mark skeleton as in Caspio after cache match:', flagError);
                }
              }
              continue;
            }
            stillNeedAfterCache.push(original);
          }

          // Targeted Caspio lookup for leftovers (Linda Biddle: MCP_CIN holds MRN; full refresh 429s).
          const stillNeed: SkeletonNeedsCaspioPushRow[] = [];
          for (const original of stillNeedAfterCache) {
            const targeted = await verifySkeletonExistsInCaspio({ ...original, clientId2: '' });
            const isKaiser =
              !targeted.mco ||
              String(targeted.mco).toLowerCase().includes('kaiser');
            if (targeted.exists && isKaiser) {
              liveClearedSkeletonCaspio += 1;
              if (firestore) {
                try {
                  await markIlsMifMemberPushedToCaspio(firestore, {
                    memberFirstName: original.memberFirstName,
                    memberLastName: original.memberLastName,
                    memberMrn: original.memberMrn,
                    memberMediCalNum: original.memberMediCalNum,
                    memberDob: String(original.memberDob || ''),
                    clientId2: String(targeted.clientId2 || original.clientId2 || '').trim(),
                    consolidatorRunId: preferredRunId,
                    applicationId: original.skeletonApplicationId,
                    actor: user?.email || user?.uid || '',
                  });
                } catch (flagError) {
                  console.warn(
                    'Failed to mark skeleton as in Caspio after targeted match:',
                    flagError
                  );
                }
              }
              continue;
            }
            if (targeted.exists && !isKaiser) {
              // Other-plan Caspio hit — not a Kaiser "still need push" skeleton.
              liveClearedSkeletonCaspio += 1;
              continue;
            }
            if (original.snapshotSaidInCaspio && firestore) {
              try {
                await clearIlsMifMemberStaleCaspioFlag(firestore, {
                  memberFirstName: original.memberFirstName,
                  memberLastName: original.memberLastName,
                  memberMrn: original.memberMrn,
                  memberMediCalNum: original.memberMediCalNum,
                  memberDob: String(original.memberDob || ''),
                  clientId2: String(original.clientId2 || ''),
                  consolidatorRunId: preferredRunId,
                });
              } catch (flagError) {
                console.warn('Failed to clear stale Caspio flag for skeleton row:', flagError);
              }
            }
            stillNeed.push(original);
          }
          skeletonStillNeedPush = stillNeed;
        } catch (liveSkeletonError) {
          console.warn('Live Caspio check for skeleton list failed:', liveSkeletonError);
        }
      }
      skeletonStillNeedPush.sort((a, b) => {
        const last = a.memberLastName.localeCompare(b.memberLastName, undefined, {
          sensitivity: 'base',
        });
        if (last !== 0) return last;
        return a.memberFirstName.localeCompare(b.memberFirstName, undefined, {
          sensitivity: 'base',
        });
      });
      setSkeletonNeedsCaspioPushRows(skeletonStillNeedPush);
      // Card "already have skeleton" = live remaining (snapshot can overcount people already in Caspio).
      const skeletonStillNeedCount = skeletonStillNeedPush.length;
      const inCaspioCountForStats = skippedInCaspio + liveClearedSkeletonCaspio;
      if (!rows.length) {
        setCreateAppLoadedRunId(preferredRunId);
        setCreateAppLoadedAtIso(new Date().toISOString());
        setCreateAppLoadSkipStats({
          skippedSkeleton: skeletonStillNeedCount,
          skippedInCaspio: inCaspioCountForStats,
        });
        if (options?.silent) {
          setIlsImportRows([]);
          setIlsImportSelected({});
          setPickedIlsRowId('');
          toast({
            title: 'Picker updated',
            description: `No remaining members in this run${
              skeletonStillNeedCount || skippedDeclined || skippedRemoved || skippedCreateAppExcluded || inCaspioCountForStats || skippedOther || liveClearedSkeletonCaspio
                ? ` (excluded ${skeletonStillNeedCount} skeleton(s) awaiting Caspio push, ${inCaspioCountForStats} in Caspio${liveClearedSkeletonCaspio ? ` incl. ${liveClearedSkeletonCaspio} cleared by live check` : ''}, ${skippedDeclined} decline(s), ${skippedRemoved} removal(s), ${skippedCreateAppExcluded} Create App hide(s)${skippedOther ? `, ${skippedOther} other` : ''})`
                : ''
            }.`,
          });
          return [];
        }
        toast({
          title: 'No master-list members left',
          description: skippedDeclined || skippedRemoved || skeletonStillNeedCount || skippedCreateAppExcluded || inCaspioCountForStats || skippedOther
            ? `That run has no remaining Create App members after excluding ${skeletonStillNeedCount} skeleton(s) awaiting Caspio push, ${inCaspioCountForStats} already in Caspio${liveClearedSkeletonCaspio ? ` (${liveClearedSkeletonCaspio} cleared by live Caspio check)` : ''}, ${skippedDeclined} decline(s), ${skippedRemoved} removal(s), and ${skippedCreateAppExcluded} Create App hide(s).`
            : 'That consolidation run has no members left to load. Save a dated run in ILS MIF Consolidator first.',
        });
        return [];
      }
      setCreateAppLoadedRunId(preferredRunId);
      setCreateAppLoadedAtIso(new Date().toISOString());
      setCreateAppLoadSkipStats({
        skippedSkeleton: skeletonStillNeedCount,
        skippedInCaspio: inCaspioCountForStats,
      });
      const selectedRun = consolidatorRuns.find((run) => run.id === preferredRunId);
      if (!options?.silent) {
        try {
          await addIlsMifAuditDoc(firestore, {
            action: 'create_app_load',
            summary: `Loaded ${rows.length} member(s) not in Caspio into Create Application from ${preferredRunId}`,
            atIso: new Date().toISOString(),
            atServer: serverTimestamp(),
            actor: user?.email || user?.uid || '',
            runId: preferredRunId,
            count: rows.length,
            skippedDeclined,
            skippedRemoved,
            skippedCreateAppExcluded,
            skippedSkeleton,
            skippedInCaspio,
            skippedOther,
          });
        } catch (auditError) {
          console.warn('Create App MIF audit write failed:', auditError);
        }
      }
      const appliedRows = await applyIlsRowsFromConsolidator(
        rows,
        `ILS MIF Run ${
          selectedRun?.createdAtIso
            ? new Date(selectedRun.createdAtIso).toLocaleString()
            : preferredRunId
        }`,
        {
          skippedDeclined: skippedDeclined + skippedRemoved + skippedSkeleton + skippedCreateAppExcluded + skippedInCaspio + skippedOther,
          silent: Boolean(options?.silent),
          runId: preferredRunId,
        }
      );
      if (firestore && snapshotCaspioRowIds.size) {
        const stillOpen = appliedRows.filter(
          (row) => snapshotCaspioRowIds.has(row.rowId) && !row.caspioExists
        );
        await Promise.all(
          stillOpen.map(async (row) => {
            try {
              await clearIlsMifMemberStaleCaspioFlag(firestore, {
                memberFirstName: row.memberFirstName,
                memberLastName: row.memberLastName,
                memberMrn: row.memberMrn,
                memberMediCalNum: row.memberMediCalNum,
                memberDob: row.memberDob,
                clientId2: row.clientId2,
                consolidatorRunId: preferredRunId,
              });
            } catch (flagError) {
              console.warn('Failed to clear stale Caspio flag after live miss:', flagError);
            }
          })
        );
      }
      return appliedRows;
    } catch (error: any) {
      if (!options?.silent) {
        toast({
          variant: 'destructive',
          title: 'Unable to load MIF master list',
          description: String(error?.message || 'Unknown error'),
        });
      } else {
        console.warn('Silent consolidator picker refresh failed:', error);
      }
      return [];
    } finally {
      setIsLoadingCreateAppMifList(false);
      endCaspioExistingCheck();
    }
  };

  return {
    loadNewMembersFromMifMasterList,
  };
}
