// Create Application: service-request PDF parsing, ILS decision preview/send and form reset.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useFirestore, useUser, } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import React, { useEffect } from 'react';
import { formatPhoneDashed, isCountyUndetermined, COUNTY_UNDETERMINED_MESSAGE, mergeAdminNotes, extractServiceRequestFields } from './components/service-request-parsing';
import { loadPdfJs } from './components/pdf-loader';
import { EMPTY_SINGLE_AUTH_CONTACT_PREVIEW, normalizeMemberPatch, withInferredCountyFromAddress, withoutCurrentAddressPrefill, extractSingleAuthContactPreview, getEmptyMemberData } from './components/member-data-helpers';
import { KaiserIlsImportRow } from './components/kaiser-ils-import-helpers';
import { type IlsDecisionChoice, buildIlsDecisionSubject, buildIlsDecisionTextBody, ILS_DECISION_RECIPIENTS, ILS_DECISION_TO, ILS_DECISION_CC } from '@/lib/ils-decision-email';
import { IlsDecisionPreviewDraft, IlsDecisionLogState } from './components/create-application-types';
import { markIlsMifMemberServiceDeclined, resolveIlsMifDedupeKey } from '@/lib/ils-mif-consolidator-sync';
import { buildIlsMifDedupeKey } from '@/lib/ils-mif-parse';
import type { CreateAppState } from './use-create-app-state';
import type { useCreateAppIlsImport } from './use-create-app-ils-import';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppServiceRequestParams = {
  state: CreateAppState;
  ilsImport: ReturnType<typeof useCreateAppIlsImport>;
  toast: Toast;
  firestore: ReturnType<typeof useFirestore>;
  user: ReturnType<typeof useUser>['user'];
};

export function useCreateAppServiceRequest({ state, ilsImport, toast, firestore, user }: UseCreateAppServiceRequestParams) {
  const {
    setSelectedAssignedStaffId,
    setSelectedAssignedStaffName,
    setSelectedStaffActionItemCount,
    setEligibilityScreenshotFiles,
    serviceRequestFile,
    setServiceRequestFile,
    serviceRequestFiles,
    setServiceRequestFiles,
    setIsParsingServiceRequest,
    setServiceRequestParsedFields,
    setServiceRequestWarnings,
    setServiceRequestParseMode,
    setServiceRequestTextPreview,
    setIlsRowEligibilityFiles,
    setSingleAuthContactPreview,
    setIlsSpreadsheetFileName,
    ilsImportRows,
    setIlsImportRows,
    setIlsImportSelected,
    setPickedIlsRowId,
    setActiveSpreadsheetUploadLogId,
    setShowOnlyNotInCaspio,
    setHasMifCaspioRefresh,
    setMifLastCaspioRefreshAtIso,
    setSingleAuthIlsDecisionLog,
    setCheckingRowDuplicates,
    setIlsRowDuplicateMatches,
    setSendingIlsDecisionRowId,
    setIlsDecisionLogByRowId,
    setPendingIlsDecisionDraft,
    setIntroEmailDraft,
    setLastCreatedSkeleton,
    ilsSpreadsheetInputRef,
    serviceRequestFileInputRef,
    parseAbortControllerRef,
    parsedSingleAuthFilesRef,
    memberData,
    setMemberData,
  } = state;
  const {
    checkParsedIdentityAgainstMifAndCaspio,
  } = ilsImport;

const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const formattedPhone = formatPhoneDashed(e.currentTarget.value || '');
    setMemberData((prev) => ({ ...prev, contactPhone: formattedPhone }));
  };

  useEffect(() => {
    const current = String(memberData.contactPhone || '');
    const formatted = formatPhoneDashed(current);
    if (formatted !== current) {
      setMemberData((prev) => ({ ...prev, contactPhone: formatted }));
    }
  }, [memberData.contactPhone]);

  const formatMemberPhoneWithDashes = (value: string) => {
    const phoneNumber = value.replace(/\D/g, '');
    const limitedPhoneNumber = phoneNumber.substring(0, 10);
    if (limitedPhoneNumber.length <= 3) return limitedPhoneNumber;
    if (limitedPhoneNumber.length <= 6) {
      return `${limitedPhoneNumber.substring(0, 3)}-${limitedPhoneNumber.substring(3)}`;
    }
    return `${limitedPhoneNumber.substring(0, 3)}-${limitedPhoneNumber.substring(3, 6)}-${limitedPhoneNumber.substring(6)}`;
  };

  const parseServiceRequestPdfAndApply = async (fileOverride?: File | null) => {
    const targetFile = fileOverride instanceof File ? fileOverride : serviceRequestFile;
    if (!targetFile) {
      toast({ title: 'No PDF selected', description: 'Choose a Service Request Form PDF first.', variant: 'destructive' });
      return;
    }
    
    // Create abort controller for this parse operation
    parseAbortControllerRef.current = new AbortController();
    
    setIsParsingServiceRequest(true);
    setServiceRequestParsedFields([]);
    setServiceRequestWarnings([]);
    setServiceRequestParseMode('none');
    try {
      const pdfjs = await loadPdfJs();
      const bytes = await targetFile.arrayBuffer();
      const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes), disableWorker: true });
      const pdf = await loadingTask.promise;
      const lines: string[] = [];
      const warnings: string[] = [];
      const maxPagesForText = Math.min(pdf.numPages, 8);
      if (pdf.numPages > maxPagesForText) warnings.push(`Parsed first ${maxPagesForText} pages.`);

      for (let pageNum = 1; pageNum <= maxPagesForText; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const tc = await page.getTextContent();
        const items = (tc.items || []) as Array<any>;
        const rows: Array<{ str: string; x: number; y: number }> = [];
        for (const it of items) {
          const str = String(it?.str || '').trim();
          if (!str) continue;
          const tr = it?.transform || [];
          const x = Number(tr?.[4] ?? 0);
          const y = Number(tr?.[5] ?? 0);
          rows.push({ str, x, y });
        }
        const byY = new Map<number, Array<{ str: string; x: number }>>();
        for (const row of rows) {
          const yk = Math.round(row.y);
          const arr = byY.get(yk) || [];
          arr.push({ str: row.str, x: row.x });
          byY.set(yk, arr);
        }
        const yKeys = Array.from(byY.keys()).sort((a, b) => b - a);
        for (const yk of yKeys) {
          const parts = (byY.get(yk) || []).sort((a, b) => a.x - b.x).map((p) => p.str);
          const line = parts.join(' ').replace(/\s{2,}/g, ' ').trim();
          if (line) lines.push(line);
        }
      }

      const text = lines.join('\n').trim();
      setServiceRequestTextPreview(text ? text.slice(0, 8000) : '');

      if (!text) {
        // No text layer - use vision API with browser-based image conversion
        toast({
          title: 'Scanned PDF detected',
          description: 'Using AI vision to extract fields...',
          variant: 'default',
        });

        // Convert PDF page to image in browser
        const page = await pdf.getPage(1);
        const viewport = page.getViewport({ scale: 2.0 });
        
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const context = canvas.getContext('2d');
        
        if (!context) {
          throw new Error('Could not get canvas context');
        }

        await page.render({
          canvasContext: context,
          viewport: viewport,
        }).promise;

        // Convert canvas to blob
        const blob = await new Promise<Blob>((resolve) => {
          canvas.toBlob((b) => resolve(b!), 'image/png');
        });

        // Send image to vision API
        const formData = new FormData();
        formData.append('image', blob, 'page.png');

        const response = await fetch('/api/admin/parse-service-request-vision', {
          method: 'POST',
          body: formData,
          signal: parseAbortControllerRef.current?.signal,
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({} as any));
          const errorMessage = String(errorData?.error || 'Vision parsing failed').trim();
          const errorDetails = String(errorData?.details || '').trim();
          const combinedMessage = errorDetails
            ? `${errorMessage} ${errorDetails}`
            : errorMessage;
          throw new Error(combinedMessage);
        }

        const visionResult = await response.json();
        const updates = visionResult.fields;
        const parsedFieldKeys = visionResult.parsedFieldKeys;
        const visionWarnings = visionResult.warnings || [];

        if (parsedFieldKeys.length === 0) {
          setSingleAuthContactPreview(EMPTY_SINGLE_AUTH_CONTACT_PREVIEW);
          setServiceRequestWarnings(visionWarnings);
          setServiceRequestParseMode('vision');
          toast({
            title: 'No fields extracted',
            description: 'Could not extract fields from scanned PDF. Please enter data manually.',
            variant: 'default',
          });
          return;
        }

        const normalizedPatch = normalizeMemberPatch(updates as Record<string, unknown>);
        const sanitizedPatch = withInferredCountyFromAddress(
          withoutCurrentAddressPrefill({ ...normalizedPatch, contactEmail: '' })
        );
        const countyUndetermined = isCountyUndetermined({
          city: sanitizedPatch.memberCustomaryCity,
          zip: sanitizedPatch.memberCustomaryZip,
          county: sanitizedPatch.memberCustomaryCounty,
        });
        if (countyUndetermined) visionWarnings.push(COUNTY_UNDETERMINED_MESSAGE);
        const contactPreview = extractSingleAuthContactPreview(sanitizedPatch);
        setSingleAuthContactPreview(contactPreview);
        setMemberData((prev) => ({
          ...prev,
          ...sanitizedPatch,
          notes: mergeAdminNotes(prev.notes, sanitizedPatch.notes),
        }));
        setServiceRequestParsedFields(parsedFieldKeys);
        setServiceRequestWarnings(visionWarnings);
        setServiceRequestParseMode('vision');
        void checkParsedIdentityAgainstMifAndCaspio({
          memberFirstName: String(sanitizedPatch.memberFirstName || ''),
          memberLastName: String(sanitizedPatch.memberLastName || ''),
          memberMrn: String(sanitizedPatch.memberMrn || ''),
          memberMediCalNum: String(sanitizedPatch.memberMediCalNum || ''),
        });
        toast({
          title: countyUndetermined ? 'County cannot be determined' : 'Service request parsed (Vision)',
          description: countyUndetermined
            ? `${parsedFieldKeys.length} field(s) autofilled. ${COUNTY_UNDETERMINED_MESSAGE}`
            : `Autofilled ${parsedFieldKeys.length} field(s) using AI vision.`,
          variant: countyUndetermined ? 'destructive' : 'default',
        });
        return;
      }

      const parsed = extractServiceRequestFields({ text, fileName: targetFile.name });
      const updates = parsed.updates;
      const parsedFieldKeys = parsed.parsedFields;
      warnings.push(...parsed.warnings);

      if (parsedFieldKeys.length === 0) {
        setSingleAuthContactPreview(EMPTY_SINGLE_AUTH_CONTACT_PREVIEW);
        setServiceRequestWarnings(warnings);
        setServiceRequestParseMode('text');
        toast({
          title: 'No autofill fields found',
          description: warnings[0] || 'No matching fields were found. You can continue entering data manually.',
          variant: 'default',
        });
        return;
      }

      const normalizedPatch = normalizeMemberPatch(updates as Record<string, unknown>);
      const sanitizedPatch = withInferredCountyFromAddress(
        withoutCurrentAddressPrefill({ ...normalizedPatch, contactEmail: '' })
      );
      const countyUndetermined = isCountyUndetermined({
        city: sanitizedPatch.memberCustomaryCity,
        zip: sanitizedPatch.memberCustomaryZip,
        county: sanitizedPatch.memberCustomaryCounty,
      });
      if (countyUndetermined) warnings.push(COUNTY_UNDETERMINED_MESSAGE);
      const contactPreview = extractSingleAuthContactPreview(sanitizedPatch);
      setSingleAuthContactPreview(contactPreview);
      setMemberData((prev) => ({
        ...prev,
        ...sanitizedPatch,
        notes: mergeAdminNotes(prev.notes, sanitizedPatch.notes),
      }));
      setServiceRequestParsedFields(parsedFieldKeys);
      setServiceRequestWarnings(warnings);
      setServiceRequestParseMode('text');
      void checkParsedIdentityAgainstMifAndCaspio({
        memberFirstName: String(sanitizedPatch.memberFirstName || ''),
        memberLastName: String(sanitizedPatch.memberLastName || ''),
        memberMrn: String(sanitizedPatch.memberMrn || ''),
        memberMediCalNum: String(sanitizedPatch.memberMediCalNum || ''),
      });
      toast({
        title: countyUndetermined ? 'County cannot be determined' : 'Service request parsed',
        description: countyUndetermined
          ? `${parsedFieldKeys.length} field(s) autofilled. ${COUNTY_UNDETERMINED_MESSAGE}`
          : `Autofilled ${parsedFieldKeys.length} field(s) from PDF text.`,
        variant: countyUndetermined ? 'destructive' : 'default',
      });
    } catch (error: any) {
      // Check if it was aborted
      if (error.name === 'AbortError') {
        toast({
          title: 'Parsing cancelled',
          description: 'PDF parsing was stopped.',
          variant: 'default',
        });
        return;
      }
      
      const safeMessage = String(error?.message || 'Could not parse Service Request PDF.');
      const lowerMessage = safeMessage.toLowerCase();
      const isFetchError =
        lowerMessage.includes('failed to fetch') ||
        lowerMessage.includes('networkerror') ||
        lowerMessage.includes('load failed') ||
        lowerMessage.includes('could not load pdf parser');
      const isVisionQuotaError =
        lowerMessage.includes('credits') ||
        lowerMessage.includes('quota') ||
        lowerMessage.includes('too many requests') ||
        lowerMessage.includes('vision parsing is temporarily unavailable');
      // Avoid logging raw Error objects in dev overlay, which can appear as unhandled runtime errors.
      console.warn('Service request parse failed:', safeMessage);
      if (isVisionQuotaError) {
        setServiceRequestWarnings((prev) => [
          ...prev,
          'Vision parser credits/quota are currently unavailable. Please enter fields manually for now.',
        ]);
      }
      toast({
        title: isVisionQuotaError
          ? 'Vision parsing unavailable'
          : isFetchError
            ? 'Parse network error'
            : 'Parse failed',
        description: isVisionQuotaError
          ? 'Gemini vision credits/quota are currently unavailable. Enter fields manually and continue, or retry later.'
          : isFetchError
            ? 'Could not reach the PDF parser or vision API. Hard-refresh the page, confirm the app is running, then try Parse again.'
            : safeMessage,
        variant: 'destructive',
      });
    } finally {
      setIsParsingServiceRequest(false);
      parseAbortControllerRef.current = null;
    }
  };

  const clearServiceRequestFile = () => {
    resetAllCreateFields();
  };

  const buildIlsDecisionPreviewDraft = (row: KaiserIlsImportRow, choice: IlsDecisionChoice): IlsDecisionPreviewDraft => {
    const memberName = `${String(row.memberFirstName || '').trim()} ${String(row.memberLastName || '').trim()}`.trim() || 'Unknown Member';
    const memberMrn = String(row.memberMrn || '').trim();
    const memberCounty = String(row.memberCounty || '').trim();
    const memberClientId = String(row.clientId2 || row.caspioMatchedClientId2 || '').trim();
    const subject = buildIlsDecisionSubject(memberName, memberMrn || 'N/A');
    const emailBodyText = buildIlsDecisionTextBody({
      choice,
      memberName,
      memberMrn: memberMrn || 'N/A',
      memberCounty: memberCounty || 'N/A',
    });
    return {
      rowId: row.rowId,
      choice,
      memberName,
      memberMrn,
      memberCounty,
      memberClientId,
      recipients: [...ILS_DECISION_RECIPIENTS],
      subject,
      emailBodyText,
      customText: '',
      idempotencyKey:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    };
  };

  const openIlsServiceDecisionPreview = (row: KaiserIlsImportRow, choice: IlsDecisionChoice) => {
    if (!user) {
      toast({ title: 'Sign in required', description: 'Please sign in and retry.', variant: 'destructive' });
      return;
    }
    setPendingIlsDecisionDraft(buildIlsDecisionPreviewDraft(row, choice));
  };

  const openSingleAuthIlsServiceDecisionPreview = (choice: IlsDecisionChoice) => {
    if (!user) {
      toast({ title: 'Sign in required', description: 'Please sign in and retry.', variant: 'destructive' });
      return;
    }
    const memberName =
      `${String(memberData.memberFirstName || '').trim()} ${String(memberData.memberLastName || '').trim()}`.trim();
    if (!memberName) {
      toast({
        variant: 'destructive',
        title: 'Member name required',
        description: 'Parse the single-auth PDF (or fill first/last name) before Decline to ILS.',
      });
      return;
    }
    const syntheticRow = {
      rowId: 'single_auth_form',
      memberFirstName: String(memberData.memberFirstName || '').trim(),
      memberLastName: String(memberData.memberLastName || '').trim(),
      memberMrn: String(memberData.memberMrn || '').trim(),
      memberCounty: String(memberData.memberCustomaryCounty || '').trim(),
      clientId2: String((memberData as any).clientId2 || (memberData as any).client_ID2 || '').trim(),
      caspioMatchedClientId2: '',
      sourceType: 'single_auth_pdf',
      sourceFileName: String(serviceRequestFile?.name || serviceRequestFiles[0]?.name || ''),
    } as KaiserIlsImportRow;
    setPendingIlsDecisionDraft(buildIlsDecisionPreviewDraft(syntheticRow, choice));
  };

  const sendIlsServiceDecision = async (draft: IlsDecisionPreviewDraft) => {
    if (!user) {
      toast({ title: 'Sign in required', description: 'Please sign in and retry.', variant: 'destructive' });
      return;
    }
    setSendingIlsDecisionRowId(draft.rowId);
    try {
      const idToken = await user.getIdToken();
      const importRow = ilsImportRows.find((entry) => entry.rowId === draft.rowId);
      const isSingleAuthForm = draft.rowId === 'single_auth_form';
      const response = await fetch('/api/admin/ils-service-delivery-decision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          rowId: draft.rowId,
          sourceType: isSingleAuthForm
            ? 'single_auth_pdf'
            : (importRow?.sourceType as string) || '',
          sourceFileName: isSingleAuthForm
            ? String(serviceRequestFile?.name || serviceRequestFiles[0]?.name || '')
            : String(importRow?.sourceFileName || ''),
          memberName: draft.memberName,
          memberMrn: draft.memberMrn,
          memberCounty: draft.memberCounty,
          memberClientId: draft.memberClientId,
          choice: draft.choice,
          emailSubject: draft.subject,
          emailBodyText: draft.emailBodyText,
          customText: draft.customText,
          idempotencyKey: draft.idempotencyKey,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `Failed to send decision email (HTTP ${response.status})`));
      }
      const log = (body?.log || {}) as any;
      const sentAtIso = String(log?.createdAtIso || new Date().toISOString());
      const sentBy = String(log?.actedByName || user.displayName || user.email || 'Staff').trim();
      const decisionState: IlsDecisionLogState = {
        choice: draft.choice,
        sentAtIso,
        sentBy,
        logId: String(log?.id || ''),
      };
      setIlsDecisionLogByRowId((prev) => ({
        ...prev,
        [draft.rowId]: decisionState,
      }));
      if (isSingleAuthForm) {
        setSingleAuthIlsDecisionLog(decisionState);
      }
      if (draft.choice === 'decline' && firestore) {
        try {
          await markIlsMifMemberServiceDeclined(firestore, {
            memberFirstName: isSingleAuthForm
              ? String(memberData.memberFirstName || '').trim()
              : String(importRow?.memberFirstName || '').trim(),
            memberLastName: isSingleAuthForm
              ? String(memberData.memberLastName || '').trim()
              : String(importRow?.memberLastName || '').trim(),
            memberMrn: draft.memberMrn,
            memberMediCalNum: isSingleAuthForm
              ? String(memberData.memberMediCalNum || '').trim()
              : String(importRow?.memberMediCalNum || '').trim(),
            memberDob: isSingleAuthForm
              ? String(memberData.memberDob || '').trim()
              : String(importRow?.memberDob || '').trim(),
            clientId2: draft.memberClientId,
            memberCounty: draft.memberCounty,
            ilsMifDedupeKey: importRow
              ? resolveIlsMifDedupeKey(importRow, buildIlsMifDedupeKey(importRow))
              : undefined,
            sourceType: isSingleAuthForm
              ? 'single_auth_pdf'
              : String(importRow?.sourceType || 'create_app_ils_import'),
            sourceFileName: isSingleAuthForm
              ? String(serviceRequestFile?.name || serviceRequestFiles[0]?.name || '')
              : String(importRow?.sourceFileName || ''),
            emailSubject: draft.subject,
            emailBodyText: draft.emailBodyText,
            customText: draft.customText,
            decisionLogId: decisionState.logId,
            actorEmail: user.email || '',
            actorUid: user.uid || '',
            to: [...ILS_DECISION_TO],
            cc: [...ILS_DECISION_CC],
          });
        } catch (declinePersistError) {
          console.warn('Declined member list write failed after ILS email:', declinePersistError);
        }
      }
      setPendingIlsDecisionDraft(null);
      // Declined + ILS notified: remove from the spreadsheet picker right away (no manual refresh needed).
      if (draft.choice === 'decline' && !isSingleAuthForm) {
        setIlsImportRows((prev) => prev.filter((row) => row.rowId !== draft.rowId));
        setIlsImportSelected((prev) => {
          const next = { ...prev };
          delete next[draft.rowId];
          return next;
        });
        setPickedIlsRowId((prev) => (prev === draft.rowId ? '' : prev));
      }
      toast({
        title: draft.choice === 'accept' ? 'Accepted update sent' : 'Declined update sent',
        description:
          draft.choice === 'decline'
            ? `${draft.memberName} (${draft.memberCounty || 'County N/A'}) was emailed to ILS, removed from this picker, and will show as Denied on MIF consolidator monthly updates.`
            : `${draft.memberName} (${draft.memberCounty || 'County N/A'}) was logged and emailed to ILS recipients.`,
      });
    } catch (error: any) {
      toast({
        title: 'Decision send failed',
        description: String(error?.message || 'Could not send decision email.'),
        variant: 'destructive',
      });
    } finally {
      setSendingIlsDecisionRowId('');
    }
  };

  const resetAllCreateFields = () => {
    setMemberData(getEmptyMemberData());
    setSelectedAssignedStaffId('');
    setSelectedAssignedStaffName('');
    setSelectedStaffActionItemCount(0);
    setEligibilityScreenshotFiles([]);
    setServiceRequestFile(null);
    setServiceRequestFiles([]);
    setServiceRequestParsedFields([]);
    setServiceRequestWarnings([]);
    setServiceRequestTextPreview('');
    setIlsRowEligibilityFiles({});
    setIlsRowDuplicateMatches({});
    setCheckingRowDuplicates({});
    setIlsDecisionLogByRowId({});
    setPendingIlsDecisionDraft(null);
    setSingleAuthIlsDecisionLog(null);
    setHasMifCaspioRefresh(false);
    setMifLastCaspioRefreshAtIso('');
    setSingleAuthContactPreview(EMPTY_SINGLE_AUTH_CONTACT_PREVIEW);
    setIlsSpreadsheetFileName('');
    setIlsImportRows([]);
    setIlsImportSelected({});
    setPickedIlsRowId('');
    setActiveSpreadsheetUploadLogId('');
    setShowOnlyNotInCaspio(false);
    setLastCreatedSkeleton(null);
    setIntroEmailDraft(null);
    parsedSingleAuthFilesRef.current = {};
    if (serviceRequestFileInputRef.current) {
      serviceRequestFileInputRef.current.value = '';
    }
    if (ilsSpreadsheetInputRef.current) {
      ilsSpreadsheetInputRef.current.value = '';
    }
    toast({
      title: 'Form reset',
      description: 'All entered fields were cleared so you can start over.',
    });
  };

  return {
    handlePhoneChange,
    formatMemberPhoneWithDashes,
    parseServiceRequestPdfAndApply,
    clearServiceRequestFile,
    buildIlsDecisionPreviewDraft,
    openIlsServiceDecisionPreview,
    openSingleAuthIlsServiceDecisionPreview,
    sendIlsServiceDecision,
    resetAllCreateFields,
  };
}
