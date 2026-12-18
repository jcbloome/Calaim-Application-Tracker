import type { Cms1500SampleFields } from '@/lib/kaiser-sds-cms1500';
import { type KaiserT2038ClaimAuditRow } from '@/lib/kaiser-t2038-claim-audit';
import { type KaiserMember } from '@/app/admin/kaiser-tracker/components/shared';

export type CoverageFilter =
  | 'all'
  | 'incomplete'
  | 'gaps_only'
  | 'no_claims_yet'
  | 'claimable'
  | 'unsubmitted'
  | 'no_work'
  | 'next_claim_due'
  | 'complete';

export type AuthFilter = 'all' | 'open' | 'ended' | 'missing_dates';

/** `all` | `Authorized` | exact CalAIM_Status label from data (e.g. Member Died). */
export type StatusFilter = 'all' | 'Authorized' | string;

export const normalizeStatus = (value: unknown) =>
  clean(value)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

export const todayIsoDate = () => {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const COMMON_CALAIM_STATUSES = [
  'Authorized',
  'H2022',
  'Authorized On Hold',
  'Authorization Ended',
  'Member Died',
  'Not Interested',
  'Non_Active',
  'Non-Active',
  'Inactive',
] as const;

export type Summary = {
  total: number;
  openAuth: number;
  authEnded: number;
  missingDates: number;
  noClaimsYet: number;
  incomplete: number;
  complete: number;
  openMissingMonths: number;
  claimableMonths?: number;
  noWorkMonths?: number;
  h2022UnsubmittedClaims?: number;
  h2022MemberCount?: number;
  claimableAmountUsd?: number;
  noWorkAmountUsd?: number;
  h2022UnsubmittedAmountUsd?: number;
  unsubmittedClaims?: number;
  unsubmittedAmountUsd?: number;
  unsubmittedMemberCount?: number;
  rateUsd?: number;
};

export const formatUsd = (amount: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);

export const clean = (value: unknown) => String(value || '').trim();

export function csvEscape(value: unknown): string {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Trigger a browser file download (append to DOM — detached anchors often do nothing). */
export function downloadBlobFile(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((row) => row.map(csvEscape).join(',')),
  ];
  const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
  downloadBlobFile(filename, blob);
}

export const FILTER_EXPORT_HEADERS = [
  'Member Name',
  'First Name',
  'Last Name',
  'Client_ID2',
  'DOB',
  'MRN',
  'CalAIM_Status',
  'Kaiser_Status',
  'Auth Start',
  'Auth End',
  'Date_of_Service',
  'Month',
  'Claim_Status',
  'Queue / Filter',
  'Notes',
];

export const lastClaimDateFor = (row: KaiserT2038ClaimAuditRow) => {
  if (row.lastClaimDate) return row.lastClaimDate;
  let best: { iso: string; display: string } | null = null;
  for (const claim of row.submittedClaims || []) {
    if (claim.submitted === false) continue;
    if (!claim.dateOfServiceIso) continue;
    if (!best || claim.dateOfServiceIso > best.iso) {
      best = { iso: claim.dateOfServiceIso, display: claim.dateOfService };
    }
  }
  return best?.display || '';
};

export const STATUS_BLUE = 'bg-blue-50 text-blue-800 border-blue-300';

export const statusLine = (calaimStatus: string, kaiserStatus: string) => (
  <>
    CalAIM <span className="font-medium text-blue-700">{calaimStatus || '—'}</span>
    {' · '}
    Kaiser <span className="font-medium text-blue-700">{kaiserStatus || '—'}</span>
  </>
);

export const windowBadge = (row: KaiserT2038ClaimAuditRow) => {
  if (row.window === 'missing_dates') return { label: 'Missing auth dates', className: 'bg-slate-100 text-slate-800' };
  if (row.window === 'not_started') return { label: 'Not started', className: 'bg-blue-100 text-blue-900' };
  if (row.window === 'ending_soon') return { label: 'Ending soon', className: 'bg-amber-100 text-amber-950' };
  if (row.window === 'expired') return { label: 'Auth ended', className: 'bg-rose-100 text-rose-900' };
  return { label: 'Open auth', className: 'bg-emerald-100 text-emerald-900' };
};

/** CalAIM_Status / Kaiser_Status badges — blue so they stand out from auth/gap chips. */
export const calaimStatusBadge = (calaimStatus: string) => {
  const label = clean(calaimStatus) || '—';
  return { label, className: STATUS_BLUE };
};

export const kaiserStatusBadge = (kaiserStatus: string) => {
  const label = clean(kaiserStatus) || '—';
  return { label: `Kaiser ${label}`, className: STATUS_BLUE };
};

export const EMPTY_NOTES_MODAL = {
  isOpen: false,
  member: null as KaiserMember | null,
  notes: [] as any[],
  isLoadingNotes: false,
  lastSyncAt: '',
  existingNotesCount: 0,
  newNotesCount: 0,
  didSync: false,
};

export function rowToKaiserMember(row: KaiserT2038ClaimAuditRow): KaiserMember {
  return {
    id: row.clientId2 || row.id,
    memberFirstName: row.memberFirstName || '',
    memberLastName: row.memberLastName || '',
    memberMrn: row.mrn || '',
    memberCounty: '',
    memberPhone: '',
    memberEmail: '',
    client_ID2: row.clientId2 || '',
    pathway: '',
    Kaiser_Status: row.kaiserStatus || '',
    CalAIM_Status: row.calaimStatus || '',
    Staff_Assigned: '',
    Next_Step_Due_Date: '',
    Kaiser_Next_Step_Date: '',
    workflow_step: '',
    workflow_notes: '',
    last_updated: '',
    created_at: '',
  } as KaiserMember;
}

export type UnsubmittedSdsRow = {
  id: string;
  caspioClaimPkId: string;
  clientId2: string;
  memberName: string;
  monthKey: string;
  monthLabel: string;
  caspioDateOfService: string;
  claimStatus?: string;
  claimSubmitToMcp?: string;
  submittedAt?: string;
};
export type ValueCardFocus = 'unsubmitted' | 'ready_push' | 'claimable' | 'no_work' | '';
export type Cms1500SampleRow = {
  id: string;
  caspioClaimPkId: string;
  clientId2: string;
  memberName: string;
  monthKey: string;
  monthLabel: string;
  dateOfService: string;
  sample: Cms1500SampleFields;
};
