import type { IspState } from './use-isp-state';
import type { useIspDerived } from './use-isp-derived';
import { ActiveIntake, AnswerMap, DEFAULT_RN_EMAIL, KaiserMember, StaffOption, buildAssignmentInviteActivity, buildBlankAnswers, clean, clientIdOf, formatMembersCacheSyncLabel, isMembersCacheStale, isRnVisitNeededStatus, isUsableSwEmail, parseSwPortalSupportFiles, readMembersCacheLastSyncAt, resolveKaiserStatusValue, toMmDdYyyy, toName } from './components/isp-workflow-helpers';
import { applyAlftPlanIdFromMrn, applyIspAlftLockedFieldDefaults } from '@/lib/isp-alft-field-rules';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { formatAlftSexValue } from '@/lib/alft-proper-case';
import { friendlyCaspioError } from '@/lib/caspio-error-message';
import { formatKaiserMembersFetchError } from '@/lib/fetch-kaiser-members';
import { parseMedListAttachment } from '@/components/alft/AlftMedListUpload';
import { useCallback, useEffect } from 'react';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

export function useIspDataLoaders({ state, derived, toast, user, firestore, intakeIdFromQuery }: { state: IspState; derived: ReturnType<typeof useIspDerived>; toast: ReturnType<typeof useToast>['toast']; user: ReturnType<typeof useUser>['user']; firestore: ReturnType<typeof useFirestore>; intakeIdFromQuery: string }) {
  const { setStaffOptions, setIlsVerifierStaffOptions, setRnOptions, setRnUid, setFirstReviewerUid, setSentToIlsVerifierUid, setActiveIntake, setConfirmEdits, setFormerSwImportMode, setCompletedPdfImportDone, setLastDownloadName, setLastDownloadedAt, setAnswers, setShowForm, setMedListAttachment, setSocialWorkerName, setSocialWorkerEmail, setSelectedClientId, setDownloadLogs, selectedClientId, activeIntake, autoStaleSyncInFlightRef, syncMembersCacheFromCaspioRef, setIsLoadingMembers, setMembers, setLastLoadedLabel, setLastFirestoreSyncLabel, setIsSyncingMembersCache, setLastCaspioRefreshLabel, setAssessorType, loadCaspioFieldPreviewRef, setIsLoadingPreview, setPreviewError, assessorType, visitLocationSourceRef, assessmentPurposeRef, setPrefillDataSource, setPreviewMemberId, setCaspioSourcePreview, setResolvedPreview, setConfirmedSw, setSocialWorkerSwId, setSocialWorkerCounty, setMemberCounty, setSwPortalActive, setAssessorCaspioRole, setCaspioFilledIds, rnOptions, setSwPortalSupportFiles, setConfirmedClinicalUploads, setAssignmentActivity, setSentToIlsManual, setSentToIlsDate, setSentToIlsSource, setSentToIlsVerifiedByName, setSentToIlsVerifiedByEmail, setSentToIlsVerifiedAtIso } = state;
  const { selectedMember, getIdToken, applyVisitLocationToPreview } = derived;

  useEffect(() => {
    if (!firestore) return;
    let cancelled = false;
    const loadStaff = async () => {
      try {
        const [adminRolesSnap, superAdminRolesSnap, usersSnap, reviewSettingsSnap] = await Promise.all([
          getDocs(collection(firestore, 'roles_admin')).catch(() => null),
          getDocs(collection(firestore, 'roles_super_admin')).catch(() => null),
          getDocs(collection(firestore, 'users')).catch(() => null),
          getDoc(doc(firestore, 'system_settings', 'review_notifications')).catch(() => null),
        ]);
        const adminIds = new Set((adminRolesSnap?.docs || []).map((d) => d.id));
        const superAdminIds = new Set((superAdminRolesSnap?.docs || []).map((d) => d.id));
        const users = (usersSnap?.docs || []).map((d) => ({ uid: d.id, ...(d.data() as any) }));
        const reviewRecipients = ((reviewSettingsSnap?.exists() ? reviewSettingsSnap.data()?.recipients : {}) ||
          {}) as Record<string, any>;

        const isAlftIspReviewer = (uid: string, email: string) => {
          const keys = [uid, uid.toLowerCase(), email, email.toLowerCase()].filter(Boolean);
          for (const key of keys) {
            const rec = reviewRecipients[key];
            if (!rec) continue;
            if (Boolean(rec.alftReviewer || rec.alft)) return true;
          }
          return false;
        };

        const options: StaffOption[] = users
          .map((u: any) => {
            const uid = clean(u.uid) || clean(u.id);
            const email = clean(u.email).toLowerCase();
            const first = clean(u.firstName);
            const last = clean(u.lastName);
            const display = clean(u.displayName);
            const label = first || last ? `${first} ${last}`.trim() : display || email || uid;
            const role = superAdminIds.has(uid) ? 'Super Admin' : adminIds.has(uid) ? 'Admin' : 'Staff';
            return {
              uid,
              email,
              label,
              role,
              isRn: Boolean(u.isRnStaff) || email === DEFAULT_RN_EMAIL,
              isAlftIspReviewer: isAlftIspReviewer(uid, email),
            };
          })
          .filter((o) => Boolean(o.uid && o.email))
          .sort((a, b) => a.label.localeCompare(b.label));
        if (cancelled) return;

        const ispReviewers = options.filter((o) => o.isAlftIspReviewer);
        // First-review dropdown: only staff flagged ALFT ISP Reviewer in Staff Management.
        setStaffOptions(ispReviewers);
        setIlsVerifierStaffOptions(options);
        const rns = options.filter((o) => o.isRn);
        setRnOptions(rns.length ? rns : options.filter((o) => o.email === DEFAULT_RN_EMAIL));
        const leslie = options.find((o) => o.email === DEFAULT_RN_EMAIL);
        if (leslie) setRnUid((prev) => prev || leslie.uid);
        const preferredReviewer =
          ispReviewers.find((o) => o.uid === user?.uid) ||
          ispReviewers[0] ||
          null;
        if (preferredReviewer) setFirstReviewerUid((prev) => prev || preferredReviewer.uid);
        const self = options.find((o) => o.uid === user?.uid);
        if (self) setSentToIlsVerifierUid((prev) => prev || self.uid);
      } catch {
        // ignore
      }
    };
    void loadStaff();
    return () => {
      cancelled = true;
    };
  }, [firestore, user?.uid]);

  const loadIntakeById = useCallback(
    async (intakeId: string) => {
      if (!firestore || !intakeId) return;
      const snap = await getDoc(doc(firestore, 'standalone_upload_submissions', intakeId));
      if (!snap.exists()) return;
      const data = snap.data() as any;
      const intake: ActiveIntake = { id: snap.id, ...data };
      setActiveIntake(intake);
      setConfirmEdits(false);
      if (Boolean(data?.formerSwImportMode || data?.departedSwCompletedIsp)) {
        setFormerSwImportMode(true);
      }
      const sourceLabelLower = clean(data?.sourceLabel).toLowerCase();
      if (
        sourceLabelLower.includes('completed pdf') ||
        sourceLabelLower.includes('departed sw')
      ) {
        setCompletedPdfImportDone(true);
      }
      const lastName =
        clean((data as any)?.alftLastDownloadFileName) ||
        clean((data as any)?.alftLastDownloadName);
      const lastAt =
        clean((data as any)?.alftStaffDownloadedAt) ||
        (typeof (data as any)?.alftStaffDownloadedAt?.toDate === 'function'
          ? (data as any).alftStaffDownloadedAt.toDate().toISOString()
          : '');
      if (lastName) setLastDownloadName(lastName.endsWith('.pdf') ? lastName : `${lastName}.pdf`);
      if (lastAt) setLastDownloadedAt(lastAt);
      if (data?.alftForm?.exactPacketAnswers) {
        setAnswers(
          applyAlftPlanIdFromMrn(
            { ...buildBlankAnswers(), ...(data.alftForm.exactPacketAnswers as AnswerMap) },
            clean(data?.medicalRecordNumber) || clean(selectedMember?.memberMrn)
          ) as AnswerMap
        );
        setShowForm(true);
      }
      setMedListAttachment(parseMedListAttachment(data?.alftForm?.medListAttachment));
      if (clean(data?.uploaderName)) setSocialWorkerName(clean(data.uploaderName));
      if (clean(data?.uploaderEmail)) setSocialWorkerEmail(clean(data.uploaderEmail));
      if (clean(data?.memberId)) setSelectedClientId(clean(data.memberId));
      if (clean(data?.alftStaffUid)) setFirstReviewerUid(clean(data.alftStaffUid));
      if (clean(data?.alftRnUid)) setRnUid(clean(data.alftRnUid));
    },
    [firestore]
  );

  const loadIntakeForMember = useCallback(
    async (memberId: string) => {
      if (!firestore || !memberId) {
        setActiveIntake(null);
        return;
      }
      const snap = await getDocs(
        query(
          collection(firestore, 'standalone_upload_submissions'),
          where('memberId', '==', memberId),
          where('toolCode', '==', 'ALFT'),
          limit(10)
        )
      ).catch(() => null);
      const docs = snap?.docs || [];
      if (!docs.length) {
        setActiveIntake(null);
        return;
      }
      const sorted = [...docs].sort((a, b) => {
        const aMs = Number((a.data() as any)?.updatedAt?.toMillis?.() || 0);
        const bMs = Number((b.data() as any)?.updatedAt?.toMillis?.() || 0);
        return bMs - aMs;
      });
      await loadIntakeById(sorted[0].id);
    },
    [firestore, loadIntakeById]
  );

  const loadDownloadLogs = useCallback(
    async (opts?: { intakeId?: string; memberId?: string }) => {
      try {
        const token = await getIdToken();
        const params = new URLSearchParams({ limit: '50' });
        if (opts?.intakeId) params.set('intakeId', opts.intakeId);
        if (opts?.memberId) params.set('memberId', opts.memberId);
        const res = await fetch(`/api/alft/download-log?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body?.success) setDownloadLogs(Array.isArray(body.logs) ? body.logs : []);
      } catch {
        setDownloadLogs([]);
      }
    },
    [getIdToken]
  );

  useEffect(() => {
    if (intakeIdFromQuery) void loadIntakeById(intakeIdFromQuery);
  }, [intakeIdFromQuery, loadIntakeById]);

  useEffect(() => {
    const memberId = clean(selectedClientId);
    // Only load existing ISP after an intentional selection (or deep link) — not on list autoload.
    if (!memberId || !selectedMember) {
      setActiveIntake(null);
      return;
    }
    void loadIntakeForMember(memberId);
  }, [selectedClientId, selectedMember, loadIntakeForMember]);

  useEffect(() => {
    void loadDownloadLogs({
      intakeId: activeIntake?.id,
      memberId: selectedMember ? clientIdOf(selectedMember) : undefined,
    });
  }, [activeIntake?.id, selectedMember, loadDownloadLogs]);

  const fetchMembers = async (opts?: {
    clientId2?: string;
    source?: 'cache' | 'caspio';
    skipStaleCheck?: boolean;
    quiet?: boolean;
  }) => {
    const requestedClientId2 = clean(opts?.clientId2);
    const source = opts?.source || (requestedClientId2 ? 'caspio' : 'cache');

    // Avoid serving a stale Firestore cache (Chrome bfcache / old tab / skipped sync).
    if (source === 'cache' && !opts?.skipStaleCheck) {
      const { stale, lastSyncAt } = await isMembersCacheStale();
      if (stale) {
        if (autoStaleSyncInFlightRef.current) return;
        autoStaleSyncInFlightRef.current = true;
        try {
          toast({
            title: 'Members cache is stale',
            description: lastSyncAt
              ? `Firestore last updated ${new Date(lastSyncAt).toLocaleString()}. Refreshing Kaiser members from Caspio…`
              : 'No recent Firestore update found. Refreshing Kaiser members from Caspio…',
          });
          await syncMembersCacheFromCaspioRef.current();
        } finally {
          autoStaleSyncInFlightRef.current = false;
        }
        return;
      }
    }

    setIsLoadingMembers(true);
    const controller = new AbortController();
    const timeoutId =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), source === 'caspio' ? 180_000 : 120_000)
        : undefined;
    try {
      const params = new URLSearchParams();
      if (source === 'caspio') {
        params.set('source', 'caspio');
        params.set('refresh', '1');
      } else params.set('source', 'cache');
      if (requestedClientId2) params.set('clientId2', requestedClientId2);
      // Bust Chrome HTTP cache even when Cache-Control is ignored on soft navigations.
      params.set('_', String(Date.now()));
      const response = await fetch(`/api/kaiser-members?${params.toString()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success) throw new Error(String(data?.error || 'Failed to load members'));
      const loadedMembers = Array.isArray(data.members) ? (data.members as KaiserMember[]) : [];
      setMembers((prev) => {
        if (!requestedClientId2) return loadedMembers;
        const next = [...prev];
        loadedMembers.forEach((incoming) => {
          const id = clientIdOf(incoming);
          const idx = next.findIndex((m) => clientIdOf(m) === id);
          if (idx >= 0) next[idx] = incoming;
          else next.push(incoming);
        });
        return next;
      });
      setLastLoadedLabel(new Date().toLocaleString());
      const cacheSyncAt = await readMembersCacheLastSyncAt();
      const cacheLabel = formatMembersCacheSyncLabel(cacheSyncAt);
      if (cacheLabel) setLastFirestoreSyncLabel(cacheLabel);
      // Keep selection only when this fetch targeted a specific member (deep link / refresh one).
      // Do not auto-select the first Kaiser member — that opens SW banner + existing ISP on autoload.
      if (requestedClientId2) {
        setSelectedClientId((prev) => prev || requestedClientId2);
      }
      const rnNeeded = loadedMembers.filter((m) =>
        isRnVisitNeededStatus(resolveKaiserStatusValue(m))
      ).length;
      if (!opts?.quiet) {
        toast({
          title: 'Members loaded from Firestore',
          description: cacheLabel
            ? `${loadedMembers.length} Kaiser members in cache (${rnNeeded} RN Visit Needed). Last Firestore update: ${cacheLabel}.`
            : `${loadedMembers.length} Kaiser members from Firestore cache (${rnNeeded} RN Visit Needed).`,
          className: 'bg-green-100 text-green-900 border-green-200',
        });
      } else if (!requestedClientId2 && loadedMembers.length > 0 && rnNeeded === 0) {
        toast({
          title: 'No RN Visit Needed in cache',
          description: `Loaded ${loadedMembers.length} Kaiser members, but none have Kaiser_Status “RN Visit Needed”. Click Refresh from Caspio or switch the filter to All.`,
        });
      }
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Unable to load members',
        description: formatKaiserMembersFetchError(error, {
          context: source === 'caspio' ? 'live Caspio members' : 'Kaiser members cache',
          retryAction:
            source === 'caspio'
              ? 'click Refresh from Caspio again, and confirm npm run dev is running'
              : 'click Load, Refresh from Caspio, or restart npm run dev if the page cannot reach the API',
        }),
      });
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      setIsLoadingMembers(false);
    }
  };

  const syncMembersCacheFromCaspio = async () => {
    // Full Kaiser roster so any member can be opened; use the RN Visit Needed filter in the UI when needed.
    const SYNC_TIMEOUT_MS = 270_000;
    const controller = new AbortController();
    const timeoutId =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS)
        : undefined;
    try {
      setIsSyncingMembersCache(true);
      toast({
        title: 'Refreshing from Caspio…',
        description:
          'Updating all Kaiser members in Firestore (usually 1–2 minutes). Use the RN Visit Needed filter afterward if you want that subset.',
      });
      const idToken = await getIdToken();
      const response = await fetch(`/api/caspio/members-cache/sync?_=${Date.now()}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
        body: JSON.stringify({
          idToken,
          mode: 'full',
          mcoFilter: ['Kaiser'],
        }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({} as any));
      if (!response.ok || !data?.success) {
        const platformHint =
          response.status === 503 || response.status === 504
            ? ' App Hosting timed out or ran out of memory during Caspio refresh. Try Refresh from Caspio again, or use Refresh from Caspio on the selected member for a live pull.'
            : '';
        throw new Error(String(data?.error || `HTTP ${response.status}`) + platformHint);
      }

      // Prefer the run timestamp (when this refresh finished) for the visible “last refreshed” label.
      const syncAtLabel =
        formatMembersCacheSyncLabel(String(data?.lastSyncAt || '')) || new Date().toLocaleString();
      setLastFirestoreSyncLabel(syncAtLabel);
      setLastCaspioRefreshLabel(new Date().toLocaleString());

      toast({
        title: 'Refreshed from Caspio',
        description: `Kaiser members: fetched ${Number(data?.fetched || 0)} · updated ${Number(
          data?.upserted || 0
        )}. Last refreshed: ${new Date().toLocaleString()}.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });

      await fetchMembers({ source: 'cache', skipStaleCheck: true, quiet: true });

      // Selected member checklist / SW from live Caspio (separate from cache sync success).
      const selectedId = clean(selectedClientId);
      if (selectedId) {
        setAssessorType('msw');
        const previewOk = await loadCaspioFieldPreviewRef.current(selectedId, selectedMember, {
          preferLive: true,
          assessorTypeOverride: 'msw',
        });
        if (previewOk) {
          toast({
            title: 'Selected member refreshed',
            description: 'Required fields / SW contacts updated from live Caspio (MSW default).',
            className: 'bg-green-100 text-green-900 border-green-200',
          });
        } else {
          toast({
            variant: 'destructive',
            title: 'Cache synced, live preview failed',
            description:
              'Kaiser list was refreshed, but live Caspio field preview did not finish. Use Refresh from Caspio on the member panel.',
          });
        }
      }
    } catch (error: any) {
      const timedOut =
        (error instanceof DOMException && error.name === 'AbortError') ||
        String(error?.name || '') === 'AbortError' ||
        /aborted|abort/i.test(String(error?.message || ''));
      const friendly = friendlyCaspioError(error, 'Could not refresh Kaiser members from Caspio.');
      toast({
        variant: 'destructive',
        title: timedOut
          ? 'Refresh timed out'
          : friendly.unavailable
            ? 'Caspio temporarily unavailable'
            : 'Caspio refresh failed',
        description: timedOut
          ? 'Kaiser refresh took too long. Try Refresh from Caspio again, or refresh a single member from the checklist.'
          : friendly.message,
      });
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      setIsSyncingMembersCache(false);
    }
  };
  syncMembersCacheFromCaspioRef.current = syncMembersCacheFromCaspio;

  const loadCaspioFieldPreview = useCallback(
    async (
      memberIdRaw: string,
      memberOverride?: KaiserMember | null,
      options?: { preferLive?: boolean; assessorTypeOverride?: 'msw' | 'rn' }
    ): Promise<boolean> => {
      const memberId = clean(memberIdRaw);
      if (!memberId) return false;
      setIsLoadingPreview(true);
      setPreviewError('');
      // ISP Workflow must use live Caspio by default — Firestore caspio_members_cache
      // often lags behind Caspio edits and falsely blocks prefill on "missing" fields.
      const preferLive = options?.preferLive !== false;
      const effectiveAssessorType = options?.assessorTypeOverride || assessorType;
      const controller = new AbortController();
      const timeoutId =
        typeof window !== 'undefined'
          ? window.setTimeout(() => controller.abort(), preferLive ? 90_000 : 45_000)
          : undefined;
      try {
        const idToken = await getIdToken();
        const response = await fetch('/api/alft/prefill/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            idToken,
            memberId,
            preferLive,
            ...(visitLocationSourceRef.current
              ? { visitLocationSource: visitLocationSourceRef.current }
              : {}),
            ...(assessmentPurposeRef.current
              ? { assessmentPurpose: assessmentPurposeRef.current }
              : {}),
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.ok) throw new Error(String(body?.error || 'Could not load Caspio fields'));

        const resolved = (body.resolved || {}) as Record<string, string>;
        const source = (body.source || {}) as Record<string, unknown>;
        const dataSource = clean(body.dataSource) || clean((source as any).__dataSource);
        setPrefillDataSource(dataSource);
        setPreviewMemberId(memberId);
        setCaspioSourcePreview(source);
        const socialWorker = (body.socialWorker || {}) as {
          name?: string | null;
          email?: string | null;
          swId?: string | null;
          county?: string | null;
          memberCounty?: string | null;
          portalActive?: boolean;
          emailSource?: string | null;
          inMswTable?: boolean;
          inRnTable?: boolean;
          caspioRole?: 'msw' | 'rn' | 'both' | 'unknown';
          caspioRoleLabel?: string;
          caspioTableLabel?: string;
        };
        const assignedRnFromCaspio = (body.assignedRn || {}) as {
          name?: string | null;
          email?: string | null;
          rnId?: string | null;
          county?: string | null;
          portalActive?: boolean;
          inMswTable?: boolean;
          inRnTable?: boolean;
          caspioRole?: 'msw' | 'rn' | 'both' | 'unknown';
          caspioRoleLabel?: string;
          caspioTableLabel?: string;
        };
        const cleanedResolved: Record<string, string> = {};
        Object.entries(resolved).forEach(([key, value]) => {
          const cleaned = clean(value);
          if (!cleaned) return;
          cleanedResolved[key] = cleaned;
        });
        if (!cleanedResolved.p1_member_name && memberOverride) {
          cleanedResolved.p1_member_name = toName(memberOverride);
        }

        const useRnAssessor = effectiveAssessorType === 'rn';
        const swName = useRnAssessor
          ? clean(assignedRnFromCaspio.name) ||
            clean(source.RN_Assigned) ||
            clean(source.RN_Name) ||
            clean(source.assignedRnName) ||
            ''
          : clean(socialWorker.name) ||
            clean(cleanedResolved.p1_assessor_name) ||
            clean(source.Social_Worker_Assigned) ||
            clean(source.social_worker_assigned);
        // Invite destination: SW_email for MSW, RN roster / portal email for RN override.
        const swEmailFromCaspio = useRnAssessor
          ? (isUsableSwEmail(assignedRnFromCaspio.email) && clean(assignedRnFromCaspio.email)) ||
            (isUsableSwEmail(source.RN_email) && clean(source.RN_email)) ||
            (isUsableSwEmail(source.assignedRnEmail) && clean(source.assignedRnEmail)) ||
            ''
          : (isUsableSwEmail(socialWorker.email) && clean(socialWorker.email)) ||
            (isUsableSwEmail(source.SW_email) && clean(source.SW_email)) ||
            (isUsableSwEmail(source.SW_Email) && clean(source.SW_Email)) ||
            (isUsableSwEmail(source.Social_Worker_Email) && clean(source.Social_Worker_Email)) ||
            '';
        const swCounty = useRnAssessor
          ? clean(assignedRnFromCaspio.county) || clean(source.assignedRnCounty) || ''
          : clean(socialWorker.county) ||
            clean(source.assignedSwCounty) ||
            clean(source.SW_County) ||
            '';
        const nextMemberCounty =
          clean(body.memberCounty) ||
          clean(socialWorker.memberCounty) ||
          clean(source.Member_County) ||
          clean(source.memberCounty) ||
          (memberOverride ? clean(memberOverride.memberCounty) : '') ||
          '';

        // Keep Social Worker / Assessor green in the Caspio checklist when Caspio returns SW/RN.
        if (swName && !cleanedResolved.p1_assessor_name) {
          cleanedResolved.p1_assessor_name = swName;
        }
        if (memberOverride && !cleanedResolved.p1_mrn && clean(memberOverride.memberMrn)) {
          cleanedResolved.p1_mrn = clean(memberOverride.memberMrn);
        }
        Object.assign(
          cleanedResolved,
          applyAlftPlanIdFromMrn(cleanedResolved, memberOverride ? clean(memberOverride.memberMrn) : '')
        );

        const previewForUi = applyVisitLocationToPreview(
          cleanedResolved,
          source,
          visitLocationSourceRef.current,
          assessmentPurposeRef.current
        );
        setResolvedPreview(previewForUi);
        // Preserve name/email when Caspio returns blanks so a clinical refresh
        // does not wipe a confirmed SW or force re-confirm.
        if (swName) setSocialWorkerName(swName);
        if (swEmailFromCaspio) {
          setSocialWorkerEmail((prev) => {
            const prevNorm = clean(prev).toLowerCase();
            const nextNorm = swEmailFromCaspio.toLowerCase();
            if (prevNorm && nextNorm && prevNorm !== nextNorm) {
              setConfirmedSw(false);
            }
            return swEmailFromCaspio;
          });
        }
        setSocialWorkerSwId(
          clean(useRnAssessor ? assignedRnFromCaspio.rnId : socialWorker.swId) || ''
        );
        if (swCounty) setSocialWorkerCounty(swCounty);
        setMemberCounty(nextMemberCounty);
        setSwPortalActive(
          useRnAssessor
            ? typeof assignedRnFromCaspio.portalActive === 'boolean'
              ? assignedRnFromCaspio.portalActive
              : null
            : typeof socialWorker.portalActive === 'boolean'
              ? socialWorker.portalActive
              : null
        );

        const roleSource = useRnAssessor ? assignedRnFromCaspio : socialWorker;
        const roleName = useRnAssessor
          ? clean(assignedRnFromCaspio.name) || swName
          : clean(socialWorker.name) || swName;
        const roleEmail = useRnAssessor
          ? (isUsableSwEmail(assignedRnFromCaspio.email) && clean(assignedRnFromCaspio.email)) ||
            swEmailFromCaspio
          : (isUsableSwEmail(socialWorker.email) && clean(socialWorker.email)) || swEmailFromCaspio;
        if (roleName || roleEmail || roleSource.caspioRole) {
          setAssessorCaspioRole({
            name: roleName,
            email: roleEmail,
            inMswTable: Boolean(roleSource.inMswTable),
            inRnTable: Boolean(roleSource.inRnTable),
            caspioRole: roleSource.caspioRole || 'unknown',
            caspioRoleLabel: clean(roleSource.caspioRoleLabel) || 'Unknown',
            caspioTableLabel:
              clean(roleSource.caspioTableLabel) || 'Not found in Caspio MSW/RN tables',
          });
        } else {
          setAssessorCaspioRole(null);
        }

        // Show ALFT tool immediately with Caspio-ready fields highlighted in green.
        const filledIds = Object.keys(previewForUi).filter((key) => Boolean(clean(previewForUi[key])));
        setAnswers((prev) => {
          const next = { ...prev };
          for (const [key, value] of Object.entries(previewForUi)) {
            const cleaned = clean(value);
            if (!cleaned) continue;
            if (key === 'p1_dob' || key === 'p1_referral_date') {
              next[key] = toMmDdYyyy(cleaned);
            } else if (key === 'p1_sex') {
              next[key] = formatAlftSexValue(cleaned);
            } else {
              next[key] = cleaned;
            }
          }
          if (swName) next.p1_assessor_name = swName;
          return applyAlftPlanIdFromMrn(
            applyIspAlftLockedFieldDefaults(next),
            memberOverride ? clean(memberOverride.memberMrn) : ''
          );
        });
        setCaspioFilledIds(filledIds);
        setShowForm(true);

        if (firestore) {
          const assignmentSnap = await getDoc(doc(firestore, 'alft_assignments', memberId)).catch(() => null);
          const assignment = assignmentSnap?.exists() ? (assignmentSnap.data() as any) : null;
          if (assignment) {
            // Only fall back to assignment email when Caspio SW_email is missing and saved email is real.
            if (!swEmailFromCaspio && isUsableSwEmail(assignment.assignedSwEmail)) {
              setSocialWorkerEmail(clean(assignment.assignedSwEmail));
            }
            if (clean(assignment.assignedSwName) && !swName) setSocialWorkerName(clean(assignment.assignedSwName));
            if (clean(assignment.alftStaffUid)) setFirstReviewerUid((prev) => prev || clean(assignment.alftStaffUid));
            if (clean(assignment.alftRnUid)) setRnUid((prev) => prev || clean(assignment.alftRnUid));
            const savedAssessor =
              clean(assignment.assessorRole || assignment.ispAssessorType).toLowerCase() === 'rn'
                ? 'rn'
                : 'msw';
            // Step 1 default is always MSW from live Caspio Social_Worker / SW_email.
            // Only switch to RN when the user explicitly picks "Override: RN does ALFT".
            const userChoseRn = options?.assessorTypeOverride === 'rn';
            const effectiveIsRn = userChoseRn;
            if (effectiveIsRn) {
              setAssessorType('rn');
              const rnName =
                clean(assignedRnFromCaspio.name) ||
                clean(assignment.alftRnName) ||
                clean(assignment.assignedSwName);
              const rnEmail =
                (isUsableSwEmail(assignedRnFromCaspio.email) && clean(assignedRnFromCaspio.email)) ||
                (isUsableSwEmail(assignment.alftRnEmail) && clean(assignment.alftRnEmail)) ||
                (isUsableSwEmail(assignment.assignedSwEmail) && clean(assignment.assignedSwEmail)) ||
                '';
              if (rnName) setSocialWorkerName(rnName);
              if (rnEmail) setSocialWorkerEmail(rnEmail);
              if (typeof assignedRnFromCaspio.portalActive === 'boolean') {
                setSwPortalActive(assignedRnFromCaspio.portalActive);
              }
              if (rnEmail) {
                const match =
                  rnOptions.find((r) => clean(r.email).toLowerCase() === rnEmail.toLowerCase()) || null;
                if (match) setRnUid(match.uid);
              }
            } else {
              setAssessorType('msw');
            }
            // Keep assignment assessorRole aligned with the explicit choice (or MSW default).
            const nextAssessorRole = effectiveIsRn ? 'rn' : 'msw';
            if (savedAssessor !== nextAssessorRole) {
              void setDoc(
                doc(firestore, 'alft_assignments', memberId),
                {
                  assessorRole: nextAssessorRole,
                  ispAssessorType: nextAssessorRole,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ).catch(() => null);
            }
            if (Boolean(assignment.formerSwImportMode || assignment.departedSwCompletedIsp)) {
              setFormerSwImportMode(true);
            } else {
              setFormerSwImportMode(false);
            }
            setSwPortalSupportFiles(parseSwPortalSupportFiles(assignment.swPortalSupportFiles));
            if (parseSwPortalSupportFiles(assignment.swPortalSupportFiles).length > 0) {
              setConfirmedClinicalUploads(true);
            }
            const assignmentMed = parseMedListAttachment(assignment.medListAttachment);
            if (assignmentMed) {
              setMedListAttachment((prev) => prev || assignmentMed);
            }
            setAssignmentActivity(buildAssignmentInviteActivity(assignment));
            const sent =
              Boolean(assignment.sentToIls) ||
              Boolean(assignment.coverSheetPackageSentAt) ||
              Boolean(assignment.coverSheetPackageSentAtIso);
            setSentToIlsManual(sent);
            const sentIso = clean(
              assignment.sentToIlsAtIso ||
                assignment.coverSheetPackageSentAtIso ||
                (typeof assignment.sentToIlsAt === 'string' ? assignment.sentToIlsAt : '')
            );
            if (sentIso) {
              const d = new Date(sentIso);
              if (!Number.isNaN(d.getTime())) {
                setSentToIlsDate(d.toISOString().slice(0, 10));
              } else if (/^\d{4}-\d{2}-\d{2}/.test(sentIso)) {
                setSentToIlsDate(sentIso.slice(0, 10));
              }
            } else {
              setSentToIlsDate('');
            }
            setSentToIlsSource(
              assignment.coverSheetPackageSentAtIso || assignment.coverSheetPackageId
                ? 'cover_package'
                : sent
                  ? 'manual'
                  : ''
            );
            setSentToIlsVerifierUid(clean(assignment.sentToIlsVerifiedByUid));
            setSentToIlsVerifiedByName(clean(assignment.sentToIlsVerifiedByName));
            setSentToIlsVerifiedByEmail(clean(assignment.sentToIlsVerifiedByEmail));
            setSentToIlsVerifiedAtIso(
              clean(assignment.sentToIlsVerifiedAtIso) ||
                (sent ? clean(assignment.sentToIlsAtIso) : '')
            );
          } else {
            setAssignmentActivity({});
            setSwPortalSupportFiles([]);
            setFormerSwImportMode(false);
            setSentToIlsManual(false);
            setSentToIlsDate('');
            setSentToIlsSource('');
            setSentToIlsVerifierUid('');
            setSentToIlsVerifiedByName('');
            setSentToIlsVerifiedByEmail('');
            setSentToIlsVerifiedAtIso('');
          }
        }
        return true;
      } catch (error: unknown) {
        setPreviewMemberId('');
        setResolvedPreview({});
        setCaspioSourcePreview({});
        setPrefillDataSource('');
        setPreviewError(
          formatKaiserMembersFetchError(error, {
            context: 'Caspio ISP fields',
            retryAction: 'click Refresh Selected Member',
          })
        );
        return false;
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        setIsLoadingPreview(false);
      }
    },
    [applyVisitLocationToPreview, assessorType, firestore, getIdToken]
  );
  loadCaspioFieldPreviewRef.current = loadCaspioFieldPreview;

  return {
    loadIntakeById,
    loadIntakeForMember,
    loadDownloadLogs,
    fetchMembers,
    syncMembersCacheFromCaspio,
    loadCaspioFieldPreview,
  };
}
