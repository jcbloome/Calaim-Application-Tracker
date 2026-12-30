import type { Application } from '@/lib/definitions';
import type { buildCsSummaryPdfSectionsFromApplication } from '@/lib/cs-summary-pdf-sections';
import { getFileExtension } from '@/lib/member-file-names';
import { MIF_SERVICE_DELIVERY_FORM_NAME } from '@/lib/mif-service-delivery-form';
import { uniquifyProofOfIncomeDisplayTitles } from '@/lib/proof-of-income-file-names';

export type BuildMemberFileEntriesInput = {
  application: Application | null | undefined;
  alftCompletionFileEntries: any[];
  isKaiserPlan: boolean;
  buildCsSummaryPrintableSections: () => ReturnType<typeof buildCsSummaryPdfSectionsFromApplication>;
};

/** Every viewable/downloadable member file on the application, newest first, de-duplicated. */
export function buildMemberFileEntries({
  application,
  alftCompletionFileEntries,
  isKaiserPlan,
  buildCsSummaryPrintableSections,
}: BuildMemberFileEntriesInput) {
  const toIso = (value: unknown): string => {
    if (!value) return '';
    try {
      if (typeof (value as any)?.toDate === 'function') {
        return (value as any).toDate().toISOString();
      }
      if (typeof (value as any)?.seconds === 'number') {
        return new Date((value as any).seconds * 1000).toISOString();
      }
      const raw = String(value || '').trim();
      if (!raw) return '';
      const parsed = new Date(raw);
      return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
    } catch {
      return '';
    }
  };

  const PATHWAY_UPLOAD_FORM_NAMES = new Set([
    'Proof of Income',
    "LIC 602A - Physician's Report",
    'Medicine List',
    'SNF Facesheet',
    'Waivers & Authorizations',
    'Room and Board/Tier Level Agreement',
    'Room and Board Commitment',
    'Declaration of Eligibility',
    'Change in Condition Documentation',
    'CS Member Summary',
    'CS Summary',
    'Eligibility Screenshot',
    'Consolidated Medical Documents',
  ]);

  const rawForms = Array.isArray((application as any)?.forms) ? ((application as any).forms as any[]) : [];
  const formEntries = rawForms.flatMap((form, idx) => {
    const documentName = String(form?.name || '').trim() || 'Application File';
    const category = PATHWAY_UPLOAD_FORM_NAMES.has(documentName) ? 'Pathway upload' : 'Application form';
    const uploadedAtIso = toIso(form?.dateCompleted || form?.uploadedAt || form?.createdAt);
    const rawUploadedFiles = Array.isArray(form?.uploadedFiles) ? form.uploadedFiles : [];
    const titledUploads =
      documentName === 'Proof of Income'
        ? uniquifyProofOfIncomeDisplayTitles(rawUploadedFiles)
        : rawUploadedFiles.map((item: any) => ({
            ...item,
            displayTitle:
              String(item?.displayTitle || '').trim() ||
              (String(item?.incomeMonth || '').trim()
                ? `Proof of Income - ${String(item.incomeMonth).trim()}`
                : '') ||
              documentName,
          }));
    const perFileEntries = titledUploads
      .map((item: any, fileIdx: number) => {
        const fileName = String(item?.fileName || '').trim() || String(form?.fileName || '').trim() || `${documentName} ${fileIdx + 1}`;
        const downloadURL = String(item?.downloadURL || item?.url || item?.uploadUrl || '').trim();
        const filePath = String(item?.filePath || item?.storagePath || item?.path || '').trim();
        if (!downloadURL && !filePath) return null;
        const titledDocumentName = String(item?.displayTitle || '').trim() || documentName;
        return {
          id: `form-uploaded-file-${idx}-${fileIdx}-${titledDocumentName}-${fileName}`,
          category,
          documentName: titledDocumentName,
          fileName,
          downloadURL,
          filePath,
          uploadedAtIso: toIso(item?.uploadedAtIso || item?.uploadedAt || item?.createdAt) || uploadedAtIso,
        };
      })
      .filter(Boolean);

    if (perFileEntries.length > 0) {
      return perFileEntries as Array<{
        id: string;
        category: string;
        documentName: string;
        fileName: string;
        downloadURL: string;
        filePath: string;
        uploadedAtIso: string;
      }>;
    }

    const fallbackFileName = String(form?.fileName || '').trim() || documentName;
    const fallbackDownloadURL = String(form?.downloadURL || form?.uploadUrl || form?.url || '').trim();
    const fallbackFilePath = String(form?.filePath || form?.storagePath || form?.path || '').trim();
    if (!fallbackDownloadURL && !fallbackFilePath) return [];
    // Comma-joined multi-file names without uploadedFiles still expose the primary path/url.
    return [{
      id: `form-file-${idx}-${documentName}-${fallbackFileName}`,
      category,
      documentName,
      fileName: fallbackFileName.includes(',')
        ? `${documentName}${getFileExtension(fallbackFileName.split(',')[0] || '') || ''}`
        : fallbackFileName,
      downloadURL: fallbackDownloadURL,
      filePath: fallbackFilePath,
      uploadedAtIso,
    }];
  }) as Array<{
    id: string;
    category: string;
    documentName: string;
    fileName: string;
    downloadURL: string;
    filePath: string;
    uploadedAtIso: string;
  }>;

  const rawEligibility = Array.isArray((application as any)?.eligibilityScreenshotUploads)
    ? ((application as any).eligibilityScreenshotUploads as any[])
    : [];
  const eligibilityEntries = rawEligibility
    .map((upload, idx) => {
      const assetType = String(upload?.assetType || '').trim() === 'pdf_packet' ? 'pdf_packet' : 'screenshot';
      const fileName = String(upload?.fileName || '').trim() || `Eligibility Screenshot ${idx + 1}`;
      const downloadURL = String(upload?.downloadURL || upload?.url || upload?.uploadUrl || '').trim();
      const filePath = String(upload?.filePath || upload?.storagePath || upload?.path || '').trim();
      if (!downloadURL && !filePath) return null;
      return {
        id: `elig-file-${idx}-${fileName}`,
        category: 'Eligibility check',
        documentName: assetType === 'pdf_packet' ? 'Eligibility Screenshot Packet PDF' : 'Eligibility Screenshot',
        fileName,
        downloadURL,
        filePath,
        uploadedAtIso: toIso(upload?.uploadedAtIso || upload?.uploadedAt || upload?.createdAt),
      };
    })
    .filter(Boolean) as Array<{
    id: string;
    category: string;
    documentName: string;
    fileName: string;
    downloadURL: string;
    filePath: string;
    uploadedAtIso: string;
  }>;

  const rawAuthorization = Array.isArray((application as any)?.authorizationRecords)
    ? ((application as any).authorizationRecords as any[])
    : [];
  const authorizationEntries = rawAuthorization
    .map((record, idx) => {
      const fileName = String(record?.fileName || '').trim() || `Authorization ${idx + 1}`;
      const downloadURL = String(record?.downloadURL || record?.url || record?.uploadUrl || '').trim();
      const filePath = String(record?.filePath || record?.storagePath || record?.path || '').trim();
      if (!downloadURL && !filePath) return null;
      const authType = String(record?.type || '').trim() || 'Authorization';
      return {
        id: `auth-file-${idx}-${authType}-${fileName}`,
        category: 'Authorization upload',
        documentName: authType,
        fileName,
        downloadURL,
        filePath,
        uploadedAtIso: toIso(record?.uploadedAt || record?.createdAt),
      };
    })
    .filter(Boolean) as Array<{
    id: string;
    category: string;
    documentName: string;
    fileName: string;
    downloadURL: string;
    filePath: string;
    uploadedAtIso: string;
  }>;

  const rawIsp = Array.isArray((application as any)?.ispRecords)
    ? ((application as any).ispRecords as any[])
    : [];
  const ispEntries = rawIsp
    .map((record, idx) => {
      const fileName = String(record?.fileName || '').trim() || `ISP ${idx + 1}`;
      const downloadURL = String(record?.downloadURL || record?.url || record?.uploadUrl || '').trim();
      const filePath = String(record?.filePath || record?.storagePath || record?.path || '').trim();
      if (!downloadURL && !filePath) return null;
      const planDate = String(record?.planDate || '').trim();
      return {
        id: `isp-file-${idx}-${fileName}`,
        category: 'ISP upload',
        documentName: planDate ? `Individual Service Plan (${planDate})` : 'Individual Service Plan',
        fileName,
        downloadURL,
        filePath,
        uploadedAtIso: toIso(record?.uploadedAt || record?.createdAt),
      };
    })
    .filter(Boolean) as Array<{
    id: string;
    category: string;
    documentName: string;
    fileName: string;
    downloadURL: string;
    filePath: string;
    uploadedAtIso: string;
  }>;

  const authorizationRequestSheetEntry = (() => {
    if (!isKaiserPlan) return null;
    const kaiserAuthorizationModeLocal = String((application as any)?.kaiserAuthorizationMode || '').trim().toLowerCase();
    const isKaiserAuthReceivedIntakeLocal =
      kaiserAuthorizationModeLocal === 'authorization_received'
        ? true
        : kaiserAuthorizationModeLocal === 'authorization_needed'
          ? false
          : Boolean((application as any)?.kaiserAuthReceivedViaIls) ||
            String((application as any)?.intakeType || '').trim().toLowerCase() === 'kaiser_auth_received_via_ils' ||
            String((application as any)?.status || '').trim().toLowerCase() === 'authorization received (doc collection)';
    if (isKaiserAuthReceivedIntakeLocal) return null;

    // Only list a referral file after it was actually generated/sent — never the printable HTML page.
    const referral = (application as any)?.kaiserReferralSubmission || {};
    const wasGenerated = Boolean(
      referral?.submitted ||
        referral?.submittedAt ||
        referral?.submittedAtIso ||
        referral?.providerMessageId ||
        referral?.pdfStoragePath
    );
    if (!wasGenerated) return null;

    const pdfStoragePath = String(referral?.pdfStoragePath || '').trim();
    const pdfDownloadUrl = String(referral?.pdfStorageSignedUrl || '').trim();
    const submittedIso = toIso(referral?.submittedAt || referral?.submittedAtIso);

    if (pdfStoragePath || pdfDownloadUrl) {
      return {
        id: 'kaiser-authorization-request-sheet',
        category: 'Authorization request sheet',
        documentName: 'Kaiser Referral Form',
        fileName: 'Kaiser Referral Form.pdf',
        downloadURL: pdfDownloadUrl,
        filePath: pdfStoragePath,
        uploadedAtIso: submittedIso,
      };
    }

    // Submission exists but PDF wasn't persisted — do not invent an unreadable HTML "file".
    return null;
  })();

  const serviceDeliveryRoot = (application as any)?.serviceDeliveryForm || {};
  const serviceDeliveryRootUrl = String(serviceDeliveryRoot?.downloadURL || '').trim();
  const serviceDeliveryRootPath = String(serviceDeliveryRoot?.filePath || '').trim();
  const serviceDeliveryRootEntry =
    serviceDeliveryRootUrl || serviceDeliveryRootPath
      ? {
          id: 'service-delivery-form-root',
          category: 'Application form',
          documentName: MIF_SERVICE_DELIVERY_FORM_NAME,
          fileName: String(serviceDeliveryRoot?.fileName || '').trim() || `${MIF_SERVICE_DELIVERY_FORM_NAME}.pdf`,
          downloadURL: serviceDeliveryRootUrl,
          filePath: serviceDeliveryRootPath,
          uploadedAtIso: toIso(serviceDeliveryRoot?.generatedAtIso || serviceDeliveryRoot?.dateCompleted),
        }
      : null;

  const waiversAuthorizationsFileEntry = (() => {
    const waiverForm = rawForms.find((form) => {
      const name = String(form?.name || '').trim().toLowerCase();
      return name === 'waivers & authorizations' || name === 'waivers';
    });
    if (!waiverForm) return null;
    const status = String(waiverForm?.status || '').trim().toLowerCase();
    const signerName = String(waiverForm?.signerName || '').trim();
    const signerType = String(waiverForm?.signerType || '').trim();
    const choice = String(waiverForm?.choice || '').trim();
    const ackHipaa = Boolean(waiverForm?.ackHipaa);
    const ackLiability = Boolean(waiverForm?.ackLiability);
    const ackFoc = Boolean(waiverForm?.ackFoc);
    const ackRoomAndBoard = Boolean(
      waiverForm?.ackRoomAndBoard ??
        (application as any)?.ackRoomAndBoard ??
        waiverForm?.ackSocDetermination ??
        (application as any)?.ackSocDetermination
    );
    const monthlyIncome = String(waiverForm?.monthlyIncome || (application as any)?.monthlyIncome || '').trim();
    const incomeSource = Array.isArray(waiverForm?.incomeSource)
      ? waiverForm.incomeSource.map((value: unknown) => String(value || '').trim()).filter(Boolean).join(', ')
      : String(waiverForm?.incomeSource || (application as any)?.incomeSource || '').trim();
    const isComplete =
      status === 'completed' ||
      Boolean(
        signerName &&
          signerType &&
          choice &&
          ackHipaa &&
          ackLiability &&
          ackFoc &&
          ackRoomAndBoard &&
          monthlyIncome
      );
    if (!isComplete) return null;

    const memberName = [
      String((application as any)?.memberFirstName || '').trim(),
      String((application as any)?.memberLastName || '').trim(),
    ]
      .filter(Boolean)
      .join(' ');
    const memberMrn = String(
      (application as any)?.memberMrn ||
        (application as any)?.memberMRN ||
        (application as any)?.mrn ||
        ''
    ).trim();
    const yesNo = (value: unknown) => (value ? 'Yes' : 'No');
    const choiceLabel =
      choice === 'accept' ? 'Accept Community Supports' : choice === 'decline' ? 'Decline Community Supports' : choice;

    const waiversFileName = (() => {
      const clean = (value: unknown, fallback: string) => {
        const cleaned = String(value || '')
          .trim()
          .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
          .replace(/\s+/g, ' ');
        return cleaned || fallback;
      };
      const lastName = clean((application as any)?.memberLastName, 'UnknownLast');
      const firstName = clean((application as any)?.memberFirstName, 'UnknownFirst');
      const mrn = clean(memberMrn, 'UnknownMRN');
      return `${lastName}, ${firstName} - ${mrn} - Waivers & Authorizations.pdf`;
    })();

    return {
      id: 'waivers-authorizations-completed',
      category: 'Pathway upload',
      documentName: 'Waivers & Authorizations',
      fileName: waiversFileName,
      downloadURL: '',
      filePath: '',
      uploadedAtIso: toIso(waiverForm?.dateCompleted || (application as any)?.lastUpdated),
      inlineMode: 'waivers-pdf',
      inlineSections: [
        {
          title: 'Member',
          rows: [
            { label: 'Member Name', value: memberName },
            { label: 'MRN', value: memberMrn },
          ].filter((row) => row.value),
        },
        {
          title: 'Acknowledgments',
          rows: [
            { label: 'HIPAA Authorization', value: yesNo(ackHipaa) },
            { label: 'Liability Waiver', value: yesNo(ackLiability) },
            { label: 'Freedom of Choice', value: yesNo(ackFoc) },
            { label: 'Room & Board Commitment', value: yesNo(ackRoomAndBoard) },
            { label: 'Choice', value: choiceLabel },
          ],
        },
        {
          title: 'Income',
          rows: [
            { label: 'Monthly Income', value: monthlyIncome },
            { label: 'Income Source', value: incomeSource },
          ].filter((row) => row.value),
        },
        {
          title: 'Electronic Signature',
          rows: [
            { label: 'Signer', value: signerType === 'representative' ? 'Authorized Representative (POA)' : signerType === 'member' ? 'Member' : signerType },
            { label: 'Signature', value: signerName },
            { label: 'Relationship', value: String(waiverForm?.signerRelationship || '').trim() },
          ].filter((row) => row.value),
        },
      ],
    };
  })();

  const csSummaryPrintableEntry = (() => {
    const sections = buildCsSummaryPrintableSections();
    if (!sections.length) return null;

    const csForm = rawForms.find((form) => {
      const name = String(form?.name || '').trim().toLowerCase();
      return name === 'cs member summary' || name === 'cs summary' || name.includes('cs member summary');
    });
    const status = String(csForm?.status || '').trim().toLowerCase();
    const isCompleted =
      status === 'completed' ||
      Boolean(csForm?.dateCompleted) ||
      Boolean((application as any)?.caspioSent) ||
      Boolean((application as any)?.csSummarySubmittedAt);
    // Always offer a downloadable filled CS Summary when we have printable content.
    // Prefer completed/pushed apps, but still show when member CS data exists.
    if (!isCompleted && sections.every((section) => section.rows.length === 0)) return null;

    const identity = (() => {
      const clean = (value: unknown, fallback: string) => {
        const cleaned = String(value || '')
          .trim()
          .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
          .replace(/\s+/g, ' ');
        return cleaned || fallback;
      };
      const lastName = clean((application as any)?.memberLastName, 'UnknownLast');
      const firstName = clean((application as any)?.memberFirstName, 'UnknownFirst');
      const mrn = clean(
        (application as any)?.memberMrn ||
          (application as any)?.memberMRN ||
          (application as any)?.medicalRecordNumber ||
          (application as any)?.mrn ||
          (application as any)?.Member_MRN,
        'UnknownMRN'
      );
      return `${lastName}, ${firstName} - ${mrn} - CS Summary.pdf`;
    })();

    return {
      id: 'cs-summary-generated-pdf',
      category: 'Application form',
      documentName: 'CS Summary',
      fileName: identity,
      downloadURL: '',
      filePath: '',
      uploadedAtIso: toIso(csForm?.dateCompleted || (application as any)?.lastUpdated || (application as any)?.updatedAt),
      inlineMode: 'cs-summary-pdf',
      inlineSections: sections,
    };
  })();

  const deduped = new Map<string, (typeof formEntries)[number]>();
  [
    ...(csSummaryPrintableEntry ? [csSummaryPrintableEntry as any] : []),
    ...(waiversAuthorizationsFileEntry ? [waiversAuthorizationsFileEntry as any] : []),
    ...(serviceDeliveryRootEntry ? [serviceDeliveryRootEntry] : []),
    ...formEntries,
    ...eligibilityEntries,
    ...authorizationEntries,
    ...ispEntries,
    ...alftCompletionFileEntries,
    ...(authorizationRequestSheetEntry ? [authorizationRequestSheetEntry] : []),
  ].forEach((entry) => {
    const key = `${entry.documentName}::${entry.fileName}::${entry.downloadURL || entry.filePath || entry.id || ''}`;
    if (!deduped.has(key)) deduped.set(key, entry);
  });

  return Array.from(deduped.values()).sort((a, b) => {
    const aMs = a.uploadedAtIso ? new Date(a.uploadedAtIso).getTime() : 0;
    const bMs = b.uploadedAtIso ? new Date(b.uploadedAtIso).getTime() : 0;
    return bMs - aMs;
  });
}
