import { isValidKaiserMrnForCaspioPush } from '@/lib/kaiser-region';
import {
  dedupeIlsNotesBlocks,
  enrichSingleAuthAdminNotesFromApplication,
  looksLikeOriginalIlsImportNotes,
  mergeNotesAvoidingIlsDuplicate,
  stripOriginalIlsImportNotes,
} from '@/lib/ils-admin-notes';
import { normalizePushableCalAimStatus } from '@/lib/inactive-calaim-status';
import { resolveMcpMemberAddress } from '@/lib/mcp-member-address';
import { canPushWithoutAssignedStaff, isKaiserStaffUnassignedFlag } from '@/lib/kaiser-staff-unassigned';
import { isKaiserReferralSubmitted } from '@/lib/kaiser-t2038-requested-date';
import { DEFAULT_SOCIAL_WORKER_HOLD_VALUE, isRequiredPrePushKaiserStatus } from './shared';

export type CaspioPushReadinessCheck = {
  key: string;
  label: string;
  required: boolean;
  ready: boolean;
};

/**
 * Push to Caspio readiness for one application. Shared by the Push to Caspio dialog
 * and the application page status strip so both always agree on what is blocking.
 */
export function computeCaspioPushReadiness(application: unknown) {
  const app = (application || {}) as Record<string, any>;
  const toClean = (value: unknown) => String(value ?? '').trim();

  const skeletonPushEnabled =
    String(app?.status || '').trim().toLowerCase() === 'draft' ||
    Boolean(app?.createdByAdmin) ||
    String(app?.id || '').startsWith('admin_app_');
  const assignedStaffId = String(app?.assignedStaffId || '').trim();
  const assignedStaffName = String(app?.assignedStaffName || '').trim();
  const isKaiserHealthPlan = String(app?.healthPlan || '').trim().toLowerCase().includes('kaiser');
  const caspioCalAIMStatus = String(
    app?.caspioCalAIMStatus ||
      app?.CalAIM_Status ||
      app?.calaimStatus ||
      ''
  ).trim();
  const requestedKaiserStatus = String(app?.kaiserStatus || app?.Kaiser_Status || '').trim();
  const isRequiredKaiserStatusSelectedForPush =
    !isKaiserHealthPlan || isRequiredPrePushKaiserStatus(requestedKaiserStatus);
  const memberMrnForKaiserPush = String(
    app?.memberMrn ||
      app?.confirmMemberMrn ||
      app?.medicalRecordNumber ||
      app?.Member_MRN ||
      app?.MCP_CIN ||
      app?.mrn ||
      ''
  ).trim();
  const isValidKaiserMrnSelectedForPush =
    !isKaiserHealthPlan || isValidKaiserMrnForCaspioPush(memberMrnForKaiserPush);
  const requestedSocialWorkerHold = String(
    app?.holdForSocialWorkerStatus ||
      app?.Hold_For_Social_Worker_Visit ||
      app?.Hold_For_Social_Worker ||
      ''
  ).trim() || DEFAULT_SOCIAL_WORKER_HOLD_VALUE;
  const mediCalNumberForReadiness = String(
    app?.memberMediCalNum ||
      app?.confirmMemberMediCalNum ||
      app?.MediCal_Number ||
      app?.Medical_Number ||
      ''
  ).trim();
  const hasAssignedStaff = Boolean(assignedStaffId || assignedStaffName);
  const kaiserAuthorizationMode = String(app?.kaiserAuthorizationMode || '').trim().toLowerCase();
  const isKaiserAuthReceivedIntake =
    kaiserAuthorizationMode === 'authorization_received'
      ? true
      : kaiserAuthorizationMode === 'authorization_needed'
        ? false
        : Boolean(app?.kaiserAuthReceivedViaIls) ||
          String(app?.intakeType || '').trim().toLowerCase() === 'kaiser_auth_received_via_ils';
  const derivedCaspioCalAIMStatus = normalizePushableCalAimStatus(caspioCalAIMStatus);
  const hasCalAimStatusAssigned = Boolean(derivedCaspioCalAIMStatus);
  // "Unassigned" staff is allowed only for CalAIM Pending + Kaiser T2038 Requested (authorization not yet received).
  const unassignedStaffChosen = isKaiserStaffUnassignedFlag(app?.kaiserStaffUnassigned);
  const unassignedPushAllowed =
    isKaiserHealthPlan &&
    !hasAssignedStaff &&
    canPushWithoutAssignedStaff({
      unassignedChosen: app?.kaiserStaffUnassigned,
      kaiserStatus: requestedKaiserStatus,
      calaimStatus: derivedCaspioCalAIMStatus,
    });
  /** Staff gate satisfied: a real assignee, or the narrow "Unassigned" waiver. */
  const staffRequirementMet = hasAssignedStaff || unassignedPushAllowed;
  const calaimTrackingStatus = String(app?.calaimTrackingStatus || '').trim();
  const forms = Array.isArray(app?.forms) ? (app?.forms as any[]) : [];
  const hasCompletedForm = (candidates: string[]) =>
    forms.some((form) => {
      const name = String(form?.name || '').trim().toLowerCase();
      const status = String(form?.status || '').trim().toLowerCase();
      return candidates.some((candidate) => name === candidate.toLowerCase()) && status === 'completed';
    });
  const eligibilityCheckComplete =
    calaimTrackingStatus === 'CalAIM Eligible' ||
    calaimTrackingStatus === 'Not CalAIM Eligible' ||
    hasCompletedForm(['Eligibility Check', 'Eligibility Screenshot']) ||
    Boolean(
      String(app?.lastEligibilityCheckAt || '').trim() ||
        String(app?.lastEligibilityCheckDate || '').trim()
    );
  const allowDraftCaspioPush = Boolean(app?.allowDraftCaspioPush);
  const isDraftLikeForPush =
    String(app?.status || '').trim().toLowerCase() === 'draft' ||
    Boolean(app?.createdByAdmin) ||
    allowDraftCaspioPush;
  const adminIntakeNotes = enrichSingleAuthAdminNotesFromApplication(
    String(app?.adminNotes || '').trim(),
    app as any
  );
  const prePushNotesRaw = String(app?.preAssessmentCareNeedsNotes || '').trim();
  const originalIlsNotesAlreadyPushed = Boolean(app?.caspioNotesLastPushedAt || app?.caspioSent);
  const prePushNotes = (() => {
    if (originalIlsNotesAlreadyPushed) {
      const cleanedRaw = stripOriginalIlsImportNotes(prePushNotesRaw);
      if (cleanedRaw) return cleanedRaw;
      // Do not re-send original MIF / ILS spreadsheet dump after the first notes push.
      if (looksLikeOriginalIlsImportNotes(adminIntakeNotes)) return '';
      return stripOriginalIlsImportNotes(adminIntakeNotes);
    }
    if (prePushNotesRaw && adminIntakeNotes) {
      return dedupeIlsNotesBlocks(mergeNotesAvoidingIlsDuplicate(prePushNotesRaw, adminIntakeNotes));
    }
    return dedupeIlsNotesBlocks(prePushNotesRaw || adminIntakeNotes);
  })();
  const contactFirstName = toClean(app?.bestContactFirstName || app?.referrerFirstName || app?.repFirstName);
  const contactLastName = toClean(app?.bestContactLastName || app?.referrerLastName || app?.repLastName);
  const contactPhone = toClean(app?.bestContactPhone || app?.referrerPhone || app?.repPhone);
  const contactEmail = toClean(app?.bestContactEmail || app?.referrerEmail || app?.repEmail);
  const csSummaryComplete = hasCompletedForm(['CS Summary', 'CS Member Summary']);
  const authRequired = isKaiserAuthReceivedIntake && !allowDraftCaspioPush && !skeletonPushEnabled;
  const alreadyPushedToCaspio = Boolean(app?.caspioSent);
  const kaiserReferralSent = isKaiserReferralSubmitted(app);
  // First Kaiser authorization-request push waits until the referral is sent, so Kaiser_T2038_Requested can be included.
  const kaiserReferralRequiredBeforePush =
    isKaiserHealthPlan && !isKaiserAuthReceivedIntake && !skeletonPushEnabled && !alreadyPushedToCaspio;
  const readinessChecks: CaspioPushReadinessCheck[] = [
    { key: 'memberFirstName', label: 'Member first name', required: true, ready: Boolean(toClean(app?.memberFirstName)) },
    { key: 'memberLastName', label: 'Member last name', required: true, ready: Boolean(toClean(app?.memberLastName)) },
    { key: 'memberMediCalNum', label: 'Medi-Cal Number', required: true, ready: Boolean(mediCalNumberForReadiness) },
    { key: 'authorizationNumber', label: 'Authorization Number T038', required: authRequired, ready: Boolean(toClean(app?.Authorization_Number_T038)) },
    { key: 'authorizationStart', label: 'Authorization Start T2038', required: authRequired, ready: Boolean(toClean(app?.Authorization_Start_T2038)) },
    { key: 'authorizationEnd', label: 'Authorization End T2038', required: authRequired, ready: Boolean(toClean(app?.Authorization_End_T2038)) },
    { key: 'memberMrn', label: 'Member MRN (Kaiser: must start with 0 or 1)', required: isKaiserHealthPlan, ready: isKaiserHealthPlan ? isValidKaiserMrnSelectedForPush : Boolean(toClean(app?.memberMrn)) },
    { key: 'diagnosticCode', label: 'Diagnostic code', required: false, ready: Boolean(toClean(app?.Diagnostic_Code)) },
    {
      key: 'assignedStaff',
      label: unassignedPushAllowed
        ? 'Member assigned to staff (Unassigned until authorization)'
        : 'Member assigned to staff',
      required: true,
      ready: staffRequirementMet,
    },
    { key: 'caspioCalAIMStatus', label: 'CalAIM Status (Authorized, Pending, Member Died, …)', required: true, ready: hasCalAimStatusAssigned },
    { key: 'kaiserStatus', label: 'Kaiser Status determined', required: isKaiserHealthPlan, ready: isRequiredKaiserStatusSelectedForPush },
    {
      key: 'kaiserReferralSent',
      label: 'Kaiser authorization request sent',
      required: kaiserReferralRequiredBeforePush,
      ready: !kaiserReferralRequiredBeforePush || kaiserReferralSent,
    },
    { key: 'socialWorkerHold', label: 'SW Hold for Caspio', required: true, ready: Boolean(requestedSocialWorkerHold) },
    { key: 'contactPerson', label: 'Family/POA contact name', required: !skeletonPushEnabled, ready: Boolean(contactFirstName || contactLastName) },
    { key: 'contactEmail', label: 'Family/POA email', required: !skeletonPushEnabled, ready: Boolean(contactEmail) },
    { key: 'contactPhone', label: 'Family/POA phone', required: !skeletonPushEnabled, ready: Boolean(contactPhone) },
    { key: 'eligibilityCheckComplete', label: 'Eligibility check done (staff on portal)', required: false, ready: eligibilityCheckComplete },
    {
      key: 'mcpNormalHousing',
      label: 'MCP Address for Member (MIF or eligibility)',
      // Required for Kaiser CS Summary push: MIF residential when present, else staff enter at eligibility.
      required: isKaiserHealthPlan && !skeletonPushEnabled,
      ready: resolveMcpMemberAddress(app as any).isComplete,
    },
    { key: 'csSummaryComplete', label: 'CS Summary complete', required: isKaiserHealthPlan && !skeletonPushEnabled && !isDraftLikeForPush, ready: csSummaryComplete },
    { key: 'prePushNotes', label: 'Notes', required: isDraftLikeForPush && !skeletonPushEnabled, ready: Boolean(prePushNotes) },
  ];
  const missingRequiredReadiness = readinessChecks.filter((item) => item.required && !item.ready);
  const readinessComplete = missingRequiredReadiness.length === 0;
  const pushGateMissing: string[] = [];
  if (!staffRequirementMet) {
    pushGateMissing.push(
      unassignedStaffChosen
        ? 'Assigned staff (Unassigned only works with CalAIM Pending + Kaiser T2038 Requested)'
        : 'Assigned staff'
    );
  }
  if (isKaiserHealthPlan && !isRequiredKaiserStatusSelectedForPush) pushGateMissing.push('Kaiser Status');
  if (isKaiserHealthPlan && !isValidKaiserMrnSelectedForPush) {
    pushGateMissing.push('Kaiser MRN (must start with 0 or 1)');
  }
  if (!hasCalAimStatusAssigned) pushGateMissing.push('CalAIM Status');
  if (kaiserReferralRequiredBeforePush && !kaiserReferralSent) {
    pushGateMissing.push('Kaiser authorization request sent');
  }
  const pushGateBlocked = pushGateMissing.length > 0;
  // Staff / Kaiser / CalAIM gates keep the trigger closed. MRN can be reviewed inside the dialog.
  const hardPushGateBlocked =
    !staffRequirementMet ||
    (isKaiserHealthPlan && !isRequiredKaiserStatusSelectedForPush) ||
    !hasCalAimStatusAssigned ||
    (kaiserReferralRequiredBeforePush && !kaiserReferralSent);
  const pushGateBlockedTitle = pushGateBlocked
    ? `Complete before Push to Caspio: ${pushGateMissing.join(', ')}`
    : undefined;

  return {
    skeletonPushEnabled,
    assignedStaffId,
    assignedStaffName,
    isKaiserHealthPlan,
    caspioCalAIMStatus,
    requestedKaiserStatus,
    isRequiredKaiserStatusSelectedForPush,
    memberMrnForKaiserPush,
    isValidKaiserMrnSelectedForPush,
    requestedSocialWorkerHold,
    mediCalNumberForReadiness,
    hasAssignedStaff,
    unassignedStaffChosen,
    unassignedPushAllowed,
    staffRequirementMet,
    kaiserAuthorizationMode,
    isKaiserAuthReceivedIntake,
    derivedCaspioCalAIMStatus,
    hasCalAimStatusAssigned,
    calaimTrackingStatus,
    forms,
    hasCompletedForm,
    eligibilityCheckComplete,
    allowDraftCaspioPush,
    isDraftLikeForPush,
    adminIntakeNotes,
    prePushNotesRaw,
    originalIlsNotesAlreadyPushed,
    prePushNotes,
    contactFirstName,
    contactLastName,
    contactPhone,
    contactEmail,
    csSummaryComplete,
    readinessChecks,
    missingRequiredReadiness,
    readinessComplete,
    pushGateMissing,
    pushGateBlocked,
    hardPushGateBlocked,
    pushGateBlockedTitle,
  };
}
