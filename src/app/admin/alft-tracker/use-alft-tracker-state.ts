import { AlftAssignmentQueueRow, StaffOption, StandaloneUpload } from './components/alft-tracker-helpers';
import { type AlftMedListAttachment } from '@/components/alft/AlftMedListUpload';
import { createInitialExactAlftAnswers } from '@/components/alft/ExactAlftQuestionnaire';
import { useRef, useState } from 'react';

export function useAlftTrackerState() {

  const [rows, setRows] = useState<StandaloneUpload[]>([]);
  const [assignmentRows, setAssignmentRows] = useState<AlftAssignmentQueueRow[]>([]);
  const [search, setSearch] = useState('');
  const [focusId, setFocusId] = useState('');
  const [expandedMemberId, setExpandedMemberId] = useState('');

  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignKind] = useState<'rn' | 'staff'>('rn');
  const [assignRow, setAssignRow] = useState<StandaloneUpload | null>(null);
  const [assignUid, setAssignUid] = useState<string>('');

  const [revOpen, setRevOpen] = useState(false);
  const [revRow, setRevRow] = useState<StandaloneUpload | null>(null);
  const [revFile, setRevFile] = useState<File | null>(null);
  const [revNote, setRevNote] = useState('');
  const [revUploading, setRevUploading] = useState(false);
  const [revProgress, setRevProgress] = useState(0);

  const [sigRequestingId, setSigRequestingId] = useState('');
  const [routingToFinalManagerId, setRoutingToFinalManagerId] = useState('');
  const [sendingCompletedId, setSendingCompletedId] = useState('');
  const [removingFromTrackerId, setRemovingFromTrackerId] = useState('');
  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);
  const [sendConfirmChecked, setSendConfirmChecked] = useState(false);
  const [sendConfirmRow, setSendConfirmRow] = useState<StandaloneUpload | null>(null);
  const [managerReviewingId, setManagerReviewingId] = useState('');
  const [rejectingId, setRejectingId] = useState('');
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectRow, setRejectRow] = useState<StandaloneUpload | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectTarget, setRejectTarget] = useState<'sw' | 'staff' | 'rn'>('sw');
  const [resendRnDialogOpen, setResendRnDialogOpen] = useState(false);
  const [resendRnRow, setResendRnRow] = useState<StandaloneUpload | null>(null);
  const [resendRnNote, setResendRnNote] = useState('');
  const [approvePreviewOpen, setApprovePreviewOpen] = useState(false);
  const [approvePreviewRow, setApprovePreviewRow] = useState<StandaloneUpload | null>(null);
  const [sigDialogOpen, setSigDialogOpen] = useState(false);
  const [sigDialog, setSigDialog] = useState<{
    intakeId: string;
    requestId: string;
    rnSignUrl: string;
    mswSignUrl: string;
    rnEmailSent: boolean;
    mswEmailSent: boolean;
  } | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editRow, setEditRow] = useState<StandaloneUpload | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [packetDownloading, setPacketDownloading] = useState(false);
  const [ispDownloadConfirm, setIspDownloadConfirm] = useState<{
    action: 'approved' | 'rebuild';
    versionAtIso: string;
    versionLabel: string;
    answersSnapshot: Record<string, string | string[]>;
  } | null>(null);
  const [sentToIlsDialogOpen, setSentToIlsDialogOpen] = useState(false);
  const [sentToIlsDate, setSentToIlsDate] = useState('');
  const [sentToIlsConfirmChecked, setSentToIlsConfirmChecked] = useState(false);
  const [sentToIlsSaving, setSentToIlsSaving] = useState(false);
  const editSavingRef = useRef(false);
  const [editExactAnswers, setEditExactAnswers] = useState<Record<string, string | string[]>>(() =>
    createInitialExactAlftAnswers()
  );
  const [editTransitionSummary, setEditTransitionSummary] = useState('');
  const [editRequestedActions, setEditRequestedActions] = useState('');
  const [editBarriersAndRisks, setEditBarriersAndRisks] = useState('');
  const [editAdditionalNotes, setEditAdditionalNotes] = useState('');
  const [editMedListAttachment, setEditMedListAttachment] = useState<AlftMedListAttachment | null>(null);
  const [editConfirmEdits, setEditConfirmEdits] = useState(false);
  const [editRnTierAdminReviewed, setEditRnTierAdminReviewed] = useState(false);
  const [editRnTierAdminNotes, setEditRnTierAdminNotes] = useState('');
  const [editAdminTierAgree, setEditAdminTierAgree] = useState<'' | 'yes' | 'no'>('');
  const [editAdminTierPick, setEditAdminTierPick] = useState('');
  const [rnOpeningSignLink, setRnOpeningSignLink] = useState(false);
  const [rnSuggestedTier, setRnSuggestedTier] = useState('');
  const [rnSignName, setRnSignName] = useState('');
  const [rnSignLicense, setRnSignLicense] = useState('');
  const [rnSignConsent, setRnSignConsent] = useState(false);
  const [editAutosaveAt, setEditAutosaveAt] = useState<string | null>(null);
  const [editAutosaveStatus, setEditAutosaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const editAutosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipEditAutosaveRef = useRef(false);
  const [isKaiserAssignmentManager, setIsKaiserAssignmentManager] = useState(false);
  const [isKaiserStaff, setIsKaiserStaff] = useState(false);
  const [isRnStaff, setIsRnStaff] = useState(false);
  const [startingWorkflowFor, setStartingWorkflowFor] = useState('');
  const [verifyingMemberId, setVerifyingMemberId] = useState('');
  const [swEmailPreviewUseTestOverride, setSwEmailPreviewUseTestOverride] = useState(false);
  const [swEmailPreviewTestEmail, setSwEmailPreviewTestEmail] = useState('');
  const [dummySendRnEmail, setDummySendRnEmail] = useState('');
  const [dummySendManagerEmail, setDummySendManagerEmail] = useState('');
  const [dummySendCompletedEmail, setDummySendCompletedEmail] = useState('');
  const [swEmailPreviewOpen, setSwEmailPreviewOpen] = useState(false);
  const [swEmailPreviewRow, setSwEmailPreviewRow] = useState<AlftAssignmentQueueRow | null>(null);
  const [swEmailPreviewEditableBody, setSwEmailPreviewEditableBody] = useState('');
  /** Confirm before SW/RN resend emails actually leave. */
  const [confirmResendSwSendOpen, setConfirmResendSwSendOpen] = useState(false);
  const [confirmResendRnSendOpen, setConfirmResendRnSendOpen] = useState(false);
  const [swEmailById, setSwEmailById] = useState<Record<string, string>>({});
  const [swSupportUploadFiles, setSwSupportUploadFiles] = useState<File[]>([]);
  const [swSupportUploadLabel, setSwSupportUploadLabel] = useState('');
  const [swSupportUploading, setSwSupportUploading] = useState(false);
  const [swSupportUploadProgress, setSwSupportUploadProgress] = useState(0);

  return {
    rows,
    setRows,
    assignmentRows,
    setAssignmentRows,
    search,
    setSearch,
    focusId,
    setFocusId,
    expandedMemberId,
    setExpandedMemberId,
    staffOptions,
    setStaffOptions,
    staffLoading,
    setStaffLoading,
    assignOpen,
    setAssignOpen,
    assignKind,
    assignRow,
    setAssignRow,
    assignUid,
    setAssignUid,
    revOpen,
    setRevOpen,
    revRow,
    setRevRow,
    revFile,
    setRevFile,
    revNote,
    setRevNote,
    revUploading,
    setRevUploading,
    revProgress,
    setRevProgress,
    sigRequestingId,
    setSigRequestingId,
    routingToFinalManagerId,
    setRoutingToFinalManagerId,
    sendingCompletedId,
    setSendingCompletedId,
    removingFromTrackerId,
    setRemovingFromTrackerId,
    sendConfirmOpen,
    setSendConfirmOpen,
    sendConfirmChecked,
    setSendConfirmChecked,
    sendConfirmRow,
    setSendConfirmRow,
    managerReviewingId,
    setManagerReviewingId,
    rejectingId,
    setRejectingId,
    rejectDialogOpen,
    setRejectDialogOpen,
    rejectRow,
    setRejectRow,
    rejectReason,
    setRejectReason,
    rejectTarget,
    setRejectTarget,
    resendRnDialogOpen,
    setResendRnDialogOpen,
    resendRnRow,
    setResendRnRow,
    resendRnNote,
    setResendRnNote,
    approvePreviewOpen,
    setApprovePreviewOpen,
    approvePreviewRow,
    setApprovePreviewRow,
    sigDialogOpen,
    setSigDialogOpen,
    sigDialog,
    setSigDialog,
    editOpen,
    setEditOpen,
    editRow,
    setEditRow,
    editSaving,
    setEditSaving,
    packetDownloading,
    setPacketDownloading,
    ispDownloadConfirm,
    setIspDownloadConfirm,
    sentToIlsDialogOpen,
    setSentToIlsDialogOpen,
    sentToIlsDate,
    setSentToIlsDate,
    sentToIlsConfirmChecked,
    setSentToIlsConfirmChecked,
    sentToIlsSaving,
    setSentToIlsSaving,
    editSavingRef,
    editExactAnswers,
    setEditExactAnswers,
    editTransitionSummary,
    setEditTransitionSummary,
    editRequestedActions,
    setEditRequestedActions,
    editBarriersAndRisks,
    setEditBarriersAndRisks,
    editAdditionalNotes,
    setEditAdditionalNotes,
    editMedListAttachment,
    setEditMedListAttachment,
    editConfirmEdits,
    setEditConfirmEdits,
    editRnTierAdminReviewed,
    setEditRnTierAdminReviewed,
    editRnTierAdminNotes,
    setEditRnTierAdminNotes,
    editAdminTierAgree,
    setEditAdminTierAgree,
    editAdminTierPick,
    setEditAdminTierPick,
    rnOpeningSignLink,
    setRnOpeningSignLink,
    rnSuggestedTier,
    setRnSuggestedTier,
    rnSignName,
    setRnSignName,
    rnSignLicense,
    setRnSignLicense,
    rnSignConsent,
    setRnSignConsent,
    editAutosaveAt,
    setEditAutosaveAt,
    editAutosaveStatus,
    setEditAutosaveStatus,
    editAutosaveTimerRef,
    skipEditAutosaveRef,
    isKaiserAssignmentManager,
    setIsKaiserAssignmentManager,
    isKaiserStaff,
    setIsKaiserStaff,
    isRnStaff,
    setIsRnStaff,
    startingWorkflowFor,
    setStartingWorkflowFor,
    verifyingMemberId,
    setVerifyingMemberId,
    swEmailPreviewUseTestOverride,
    setSwEmailPreviewUseTestOverride,
    swEmailPreviewTestEmail,
    setSwEmailPreviewTestEmail,
    dummySendRnEmail,
    setDummySendRnEmail,
    dummySendManagerEmail,
    setDummySendManagerEmail,
    dummySendCompletedEmail,
    setDummySendCompletedEmail,
    swEmailPreviewOpen,
    setSwEmailPreviewOpen,
    swEmailPreviewRow,
    setSwEmailPreviewRow,
    swEmailPreviewEditableBody,
    setSwEmailPreviewEditableBody,
    confirmResendSwSendOpen,
    setConfirmResendSwSendOpen,
    confirmResendRnSendOpen,
    setConfirmResendRnSendOpen,
    swEmailById,
    setSwEmailById,
    swSupportUploadFiles,
    setSwSupportUploadFiles,
    swSupportUploadLabel,
    setSwSupportUploadLabel,
    swSupportUploading,
    setSwSupportUploading,
    swSupportUploadProgress,
    setSwSupportUploadProgress,
  };
}

export type AlftTrackerState = ReturnType<typeof useAlftTrackerState>;
