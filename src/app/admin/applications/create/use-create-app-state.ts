// All plain useState state for this page, in one place.
// Handler hooks receive this object (see CreateAppState) instead of dozens of individual setters.
import { useState, useRef } from 'react';
import { EMPTY_SINGLE_AUTH_CONTACT_PREVIEW, getEmptyMemberData } from './components/member-data-helpers';
import { KaiserIlsImportRow, IlsDuplicateMatch } from './components/kaiser-ils-import-helpers';
import { type IlsMifConsolidationRunRecord, type IlsMifUploadedFileRecord } from '@/lib/ils-mif-parse';
import { type SkeletonNeedsCaspioPushRow, IlsDecisionLogState, IlsDecisionPreviewDraft } from './components/create-application-types';

export function useCreateAppState() {
const [isCreating, setIsCreating] = useState(false);
const [intakeType, setIntakeType] = useState<'standard' | 'kaiser_auth_received_via_ils'>('standard');
/** After Option 2: choose Single Auth PDF vs Pull from MIF consolidator. */
  const [kaiserIlsPath, setKaiserIlsPath] = useState<'single_auth' | 'pull_from_mif' | ''>('');
const [kaiserStaffList, setKaiserStaffList] = useState<Array<{ uid: string; displayName: string; email: string }>>([]);
const [, setIsLoadingKaiserStaff] = useState(false);
const [selectedAssignedStaffId, setSelectedAssignedStaffId] = useState('');
const [selectedAssignedStaffName, setSelectedAssignedStaffName] = useState('');
const [, setSelectedStaffActionItemCount] = useState(0);
const [eligibilityScreenshotFiles, setEligibilityScreenshotFiles] = useState<File[]>([]);
const [serviceRequestFile, setServiceRequestFile] = useState<File | null>(null);
const [serviceRequestFiles, setServiceRequestFiles] = useState<File[]>([]);
const [isParsingServiceRequest, setIsParsingServiceRequest] = useState(false);
const [serviceRequestParsedFields, setServiceRequestParsedFields] = useState<string[]>([]);
const [serviceRequestWarnings, setServiceRequestWarnings] = useState<string[]>([]);
const [, setServiceRequestParseMode] = useState<'none' | 'text' | 'vision'>('none');
const [, setServiceRequestTextPreview] = useState('');
const [, setIlsRowEligibilityFiles] = useState<Record<string, File[]>>({});
const [singleAuthContactPreview, setSingleAuthContactPreview] = useState<{
    memberPhone: string;
    cellPhone: string;
    memberEmail: string;
  }>(EMPTY_SINGLE_AUTH_CONTACT_PREVIEW);
const [ilsSpreadsheetFileName, setIlsSpreadsheetFileName] = useState('');
const [ilsImportRows, setIlsImportRows] = useState<KaiserIlsImportRow[]>([]);
const [ilsImportSelected, setIlsImportSelected] = useState<Record<string, boolean>>({});
const [pickedIlsRowId, setPickedIlsRowId] = useState('');
const [activeSpreadsheetUploadLogId, setActiveSpreadsheetUploadLogId] = useState('');
const [showOnlyNotInCaspio, setShowOnlyNotInCaspio] = useState(false);
const [ilsPickerSearch, setIlsPickerSearch] = useState('');
const [ilsPickerSearchMode, setIlsPickerSearchMode] = useState<'all' | 'lastName' | 'mrn'>('all');
const [isExcludingFromCreateApp, setIsExcludingFromCreateApp] = useState(false);
const [isParsingIlsSpreadsheet, setIsParsingIlsSpreadsheet] = useState(false);
const [isCheckingCaspioExisting, setIsCheckingCaspioExisting] = useState(false);
/** Nested Caspio checks share one flag so a finished inner check cannot look done while the outer pull is still running. */
const caspioCheckDepthRef = useRef(0);
const beginCaspioExistingCheck = () => {
  caspioCheckDepthRef.current += 1;
  setIsCheckingCaspioExisting(true);
};
const endCaspioExistingCheck = () => {
  caspioCheckDepthRef.current = Math.max(0, caspioCheckDepthRef.current - 1);
  if (caspioCheckDepthRef.current === 0) setIsCheckingCaspioExisting(false);
};
const [hasMifCaspioRefresh, setHasMifCaspioRefresh] = useState(false);
const [mifLastCaspioRefreshAtIso, setMifLastCaspioRefreshAtIso] = useState('');
const [consolidatorRuns, setConsolidatorRuns] = useState<IlsMifConsolidationRunRecord[]>([]);
const [consolidatorUploadedFiles, setConsolidatorUploadedFiles] = useState<IlsMifUploadedFileRecord[]>([]);
const [selectedConsolidatorRunId, setSelectedConsolidatorRunId] = useState('');
const [createAppLoadedRunId, setCreateAppLoadedRunId] = useState('');
const [createAppLoadedAtIso, setCreateAppLoadedAtIso] = useState('');
const [isLoadingCreateAppMifList, setIsLoadingCreateAppMifList] = useState(false);
const createAppAutoLoadStartedRef = useRef(false);
const [createAppLoadSkipStats, setCreateAppLoadSkipStats] = useState({
    skippedSkeleton: 0,
    skippedInCaspio: 0,
  });
const [skeletonNeedsCaspioPushRows, setSkeletonNeedsCaspioPushRows] = useState<
    SkeletonNeedsCaspioPushRow[]
  >([]);
const [notInCaspioCardActive, setNotInCaspioCardActive] = useState(false);
const [isLoadingConsolidatorRuns, setIsLoadingConsolidatorRuns] = useState(false);
const [mifMasterSearchMrn, setMifMasterSearchMrn] = useState('');
const [mifMasterSearchLastName, setMifMasterSearchLastName] = useState('');
const [mifMasterSearchFirstName, setMifMasterSearchFirstName] = useState('');
const [mifMasterSearchMediCal, setMifMasterSearchMediCal] = useState('');
const [isSearchingMifMaster, setIsSearchingMifMaster] = useState(false);
const [mifMasterSearchResult, setMifMasterSearchResult] = useState<{
    exists: boolean;
    matchLabel: string;
    matchedBy: string;
    queriedAs: string;
    runLabel?: string;
    createAppEligible?: boolean;
    createAppExcludeReason?: string;
    skeletonApplicationId?: string;
  } | null>(null);
const [singleAuthMifMasterHit, setSingleAuthMifMasterHit] = useState<{
    exists: boolean;
    matchLabel: string;
    matchedBy: string;
    runLabel?: string;
    caspioExists?: boolean;
    caspioMatchLabel?: string;
    alreadyInApp?: boolean;
    existingApplicationIds?: string[];
    existingApplicationLabels?: string[];
    /** MRN/CIN hit a differently named person — warn only, do not hard-block. */
    mrnNameConflict?: boolean;
    mrnNameConflictLabels?: string[];
    mrnNameConflictIds?: string[];
  } | null>(null);
const [singleAuthIlsDecisionLog, setSingleAuthIlsDecisionLog] = useState<IlsDecisionLogState | null>(null);
const [, setCheckingRowDuplicates] = useState<Record<string, boolean>>({});
const [, setIlsRowDuplicateMatches] = useState<Record<string, IlsDuplicateMatch[]>>({});
const [sendingIlsDecisionRowId, setSendingIlsDecisionRowId] = useState('');
const [ilsDecisionLogByRowId, setIlsDecisionLogByRowId] = useState<Record<string, IlsDecisionLogState>>({});
const [pendingIlsDecisionDraft, setPendingIlsDecisionDraft] = useState<IlsDecisionPreviewDraft | null>(null);
const [isLoadingIntroEmailPreview, setIsLoadingIntroEmailPreview] = useState(false);
const [isSendingIntroEmail, setIsSendingIntroEmail] = useState(false);
const [introEmailDraft, setIntroEmailDraft] = useState<{
    to: string;
    subject: string;
    message: string;
    senderFrom?: string;
    senderWarning?: string;
    senderUsesFallbackFrom?: boolean;
  } | null>(null);
const [lastCreatedSkeleton, setLastCreatedSkeleton] = useState<{ applicationId: string; memberName: string; clientId2: string } | null>(null);
const ilsSpreadsheetInputRef = useRef<HTMLInputElement | null>(null);
const serviceRequestFileInputRef = useRef<HTMLInputElement | null>(null);
const parseAbortControllerRef = useRef<AbortController | null>(null);
const parsedSingleAuthFilesRef = useRef<Record<string, File>>({});
const ilsSpreadsheetSourceFileRef = useRef<File | null>(null);
const ilsDuplicateIndexWarningShownRef = useRef(false);
const spreadsheetLogPermissionWarnedRef = useRef(false);
const createApplicationRef = useRef<() => Promise<string | null> | string | null>(() => null);
const [memberData, setMemberData] = useState(getEmptyMemberData);
const focusNotInCaspioHandledRef = useRef(false);

  return {
    isCreating,
    setIsCreating,
    intakeType,
    setIntakeType,
    kaiserIlsPath,
    setKaiserIlsPath,
    kaiserStaffList,
    setKaiserStaffList,
    setIsLoadingKaiserStaff,
    selectedAssignedStaffId,
    setSelectedAssignedStaffId,
    selectedAssignedStaffName,
    setSelectedAssignedStaffName,
    setSelectedStaffActionItemCount,
    eligibilityScreenshotFiles,
    setEligibilityScreenshotFiles,
    serviceRequestFile,
    setServiceRequestFile,
    serviceRequestFiles,
    setServiceRequestFiles,
    isParsingServiceRequest,
    setIsParsingServiceRequest,
    serviceRequestParsedFields,
    setServiceRequestParsedFields,
    serviceRequestWarnings,
    setServiceRequestWarnings,
    setServiceRequestParseMode,
    setServiceRequestTextPreview,
    setIlsRowEligibilityFiles,
    singleAuthContactPreview,
    setSingleAuthContactPreview,
    ilsSpreadsheetFileName,
    setIlsSpreadsheetFileName,
    ilsImportRows,
    setIlsImportRows,
    ilsImportSelected,
    setIlsImportSelected,
    pickedIlsRowId,
    setPickedIlsRowId,
    activeSpreadsheetUploadLogId,
    setActiveSpreadsheetUploadLogId,
    showOnlyNotInCaspio,
    setShowOnlyNotInCaspio,
    ilsPickerSearch,
    setIlsPickerSearch,
    ilsPickerSearchMode,
    setIlsPickerSearchMode,
    isExcludingFromCreateApp,
    setIsExcludingFromCreateApp,
    isParsingIlsSpreadsheet,
    setIsParsingIlsSpreadsheet,
    isCheckingCaspioExisting,
    setIsCheckingCaspioExisting,
    beginCaspioExistingCheck,
    endCaspioExistingCheck,
    hasMifCaspioRefresh,
    setHasMifCaspioRefresh,
    mifLastCaspioRefreshAtIso,
    setMifLastCaspioRefreshAtIso,
    consolidatorRuns,
    setConsolidatorRuns,
    consolidatorUploadedFiles,
    setConsolidatorUploadedFiles,
    selectedConsolidatorRunId,
    setSelectedConsolidatorRunId,
    createAppLoadedRunId,
    setCreateAppLoadedRunId,
    createAppLoadedAtIso,
    setCreateAppLoadedAtIso,
    isLoadingCreateAppMifList,
    setIsLoadingCreateAppMifList,
    createAppAutoLoadStartedRef,
    createAppLoadSkipStats,
    setCreateAppLoadSkipStats,
    skeletonNeedsCaspioPushRows,
    setSkeletonNeedsCaspioPushRows,
    notInCaspioCardActive,
    setNotInCaspioCardActive,
    isLoadingConsolidatorRuns,
    setIsLoadingConsolidatorRuns,
    mifMasterSearchMrn,
    setMifMasterSearchMrn,
    mifMasterSearchLastName,
    setMifMasterSearchLastName,
    mifMasterSearchFirstName,
    setMifMasterSearchFirstName,
    mifMasterSearchMediCal,
    setMifMasterSearchMediCal,
    isSearchingMifMaster,
    setIsSearchingMifMaster,
    mifMasterSearchResult,
    setMifMasterSearchResult,
    singleAuthMifMasterHit,
    setSingleAuthMifMasterHit,
    singleAuthIlsDecisionLog,
    setSingleAuthIlsDecisionLog,
    setCheckingRowDuplicates,
    setIlsRowDuplicateMatches,
    sendingIlsDecisionRowId,
    setSendingIlsDecisionRowId,
    ilsDecisionLogByRowId,
    setIlsDecisionLogByRowId,
    pendingIlsDecisionDraft,
    setPendingIlsDecisionDraft,
    isLoadingIntroEmailPreview,
    setIsLoadingIntroEmailPreview,
    isSendingIntroEmail,
    setIsSendingIntroEmail,
    introEmailDraft,
    setIntroEmailDraft,
    lastCreatedSkeleton,
    setLastCreatedSkeleton,
    ilsSpreadsheetInputRef,
    serviceRequestFileInputRef,
    parseAbortControllerRef,
    parsedSingleAuthFilesRef,
    ilsSpreadsheetSourceFileRef,
    ilsDuplicateIndexWarningShownRef,
    spreadsheetLogPermissionWarnedRef,
    createApplicationRef,
    memberData,
    setMemberData,
    focusNotInCaspioHandledRef,
  };
}

export type CreateAppState = ReturnType<typeof useCreateAppState>;
