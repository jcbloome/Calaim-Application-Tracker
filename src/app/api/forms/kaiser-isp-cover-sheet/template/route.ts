import { promises as fs } from 'fs';
import { NextRequest, NextResponse } from 'next/server';
import { requireStaffOrSocialWorkerApiAuth } from '@/lib/admin-api-auth';
import {
  PDFBool,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  adjustDimsForRotation,
  drawTextField,
  reduceRotation,
  rgb,
  rotateInPlace,
} from 'pdf-lib';
import path from 'path';
import { adminDb, getAdminBucket } from '@/firebase-admin';
import { attachGeneratedFormToApplication } from '@/lib/attach-generated-form-to-application';
import {
  countyMatchKey,
  deriveInAlwCountyFromAlwCounties,
  normalizeCountyDisplay,
} from '@/lib/caspio-county';
import {
  buildKaiserMaxExpenseCalculateScript,
  buildKaiserTierApplyInlineScript,
  buildKaiserTierCalcAcrobatScript,
  buildKaiserTierDropdownChangeScript,
  buildKaiserTierFormatScript,
  buildKaiserTierValidateScript,
  buildKaiserTotalCostsCalculateScript,
  computeCoverSheetTotalCosts,
  dropdownOptionsLookLikeCounties,
  dropdownOptionsLookLikeTiers,
  dropdownOptionsLookLikeYesNo,
  KAISER_COVER_AUTH_KP_TIER_FIELD,
  KAISER_COVER_AUTH_MAX_EXPENSE_FIELD,
  KAISER_COVER_AUTH_ROOM_BOARD_FIELD,
  KAISER_COVER_AUTH_TOTAL_FIELD,
  KAISER_COVER_COUNTY_DROPDOWN_NAMES,
  KAISER_COVER_COUNTY_OPTIONS,
  KAISER_COVER_KP_TIER_OPTIONS,
  KAISER_COVER_REAUTH_KP_TIER_FIELD,
  KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD,
  KAISER_COVER_REAUTH_ROOM_BOARD_FIELD,
  KAISER_COVER_REAUTH_TOTAL_FIELD,
  KAISER_COVER_YES_NO_DROPDOWN_NAMES,
  KAISER_COVER_VETTED_DROPDOWN_NAMES,
  KAISER_COVER_YES_NO_OPTIONS,
} from '@/lib/kaiser-cover-sheet-tier-rates';
import { KAISER_COVER_TEMPLATE_SETTINGS_DOC } from '@/lib/kaiser-isp-cover-sheet-template';
import {
  attachKaiserPdfJavaScriptActions,
  ensureKaiserKpTierDropdownInteractive,
} from '@/lib/kaiser-cover-sheet-pdf-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_TEMPLATE_PATH = '';
const DEFAULT_TEMPLATE_URL = '';
const PUBLIC_TEMPLATE_CANDIDATE_FILES = [
  path.join(process.cwd(), 'public', 'Templates', 'Kaiser ISP Cover Sheet.pdf'),
  path.join(process.cwd(), 'public', 'Templates', 'Kaiser ISP Coversheet.pdf'),
  path.join(process.cwd(), 'public', 'Templates', 'Kaiser Cover Sheet.pdf'),
  path.join(process.cwd(), 'public', 'templates', 'Kaiser ISP Cover Sheet.pdf'),
  path.join(process.cwd(), 'public', 'templates', 'Kaiser ISP Coversheet.pdf'),
  path.join(process.cwd(), 'public', 'templates', 'Kaiser Cover Sheet.pdf'),
];

const PUBLIC_TEMPLATE_CANDIDATE_PATHS = [
  '/Templates/Kaiser%20ISP%20Cover%20Sheet.pdf',
  '/Templates/Kaiser%20ISP%20Coversheet.pdf',
  '/Templates/Kaiser%20Cover%20Sheet.pdf',
  '/templates/Kaiser%20ISP%20Cover%20Sheet.pdf',
  '/templates/Kaiser%20ISP%20Coversheet.pdf',
  '/templates/Kaiser%20Cover%20Sheet.pdf',
];

function clean(value: string | null) {
  return String(value || '').trim();
}

/** Accept `$1000`, `$1,000.00`, or `1000` for client financial responsibility. */
function normalizeMoneyAmount(value: string | null): string {
  const raw = clean(value);
  if (!raw) return '';
  const stripped = raw.replace(/\$/g, '').trim();
  const negative = /^-/.test(stripped);
  const cleaned = stripped.replace(/[^0-9.]/g, '');
  if (!cleaned) return '';
  const parts = cleaned.split('.');
  const whole = parts[0] || '0';
  const fraction = parts.length > 1 ? parts.slice(1).join('').slice(0, 2) : '';
  const asNumber = Number(`${whole}${fraction ? `.${fraction}` : ''}`);
  if (!Number.isFinite(asNumber)) {
    return raw.includes('$') ? raw : `$${raw}`;
  }
  const abs = Math.abs(asNumber);
  const formatted =
    fraction || abs % 1 !== 0
      ? abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : abs.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return `${negative ? '-' : ''}$${formatted}`;
}

/** Normalize Caspio/ISO/text dates to numeric MM/DD/YYYY (never month names). */
function asDisplayDate(value: unknown) {
  const v = clean(String(value ?? ''));
  if (!v) return '';
  const mdy = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (mdy) {
    const mm = String(Number(mdy[1])).padStart(2, '0');
    const dd = String(Number(mdy[2])).padStart(2, '0');
    return `${mm}/${dd}/${mdy[3]}`;
  }
  const ymd = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) {
    const mm = String(Number(ymd[2])).padStart(2, '0');
    const dd = String(Number(ymd[3])).padStart(2, '0');
    return `${mm}/${dd}/${ymd[1]}`;
  }
  const digits = v.replace(/\D/g, '');
  if (digits.length === 8) {
    const asMm = Number(digits.slice(0, 2));
    if (asMm >= 1 && asMm <= 12) {
      return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    }
    return `${digits.slice(4, 6)}/${digits.slice(6, 8)}/${digits.slice(0, 4)}`;
  }
  const parsed = new Date(v);
  if (Number.isNaN(parsed.getTime())) return v;
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  const yyyy = String(parsed.getFullYear());
  return `${mm}/${dd}/${yyyy}`;
}

function normalizePhone(value: string) {
  const raw = clean(value);
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return raw;
}

function sanitizeFileComponent(value: string) {
  return clean(value)
    .replace(/[^\w\s.,-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildOutputFileName(memberNameRaw: string, memberMrnRaw: string, createdAtIso?: string) {
  const memberName = sanitizeFileComponent(memberNameRaw) || 'Unknown Member';
  const memberMrn = sanitizeFileComponent(memberMrnRaw) || 'N-A';
  const baseDate = createdAtIso ? new Date(createdAtIso) : new Date();
  const yyyy = Number.isNaN(baseDate.getTime()) ? '0000' : String(baseDate.getFullYear());
  const mm = Number.isNaN(baseDate.getTime()) ? '00' : String(baseDate.getMonth() + 1).padStart(2, '0');
  const dd = Number.isNaN(baseDate.getTime()) ? '00' : String(baseDate.getDate()).padStart(2, '0');
  return `Kaiser Cover Sheet, ${memberName}, MRN ${memberMrn}, ${yyyy}-${mm}-${dd}.pdf`;
}

function sanitizeStoragePathComponent(value: string) {
  return clean(value)
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
}

async function archiveDownloadedPdf(params: {
  pdfBytes: Uint8Array;
  memberName: string;
  memberClientId: string;
  coverPageType: string;
  downloadLogId: string;
}) {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const memberPart = sanitizeStoragePathComponent(params.memberName || 'member');
  const clientPart = sanitizeStoragePathComponent(params.memberClientId || 'unknown-client');
  const coverPart = sanitizeStoragePathComponent(params.coverPageType || 'unknown-cover');
  const logPart = sanitizeStoragePathComponent(params.downloadLogId || 'no-log');
  const fileName = `${stamp}_${clientPart}_${coverPart}.pdf`;
  const storagePath = `generated-forms/kaiser-isp-cover-sheet/${yyyy}/${mm}/${dd}/${memberPart}_${logPart}/${fileName}`;
  const payload = Buffer.from(params.pdfBytes);
  const saveOptions = {
    resumable: false as const,
    contentType: 'application/pdf',
    metadata: {
      cacheControl: 'private, max-age=0, no-store',
      metadata: {
        formType: 'kaiser-isp-cover-sheet',
        memberName: params.memberName || '',
        memberClientId: params.memberClientId || '',
        coverPageType: params.coverPageType || '',
        downloadLogId: params.downloadLogId || '',
        generatedAt: now.toISOString(),
      },
    },
  };
  // Try default + legacy bucket names (project has both *.firebasestorage.app and *.appspot.com).
  const bucketCandidates = [
    getAdminBucket(),
    getAdminBucket('studio-2881432245-f1d94.firebasestorage.app'),
    getAdminBucket('studio-2881432245-f1d94.appspot.com'),
  ];
  let lastError: unknown = null;
  for (const bucket of bucketCandidates) {
    try {
      await bucket.file(storagePath).save(payload, saveOptions);
      return storagePath;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Could not write cover sheet archive to Storage.');
}

async function loadActiveUploadedTemplate() {
  try {
    const settingsSnap = await adminDb
      .collection(KAISER_COVER_TEMPLATE_SETTINGS_DOC.collection)
      .doc(KAISER_COVER_TEMPLATE_SETTINGS_DOC.id)
      .get();
    const storagePath = clean(String(settingsSnap.data()?.activeStoragePath || ''));
    if (!storagePath) return null;
    const [bytes] = await getAdminBucket().file(storagePath).download();
    return bytes?.length ? { buffer: bytes, source: `uploaded:${storagePath}` } : null;
  } catch (error) {
    console.warn('[kaiser-isp-cover-sheet/template] active uploaded template unavailable; using fallback', error);
    return null;
  }
}

async function loadTemplatePdfBuffer(req: NextRequest) {
  const uploaded = await loadActiveUploadedTemplate();
  if (uploaded) return { ok: true as const, ...uploaded };

  const templatePath = String(process.env.KAISER_ISP_COVER_SHEET_TEMPLATE_PATH || DEFAULT_TEMPLATE_PATH).trim();
  const templateUrl = String(process.env.KAISER_ISP_COVER_SHEET_TEMPLATE_URL || DEFAULT_TEMPLATE_URL).trim();

  if (templatePath) {
    try {
      const bytes = await fs.readFile(templatePath);
      return { ok: true as const, buffer: bytes, source: `path:${templatePath}` };
    } catch {
      // Continue to URL and public fallbacks.
    }
  }

  if (templateUrl && /^https?:\/\//i.test(templateUrl)) {
    try {
      const res = await fetch(templateUrl, { cache: 'no-store' });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        return { ok: true as const, buffer: Buffer.from(arr), source: `url:${templateUrl}` };
      }
      return { ok: false as const, error: `Template URL responded HTTP ${res.status}: ${templateUrl}` };
    } catch (error: any) {
      return { ok: false as const, error: `Template URL fetch failed: ${String(error?.message || templateUrl)}` };
    }
  }

  for (const candidateFile of PUBLIC_TEMPLATE_CANDIDATE_FILES) {
    try {
      const bytes = await fs.readFile(candidateFile);
      if (bytes?.length) return { ok: true as const, buffer: bytes, source: `public-file:${candidateFile}` };
    } catch {
      // Continue.
    }
  }

  const origin = String(req.nextUrl.origin || '').trim();
  if (origin) {
    for (const candidatePath of PUBLIC_TEMPLATE_CANDIDATE_PATHS) {
      try {
        const url = `${origin}${candidatePath}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const contentType = String(res.headers.get('content-type') || '').toLowerCase();
        if (contentType && !contentType.includes('pdf')) continue;
        const arr = await res.arrayBuffer();
        if (!arr.byteLength) continue;
        return { ok: true as const, buffer: Buffer.from(arr), source: `public:${url}` };
      } catch {
        // Continue.
      }
    }
  }

  return {
    ok: false as const,
    error:
      'Kaiser ISP cover sheet template PDF not found. Configure KAISER_ISP_COVER_SHEET_TEMPLATE_URL (preferred for deployed), or KAISER_ISP_COVER_SHEET_TEMPLATE_PATH for local, or commit the template into /public/Templates.',
  };
}

type TextFieldLike = { setText: (value: string) => void };
type CheckFieldLike = { check: () => void; uncheck: () => void };
type RadioFieldLike = { getOptions: () => string[]; select: (value: string) => void };
type DropdownFieldLike = {
  getName?: () => string;
  getOptions: () => string[];
  getSelected?: () => string[];
  select: (value: string) => void;
  clear?: () => void;
  setOptions?: (options: string[]) => void;
  disableReadOnly?: () => void;
  enableReadOnly?: () => void;
  isReadOnly?: () => boolean;
};

/** KP completes these on the downloaded PDF — never prefill or lock them. */
const KP_ONLY_DROPDOWN_NAMES = new Set([
  KAISER_COVER_AUTH_KP_TIER_FIELD,
  KAISER_COVER_REAUTH_KP_TIER_FIELD,
]);

/** Restore Yes/No options when a vetted/ALW field was wrongly given Tier choices. */
function ensureKaiserYesNoDropdownOptions(field: DropdownFieldLike | null | undefined): void {
  if (!field || typeof field.getOptions !== 'function') return;
  try {
    const options = field.getOptions();
    const selected =
      typeof (field as { getSelected?: () => string[] }).getSelected === 'function'
        ? clean((field as { getSelected: () => string[] }).getSelected()?.[0])
        : '';
    if (
      (dropdownOptionsLookLikeTiers(options) || !dropdownOptionsLookLikeYesNo(options)) &&
      typeof field.setOptions === 'function'
    ) {
      field.setOptions([...KAISER_COVER_YES_NO_OPTIONS]);
    }
    const nextOptions = field.getOptions();
    const keep =
      selected &&
      Array.isArray(nextOptions) &&
      nextOptions.some((option) => String(option || '').toLowerCase() === selected.toLowerCase())
        ? nextOptions.find((option) => String(option || '').toLowerCase() === selected.toLowerCase()) ||
          selected
        : (Array.isArray(nextOptions) && nextOptions.find((option) => isPlaceholderDropdownOption(option))) ||
          KAISER_COVER_YES_NO_OPTIONS[0];
    if (keep) field.select(keep);
  } catch {
    // Keep generating even if one Yes/No widget cannot be repaired.
  }
}

/**
 * Restore ALW county options for County/Dropdown17.
 * Always rewrite to canonical Caspio spellings (fixes Kaiser PDF typo San Juaquin → San Joaquin).
 */
function ensureKaiserCountyDropdownOptions(field: DropdownFieldLike | null | undefined): void {
  if (!field || typeof field.getOptions !== 'function' || typeof field.setOptions !== 'function') {
    return;
  }
  try {
    const options = field.getOptions();
    const hasTypo = Array.isArray(options)
      ? options.some((option) => /juaquin/i.test(String(option || '')))
      : false;
    if (!dropdownOptionsLookLikeCounties(options) || hasTypo) {
      field.setOptions([...KAISER_COVER_COUNTY_OPTIONS]);
    }
  } catch {
    // Keep generating even if county options cannot be repaired.
  }
}

/**
 * Force KP Tier Level dropdowns to Select-from-drop-down + Tier 1–5 only.
 * Clears any stale Yes/No selection left from wrong options or prior fills.
 */
function ensureKaiserKpTierDropdownOptions(field: DropdownFieldLike | null | undefined): void {
  if (!field || typeof field.getOptions !== 'function') return;
  try {
    const fieldName = String(field.getName?.() || '');
    if ((KAISER_COVER_YES_NO_DROPDOWN_NAMES as readonly string[]).includes(fieldName)) return;
    const options = field.getOptions();
    if (dropdownOptionsLookLikeYesNo(options)) return;
    const needsRepair = !dropdownOptionsLookLikeTiers(options);
    if (needsRepair && typeof field.setOptions === 'function') {
      field.setOptions([...KAISER_COVER_KP_TIER_OPTIONS]);
    }
    const nextOptions = field.getOptions();
    const placeholder =
      (Array.isArray(nextOptions) &&
        nextOptions.find((option) => isPlaceholderDropdownOption(option))) ||
      KAISER_COVER_KP_TIER_OPTIONS[0];
    // Always re-select placeholder so a leftover "No"/"Yes" value cannot stick.
    if (placeholder) field.select(placeholder);
    else if (typeof field.clear === 'function') field.clear();
  } catch {
    // Keep generating even if one KP widget cannot be repaired.
  }
}

type AcroFieldWithDict = {
  acroField?: { dict?: { set: (key: unknown, value: unknown) => void; lookupMaybe?: (key: unknown) => unknown } };
  ref?: unknown;
};

/** Merge Acrobat Additional-Actions (AA) entries onto a field without wiping existing ones. */
function attachFieldAdditionalActions(
  pdfDoc: PDFDocument,
  field: AcroFieldWithDict | null | undefined,
  actions: Record<string, string>
) {
  attachKaiserPdfJavaScriptActions(pdfDoc, field, actions);
}

function isTextFieldLike(field: unknown): field is TextFieldLike {
  return Boolean(field && typeof (field as TextFieldLike).setText === 'function');
}

function isCheckFieldLike(field: unknown): field is CheckFieldLike {
  return Boolean(
    field &&
      typeof (field as CheckFieldLike).check === 'function' &&
      typeof (field as CheckFieldLike).uncheck === 'function'
  );
}

function isRadioFieldLike(field: unknown): field is RadioFieldLike {
  return Boolean(
    field &&
      typeof (field as RadioFieldLike).getOptions === 'function' &&
      typeof (field as RadioFieldLike).select === 'function'
  );
}

function isDropdownFieldLike(field: unknown): field is DropdownFieldLike {
  return Boolean(
    field &&
      typeof (field as DropdownFieldLike).getOptions === 'function' &&
      typeof (field as DropdownFieldLike).select === 'function'
  );
}

// County name rules (San Juaquin typo, "does not live in ALW" phrasing) live in src/lib/caspio-county.ts.
const normalizeCountyForDropdown = normalizeCountyDisplay;

function findCountyDropdownOption(options: string[], countyValue: string): string | null {
  const wanted = countyMatchKey(countyValue);
  if (!wanted || !Array.isArray(options) || options.length === 0) return null;
  const nonPlaceholder = options.filter((option) => !isPlaceholderDropdownOption(option));
  const exact =
    nonPlaceholder.find((option) => countyMatchKey(String(option || '')) === wanted) || null;
  if (exact) return exact;
  return (
    nonPlaceholder.find((option) => {
      const key = countyMatchKey(String(option || ''));
      return Boolean(key) && (key.includes(wanted) || wanted.includes(key));
    }) || null
  );
}

function toNcalscal(value: string): string {
  const raw = clean(value).toLowerCase();
  if (!raw) return '';
  if (raw.includes('north')) return 'NCAL';
  if (raw.includes('south')) return 'SCAL';
  if (raw === 'ncal' || raw === 'scal') return raw.toUpperCase();
  return '';
}

function toYesNo(value: string): string {
  const raw = clean(value).toLowerCase();
  if (!raw) return '';
  if (['1', 'y', 'yes', 'true', 'checked'].includes(raw)) return 'Yes';
  if (['0', 'n', 'no', 'false', 'unchecked'].includes(raw)) return 'No';
  return clean(value);
}

function parseChangeOfConditionChoice(value: string): 'yes' | 'no' | '' {
  const normalized = normalizeOptionText(value);
  if (!normalized) return '';
  if (
    normalized.startsWith('yes') ||
    normalized.includes('clinical reassessment') ||
    normalized.includes('changes in condition')
  ) {
    return 'yes';
  }
  if (
    normalized.startsWith('no') ||
    normalized.includes('kp will reauthorize at current tier level') ||
    normalized.includes('reauthorize at current tier level')
  ) {
    return 'no';
  }
  return '';
}

function normalizeSubmittedOption(value: string): string {
  const raw = clean(value).toLowerCase();
  if (!raw) return '';
  if (raw === 'yes' || raw === 'y' || raw === '1' || raw === 'true') return 'Yes';
  if (raw.includes('no') && raw.includes('assist')) {
    return 'No, ILS/external providers to assist Member with completing ALW Application';
  }
  if (raw === 'no' || raw === 'n' || raw === '0' || raw === 'false') {
    return 'No, ILS/external providers to assist Member with completing ALW Application';
  }
  return clean(value);
}

function toTierLabel(value: string): string {
  const raw = clean(value).toLowerCase().replace(/[_-]/g, ' ');
  if (!raw) return '';
  const match = raw.match(/(\d+)/);
  if (match) {
    const num = match[1];
    if (raw.includes('tier level')) return `Tier Level ${num}`;
    if (raw.includes('tier')) return `Tier ${num}`;
    return `Tier ${num}`;
  }
  return clean(value);
}

function ensureMswTitle(value: string): string {
  const normalized = clean(value);
  if (!normalized) return '';
  if (/\bmsw\b/i.test(normalized)) {
    return normalized.replace(/\bmsw\b/gi, 'MSW');
  }
  return `${normalized}, MSW`;
}

function ensureRnTitle(value: string): string {
  const normalized = clean(value);
  if (!normalized) return '';
  if (/\brn\b/i.test(normalized)) {
    return normalized.replace(/\brn\b/gi, 'RN');
  }
  return `${normalized}, RN`;
}

const normalizeOptionText = (value: string) =>
  clean(value)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s]/g, '')
    .trim();

function isPlaceholderDropdownOption(value: unknown): boolean {
  const normalized = normalizeOptionText(String(value || ''));
  return (
    !normalized ||
    normalized.includes('select from drop down') ||
    normalized === 'select' ||
    normalized.startsWith('select ')
  );
}

/** Leave KP tier dropdowns blank + editable so Kaiser can choose the tier in Acrobat. */
function resetKaiserOnlyDropdown(field: DropdownFieldLike): void {
  try {
    if (typeof field.disableReadOnly === 'function') field.disableReadOnly();
    ensureKaiserKpTierDropdownInteractive(field);
    ensureKaiserKpTierDropdownOptions(field);
    const options = field.getOptions();
    if (!Array.isArray(options) || options.length === 0) return;
    const placeholder = options.find((option) => isPlaceholderDropdownOption(option));
    if (placeholder) {
      field.select(placeholder);
      return;
    }
    if (typeof field.clear === 'function') field.clear();
  } catch {
    // Keep generating even if one KP widget cannot be reset.
  }
}

const FORM_VALUE_FONT_SIZE = 9;

const ALW_NO_TWO_LINE =
  'No, ILS/external providers to assist\nMember with completing ALW Application';
const CHANGE_YES_TWO_LINE =
  'Yes, ILS must provide clinical reassessment\nnoting changes in condition';
const LONG_OPTION_DROPDOWNS = new Set(['Dropdown5', 'Dropdown19', 'Dropdown16']);
const CHANGE_NO_TWO_LINE =
  'No, KP will reauthorize member at\ncurrent tier level';

function wrapAddressToTwoLines(value: string): string {
  const display = clean(value);
  if (!display) return '';
  const commaIdx = display.indexOf(',');
  if (commaIdx > 8 && commaIdx < display.length - 3) {
    return `${display.slice(0, commaIdx + 1).trim()}\n${clean(display.slice(commaIdx + 1))}`;
  }
  const words = display.split(/\s+/).filter(Boolean);
  if (words.length < 4) return display;
  const mid = Math.ceil(words.length / 2);
  return `${words.slice(0, mid).join(' ')}\n${words.slice(mid).join(' ')}`;
}

export async function GET(req: NextRequest) {
  const apiAuth = await requireStaffOrSocialWorkerApiAuth(req);
  if (!apiAuth.ok) {
    return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
  }
  const download = clean(req.nextUrl.searchParams.get('download')) === '1';
  const downloadVerified = clean(req.nextUrl.searchParams.get('verified')) === '1';
  const downloadLogId = clean(req.nextUrl.searchParams.get('downloadLogId'));
  if (download && !downloadVerified) {
    return new NextResponse('Verification is required before downloading this form.', { status: 400 });
  }
  const templateResult = await loadTemplatePdfBuffer(req);
  if (!templateResult.ok) {
    return new NextResponse(templateResult.error, { status: 500 });
  }

  try {
    const params = req.nextUrl.searchParams;
    const memberNameForFileName = clean(params.get('memberName'));
    const memberNameValue = memberNameForFileName;
    const pdfDoc = await PDFDocument.load(templateResult.buffer);
    const form = pdfDoc.getForm();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const formAny = form as any;
    const getFieldMaybe = (name: string): unknown => {
      if (!name) return null;
      try {
        if (typeof formAny.getFieldMaybe === 'function') return formAny.getFieldMaybe(name);
        return form.getField(name);
      } catch {
        return null;
      }
    };

    const setFieldValue = (name: string, value: string) => {
      // Kaiser must select KP determination / expense dropdowns on the downloaded PDF.
      if (KP_ONLY_DROPDOWN_NAMES.has(name)) return;
      const trimmed = clean(value);
      if (!trimmed) return;
      try {
        const field = getFieldMaybe(name);
        if (!field) return;
        if (isTextFieldLike(field)) {
          field.setText(trimmed);
          return;
        }
        if (isCheckFieldLike(field)) {
          const lowered = trimmed.toLowerCase();
          const truthy = ['yes', 'true', '1', 'checked', 'y', 'on'].includes(lowered);
          const falsy = ['no', 'false', '0', 'unchecked', 'n', 'off'].includes(lowered);
          // Ignore non-boolean values (e.g. "$900") so amount fills never uncheck boxes.
          if (truthy) field.check();
          else if (falsy) field.uncheck();
          return;
        }
        if (isRadioFieldLike(field)) {
          const options = field.getOptions();
          if (!Array.isArray(options) || options.length === 0) return;
          const normalized = trimmed.toLowerCase();
          const preferred =
            options.find((option) => String(option || '').toLowerCase() === normalized) ||
            options.find((option) => String(option || '').toLowerCase().includes(normalized)) ||
            options[0];
          field.select(preferred);
          return;
        }
        if (isDropdownFieldLike(field)) {
          if ((KAISER_COVER_COUNTY_DROPDOWN_NAMES as readonly string[]).includes(name)) {
            ensureKaiserCountyDropdownOptions(field);
          }
          const options = field.getOptions();
          if (!Array.isArray(options) || options.length === 0) return;
          const countyHit = findCountyDropdownOption(options, trimmed);
          if (countyHit) {
            field.select(countyHit);
            return;
          }
          // Caspio ALW_Counties value not in the PDF list: add it so the placeholder never shows.
          if (
            (KAISER_COVER_COUNTY_DROPDOWN_NAMES as readonly string[]).includes(name) &&
            typeof field.setOptions === 'function'
          ) {
            const extra = normalizeCountyForDropdown(trimmed);
            if (extra && !isPlaceholderDropdownOption(extra)) {
              field.setOptions([...options, extra]);
              field.select(extra);
              return;
            }
          }
          const normalized = trimmed.toLowerCase();
          const normalizedNoCounty = normalized.replace(/\s+county$/i, '').trim();
          const preferred =
            options.find((option) => String(option || '').toLowerCase() === normalized) ||
            options.find(
              (option) =>
                String(option || '')
                  .toLowerCase()
                  .replace(/\s+county$/i, '')
                  .trim() === normalizedNoCounty
            ) ||
            options.find((option) => String(option || '').toLowerCase().includes(normalized)) ||
            options.find((option) => normalized.includes(String(option || '').toLowerCase())) ||
            options.find((option) =>
              String(option || '')
                .toLowerCase()
                .replace(/\s+county$/i, '')
                .trim()
                .includes(normalizedNoCounty)
            ) ||
            null;
          if (preferred) field.select(preferred);
        }
      } catch {
        // ignore single-field fill errors so one bad value does not fail entire PDF
      }
    };

    const forceCheckField = (name: string) => {
      try {
        const field = getFieldMaybe(name);
        if (field && isCheckFieldLike(field)) field.check();
      } catch {
        // ignore
      }
    };

    const setTextFieldOnly = (name: string, value: string) => {
      const trimmed = clean(value);
      if (!trimmed) return;
      try {
        const field = getFieldMaybe(name);
        if (!field || !isTextFieldLike(field)) return;
        field.setText(trimmed);
      } catch {
        // ignore
      }
    };

    const setFirstMatchingCheckField = (nameTokens: string[], checked: boolean) => {
      const tokens = nameTokens.map((token) => token.toLowerCase());
      for (const candidateField of form.getFields()) {
        const fieldName = String(candidateField.getName() || '').toLowerCase();
        if (!tokens.every((token) => fieldName.includes(token))) continue;
        if (!isCheckFieldLike(candidateField)) continue;
        if (checked) candidateField.check();
        else candidateField.uncheck();
        return true;
      }
      return false;
    };

    const setDropdownByPredicate = (fieldName: string, predicate: (normalizedOption: string) => boolean) => {
      const field = getFieldMaybe(fieldName);
      if (!field || !isDropdownFieldLike(field)) return false;
      const options = field.getOptions();
      if (!Array.isArray(options) || options.length === 0) return false;
      const matched = options.find((option) => {
        const normalized = normalizeOptionText(String(option || ''));
        if (!normalized || normalized.includes('select from drop down') || normalized.startsWith('select ')) {
          return false;
        }
        return predicate(normalized);
      });
      if (!matched) return false;
      field.select(matched);
      return true;
    };

    const setFirstMatchingDropdownByTokens = (
      nameTokens: string[],
      predicate: (normalizedOption: string) => boolean
    ) => {
      const tokens = nameTokens.map((token) => token.toLowerCase());
      for (const candidateField of form.getFields()) {
        const fieldName = String(candidateField.getName() || '');
        if (KP_ONLY_DROPDOWN_NAMES.has(fieldName)) continue;
        const fieldNameLower = fieldName.toLowerCase();
        if (!tokens.every((token) => fieldNameLower.includes(token))) continue;
        if (!isDropdownFieldLike(candidateField)) continue;
        const options = candidateField.getOptions();
        if (!Array.isArray(options) || options.length === 0) continue;
        const matched = options.find((option) => predicate(normalizeOptionText(String(option || ''))));
        if (!matched) continue;
        candidateField.select(matched);
        return true;
      }
      return false;
    };

    const setFirstDropdownByOptionMatch = (predicate: (normalizedOption: string) => boolean) => {
      for (const candidateField of form.getFields()) {
        const fieldName = String(candidateField.getName() || '');
        if (KP_ONLY_DROPDOWN_NAMES.has(fieldName)) continue;
        if (!isDropdownFieldLike(candidateField)) continue;
        const options = candidateField.getOptions();
        if (!Array.isArray(options) || options.length === 0) continue;
        const matched = options.find((option) => predicate(normalizeOptionText(String(option || ''))));
        if (!matched) continue;
        candidateField.select(matched);
        return true;
      }
      return false;
    };

    const applyTwoLineFieldAppearance = (
      fieldName: string,
      displayText: string,
      options?: { arrowPad?: number }
    ) => {
      const field = getFieldMaybe(fieldName) as {
        updateAppearances?: (
          appearanceFont: typeof font,
          provider: (dropdown: unknown, widget: any, appearanceFont: typeof font) => unknown
        ) => void;
      } | null;
      if (!field || typeof field.updateAppearances !== 'function') return;
      try {
        field.updateAppearances(font, (_dropdown, widget, appearanceFont) => {
          const rectangle = widget.getRectangle();
          const characteristics = widget.getAppearanceCharacteristics?.();
          const borderStyle = widget.getBorderStyle?.();
          const borderWidth = borderStyle?.getWidth?.() ?? 0;
          const rotation = reduceRotation(characteristics?.getRotation?.());
          const { width, height } = adjustDimsForRotation(rectangle, rotation);
          const rotate = rotateInPlace({ ...rectangle, rotation });
          const padding = 0.4;
          const arrowPad = options?.arrowPad ?? 0;
          const bounds = {
            x: borderWidth + padding,
            y: borderWidth + padding,
            width: Math.max(8, width - (borderWidth + padding) * 2 - arrowPad),
            height: Math.max(8, height - (borderWidth + padding) * 2),
          };
          const lines = displayText
            .split('\n')
            .map((line) => clean(line))
            .filter(Boolean)
            .slice(0, 2);
          const fontSize = FORM_VALUE_FONT_SIZE;
          const lineGap = 0.6;
          const lineHeight = appearanceFont.heightAtSize(fontSize, { descender: false });
          const contentHeight = lines.length * lineHeight + Math.max(0, lines.length - 1) * lineGap;
          const firstBaseline =
            bounds.y + bounds.height - Math.max(0, (bounds.height - contentHeight) / 2) - lineHeight;
          const textLines = lines.map((line, idx) => ({
            encoded: appearanceFont.encodeText(line),
            x: bounds.x,
            y: firstBaseline - idx * (lineHeight + lineGap),
          }));
          return [
            ...rotate,
            ...drawTextField({
              x: borderWidth / 2,
              y: borderWidth / 2,
              width: width - borderWidth,
              height: height - borderWidth,
              borderWidth,
              color: rgb(1, 1, 1),
              borderColor: undefined,
              textLines,
              textColor: rgb(0, 0, 0),
              font: appearanceFont.name,
              fontSize,
              padding,
            }),
          ];
        });
      } catch {
        // Keep generating if one widget cannot use a custom appearance.
      }
    };

    // Direct pass-through: if query key matches a PDF field name, fill it.
    // Never allow query params to set vetted/SCA fields — those are always Yes below.
    const vettedDropdownNames = new Set<string>(KAISER_COVER_VETTED_DROPDOWN_NAMES);
    params.forEach((rawValue, rawKey) => {
      const key = clean(rawKey);
      if (!key || key === 'download' || key === 'returnTo') return;
      if (vettedDropdownNames.has(key)) return;
      if (key === 'Facility_Vetted_Contracted') return;
      setFieldValue(key, rawValue);
    });

    // Do not run broad alias filling here because it can populate
    // authorization and reauthorization sections at the same time.
    // Section-specific mapping below is intentionally isolated by selected type.

    const coverPageType = clean(params.get('ispCoverPageType')).toLowerCase();
    if (coverPageType === 'authorization' || coverPageType === 'reauthorization') {
      const selectingReauth = coverPageType === 'reauthorization';
      // Best-effort: these names may vary by ISP template revision.
      setFirstMatchingCheckField(['authorization', 'cover'], !selectingReauth);
      setFirstMatchingCheckField(['reauthorization', 'cover'], selectingReauth);
      setFirstMatchingCheckField(['authorization', 'section'], !selectingReauth);
      setFirstMatchingCheckField(['reauthorization', 'section'], selectingReauth);
    }

    // Explicit mapping to the known Kaiser cover sheet fields (auth + reauth pages).
    const memberName = memberNameValue;
    const memberMrn = clean(params.get('memberMrn'));
    const memberDob = asDisplayDate(clean(params.get('memberDob')));
    const memberPhone = normalizePhone(clean(params.get('memberPhone')));
    const regionNcalScal = toNcalscal(clean(params.get('Kaiser_North_or_South')));
    const livingSituationRaw = clean(params.get('Describe_Member_Living_Situation'));
    const assessmentDate = asDisplayDate(clean(params.get('ISP_Assessment_Date')));
    const rnReviewer = clean(params.get('ISP_RN'));
    const assessmentDoneByRn = ['1', 'true', 'yes'].includes(
      clean(params.get('Assessment_Admin_Is_RN')).toLowerCase()
    );
    const assessmentAdminRaw =
      clean(params.get('Assessment_Admin_Name')) || clean(params.get('ISP_Social_Worker'));
    const assessmentAdmin = assessmentDoneByRn
      ? ensureRnTitle(assessmentAdminRaw)
      : ensureMswTitle(assessmentAdminRaw);
    let atAlw = toYesNo(clean(params.get('At_ALW_Facility')));
    const alwSubmitted = normalizeSubmittedOption(clean(params.get('Did_Submit_ALW_Application')));
    const alwWaitlist = toYesNo(clean(params.get('On_ALW_Waitlist')));
    const changeOfCondition = clean(params.get('Change_of_Condition'));
    const changeOfConditionChoice = parseChangeOfConditionChoice(changeOfCondition);
    const requestedTier = clean(params.get('Requested_Tier_Level'));
    const requestedTierTier = toTierLabel(requestedTier);
    const requestedTierNumber = (requestedTierTier.match(/(\d+)/) || [])[1] || '';
    const requestedTierLevelLabel = requestedTierNumber ? `Tier Level ${requestedTierNumber}` : '';
    const roomBoardAmount = normalizeMoneyAmount(params.get('Room_and_Board_Amount'));
    const facilityName = clean(params.get('Facility_Name'));
    const facilityAddress = clean(params.get('Facility_Address'));
    const facilityType = clean(params.get('Facility_Type')) || 'RCFE';
    const moveInDate = asDisplayDate(clean(params.get('Verified_Move_In_Date') || params.get('Move_In_Date')));
    // Initial authorization + reauthorization: always Yes (RCFE vetted / SCA contracted with ILS).
    const facilityVettedContracted = 'Yes';
    // In ALW County: Caspio In_ALW_County first; if blank, derive from Caspio ALW_Counties
    // (a county = Yes, "Member Does Not Live in ALW County" = No) so the dropdown never stays on the placeholder.
    const inAlwCountyRaw = clean(params.get('In_ALW_County'));
    const alwCountiesRaw = clean(
      params.get('ALW_Counties') || params.get('ALW_County') || params.get('memberCounty')
    );
    let inAlwCounty = toYesNo(inAlwCountyRaw);
    if (inAlwCounty && !['Yes', 'No'].includes(inAlwCounty)) {
      const lowered = inAlwCounty.toLowerCase();
      if (lowered.startsWith('yes')) inAlwCounty = 'Yes';
      else if (lowered.startsWith('no')) inAlwCounty = 'No';
      else inAlwCounty = '';
    }
    if (!inAlwCounty && alwCountiesRaw) {
      inAlwCounty = deriveInAlwCountyFromAlwCounties(alwCountiesRaw);
    }
    if (!alwSubmitted) {
      return new NextResponse(
        'Did Submit ALW Application is required before generating the Kaiser cover sheet PDF.',
        { status: 400 }
      );
    }
    const isAlwSubmittedYes = normalizeOptionText(alwSubmitted) === 'yes';

    const isAuthorization = coverPageType === 'authorization';
    const isReauthorization = coverPageType === 'reauthorization';
    // County dropdown = Caspio ALW_Counties only (initial + reauth). Never derive from RCFE city/ZIP.
    const memberCounty = normalizeCountyForDropdown(
      clean(params.get('ALW_Counties')) ||
        clean(params.get('ALW_County')) ||
        clean(params.get('memberCounty'))
    );
    if (memberCounty) {
      console.log('[kaiser-isp-cover-sheet/template] ALW county for PDF', {
        memberCounty,
        coverPageType,
        mappedOption: findCountyDropdownOption([...KAISER_COVER_COUNTY_OPTIONS], memberCounty),
      });
    } else {
      console.warn('[kaiser-isp-cover-sheet/template] ALW_Counties missing from request params');
    }
    // Reauth members are already in RCFE; blank At_ALW_Facility → No (ALW ≠ RCFE).
    if (isReauthorization && !atAlw) atAlw = 'No';
    // Reassessment/reauthorization members are already in RCFE.
    const livingSituation = isReauthorization ? 'RCFE' : livingSituationRaw;
    if (isReauthorization && !moveInDate) {
      return new NextResponse(
        'Date Member Moved Into Facility is required for reauthorization cover sheets.',
        { status: 400 }
      );
    }
    if (isReauthorization && !changeOfConditionChoice) {
      return new NextResponse(
        'Change in condition selection is required for reauthorization cover sheets.',
        { status: 400 }
      );
    }
    const currentTierLabel = toTierLabel(
      clean(params.get('Tiered_Level_of_Care')) || clean(params.get('Current_Tier_Level'))
    );
    const currentTierNumber = (currentTierLabel.match(/(\d+)/) || [])[1] || '';
    if (
      isReauthorization &&
      currentTierNumber &&
      requestedTierNumber &&
      currentTierNumber !== requestedTierNumber &&
      changeOfConditionChoice !== 'yes'
    ) {
      return new NextResponse(
        `Requested tier (${requestedTierTier}) does not match current Caspio tier (${currentTierLabel}). Select "Yes, ILS must provide clinical reassessment noting changes in condition" before generating.`,
        { status: 400 }
      );
    }

    if (isAuthorization) {
      // Authorization page fields only.
      setFieldValue('Name First MI Last', memberName);
      setFieldValue('MRN', memberMrn);
      setFieldValue('DOB (MM/DD/YYYY)_af_date', memberDob);
      setFieldValue('Cell Phone Number', memberPhone);
      setFieldValue('Describe Members current living situation eg at home with caregiver in a nursing facility etc', livingSituation);
      setFieldValue('Name Type of Professional Licensure of person who administered assessment First Last Name and Title', assessmentAdmin);
      setFieldValue('RN who reviewed the assessment First Last Name', rnReviewer);
      setFieldValue('Assessment Date (MM/DD/YYY)', assessmentDate);
      // Initial-auth amount field only — do not touch reauth Text3.
      setTextFieldOnly(KAISER_COVER_AUTH_ROOM_BOARD_FIELD, roomBoardAmount);
      // Max Tier Expenses blank until Kaiser selects KP Tier Level (Dropdown15).
      // Total Costs starts as member room & board; KP tier adds later in Acrobat.
      // ILS requested tier must NOT prefill Max Expenses — Kaiser may authorize a different tier.
      try {
        const maxField = getFieldMaybe(KAISER_COVER_AUTH_MAX_EXPENSE_FIELD);
        if (maxField && isTextFieldLike(maxField)) maxField.setText('');
        const totalField = getFieldMaybe(KAISER_COVER_AUTH_TOTAL_FIELD);
        if (totalField && isTextFieldLike(totalField)) {
          totalField.setText(computeCoverSheetTotalCosts({ roomBoardAmount }).totalLabel);
        }
      } catch {
        // ignore
      }
      setFieldValue('Dropdown3', regionNcalScal);
      setFieldValue('County', memberCounty);
      setFieldValue('Dropdown4', atAlw);
      const authAlwSelected = setDropdownByPredicate(
        'Dropdown5',
        (opt) => (isAlwSubmittedYes ? opt === 'yes' : opt.includes('external providers') && opt.includes('completing alw application'))
      );
      if (!authAlwSelected) {
        return new NextResponse(
          'Could not map "Has the Member submitted an ALW application?" to a valid authorization dropdown option.',
          { status: 400 }
        );
      }
      setFieldValue('Dropdown6', alwWaitlist);
      setFieldValue('Facility Name', facilityName);
      setFieldValue('Facility Address', facilityAddress);
      setFieldValue('Facility Type', facilityType);
      setFieldValue('Text30', moveInDate);
      // 07/2026 auth: Dropdown8 = vetted/SCA (always Yes); Dropdown9 = In ALW County.
      setDropdownByPredicate('Dropdown8', (opt) => opt === 'yes');
      setFieldValue('Dropdown8', facilityVettedContracted);
      setFieldValue('Dropdown9', inAlwCounty);
      // Initial authorization ILS requested-tier dropdown only (Dropdown10).
      // KP determination (Dropdown25 / Dropdown15) stays blank for Kaiser to select on the PDF.
      setFieldValue('Dropdown10', requestedTierTier);
      if (requestedTierTier) {
        const tierOption = normalizeOptionText(requestedTierTier);
        const tierLevelOption = normalizeOptionText(requestedTierLevelLabel);
        const isTierMatchAuth = (opt: string) =>
          opt === tierOption ||
          opt.includes(tierOption) ||
          opt === tierLevelOption ||
          (Boolean(requestedTierNumber) && (opt.endsWith(` ${requestedTierNumber}`) || opt === requestedTierNumber));
        setDropdownByPredicate('Dropdown10', isTierMatchAuth);
      }
      for (const kpName of KP_ONLY_DROPDOWN_NAMES) {
        const kpField = getFieldMaybe(kpName);
        if (kpField && isDropdownFieldLike(kpField)) resetKaiserOnlyDropdown(kpField);
      }
      // Always check ALW Assessment for authorization section.
      setFieldValue('Check Box28', 'Yes');
      // Always check member financial responsibility checklist for initial authorization
      // (Check Box14 on the 07/2026 template, Check Box12 on the prior one).
      forceCheckField('Check Box14');
      forceCheckField('Check Box12');
      // Explicitly uncheck reauthorization R&B checklist (leave reauth amount Text22/Text3 blank).
      setFieldValue('Check Box32', 'No');
      setFieldValue('Check Box27', 'No');
      setFieldValue('Check Box5', 'No');
    } else if (isReauthorization) {
      // Reauthorization page fields only.
      setFieldValue('Name', memberName);
      setFieldValue('MRN_2', memberMrn);
      setFieldValue('DOB MMDDYYY', memberDob);
      setFieldValue('Cell Phone Number_2', memberPhone);
      setFieldValue('Describe Members current living situation eg at home with caregiver in a nursing facility etc_2', livingSituation);
      setFieldValue('Assessment Date', assessmentDate);
      setFieldValue('First Last Name and Title', assessmentAdmin);
      setFieldValue('RN who reviewed the assessment', rnReviewer);
      setFieldValue('Dropdown31', regionNcalScal);
      setFieldValue('Dropdown17', memberCounty);
      setFieldValue('Dropdown18', atAlw);
      const reauthAlwSelected = setDropdownByPredicate(
        'Dropdown19',
        (opt) => (isAlwSubmittedYes ? opt === 'yes' : opt.includes('external providers') && opt.includes('completing alw application'))
      );
      if (!reauthAlwSelected) {
        return new NextResponse(
          'Could not map "Has the Member submitted an ALW application?" to a valid reauthorization dropdown option.',
          { status: 400 }
        );
      }
      setFieldValue('Dropdown20', alwWaitlist);
      setFieldValue('Facility Name_2', facilityName);
      setFieldValue('Street City Zip', facilityAddress);
      setFieldValue('Facility Type_2', facilityType);
      setFieldValue('eg RCFE ARF etcDate Member Moved Into Facility', moveInDate);
      // Keep a broad set of aliases to match varying PDF template field labels.
      setFieldValue('Change_of_Condition', changeOfCondition);
      setFieldValue('Change of Condition', changeOfCondition);
      setFieldValue('Has Member Had Change in Condition', changeOfCondition);
      setFieldValue('Has Member had change in condition', changeOfCondition);
      setFieldValue('Has member had change in condition', changeOfCondition);
      setFieldValue(
        'Has member had a change in condition since last ongoing care referral?',
        changeOfCondition
      );
      setFieldValue(
        'Has Member Had A Change In Condition Since Last Ongoing Care Referral?',
        changeOfCondition
      );
      setFieldValue(
        'Has member had a change in condition since last ongoing care referral',
        changeOfCondition
      );
      setFirstMatchingDropdownByTokens(
        ['change', 'condition', 'ongoing', 'referral'],
        (opt) => {
          if (changeOfConditionChoice === 'yes') {
            return (
              opt === 'yes' ||
              opt.includes('clinical reassessment') ||
              opt.includes('changes in condition')
            );
          }
          if (changeOfConditionChoice === 'no') {
            return (
              opt === 'no' ||
              opt.startsWith('no ') ||
              opt.includes('kp will reauthorize at current tier level') ||
              opt.includes('reauthorize at current tier level')
            );
          }
          return false;
        }
      );
      // Fallback: find the correct dropdown by its unique long option text,
      // independent of field name (template revisions often rename fields).
      setFirstDropdownByOptionMatch((opt) => {
        if (changeOfConditionChoice === 'yes') {
          return (
            opt.includes('clinical reassessment') &&
            opt.includes('changes in condition')
          );
        }
        if (changeOfConditionChoice === 'no') {
          return opt.startsWith('no kp will reauthorize') || opt.includes('reauthorize at current tier level');
        }
        return false;
      });
      setDropdownByPredicate('Dropdown16', (opt) =>
        changeOfConditionChoice === 'yes' ? opt.startsWith('yes') : opt.startsWith('no')
      );
      // 07/2026 reauth: Dropdown34 = vetted/SCA (always Yes); Dropdown21 = In ALW County.
      setDropdownByPredicate('Dropdown34', (opt) => opt === 'yes');
      setFieldValue('Dropdown34', facilityVettedContracted);
      setFieldValue('Dropdown21', inAlwCounty);
      // Reauth R&B amount lives in Text22 (07/2026 template) / Text3 (prior) only. Do not fill the
      // initial-authorization "Members Financial Responsibility of Room and Board" amount field.
      setTextFieldOnly(KAISER_COVER_REAUTH_ROOM_BOARD_FIELD, roomBoardAmount);
      setTextFieldOnly('Text3', roomBoardAmount);
      // Max Tier Expenses blank until Kaiser selects KP Tier Level (Dropdown25).
      // Total Costs starts as member room & board; KP tier adds later in Acrobat.
      try {
        const maxField = getFieldMaybe(KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD);
        if (maxField && isTextFieldLike(maxField)) maxField.setText('');
        const totalField = getFieldMaybe(KAISER_COVER_REAUTH_TOTAL_FIELD);
        if (totalField && isTextFieldLike(totalField)) {
          totalField.setText(computeCoverSheetTotalCosts({ roomBoardAmount }).totalLabel);
        }
      } catch {
        // ignore
      }
      // Reauthorization: only fill the ILS preliminary tier (Dropdown35 / prior Dropdown7),
      // never KP determination dropdowns (Dropdown15 / Dropdown25).
      setFieldValue('Dropdown35', requestedTierTier);
      setFieldValue('Dropdown7', requestedTierLevelLabel);
      if (requestedTierTier) {
        const tierOption = normalizeOptionText(requestedTierTier);
        const tierLevelOption = normalizeOptionText(requestedTierLevelLabel);
        const isTierMatchReauth = (opt: string) =>
          opt === tierLevelOption ||
          opt.includes(tierLevelOption) ||
          opt === tierOption ||
          (Boolean(requestedTierNumber) && (opt.endsWith(` ${requestedTierNumber}`) || opt === requestedTierNumber));
        setDropdownByPredicate('Dropdown35', isTierMatchReauth);
        setDropdownByPredicate('Dropdown7', isTierMatchReauth);
      }
      for (const kpName of KP_ONLY_DROPDOWN_NAMES) {
        const kpField = getFieldMaybe(kpName);
        if (kpField && isDropdownFieldLike(kpField)) resetKaiserOnlyDropdown(kpField);
      }
      // Always check ALW Assessment for reauthorization section.
      setFieldValue('Check Box32', 'Yes');
      // Always check member financial responsibility checklist for ongoing / reauthorization only.
      forceCheckField('Check Box27');
      forceCheckField('Check Box5');
      // Explicitly uncheck initial-authorization R&B checklist (leave initial amount field blank).
      setFieldValue('Check Box28', 'No');
      setFieldValue('Check Box14', 'No');
      setFieldValue('Check Box12', 'No');
    }

    // Fixed 9pt on field + widget DA (widget DA wins; several template fields have none and would
    // auto-size huge). Long-option dropdowns keep auto size so a viewer can shrink the text when ILS
    // re-selects a long option; their initial appearance is drawn below.
    // KP-only dropdowns stay unlocked and blank so Kaiser can still use the combo box after download.
    const fixedDa = PDFString.of(`/Helv ${FORM_VALUE_FONT_SIZE} Tf 0 g`);
    for (const field of form.getFields()) {
      try {
        const fieldName = String(field.getName() || '');
        field.disableReadOnly();
        if (KP_ONLY_DROPDOWN_NAMES.has(fieldName) && isDropdownFieldLike(field)) {
          resetKaiserOnlyDropdown(field);
          continue;
        }
        if (isCheckFieldLike(field) || LONG_OPTION_DROPDOWNS.has(fieldName)) continue;
        field.acroField.dict.set(PDFName.of('DA'), fixedDa);
        for (const widget of field.acroField.getWidgets()) widget.dict.set(PDFName.of('DA'), fixedDa);
      } catch {
        // Keep generating even if one widget cannot be unlocked or resized.
      }
    }

    form.updateFieldAppearances(font);

    // Acrobat scripts: KP Tier dropdown → Max Tier Expenses + Total Costs.
    // Use Calculate on expense/total fields (reliable on recalc) plus Keystroke/Blur/Validate on the dropdown.
    // Bake room & board into scripts so Auto calculated never falls back to $0.00 when getField fails.
    try {
      const bakedRoomBoard = roomBoardAmount || '';
      pdfDoc.addJavaScript('KaiserTierRates', buildKaiserTierCalcAcrobatScript({ bakedRoomBoard }));

      const authTierChange = buildKaiserTierDropdownChangeScript({
        tierField: KAISER_COVER_AUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_AUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_AUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_AUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });
      const reauthTierChange = buildKaiserTierDropdownChangeScript({
        tierField: KAISER_COVER_REAUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_REAUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_REAUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });

      const authKp = getFieldMaybe(KAISER_COVER_AUTH_KP_TIER_FIELD) as AcroFieldWithDict | null;
      const reauthKp = getFieldMaybe(KAISER_COVER_REAUTH_KP_TIER_FIELD) as AcroFieldWithDict | null;
      const authMax = getFieldMaybe(KAISER_COVER_AUTH_MAX_EXPENSE_FIELD) as AcroFieldWithDict | null;
      const authTotal = getFieldMaybe(KAISER_COVER_AUTH_TOTAL_FIELD) as AcroFieldWithDict | null;
      const reauthMax = getFieldMaybe(KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD) as AcroFieldWithDict | null;
      const reauthTotal = getFieldMaybe(KAISER_COVER_REAUTH_TOTAL_FIELD) as AcroFieldWithDict | null;

      const authApply = buildKaiserTierApplyInlineScript({
        tierField: KAISER_COVER_AUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_AUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_AUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_AUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });
      const reauthApply = buildKaiserTierApplyInlineScript({
        tierField: KAISER_COVER_REAUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_REAUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_REAUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });

      const authRoomBoard = getFieldMaybe(KAISER_COVER_AUTH_ROOM_BOARD_FIELD) as AcroFieldWithDict | null;
      const reauthRoomBoard = getFieldMaybe(KAISER_COVER_REAUTH_ROOM_BOARD_FIELD) as AcroFieldWithDict | null;

      // K=Keystroke, F=Format, V=Validate, U=MouseUp, Bl=Blur — cover Acrobat combo-box
      // commit paths so Max Tier Expenses / Total fill as soon as KP picks a tier (no
      // need to click into Max Tier Expenses to force a recalculation).
      const authTierFormat = buildKaiserTierFormatScript({
        tierField: KAISER_COVER_AUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_AUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_AUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_AUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });
      const reauthTierFormat = buildKaiserTierFormatScript({
        tierField: KAISER_COVER_REAUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_REAUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_REAUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });
      const authTierValidate = buildKaiserTierValidateScript({
        tierField: KAISER_COVER_AUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_AUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_AUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_AUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });
      const reauthTierValidate = buildKaiserTierValidateScript({
        tierField: KAISER_COVER_REAUTH_KP_TIER_FIELD,
        maxField: KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD,
        roomBoardField: KAISER_COVER_REAUTH_ROOM_BOARD_FIELD,
        totalField: KAISER_COVER_REAUTH_TOTAL_FIELD,
        bakedRoomBoard,
      });

      attachFieldAdditionalActions(pdfDoc, authKp, {
        K: authTierChange,
        F: authTierFormat,
        V: authTierValidate,
        U: authApply,
        Bl: authApply,
      });
      attachFieldAdditionalActions(pdfDoc, reauthKp, {
        K: reauthTierChange,
        F: reauthTierFormat,
        V: reauthTierValidate,
        U: reauthApply,
        Bl: reauthApply,
      });
      // Refresh Total Costs when member room & board amount is edited.
      attachFieldAdditionalActions(pdfDoc, authRoomBoard, { Bl: authApply, V: authApply });
      attachFieldAdditionalActions(pdfDoc, reauthRoomBoard, { Bl: reauthApply, V: reauthApply });

      // Calculate only from KP-approved tier — never ILS requested tier.
      // Total = member financial responsibility + KP tier (tier may be $0 until selected).
      attachFieldAdditionalActions(pdfDoc, authMax, {
        C: buildKaiserMaxExpenseCalculateScript(KAISER_COVER_AUTH_KP_TIER_FIELD, { bakedRoomBoard }),
      });
      attachFieldAdditionalActions(pdfDoc, authTotal, {
        C: buildKaiserTotalCostsCalculateScript({
          tierField: KAISER_COVER_AUTH_KP_TIER_FIELD,
          maxField: KAISER_COVER_AUTH_MAX_EXPENSE_FIELD,
          roomBoardField: KAISER_COVER_AUTH_ROOM_BOARD_FIELD,
          bakedRoomBoard,
        }),
      });
      attachFieldAdditionalActions(pdfDoc, reauthMax, {
        C: buildKaiserMaxExpenseCalculateScript(KAISER_COVER_REAUTH_KP_TIER_FIELD, { bakedRoomBoard }),
      });
      attachFieldAdditionalActions(pdfDoc, reauthTotal, {
        C: buildKaiserTotalCostsCalculateScript({
          tierField: KAISER_COVER_REAUTH_KP_TIER_FIELD,
          maxField: KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD,
          roomBoardField: KAISER_COVER_REAUTH_ROOM_BOARD_FIELD,
          bakedRoomBoard,
        }),
      });

      // Calculation order: Max expense fields first, then totals.
      try {
        const acroForm = pdfDoc.catalog.lookup(PDFName.of('AcroForm')) as
          | { set?: (key: unknown, value: unknown) => void }
          | undefined;
        const calcFields = [authMax, authTotal, reauthMax, reauthTotal]
          .map((f) => (f as { ref?: unknown } | null)?.ref)
          .filter((ref): ref is NonNullable<typeof ref> => Boolean(ref));
        if (acroForm && typeof acroForm.set === 'function' && calcFields.length > 0) {
          acroForm.set(PDFName.of('CO'), pdfDoc.context.obj(calcFields as any));
        }
      } catch {
        // Optional; scripts still work without an explicit CO array in many Acrobat versions.
      }
    } catch (tierScriptError) {
      console.warn('Could not attach Kaiser tier calculation scripts:', tierScriptError);
    }

    // Re-assert after appearance rebuild: every dropdown stays editable (not flattened / not read-only).
    for (const field of form.getFields()) {
      try {
        if (!isDropdownFieldLike(field)) continue;
        if (typeof field.disableReadOnly === 'function') field.disableReadOnly();
        const name = String((field as { getName?: () => string }).getName?.() || '');
        if (KP_ONLY_DROPDOWN_NAMES.has(name)) {
          ensureKaiserKpTierDropdownInteractive(field);
          resetKaiserOnlyDropdown(field);
        }
      } catch {
        // ignore
      }
    }
    const selectedDropdownText = (name: string) => {
      const field = getFieldMaybe(name) as { getSelected?: () => string[] } | null;
      return clean(field?.getSelected?.()?.[0] || '');
    };
    const longDropdownDisplay: Record<string, string> = {
      Dropdown5: isAuthorization && !isAlwSubmittedYes ? ALW_NO_TWO_LINE : '',
      Dropdown19: isReauthorization && !isAlwSubmittedYes ? ALW_NO_TWO_LINE : '',
      Dropdown16:
        isReauthorization && changeOfConditionChoice === 'yes'
          ? CHANGE_YES_TWO_LINE
          : isReauthorization && changeOfConditionChoice === 'no'
            ? CHANGE_NO_TWO_LINE
            : '',
    };
    for (const name of LONG_OPTION_DROPDOWNS) {
      applyTwoLineFieldAppearance(name, longDropdownDisplay[name] || selectedDropdownText(name), { arrowPad: 12 });
    }
    const addressTwoLine = wrapAddressToTwoLines(facilityAddress);
    if (addressTwoLine.includes('\n')) {
      if (isAuthorization) applyTwoLineFieldAppearance('Facility Address', addressTwoLine);
      if (isReauthorization) applyTwoLineFieldAppearance('Street City Zip', addressTwoLine);
    }
    // Final pass: re-assert room & board + Total Costs AFTER dropdown/script appearance work.
    // Browser PDF viewers (Chrome) show baked appearances, not live Acrobat Calculate.
    // KP Max Expenses stay blank here — Kaiser fills them in Adobe Acrobat on the download.
    try {
      const totals = computeCoverSheetTotalCosts({ roomBoardAmount });
      if (isAuthorization) {
        setTextFieldOnly(KAISER_COVER_AUTH_ROOM_BOARD_FIELD, roomBoardAmount);
        const maxField = getFieldMaybe(KAISER_COVER_AUTH_MAX_EXPENSE_FIELD);
        if (maxField && isTextFieldLike(maxField)) maxField.setText('');
        const totalField = getFieldMaybe(KAISER_COVER_AUTH_TOTAL_FIELD);
        if (totalField && isTextFieldLike(totalField)) totalField.setText(totals.totalLabel);
      }
      if (isReauthorization) {
        setTextFieldOnly(KAISER_COVER_REAUTH_ROOM_BOARD_FIELD, roomBoardAmount);
        setTextFieldOnly('Text3', roomBoardAmount);
        const maxField = getFieldMaybe(KAISER_COVER_REAUTH_MAX_EXPENSE_FIELD);
        if (maxField && isTextFieldLike(maxField)) maxField.setText('');
        const totalField = getFieldMaybe(KAISER_COVER_REAUTH_TOTAL_FIELD);
        if (totalField && isTextFieldLike(totalField)) totalField.setText(totals.totalLabel);
      }
      // Keep vetted / ALW-county dropdowns on Yes/No (never Tier 1–5).
      for (const yesNoName of KAISER_COVER_YES_NO_DROPDOWN_NAMES) {
        const yesNoField = getFieldMaybe(yesNoName);
        if (yesNoField && isDropdownFieldLike(yesNoField)) ensureKaiserYesNoDropdownOptions(yesNoField);
      }
      // Auth + reauth: always re-assert RCFE vetted / SCA contracted = Yes AFTER option repair
      // so Chrome's baked appearance cannot keep a stale "No" from an earlier preview.
      for (const vettedName of KAISER_COVER_VETTED_DROPDOWN_NAMES) {
        setDropdownByPredicate(vettedName, (opt) => opt === 'yes');
        setFieldValue(vettedName, 'Yes');
      }
      // Re-assert county + At ALW after Yes/No option repair (repair can reset to placeholder).
      for (const countyName of KAISER_COVER_COUNTY_DROPDOWN_NAMES) {
        const countyField = getFieldMaybe(countyName);
        if (countyField && isDropdownFieldLike(countyField)) ensureKaiserCountyDropdownOptions(countyField);
      }
      if (isAuthorization) {
        if (memberCounty) setFieldValue('County', memberCounty);
        if (atAlw) setFieldValue('Dropdown4', atAlw);
        if (inAlwCounty) setFieldValue('Dropdown9', inAlwCounty);
      }
      if (isReauthorization) {
        if (memberCounty) setFieldValue('Dropdown17', memberCounty);
        if (atAlw) setFieldValue('Dropdown18', atAlw);
        if (inAlwCounty) setFieldValue('Dropdown21', inAlwCounty);
      }
      for (const kpName of KP_ONLY_DROPDOWN_NAMES) {
        const kpField = getFieldMaybe(kpName);
        if (kpField && isDropdownFieldLike(kpField)) {
          ensureKaiserKpTierDropdownInteractive(kpField);
          resetKaiserOnlyDropdown(kpField);
        }
      }
      form.updateFieldAppearances(font);
      // Bake county AFTER updateFieldAppearances so Chrome does not keep a stale placeholder stream.
      if (memberCounty) {
        const countyFieldName = isReauthorization ? 'Dropdown17' : isAuthorization ? 'County' : '';
        if (countyFieldName) {
          const countyField = getFieldMaybe(countyFieldName) as {
            getSelected?: () => string[];
          } | null;
          const selectedCounty = clean(countyField?.getSelected?.()?.[0] || '');
          const displayCounty =
            findCountyDropdownOption([...KAISER_COVER_COUNTY_OPTIONS], memberCounty) ||
            selectedCounty ||
            memberCounty;
          if (displayCounty && !isPlaceholderDropdownOption(displayCounty)) {
            applyTwoLineFieldAppearance(countyFieldName, displayCounty, { arrowPad: 12 });
          }
        }
      }
    } catch (finalTotalsError) {
      console.warn('[kaiser-isp-cover-sheet/template] final Total Costs appearance pass failed', finalTotalsError);
    }

    for (const kpName of KP_ONLY_DROPDOWN_NAMES) {
      const kpField = getFieldMaybe(kpName);
      if (kpField && isDropdownFieldLike(kpField)) {
        ensureKaiserKpTierDropdownInteractive(kpField);
        resetKaiserOnlyDropdown(kpField);
      }
    }

    try {
      const acroForm = pdfDoc.catalog.lookup(PDFName.of('AcroForm'));
      if (acroForm && typeof (acroForm as { set?: unknown }).set === 'function') {
        // Keep generated 2-line appearances instead of letting the viewer
        // redraw this combo box as a single compressed line.
        (acroForm as unknown as { set: (key: unknown, value: unknown) => void }).set(
          PDFName.of('NeedAppearances'),
          PDFBool.False
        );
      }
    } catch {
      // Keep generating even if the catalog flag cannot be set.
    }
    const pdfBytes = await pdfDoc.save({
      updateFieldAppearances: false,
      useObjectStreams: false,
    });
    const memberMrnForFileName = clean(params.get('memberMrn'));
    let filename = buildOutputFileName(memberNameForFileName, memberMrnForFileName);

    let archivedPath = '';
    let archiveWarning = '';
    if (download) {
      if (!downloadLogId) {
        return new NextResponse('Download log id is required before downloading.', { status: 400 });
      }
      try {
        const logDoc = await adminDb.collection('kaiser_isp_cover_sheet_download_logs').doc(downloadLogId).get();
        const logData = logDoc.exists ? (logDoc.data() || {}) : {};
        const loggedDownloadName = clean(logData.downloadName);
        const loggedCreatedAt = clean(logData.createdAtIso);
        if (loggedDownloadName) {
          filename = `${sanitizeFileComponent(loggedDownloadName) || 'Kaiser Cover Sheet'}.pdf`;
        } else {
          filename = buildOutputFileName(memberNameForFileName, memberMrnForFileName, loggedCreatedAt || undefined);
        }

        const memberClientId = clean(params.get('memberClientId'));
        try {
          archivedPath = await archiveDownloadedPdf({
            pdfBytes,
            memberName: memberNameForFileName,
            memberClientId,
            coverPageType,
            downloadLogId,
          });
          await adminDb.collection('kaiser_isp_cover_sheet_download_logs').doc(downloadLogId).set(
            {
              archived: true,
              archivedAt: new Date().toISOString(),
              archivedStoragePath: archivedPath,
            },
            { merge: true }
          );
        } catch (archiveError: any) {
          // Never block staff from getting the PDF — archive/log is best-effort.
          archiveWarning = String(archiveError?.message || archiveError || 'archive failed');
          console.error('Failed to archive downloaded Kaiser ISP form (continuing download):', archiveError);
          try {
            await adminDb.collection('kaiser_isp_cover_sheet_download_logs').doc(downloadLogId).set(
              {
                archived: false,
                archiveError: archiveWarning.slice(0, 500),
                archiveFailedAt: new Date().toISOString(),
              },
              { merge: true }
            );
          } catch {
            // ignore secondary log write failure
          }
        }

        if (archivedPath) {
          try {
            let downloadURL = '';
            try {
              const [signedUrl] = await getAdminBucket().file(archivedPath).getSignedUrl({
                action: 'read',
                expires: Date.now() + 1000 * 60 * 60 * 24 * 30,
              });
              downloadURL = String(signedUrl || '').trim();
            } catch {
              downloadURL = '';
            }
            await attachGeneratedFormToApplication({
              memberClientId: memberClientId || undefined,
              memberMrn: memberMrnForFileName || undefined,
              formName: 'Kaiser ISP Cover Sheet',
              fileName: filename,
              filePath: archivedPath,
              downloadURL: downloadURL || undefined,
              source: 'kaiser-isp-cover-sheet-download',
            });
            if (memberClientId) {
              try {
                const { appendCaspioClientNote } = await import('@/lib/caspio-client-notes');
                const stamp = new Date().toLocaleString('en-US', {
                  timeZone: 'America/Los_Angeles',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                });
                const staffLabel = clean(logData.staffName) || clean(logData.staffEmail) || 'Staff';
                await appendCaspioClientNote({
                  clientId2: memberClientId,
                  comments: [
                    `Kaiser ISP cover sheet (${coverPageType || 'cover'}) generated/downloaded on ${stamp}.`,
                    `Member: ${memberNameForFileName}${memberMrnForFileName ? ` (MRN ${memberMrnForFileName})` : ''}.`,
                    `Generated by: ${staffLabel}.`,
                  ].join(' '),
                  assignedStaffName: staffLabel || undefined,
                  sourceTag: 'kaiser-cover-sheet-generated',
                });
              } catch (noteError) {
                console.warn('[kaiser-isp-cover-sheet/template] failed to append Caspio member note', noteError);
              }
            }
          } catch (attachError) {
            console.warn('[kaiser-isp-cover-sheet/template] failed to attach to member files', attachError);
          }
        }
      } catch (prepError: any) {
        // Filename/log prep failed — still return the PDF so staff are not blocked.
        archiveWarning = String(prepError?.message || prepError || 'download prep failed');
        console.error('Kaiser ISP cover download prep failed (continuing download):', prepError);
      }
    }

    return new NextResponse(pdfBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'x-kaiser-isp-template-source': templateResult.source,
        ...(archivedPath ? { 'x-kaiser-isp-archive-path': archivedPath } : {}),
        ...(archiveWarning
          ? { 'x-kaiser-isp-archive-warning': archiveWarning.replace(/[^\x20-\x7E]/g, ' ').slice(0, 180) }
          : {}),
      },
    });
  } catch (error) {
    console.error('Kaiser ISP template generation failed:', error);
    return new NextResponse('Could not prepare Kaiser cover sheet PDF for output.', { status: 500 });
  }
}

