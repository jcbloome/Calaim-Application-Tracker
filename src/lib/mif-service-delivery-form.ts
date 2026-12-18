import { getDownloadURL, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';
import { extractMifGeneratedDateKey, formatMifGeneratedDateLabel, type IlsMifMasterRow } from '@/lib/ils-mif-parse';
import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';

/** Display / PDF title — same blue-sheet style ILS sometimes sends as Single Auth. */
export const MIF_SERVICE_DELIVERY_FORM_NAME = 'Service Request Form';
/** Older generated PDFs kept matching via isMifServiceRequestFormName(). */
export const MIF_SERVICE_DELIVERY_FORM_NAME_LEGACY = 'Service Delivery Form Authorizations';
export const MIF_SERVICE_DELIVERY_LAYOUT_VERSION = 7;

export function isMifServiceRequestFormName(name: unknown): boolean {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return false;
  return (
    n.includes('service request form') ||
    n.includes('service delivery form') ||
    n === 'service request' ||
    n === 'service delivery'
  );
}
export const WAIVERS_AUTHORIZATIONS_PACKET_FORM_NAME = 'Waivers & Authorizations Packet';
export const WAIVERS_AUTHORIZATIONS_PACKET_LAYOUT_VERSION = 1;

export type MifServiceDeliveryIdentity = {
  memberFirstName?: string;
  memberLastName?: string;
  memberMrn?: string;
  memberMediCalNum?: string;
  memberSex?: string;
  memberDob?: string;
  memberPhone?: string;
  memberEmail?: string;
  memberAddress?: string;
  memberCity?: string;
  memberState?: string;
  memberZip?: string;
  memberCounty?: string;
  contactPhone?: string;
  contactEmail?: string;
  referringOrganization?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  emergencyContactEmail?: string;
  careManagerName?: string;
  careManagerPhone?: string;
  careManagerEmail?: string;
  authorizationNumberT2038?: string;
  authorizationStartT2038?: string;
  authorizationEndT2038?: string;
  dateReceivedRequestForAuthorization?: string;
  dateOfReferralAuthorizationDecision?: string;
  diagnosticCode?: string;
  cptCode?: string;
  kaiserStatus?: string;
  sourceFileName?: string;
  sourceType?: string;
  eligibilityCheckStatus?: string;
  caspioExists?: boolean;
  mifMasterExists?: boolean;
};

const sanitizePdfText = (value: unknown) =>
  String(value ?? '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '?')
    .trimEnd();

export function resolveMifDateFromFileNames(fileNames: Array<string | undefined | null>): {
  mifDateLabel: string;
  mifDateSourceFile: string;
} {
  const mifDateLabel = '';
  let mifDateSourceFile = '';
  for (const candidate of fileNames) {
    const name = String(candidate || '').trim();
    if (!name) continue;
    if (!mifDateSourceFile) mifDateSourceFile = name;
    const label = formatMifGeneratedDateLabel(extractMifGeneratedDateKey(name));
    if (label) {
      return { mifDateLabel: label, mifDateSourceFile: name };
    }
  }
  return { mifDateLabel, mifDateSourceFile };
}

export function applicationHasMifServiceDeliveryFile(application: any): boolean {
  const forms = Array.isArray(application?.forms) ? application.forms : [];
  const formHit = forms.some((form: any) => {
    if (!isMifServiceRequestFormName(form?.name)) return false;
    return Boolean(
      String(form?.downloadURL || form?.filePath || form?.uploadedFiles?.[0]?.downloadURL || form?.uploadedFiles?.[0]?.filePath || '').trim()
    );
  });
  if (formHit) return true;
  const root = application?.serviceDeliveryForm || {};
  return Boolean(String(root?.downloadURL || root?.filePath || '').trim());
}

export const MIF_SERVICE_DELIVERY_GENERATED_SOURCE = 'spreadsheet_service_delivery_placeholder';

/** Generated (or legacy, untagged) Service Request Form entries — safe to replace on refresh. */
export function isGeneratedMifServiceRequestForm(form: any): boolean {
  if (!isMifServiceRequestFormName(form?.name)) return false;
  const source = String(form?.source || '').trim();
  return (
    !source ||
    source === MIF_SERVICE_DELIVERY_GENERATED_SOURCE ||
    source === 'single_auth_service_delivery_placeholder'
  );
}

/** Any Kaiser auth intake from ILS: MIF spreadsheet (single or batch) or single authorization sheet. */
export function isIlsAuthIntakeApplication(application: any): boolean {
  if (isMifSpreadsheetIntakeApplication(application)) return true;
  if (application?.kaiserAuthReceivedViaIls) return true;
  const intakeSource = String(application?.intakeSource || '').trim().toLowerCase();
  const intakeType = String(application?.intakeType || '').trim().toLowerCase();
  return intakeSource === 'ils_single_authorization_sheet' || intakeType === 'kaiser_auth_received_via_ils';
}

export function applicationMifServiceDeliveryNeedsRefresh(application: any): boolean {
  if (!isIlsAuthIntakeApplication(application)) return false;
  if (!applicationHasMifServiceDeliveryFile(application)) return true;
  const forms = Array.isArray(application?.forms) ? application.forms : [];
  const form = forms.find((entry: any) => isMifServiceRequestFormName(entry?.name));
  if (form && !isGeneratedMifServiceRequestForm(form)) return false;
  const version = Number(
    form?.layoutVersion || application?.serviceDeliveryForm?.layoutVersion || 0
  );
  return version < MIF_SERVICE_DELIVERY_LAYOUT_VERSION;
}

export function isMifSpreadsheetIntakeApplication(application: any): boolean {
  const intakeSource = String(application?.intakeSource || '').trim().toLowerCase();
  const adminNotes = String(application?.adminNotes || '').toLowerCase();
  if (intakeSource.includes('spreadsheet') || intakeSource === 'ils_spreadsheet_batch') return true;
  if (adminNotes.includes('ils spreadsheet details')) return true;
  if (String(application?.ilsMifSourceFileName || '').trim()) return true;
  if (!application?.kaiserAuthReceivedViaIls) return false;
  if (intakeSource === 'ils_single_authorization_sheet') return false;
  const forms = Array.isArray(application?.forms) ? application.forms : [];
  const hasSingleAuthPdf = forms.some((form: any) => {
    const hay = `${form?.source || ''} ${form?.sourceTag || ''} ${form?.name || ''}`.toLowerCase();
    return hay.includes('single_auth') || hay.includes('authorization sheet pdf');
  });
  return !hasSingleAuthPdf;
}

export function masterRowToMifServiceDeliveryIdentity(row: IlsMifMasterRow): MifServiceDeliveryIdentity {
  return {
    memberFirstName: row.memberFirstName,
    memberLastName: row.memberLastName,
    memberMrn: row.memberMrn,
    memberMediCalNum: row.memberMediCalNum,
    memberSex: row.memberSex,
    memberDob: row.memberDob,
    memberPhone: row.memberPhone || row.primaryPhoneNumber || row.homePhoneNumber,
    memberEmail: row.memberEmail,
    memberAddress: row.memberAddress || row.memberResidentialAddress,
    memberCity: row.memberCity || row.memberResidentialCity || row.memberMailingCity,
    memberState: row.memberState,
    memberZip: row.memberZip || row.memberResidentialZip || row.memberMailingZip,
    memberCounty: row.memberCounty,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail,
    referringOrganization: row.referringOrganization,
    emergencyContactName: row.emergencyContactName,
    emergencyContactRelationship: sanitizeRelationshipLabel(row.emergencyContactRelationship),
    emergencyContactPhone: row.emergencyContactPhone,
    emergencyContactEmail: row.emergencyContactEmail,
    careManagerName: row.careManagerName,
    careManagerPhone: row.careManagerPhone,
    careManagerEmail: row.careManagerEmail,
    authorizationNumberT2038: row.authorizationNumberT2038,
    authorizationStartT2038: row.authorizationStartT2038,
    authorizationEndT2038: row.authorizationEndT2038,
    dateReceivedRequestForAuthorization: row.dateReceivedRequestForAuthorization,
    dateOfReferralAuthorizationDecision: row.dateOfReferralAuthorizationDecision,
    diagnosticCode: '',
    cptCode: '',
    kaiserStatus: row.caspioKaiserStatus || '',
    sourceFileName: row.sourceFileName,
    sourceType: 'spreadsheet',
    eligibilityCheckStatus: row.caspioExists ? 'Existing in Caspio' : 'Pending',
    caspioExists: row.caspioExists,
    mifMasterExists: true,
  };
}

/** Build Service Delivery identity from a Caspio members-cache / kaiser-members API row. */
export function caspioCachedMemberToMifServiceDeliveryIdentity(member: any): MifServiceDeliveryIdentity {
  const raw = member?.caspioRaw && typeof member.caspioRaw === 'object' ? member.caspioRaw : member || {};
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = String(raw?.[key] ?? member?.[key] ?? '').trim();
      if (value) return value;
    }
    return '';
  };
  return {
    memberFirstName: pick('Senior_First', 'memberFirstName'),
    memberLastName: pick('Senior_Last', 'memberLastName'),
    memberMrn: pick('MCP_CIN', 'Member_MRN', 'memberMrn', 'MediCal_Number'),
    memberMediCalNum: pick('MediCal_Number', 'MCP_CIN', 'memberMediCalNum'),
    memberSex: pick('Sex', 'memberSex'),
    memberDob: pick('Birth_Date', 'birthDate', 'memberDob'),
    memberPhone: pick('Best_Contact_Phone', 'Member_Phone', 'memberPhone'),
    memberEmail: pick('Member_Email', 'memberEmail'),
    // MCP Address for Member only (MIF or staff eligibility input) — never Current Location / ISP address.
    memberAddress: pick('Member_Address', 'Normal_Housing_Street', 'Normal_Housing_Address'),
    memberCity: pick('Member_City', 'Normal_Housing_City'),
    memberState: pick('Member_State', 'Normal_Housing_State'),
    memberZip: pick('Member_Zip', 'Normal_Housing_Zip'),
    memberCounty: pick('Member_County', 'memberCounty'),
    contactPhone: pick('Best_Contact_Phone', 'Contact_Phone'),
    contactEmail: pick('Best_Contact_Email', 'Contact_Email'),
    referringOrganization: pick('Referring_Organization'),
    emergencyContactName: pick('Emergency_Contact_Name'),
    emergencyContactRelationship: sanitizeRelationshipLabel(pick('Emergency_Contact_Relationship')),
    emergencyContactPhone: pick('Emergency_Contact_Phone'),
    emergencyContactEmail: pick('Emergency_Contact_Email'),
    careManagerName: pick('Care_Manager_Name', 'CM_Name'),
    careManagerPhone: pick('Care_Manager_Phone', 'CM_Phone'),
    careManagerEmail: pick('Care_Manager_Email', 'CM_Email'),
    authorizationNumberT2038: pick(
      'Authorization_Number_T2038',
      'Authorization_Number_T038',
      'T2038_Auth_Number'
    ),
    authorizationStartT2038: pick('Authorization_Start_T2038', 'Authorization_Start_Date_T2038'),
    authorizationEndT2038: pick('Authorization_End_T2038', 'Authorization_End_Date_T2038'),
    dateReceivedRequestForAuthorization: pick('Date_Received_Request_For_Authorization'),
    dateOfReferralAuthorizationDecision: pick('Date_Of_Referral_Authorization_Decision'),
    diagnosticCode: pick('Diagnostic_Code') || 'R69',
    cptCode: pick('CPT_Code'),
    kaiserStatus: pick('Kaiser_Status', 'kaiserStatus'),
    sourceFileName: 'Caspio member record',
    sourceType: 'caspio',
    eligibilityCheckStatus: pick('CalAIM_Status') || 'In Caspio',
    caspioExists: true,
    mifMasterExists: false,
  };
}

export async function downloadMifServiceDeliveryPdfToBrowser(params: {
  identity: MifServiceDeliveryIdentity;
  extraFileNames?: Array<string | undefined | null>;
}) {
  const { bytes, displayFileName } = await buildMifServiceDeliveryPdf(params);
  const safeFileName = displayFileName.replace(/[<>:"/\\|?*]/g, '_');
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return safeFileName;
}

export async function buildMifServiceDeliveryPdf(params: {
  identity: MifServiceDeliveryIdentity;
  extraFileNames?: Array<string | undefined | null>;
}): Promise<{ bytes: Uint8Array; displayFileName: string; mifDateLabel: string; mifDateSourceFile: string }> {
  let pdfLib: typeof import('pdf-lib');
  try {
    pdfLib = await import('pdf-lib');
  } catch {
    // Lazy chunk is gone after a deploy (or dev-server recompile) while this tab stayed open.
    throw new Error('The app was updated since this page was opened. Refresh the page and try again.');
  }
  const { PDFDocument, StandardFonts, rgb } = pdfLib;
  const identity = params.identity || {};
  const memberFirstName = String(identity.memberFirstName || '').trim();
  const memberLastName = String(identity.memberLastName || '').trim();
  const memberName =
    `${memberFirstName} ${memberLastName}`.trim() || 'Member';
  const memberTitleName =
    [memberLastName, memberFirstName].filter(Boolean).join(', ') || memberName;
  const memberMrnLabel = String(identity.memberMrn || '').trim() || 'MRN Unknown';
  // File title: "Last, First, MRN: Service Request Form"
  const documentTitle = `${memberTitleName}, ${memberMrnLabel}: ${MIF_SERVICE_DELIVERY_FORM_NAME}`;
  const { mifDateLabel, mifDateSourceFile } = resolveMifDateFromFileNames([
    identity.sourceFileName,
    ...(params.extraFileNames || []),
  ]);
  const displayFileName = `${documentTitle}.pdf`;
  const statusLabel = String(identity.kaiserStatus || '').trim() || 'Not specified';
  const authNumber = String(identity.authorizationNumberT2038 || '').trim() || '—';
  const authStart = String(identity.authorizationStartT2038 || '').trim() || '—';
  const authEnd = String(identity.authorizationEndT2038 || '').trim() || '—';
  const cityStateZip = [identity.memberCity, identity.memberState, identity.memberZip]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');

  const pdfDoc = await PDFDocument.create();
  try {
    pdfDoc.setTitle(documentTitle);
    pdfDoc.setSubject(MIF_SERVICE_DELIVERY_FORM_NAME);
  } catch {
    // non-blocking metadata
  }
  const page = pdfDoc.addPage([612, 792]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const bodySize = 9;
  const lineHeight = 12;
  const marginX = 36;
  const pageBottom = 36;
  let y = 760;

  const rightEdge = 576;
  const wrapChunks = (text: string, usedFont: typeof font, size: number, maxWidth: number) => {
    const clean = sanitizePdfText(text || '—') || '—';
    const words = clean.split(/\s+/).filter(Boolean);
    const chunks: string[] = [];
    let current = '';
    const pushCurrent = () => {
      if (current) chunks.push(current);
      current = '';
    };
    for (const word of words.length ? words : [clean]) {
      const next = current ? `${current} ${word}` : word;
      if (usedFont.widthOfTextAtSize(next, size) <= maxWidth) {
        current = next;
        continue;
      }
      pushCurrent();
      if (usedFont.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      let slice = '';
      for (const ch of word) {
        const trial = slice + ch;
        if (usedFont.widthOfTextAtSize(trial, size) <= maxWidth) {
          slice = trial;
        } else {
          if (slice) chunks.push(slice);
          slice = ch;
        }
      }
      current = slice;
    }
    pushCurrent();
    return chunks.length ? chunks : [clean];
  };

  const drawText = (text: string, x: number, options?: { size?: number; bold?: boolean }) => {
    const size = options?.size ?? bodySize;
    const usedFont = options?.bold ? boldFont : font;
    const line = sanitizePdfText(text);
    if (!line || y < pageBottom) return;
    try {
      page.drawText(line, { x, y, size, font: usedFont });
    } catch {
      page.drawText(line.replace(/[^\x20-\x7E]/g, ''), { x, y, size, font: usedFont });
    }
  };

  const drawRow = (label: string, value: string, options?: { highlight?: boolean }) => {
    if (y < pageBottom) return;
    const highlight = Boolean(options?.highlight);
    const size = highlight ? 10 : bodySize;
    const usedFont = highlight ? boldFont : font;
    const labelText = `${sanitizePdfText(label)}: `;
    const labelWidth = Math.min(usedFont.widthOfTextAtSize(labelText, size), 210);
    const valueX = marginX + labelWidth;
    const chunks = wrapChunks(value, usedFont, size, Math.max(80, rightEdge - valueX));
    drawText(labelText, marginX, { size, bold: highlight });
    drawText(chunks[0], valueX, { size, bold: highlight });
    y -= highlight ? 13 : lineHeight;
    for (const extra of chunks.slice(1)) {
      if (y < pageBottom) return;
      drawText(extra, valueX, { size, bold: highlight });
      y -= highlight ? 13 : lineHeight;
    }
  };

  const drawPair = (left: [string, string], right?: [string, string]) => {
    if (y < pageBottom) return;
    const colGap = 286;
    const drawCol = (pair: [string, string], x: number) => {
      const labelText = `${sanitizePdfText(pair[0])}: `;
      const labelWidth = Math.min(font.widthOfTextAtSize(labelText, bodySize), 118);
      const valueX = x + labelWidth;
      const maxWidth = Math.max(60, x + 250 - valueX);
      const chunks = wrapChunks(pair[1], font, bodySize, maxWidth);
      drawText(labelText, x, { size: bodySize });
      drawText(chunks[0], valueX, { size: bodySize });
      return chunks.length;
    };
    const leftLines = drawCol(left, marginX);
    const rightLines = right ? drawCol(right, marginX + colGap) : 1;
    y -= lineHeight * Math.max(leftLines, rightLines);
  };

  const drawSection = (title: string) => {
    if (y < pageBottom + 20) return;
    y -= 3;
    drawText(title, marginX, { size: 10, bold: true });
    y -= 13;
  };

  {
    const titleChunks = wrapChunks(documentTitle, boldFont, 12, rightEdge - marginX);
    for (const chunk of titleChunks) {
      drawText(chunk, marginX, { size: 12, bold: true });
      y -= 15;
    }
    y -= 3;
  }
  drawRow('Member', memberName, { highlight: true });
  drawRow('MRN', memberMrnLabel, { highlight: true });
  drawRow('Authorization Number', authNumber, { highlight: true });
  drawRow('Authorization Start', authStart, { highlight: true });
  drawRow('Authorization End', authEnd, { highlight: true });
  if (identity.sourceType === 'single_auth_pdf') {
    drawRow('Source', 'ILS single authorization sheet');
    if (identity.sourceFileName) drawRow('Source File', String(identity.sourceFileName));
  } else {
    drawRow('MIF Date', mifDateLabel || 'Date not found in MIF filename');
    if (mifDateSourceFile) drawRow('MIF File', mifDateSourceFile);
  }
  y -= 2;
  page.drawLine({
    start: { x: marginX, y: y + 8 },
    end: { x: rightEdge, y: y + 8 },
    thickness: 1,
    color: rgb(0.2, 0.2, 0.2),
  });
  y -= 4;

  drawSection('Authorization');
  drawPair(['Authorization Status', 'Authorized'], ['Kaiser Status', statusLabel]);
  if (identity.dateReceivedRequestForAuthorization || identity.dateOfReferralAuthorizationDecision) {
    drawPair(
      ['Date Received Request', String(identity.dateReceivedRequestForAuthorization || '—')],
      ['Auth Decision Date', String(identity.dateOfReferralAuthorizationDecision || '—')]
    );
  }
  if (identity.diagnosticCode || identity.cptCode) {
    drawPair(
      ['Diagnostic Code', String(identity.diagnosticCode || '—')],
      ['CPT Code', String(identity.cptCode || '—')]
    );
  }

  drawSection('Member');
  drawPair(
    ['First Name', String(identity.memberFirstName || '')],
    ['Last Name', String(identity.memberLastName || '')]
  );
  drawPair(
    ['Medical Number (CIN)', String(identity.memberMediCalNum || '—')],
    ['Date of Birth', String(identity.memberDob || '—')]
  );
  drawPair(['Sex', String(identity.memberSex || '—')], ['County', String(identity.memberCounty || '—')]);
  drawPair(
    ['Member Phone', String(identity.memberPhone || '—')],
    ['Member Email', String(identity.memberEmail || '—')]
  );
  if (identity.memberAddress) drawRow('MCP Address for Member', String(identity.memberAddress));
  if (cityStateZip) drawRow('MCP City / State / ZIP', cityStateZip);

  drawSection('Referral / Contact');
  if (identity.referringOrganization) drawRow('Referring Organization', String(identity.referringOrganization));
  drawPair(
    ['Care Manager', String(identity.careManagerName || '—')],
    ['Care Manager Phone', String(identity.careManagerPhone || '—')]
  );
  if (identity.careManagerEmail) drawRow('Care Manager Email', String(identity.careManagerEmail));
  drawPair(
    ['Emergency Contact', String(identity.emergencyContactName || '—')],
    ['Relationship', String(identity.emergencyContactRelationship || '—')]
  );
  drawPair(
    ['Emergency Phone', String(identity.emergencyContactPhone || '—')],
    ['Emergency Email', String(identity.emergencyContactEmail || '—')]
  );
  drawPair(
    ['Contact Phone', String(identity.contactPhone || '—')],
    ['Contact Email', String(identity.contactEmail || '—')]
  );

  drawSection('Source');
  drawPair(['Generated', new Date().toLocaleString('en-US')], ['Source Type', String(identity.sourceType || 'spreadsheet')]);
  drawPair(
    ['Caspio Exists At Import', identity.caspioExists ? 'Yes' : 'No'],
    ['On MIF Master', identity.mifMasterExists ? 'Yes' : 'No']
  );
  if (identity.eligibilityCheckStatus) drawRow('Eligibility Check Status', String(identity.eligibilityCheckStatus));
  drawText(
    `Generated for Drive export. This PDF is the ${MIF_SERVICE_DELIVERY_FORM_NAME} sheet — waiver packets remain separate member files.`,
    marginX,
    { size: 8 }
  );

  const pdfBytes = await pdfDoc.save();
  return { bytes: pdfBytes, displayFileName, mifDateLabel, mifDateSourceFile };
}

/** Collect waiver + authorization PDF download URLs already on the application. */
export function collectWaiversAuthorizationsPdfUrls(application: any): Array<{ label: string; url: string }> {
  const out: Array<{ label: string; url: string }> = [];
  const seen = new Set<string>();
  const push = (label: string, url: unknown) => {
    const href = String(url || '').trim();
    if (!href || seen.has(href)) return;
    seen.add(href);
    out.push({ label: String(label || 'Attachment').trim() || 'Attachment', url: href });
  };

  const forms = Array.isArray(application?.forms) ? application.forms : [];
  for (const form of forms) {
    const name = String(form?.name || '').trim();
    const nameLower = name.toLowerCase();
    const sourceLower = `${form?.source || ''} ${form?.sourceTag || ''}`.toLowerCase();
    if (isMifServiceRequestFormName(name)) continue;
    if (nameLower.includes('waivers & authorizations packet')) continue;

    const isWaiver =
      nameLower.includes('waiver') ||
      (nameLower.includes('hipaa') && nameLower.includes('authoriz'));
    const isAuthForm =
      nameLower.includes('authorization') ||
      nameLower.includes('auth sheet') ||
      sourceLower.includes('single_auth') ||
      sourceLower.includes('authorization sheet');

    if (!isWaiver && !isAuthForm) continue;

    const uploads =
      Array.isArray(form?.uploadedFiles) && form.uploadedFiles.length > 0
        ? form.uploadedFiles
        : form?.downloadURL || form?.filePath
          ? [{ downloadURL: form.downloadURL, fileName: form.fileName, filePath: form.filePath }]
          : [];

    for (const entry of uploads) {
      const fileName = String(entry?.fileName || '').toLowerCase();
      const href = String(entry?.downloadURL || '').trim();
      if (!href) continue;
      if (fileName && !fileName.endsWith('.pdf') && !href.toLowerCase().includes('.pdf')) continue;
      push(isWaiver ? `Waivers & Authorizations: ${name || 'Waiver'}` : `Authorization: ${name || 'Auth'}`, href);
    }
  }

  const authRecords = Array.isArray(application?.authorizationRecords)
    ? application.authorizationRecords
    : [];
  for (const rec of authRecords) {
    const href = String(rec?.downloadURL || '').trim();
    if (!href) continue;
    const fileName = String(rec?.fileName || '').toLowerCase();
    if (fileName && !fileName.endsWith('.pdf') && !href.toLowerCase().includes('.pdf')) continue;
    const type = String(rec?.type || 'Authorization').trim() || 'Authorization';
    push(`Authorization: ${type}`, href);
  }

  return out;
}

/** @deprecated Use collectWaiversAuthorizationsPdfUrls */
export function collectServiceDeliveryAppendixUrls(application: any) {
  return collectWaiversAuthorizationsPdfUrls(application);
}

export async function fetchPdfBytesFromUrl(url: string): Promise<Uint8Array | null> {
  const href = String(url || '').trim();
  if (!href) return null;
  try {
    const res = await fetch(href);
    if (!res.ok) return null;
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const buf = new Uint8Array(await res.arrayBuffer());
    if (!buf.length) return null;
    if (contentType && !contentType.includes('pdf') && !contentType.includes('octet-stream')) {
      const head = String.fromCharCode(...buf.slice(0, 4));
      if (head !== '%PDF') return null;
    }
    return buf;
  } catch {
    return null;
  }
}

export async function mergePdfByteArrays(parts: Array<Uint8Array | null | undefined>): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const valid = parts.filter((p): p is Uint8Array => Boolean(p && p.length));
  if (valid.length === 0) return new Uint8Array();
  if (valid.length === 1) return valid[0];

  const out = await PDFDocument.create();
  for (const part of valid) {
    try {
      const doc = await PDFDocument.load(part, { ignoreEncryption: true });
      const pages = await out.copyPages(doc, doc.getPageIndices());
      pages.forEach((page) => out.addPage(page));
    } catch {
      // Skip unreadable / non-PDF attachments.
    }
  }
  return await out.save();
}

export function applicationHasWaiversAuthorizationsPacket(application: any): boolean {
  const forms = Array.isArray(application?.forms) ? application.forms : [];
  const formHit = forms.some((form: any) => {
    const name = String(form?.name || '').toLowerCase();
    if (!name.includes('waivers & authorizations packet')) return false;
    return Boolean(
      String(form?.downloadURL || form?.filePath || form?.uploadedFiles?.[0]?.downloadURL || '').trim()
    );
  });
  if (formHit) return true;
  const root = application?.waiversAuthorizationsPacket || {};
  return Boolean(String(root?.downloadURL || root?.filePath || '').trim());
}

export function toMifServiceDeliveryFormRecord(params: {
  displayFileName: string;
  storagePath: string;
  downloadURL: string;
}) {
  return {
    name: MIF_SERVICE_DELIVERY_FORM_NAME,
    status: 'Completed',
    type: 'Upload',
    href: params.downloadURL,
    downloadHref: params.downloadURL,
    fileName: params.displayFileName,
    filePath: params.storagePath,
    downloadURL: params.downloadURL,
    dateCompleted: new Date().toISOString(),
    source: MIF_SERVICE_DELIVERY_GENERATED_SOURCE,
    layoutVersion: MIF_SERVICE_DELIVERY_LAYOUT_VERSION,
    uploadedFiles: [
      {
        fileName: params.displayFileName,
        filePath: params.storagePath,
        downloadURL: params.downloadURL,
      },
    ],
    notes: `${MIF_SERVICE_DELIVERY_FORM_NAME} for Google Drive export (waiver packets remain separate).`,
  };
}

export async function uploadMifServiceDeliveryForm(params: {
  storage: FirebaseStorage;
  applicationId: string;
  identity: MifServiceDeliveryIdentity;
  extraFileNames?: Array<string | undefined | null>;
}) {
  const { bytes, displayFileName } = await buildMifServiceDeliveryPdf({
    identity: params.identity,
    extraFileNames: params.extraFileNames,
  });
  const storagePath = `documents/applications/${params.applicationId}/${MIF_SERVICE_DELIVERY_FORM_NAME}/${Date.now()}_mif-service-delivery.pdf`;
  const storageRef = ref(params.storage, storagePath);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  await uploadBytes(storageRef, blob, {
    contentType: 'application/pdf',
  });
  const downloadURL = await getDownloadURL(storageRef);
  const formRecord = toMifServiceDeliveryFormRecord({
    displayFileName,
    storagePath,
    downloadURL,
  });
  return {
    formRecord,
    fileName: displayFileName,
    filePath: storagePath,
    downloadURL,
  };
}

/** Build a distinct Drive-export PDF that only contains waiver + authorization documents. */
export async function uploadWaiversAuthorizationsPacket(params: {
  storage: FirebaseStorage;
  applicationId: string;
  application: any;
  memberFirstName?: string;
  memberLastName?: string;
  memberMrn?: string;
}) {
  const entries = collectWaiversAuthorizationsPdfUrls(params.application);
  if (!entries.length) {
    throw new Error('No waiver or authorization PDFs are on file to package yet.');
  }
  const pdfs: Uint8Array[] = [];
  const labels: string[] = [];
  for (const entry of entries) {
    const bytes = await fetchPdfBytesFromUrl(entry.url);
    if (bytes?.length) {
      pdfs.push(bytes);
      labels.push(entry.label);
    }
  }
  if (!pdfs.length) {
    throw new Error('Could not download waiver/authorization PDF bytes. Re-upload the files and try again.');
  }

  const merged = await mergePdfByteArrays(pdfs);
  const first = String(params.memberFirstName || params.application?.memberFirstName || '').trim() || 'Member';
  const last = String(params.memberLastName || params.application?.memberLastName || '').trim() || 'Name';
  const mrn =
    String(params.memberMrn || params.application?.memberMrn || '').trim() || 'N/A';
  const stamp = new Date().toISOString().slice(0, 10);
  const displayFileName = `Waivers_Authorizations_${last}_${first}_${mrn}_${stamp}.pdf`.replace(
    /[<>:"/\\|?*]+/g,
    '_'
  );
  const storagePath = `documents/applications/${params.applicationId}/Waivers & Authorizations Packet/${Date.now()}_waivers-authorizations.pdf`;
  const storageRef = ref(params.storage, storagePath);
  await uploadBytes(storageRef, new Blob([new Uint8Array(merged)], { type: 'application/pdf' }), {
    contentType: 'application/pdf',
  });
  const downloadURL = await getDownloadURL(storageRef);
  const formRecord = {
    name: WAIVERS_AUTHORIZATIONS_PACKET_FORM_NAME,
    status: 'Completed',
    type: 'Upload',
    href: downloadURL,
    downloadHref: downloadURL,
    fileName: displayFileName,
    filePath: storagePath,
    downloadURL,
    dateCompleted: new Date().toISOString(),
    source: 'waivers_authorizations_packet',
    layoutVersion: WAIVERS_AUTHORIZATIONS_PACKET_LAYOUT_VERSION,
    uploadedFiles: [{ fileName: displayFileName, filePath: storagePath, downloadURL }],
    notes: `Combined waiver and authorization PDFs for Drive export. Included: ${labels.join('; ')}.`,
  };
  return {
    formRecord,
    fileName: displayFileName,
    filePath: storagePath,
    downloadURL,
    includedLabels: labels,
  };
}
