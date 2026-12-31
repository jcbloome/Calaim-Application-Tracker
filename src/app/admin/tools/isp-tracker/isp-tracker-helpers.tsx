import { CheckCircle2, ChevronDown, ChevronRight, Mail, RotateCcw, XCircle } from 'lucide-react';
import { type IspWorkflowActivityEntry, formatIspWorkflowActivityLabel } from '@/lib/isp-workflow-activity';
import Link from 'next/link';
import { type SwAssignmentHistoryEntry } from '@/lib/sw-assignment-history';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { useState } from 'react';


export type StepStatus = 'Completed' | 'Pending' | 'Returned' | 'Resent';

export type IspStep = {
  key: string;
  abbreviation: string;
  label: string;
};

export type IspRow = {
  id: string;
  memberId: string;
  memberName: string;
  memberMrn: string;
  healthPlan: string;
  uploaderName: string;
  /** Assigned social worker display name (from alft_assignments / intake). */
  swName: string;
  /** Assigned social worker email used for invites / reminders. */
  swEmail: string;
  staffName: string;
  rnName: string;
  workflowStatus: string;
  workflowStage: string;
  status: string;
  alftManagerPreReviewStatus: string;
  alftManagerReviewStatus: string;
  rejectionReason: string;
  mswSigned: boolean;
  rnSigned: boolean;
  downloaded: boolean;
  /** True when ALFT cover-sheet package was emailed to Veronica / ILS. */
  sentToIls: boolean;
  sentToIlsAtIso?: string;
  sentToIlsManual?: boolean;
  updatedAtMs: number;
  source: 'intake' | 'invite';
  activityLog: IspWorkflowActivityEntry[];
  latestActivityLabel: string;
  sentToSwAtMs: number;
  sentToSwLabel: string;
  sentToSwRecipient: string;
  swViewedAtMs: number;
  swViewedBy: string;
  /** True when packet was re-sent to RN after the first send. */
  rnWasResent: boolean;
  rnResentAtMs: number;
  rnResentLabel: string;
  /** Default ON when unset; false only when explicitly disabled. */
  dailyActionReminderEnabled: boolean;
  lastActionReminderAtMs: number;
  lastActionReminderLabel: string;
  /** initial | review (reauth) | change_condition — from assignment / form. */
  assessmentPurpose: string;
  /** H2022 auth end approaching/ended — only populated for Reauth rows. */
  h2022EndWarning?: boolean;
  h2022DaysUntilEnd?: number | null;
  h2022WarningLabel?: string | null;
  h2022EndDate?: string | null;
  /** Clinical / support files on the member assignment (SW portal). */
  supportFiles: IspMemberSupportFile[];
  /** Social worker reassignment history for this member. */
  swAssignmentHistory: SwAssignmentHistoryEntry[];
  /** True when an outstanding SW invite can still be cancelled. */
  canCancelSwInvite: boolean;
  /** SW-entered expected / scheduled visit date (YYYY-MM-DD or displayable string). */
  expectedVisitDate: string;
};

export type IspMemberSupportFile = {
  id: string;
  label: string;
  fileName: string;
  downloadURL: string;
  storagePath: string;
  uploadedAtLabel: string;
  raw: Record<string, unknown>;
};

export const ISP_STEPS: IspStep[] = [
  { key: 'sent_to_sw', abbreviation: 'Sent SW', label: 'Sent to SW' },
  { key: 'sw_signed', abbreviation: 'SW Sign', label: 'SW Signed' },
  { key: 'admin_review', abbreviation: 'Admin', label: 'Admin Review' },
  { key: 'rn_review', abbreviation: 'RN', label: 'RN Review' },
  { key: 'final_download', abbreviation: 'Final', label: 'Final and Download' },
  { key: 'sent_to_ils', abbreviation: 'ILS', label: 'Sent to ILS' },
];

/** Progress icons on each tracker row (ILS is filter-only, not shown per row). */
export const ISP_TRACKER_STEPS = ISP_STEPS.filter((step) => step.key !== 'sent_to_ils');

export const TRACKER_STAGE_ICONS_WIDTH = 'w-[18rem] sm:w-[19.5rem]';

export type StageIconFilterMode = 'action_needed' | 'complete';

export const INVITE_PENDING_STATUSES = new Set([
  'sw_invited_pending_submission',
  'sw_form_in_progress',
  'sw_invited_to_portal',
]);

/** Assigned in ISP Workflow (SW/RN confirmed) but invite not sent yet — still show on tracker. */
export const PREFILL_READY_STATUSES = new Set([
  'prefill_ready',
  'prefill_ready_pending_sw_invite',
]);

export const isPrefillReadyWorkflow = (ws: string, stage = '', status = '') => {
  const a = clean(ws).toLowerCase();
  const b = clean(stage).toLowerCase();
  const c = clean(status).toLowerCase();
  return (
    PREFILL_READY_STATUSES.has(a) ||
    PREFILL_READY_STATUSES.has(c) ||
    a.includes('prefill_ready') ||
    b.includes('prefill_verified') ||
    b.includes('ready_to_invite') ||
    b.includes('awaiting_invite') ||
    b.includes('routing_confirmed')
  );
};

export const clean = (value: unknown) => String(value || '').trim();

/** Last name key for A–Z sort ("Claudia Thompson" → thompson; "Thompson, Claudia" → thompson). */
export const memberLastNameSortKey = (memberName: string) => {
  const name = clean(memberName);
  if (!name) return '';
  if (name.includes(',')) {
    return name.split(',')[0].trim().toLowerCase();
  }
  const parts = name.split(/\s+/).filter(Boolean);
  return (parts[parts.length - 1] || '').toLowerCase();
};

/** Sent-to-SW / requested date next to Details: MM-DD-YYYY with time. */
export const formatSentToSwDisplayDate = (atMs: number) => {
  if (!atMs || atMs <= 0) return '';
  const d = new Date(atMs);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  const time = d.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
  return `${mm}-${dd}-${yyyy}, ${time}`;
};

/** SW expected visit date (YYYY-MM-DD or ISO) → MM-DD-YYYY for tracker badges/rows. */
export const formatExpectedVisitDateDisplay = (raw: unknown) => {
  const value = clean(raw);
  if (!value) return '';
  const ymd = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[2]}-${ymd[3]}-${ymd[1]}`;
  const d = new Date(value);
  if (!Number.isNaN(d.getTime())) {
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const yyyy = String(d.getFullYear());
    return `${mm}-${dd}-${yyyy}`;
  }
  return value;
};

export const resolveExpectedVisitDate = (...candidates: unknown[]) => {
  for (const candidate of candidates) {
    const value = clean(candidate);
    if (value) return value;
  }
  return '';
};

export type ListSort =
  | 'name_asc'
  | 'name_desc'
  | 'requested_newest'
  | 'requested_oldest'
  | 'ils_newest'
  | 'ils_oldest'
  | 'none';

/** Prefer assigned SW name/email; fall back to invite recipient / uploader. */
export const formatIspTrackerSwContact = (row: {
  swName?: string;
  swEmail?: string;
  uploaderName?: string;
  sentToSwRecipient?: string;
}) => {
  const name = clean(row.swName) || clean(row.uploaderName);
  const email = clean(row.swEmail) || clean(row.sentToSwRecipient);
  if (name && email) {
    if (name.toLowerCase() === email.toLowerCase()) return name;
    return `${name} · ${email}`;
  }
  return name || email || '';
};

/** Build searchable text so SW last name matches "First Last" or "Last, First". */
export const personSearchBlob = (...parts: Array<string | undefined | null>) => {
  const tokens: string[] = [];
  for (const part of parts) {
    const raw = clean(part).toLowerCase();
    if (!raw) continue;
    tokens.push(raw);
    for (const token of raw.split(/[,\s/;|]+/).filter((t) => t.length >= 2)) {
      tokens.push(token);
    }
  }
  return tokens.join(' ');
};

/** True when every search token loosely matches haystack (typos like thakka→thakkar). */
export const personSearchMatches = (hay: string, query: string) => {
  const q = clean(query).toLowerCase();
  if (!q) return true;
  if (hay.includes(q)) return true;
  const tokens = q.split(/[,\s/;|]+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return hay.includes(q);
  const hayTokens = hay.split(/[,\s/;|]+/).filter(Boolean);
  return tokens.every((token) => {
    if (hay.includes(token)) return true;
    // Prefix / near-miss: allow 1-char edit for tokens length >= 5 (thakka≈thakkar, shobba≈shoba).
    return hayTokens.some((ht) => {
      if (ht.startsWith(token) || token.startsWith(ht)) return true;
      if (token.length < 5 || ht.length < 4) return false;
      if (Math.abs(token.length - ht.length) > 1) return false;
      let diff = 0;
      const a = token.length <= ht.length ? token : ht;
      const b = token.length <= ht.length ? ht : token;
      let i = 0;
      let j = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
          i += 1;
          j += 1;
          continue;
        }
        diff += 1;
        if (diff > 1) return false;
        if (a.length === b.length) {
          i += 1;
          j += 1;
        } else {
          j += 1;
        }
      }
      return diff + (b.length - j) <= 1;
    });
  });
};

/** Reminders default ON unless explicitly set to false. */
export const isReminderEnabled = (value: unknown) => value !== false;

export const toMs = (value: unknown): number => {
  try {
    const withToDate = value as { toDate?: () => Date };
    if (typeof withToDate?.toDate === 'function') {
      const d = withToDate.toDate();
      return Number.isNaN(d.getTime()) ? 0 : d.getTime();
    }
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const d = new Date(String(value || ''));
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  } catch {
    return 0;
  }
};

export const parseActivityLog = (raw: unknown): IspWorkflowActivityEntry[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      const event = clean((entry as any)?.event);
      if (!event) return null;
      return {
        event,
        atIso: clean((entry as any)?.atIso) || new Date(toMs((entry as any)?.at)).toISOString(),
        byName: clean((entry as any)?.byName) || null,
        byEmail: clean((entry as any)?.byEmail) || null,
        details: clean((entry as any)?.details) || null,
        fileName: clean((entry as any)?.fileName) || null,
        fileLabel: clean((entry as any)?.fileLabel) || null,
        recipientEmail: clean((entry as any)?.recipientEmail) || null,
        noteSentToSw: Boolean((entry as any)?.noteSentToSw),
        isResend: Boolean((entry as any)?.isResend),
      } as IspWorkflowActivityEntry;
    })
    .filter(Boolean) as IspWorkflowActivityEntry[];
};

export const formatWhen = (ms: number) => {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return '';
  }
};

export const parseIspMemberSupportFiles = (raw: unknown): IspMemberSupportFile[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry: any, index: number) => {
      const downloadURL = clean(entry?.downloadURL);
      const storagePath = clean(entry?.storagePath || entry?.filePath || entry?.path);
      const uploadedAtMs = toMs(entry?.uploadedAt || entry?.uploadedAtIso || '');
      return {
        id: clean(entry?.id) || `support_${index}_${downloadURL.slice(-24)}`,
        label: clean(entry?.label),
        fileName: clean(entry?.fileName),
        downloadURL,
        storagePath,
        uploadedAtLabel: uploadedAtMs ? formatWhen(uploadedAtMs) : '',
        raw: entry && typeof entry === 'object' ? { ...(entry as Record<string, unknown>) } : {},
      };
    })
    .filter((entry) => Boolean(entry.downloadURL));
};

export const reminderRoleLabel = (role: unknown) => {
  const r = clean(role).toLowerCase();
  if (r === 'msw') return 'SW';
  if (r === 'rn') return 'RN';
  if (r === 'admin') return 'Admin';
  return clean(role);
};

export const formatLastActionReminderLabel = (atMs: number, role: string, recipient: string) => {
  if (!atMs) return '';
  const when = formatWhen(atMs);
  const who = reminderRoleLabel(role);
  const to = clean(recipient);
  return `Email sent successfully · ${when}${who ? ` to ${who}` : ''}${to ? ` (${to})` : ''}`;
};

export const reminderRoleFromDetails = (details: unknown) => {
  const text = clean(details).toLowerCase();
  if (text.includes(' msw ') || text.startsWith('manual msw') || text.startsWith('daily msw')) return 'msw';
  if (text.includes(' rn ') || text.startsWith('manual rn') || text.startsWith('daily rn')) return 'rn';
  if (text.includes(' admin ') || text.startsWith('manual admin') || text.startsWith('daily admin')) return 'admin';
  return '';
};

export const resolveLastActionReminder = (
  log: IspWorkflowActivityEntry[],
  fallback?: { atMs?: number; role?: string; recipient?: string }
): { atMs: number; label: string } => {
  const reminderEntries = log
    .filter((entry) => clean(entry.event) === 'action_needed_reminder_sent')
    .sort((a, b) => toMs(b.atIso) - toMs(a.atIso));
  const entry = reminderEntries[0] || null;
  const atMs = Math.max(toMs(entry?.atIso), Number(fallback?.atMs || 0) || 0);
  if (!atMs) return { atMs: 0, label: '' };
  const role = reminderRoleFromDetails(entry?.details) || clean(fallback?.role);
  const recipient = clean(entry?.recipientEmail) || clean(fallback?.recipient);
  return { atMs, label: formatLastActionReminderLabel(atMs, role, recipient) };
};

export const latestActivityLabel = (log: IspWorkflowActivityEntry[]) => {
  if (!log.length) return '';
  const sorted = [...log].sort((a, b) => toMs(b.atIso) - toMs(a.atIso));
  return formatIspWorkflowActivityLabel(sorted[0]);
};

export const resolveSentToSw = (
  log: IspWorkflowActivityEntry[],
  fallbackAtMs = 0,
  recipient = ''
): { atMs: number; label: string; recipient: string } => {
  const inviteEntries = log
    .filter((entry) => clean(entry.event) === 'sw_invite_sent')
    .sort((a, b) => toMs(b.atIso) - toMs(a.atIso));
  const entry = inviteEntries[0] || null;
  const atMs = Math.max(toMs(entry?.atIso), fallbackAtMs);
  const recipientEmail = clean(entry?.recipientEmail) || clean(recipient);
  if (!atMs && !entry) {
    return { atMs: 0, label: '', recipient: recipientEmail };
  }
  const when = formatWhen(atMs);
  const resend = Boolean(entry?.isResend);
  const base = resend ? 'Re-sent to SW' : 'Sent to SW';
  const label = when
    ? `${base}: ${when}${recipientEmail ? ` → ${recipientEmail}` : ''}`
    : `${base}${recipientEmail ? ` → ${recipientEmail}` : ''}`;
  return { atMs, label, recipient: recipientEmail };
};

export const latestNonInviteActivityLabel = (log: IspWorkflowActivityEntry[]) => {
  const sorted = [...log]
    .filter((entry) => clean(entry.event) !== 'sw_invite_sent')
    .sort((a, b) => toMs(b.atIso) - toMs(a.atIso));
  if (!sorted.length) return '';
  return formatIspWorkflowActivityLabel(sorted[0]);
};

export const buildRowLogLines = (row: IspRow): string[] => {
  const lines: string[] = [];
  if (row.sentToSwLabel) lines.push(row.sentToSwLabel);
  const sorted = [...row.activityLog].sort((a, b) => toMs(b.atIso) - toMs(a.atIso));
  let hasReminderInLog = false;
  for (const entry of sorted) {
    if (clean(entry.event) === 'sw_invite_sent') continue;
    if (clean(entry.event) === 'action_needed_reminder_sent') hasReminderInLog = true;
    const when = formatWhen(toMs(entry.atIso));
    const label = formatIspWorkflowActivityLabel(entry);
    lines.push(when ? `${label} · ${when}` : label);
  }
  // Fallback when reminder meta exists but activity log has not refreshed yet.
  if (!hasReminderInLog && row.lastActionReminderAtMs > 0 && row.lastActionReminderLabel) {
    const when = formatWhen(row.lastActionReminderAtMs);
    const fallback = row.lastActionReminderLabel
      .replace(/^Email sent successfully\s*·\s*/i, 'Reminder emailed')
      .trim();
    lines.splice(1, 0, when && !fallback.includes(when) ? `${fallback} · ${when}` : fallback);
  }
  if (!lines.length && row.latestActivityLabel) lines.push(row.latestActivityLabel);
  return lines;
};

export const resolveSwViewed = (
  log: IspWorkflowActivityEntry[],
  fallbackAtMs = 0,
  fallbackBy = ''
): { atMs: number; by: string } => {
  const viewedEntries = log
    .filter((entry) => clean(entry.event) === 'sw_viewed')
    .sort((a, b) => toMs(b.atIso) - toMs(a.atIso));
  const entry = viewedEntries[0] || null;
  return {
    atMs: Math.max(toMs(entry?.atIso), fallbackAtMs),
    by: clean(entry?.byName || entry?.byEmail) || clean(fallbackBy),
  };
};

export const statusBadge = (row: IspRow): { label: string; className: string } => {
  const ws = clean(row.workflowStatus).toLowerCase();
  const awaitingInvite =
    isPrefillReadyWorkflow(ws, row.workflowStage, row.status) &&
    !(row.sentToSwAtMs > 0) &&
    !INVITE_PENDING_STATUSES.has(ws) &&
    !ws.includes('sw_invited') &&
    !ws.includes('sw_form');
  const invitePhase =
    row.source === 'invite' ||
    INVITE_PENDING_STATUSES.has(ws) ||
    ws.includes('sw_invited') ||
    ws.includes('sw_form');
  const final = clean(row.alftManagerReviewStatus).toLowerCase();
  const returned =
    ws.includes('returned_to_sw') ||
    ws.includes('waiting_sw_revision') ||
    (final.includes('rejected_returned') &&
      !ws.includes('awaiting_manager_review') &&
      !ws.includes('awaiting_rn') &&
      !ws.includes('awaiting_kaiser') &&
      !ws.includes('ready_to_send') &&
      !ws.includes('manager_review_complete') &&
      !ws.includes('completed'));

  if (returned) {
    return {
      label: 'Sent back to SW',
      className: 'border-orange-300 bg-orange-50 text-orange-950',
    };
  }
  if (awaitingInvite) {
    return {
      label: 'Assigned — awaiting invite',
      className: 'border-violet-200 bg-violet-50 text-violet-950',
    };
  }
  if (invitePhase && clean(row.expectedVisitDate)) {
    return {
      label: `Schedule visit date ${formatExpectedVisitDateDisplay(row.expectedVisitDate)}`,
      className: 'border-emerald-300 bg-emerald-50 text-emerald-950',
    };
  }
  if (invitePhase && row.swViewedAtMs) {
    return {
      label: 'SW logged in & viewed',
      className: 'border-sky-200 bg-sky-50 text-sky-900',
    };
  }
  if (invitePhase) {
    return {
      label: 'Invite pending',
      className: '',
    };
  }
  return {
    label: 'In review',
    className: 'border-slate-200 bg-slate-50 text-slate-800',
  };
};

export const formatIspPurposeShortLabel = (purpose?: string | null) => {
  const next = normalizeIspAssessmentPurpose(purpose);
  if (next === 'initial') return 'Initial';
  if (next === 'review') return 'Reauth';
  if (next === 'change_condition') return 'Change of condition';
  return '';
};

export const LastActionReminderNote = ({ row }: { row: IspRow }) => {
  if (!row.lastActionReminderLabel) return null;
  const isSuccess = row.lastActionReminderLabel.toLowerCase().includes('email sent successfully');
  if (isSuccess) {
    const detail = row.lastActionReminderLabel
      .replace(/^Email sent successfully\s*·\s*/i, '')
      .trim();
    return (
      <Link
        href="/admin/email-logs"
        className="max-w-full truncate text-xs text-green-800 underline underline-offset-2 hover:text-green-950 sm:text-sm"
        title={row.lastActionReminderLabel}
      >
        Email Logs{detail ? ` · ${detail}` : ' · sent'}
      </Link>
    );
  }
  return (
    <div className="max-w-full whitespace-normal text-xs leading-snug text-amber-800 sm:text-sm">
      {row.lastActionReminderLabel}
    </div>
  );
};

export const MemberLogOneLine = ({ row }: { row: IspRow }) => {
  const [open, setOpen] = useState(false);
  const lines = buildRowLogLines(row);
  if (!lines.length) return null;
  const summary = lines[0];
  const extraCount = Math.max(0, lines.length - 1);

  return (
    <div className="mt-1">
      <button
        type="button"
        className="flex w-full max-w-full items-start gap-1 text-left text-xs text-emerald-800 hover:underline"
        onClick={() => setOpen((prev) => !prev)}
      >
        {open ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
        <span className="min-w-0">
          <span className="line-clamp-1">{summary}</span>
          {!open && extraCount > 0 ? (
            <span className="ml-1 text-muted-foreground">+{extraCount} more · Details</span>
          ) : !open ? (
            <span className="ml-1 text-muted-foreground">· Details</span>
          ) : null}
        </span>
      </button>
      {open ? (
        <ul className="mt-1 space-y-1 border-l border-slate-200 pl-3 text-xs text-slate-700">
          {lines.map((line, idx) => (
            <li key={`${row.id}-log-${idx}`}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

export const StatusIndicator = ({
  status,
  formName,
  shortLabel,
  showLabel = false,
  detail,
  onClick,
  dateBadge,
}: {
  status: StepStatus;
  formName: string;
  shortLabel?: string;
  showLabel?: boolean;
  detail?: string;
  onClick?: () => void;
  dateBadge?: string;
}) => {
  const statusConfig = {
    Completed: { Icon: CheckCircle2, color: 'text-green-500', label: 'Completed' },
    Pending: { Icon: XCircle, color: 'text-orange-500', label: 'Pending' },
    Returned: { Icon: RotateCcw, color: 'text-orange-700', label: 'Sent back to SW for resubmission' },
    Resent: { Icon: Mail, color: 'text-violet-700', label: 'Resent to RN — awaiting signature' },
  };
  const { Icon, color, label } = statusConfig[status];
  const tooltipLabel = clean(detail) || label;
  const interactive = typeof onClick === 'function';
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className={`inline-flex w-[3.25rem] flex-col items-center gap-0.5 rounded sm:w-14 ${
              interactive ? 'cursor-pointer hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500' : 'cursor-default'
            }`}
            onClick={(e) => {
              if (!interactive) return;
              e.preventDefault();
              e.stopPropagation();
              onClick?.();
            }}
            aria-label={
              interactive
                ? `${formName}: ${tooltipLabel}. Click to set Sent to ILS date.`
                : `${formName}: ${tooltipLabel}`
            }
          >
            {showLabel && shortLabel ? (
              <span className="text-center text-[10px] font-semibold leading-tight text-slate-600 sm:text-xs">
                {shortLabel}
              </span>
            ) : null}
            <Icon className={`h-5 w-5 sm:h-6 sm:w-6 ${color}`} />
            {dateBadge ? (
              <span className="max-w-full truncate text-center text-[9px] font-medium leading-tight text-teal-800">
                {dateBadge}
              </span>
            ) : null}
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <p>
            {formName}: {tooltipLabel}
            {interactive ? ' — click to set/edit date' : ''}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export const getStepStatus = (row: IspRow, stepKey: string): StepStatus => {
  const ws = clean(row.workflowStatus).toLowerCase();
  const pre = clean(row.alftManagerPreReviewStatus).toLowerCase();
  const final = clean(row.alftManagerReviewStatus).toLowerCase();
  // Prefer live workflowStatus. Stale alftManagerReview.rejected_* after SW resubmit
  // must not keep the row stuck as "returned" / SW Sign pending.
  const returned =
    ws.includes('returned_to_sw') ||
    ws.includes('waiting_sw_revision') ||
    (final.includes('rejected_returned') &&
      !ws.includes('awaiting_manager_review') &&
      !ws.includes('awaiting_rn') &&
      !ws.includes('awaiting_kaiser') &&
      !ws.includes('ready_to_send') &&
      !ws.includes('manager_review_complete') &&
      !ws.includes('completed'));
  const invitePhase =
    row.source === 'invite' ||
    INVITE_PENDING_STATUSES.has(ws) ||
    ws.includes('sw_invited') ||
    ws.includes('sw_form');
  const completedFlow =
    ws.includes('completed') ||
    ws.includes('manager_review_complete') ||
    ws.includes('ready_to_send');
  const pastAdminReview =
    !returned &&
    (pre.includes('approved') ||
      ws.includes('awaiting_sw_signature') ||
      ws.includes('awaiting_rn') ||
      ws.includes('awaiting_kaiser_manager_final') ||
      completedFlow);
  const pastRnReview =
    !returned && (row.rnSigned || ws.includes('awaiting_kaiser_manager_final') || completedFlow);
  const pastSwSign =
    !returned &&
    (row.mswSigned ||
      ws.includes('awaiting_manager_review') ||
      ws.includes('submitted_by_sw') ||
      ws.includes('awaiting_rn') ||
      ws.includes('awaiting_kaiser_manager_final') ||
      ws.includes('awaiting_sw_signature') || // admin already approved; SW had signed to get here
      completedFlow);
  const finalDone = !returned && (final.includes('approved') || completedFlow);

  if (stepKey === 'sent_to_sw') {
    if (row.sentToSwAtMs > 0) return 'Completed';
    const awaitingInvite =
      isPrefillReadyWorkflow(ws, row.workflowStage, row.status) &&
      !INVITE_PENDING_STATUSES.has(ws) &&
      !ws.includes('sw_invited') &&
      !ws.includes('sw_form');
    if (awaitingInvite) return 'Pending';
    if (invitePhase || pastSwSign || pastAdminReview || returned || row.source === 'intake') return 'Completed';
    return 'Pending';
  }

  if (stepKey === 'sw_signed') {
    if (returned) return 'Returned';
    if (invitePhase && !pastSwSign) return 'Pending';
    return pastSwSign ? 'Completed' : 'Pending';
  }

  if (stepKey === 'admin_review') {
    if (returned) return 'Returned';
    if (invitePhase && !pastAdminReview) return 'Pending';
    return pastAdminReview ? 'Completed' : 'Pending';
  }

  if (stepKey === 'rn_review') {
    if (returned) return 'Pending';
    if (pastRnReview) return 'Completed';
    if (row.rnWasResent) return 'Resent';
    if (invitePhase) return 'Pending';
    return 'Pending';
  }

  if (stepKey === 'final_download') {
    if (finalDone && row.downloaded) return 'Completed';
    return 'Pending';
  }

  if (stepKey === 'sent_to_ils') {
    // Manual mark or cover-package send is enough to complete this step.
    if (row.sentToIls) return 'Completed';
    return 'Pending';
  }

  return 'Pending';
};

export type ActionNeeded = 'msw' | 'admin' | 'rn' | 'none';

export const isReturnedToSw = (row: IspRow): boolean => {
  const ws = clean(row.workflowStatus).toLowerCase();
  const final = clean(row.alftManagerReviewStatus).toLowerCase();
  return (
    ws.includes('returned_to_sw') ||
    ws.includes('waiting_sw_revision') ||
    (final.includes('rejected_returned') &&
      !ws.includes('awaiting_manager_review') &&
      !ws.includes('awaiting_rn') &&
      !ws.includes('awaiting_kaiser') &&
      !ws.includes('ready_to_send') &&
      !ws.includes('manager_review_complete') &&
      !ws.includes('completed'))
  );
};

export const isInviteAwaitingSw = (row: IspRow): boolean => {
  const ws = clean(row.workflowStatus).toLowerCase();
  return (
    row.source === 'invite' ||
    INVITE_PENDING_STATUSES.has(ws) ||
    ws.includes('sw_invited') ||
    ws.includes('sw_form')
  );
};

export const currentStepKey = (row: IspRow): string => {
  const ws = clean(row.workflowStatus).toLowerCase();
  const returned = isReturnedToSw(row);
  const invitePhase = isInviteAwaitingSw(row);
  const pastSwSign =
    !returned &&
    (row.mswSigned ||
      ws.includes('awaiting_manager_review') ||
      ws.includes('submitted_by_sw') ||
      ws.includes('awaiting_rn') ||
      ws.includes('awaiting_kaiser_manager_final') ||
      ws.includes('awaiting_sw_signature') ||
      ws.includes('completed') ||
      ws.includes('manager_review_complete') ||
      ws.includes('ready_to_send'));

  // Invite sent, SW has not signed/submitted yet → stage is Sent SW (awaiting SW).
  // Progress checkmarks still show Sent SW as Completed via getStepStatus.
  if (!returned && invitePhase && !pastSwSign) {
    return 'sent_to_sw';
  }

  for (const step of ISP_STEPS) {
    if (getStepStatus(row, step.key) !== 'Completed') return step.key;
  }
  return 'sent_to_ils';
};

export const isIspPacketComplete = (row: IspRow): boolean =>
  currentStepKey(row) === 'sent_to_ils' && getStepStatus(row, 'sent_to_ils') === 'Completed';

export const isSentToIlsRow = (row: IspRow) => Boolean(row.sentToIls) || isIspPacketComplete(row);

/** Admin approved + downloaded the final ISP. */
export const isFinalCompleteRow = (row: IspRow) => getStepStatus(row, 'final_download') === 'Completed';

/** Completed ISPs leave the active tracker but stay reachable via Global / search / Completed view. */
export const isCompletedRow = (row: IspRow) => isSentToIlsRow(row) || isFinalCompleteRow(row);

export const sentToIlsSortMs = (row: IspRow) => {
  const iso = clean(row.sentToIlsAtIso);
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
};

export const actionNeededForRow = (row: IspRow): ActionNeeded => {
  const step = currentStepKey(row);
  const status = getStepStatus(row, step);
  if (status === 'Completed' && step === 'sent_to_ils') return 'none';
  if (step === 'sent_to_sw' || step === 'sw_signed') return 'msw';
  if (step === 'rn_review') return 'rn';
  if (step === 'admin_review' || step === 'final_download' || step === 'sent_to_ils') return 'admin';
  return 'none';
};

export const workflowLabel = (row: IspRow) => {
  const ws = clean(row.workflowStatus);
  const invitePhase =
    row.source === 'invite' ||
    INVITE_PENDING_STATUSES.has(ws.toLowerCase()) ||
    ws.toLowerCase().includes('sw_invited');

  if (invitePhase && clean(row.expectedVisitDate)) {
    return `Schedule visit date ${formatExpectedVisitDateDisplay(row.expectedVisitDate)} — awaiting SW submit`;
  }
  if (invitePhase && row.swViewedAtMs) {
    return 'SW logged in and viewed member — awaiting submit';
  }
  if (invitePhase) {
    return 'Invited — awaiting SW submit';
  }
  if (!ws) return 'Not started';
  if (ws.includes('returned_to_sw') || clean(row.alftManagerReviewStatus).toLowerCase().includes('rejected_returned')) {
    return 'Sent back to SW for resubmission';
  }
  if (ws.includes('awaiting_manager_review_pre_rn')) return 'Awaiting first review';
  if (ws.includes('awaiting_sw_signature')) return 'Awaiting MSW signature';
  if (ws.includes('awaiting_rn')) return 'Awaiting RN';
  if (ws.includes('awaiting_kaiser_manager_final')) return 'Awaiting final review';
  if (ws.includes('manager_review_complete') || ws.includes('ready_to_send')) return 'Ready to send';
  if (ws.includes('completed')) return 'Completed';
  return ws.replace(/_/g, ' ');
};

export const workflowHref = (row: IspRow) => {
  if (row.source === 'intake' && row.id && !row.id.startsWith('invite:')) {
    return `/admin/tools/isp-workflow?intakeId=${encodeURIComponent(row.id)}`;
  }
  const memberId = clean(row.memberId);
  if (memberId) return `/admin/tools/isp-workflow?memberId=${encodeURIComponent(memberId)}`;
  return '/admin/tools/isp-workflow';
};

export const coverSheetPackageHref = (row: IspRow) => {
  const memberId = clean(row.memberId);
  if (memberId) {
    return `/admin/tools/alft-cover-sheet-package?memberClientId=${encodeURIComponent(memberId)}`;
  }
  const mrn = clean(row.memberMrn);
  if (mrn && mrn !== '—') {
    return `/admin/tools/alft-cover-sheet-package?memberMrn=${encodeURIComponent(mrn)}`;
  }
  return '/admin/tools/alft-cover-sheet-package';
};
