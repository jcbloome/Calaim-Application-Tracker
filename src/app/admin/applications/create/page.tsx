'use client';

import { useHardFallbackNavigation } from '@/hooks/use-hard-fallback-navigation';
import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ArrowLeft, FileText, Users } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser, useStorage } from '@/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MIF_SERVICE_DELIVERY_FORM_NAME } from '@/lib/mif-service-delivery-form';
import { toMmDdYyyy, toDateInputValue, toNameCase, normalizeMediCalNumber, normalizeMemberSex, inferCountyFromCityZip, COUNTY_UNDETERMINED_MESSAGE, inferStateFromCityZip } from './components/service-request-parsing';
import { normalizeUsZip } from './components/kaiser-ils-import-helpers';
import { IntakeTypeSelector } from './components/IntakeTypeSelector';
import { SingleAuthPdfPanel } from './components/SingleAuthPdfPanel';
import { PrimaryContactSection } from './components/PrimaryContactSection';
import { CreateApplicationSubmitBar } from './components/CreateApplicationSubmitBar';
import { MifPullPanel } from './components/MifPullPanel';
import { useCreateAppState } from './use-create-app-state';
import { useCreateAppBasics } from './use-create-app-basics';
import { useCreateAppIlsForm } from './use-create-app-ils-form';
import { useCreateAppIlsImport } from './use-create-app-ils-import';
import { useCreateAppMifNew } from './use-create-app-mif-new';
import { useCreateAppIlsRows } from './use-create-app-ils-rows';
import { useCreateAppServiceRequest } from './use-create-app-service-request';
import { useCreateAppSubmit } from './use-create-app-submit';
import { useCreateAppEmailTools } from './use-create-app-email-tools';

export default function CreateApplicationPage() {
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const { toast } = useToast();
  const firestore = useFirestore();
  const storage = useStorage();
  const { user } = useUser();
  const pageState = useCreateAppState();
  const {
    isCreating,
    intakeType,
    setIntakeType,
    kaiserIlsPath,
    setKaiserIlsPath,
    setKaiserStaffList,
    setIsLoadingKaiserStaff,
    selectedAssignedStaffId,
    setSelectedStaffActionItemCount,
    serviceRequestFile,
    setServiceRequestFile,
    serviceRequestFiles,
    setServiceRequestFiles,
    isParsingServiceRequest,
    serviceRequestParsedFields,
    setServiceRequestParsedFields,
    serviceRequestWarnings,
    setServiceRequestWarnings,
    singleAuthContactPreview,
    setSingleAuthContactPreview,
    ilsSpreadsheetFileName,
    ilsImportRows,
    ilsImportSelected,
    setIlsImportSelected,
    pickedIlsRowId,
    setPickedIlsRowId,
    showOnlyNotInCaspio,
    setShowOnlyNotInCaspio,
    ilsPickerSearch,
    setIlsPickerSearch,
    ilsPickerSearchMode,
    setIlsPickerSearchMode,
    isExcludingFromCreateApp,
    isParsingIlsSpreadsheet,
    isCheckingCaspioExisting,
    hasMifCaspioRefresh,
    mifLastCaspioRefreshAtIso,
    consolidatorRuns,
    consolidatorUploadedFiles,
    selectedConsolidatorRunId,
    setSelectedConsolidatorRunId,
    createAppLoadedRunId,
    createAppLoadedAtIso,
    isLoadingCreateAppMifList,
    skeletonNeedsCaspioPushRows,
    notInCaspioCardActive,
    setNotInCaspioCardActive,
    isLoadingConsolidatorRuns,
    mifMasterSearchMrn,
    setMifMasterSearchMrn,
    mifMasterSearchLastName,
    setMifMasterSearchLastName,
    mifMasterSearchFirstName,
    setMifMasterSearchFirstName,
    mifMasterSearchMediCal,
    setMifMasterSearchMediCal,
    isSearchingMifMaster,
    mifMasterSearchResult,
    singleAuthMifMasterHit,
    setSingleAuthMifMasterHit,
    singleAuthIlsDecisionLog,
    sendingIlsDecisionRowId,
    ilsDecisionLogByRowId,
    pendingIlsDecisionDraft,
    setPendingIlsDecisionDraft,
    isLoadingIntroEmailPreview,
    isSendingIntroEmail,
    introEmailDraft,
    setIntroEmailDraft,
    lastCreatedSkeleton,
    ilsSpreadsheetInputRef,
    serviceRequestFileInputRef,
    createApplicationRef,
    memberData,
    setMemberData,
  } = pageState;
  // Router push with hard fallback (see src/hooks/use-hard-fallback-navigation.ts).
  const navigateWithHardFallback = useHardFallbackNavigation();

  useEffect(() => {
    const intakeSource = String(searchParams.get('intakeSource') || '').trim().toLowerCase();
    const intakeAlias = String(searchParams.get('intake') || '').trim().toLowerCase();
    const fromConsolidator = searchParams.get('fromConsolidator') === '1';
    if (
      fromConsolidator ||
      intakeSource === 'ils_single_authorization_sheet' ||
      intakeSource === 'ils_spreadsheet_batch' ||
      intakeAlias === 'ils_mif' ||
      intakeAlias === 'kaiser_auth_received_via_ils'
    ) {
      setIntakeType('kaiser_auth_received_via_ils');
      if (typeof window !== 'undefined' && (window.location.hash.includes('kaiser-auth-received-via-ils') || window.location.hash.includes('kaiser-ils-datapage'))) {
        window.setTimeout(() => {
          document
            .getElementById('kaiser-ils-datapage')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
      return;
    }
    if (!intakeSource) return;
    if (intakeSource === 'family_call') {
      setIntakeType('standard');
    }
  }, [searchParams]);

  useEffect(() => {
    const loadKaiserStaff = async () => {
      if (!firestore || intakeType !== 'kaiser_auth_received_via_ils') return;
      setIsLoadingKaiserStaff(true);
      try {
        const snap = await getDocs(query(collection(firestore, 'users'), where('isKaiserStaff', '==', true)));
        const staff = snap.docs
          .map((d) => {
            const data = d.data() as any;
            const firstName = String(data?.firstName || '').trim();
            const lastName = String(data?.lastName || '').trim();
            const email = String(data?.email || '').trim();
            const displayName = `${firstName} ${lastName}`.trim() || email || d.id;
            return { uid: d.id, displayName, email };
          })
          .sort((a, b) => a.displayName.localeCompare(b.displayName));
        setKaiserStaffList(staff);
      } catch (error) {
        console.error('Failed to load Kaiser staff list:', error);
      } finally {
        setIsLoadingKaiserStaff(false);
      }
    };
    void loadKaiserStaff();
  }, [firestore, intakeType]);

  useEffect(() => {
    const city = String(memberData.memberCustomaryCity || '').trim();
    const zip = String(memberData.memberCustomaryZip || '').trim();
    if (String(memberData.memberCustomaryCounty || '').trim()) return;
    if (!city && !zip) return;
    const inferredCounty = inferCountyFromCityZip({ city, zip });
    if (!inferredCounty) return;
    setMemberData((prev) => {
      if (String(prev.memberCustomaryCounty || '').trim()) return prev;
      return {
        ...prev,
        memberCustomaryCounty: toNameCase(inferredCounty),
      };
    });
  }, [memberData.memberCustomaryCity, memberData.memberCustomaryZip, memberData.memberCustomaryCounty]);

  useEffect(() => {
    const loadActionItemCount = async () => {
      if (!firestore || !selectedAssignedStaffId) {
        setSelectedStaffActionItemCount(0);
        return;
      }
      try {
        const snap = await getDocs(query(collection(firestore, 'staff_notifications'), where('userId', '==', selectedAssignedStaffId)));
        const count = snap.docs.filter((d) => {
          const n = d.data() as any;
          const status = String(n?.status || '').trim().toLowerCase();
          const requiresAction = Boolean(n?.requiresStaffAction);
          return requiresAction && (status === 'open' || status === '');
        }).length;
        setSelectedStaffActionItemCount(count);
      } catch (error) {
        console.warn('Could not load staff action item count:', error);
        setSelectedStaffActionItemCount(0);
      }
    };
    void loadActionItemCount();
  }, [firestore, selectedAssignedStaffId]);
  const basics = useCreateAppBasics({ state: pageState, toast, firestore, storage });
  const {
    selectedIlsRows,
    selectedCreatedIlsRows,
    caspioExistingRowCount,
    pendingAuthUpdateRowCount,
    nonCaspioRowCount,
    notInCaspioCardCount,
    notInCaspioCardHint,
    ilsPickerRows,
  } = basics;
  const ilsForm = useCreateAppIlsForm({ state: pageState, toast });
  const {
    populateMemberDataFromIlsRow,
  } = ilsForm;
  const ilsImport = useCreateAppIlsImport({ state: pageState, basics: basics, ilsForm: ilsForm, searchParams, toast, firestore, user });
  const {
    searchMifMasterList,
    parseIlsSpreadsheetFile,
    clearIlsSpreadsheetImport,
  } = ilsImport;
  const mifNew = useCreateAppMifNew({ state: pageState, ilsImport: ilsImport, searchParams, toast, firestore, user });
  const {
    loadNewMembersFromMifMasterList,
  } = mifNew;
  const ilsRows = useCreateAppIlsRows({ state: pageState, basics: basics, ilsForm: ilsForm, ilsImport: ilsImport, mifNew: mifNew, searchParams, toast, firestore, user });
  const {
    selectAllVisibleIlsRows,
    clearAllVisibleIlsSelections,
    selectOnlyNotInCaspio,
    focusNotInCaspioMembers,
    selectOnlyInCaspio,
    excludeRowsFromCreateApp,
    excludeSelectedFromCreateApp,
    refreshIlsRowsFromCaspio,
    refreshCaspioBeforeSpreadsheetParse,
    parsePickedIlsRowToForm,
  } = ilsRows;
  const serviceRequest = useCreateAppServiceRequest({ state: pageState, ilsImport: ilsImport, toast, firestore, user });
  const {
    handlePhoneChange,
    formatMemberPhoneWithDashes,
    parseServiceRequestPdfAndApply,
    clearServiceRequestFile,
    openIlsServiceDecisionPreview,
    openSingleAuthIlsServiceDecisionPreview,
    sendIlsServiceDecision,
    resetAllCreateFields,
  } = serviceRequest;
  const submitApp = useCreateAppSubmit({ state: pageState, basics: basics, ilsForm: ilsForm, ilsImport: ilsImport, mifNew: mifNew, searchParams, toast, firestore, storage, user, navigateWithHardFallback });
  const {
    countyCannotBeDetermined,
    notifyCountyUndetermined,
    createApplicationForMember,
  } = submitApp;
  const emailTools = useCreateAppEmailTools({ state: pageState, submitApp: submitApp, toast, user });
  const {
    familyPortalContinueLink,
    familyPortalSignInLink,
    copyToClipboard,
    loadIntroEmailPreview,
    sendIntroductoryEmail,
    isFormValid,
    hasUnsavedChanges,
  } = emailTools;


  useEffect(() => {
    if (!hasUnsavedChanges || isCreating) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges, isCreating]);

  useEffect(() => {
    createApplicationRef.current = createApplicationForMember;
  }, [createApplicationForMember]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isSaveShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's';
      if (!isSaveShortcut) return;
      event.preventDefault();
      if (isCreating) return;
      if (!isFormValid) {
        toast({
          title: 'Missing Information',
          description: 'Fill required fields before creating the application.',
          variant: 'destructive',
        });
        return;
      }
      void createApplicationRef.current?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCreating, isFormValid, toast]);

  return (
    <div className="w-full px-4 py-8">
      {/* Header */}
      <div className="mb-6">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (typeof window !== 'undefined') {
              window.location.assign('/admin/applications');
              return;
            }
            navigateWithHardFallback('/admin/applications');
          }}
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Applications
        </Button>
      </div>

      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900">Create Application for Member</h1>
        <p className="text-gray-600 mt-2">
          Create a CS Summary application on behalf of a member/family. This is for families who need assistance completing their application or don&apos;t have email access.
        </p>
      </div>

      {/* Information Alert */}
      <Alert className="mb-6">
        <Users className="h-4 w-4" />
        <AlertDescription>
          <strong>Admin Application Creation:</strong> Use this form when families request help completing their CalAIM application. 
          You&apos;ll provide basic member and contact information, then complete the full CS Summary form on their behalf.
        </AlertDescription>
      </Alert>

      {/* Member & Contact Information */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center">
            <FileText className="mr-2 h-5 w-5" />
            Member & Contact Information
          </CardTitle>
          <CardDescription>
            Provide basic information about the member and the primary contact person (family member, caregiver, etc.)
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <IntakeTypeSelector
            setIntakeType={setIntakeType}
            setKaiserIlsPath={setKaiserIlsPath}
            intakeType={intakeType}
            kaiserIlsPath={kaiserIlsPath}
          />

          {/* Member Information */}
          <div>
            <h3 className="text-lg font-semibold mb-3">Member Information</h3>
            {intakeType !== 'kaiser_auth_received_via_ils' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="memberFirstName">Member First Name *</Label>
                  <Input
                    id="memberFirstName"
                    value={memberData.memberFirstName || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberFirstName: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="memberLastName">Member Last Name *</Label>
                  <Input
                    id="memberLastName"
                    value={memberData.memberLastName || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberLastName: e.target.value })}
                  />
                </div>
              </div>
            )}
            {intakeType === 'kaiser_auth_received_via_ils' && (
              <div id="kaiser-ils-datapage" className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 scroll-mt-24">
                <div className="md:col-span-2 space-y-3" key={kaiserIlsPath || 'ils-path-none'}>
                  <SingleAuthPdfPanel
                    kaiserIlsPath={kaiserIlsPath}
                    serviceRequestFileInputRef={serviceRequestFileInputRef}
                    setServiceRequestFiles={setServiceRequestFiles}
                    setServiceRequestFile={setServiceRequestFile}
                    setServiceRequestParsedFields={setServiceRequestParsedFields}
                    setServiceRequestWarnings={setServiceRequestWarnings}
                    setSingleAuthContactPreview={setSingleAuthContactPreview}
                    setSingleAuthMifMasterHit={setSingleAuthMifMasterHit}
                    isParsingServiceRequest={isParsingServiceRequest}
                    serviceRequestFile={serviceRequestFile}
                    parseServiceRequestPdfAndApply={parseServiceRequestPdfAndApply}
                    clearServiceRequestFile={clearServiceRequestFile}
                    singleAuthMifMasterHit={singleAuthMifMasterHit}
                    serviceRequestFiles={serviceRequestFiles}
                    sendingIlsDecisionRowId={sendingIlsDecisionRowId}
                    memberData={memberData}
                    openSingleAuthIlsServiceDecisionPreview={openSingleAuthIlsServiceDecisionPreview}
                    pendingIlsDecisionDraft={pendingIlsDecisionDraft}
                    singleAuthIlsDecisionLog={singleAuthIlsDecisionLog}
                    setPendingIlsDecisionDraft={setPendingIlsDecisionDraft}
                    sendIlsServiceDecision={sendIlsServiceDecision}
                    serviceRequestParsedFields={serviceRequestParsedFields}
                    serviceRequestWarnings={serviceRequestWarnings}
                    singleAuthContactPreview={singleAuthContactPreview}
                    lastCreatedSkeleton={lastCreatedSkeleton}
                    copyToClipboard={copyToClipboard}
                    familyPortalSignInLink={familyPortalSignInLink}
                    familyPortalContinueLink={familyPortalContinueLink}
                    loadIntroEmailPreview={loadIntroEmailPreview}
                    isLoadingIntroEmailPreview={isLoadingIntroEmailPreview}
                    isSendingIntroEmail={isSendingIntroEmail}
                    sendIntroductoryEmail={sendIntroductoryEmail}
                    introEmailDraft={introEmailDraft}
                    selectedAssignedStaffId={selectedAssignedStaffId}
                    setIntroEmailDraft={setIntroEmailDraft}
                  />
                  <MifPullPanel
                    kaiserIlsPath={kaiserIlsPath}
                    mifMasterSearchMrn={mifMasterSearchMrn}
                    setMifMasterSearchMrn={setMifMasterSearchMrn}
                    mifMasterSearchMediCal={mifMasterSearchMediCal}
                    setMifMasterSearchMediCal={setMifMasterSearchMediCal}
                    mifMasterSearchLastName={mifMasterSearchLastName}
                    setMifMasterSearchLastName={setMifMasterSearchLastName}
                    mifMasterSearchFirstName={mifMasterSearchFirstName}
                    setMifMasterSearchFirstName={setMifMasterSearchFirstName}
                    isSearchingMifMaster={isSearchingMifMaster}
                    searchMifMasterList={searchMifMasterList}
                    memberData={memberData}
                    mifMasterSearchResult={mifMasterSearchResult}
                    refreshCaspioBeforeSpreadsheetParse={refreshCaspioBeforeSpreadsheetParse}
                    isCheckingCaspioExisting={isCheckingCaspioExisting}
                    isParsingIlsSpreadsheet={isParsingIlsSpreadsheet}
                    ilsSpreadsheetInputRef={ilsSpreadsheetInputRef}
                    parseIlsSpreadsheetFile={parseIlsSpreadsheetFile}
                    hasMifCaspioRefresh={hasMifCaspioRefresh}
                    loadNewMembersFromMifMasterList={loadNewMembersFromMifMasterList}
                    selectedConsolidatorRunId={selectedConsolidatorRunId}
                    isLoadingConsolidatorRuns={isLoadingConsolidatorRuns}
                    isLoadingCreateAppMifList={isLoadingCreateAppMifList}
                    notInCaspioCardCount={notInCaspioCardCount}
                    skeletonNeedsCaspioPushRows={skeletonNeedsCaspioPushRows}
                    ilsImportRows={ilsImportRows}
                    consolidatorRuns={consolidatorRuns}
                    focusNotInCaspioMembers={focusNotInCaspioMembers}
                    notInCaspioCardActive={notInCaspioCardActive}
                    notInCaspioCardHint={notInCaspioCardHint}
                    setSelectedConsolidatorRunId={setSelectedConsolidatorRunId}
                    ilsPickerSearchMode={ilsPickerSearchMode}
                    setIlsPickerSearchMode={setIlsPickerSearchMode}
                    ilsPickerSearch={ilsPickerSearch}
                    setIlsPickerSearch={setIlsPickerSearch}
                    ilsPickerRows={ilsPickerRows}
                    pickedIlsRowId={pickedIlsRowId}
                    setPickedIlsRowId={setPickedIlsRowId}
                    setIlsImportSelected={setIlsImportSelected}
                    createAppLoadedRunId={createAppLoadedRunId}
                    createAppLoadedAtIso={createAppLoadedAtIso}
                    consolidatorUploadedFiles={consolidatorUploadedFiles}
                    parsePickedIlsRowToForm={parsePickedIlsRowToForm}
                    clearIlsSpreadsheetImport={clearIlsSpreadsheetImport}
                    ilsSpreadsheetFileName={ilsSpreadsheetFileName}
                    mifLastCaspioRefreshAtIso={mifLastCaspioRefreshAtIso}
                    selectedIlsRows={selectedIlsRows}
                    selectedCreatedIlsRows={selectedCreatedIlsRows}
                    nonCaspioRowCount={nonCaspioRowCount}
                    caspioExistingRowCount={caspioExistingRowCount}
                    pendingAuthUpdateRowCount={pendingAuthUpdateRowCount}
                    selectAllVisibleIlsRows={selectAllVisibleIlsRows}
                    clearAllVisibleIlsSelections={clearAllVisibleIlsSelections}
                    selectOnlyNotInCaspio={selectOnlyNotInCaspio}
                    selectOnlyInCaspio={selectOnlyInCaspio}
                    excludeSelectedFromCreateApp={excludeSelectedFromCreateApp}
                    isExcludingFromCreateApp={isExcludingFromCreateApp}
                    ilsImportSelected={ilsImportSelected}
                    refreshIlsRowsFromCaspio={refreshIlsRowsFromCaspio}
                    showOnlyNotInCaspio={showOnlyNotInCaspio}
                    setShowOnlyNotInCaspio={setShowOnlyNotInCaspio}
                    setNotInCaspioCardActive={setNotInCaspioCardActive}
                    populateMemberDataFromIlsRow={populateMemberDataFromIlsRow}
                    excludeRowsFromCreateApp={excludeRowsFromCreateApp}
                    ilsDecisionLogByRowId={ilsDecisionLogByRowId}
                    sendingIlsDecisionRowId={sendingIlsDecisionRowId}
                    openIlsServiceDecisionPreview={openIlsServiceDecisionPreview}
                    pendingIlsDecisionDraft={pendingIlsDecisionDraft}
                    setPendingIlsDecisionDraft={setPendingIlsDecisionDraft}
                    sendIlsServiceDecision={sendIlsServiceDecision}
                  />
                </div>
                <div>
                  <Label htmlFor="memberFirstName">Member First Name</Label>
                  <Input
                    id="memberFirstName"
                    value={memberData.memberFirstName || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberFirstName: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="memberLastName">Member Last Name</Label>
                  <Input
                    id="memberLastName"
                    value={memberData.memberLastName || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberLastName: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="memberMrn">Member MRN</Label>
                  <Input
                    id="memberMrn"
                    value={memberData.memberMrn || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberMrn: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="memberMediCalNum">Medical Number (Medi-Cal/CIN)</Label>
                  <Input
                    id="memberMediCalNum"
                    value={memberData.memberMediCalNum || ''}
                    onChange={(e) => {
                      const normalized = normalizeMediCalNumber(e.target.value);
                      setMemberData({
                        ...memberData,
                        memberMediCalNum: normalized,
                        confirmMemberMediCalNum: normalized,
                      });
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="memberSex">Sex</Label>
                  <Select
                    value={
                      memberData.memberSex === 'M' || memberData.memberSex === 'F'
                        ? memberData.memberSex
                        : '__none__'
                    }
                    onValueChange={(value) => {
                      setMemberData({
                        ...memberData,
                        memberSex: value === '__none__' ? '' : normalizeMemberSex(value),
                      });
                    }}
                  >
                    <SelectTrigger id="memberSex">
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">—</SelectItem>
                      <SelectItem value="M">M</SelectItem>
                      <SelectItem value="F">F</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="memberPhone">Member Phone</Label>
                  <Input
                    id="memberPhone"
                    type="tel"
                    value={memberData.memberPhone || ''}
                    onChange={(e) => {
                      const formattedPhone = formatMemberPhoneWithDashes(e.target.value);
                      setMemberData({ ...memberData, memberPhone: formattedPhone });
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="memberEmail">Member Email</Label>
                  <Input
                    id="memberEmail"
                    type="email"
                    value={memberData.memberEmail || ''}
                    onChange={(e) =>
                      setMemberData({
                        ...memberData,
                        memberEmail: String(e.target.value || '').trim().toLowerCase(),
                      })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="careManagerName">Care Manager Name</Label>
                  <Input
                    id="careManagerName"
                    value={memberData.careManagerName || ''}
                    onChange={(e) => setMemberData({ ...memberData, careManagerName: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="careManagerPhone">Care Manager Phone</Label>
                  <Input
                    id="careManagerPhone"
                    type="tel"
                    value={memberData.careManagerPhone || ''}
                    onChange={(e) => {
                      const formattedPhone = formatMemberPhoneWithDashes(e.target.value);
                      setMemberData({ ...memberData, careManagerPhone: formattedPhone });
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="careManagerEmail">Care Manager Email</Label>
                  <Input
                    id="careManagerEmail"
                    type="email"
                    value={memberData.careManagerEmail || ''}
                    onChange={(e) =>
                      setMemberData({ ...memberData, careManagerEmail: String(e.target.value || '').trim().toLowerCase() })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="memberDob">Member DOB</Label>
                  <Input
                    id="memberDob"
                    placeholder="MM/DD/YYYY"
                    value={memberData.memberDob || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberDob: e.target.value })}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">Use MM/DD/YYYY format (example: 01/31/1940).</p>
                </div>
                <div>
                  <Label htmlFor="memberCustomaryLocation">Member Customary Location Type</Label>
                  <Input
                    id="memberCustomaryLocation"
                    value={memberData.memberCustomaryLocation || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberCustomaryLocation: e.target.value })}
                  />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="memberCustomaryAddress">Member Customary Street Address</Label>
                  <Input
                    id="memberCustomaryAddress"
                    value={memberData.memberCustomaryAddress || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberCustomaryAddress: e.target.value })}
                    onBlur={(e) => {
                      const street = toNameCase(e.target.value);
                      const zipFromStreet = String(e.target.value || '').match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] || '';
                      const nextZip = String(memberData.memberCustomaryZip || zipFromStreet).trim();
                      const inferredCounty = inferCountyFromCityZip({
                        city: memberData.memberCustomaryCity,
                        zip: nextZip,
                      });
                      const nextCounty = toNameCase(inferredCounty || memberData.memberCustomaryCounty || '');
                      notifyCountyUndetermined({
                        city: memberData.memberCustomaryCity,
                        zip: nextZip,
                        county: nextCounty,
                      });
                      setMemberData((prev) => ({
                        ...prev,
                        memberCustomaryAddress: street,
                        memberCustomaryCounty: nextCounty,
                      }));
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="memberCustomaryCity">Member Customary City</Label>
                  <Input
                    id="memberCustomaryCity"
                    value={memberData.memberCustomaryCity || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberCustomaryCity: e.target.value })}
                    onBlur={(e) => {
                      const city = toNameCase(e.target.value);
                      const inferredCounty = inferCountyFromCityZip({
                        city,
                        zip: memberData.memberCustomaryZip,
                      });
                      const inferredState = inferStateFromCityZip({
                        city,
                        zip: memberData.memberCustomaryZip,
                      });
                      const nextCounty = toNameCase(inferredCounty || memberData.memberCustomaryCounty || '');
                      notifyCountyUndetermined({
                        city,
                        zip: memberData.memberCustomaryZip,
                        county: nextCounty,
                      });
                      setMemberData((prev) => ({
                        ...prev,
                        memberCustomaryCity: city,
                        memberCustomaryState: String(
                          inferredState || prev.memberCustomaryState || ''
                        )
                          .trim()
                          .toUpperCase(),
                        memberCustomaryCounty: nextCounty,
                      }));
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="memberCustomaryState">Member Customary State</Label>
                  <Input
                    id="memberCustomaryState"
                    value={memberData.memberCustomaryState || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberCustomaryState: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="memberCustomaryZip">Member Customary ZIP</Label>
                  <Input
                    id="memberCustomaryZip"
                    value={memberData.memberCustomaryZip || ''}
                    onChange={(e) => setMemberData({ ...memberData, memberCustomaryZip: e.target.value })}
                    onBlur={(e) => {
                      const normalizedZip = normalizeUsZip(e.target.value);
                      const nextCounty = toNameCase(
                        inferCountyFromCityZip({
                          city: memberData.memberCustomaryCity,
                          zip: normalizedZip,
                        }) || memberData.memberCustomaryCounty || ''
                      );
                      notifyCountyUndetermined({
                        city: memberData.memberCustomaryCity,
                        zip: normalizedZip,
                        county: nextCounty,
                      });
                      setMemberData((prev) => ({
                        ...prev,
                        memberCustomaryZip: normalizedZip,
                        memberCustomaryState: String(
                          inferStateFromCityZip({
                            city: prev.memberCustomaryCity,
                            zip: normalizedZip,
                          }) || prev.memberCustomaryState || ''
                        )
                          .trim()
                          .toUpperCase(),
                        memberCustomaryCounty: nextCounty,
                      }));
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="memberCustomaryCounty">Member Customary County</Label>
                  <Input
                    id="memberCustomaryCounty"
                    value={memberData.memberCustomaryCounty || ''}
                    placeholder={countyCannotBeDetermined ? 'County cannot be determined' : ''}
                    className={countyCannotBeDetermined ? 'border-amber-500 bg-amber-50' : undefined}
                    onChange={(e) => setMemberData({ ...memberData, memberCustomaryCounty: e.target.value })}
                    onFocus={() => {
                      setMemberData((prev) => {
                        if (String(prev.memberCustomaryCounty || '').trim()) return prev;
                        const inferredCounty = inferCountyFromCityZip({
                          city: prev.memberCustomaryCity,
                          zip: prev.memberCustomaryZip,
                        });
                        if (!inferredCounty) return prev;
                        return {
                          ...prev,
                          memberCustomaryCounty: toNameCase(inferredCounty),
                        };
                      });
                    }}
                    onBlur={(e) => {
                      const nextCounty = toNameCase(
                        e.target.value ||
                          inferCountyFromCityZip({
                            city: memberData.memberCustomaryCity,
                            zip: memberData.memberCustomaryZip,
                          }) ||
                          ''
                      );
                      notifyCountyUndetermined({
                        city: memberData.memberCustomaryCity,
                        zip: memberData.memberCustomaryZip,
                        county: nextCounty,
                      });
                      setMemberData((prev) => ({
                        ...prev,
                        memberCustomaryCounty: nextCounty,
                      }));
                    }}
                  />
                  {countyCannotBeDetermined ? (
                    <p className="mt-1 text-xs font-medium text-amber-800">{COUNTY_UNDETERMINED_MESSAGE}</p>
                  ) : null}
                </div>
                <div>
                  <Label htmlFor="Authorization_Number_T038">Authorization Number T2038</Label>
                  <Input
                    id="Authorization_Number_T038"
                    value={memberData.Authorization_Number_T038 || ''}
                    onChange={(e) => setMemberData({ ...memberData, Authorization_Number_T038: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="Diagnostic_Code">Diagnostic Code</Label>
                  <Input
                    id="Diagnostic_Code"
                    value={memberData.Diagnostic_Code || ''}
                    onChange={(e) => setMemberData({ ...memberData, Diagnostic_Code: e.target.value })}
                  />
                </div>
                {String(memberData.parsedSourceType || '').trim() === 'spreadsheet' && (
                  <div className="md:col-span-2 rounded-md border p-3 text-sm">
                    <p>
                      A {MIF_SERVICE_DELIVERY_FORM_NAME} PDF is always created from this parsed MIF row, saved in member files,
                      and attached to the staff assignment email.
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Staff can open it from member files or as a PDF attachment on the assignment email.
                    </p>
                  </div>
                )}
                <div>
                  <Label htmlFor="Authorization_Start_T2038">Authorization Start T2038</Label>
                  <Input
                    id="Authorization_Start_T2038"
                    type="date"
                    value={toDateInputValue(memberData.Authorization_Start_T2038)}
                    onChange={(e) => setMemberData({ ...memberData, Authorization_Start_T2038: toMmDdYyyy(e.target.value) })}
                  />
                </div>
                <div>
                  <Label htmlFor="Authorization_End_T2038">Authorization End T2038</Label>
                  <Input
                    id="Authorization_End_T2038"
                    type="date"
                    value={toDateInputValue(memberData.Authorization_End_T2038)}
                    onChange={(e) => setMemberData({ ...memberData, Authorization_End_T2038: toMmDdYyyy(e.target.value) })}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Contact Information */}
          <PrimaryContactSection
            intakeType={intakeType}
            user={user}
            memberData={memberData}
            setMemberData={setMemberData}
            handlePhoneChange={handlePhoneChange}
          />

          {/* Admin Notes */}
          <div>
            <Label htmlFor="notes">Admin Notes (Optional)</Label>
            <Textarea
              id="notes"
              value={memberData.notes || ''}
              onChange={(e) => setMemberData({ ...memberData, notes: e.target.value })}
              rows={3}
            />
          </div>

          <CreateApplicationSubmitBar
            createApplicationForMember={createApplicationForMember}
            isCreating={isCreating}
            isFormValid={isFormValid}
            intakeType={intakeType}
            resetAllCreateFields={resetAllCreateFields}
          />

          {!isFormValid && (
            <div className="text-sm text-gray-500 text-center space-y-1">
              <p>
                {intakeType === 'kaiser_auth_received_via_ils'
                  ? 'Please complete required draft fields before creating the Kaiser auth draft.'
                  : 'Please fill in all required fields (marked with *) before creating the application draft.'}
              </p>
              {memberData.contactPhone && memberData.contactPhone.replace(/\D/g, '').length > 0 && memberData.contactPhone.replace(/\D/g, '').length < 10 && (
                <p className="text-red-500">Contact phone number must be 10 digits (xxx-xxx-xxxx)</p>
              )}
              {intakeType === 'kaiser_auth_received_via_ils' && memberData.memberPhone && memberData.memberPhone.replace(/\D/g, '').length > 0 && memberData.memberPhone.replace(/\D/g, '').length < 10 && (
                <p className="text-red-500">Member phone number must be 10 digits (xxx.xxx.xxxx)</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}