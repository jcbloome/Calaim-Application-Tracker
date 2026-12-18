// Create Application: validation and createApplicationForMember (the actual application creation).
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useSearchParams } from 'next/navigation';
import type { useFirestore, useUser, useStorage } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import type { useHardFallbackNavigation } from '@/hooks/use-hard-fallback-navigation';
import { isCountyUndetermined, COUNTY_UNDETERMINED_MESSAGE, parseMemberName } from './components/service-request-parsing';
import { getSubmittingStaffIdentity } from './components/member-data-helpers';
import { resolveIlsMifDedupeKey, findExistingApplicationsForMember, partitionExistingApplicationMatches, formatExistingApplicationMatchLabel, undeclineIlsMifMemberService, markIlsMifMemberSkeletonCreated } from '@/lib/ils-mif-consolidator-sync';
import { buildIlsMifDedupeKey, ILS_MIF_DECLINED_COLLECTION, isIlsServedCounty, isIlsMifCaspioPendingStatus } from '@/lib/ils-mif-parse';
import { isIlsRowCreated, KaiserIlsImportRow, normalizeEligibilityStatus, isIlsRowLockedForSkeletonCreate } from './components/kaiser-ils-import-helpers';
import { getDocs, collection, serverTimestamp, doc, setDoc, addDoc } from 'firebase/firestore';
import { findCountyByCity } from '@/lib/california-cities';
import { isServedCountyForDeclineExemption } from '@/lib/ils-create-app-declined';
import { appConfirm } from '@/components/AppDialogHost';
import { addIlsMifAuditDoc } from '@/lib/log-change-event';
import { withNormalizedBestContactEmail } from '@/lib/application-contact-email';
import { LIC_602A_FORM_URL } from '@/lib/form-links';
import { MIF_SERVICE_DELIVERY_FORM_NAME, MIF_SERVICE_DELIVERY_LAYOUT_VERSION } from '@/lib/mif-service-delivery-form';
import { buildFormerlyHealthNetPersistPatch } from '@/lib/formerly-health-net';
import { ToastAction } from '@/components/ui/toast';
import type { CreateAppState } from './use-create-app-state';
import type { useCreateAppBasics } from './use-create-app-basics';
import type { useCreateAppIlsForm } from './use-create-app-ils-form';
import type { useCreateAppIlsImport } from './use-create-app-ils-import';
import type { useCreateAppMifNew } from './use-create-app-mif-new';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppSubmitParams = {
  state: CreateAppState;
  basics: ReturnType<typeof useCreateAppBasics>;
  ilsForm: ReturnType<typeof useCreateAppIlsForm>;
  ilsImport: ReturnType<typeof useCreateAppIlsImport>;
  mifNew: ReturnType<typeof useCreateAppMifNew>;
  searchParams: NonNullable<ReturnType<typeof useSearchParams>> | URLSearchParams;
  toast: Toast;
  firestore: ReturnType<typeof useFirestore>;
  storage: ReturnType<typeof useStorage>;
  user: ReturnType<typeof useUser>['user'];
  navigateWithHardFallback: ReturnType<typeof useHardFallbackNavigation>;
};

export function useCreateAppSubmit({ state, basics, ilsForm, ilsImport, mifNew, searchParams, toast, firestore, storage, user, navigateWithHardFallback }: UseCreateAppSubmitParams) {
  const {
    setIsCreating,
    intakeType,
    selectedAssignedStaffId,
    selectedAssignedStaffName,
    eligibilityScreenshotFiles,
    serviceRequestFile,
    ilsSpreadsheetFileName,
    ilsImportRows,
    setIlsImportRows,
    ilsImportSelected,
    setIlsImportSelected,
    pickedIlsRowId,
    setPickedIlsRowId,
    selectedConsolidatorRunId,
    setSingleAuthMifMasterHit,
    setIntroEmailDraft,
    setLastCreatedSkeleton,
    memberData,
  } = state;
  const {
    sendStaffAssignmentWorkflowEmail,
    uploadEligibilityFiles,
    uploadIntakeSourceFile,
    createSpreadsheetServiceDeliveryPlaceholder,
  } = basics;
  const {
    populateMemberDataFromIlsRow,
  } = ilsForm;
  const {
    lookupIdentityOnMifMaster,
    annotateRowsWithCaspioExists,
  } = ilsImport;
  const {
    loadNewMembersFromMifMasterList,
  } = mifNew;

const hasValidMemberName = (value: unknown) => {
    const normalized = String(value || '').trim();
    if (!normalized) return false;
    const lowered = normalized.toLowerCase();
    return !['undefined', 'null', 'nan'].includes(lowered);
  };

  const hasRequiredMemberName = hasValidMemberName(memberData.memberFirstName) && hasValidMemberName(memberData.memberLastName);
  const isKaiserAuthReceivedIntake = intakeType === 'kaiser_auth_received_via_ils';
  const countyCannotBeDetermined = isCountyUndetermined({
    city: memberData.memberCustomaryCity,
    zip: memberData.memberCustomaryZip,
    county: memberData.memberCustomaryCounty,
  });
  const notifyCountyUndetermined = (params: { city?: unknown; zip?: unknown; county?: unknown }) => {
    if (!String(params.zip || '').trim()) return;
    if (!isCountyUndetermined(params)) return;
    toast({
      title: 'County cannot be determined',
      description: COUNTY_UNDETERMINED_MESSAGE,
      variant: 'destructive',
    });
  };
  const hasPrimaryContactComplete =
    Boolean(memberData.contactFirstName && memberData.contactLastName && memberData.contactPhone && memberData.contactEmail) &&
    String(memberData.contactPhone || '').replace(/\D/g, '').length === 10;
  const createApplicationForMember = async (options?: { skipNavigate?: boolean; suppressSuccessToast?: boolean }) => {
    const isKaiserAuthReceived = isKaiserAuthReceivedIntake;
    const hasRequiredCreateInputs = isKaiserAuthReceived ? true : (hasRequiredMemberName && hasPrimaryContactComplete);
    const submittingStaff = getSubmittingStaffIdentity(user);

    if (!firestore || !hasRequiredCreateInputs) {
      toast({
        title: "Missing Information",
        description: isKaiserAuthReceived
          ? "Please complete required draft fields before creating the Kaiser auth draft."
          : "Please fill member name and primary contact name, phone, and email before creating the draft application.",
        variant: "destructive",
      });
      return null;
    }

    let ilsConsolidatorRunId = '';
    let ilsMifDedupeKeyForApp = '';
    let ilsPickedRowIdForLock = '';

    if (isKaiserAuthReceived) {
      const pickedRow = ilsImportRows.find((row) => row.rowId === pickedIlsRowId);
      const identity = {
        memberFirstName: String(memberData.memberFirstName || pickedRow?.memberFirstName || '').trim(),
        memberLastName: String(memberData.memberLastName || pickedRow?.memberLastName || '').trim(),
        memberMrn: String(memberData.memberMrn || pickedRow?.memberMrn || '').trim(),
        memberMediCalNum: String(memberData.memberMediCalNum || pickedRow?.memberMediCalNum || '').trim(),
        clientId2: String(pickedRow?.clientId2 || '').trim(),
      };
      const dedupeKey = resolveIlsMifDedupeKey(
        {
          ...identity,
          memberDob: String(memberData.memberDob || pickedRow?.memberDob || ''),
        },
        pickedRow ? buildIlsMifDedupeKey(pickedRow) : ''
      );
      ilsConsolidatorRunId = String(
        selectedConsolidatorRunId || searchParams.get('consolidatorRunId') || ''
      ).trim();
      ilsMifDedupeKeyForApp = dedupeKey;
      ilsPickedRowIdForLock = String(pickedRow?.rowId || '').trim();

      if (pickedRow && isIlsRowCreated(pickedRow)) {
        toast({
          variant: 'destructive',
          title: 'Already has a skeleton',
          description: `This row already has application ${pickedRow.applicationId || ''}.`,
        });
        return null;
      }

      // Live Caspio re-check (row flag can be stale after handoff).
      let liveCaspioHit = Boolean(pickedRow?.caspioExists);
      let liveNeedsAuthorizedUpdate = Boolean(pickedRow?.needsAuthorizedUpdate);
      let liveCaspioCalAIMStatus = String(pickedRow?.caspioCalAIMStatus || '');
      let annotatedProbe: KaiserIlsImportRow | undefined;
      try {
        const probeRow = (pickedRow ||
          ({
            rowId: 'form-probe',
            sourceType: 'spreadsheet',
            sourceFileName: '',
            memberFirstName: identity.memberFirstName,
            memberLastName: identity.memberLastName,
            memberMrn: identity.memberMrn,
            memberMediCalNum: identity.memberMediCalNum,
            memberDob: String(memberData.memberDob || ''),
            memberSex: '',
            clientId2: identity.clientId2,
            memberAddress: '',
            memberCity: '',
            memberZip: '',
            memberState: '',
            memberCounty: '',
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
            applicationId: '',
            pushedClientId2: '',
            caspioExists: false,
            caspioMatchLabel: '',
            caspioMatchedClientId2: '',
            caspioMatchedBy: '',
            mifMasterExists: false,
            mifMasterMatchLabel: '',
            mifMasterMatchedBy: '',
          } as KaiserIlsImportRow));
        const [probeResult] = await annotateRowsWithCaspioExists([probeRow]);
        annotatedProbe = probeResult;
        liveCaspioHit = Boolean(annotatedProbe?.caspioExists);
        liveNeedsAuthorizedUpdate = Boolean(annotatedProbe?.needsAuthorizedUpdate);
        liveCaspioCalAIMStatus = String(annotatedProbe?.caspioCalAIMStatus || '');
        if (liveCaspioHit && pickedRow) {
          setIlsImportRows((prev) =>
            prev.map((row) =>
              row.rowId === pickedRow.rowId
                ? {
                    ...row,
                    caspioExists: true,
                    caspioMatchLabel: annotatedProbe?.caspioMatchLabel || row.caspioMatchLabel,
                    caspioMatchedClientId2:
                      annotatedProbe?.caspioMatchedClientId2 || row.caspioMatchedClientId2,
                    caspioMatchedBy: annotatedProbe?.caspioMatchedBy || row.caspioMatchedBy,
                    caspioCalAIMStatus: liveCaspioCalAIMStatus || row.caspioCalAIMStatus,
                    needsAuthorizedUpdate: liveNeedsAuthorizedUpdate,
                    statusNote: annotatedProbe?.statusNote || row.statusNote,
                  }
                : row
            )
          );
        }
      } catch (liveCaspioError) {
        console.warn('Live Caspio check failed during skeleton create:', liveCaspioError);
      }

      let existingAppHit: Awaited<ReturnType<typeof findExistingApplicationsForMember>> = [];
      try {
        existingAppHit = await findExistingApplicationsForMember(firestore, {
          memberMrn: identity.memberMrn,
          memberMediCalNum: identity.memberMediCalNum,
        });
      } catch (existingAppError) {
        console.warn('Existing application check failed during skeleton create:', existingAppError);
      }

      let declinedHit = false;
      let declinedMatchCounty = '';
      const declinedMatchDocIds: string[] = [];
      try {
        const declinedSnap = await getDocs(collection(firestore, ILS_MIF_DECLINED_COLLECTION));
        const identityMrn = String(identity.memberMrn || '').trim().toLowerCase();
        const identityCin = String(identity.memberMediCalNum || '').trim().toLowerCase();
        declinedSnap.forEach((docSnap) => {
          const data = docSnap.data() as any;
          const key =
            docSnap.id === dedupeKey
              ? dedupeKey
              : resolveIlsMifDedupeKey({
                  clientId2: String(data.clientId2 || data.caspioMatchedClientId2 || ''),
                  memberMrn: String(data.memberMrn || ''),
                  memberMediCalNum: String(data.memberMediCalNum || ''),
                  memberFirstName: String(data.memberFirstName || ''),
                  memberLastName: String(data.memberLastName || ''),
                  memberDob: String(data.memberDob || ''),
                });
          const storedMrn = String(data.memberMrn || '').trim().toLowerCase();
          const storedCin = String(data.memberMediCalNum || '').trim().toLowerCase();
          const keyMatch = Boolean(dedupeKey && key && key === dedupeKey);
          const mrnMatch = Boolean(identityMrn && storedMrn && identityMrn === storedMrn);
          const cinMatch = Boolean(identityCin && storedCin && identityCin === storedCin);
          if (!keyMatch && !mrnMatch && !cinMatch) return;
          declinedHit = true;
          declinedMatchDocIds.push(docSnap.id);
          if (!declinedMatchCounty) {
            declinedMatchCounty = String(data.memberCounty || '').trim();
          }
        });
      } catch (error) {
        console.warn('Declined-list check failed during skeleton create:', error);
      }

      // Sacramento (and other served counties) must never be blocked as “northern decline”.
      // Members may still appear on the declined list from older bulk declines that wrongly included Sacramento.
      const formCity = String((memberData as any)?.memberCustomaryCity || pickedRow?.memberCity || '').trim();
      const formCounty =
        String((memberData as any)?.memberCustomaryCounty || '').trim() ||
        String((memberData as any)?.memberCounty || '').trim() ||
        String(pickedRow?.memberCounty || '').trim() ||
        String(findCountyByCity(formCity) || '').trim();
      if (
        declinedHit &&
        (isServedCountyForDeclineExemption(formCounty, formCity) || isIlsServedCounty(declinedMatchCounty))
      ) {
        declinedHit = false;
        toast({
          title: 'Sacramento member — create allowed',
          description:
            'This member was on an older Northern decline list, but Sacramento is in our service area. Continuing skeleton create.',
        });
      } else if (declinedHit && !formCounty && !declinedMatchCounty) {
        const proceedSacramento = await appConfirm(
          `This member is on the Northern California declined list, but county is blank on the form.\n\n` +
            `Sacramento County is in our service area and must not be blocked.\n\n` +
            `Create the skeleton anyway because this member is in Sacramento (or another served county)?`
        );
        if (proceedSacramento) {
          declinedHit = false;
        }
      }

      const caspioHit = liveCaspioHit;
      const { samePersonMatches, differentNameMatches } = partitionExistingApplicationMatches(existingAppHit, {
        memberFirstName: identity.memberFirstName,
        memberLastName: identity.memberLastName,
      });
      const alreadyInApp = samePersonMatches.length > 0;
      // Being on the consolidated MIF master is expected (most new apps are MIF members not yet in Caspio).
      // Still look up the master so the form can prefer MIF fields — but do not warn or block create.
      try {
        const liveMif = await lookupIdentityOnMifMaster({
          ...identity,
          memberDob: String(memberData.memberDob || pickedRow?.memberDob || ''),
        });
        if (liveMif.exists) {
          setSingleAuthMifMasterHit((prev) => ({
            exists: true,
            matchLabel: liveMif.matchLabel,
            matchedBy: liveMif.matchedBy,
            runLabel: liveMif.runLabel,
            caspioExists: Boolean(prev?.caspioExists || liveCaspioHit),
            caspioMatchLabel: prev?.caspioMatchLabel || '',
            alreadyInApp: Boolean(prev?.alreadyInApp || alreadyInApp),
            existingApplicationIds: prev?.existingApplicationIds || samePersonMatches.map((m) => m.applicationId),
            existingApplicationLabels:
              prev?.existingApplicationLabels ||
              samePersonMatches.map((m) => formatExistingApplicationMatchLabel(m)),
            mrnNameConflict: Boolean(prev?.mrnNameConflict || differentNameMatches.length > 0),
            mrnNameConflictIds: prev?.mrnNameConflictIds || differentNameMatches.map((m) => m.applicationId),
            mrnNameConflictLabels:
              prev?.mrnNameConflictLabels ||
              differentNameMatches.map((m) => formatExistingApplicationMatchLabel(m)),
          }));
        }
      } catch (liveMifError) {
        console.warn('Live MIF master check failed during skeleton create:', liveMifError);
      }

      if (declinedHit && !alreadyInApp) {
        const memberLabel =
          `${identity.memberFirstName || ''} ${identity.memberLastName || ''}`.trim() || 'this member';
        const undeclineAndContinue = await appConfirm(
          `${memberLabel} is on the Northern California declined list.\n\n` +
            `Undecline this member and create the Kaiser skeleton?\n\n` +
            `This removes them from the Declined list so Create Application can continue. ` +
            `Any decline email already sent to ILS is not recalled.`
        );
        if (!undeclineAndContinue) {
          try {
            await addIlsMifAuditDoc(firestore, {
              action: 'skeleton_create_blocked',
              summary: `Blocked skeleton create for ${identity.memberLastName}, ${identity.memberFirstName} (declined Northern CA)`,
              atIso: new Date().toISOString(),
              atServer: serverTimestamp(),
              actor: user?.email || user?.uid || '',
              caspioHit,
              declinedHit: true,
              alreadyInApp: false,
              memberMrn: identity.memberMrn,
            });
          } catch {
            // ignore audit failure
          }
          toast({
            variant: 'destructive',
            title: 'Declined to serve (Northern CA)',
            description:
              'Skeleton create cancelled. Use Undecline when prompted, or undecline the member on ILS MIF Consolidator first.',
          });
          return null;
        }

        try {
          const undeclineResult = await undeclineIlsMifMemberService(firestore, {
            ...identity,
            ilsMifDedupeKey: dedupeKey,
            declinedDocIds: declinedMatchDocIds,
            actorEmail: user?.email || '',
            actorUid: user?.uid || '',
          });
          declinedHit = false;
          toast({
            title: 'Member undeclined',
            description: `${memberLabel} was removed from the Northern CA declined list${
              undeclineResult.deletedDeclinedDocs
                ? ` (${undeclineResult.deletedDeclinedDocs} declined record(s) cleared)`
                : ''
            }. Creating skeleton…`,
          });
        } catch (undeclineError: any) {
          toast({
            variant: 'destructive',
            title: 'Could not undecline member',
            description: String(
              undeclineError?.message ||
                'Failed to remove this member from the Northern CA declined list. Try Undecline on ILS MIF Consolidator.'
            ),
          });
          return null;
        }
      }

      if (alreadyInApp) {
        try {
          await addIlsMifAuditDoc(firestore, {
            action: 'skeleton_create_blocked',
            summary: `Blocked skeleton create for ${identity.memberLastName}, ${identity.memberFirstName} (already has application ${samePersonMatches[0]?.applicationId || ''})`,
            atIso: new Date().toISOString(),
            atServer: serverTimestamp(),
            actor: user?.email || user?.uid || '',
            caspioHit,
            declinedHit: false,
            alreadyInApp: true,
            existingApplicationIds: samePersonMatches.map((m) => m.applicationId),
            memberMrn: identity.memberMrn,
          });
        } catch {
          // ignore audit failure
        }
        toast({
          variant: 'destructive',
          title: 'Already in Applications',
          description: `An application already exists for this MRN/CIN (${samePersonMatches
            .slice(0, 3)
            .map((m) => formatExistingApplicationMatchLabel(m))
            .join('; ')}${samePersonMatches.length > 3 ? '…' : ''}). Open that app from the link in the duplicate warning, or delete it if it was a bad skeleton.`,
        });
        return null;
      }

      if (differentNameMatches.length > 0) {
        const conflictLabel = differentNameMatches
          .slice(0, 2)
          .map((m) => formatExistingApplicationMatchLabel(m))
          .join('; ');
        const proceedDespiteNameConflict = await appConfirm(
          `The parsed MRN/CIN also appears on a differently named application:\n\n${conflictLabel}\n\n` +
            `Incoming member: ${identity.memberFirstName} ${identity.memberLastName}\n` +
            `MRN: ${identity.memberMrn || '—'} · Medi-Cal/CIN: ${identity.memberMediCalNum || '—'}\n\n` +
            `This is usually a bad PDF parse or wrong MRN on file — not the same person.\n\n` +
            `Create a skeleton for ${identity.memberFirstName} ${identity.memberLastName} anyway?`
        );
        if (!proceedDespiteNameConflict) {
          toast({
            title: 'Skeleton create cancelled',
            description: 'Fix the MRN/CIN on the form if needed, then try again.',
          });
          return null;
        }
      }

      if (caspioHit) {
        const proceed = await appConfirm(
          `This member already exists in Caspio` +
            (liveNeedsAuthorizedUpdate || isIlsMifCaspioPendingStatus(liveCaspioCalAIMStatus)
              ? ` with CalAIM_Status Pending — new auth may need a Caspio update`
              : liveCaspioCalAIMStatus
                ? ` (CalAIM_Status: ${liveCaspioCalAIMStatus})`
                : '') +
            `.\n\nCreate a skeleton application anyway?`
        );
        if (!proceed) {
          try {
            await addIlsMifAuditDoc(firestore, {
              action: 'skeleton_create_caspio_cancelled',
              summary: `Cancelled skeleton create for ${identity.memberLastName}, ${identity.memberFirstName} (already in Caspio)`,
              atIso: new Date().toISOString(),
              atServer: serverTimestamp(),
              actor: user?.email || user?.uid || '',
              caspioHit: true,
              needsAuthorizedUpdate: liveNeedsAuthorizedUpdate,
              caspioCalAIMStatus: liveCaspioCalAIMStatus,
              memberMrn: identity.memberMrn,
            });
          } catch {
            // ignore audit failure
          }
          toast({
            title: 'Skeleton create cancelled',
            description: 'Member is already in Caspio. No skeleton was created.',
          });
          return null;
        }
      }
    }

    setIsCreating(true);
    try {
      // Create a unique application ID for this member
      const applicationId = `admin_app_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      const applicationRef = doc(firestore, 'applications', applicationId);
      
      const ilsReferrerName = parseMemberName(memberData.careManagerName || '');
      const ilsReferrerFirstName = ilsReferrerName.firstName || '';
      const ilsReferrerLastName = ilsReferrerName.lastName || '';
      // Referrer = referring individual (care manager), not primary/emergency contact.
      const ilsReferrerEmail = memberData.careManagerEmail || '';
      const ilsReferrerPhone =
        memberData.careManagerPhone || memberData.memberPhone || '';

      // Create the application document with initial member and contact information.
      // Always write CS Summary form field names so the form hydrates MRN/DOB/etc.
      // when staff already entered them at create time (or from ILS/MIF intake).
      const baseApplication: Record<string, unknown> = {
        // Member information
        memberFirstName: memberData.memberFirstName,
        memberLastName: memberData.memberLastName,
        memberMrn: memberData.memberMrn || '',
        confirmMemberMrn: memberData.memberMrn || '',
        memberMediCalNum: memberData.memberMediCalNum || '',
        confirmMemberMediCalNum: memberData.confirmMemberMediCalNum || memberData.memberMediCalNum || '',
        sex: memberData.memberSex || '',
        memberSex: memberData.memberSex || '',
        memberDob: memberData.memberDob || '',
        memberPhone: memberData.memberPhone || '',
        memberEmail: memberData.memberEmail || '',
        customaryLocationType: memberData.memberCustomaryLocation || '',
        customaryAddress: memberData.memberCustomaryAddress || '',
        customaryCity: memberData.memberCustomaryCity || '',
        customaryState: memberData.memberCustomaryState || '',
        customaryZip: memberData.memberCustomaryZip || '',
        customaryCounty: memberData.memberCustomaryCounty || '',
        // Preserve MCP single-auth / MIF address snapshot (Section 6A can refill from these).
        memberCustomaryLocation: memberData.memberCustomaryLocation || '',
        memberCustomaryAddress: memberData.memberCustomaryAddress || '',
        memberCustomaryCity: memberData.memberCustomaryCity || '',
        memberCustomaryState: memberData.memberCustomaryState || '',
        memberCustomaryZip: memberData.memberCustomaryZip || '',
        memberCustomaryCounty: memberData.memberCustomaryCounty || '',
        ...(isKaiserAuthReceived
          ? {
              careManagerName: memberData.careManagerName || '',
              careManagerPhone: memberData.careManagerPhone || '',
              careManagerEmail: memberData.careManagerEmail || '',
              Authorization_Number_T038: memberData.Authorization_Number_T038 || '',
              Authorization_Start_T2038: memberData.Authorization_Start_T2038 || '',
              Authorization_End_T2038: memberData.Authorization_End_T2038 || '',
              Diagnostic_Code: memberData.Diagnostic_Code || '',
              currentLocation: 'Unknown',
              currentAddress: 'Unknown',
              currentCity: 'Unknown',
              currentState: 'Unknown',
              currentZip: 'Unknown',
              currentCounty: 'Unknown',
              calaimTrackingStatus: String(memberData.eligibilityCheckStatus || '').trim() || 'Pending',
            }
          : {}),

        // Referrer details
        // For ILS auth intake, do not default referrer to submitting staff.
        referrerFirstName: isKaiserAuthReceived ? ilsReferrerFirstName : (submittingStaff.firstName || ''),
        referrerLastName: isKaiserAuthReceived ? ilsReferrerLastName : (submittingStaff.lastName || ''),
        referrerEmail: isKaiserAuthReceived ? ilsReferrerEmail : (submittingStaff.email || ''),
        referrerPhone: isKaiserAuthReceived ? ilsReferrerPhone : (submittingStaff.phone || memberData.contactPhone || memberData.memberPhone || ''),
        referrerRelationship: isKaiserAuthReceived ? 'ILS Referral' : 'Staff',
        agency: 'Connections Care Home Consultants',

        // Primary contact for member outreach — never fill from referral-source (care manager) email.
        isPrimaryContactSameAsReferrer: false,
        bestContactFirstName: memberData.contactFirstName || '',
        bestContactLastName: memberData.contactLastName || '',
        bestContactPhone: memberData.contactPhone || '',
        bestContactRelationship: memberData.contactRelationship || '',
        ...withNormalizedBestContactEmail(memberData.contactEmail || ''),

        intakeType,
        intakeSource: isKaiserAuthReceived
          ? (String(memberData.parsedSourceType || '').trim() === 'spreadsheet'
              ? 'ils_spreadsheet_batch'
              : 'ils_single_authorization_sheet')
          : 'family_call',
        kaiserAuthReceivedViaIls: isKaiserAuthReceived,
        kaiserAuthReceivedDate: isKaiserAuthReceived ? serverTimestamp() : null,
        ilsMifSourceFileName: isKaiserAuthReceived ? String(ilsSpreadsheetFileName || '').trim() : '',

        // Application metadata
        createdAt: serverTimestamp(),
        createdByAdmin: true,
        draftSubmittedByStaffUid: submittingStaff.uid || null,
        draftSubmittedByStaffName: submittingStaff.name || null,
        draftSubmittedByStaffEmail: submittingStaff.email || null,
        status: 'draft',
        currentStep: 1,
        adminNotes: memberData.notes,

        // Mark as incomplete - will be completed through the form
        isComplete: false,
      };

      const authReceivedForms = [
        { name: 'CS Member Summary', status: 'Pending', type: 'online-form', href: '/admin/forms/edit' },
        { name: 'Waivers & Authorizations', status: 'Pending', type: 'online-form', href: '/admin/forms/waivers' },
        { name: 'Eligibility Screenshot', status: 'Pending', type: 'Upload', href: '#' },
        { name: 'Proof of Income', status: 'Pending', type: 'Upload', href: '#' },
        { name: "LIC 602A - Physician's Report", status: 'Pending', type: 'Upload', href: LIC_602A_FORM_URL },
        { name: 'Medicine List', status: 'Pending', type: 'Upload', href: '#' },
        { name: 'Room and Board/Tier Level Agreement', status: 'Pending', type: 'Upload', href: '/forms/room-board-obligation/printable' },
      ];
      let currentAuthForms: Array<{ name: string; [key: string]: unknown }> = authReceivedForms.map((form) => ({ ...form }));
      let generatedServiceDeliveryFormUrl = '';
      let generatedServiceDeliveryFormFileName = '';
      let generatedServiceDeliveryFormFilePath = '';
      const isSingleAuthCreate =
        Boolean(serviceRequestFile) ||
        String(memberData.parsedSourceType || '').trim() === 'single_auth_pdf';

      if (isKaiserAuthReceived) {
        try {
          const emergencyContactName = [memberData.contactFirstName, memberData.contactLastName]
            .map((part) => String(part || '').trim())
            .filter(Boolean)
            .join(' ');
          const spreadsheetRowLike: KaiserIlsImportRow = {
            rowId: isSingleAuthCreate ? 'manual-single-auth-parse' : 'manual-spreadsheet-parse',
            sourceType: isSingleAuthCreate ? 'single_auth_pdf' : 'spreadsheet',
            sourceFileName: isSingleAuthCreate
              ? String(serviceRequestFile?.name || 'ILS Authorization Sheet PDF').trim()
              : String(ilsSpreadsheetFileName || '').trim(),
            memberFirstName: String(memberData.memberFirstName || '').trim(),
            memberLastName: String(memberData.memberLastName || '').trim(),
            memberMrn: String(memberData.memberMrn || '').trim(),
            memberMediCalNum: String(memberData.memberMediCalNum || '').trim(),
            memberSex: String(memberData.memberSex || '').trim(),
            clientId2: '',
            memberAddress: String(memberData.memberCustomaryAddress || '').trim(),
            memberCity: String(memberData.memberCustomaryCity || '').trim(),
            memberZip: String(memberData.memberCustomaryZip || '').trim(),
            memberState: String(memberData.memberCustomaryState || '').trim(),
            memberCounty: String(memberData.memberCustomaryCounty || '').trim(),
            memberDob: String(memberData.memberDob || '').trim(),
            memberPhone: String(memberData.memberPhone || '').trim(),
            memberEmail: String(memberData.memberEmail || '').trim(),
            contactPhone: String(memberData.contactPhone || '').trim(),
            contactEmail: String(memberData.contactEmail || '').trim(),
            referringOrganization: '',
            emergencyContactName,
            emergencyContactRelationship: String(memberData.contactRelationship || '').trim(),
            emergencyContactPhone: String(memberData.contactPhone || '').trim(),
            emergencyContactEmail: String(memberData.contactEmail || '').trim(),
            careManagerName: String(memberData.careManagerName || '').trim(),
            careManagerPhone: String(memberData.careManagerPhone || '').trim(),
            careManagerEmail: String(memberData.careManagerEmail || '').trim(),
            eligibilityCheckStatus: normalizeEligibilityStatus(memberData.eligibilityCheckStatus),
            authorizationNumberT2038: String(memberData.Authorization_Number_T038 || '').trim(),
            authorizationStartT2038: String(memberData.Authorization_Start_T2038 || '').trim(),
            authorizationEndT2038: String(memberData.Authorization_End_T2038 || '').trim(),
            kaiserStatus: String(memberData.kaiserStatus || '').trim(),
            dateReceivedRequestForAuthorization: '',
            dateOfReferralAuthorizationDecision: '',
            cptCode: '',
            diagnosticCode: String(memberData.Diagnostic_Code || '').trim(),
            assignedStaffId: selectedAssignedStaffId || '',
            assignedStaffName: selectedAssignedStaffName || '',
            createStatus: 'idle',
            pushStatus: 'idle',
            deleteStatus: 'idle',
            statusNote: '',
            applicationId: '',
            pushedClientId2: '',
            caspioExists: false,
            caspioMatchLabel: '',
            caspioMatchedClientId2: '',
            caspioMatchedBy: '',
            mifMasterExists: false,
            mifMasterMatchLabel: '',
            mifMasterMatchedBy: '',
          };
          const serviceDeliveryForm = await createSpreadsheetServiceDeliveryPlaceholder({
            applicationId,
            row: spreadsheetRowLike,
          });
          if (serviceDeliveryForm) {
            generatedServiceDeliveryFormUrl = String(serviceDeliveryForm.downloadURL || '').trim();
            generatedServiceDeliveryFormFileName = String(serviceDeliveryForm.fileName || '').trim();
            generatedServiceDeliveryFormFilePath = String(serviceDeliveryForm.filePath || '').trim();
            currentAuthForms = [serviceDeliveryForm, ...currentAuthForms];
          }
        } catch (error) {
          console.warn(`Failed to create ${MIF_SERVICE_DELIVERY_FORM_NAME} PDF:`, error);
          toast({
            variant: 'destructive',
            title: `${MIF_SERVICE_DELIVERY_FORM_NAME} not saved`,
            description: `Skeleton was created, but the ${MIF_SERVICE_DELIVERY_FORM_NAME} PDF could not be generated. Opening the application will retry automatically.`,
          });
        }
      }

      const pickedIlsRowForCreate = isKaiserAuthReceived
        ? ilsImportRows.find((row) => row.rowId === pickedIlsRowId) ||
          ilsImportRows.find((row) => Boolean(ilsImportSelected[row.rowId])) ||
          null
        : null;
      const formerlyHealthNetPatch = isKaiserAuthReceived
        ? buildFormerlyHealthNetPersistPatch({
            caspioMco:
              pickedIlsRowForCreate?.caspioCalAIM_MCO ||
              (memberData as any)?.caspioCalAIM_MCO ||
              (memberData as any)?.CalAIM_MCO ||
              '',
            calaimStatus:
              pickedIlsRowForCreate?.caspioCalAIMStatus ||
              (memberData as any)?.caspioCalAIMStatus ||
              '',
          })
        : null;

      await setDoc(applicationRef, {
        ...baseApplication,
        healthPlan: isKaiserAuthReceived ? 'Kaiser' : '',
        pathway: '',
        kaiserStatus: '',
        Kaiser_Status: '',
        kaiserPrePushStatusPickedAt: '',
        kaiserStatusSyncSource: '',
        caspioCalAIMStatus: isKaiserAuthReceived ? 'Authorized' : '',
        allowDraftCaspioPush: isKaiserAuthReceived ? true : false,
        ...(isKaiserAuthReceived
          ? {
              consolidatorRunId: ilsConsolidatorRunId || null,
              ilsMifDedupeKey: ilsMifDedupeKeyForApp || null,
            }
          : {}),
        ...(formerlyHealthNetPatch || {}),
        forms: isKaiserAuthReceived ? currentAuthForms : [],
        ...(generatedServiceDeliveryFormUrl
          ? {
              serviceDeliveryForm: {
                fileName: generatedServiceDeliveryFormFileName,
                filePath: generatedServiceDeliveryFormFilePath,
                downloadURL: generatedServiceDeliveryFormUrl,
                generatedAtIso: new Date().toISOString(),
                source: 'spreadsheet_service_delivery_placeholder',
                layoutVersion: MIF_SERVICE_DELIVERY_LAYOUT_VERSION,
              },
            }
          : {}),
        ...(isKaiserAuthReceived
          ? (selectedAssignedStaffId
              ? {
              assignedStaffId: selectedAssignedStaffId,
              assignedStaffName: selectedAssignedStaffName,
              assignedDate: new Date().toISOString(),
                }
              : {})
          : {}),
      });

      if (isKaiserAuthReceived && serviceRequestFile && storage) {
        try {
          const sourceForm = await uploadIntakeSourceFile({
            applicationId,
            file: serviceRequestFile,
            sourceLabel: 'ILS Authorization Sheet PDF',
            sourceTag: 'single_auth_pdf',
          });
          if (sourceForm) {
            currentAuthForms = [sourceForm, ...currentAuthForms];
            await setDoc(applicationRef, { forms: currentAuthForms, lastUpdated: serverTimestamp() }, { merge: true });
          }
        } catch (error) {
          console.warn('Failed to upload single-auth source PDF:', error);
        }
      }

      if (isKaiserAuthReceived && eligibilityScreenshotFiles.length > 0) {
        try {
          const uploadedFiles = await uploadEligibilityFiles(applicationId);
          if (uploadedFiles.length > 0) {
            const completedEligibilityForm = {
              name: 'Eligibility Screenshot',
              status: 'Completed',
              type: 'Upload',
              fileName: uploadedFiles[0].fileName,
              filePath: uploadedFiles[0].filePath,
              downloadURL: uploadedFiles[0].downloadURL,
              uploadedFiles,
              dateCompleted: new Date().toISOString(),
            };
            const updatedForms = currentAuthForms.map((f) =>
              f.name === 'Eligibility Screenshot' ? completedEligibilityForm : f
            );
            currentAuthForms = updatedForms;
            await setDoc(applicationRef, { forms: updatedForms, lastUpdated: serverTimestamp() }, { merge: true });
          }
        } catch (error) {
          console.error('Eligibility screenshot upload failed:', error);
          toast({
            variant: 'destructive',
            title: 'Eligibility upload failed',
            description: 'Application was created, but eligibility screenshots failed to upload. You can upload them on the application details page.',
          });
        }
      }

      if (isKaiserAuthReceived && selectedAssignedStaffId) {
        try {
          const memberName = `${memberData.memberFirstName || ''} ${memberData.memberLastName || ''}`.trim() || 'Member';
          const memberMrn = String(memberData.memberMrn || '').trim() || '—';
          const memberDob = String(memberData.memberDob || '').trim() || '—';
          const memberCounty = String(memberData.memberCustomaryCounty || '').trim() || '—';
          const mcpName = 'Kaiser';
          const pathwayName = 'SNF Transition';
          const dueDate = new Date();
          dueDate.setHours(17, 0, 0, 0);
          const assignedByName = String(user?.displayName || user?.email || 'Manager').trim();
          await addDoc(collection(firestore, 'staff_notifications'), {
            userId: selectedAssignedStaffId,
            title: `Kaiser assignment: ${memberName}`,
            message:
              `You were assigned ${memberName} in Application Pathway.\n` +
              `MRN: ${memberMrn} • DOB: ${memberDob} • County: ${memberCounty}\n` +
              `MCP: ${mcpName} • Pathway: ${pathwayName}\n` +
              (generatedServiceDeliveryFormUrl
                ? `${MIF_SERVICE_DELIVERY_FORM_NAME} PDF: ${generatedServiceDeliveryFormUrl}\n`
                : '') +
              `Next steps: (1) Confirm Caspio record created, (2) Create Google Drive member folder, (3) Upload eligibility evidence, (4) After first member/POA contact, use Application Portal in app to schedule auto-emails.`,
            memberName,
            memberMrn: memberMrn === '—' ? null : memberMrn,
            memberDob: memberDob === '—' ? null : memberDob,
            county: memberCounty === '—' ? null : memberCounty,
            mcpName,
            pathway: pathwayName,
            healthPlan: 'Kaiser',
            type: 'assignment',
            priority: 'Priority',
            status: 'Open',
            isRead: false,
            requiresStaffAction: true,
            followUpRequired: true,
            followUpDate: dueDate.toISOString(),
            senderName: assignedByName,
            assignedByUid: String(user?.uid || '').trim() || null,
            assignedByName,
            actionUrl: `/admin/applications/${applicationId}`,
            applicationId,
            source: 'application-pathway',
            timestamp: serverTimestamp(),
          });
          await sendStaffAssignmentWorkflowEmail({
            applicationId,
            appUserId: '',
            staffId: selectedAssignedStaffId,
            staffName: selectedAssignedStaffName || 'Kaiser Staff',
            memberName,
            memberMrn: memberMrn === '—' ? '' : memberMrn,
            memberCounty: memberCounty === '—' ? '' : memberCounty,
            serviceDeliveryFormUrl: generatedServiceDeliveryFormUrl,
            serviceDeliveryFormFileName: generatedServiceDeliveryFormFileName,
            serviceDeliveryFormFilePath: generatedServiceDeliveryFormFilePath,
            kaiserStatus: String(memberData.kaiserStatus || '').trim(),
            assignedBy: assignedByName,
            alreadyPushedToCaspio: Boolean(isKaiserAuthReceived && (memberData as any)?.caspioExists),
          });
        } catch (error) {
          console.warn('Failed to create initial staff assignment notification:', error);
        }
      }

      const nextTarget = isKaiserAuthReceived
        ? `/admin/applications/${applicationId}`
        : `/admin/applications/create/cs-summary?applicationId=${applicationId}`;
      if (!options?.suppressSuccessToast) {
        toast({
          title: isKaiserAuthReceived ? "Created" : "Application Created",
          description: isKaiserAuthReceived
            ? `Application created for ${memberData.memberFirstName} ${memberData.memberLastName}. Open Application Pathway for eligibility checks, or stay here to create more.`
            : `Application created for ${memberData.memberFirstName} ${memberData.memberLastName}. Redirecting to CS Summary form.`,
          action: (
            <ToastAction
              altText={isKaiserAuthReceived ? "Open application pathway" : "Open CS Summary form"}
              onClick={() => navigateWithHardFallback(nextTarget)}
            >
              {isKaiserAuthReceived ? 'Open Application Pathway' : 'Open CS Summary'}
            </ToastAction>
          ),
        });
      }
      const memberName = `${memberData.memberFirstName || ''} ${memberData.memberLastName || ''}`.trim() || 'Member';
      setLastCreatedSkeleton({ applicationId, memberName, clientId2: '' });
      if (isKaiserAuthReceived && ilsPickedRowIdForLock) {
        setIlsImportRows((prev) => prev.filter((row) => row.rowId !== ilsPickedRowIdForLock));
        setIlsImportSelected((prev) => {
          const next = { ...prev };
          delete next[ilsPickedRowIdForLock];
          return next;
        });
        if (pickedIlsRowId === ilsPickedRowIdForLock) setPickedIlsRowId('');
      }
      if (isKaiserAuthReceived && firestore) {
        try {
          await markIlsMifMemberSkeletonCreated(firestore, {
            memberFirstName: String(memberData.memberFirstName || '').trim(),
            memberLastName: String(memberData.memberLastName || '').trim(),
            memberMrn: String(memberData.memberMrn || '').trim(),
            memberMediCalNum: String(memberData.memberMediCalNum || '').trim(),
            memberDob: String(memberData.memberDob || '').trim(),
            consolidatorRunId: ilsConsolidatorRunId,
            ilsMifDedupeKey: ilsMifDedupeKeyForApp,
            applicationId,
            actor: user?.email || user?.uid || '',
            assignedStaffId: selectedAssignedStaffId || '',
            assignedStaffName: selectedAssignedStaffName || '',
          });
        } catch (skeletonSyncError) {
          console.warn('Skeleton create consolidator sync failed:', skeletonSyncError);
        }
        try {
          await addIlsMifAuditDoc(firestore, {
            action: 'skeleton_create',
            summary: `Created skeleton ${applicationId} for ${memberName}${
              selectedAssignedStaffName ? ` · assigned ${selectedAssignedStaffName}` : ''
            }`,
            atIso: new Date().toISOString(),
            atServer: serverTimestamp(),
            actor: user?.email || user?.uid || '',
            applicationId,
            memberMrn: String(memberData.memberMrn || ''),
            consolidatorRunId: ilsConsolidatorRunId || '',
            ilsMifDedupeKey: ilsMifDedupeKeyForApp || '',
            assignedStaffId: selectedAssignedStaffId || '',
            assignedStaffName: selectedAssignedStaffName || '',
          });
        } catch (auditError) {
          console.warn('Skeleton create audit write failed:', auditError);
        }
        if (ilsConsolidatorRunId) {
          void loadNewMembersFromMifMasterList(ilsConsolidatorRunId, { silent: true });
        }
      }
      setIntroEmailDraft(null);
      let shouldSkipNavigate = options?.skipNavigate ?? false;
      if (!shouldSkipNavigate && isKaiserAuthReceived) {
        // Let staff keep creating more skeletons before leaving this page.
        const goToPathway = await appConfirm({
          title: 'Skeleton application created',
          description: `Go to Application Pathway for ${memberName}, or stay on this page to create more skeleton applications?`,
          confirmText: 'Go to Application Pathway',
          cancelText: 'Stay on this page',
        });
        if (!goToPathway) {
          shouldSkipNavigate = true;
          // Workflow shortcut: queue the next picker member so staff can keep creating without hunting.
          const nextRow = ilsImportRows.find(
            (row) => row.rowId !== ilsPickedRowIdForLock && !isIlsRowLockedForSkeletonCreate(row)
          );
          if (nextRow) {
            setPickedIlsRowId(nextRow.rowId);
            document
              .getElementById('create-app-mif-member-picker')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            toast({
              title: 'Staying on Create Application',
              description: `${memberName} was created. Next up: ${nextRow.memberFirstName} ${nextRow.memberLastName}.`,
              action: (
                <ToastAction
                  altText="Parse next member into the form"
                  onClick={() => populateMemberDataFromIlsRow(nextRow)}
                >
                  Parse next member
                </ToastAction>
              ),
            });
          } else {
            toast({
              title: 'Staying on Create Application',
              description: `${memberName} was created. No more members are waiting in the picker.`,
            });
          }
        }
      }
      if (!shouldSkipNavigate) {
        navigateWithHardFallback(nextTarget);
      }
      return applicationId;
      
    } catch (error) {
      console.error('Error creating application:', error);
      toast({
        title: "Creation Error",
        description: "Failed to create application. Please try again.",
        variant: "destructive",
      });
      return null;
    } finally {
      setIsCreating(false);
    }
  };

  return {
    hasValidMemberName,
    hasRequiredMemberName,
    isKaiserAuthReceivedIntake,
    countyCannotBeDetermined,
    notifyCountyUndetermined,
    hasPrimaryContactComplete,
    createApplicationForMember,
  };
}
