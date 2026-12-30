import { buildProofOfIncomeFileLabel } from '@/lib/proof-of-income-file-names';

/** Minimal member identity fields used to label uploaded / downloaded files. */
export type MemberFileIdentitySource = {
  memberFirstName?: unknown;
  memberLastName?: unknown;
  memberMrn?: unknown;
  memberMRN?: unknown;
  medicalRecordNumber?: unknown;
  mrn?: unknown;
  Member_MRN?: unknown;
} | null | undefined;

export type MemberFileEntryNameInput = {
  id?: string;
  documentName?: string;
  fileName?: string;
  category?: string;
  filePath?: string;
};

const DOCUMENT_LABELS: Record<string, string> = {
  'CS Member Summary': 'CS Summary Form',
  'CS Summary': 'CS Summary Form',
  'Waivers & Authorizations': 'Waivers',
  'Room and Board Commitment': 'Room and Board Commitment',
  'Room and Board/Tier Level Agreement': 'Room and Board Tier Level Agreement',
  'Proof of Income': 'Proof of Income',
  "LIC 602A - Physician's Report": 'LIC 602A Physician Report',
  'Medicine List': 'Med List',
  'SNF Facesheet': 'SNF Facesheet',
  'Eligibility Screenshot': 'Eligibility Screenshot',
  'Declaration of Eligibility': 'Declaration of Eligibility',
  'Change in Condition Documentation': 'Change in Condition Documentation',
  consolidated_medical: 'Medical Documents',
};

const memberMrnRaw = (app: MemberFileIdentitySource): string =>
  String(
    app?.memberMrn || app?.memberMRN || app?.medicalRecordNumber || app?.mrn || app?.Member_MRN || ''
  ).trim();

export const getDocumentLabel = (formName: string): string => DOCUMENT_LABELS[formName] || formName;

export const getFileExtension = (fileName: string): string => {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0) return '';
  return fileName.slice(idx).toLowerCase();
};

/** Strict sanitizer for names written to Storage (word chars, spaces, dot, dash). */
export const sanitizeFileComponent = (value: string): string =>
  value.replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, ' ');

export const getMemberFileIdentityParts = (app: MemberFileIdentitySource) => {
  const lastName = sanitizeFileComponent(String(app?.memberLastName || '').trim()) || 'UnknownLast';
  const firstName = sanitizeFileComponent(String(app?.memberFirstName || '').trim()) || 'UnknownFirst';
  const mrn = sanitizeFileComponent(memberMrnRaw(app)) || 'UnknownMRN';
  return { lastName, firstName, mrn, memberName: `${lastName}, ${firstName}` };
};

export const buildStandardFileName = (
  app: MemberFileIdentitySource,
  formName: string,
  originalFileName: string,
  options?: { sequence?: number }
): string => {
  const { memberName, mrn } = getMemberFileIdentityParts(app);
  const sequence = Number(options?.sequence || 0);
  const label =
    formName === 'Proof of Income' && sequence > 0
      ? sanitizeFileComponent(buildProofOfIncomeFileLabel({ sequence: Math.floor(sequence) }))
      : sanitizeFileComponent(getDocumentLabel(formName));
  const ext = getFileExtension(originalFileName);
  const sequencedLabel =
    formName === 'Proof of Income'
      ? label
      : Number.isFinite(sequence) && sequence > 0
        ? `${label} ${Math.floor(sequence)}`
        : label;
  return `${memberName} - ${mrn} - ${sequencedLabel}${ext}`;
};

export const buildUniqueFileName = (
  app: MemberFileIdentitySource,
  formName: string,
  originalFileName: string,
  options?: { sequence?: number }
): string => {
  const standardFileName = buildStandardFileName(app, formName, originalFileName, options);
  const ext = getFileExtension(standardFileName);
  const baseName = ext ? standardFileName.slice(0, -ext.length) : standardFileName;
  // When sequence is provided (Proof of Income 1/2/3), keep that as the stable display name.
  if (Number(options?.sequence || 0) > 0) return standardFileName;
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return `${baseName} - ${uniqueSuffix}${ext}`;
};

/** Lenient sanitizer for browser download names (only strips characters Windows rejects). */
export const sanitizeMemberFileName = (name: string, fallback = 'file'): string => {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
};

export const getMemberDownloadIdentity = (app: MemberFileIdentitySource) => {
  const lastName = sanitizeMemberFileName(String(app?.memberLastName || '').trim(), 'UnknownLast');
  const firstName = sanitizeMemberFileName(String(app?.memberFirstName || '').trim(), 'UnknownFirst');
  const mrn = sanitizeMemberFileName(memberMrnRaw(app), 'UnknownMRN');
  return { lastName, firstName, mrn, label: `${lastName}, ${firstName} - ${mrn}` };
};

export const buildMemberLabeledDownloadName = (
  app: MemberFileIdentitySource,
  rawName: string,
  fallback = 'file'
): string => {
  const { label } = getMemberDownloadIdentity(app);
  const base = sanitizeMemberFileName(rawName, fallback);
  const extMatch = base.match(/(\.[a-z0-9]{2,8})$/i);
  const extension = extMatch?.[1] || '';
  const stem = extension ? base.slice(0, -extension.length) : base;
  const labelLower = label.toLowerCase();
  const stemLower = stem.toLowerCase();
  if (stemLower === labelLower || stemLower.startsWith(`${labelLower} - `) || stemLower.startsWith(`${labelLower}_`)) {
    return sanitizeMemberFileName(`${stem}${extension}`, fallback);
  }
  return sanitizeMemberFileName(`${label} - ${stem}${extension}`, fallback);
};

export const buildMemberFileEntryDownloadName = (
  app: MemberFileIdentitySource,
  entry: MemberFileEntryNameInput
): string => {
  const documentName = String(entry.documentName || '').trim();
  const fileName = String(entry.fileName || '').trim();
  const category = String(entry.category || '').trim().toLowerCase();
  const ext = getFileExtension(fileName) || getFileExtension(documentName) || '';
  const { label: memberLabel } = getMemberDownloadIdentity(app);
  const memberLabelLower = memberLabel.toLowerCase();
  const fileNameLower = fileName.toLowerCase();
  // Pathway uploads already store "Last, First - MRN - Proof of Income N - …" — do not re-prefix.
  if (
    fileName &&
    (fileNameLower === memberLabelLower ||
      fileNameLower.startsWith(`${memberLabelLower} - `) ||
      fileNameLower.startsWith(`${memberLabelLower}_`))
  ) {
    return buildMemberLabeledDownloadName(app, fileName);
  }
  const docLabel = sanitizeMemberFileName(documentName ? getDocumentLabel(documentName) : '', 'Document');
  const originalStem = sanitizeMemberFileName(fileName ? fileName.replace(/\.[a-z0-9]{2,8}$/i, '') : '', '');
  const looksGenericSourceName =
    !originalStem ||
    originalStem.toLowerCase() === docLabel.toLowerCase() ||
    /^screen.?shot/i.test(originalStem) ||
    /^image\b/i.test(originalStem) ||
    /^img[_-]?\d+/i.test(originalStem) ||
    /^photo/i.test(originalStem) ||
    /^document$/i.test(originalStem);
  const preferDocumentLabel =
    category === 'pathway upload' ||
    looksGenericSourceName ||
    (Boolean(documentName) && !fileName.toLowerCase().includes(docLabel.toLowerCase().slice(0, 8)));

  let baseName = fileName || `${docLabel}${ext || ''}` || 'file';
  if (preferDocumentLabel) {
    baseName =
      !looksGenericSourceName && originalStem
        ? `${docLabel} - ${originalStem}${ext || ''}`
        : `${docLabel}${ext || ''}`;
  }
  return buildMemberLabeledDownloadName(app, baseName);
};

/** Number same-document uploads: Proof of Income 1.pdf, Proof of Income 2.pdf, … */
export const buildDistinctMemberFileDownloadName = (
  app: MemberFileIdentitySource,
  entry: MemberFileEntryNameInput,
  allEntries: MemberFileEntryNameInput[]
): string => {
  const documentName = String(entry.documentName || '').trim();
  const isProofIncome = /^proof\s+of\s+income\b/i.test(documentName);
  // Group all Proof of Income variants together so multi-uploads stay uniquely numbered.
  const siblings = isProofIncome
    ? allEntries.filter((row) => /^proof\s+of\s+income\b/i.test(String(row.documentName || '').trim()))
    : documentName
      ? allEntries.filter((row) => String(row.documentName || '').trim().toLowerCase() === documentName.toLowerCase())
      : [entry];
  const sourceExt =
    getFileExtension(String(entry.fileName || '')) ||
    getFileExtension(String(entry.filePath || '').split('/').pop() || '') ||
    '.pdf';
  const foundIdx = siblings.findIndex((row) => Boolean(entry.id) && row.id === entry.id);
  const index = foundIdx >= 0 ? foundIdx + 1 : 1;

  if (isProofIncome) {
    const monthMatch = documentName.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const incomeMonth =
      monthMatch?.[1] || documentName.replace(/^proof\s+of\s+income\s*\d*\s*[-–—:]?\s*/i, '').trim() || '';
    const label = buildProofOfIncomeFileLabel({
      sequence: siblings.length > 1 ? index : Math.max(1, index),
      incomeMonth: incomeMonth || undefined,
    });
    return buildMemberLabeledDownloadName(app, `${label}${sourceExt}`);
  }

  const labeled = buildMemberFileEntryDownloadName(app, entry);
  if (siblings.length <= 1) {
    if (/\.[a-z0-9]{2,8}$/i.test(labeled)) return labeled;
    return `${labeled}${sourceExt}`;
  }
  const extMatch = labeled.match(/(\.[a-z0-9]{2,8})$/i);
  const extension = extMatch?.[1] || sourceExt;
  const stem =
    extension && labeled.toLowerCase().endsWith(extension.toLowerCase())
      ? labeled.slice(0, -extension.length)
      : labeled;
  const cleanStem = stem
    .replace(/\s+\d+$/, '')
    .replace(/(Proof of Income|Med List|Eligibility Screenshot|Medicine List)\d+$/i, '$1')
    .trim();
  return `${cleanStem} ${index}${extension}`;
};
