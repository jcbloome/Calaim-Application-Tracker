/**
 * Social worker ISP visit log + invoicing.
 *
 * Collections (all written server-side with the Admin SDK):
 *  - sw_isp_visits            one doc per submitted ISP visit (visit log, written by /api/alft/submit)
 *  - sw_isp_invoices          one doc per visit invoice (doc id === visit id)
 *  - sw_isp_invoice_gas_days  one doc per social worker per day, locks the single daily gas reimbursement
 *  - sw_isp_invoice_log       append-only record of every invoice event (submitted / paid / unpaid / deleted).
 *                             Never edited or deleted, so records survive invoice deletion.
 */

export const SW_ISP_VISITS_COLLECTION = 'sw_isp_visits';
export const SW_ISP_INVOICES_COLLECTION = 'sw_isp_invoices';
export const SW_ISP_GAS_DAYS_COLLECTION = 'sw_isp_invoice_gas_days';
export const SW_ISP_INVOICE_LOG_COLLECTION = 'sw_isp_invoice_log';

export type SwIspInvoiceLogEventType = 'submitted' | 'paid' | 'unpaid' | 'deleted';

/** One immutable line in the invoice record-keeping log (includes a snapshot of the invoice at that time). */
export type SwIspInvoiceLogEntry = {
  id: string;
  invoiceId: string;
  event: SwIspInvoiceLogEventType;
  atIso: string;
  byUid: string;
  byEmail: string;
  byName: string;
  /** Free text: delete reason, payment reference, etc. */
  detail: string;
  swUid: string;
  swName: string;
  swEmail: string;
  memberName: string;
  memberMrn: string;
  facilityName: string;
  /** YYYY-MM-DD */
  visitDate: string;
  visitFeeCents: number;
  extraHours: number;
  extraFeeCents: number;
  gasFeeCents: number;
  totalCents: number;
};

/** Plain object (Firestore-safe, no timestamps) for a log entry built from an invoice record/doc. */
export function buildInvoiceLogDoc(
  invoice: Record<string, unknown>,
  event: SwIspInvoiceLogEventType,
  actor: { uid?: string; email?: string; name?: string },
  detail = ''
) {
  const c = (v: unknown) => String(v ?? '').trim();
  const n = (v: unknown) => Number(v) || 0;
  return {
    invoiceId: c(invoice.id) || c(invoice.visitId),
    event,
    atIso: new Date().toISOString(),
    byUid: c(actor.uid),
    byEmail: c(actor.email),
    byName: c(actor.name),
    detail: c(detail).slice(0, 500),
    swUid: c(invoice.swUid),
    swName: c(invoice.swName),
    swEmail: c(invoice.swEmail),
    memberName: c(invoice.memberName),
    memberMrn: c(invoice.memberMrn),
    facilityName: c(invoice.facilityName),
    visitDate: c(invoice.visitDate),
    visitFeeCents: n(invoice.visitFeeCents),
    extraHours: n(invoice.extraHours),
    extraFeeCents: n(invoice.extraFeeCents),
    gasFeeCents: n(invoice.gasFeeCents),
    totalCents: n(invoice.totalCents),
  };
}

export function mapInvoiceLogDoc(id: string, data: Record<string, unknown>): SwIspInvoiceLogEntry {
  const c = (v: unknown) => String(v ?? '').trim();
  const n = (v: unknown) => Number(v) || 0;
  const ev = c(data.event);
  return {
    id,
    invoiceId: c(data.invoiceId),
    event: ev === 'paid' || ev === 'unpaid' || ev === 'deleted' ? ev : 'submitted',
    atIso: c(data.atIso),
    byUid: c(data.byUid),
    byEmail: c(data.byEmail),
    byName: c(data.byName),
    detail: c(data.detail),
    swUid: c(data.swUid),
    swName: c(data.swName),
    swEmail: c(data.swEmail),
    memberName: c(data.memberName),
    memberMrn: c(data.memberMrn),
    facilityName: c(data.facilityName),
    visitDate: c(data.visitDate),
    visitFeeCents: n(data.visitFeeCents),
    extraHours: n(data.extraHours),
    extraFeeCents: n(data.extraFeeCents),
    gasFeeCents: n(data.gasFeeCents),
    totalCents: n(data.totalCents),
  };
}

/** YYYY-MM-DD → YYYY-MM (the month of the visit). */
export function monthKeyFromIsoDate(isoDate: string): string {
  const m = String(isoDate ?? '').trim().match(/^(\d{4})-(\d{2})-\d{2}$/);
  return m ? `${m[1]}-${m[2]}` : '';
}

/** YYYY-MM → "December 2026". */
export function formatMonthKey(key: string): string {
  const m = String(key ?? '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return key || 'Unknown month';
  return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** YYYY-MM → first day of the next month, e.g. "Jan 1, 2027" (invoices are paid at the start of the next month). */
export function nextMonthPayDateLabel(key: string): string {
  const m = String(key ?? '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '—';
  return new Date(Number(m[1]), Number(m[2]), 1).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Pay rates (cents). $35/hour → $70 per 2-hour ISP visit, $20 gas once per social worker per day. */
export const SW_ISP_VISIT_HOURS = 2;
export const SW_ISP_HOURLY_RATE_CENTS = 3500;
export const SW_ISP_VISIT_FEE_CENTS = SW_ISP_HOURLY_RATE_CENTS * SW_ISP_VISIT_HOURS;
export const SW_ISP_GAS_FEE_CENTS = 2000;

/** Extra visit time (only when approved by a super admin), billed at the same hourly rate as the visit. */
export const SW_ISP_EXTRA_HOUR_FEE_CENTS = SW_ISP_VISIT_FEE_CENTS / SW_ISP_VISIT_HOURS;
export const SW_ISP_EXTRA_HOUR_OPTIONS = [1, 2] as const;
export type SwIspExtraHours = 0 | (typeof SW_ISP_EXTRA_HOUR_OPTIONS)[number];

export function normalizeSwIspExtraHours(value: unknown): SwIspExtraHours {
  const n = Number(value);
  return n === 1 || n === 2 ? n : 0;
}

/** When invoices are submitted, when they become payable, and when they are paid. */
export const SW_ISP_INVOICE_TIMING_TEXT =
  'You can submit your invoice as soon as you complete the ISP, without waiting for admin review. An invoice only becomes payable after Connections admin approves your ISP. If admin returns the ISP for revisions, the invoice stays on hold until you resubmit and it is approved. All invoices paid within a month are paid at the beginning of the next month.';

/** Plain-text invoice instructions for the social worker ISP invite email. */
export function swIspInvoiceInviteText(invoicesUrl: string): string {
  const hourly = SW_ISP_VISIT_FEE_CENTS / SW_ISP_VISIT_HOURS / 100;
  return (
    `After you complete the assessment and submit it in the portal, you will submit an invoice to Connections for the member visit: ` +
    `$${hourly}/hour for a ${SW_ISP_VISIT_HOURS}-hour visit ($${SW_ISP_VISIT_FEE_CENTS / 100}), plus $${SW_ISP_GAS_FEE_CENTS / 100} for gas per day ` +
    `(gas is paid once per day, even if you complete more than one ISP that day). ` +
    `${SW_ISP_INVOICE_TIMING_TEXT} ` +
    `If a super admin approved extra time for the visit, you can add 1 or 2 extra hours ($${SW_ISP_EXTRA_HOUR_FEE_CENTS / 100}/hour) when you submit the invoice. ` +
    `You can track the progress of your invoices anytime through the My Invoices link at the top of the Social Worker Portal: ${invoicesUrl}`
  );
}

export type SwIspInvoiceStatus = 'submitted' | 'paid';

export type SwIspVisitRecord = {
  id: string;
  swUid: string;
  swEmail: string;
  swName: string;
  memberId: string;
  memberName: string;
  memberMrn: string;
  facilityName: string;
  healthPlan: string;
  /** YYYY-MM-DD (ISP assessment / visit date). */
  visitDate: string;
  intakeId: string;
  submittedAtIso: string;
};

export type SwIspInvoiceRecord = {
  id: string;
  visitId: string;
  swUid: string;
  swEmail: string;
  swName: string;
  memberId: string;
  memberName: string;
  memberMrn: string;
  facilityName: string;
  /** YYYY-MM-DD */
  visitDate: string;
  visitHours: number;
  visitFeeCents: number;
  /** Extra hours (0, 1 or 2) the social worker reported as approved by a super admin. */
  extraHours: number;
  extraFeeCents: number;
  /** Name of the super admin who approved the extra time (as entered by the social worker). */
  extraApprovedBy: string;
  gasFeeCents: number;
  totalCents: number;
  /** Set when gas was not billed because another invoice already claimed it that day. */
  gasNote: string;
  notes: string;
  status: SwIspInvoiceStatus;
  submittedAtIso: string;
  paidAtIso: string;
  /** YYYY-MM-DD the social worker was actually paid. */
  paidDate: string;
  paidByName: string;
  paidByEmail: string;
  paymentReference: string;
};

const clean = (v: unknown) => String(v ?? '').trim();

/** Firestore doc ids cannot contain "/" — keep ids readable but safe. */
export function safeDocIdPart(value: unknown): string {
  return clean(value).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
}

/** MM-DD-YYYY (or MM/DD/YYYY) → YYYY-MM-DD. Returns '' when not a valid calendar date. */
export function mmDdYyyyToIsoDate(value: unknown): string {
  const raw = clean(value);
  if (!raw) return '';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const us = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  let y = 0;
  let m = 0;
  let d = 0;
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (us) {
    m = Number(us[1]);
    d = Number(us[2]);
    y = Number(us[3]);
  } else {
    return '';
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function buildSwIspVisitId(swUid: string, memberId: string, visitDate: string): string {
  return `${safeDocIdPart(swUid)}__${safeDocIdPart(memberId)}__${clean(visitDate)}`;
}

export function buildSwIspGasDayId(swUid: string, visitDate: string): string {
  return `${safeDocIdPart(swUid)}__${clean(visitDate)}`;
}

export function formatCents(cents: number): string {
  const n = Number.isFinite(cents) ? cents : 0;
  return (n / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

/** YYYY-MM-DD → "Dec 21, 2026" without timezone drift. */
export function formatVisitDate(isoDate: string): string {
  const m = clean(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return clean(isoDate) || '—';
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTimeIso(iso: string): string {
  const raw = clean(iso);
  if (!raw) return '—';
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleString('en-US');
}

export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function toIsoString(value: unknown): string {
  if (!value) return '';
  if (typeof (value as any)?.toDate === 'function') {
    const d = (value as any).toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : '';
  }
  const d = new Date(value as any);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function mapVisitDoc(id: string, data: Record<string, unknown>): SwIspVisitRecord {
  return {
    id,
    swUid: clean(data.swUid),
    swEmail: clean(data.swEmail),
    swName: clean(data.swName),
    memberId: clean(data.memberId),
    memberName: clean(data.memberName),
    memberMrn: clean(data.memberMrn),
    facilityName: clean(data.facilityName),
    healthPlan: clean(data.healthPlan),
    visitDate: clean(data.visitDate),
    intakeId: clean(data.intakeId),
    submittedAtIso: clean(data.submittedAtIso) || toIsoString(data.createdAt),
  };
}

export function mapInvoiceDoc(id: string, data: Record<string, unknown>): SwIspInvoiceRecord {
  const visitFeeCents = Number(data.visitFeeCents) || 0;
  const gasFeeCents = Number(data.gasFeeCents) || 0;
  const extraHours = normalizeSwIspExtraHours(data.extraHours);
  const extraFeeCents = extraHours > 0 ? Number(data.extraFeeCents) || extraHours * SW_ISP_EXTRA_HOUR_FEE_CENTS : 0;
  return {
    id,
    visitId: clean(data.visitId) || id,
    swUid: clean(data.swUid),
    swEmail: clean(data.swEmail),
    swName: clean(data.swName),
    memberId: clean(data.memberId),
    memberName: clean(data.memberName),
    memberMrn: clean(data.memberMrn),
    facilityName: clean(data.facilityName),
    visitDate: clean(data.visitDate),
    visitHours: Number(data.visitHours) || SW_ISP_VISIT_HOURS,
    visitFeeCents,
    extraHours,
    extraFeeCents,
    extraApprovedBy: extraHours > 0 ? clean(data.extraApprovedBy) : '',
    gasFeeCents,
    totalCents: Number(data.totalCents) || visitFeeCents + extraFeeCents + gasFeeCents,
    gasNote: clean(data.gasNote),
    notes: clean(data.notes),
    status: clean(data.status) === 'paid' ? 'paid' : 'submitted',
    submittedAtIso: clean(data.submittedAtIso) || toIsoString(data.createdAt),
    paidAtIso: clean(data.paidAtIso),
    paidDate: clean(data.paidDate),
    paidByName: clean(data.paidByName),
    paidByEmail: clean(data.paidByEmail),
    paymentReference: clean(data.paymentReference),
  };
}

export function csvEscape(value: unknown): string {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
