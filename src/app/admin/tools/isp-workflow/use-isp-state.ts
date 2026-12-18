import { ActiveIntake, AnswerMap, ApplicationClinicalFile, AssignmentInviteActivity, CaspioAssessorRoleInfo, DownloadLog, KaiserMember, PriorSwInviteInfo, StaffOption, SwPortalSupportFile, buildBlankAnswers } from './components/isp-workflow-helpers';
import { type AlftMedListAttachment } from '@/components/alft/AlftMedListUpload';
import { type IspLayoutMode } from '@/lib/isp-layout-mode';
import { type IspVisitLocationSource } from '@/lib/isp-visit-location';
import { useRef, useState } from 'react';

export function useIspState() {

  const [members, setMembers] = useState<KaiserMember[]>([]);
  const [queryText, setQueryText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'rn_visit_needed'>('all');
  const [memberSortDir, setMemberSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [remapFromClientId2, setRemapFromClientId2] = useState('');
  const [remapToClientId2, setRemapToClientId2] = useState('');
  const [isRemappingClientId, setIsRemappingClientId] = useState(false);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [isSyncingMembersCache, setIsSyncingMembersCache] = useState(false);
  const [lastFirestoreSyncLabel, setLastFirestoreSyncLabel] = useState('');
  /** Wall-clock time of the last successful “Refresh from Caspio” click in this session (or from settings). */
  const [lastCaspioRefreshLabel, setLastCaspioRefreshLabel] = useState('');
  const [isPrefilling, setIsPrefilling] = useState(false);
  const didAutoLoadMembersRef = useRef(false);
  const [isRefreshingCaspioFields, setIsRefreshingCaspioFields] = useState(false);
  const [isParsingCompletedPdf, setIsParsingCompletedPdf] = useState(false);
  const [completedPdfParseProgress, setCompletedPdfParseProgress] = useState('');
  const [completedPdfFileName, setCompletedPdfFileName] = useState('');
  /** True after a successful completed-PDF import — Caspio Prefill must not wipe those answers. */
  const [completedPdfImportDone, setCompletedPdfImportDone] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [refreshingSwRnContacts, setRefreshingSwRnContacts] = useState(false);
  const [resolvedPreview, setResolvedPreview] = useState<Record<string, string>>({});
  const [previewMemberId, setPreviewMemberId] = useState('');
  const [lastLoadedLabel, setLastLoadedLabel] = useState('');
  const [answers, setAnswers] = useState<AnswerMap>(() => buildBlankAnswers());
  const [medListAttachment, setMedListAttachment] = useState<AlftMedListAttachment | null>(null);
  const [caspioFilledIds, setCaspioFilledIds] = useState<string[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [socialWorkerName, setSocialWorkerName] = useState('');
  const [socialWorkerEmail, setSocialWorkerEmail] = useState('');
  const [socialWorkerSwId, setSocialWorkerSwId] = useState('');
  /** Caspio MSW vs RN table classification for the assessor being confirmed. */
  const [assessorCaspioRole, setAssessorCaspioRole] = useState<CaspioAssessorRoleInfo | null>(null);
  /** Departed SW already completed/signed the ISP — confirm by name only, skip portal, import PDF. */
  const [formerSwImportMode, setFormerSwImportMode] = useState(false);
  const [confirmedSw, setConfirmedSw] = useState(false);
  const [swPortalActive, setSwPortalActive] = useState<boolean | null>(null);
  const [checkingSwPortal, setCheckingSwPortal] = useState(false);
  const [confirmedFirstReviewer, setConfirmedFirstReviewer] = useState(false);
  const [confirmedRn, setConfirmedRn] = useState(false);
  const [assessmentPurpose, setAssessmentPurpose] = useState<'initial' | 'change_condition' | 'review' | ''>('');
  const [confirmedPurpose, setConfirmedPurpose] = useState(false);
  const [visitLocationSource, setVisitLocationSource] = useState<IspVisitLocationSource | ''>('');
  const [askCaregiverOnArrival, setAskCaregiverOnArrival] = useState(false);
  /** Allow prefill when ISP Contact Phone is missing (caregiver / front desk at RCFE). */
  const [overrideIspContactPhone, setOverrideIspContactPhone] = useState(false);
  const [deletingClinicalFileId, setDeletingClinicalFileId] = useState('');
  const [caspioSourcePreview, setCaspioSourcePreview] = useState<Record<string, unknown>>({});
  const [prefillDataSource, setPrefillDataSource] = useState('');
  const [confirmedIspLocation, setConfirmedIspLocation] = useState(false);
  const [ispLocationUpdating, setIspLocationUpdating] = useState(false);
  const [confirmedClinicalUploads, setConfirmedClinicalUploads] = useState(false);
  const [swPortalSupportFiles, setSwPortalSupportFiles] = useState<SwPortalSupportFile[]>([]);
  const [applicationClinicalFiles, setApplicationClinicalFiles] = useState<ApplicationClinicalFile[]>([]);
  const [applicationClinicalSourceLabel, setApplicationClinicalSourceLabel] = useState('');
  const [loadingApplicationClinical, setLoadingApplicationClinical] = useState(false);
  const [pullingApplicationClinical, setPullingApplicationClinical] = useState(false);
  const [clinicalUploadLabel, setClinicalUploadLabel] = useState('');
  const [clinicalUploadFiles, setClinicalUploadFiles] = useState<File[]>([]);
  const [clinicalUploading, setClinicalUploading] = useState(false);
  const [clinicalUploadProgress, setClinicalUploadProgress] = useState(0);
  const [formPreviewVerified, setFormPreviewVerified] = useState(false);
  const [ispLayoutMode, setIspLayoutMode] = useState<IspLayoutMode>('desktop');
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [socialWorkerCounty, setSocialWorkerCounty] = useState('');
  const [memberCounty, setMemberCounty] = useState('');
  const [routingAutosaveLabel, setRoutingAutosaveLabel] = useState('');
  const [invitePreviewOpen, setInvitePreviewOpen] = useState(false);
  const [invitePreviewBody, setInvitePreviewBody] = useState('');
  const lastAutosavedRoutingKey = useRef('');
  const routingPersistInFlightRef = useRef(false);
  const routingWriteCooldownUntilRef = useRef(0);
  const visitLocationSourceRef = useRef(visitLocationSource);
  const assessmentPurposeRef = useRef(assessmentPurpose);
  const autoStaleSyncInFlightRef = useRef(false);
  const syncMembersCacheFromCaspioRef = useRef<() => Promise<void>>(async () => undefined);
  const loadCaspioFieldPreviewRef = useRef<
    (
      memberIdRaw: string,
      memberOverride?: KaiserMember | null,
      options?: { preferLive?: boolean; assessorTypeOverride?: 'msw' | 'rn' }
    ) => Promise<boolean>
  >(async () => false);
  const formWorkInProgressRef = useRef(false);

  const [assignmentActivity, setAssignmentActivity] = useState<AssignmentInviteActivity>({});
  const [sentToIlsManual, setSentToIlsManual] = useState(false);
  const [sentToIlsDate, setSentToIlsDate] = useState('');
  const [sentToIlsSaving, setSentToIlsSaving] = useState(false);
  const [sentToIlsSource, setSentToIlsSource] = useState('');
  /** Staff who verified Sent to ILS (dropdown). */
  const [sentToIlsVerifierUid, setSentToIlsVerifierUid] = useState('');
  const [sentToIlsVerifiedAtIso, setSentToIlsVerifiedAtIso] = useState('');
  const [sentToIlsVerifiedByName, setSentToIlsVerifiedByName] = useState('');
  const [sentToIlsVerifiedByEmail, setSentToIlsVerifiedByEmail] = useState('');
  const [priorInvitePrompt, setPriorInvitePrompt] = useState<PriorSwInviteInfo | null>(null);
  const [priorInviteBanner, setPriorInviteBanner] = useState<PriorSwInviteInfo | null>(null);
  const [restartFromBeginning, setRestartFromBeginning] = useState(false);
  const [startOverConfirmOpen, setStartOverConfirmOpen] = useState(false);
  const [cancelInviteConfirmOpen, setCancelInviteConfirmOpen] = useState(false);
  const [cancelInviteNotifySw, setCancelInviteNotifySw] = useState(true);
  const [cancelInviteReason, setCancelInviteReason] = useState('');
  const [cancellingSwInvite, setCancellingSwInvite] = useState(false);
  const [differentSwInviteWarn, setDifferentSwInviteWarn] = useState<{
    priorEmail: string;
    nextEmail: string;
    priorAt?: string;
  } | null>(null);
  const [checkingPriorInvite, setCheckingPriorInvite] = useState(false);
  const acknowledgedPriorMemberRef = useRef<string>('');

  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  /** All admin/staff for Sent to ILS verifier dropdown (broader than ISP reviewers). */
  const [ilsVerifierStaffOptions, setIlsVerifierStaffOptions] = useState<StaffOption[]>([]);
  const [rnOptions, setRnOptions] = useState<StaffOption[]>([]);
  const [assessorType, setAssessorType] = useState<'msw' | 'rn'>('msw');
  const [firstReviewerUid, setFirstReviewerUid] = useState('');
  const [rnUid, setRnUid] = useState('');
  const [savingRouting, setSavingRouting] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [ispDownloadConfirm, setIspDownloadConfirm] = useState<{
    versionAtIso: string;
    versionLabel: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmEdits, setConfirmEdits] = useState(false);
  const [resendRnDialogOpen, setResendRnDialogOpen] = useState(false);
  const [resendRnNote, setResendRnNote] = useState('');
  const [confirmResendRnSendOpen, setConfirmResendRnSendOpen] = useState(false);
  const [activeIntake, setActiveIntake] = useState<ActiveIntake | null>(null);
  const [downloadLogs, setDownloadLogs] = useState<DownloadLog[]>([]);
  const [lastDownloadName, setLastDownloadName] = useState('');
  const [lastDownloadedAt, setLastDownloadedAt] = useState('');
  const previousSelectedMemberIdRef = useRef<string>('');

  return {
    members,
    setMembers,
    queryText,
    setQueryText,
    statusFilter,
    setStatusFilter,
    memberSortDir,
    setMemberSortDir,
    selectedClientId,
    setSelectedClientId,
    remapFromClientId2,
    setRemapFromClientId2,
    remapToClientId2,
    setRemapToClientId2,
    isRemappingClientId,
    setIsRemappingClientId,
    isLoadingMembers,
    setIsLoadingMembers,
    isSyncingMembersCache,
    setIsSyncingMembersCache,
    lastFirestoreSyncLabel,
    setLastFirestoreSyncLabel,
    lastCaspioRefreshLabel,
    setLastCaspioRefreshLabel,
    isPrefilling,
    setIsPrefilling,
    didAutoLoadMembersRef,
    isRefreshingCaspioFields,
    setIsRefreshingCaspioFields,
    isParsingCompletedPdf,
    setIsParsingCompletedPdf,
    completedPdfParseProgress,
    setCompletedPdfParseProgress,
    completedPdfFileName,
    setCompletedPdfFileName,
    completedPdfImportDone,
    setCompletedPdfImportDone,
    isLoadingPreview,
    setIsLoadingPreview,
    previewError,
    setPreviewError,
    refreshingSwRnContacts,
    setRefreshingSwRnContacts,
    resolvedPreview,
    setResolvedPreview,
    previewMemberId,
    setPreviewMemberId,
    lastLoadedLabel,
    setLastLoadedLabel,
    answers,
    setAnswers,
    medListAttachment,
    setMedListAttachment,
    caspioFilledIds,
    setCaspioFilledIds,
    showForm,
    setShowForm,
    socialWorkerName,
    setSocialWorkerName,
    socialWorkerEmail,
    setSocialWorkerEmail,
    socialWorkerSwId,
    setSocialWorkerSwId,
    assessorCaspioRole,
    setAssessorCaspioRole,
    formerSwImportMode,
    setFormerSwImportMode,
    confirmedSw,
    setConfirmedSw,
    swPortalActive,
    setSwPortalActive,
    checkingSwPortal,
    setCheckingSwPortal,
    confirmedFirstReviewer,
    setConfirmedFirstReviewer,
    confirmedRn,
    setConfirmedRn,
    assessmentPurpose,
    setAssessmentPurpose,
    confirmedPurpose,
    setConfirmedPurpose,
    visitLocationSource,
    setVisitLocationSource,
    askCaregiverOnArrival,
    setAskCaregiverOnArrival,
    overrideIspContactPhone,
    setOverrideIspContactPhone,
    deletingClinicalFileId,
    setDeletingClinicalFileId,
    caspioSourcePreview,
    setCaspioSourcePreview,
    prefillDataSource,
    setPrefillDataSource,
    confirmedIspLocation,
    setConfirmedIspLocation,
    ispLocationUpdating,
    setIspLocationUpdating,
    confirmedClinicalUploads,
    setConfirmedClinicalUploads,
    swPortalSupportFiles,
    setSwPortalSupportFiles,
    applicationClinicalFiles,
    setApplicationClinicalFiles,
    applicationClinicalSourceLabel,
    setApplicationClinicalSourceLabel,
    loadingApplicationClinical,
    setLoadingApplicationClinical,
    pullingApplicationClinical,
    setPullingApplicationClinical,
    clinicalUploadLabel,
    setClinicalUploadLabel,
    clinicalUploadFiles,
    setClinicalUploadFiles,
    clinicalUploading,
    setClinicalUploading,
    clinicalUploadProgress,
    setClinicalUploadProgress,
    formPreviewVerified,
    setFormPreviewVerified,
    ispLayoutMode,
    setIspLayoutMode,
    isSendingInvite,
    setIsSendingInvite,
    socialWorkerCounty,
    setSocialWorkerCounty,
    memberCounty,
    setMemberCounty,
    routingAutosaveLabel,
    setRoutingAutosaveLabel,
    invitePreviewOpen,
    setInvitePreviewOpen,
    invitePreviewBody,
    setInvitePreviewBody,
    lastAutosavedRoutingKey,
    routingPersistInFlightRef,
    routingWriteCooldownUntilRef,
    visitLocationSourceRef,
    assessmentPurposeRef,
    autoStaleSyncInFlightRef,
    syncMembersCacheFromCaspioRef,
    loadCaspioFieldPreviewRef,
    formWorkInProgressRef,
    assignmentActivity,
    setAssignmentActivity,
    sentToIlsManual,
    setSentToIlsManual,
    sentToIlsDate,
    setSentToIlsDate,
    sentToIlsSaving,
    setSentToIlsSaving,
    sentToIlsSource,
    setSentToIlsSource,
    sentToIlsVerifierUid,
    setSentToIlsVerifierUid,
    sentToIlsVerifiedAtIso,
    setSentToIlsVerifiedAtIso,
    sentToIlsVerifiedByName,
    setSentToIlsVerifiedByName,
    sentToIlsVerifiedByEmail,
    setSentToIlsVerifiedByEmail,
    priorInvitePrompt,
    setPriorInvitePrompt,
    priorInviteBanner,
    setPriorInviteBanner,
    restartFromBeginning,
    setRestartFromBeginning,
    startOverConfirmOpen,
    setStartOverConfirmOpen,
    cancelInviteConfirmOpen,
    setCancelInviteConfirmOpen,
    cancelInviteNotifySw,
    setCancelInviteNotifySw,
    cancelInviteReason,
    setCancelInviteReason,
    cancellingSwInvite,
    setCancellingSwInvite,
    differentSwInviteWarn,
    setDifferentSwInviteWarn,
    checkingPriorInvite,
    setCheckingPriorInvite,
    acknowledgedPriorMemberRef,
    staffOptions,
    setStaffOptions,
    ilsVerifierStaffOptions,
    setIlsVerifierStaffOptions,
    rnOptions,
    setRnOptions,
    assessorType,
    setAssessorType,
    firstReviewerUid,
    setFirstReviewerUid,
    rnUid,
    setRnUid,
    savingRouting,
    setSavingRouting,
    busyAction,
    setBusyAction,
    ispDownloadConfirm,
    setIspDownloadConfirm,
    rejectReason,
    setRejectReason,
    confirmEdits,
    setConfirmEdits,
    resendRnDialogOpen,
    setResendRnDialogOpen,
    resendRnNote,
    setResendRnNote,
    confirmResendRnSendOpen,
    setConfirmResendRnSendOpen,
    activeIntake,
    setActiveIntake,
    downloadLogs,
    setDownloadLogs,
    lastDownloadName,
    setLastDownloadName,
    lastDownloadedAt,
    setLastDownloadedAt,
    previousSelectedMemberIdRef,
  };
}

export type IspState = ReturnType<typeof useIspState>;
