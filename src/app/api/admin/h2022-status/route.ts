import { NextRequest, NextResponse } from 'next/server';
import { getCaspioCredentialsFromEnv, getCaspioToken, fetchCaspioRecords } from '@/lib/caspio-api-utils';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { isKaiserInactiveStatus } from '@/lib/batch-eligibility';
import { isPlaceholderRcfeName } from '@/lib/rcfe-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type PlanBucket = 'kaiser' | 'health_net' | 'other';
type PlanScope = 'all' | 'kaiser' | 'health_net';

type AuthContext = { uid: string; email: string; isSuperAdmin: boolean };

const KAISER_H2022_WARNING_DAYS = 30;
const HEALTH_NET_H2022_WARNING_DAYS = 10;

const MEMBER_SELECT_FIELDS = [
  'Client_ID2',
  'Senior_First',
  'Senior_Last',
  'Birth_Date',
  'MCP_CIN',
  'MRN',
  'Member_MRN',
  'MediCal_Number',
  'Medical_Number',
  'CalAIM_MCO',
  'CalAIM_Status',
  'Kaiser_Status',
  'Kaiser_User_Assignment',
  'Kaiser_H2022_Status',
  'H2022_Status',
  'Member_County',
  'RCFE_Name',
  'Authorization_Start_Date_H2022',
  'Authorization_End_Date_H2022',
  'Next_Auth_Start_H2022',
  'Next_Auth_End_H2022',
  'Authorization_Start_Date_T2038',
  'Authorization_End_Date_T2038',
  'Next_Auth_Start_T2038',
  'Next_Auth_End_T2038',
  'Kaiser_H2022_Requested',
  'Kaiser_H2022_Requested_Date',
  'Auth_Ext_Request_Date_H2022',
];

const normalizeText = (value: unknown) => String(value ?? '').trim();

const isKaiserH2022EligibleStatus = (status: unknown) => {
  const raw = normalizeText(status).toLowerCase();
  return raw === 'authorized' || raw === 'h2022';
};

/** Caspio Kaiser_Status variants: On Hold, On_Hold, Authorized on hold, etc. */
const isKaiserOnHoldStatus = (status: unknown) => {
  const raw = normalizeText(status).toLowerCase().replace(/[_-]+/g, ' ');
  return raw.includes('on hold');
};

const classifyPlan = (mco: unknown): PlanBucket => {
  const plan = String(mco || '')
    .trim()
    .toLowerCase();
  if (!plan) return 'other';
  if (plan.includes('kaiser')) return 'kaiser';
  if (plan.includes('health') && plan.includes('net')) return 'health_net';
  return 'other';
};

const parseDateLoose = (value: unknown): string | null => {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'n/a') return null;
  // Caspio often returns ISO datetimes — keep the calendar date portion.
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const mmddyyyy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (mmddyyyy) {
    const mm = String(Number(mmddyyyy[1])).padStart(2, '0');
    const dd = String(Number(mmddyyyy[2])).padStart(2, '0');
    return `${mmddyyyy[3]}-${mm}-${dd}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  // Prefer local calendar day to avoid UTC off-by-one for date-only fields.
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const pickKaiserH2022RequestedDate = (raw: Record<string, unknown>): string | null => {
  const candidates = [
    raw?.Kaiser_H2022_Requested,
    raw?.Kaiser_H2022_Requested_Date,
    raw?.Auth_Ext_Request_Date_H2022,
    raw?.H2022_Requested,
    raw?.H2022_Request_Date,
  ];
  for (const value of candidates) {
    const parsed = parseDateLoose(value);
    if (parsed) return parsed;
  }
  return null;
};

const hasKaiserH2022RequestedSignal = (raw: Record<string, unknown>): boolean => {
  if (pickKaiserH2022RequestedDate(raw)) return true;
  const candidates = [
    raw?.Kaiser_H2022_Requested,
    raw?.Kaiser_H2022_Requested_Date,
    raw?.Auth_Ext_Request_Date_H2022,
    raw?.H2022_Requested,
    raw?.H2022_Request_Date,
  ];
  return candidates.some((value) => {
    const token = String(value ?? '')
      .trim()
      .toLowerCase();
    return token === 'yes' || token === 'y' || token === 'true' || token === '1' || token === 'checked';
  });
};

const startOfLocalDayMs = (d = new Date()) => {
  const next = new Date(d);
  next.setHours(0, 0, 0, 0);
  return next.getTime();
};

const warningWindowDaysForPlan = (plan: PlanBucket) => {
  if (plan === 'kaiser') return KAISER_H2022_WARNING_DAYS;
  if (plan === 'health_net') return HEALTH_NET_H2022_WARNING_DAYS;
  return 0;
};

const buildEndWarning = (plan: PlanBucket, endDate: string | null) => {
  if (!endDate || plan === 'other') {
    return {
      h2022EndWarning: false as const,
      h2022DaysUntilEnd: null as number | null,
      h2022WarningLabel: null as string | null,
    };
  }
  const endMs = Date.parse(`${endDate}T00:00:00`);
  if (!Number.isFinite(endMs)) {
    return {
      h2022EndWarning: false as const,
      h2022DaysUntilEnd: null as number | null,
      h2022WarningLabel: null as string | null,
    };
  }
  const daysUntilEnd = Math.floor((endMs - startOfLocalDayMs()) / (24 * 60 * 60 * 1000));
  const windowDays = warningWindowDaysForPlan(plan);
  if (daysUntilEnd < 0) {
    return {
      h2022EndWarning: true as const,
      h2022DaysUntilEnd: daysUntilEnd,
      h2022WarningLabel: `H2022 ended ${Math.abs(daysUntilEnd)} day${Math.abs(daysUntilEnd) === 1 ? '' : 's'} ago`,
    };
  }
  if (daysUntilEnd <= windowDays) {
    const planLabel = plan === 'kaiser' ? 'Kaiser (1 month)' : 'Health Net (10 days)';
    return {
      h2022EndWarning: true as const,
      h2022DaysUntilEnd: daysUntilEnd,
      h2022WarningLabel:
        daysUntilEnd === 0
          ? `H2022 ends today — ${planLabel} warning`
          : `H2022 ends in ${daysUntilEnd} day${daysUntilEnd === 1 ? '' : 's'} — ${planLabel} warning`,
    };
  }
  return {
    h2022EndWarning: false as const,
    h2022DaysUntilEnd: daysUntilEnd,
    h2022WarningLabel: null as string | null,
  };
};

const pickMostUrgentEndDate = (dates: Array<string | null | undefined>): string | null => {
  const valid = dates.map((d) => parseDateLoose(d)).filter((d): d is string => Boolean(d));
  if (!valid.length) return null;
  return valid.sort((a, b) => Date.parse(`${a}T00:00:00`) - Date.parse(`${b}T00:00:00`))[0] || null;
};

async function requireToolsAccess(request: NextRequest) {
  const adminCheck = await requireAdminApiAuth(request, { requireTwoFactor: true });
  if (adminCheck.ok) {
    const context: AuthContext = {
      uid: adminCheck.uid,
      email: adminCheck.email,
      isSuperAdmin: adminCheck.isSuperAdmin,
    };
    return { ok: true as const, context };
  }

  try {
    const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = tokenMatch?.[1] ? String(tokenMatch[1]).trim() : '';
    if (!token) return adminCheck;

    const adminModule = await import('@/firebase-admin');
    const adminAuth = adminModule.adminAuth;
    const adminDb = adminModule.adminDb;
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = String(decoded?.uid || '').trim();
    const email = String(decoded?.email || '').trim().toLowerCase();
    if (!uid) return adminCheck;

    const [userByUid, userByEmail] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      email ? adminDb.collection('users').doc(email).get() : Promise.resolve({ exists: false } as any),
    ]);
    const userData = userByUid.exists
      ? (userByUid.data() as Record<string, unknown>)
      : userByEmail.exists
        ? (userByEmail.data() as Record<string, unknown>)
        : null;
    const roleLabel = String(userData?.role || '').trim().toLowerCase();
    const isStaff =
      Boolean(userData?.canAccessAllTools) ||
      Boolean(userData?.isStaff) ||
      ['staff', 'admin', 'super admin', 'super_admin'].includes(roleLabel);
    if (!isStaff) return adminCheck;

    const candidates = [userByUid, userByEmail].filter((snap) => snap?.exists);
    let has2fa = false;
    for (const snap of candidates) {
      const data = snap.data() as Record<string, any> | null;
      if (!data || !Boolean(data['2faVerified'])) continue;
      const expiryRaw = data['2faSessionExpiry'];
      const expiry =
        typeof expiryRaw?.toDate === 'function'
          ? expiryRaw.toDate()
          : expiryRaw
            ? new Date(expiryRaw)
            : null;
      if (expiry && !Number.isNaN(expiry.getTime()) && expiry.getTime() > Date.now()) {
        has2fa = true;
        break;
      }
    }
    if (!has2fa) {
      return { ok: false as const, status: 403, error: 'Active two-factor authentication is required' };
    }

    return {
      ok: true as const,
      context: { uid, email, isSuperAdmin: false } satisfies AuthContext,
    };
  } catch {
    return adminCheck;
  }
}

function buildMemberRow(raw: Record<string, unknown>) {
  const mco = normalizeText(raw?.CalAIM_MCO || raw?.MCO || raw?.Health_Plan);
  const plan = classifyPlan(mco);
  const authStart = parseDateLoose(raw?.Authorization_Start_Date_H2022);
  const authEnd = parseDateLoose(raw?.Authorization_End_Date_H2022);
  const nextAuthStartH2022 = parseDateLoose(raw?.Next_Auth_Start_H2022);
  const nextAuthEndH2022 = parseDateLoose(raw?.Next_Auth_End_H2022);
  const authStartT2038 = parseDateLoose(
    raw?.Authorization_Start_Date_T2038 || raw?.Authorization_Start_T2038
  );
  const authEndT2038 = parseDateLoose(raw?.Authorization_End_Date_T2038 || raw?.Authorization_End_T2038);
  const nextAuthStartT2038 = parseDateLoose(raw?.Next_Auth_Start_T2038);
  const nextAuthEndT2038 = parseDateLoose(raw?.Next_Auth_End_T2038);

  let h2022StartDate = authStart;
  let h2022EndDate = authEnd;
  let h2022EndSource: 'authorization' | 'next_auth' | null = authEnd ? 'authorization' : null;

  let warning: {
    h2022EndWarning: boolean;
    h2022DaysUntilEnd: number | null;
    h2022WarningLabel: string | null;
  } = buildEndWarning(plan, h2022EndDate);
  let h2022WarningLabel = warning.h2022WarningLabel;

  if (plan === 'health_net') {
    // Health Net: check Authorization_End_Date_H2022 and Next_Auth_End_H2022 (10-day window).
    // Prefer an upcoming ending-soon date over a long-ago ended authorization end.
    type EndCandidate = {
      date: string;
      source: 'authorization' | 'next_auth';
      h2022EndWarning: boolean;
      h2022DaysUntilEnd: number | null;
      h2022WarningLabel: string | null;
    };
    const candidates: EndCandidate[] = [];
    if (authEnd) {
      const w = buildEndWarning(plan, authEnd);
      candidates.push({ date: authEnd, source: 'authorization', ...w });
    }
    if (nextAuthEndH2022) {
      const w = buildEndWarning(plan, nextAuthEndH2022);
      candidates.push({ date: nextAuthEndH2022, source: 'next_auth', ...w });
    }

    const endingSoon = candidates
      .filter((c) => c.h2022EndWarning && (c.h2022DaysUntilEnd ?? -1) >= 0)
      .sort((a, b) => (a.h2022DaysUntilEnd ?? 0) - (b.h2022DaysUntilEnd ?? 0));
    const alreadyEnded = candidates
      .filter((c) => c.h2022EndWarning && (c.h2022DaysUntilEnd ?? 0) < 0)
      // Prefer the most recently ended (closest to today).
      .sort((a, b) => (b.h2022DaysUntilEnd ?? 0) - (a.h2022DaysUntilEnd ?? 0));

    const chosen =
      endingSoon[0] ||
      alreadyEnded[0] ||
      (candidates.length
        ? [...candidates].sort(
            (a, b) => Date.parse(`${a.date}T00:00:00`) - Date.parse(`${b.date}T00:00:00`)
          )[0]
        : null);

    if (chosen) {
      h2022EndDate = chosen.date;
      h2022EndSource = chosen.source;
      warning = {
        h2022EndWarning: chosen.h2022EndWarning,
        h2022DaysUntilEnd: chosen.h2022DaysUntilEnd,
        h2022WarningLabel: chosen.h2022WarningLabel,
      };
      h2022WarningLabel = chosen.h2022WarningLabel;
      if (chosen.h2022EndWarning && chosen.source === 'next_auth') {
        h2022WarningLabel = `${chosen.h2022WarningLabel || 'H2022 ending soon'} (Next_Auth_End_H2022)`;
      }
    } else {
      h2022EndDate = nextAuthEndH2022 || authEnd;
      h2022EndSource = nextAuthEndH2022 ? 'next_auth' : authEnd ? 'authorization' : null;
      warning = buildEndWarning(plan, h2022EndDate);
      h2022WarningLabel = warning.h2022WarningLabel;
    }

    h2022StartDate = nextAuthStartH2022 || authStart;
  }

  // Prefer next T2038 end when present (same pattern as H2022 for Health Net).
  const t2038EndDate =
    plan === 'health_net'
      ? pickMostUrgentEndDate([authEndT2038, nextAuthEndT2038]) || nextAuthEndT2038 || authEndT2038
      : authEndT2038;
  const t2038StartDate =
    plan === 'health_net' ? nextAuthStartT2038 || authStartT2038 : authStartT2038;

  if (plan !== 'health_net') {
    warning = buildEndWarning(plan, h2022EndDate);
    h2022WarningLabel = warning.h2022WarningLabel;
  }

  const first = normalizeText(raw?.Senior_First);
  const last = normalizeText(raw?.Senior_Last);
  const memberName = [first, last].filter(Boolean).join(' ').trim() || 'Member';
  const memberDob = parseDateLoose(raw?.Birth_Date);
  const kaiserH2022RequestedDate = pickKaiserH2022RequestedDate(raw as Record<string, unknown>);
  const kaiserH2022Requested = hasKaiserH2022RequestedSignal(raw as Record<string, unknown>);
  // Kaiser MRN usually lives in MCP_CIN; Medi-Cal CIN may be in MediCal_Number.
  const mrn =
    plan === 'kaiser'
      ? normalizeText(raw?.MRN || raw?.Member_MRN || raw?.MCP_CIN)
      : normalizeText(raw?.MRN || raw?.Member_MRN);
  const mcpCin =
    plan === 'kaiser'
      ? normalizeText(raw?.MediCal_Number || raw?.Medical_Number || raw?.MCP_CIN)
      : normalizeText(raw?.MCP_CIN || raw?.MRN);

  return {
    clientId2: normalizeText(raw?.Client_ID2 || raw?.client_ID2),
    memberFirst: first,
    memberLast: last,
    memberName,
    memberDob,
    mcpCin,
    mrn,
    mco,
    plan,
    calaimStatus: normalizeText(raw?.CalAIM_Status),
    kaiserStatus: normalizeText(raw?.Kaiser_Status),
    kaiserOnHold: isKaiserOnHoldStatus(raw?.Kaiser_Status),
    kaiserUserAssignment: normalizeText(
      raw?.Kaiser_User_Assignment || raw?.Staff_Assigned || raw?.kaiser_user_assignment
    ),
    kaiserH2022Status: normalizeText(raw?.Kaiser_H2022_Status || raw?.kaiser_h2022_status),
    // Caspio field renamed Kaiser_H2022_Established → H2022_Status (keep old keys for cached rows).
    kaiserH2022Established: normalizeText(
      raw?.H2022_Status ||
        raw?.h2022_status ||
        raw?.Kaiser_H2022_Established ||
        raw?.kaiser_h2022_established
    ),
    kaiserH2022EstablishedDate: parseDateLoose(
      raw?.H2022_Status ||
        raw?.h2022_status ||
        raw?.Kaiser_H2022_Established ||
        raw?.kaiser_h2022_established
    ),
    county: normalizeText(raw?.Member_County),
    rcfeName: normalizeText(raw?.RCFE_Name),
    authorizationStartH2022: authStart,
    authorizationEndH2022: authEnd,
    nextAuthStartH2022,
    nextAuthEndH2022,
    h2022StartDate,
    h2022EndDate,
    h2022EndSource,
    authorizationStartT2038: authStartT2038,
    authorizationEndT2038: authEndT2038,
    nextAuthStartT2038,
    nextAuthEndT2038,
    t2038StartDate,
    t2038EndDate,
    kaiserH2022RequestedDate,
    kaiserH2022Requested,
    missingH2022Dates: !h2022StartDate || !h2022EndDate,
    ...warning,
    h2022WarningLabel,
  };
}

async function pullMembersFromCaspio(planScope: PlanScope) {
  const credentials = getCaspioCredentialsFromEnv();
  const token = await getCaspioToken(credentials);
  const table = 'CalAIM_tbl_Members';

  const whereByScope: Record<PlanScope, string[]> = {
    all: [
      "CalAIM_MCO='Kaiser' AND (CalAIM_Status='Authorized' OR CalAIM_Status='H2022')",
      "CalAIM_MCO='Health Net'",
      "CalAIM_MCO='HealthNet'",
    ],
    kaiser: ["CalAIM_MCO='Kaiser' AND (CalAIM_Status='Authorized' OR CalAIM_Status='H2022')"],
    health_net: ["CalAIM_MCO='Health Net'", "CalAIM_MCO='HealthNet'"],
  };

  const clauses = whereByScope[planScope] || whereByScope.all;
  const allRows: Record<string, unknown>[] = [];
  const seen = new Set<string>();

  for (const where of clauses) {
    try {
      const rows = await fetchCaspioRecords(credentials, token, table, where, 1000);
      for (const row of rows || []) {
        const key =
          normalizeText((row as any)?.Client_ID2) ||
          normalizeText((row as any)?.MCP_CIN) ||
          normalizeText((row as any)?.MRN) ||
          JSON.stringify(row);
        if (seen.has(key)) continue;
        seen.add(key);
        allRows.push(row as Record<string, unknown>);
      }
    } catch (error) {
      console.warn(`[h2022-status] Caspio pull failed for where=${where}:`, error);
    }
  }

  // Fallback: broad pull + in-memory plan filter if exact MCO labels returned nothing.
  if (!allRows.length) {
    try {
      const broad = await fetchCaspioRecords(credentials, token, table, "Client_ID2<>''", 1000);
      for (const row of broad || []) {
        const plan = classifyPlan((row as any)?.CalAIM_MCO);
        if (planScope === 'all') {
          if (plan !== 'kaiser' && plan !== 'health_net') continue;
        } else if (plan !== planScope) {
          continue;
        }
        if (plan === 'kaiser' && !isKaiserH2022EligibleStatus((row as any)?.CalAIM_Status)) {
          continue;
        }
        const key =
          normalizeText((row as any)?.Client_ID2) ||
          normalizeText((row as any)?.MCP_CIN) ||
          normalizeText((row as any)?.MRN);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        allRows.push(row as Record<string, unknown>);
      }
    } catch (error) {
      console.warn('[h2022-status] Broad Caspio fallback failed:', error);
    }
  }

  void MEMBER_SELECT_FIELDS;
  return allRows;
}

function escapeCaspioLiteral(value: string) {
  return value.replace(/'/g, "''");
}

/** Single-member Caspio pull by Client_ID2 (avoids full roster refresh). */
async function pullMemberFromCaspio(clientId2: string) {
  const id = normalizeText(clientId2);
  if (!id) return null;

  const credentials = getCaspioCredentialsFromEnv();
  const token = await getCaspioToken(credentials);
  const table = 'CalAIM_tbl_Members';
  const escaped = escapeCaspioLiteral(id);
  const where = /^\d+$/.test(id) ? `Client_ID2=${escaped}` : `Client_ID2='${escaped}'`;

  const rows = await fetchCaspioRecords(credentials, token, table, where, 10);
  if (!rows?.length) return null;
  return rows[0] as Record<string, unknown>;
}

function hasRealRcfeName(rcfeName: unknown) {
  const name = normalizeText(rcfeName);
  return Boolean(name) && !isPlaceholderRcfeName(name);
}

/** CalAIM statuses that should never appear on Kaiser RCFE with no H2022 dates. */
function isRcfeLookupExcludedCalaimStatus(status: unknown) {
  const raw = normalizeText(status)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!raw) return false;
  if (raw.includes('not interested')) return true;
  // "Authorized on hold" only — plain "Authorized" stays eligible.
  if (raw.includes('authorized') && raw.includes('on hold')) return true;
  return false;
}

const normalizeKaiserStatusToken = (status: unknown) =>
  normalizeText(status)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

/**
 * Kaiser_Status values that should never appear on the RCFE / no-H2022 lookup
 * (inactive, on hold, early outreach, or R&B stage — not facility H2022 date work).
 */
function isRcfeLookupExcludedKaiserStatus(status: unknown) {
  if (isKaiserInactiveStatus(status)) return true;
  const raw = normalizeKaiserStatusToken(status);
  if (!raw) return false;
  if (raw.includes('on hold')) return true;
  if (raw.includes('t2038') && raw.includes('received') && raw.includes('first contact')) return true;
  if (raw.includes('t2038') && raw.includes('received') && raw.includes('unreachable')) return true;
  if (raw.includes('requested') && (raw.includes('r and b') || /\brb\b/.test(raw))) {
    return !raw.includes('needed') && !raw.includes('signed');
  }
  return false;
}

/**
 * Kaiser Authorized/H2022 members who still need RCFE / H2022 date work:
 * - missing H2022 start or end (with or without RCFE_Name), or
 * - blank/placeholder RCFE (facility not registered yet) even when dates exist.
 */
function isRcfeMissingH2022Row(row: {
  rcfeName?: string | null;
  missingH2022Dates?: boolean;
  calaimStatus?: string | null;
  kaiserStatus?: string | null;
}) {
  if (!isKaiserH2022EligibleStatus(row.calaimStatus)) return false;
  if (isRcfeLookupExcludedCalaimStatus(row.calaimStatus)) return false;
  if (isRcfeLookupExcludedKaiserStatus(row.kaiserStatus)) return false;
  const missingDates = Boolean(row.missingH2022Dates);
  const noRcfeYet = !hasRealRcfeName(row.rcfeName);
  return missingDates || noRcfeYet;
}

function summarizeRows(
  rows: Array<{
    plan: PlanBucket;
    missingH2022Dates: boolean;
    h2022EndWarning: boolean;
    h2022DaysUntilEnd: number | null;
    kaiserH2022Requested?: boolean;
    kaiserOnHold?: boolean;
    rcfeName?: string | null;
  }>
) {
  const endingSoonKaiser = rows.filter(
    (r) => r.plan === 'kaiser' && r.h2022EndWarning && (r.h2022DaysUntilEnd ?? -1) >= 0
  ).length;
  const endingSoonHealthNet = rows.filter(
    (r) => r.plan === 'health_net' && r.h2022EndWarning && (r.h2022DaysUntilEnd ?? -1) >= 0
  ).length;
  const ended = rows.filter((r) => r.h2022EndWarning && (r.h2022DaysUntilEnd ?? 0) < 0).length;
  const missingDates = rows.filter((r) => r.missingH2022Dates).length;
  const rcfeMissingH2022 = rows.filter((r) => isRcfeMissingH2022Row(r)).length;
  const kaiserH2022Requested = rows.filter((r) => r.plan === 'kaiser' && r.kaiserH2022Requested).length;
  const kaiserOnHold = rows.filter((r) => r.plan === 'kaiser' && r.kaiserOnHold).length;
  return {
    total: rows.length,
    withDates: rows.length - missingDates,
    missingDates,
    rcfeMissingH2022,
    endingSoonKaiser,
    endingSoonHealthNet,
    ended,
    kaiserH2022Requested,
    kaiserOnHold,
  };
}

function sortAuthDateRows(rows: Array<ReturnType<typeof buildMemberRow>>) {
  return [...rows].sort((a, b) => {
    const aMs = a.h2022EndDate ? Date.parse(`${a.h2022EndDate}T00:00:00`) : Number.POSITIVE_INFINITY;
    const bMs = b.h2022EndDate ? Date.parse(`${b.h2022EndDate}T00:00:00`) : Number.POSITIVE_INFINITY;
    if (aMs !== bMs) return aMs - bMs;
    return a.memberLast.localeCompare(b.memberLast) || a.memberFirst.localeCompare(b.memberFirst);
  });
}

function sortRcfeLookupRows(rows: Array<ReturnType<typeof buildMemberRow>>) {
  return [...rows].sort(
    (a, b) => a.memberLast.localeCompare(b.memberLast) || a.memberFirst.localeCompare(b.memberFirst)
  );
}

function rcfeLookupSummary(rows: unknown[]) {
  return {
    total: rows.length,
    rcfeMissingH2022: rows.length,
    kaiser: rows.length,
    healthNet: 0,
  };
}

/**
 * One Caspio pull for the H2022 Status page. Builds both on-screen lists so a
 * global refresh updates every displayed field, including H2022_Status.
 */
async function pullKaiserH2022PageFromCaspio() {
  const rawMembers = await pullMembersFromCaspio('kaiser');
  const mapped = rawMembers
    .map((row) => buildMemberRow(row))
    .filter((row) => row.plan === 'kaiser' && isKaiserH2022EligibleStatus(row.calaimStatus));
  const authRows = sortAuthDateRows(mapped.filter((row) => rowMatchesPlanScope(row, 'kaiser')));
  const rcfeRows = sortRcfeLookupRows(mapped.filter((row) => isRcfeMissingH2022Row(row)));
  return { authRows, rcfeRows };
}

function hasActiveT2038Auth(row: ReturnType<typeof buildMemberRow>, todayMs = startOfLocalDayMs()) {
  const end = row.t2038EndDate;
  if (!end) return false;
  const endMs = Date.parse(`${end}T00:00:00`);
  if (!Number.isFinite(endMs) || endMs < todayMs) return false;
  const start = row.t2038StartDate;
  if (start) {
    const startMs = Date.parse(`${start}T00:00:00`);
    // T2038 not started yet — H2022 may still be needed until then.
    if (Number.isFinite(startMs) && startMs > todayMs) return false;
  }
  return true;
}

/**
 * Kaiser Authorized members stay on the H2022 Status list only while H2022 still needs attention:
 * missing dates, current/ending-soon H2022, ended H2022 with a renewal request, or ended H2022
 * with no active T2038. Once H2022 has ended, nothing is requested, and T2038 is active
 * (e.g. Adrienne Gammage), they drop off on full pull or per-row refresh.
 */
function kaiserStillNeedsH2022(row: ReturnType<typeof buildMemberRow>) {
  const status = normalizeText(row.calaimStatus).toLowerCase();
  if (status === 'h2022') return true;
  if (status !== 'authorized') return false;
  if (row.missingH2022Dates || !row.h2022EndDate) return true;

  const daysUntil = row.h2022DaysUntilEnd;
  // Not ended yet (current or ending soon).
  if (daysUntil === null || daysUntil >= 0) return true;
  // Ended — keep if renewal already requested or there is no active T2038 to replace H2022.
  if (row.kaiserH2022Requested) return true;
  if (!hasActiveT2038Auth(row)) return true;
  return false;
}

function rowMatchesPlanScope(
  row: ReturnType<typeof buildMemberRow>,
  planScope: PlanScope
) {
  if (planScope === 'all') {
    if (row.plan !== 'kaiser' && row.plan !== 'health_net') return false;
  } else if (row.plan !== planScope) {
    return false;
  }
  if (row.plan === 'kaiser') {
    if (!isKaiserH2022EligibleStatus(row.calaimStatus)) return false;
    if (!kaiserStillNeedsH2022(row)) return false;
  }
  return true;
}

const H2022_STATUS_CACHE_COLLECTION = 'h2022_status_cache';
const CACHE_ID_AUTH_DATES = 'kaiser_auth_dates';
const CACHE_ID_RCFE_MISSING = 'kaiser_rcfe_missing_h2022';
const CACHE_CHUNK_SIZE = 150;

type H2022CacheId = typeof CACHE_ID_AUTH_DATES | typeof CACHE_ID_RCFE_MISSING;

const stripUndefinedDeep = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stripUndefinedDeep);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = stripUndefinedDeep(v);
  }
  return out;
};

async function getAdminDb() {
  const adminModule = await import('@/firebase-admin');
  return adminModule.adminDb;
}

async function writeStatusCache(
  adminDb: any,
  cacheId: H2022CacheId,
  payload: {
    rows: unknown[];
    summary: unknown;
    pulledAt: string;
    storedByUid: string;
    storedByEmail: string;
  }
) {
  const rows = (Array.isArray(payload.rows) ? payload.rows : []).map((row) =>
    stripUndefinedDeep(row)
  );
  const metaRef = adminDb.collection(H2022_STATUS_CACHE_COLLECTION).doc(cacheId);
  const chunksRef = metaRef.collection('chunks');
  const oldChunks = await chunksRef.get();
  if (!oldChunks.empty) {
    const deleteBatch = adminDb.batch();
    oldChunks.docs.forEach((d: { ref: unknown }) => deleteBatch.delete(d.ref));
    await deleteBatch.commit();
  }

  const chunks: unknown[][] = [];
  for (let i = 0; i < rows.length; i += CACHE_CHUNK_SIZE) {
    chunks.push(rows.slice(i, i + CACHE_CHUNK_SIZE));
  }

  const batch = adminDb.batch();
  chunks.forEach((chunkRows, idx) => {
    batch.set(chunksRef.doc(String(idx).padStart(4, '0')), {
      index: idx,
      rows: chunkRows,
      rowCount: chunkRows.length,
      updatedAt: new Date(),
    });
  });

  const storedAt = new Date().toISOString();
  batch.set(
    metaRef,
    {
      cacheId,
      summary: stripUndefinedDeep(payload.summary) || null,
      totalRows: rows.length,
      chunkCount: chunks.length,
      pulledAt: payload.pulledAt,
      storedAt,
      lastCaspioRefreshAt: payload.pulledAt,
      storedByUid: payload.storedByUid,
      storedByEmail: payload.storedByEmail,
      updatedAt: new Date(),
    },
    { merge: true }
  );
  await batch.commit();

  return { cacheId, totalRows: rows.length, storedAt, pulledAt: payload.pulledAt };
}

async function readStatusCache(adminDb: any, cacheId: H2022CacheId) {
  const metaRef = adminDb.collection(H2022_STATUS_CACHE_COLLECTION).doc(cacheId);
  const metaSnap = await metaRef.get();
  if (!metaSnap.exists) {
    return { ok: false as const, cacheId, rows: [] as unknown[], meta: null };
  }
  const meta = (metaSnap.data() || {}) as Record<string, unknown>;
  const chunksSnap = await chunksRefOrder(metaRef);
  const rows: unknown[] = [];
  chunksSnap.forEach((d: { data: () => Record<string, unknown> }) => {
    const data = d.data() || {};
    const part = Array.isArray(data.rows) ? (data.rows as unknown[]) : [];
    rows.push(...part);
  });
  const toIso = (value: unknown): string | null => {
    if (!value) return null;
    if (typeof value === 'string') {
      const s = value.trim();
      return s || null;
    }
    if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
    if (typeof value === 'object') {
      const seconds =
        Number((value as { _seconds?: number; seconds?: number })._seconds) ||
        Number((value as { _seconds?: number; seconds?: number }).seconds) ||
        0;
      if (seconds > 0) return new Date(seconds * 1000).toISOString();
      if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
        try {
          const d = (value as { toDate: () => Date }).toDate();
          if (d && Number.isFinite(d.getTime())) return d.toISOString();
        } catch {
          /* ignore */
        }
      }
    }
    return null;
  };

  return {
    ok: true as const,
    cacheId,
    rows,
    meta,
    pulledAt:
      toIso(meta.pulledAt) || toIso(meta.lastCaspioRefreshAt) || toIso(meta.storedAt) || null,
    storedAt: toIso(meta.storedAt) || toIso(meta.updatedAt) || toIso(meta.pulledAt) || null,
    summary: meta.summary || null,
  };
}

async function chunksRefOrder(metaRef: any) {
  try {
    return await metaRef.collection('chunks').orderBy('index', 'asc').get();
  } catch {
    return await metaRef.collection('chunks').get();
  }
}

async function rewriteCacheRows(
  adminDb: any,
  cacheId: H2022CacheId,
  nextRows: unknown[],
  summary: unknown,
  context: AuthContext
) {
  const existing = await readStatusCache(adminDb, cacheId);
  const pulledAt =
    String(existing.meta?.pulledAt || existing.meta?.lastCaspioRefreshAt || '').trim() ||
    new Date().toISOString();
  return writeStatusCache(adminDb, cacheId, {
    rows: nextRows,
    summary,
    pulledAt,
    storedByUid: context.uid,
    storedByEmail: context.email,
  });
}

export async function GET(request: NextRequest) {
  try {
    const authCheck = await requireToolsAccess(request);
    if (!authCheck.ok) {
      return NextResponse.json({ success: false, error: authCheck.error }, { status: authCheck.status });
    }

    const cacheRaw = String(request.nextUrl.searchParams.get('cache') || 'all')
      .trim()
      .toLowerCase();
    const adminDb = await getAdminDb();

    if (cacheRaw === 'auth_dates' || cacheRaw === 'auth' || cacheRaw === CACHE_ID_AUTH_DATES) {
      const cached = await readStatusCache(adminDb, CACHE_ID_AUTH_DATES);
      return NextResponse.json({
        success: true,
        action: 'load_cache',
        cacheId: CACHE_ID_AUTH_DATES,
        source: 'firestore-cache',
        hasCache: cached.ok,
        pulledAt: cached.pulledAt,
        storedAt: cached.storedAt,
        summary: cached.summary || summarizeRows((cached.rows || []) as any),
        rows: cached.rows || [],
      });
    }

    if (
      cacheRaw === 'rcfe_missing' ||
      cacheRaw === 'rcfe' ||
      cacheRaw === CACHE_ID_RCFE_MISSING
    ) {
      const cached = await readStatusCache(adminDb, CACHE_ID_RCFE_MISSING);
      return NextResponse.json({
        success: true,
        action: 'load_cache',
        cacheId: CACHE_ID_RCFE_MISSING,
        source: 'firestore-cache',
        hasCache: cached.ok,
        pulledAt: cached.pulledAt,
        storedAt: cached.storedAt,
        summary: cached.summary || {
          total: (cached.rows || []).length,
          rcfeMissingH2022: (cached.rows || []).length,
        },
        rows: cached.rows || [],
      });
    }

    const [authCache, rcfeCache] = await Promise.all([
      readStatusCache(adminDb, CACHE_ID_AUTH_DATES),
      readStatusCache(adminDb, CACHE_ID_RCFE_MISSING),
    ]);

    return NextResponse.json({
      success: true,
      action: 'load_cache',
      source: 'firestore-cache',
      authDates: {
        hasCache: authCache.ok,
        pulledAt: authCache.pulledAt,
        storedAt: authCache.storedAt,
        summary: authCache.summary || summarizeRows((authCache.rows || []) as any),
        rows: authCache.rows || [],
      },
      rcfeMissing: {
        hasCache: rcfeCache.ok,
        pulledAt: rcfeCache.pulledAt,
        storedAt: rcfeCache.storedAt,
        summary: rcfeCache.summary || {
          total: (rcfeCache.rows || []).length,
          rcfeMissingH2022: (rcfeCache.rows || []).length,
        },
        rows: rcfeCache.rows || [],
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load H2022 status cache.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authCheck = await requireToolsAccess(request);
    if (!authCheck.ok) {
      return NextResponse.json({ success: false, error: authCheck.error }, { status: authCheck.status });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = normalizeText(body?.action || 'pull_h2022_dates').toLowerCase();
    const adminDb = await getAdminDb();
    const persist = String(body?.persist ?? 'true').trim().toLowerCase() !== 'false';

    // Line-by-line refresh for one member.
    if (action === 'pull_member' || action === 'refresh_member') {
      const clientId2 = normalizeText(body?.clientId2 || body?.Client_ID2 || body?.memberId);
      if (!clientId2) {
        return NextResponse.json(
          { success: false, error: 'clientId2 is required for single-member update.' },
          { status: 400 }
        );
      }

      const raw = await pullMemberFromCaspio(clientId2);
      if (!raw) {
        return NextResponse.json(
          {
            success: false,
            error: `No Caspio member found for Client_ID2 ${clientId2}.`,
            clientId2,
          },
          { status: 404 }
        );
      }

      const row = buildMemberRow(raw);
      const eligibleForList = rowMatchesPlanScope(row, 'kaiser');
      const keepOnRcfeLookup =
        row.plan === 'kaiser' && isRcfeMissingH2022Row(row);

      if (persist) {
        try {
          const authCached = await readStatusCache(adminDb, CACHE_ID_AUTH_DATES);
          if (authCached.ok) {
            const id = row.clientId2 || clientId2;
            let nextAuth = (authCached.rows as Array<Record<string, unknown>>).filter(
              (r) => normalizeText(r?.clientId2) !== id
            );
            if (eligibleForList) nextAuth = [...nextAuth, row as unknown as Record<string, unknown>];
            nextAuth.sort((a, b) => {
              const aEnd = String(a?.h2022EndDate || '');
              const bEnd = String(b?.h2022EndDate || '');
              const aMs = aEnd ? Date.parse(`${aEnd}T00:00:00`) : Number.POSITIVE_INFINITY;
              const bMs = bEnd ? Date.parse(`${bEnd}T00:00:00`) : Number.POSITIVE_INFINITY;
              if (aMs !== bMs) return aMs - bMs;
              return (
                String(a?.memberLast || '').localeCompare(String(b?.memberLast || '')) ||
                String(a?.memberFirst || '').localeCompare(String(b?.memberFirst || ''))
              );
            });
            await rewriteCacheRows(
              adminDb,
              CACHE_ID_AUTH_DATES,
              nextAuth,
              summarizeRows(nextAuth as any),
              authCheck.context
            );
          }

          const rcfeCached = await readStatusCache(adminDb, CACHE_ID_RCFE_MISSING);
          if (rcfeCached.ok) {
            const id = row.clientId2 || clientId2;
            let nextRcfe = (rcfeCached.rows as Array<Record<string, unknown>>).filter(
              (r) => normalizeText(r?.clientId2) !== id
            );
            if (keepOnRcfeLookup) nextRcfe = [...nextRcfe, row as unknown as Record<string, unknown>];
            nextRcfe.sort(
              (a, b) =>
                String(a?.memberLast || '').localeCompare(String(b?.memberLast || '')) ||
                String(a?.memberFirst || '').localeCompare(String(b?.memberFirst || ''))
            );
            await rewriteCacheRows(
              adminDb,
              CACHE_ID_RCFE_MISSING,
              nextRcfe,
              {
                total: nextRcfe.length,
                rcfeMissingH2022: nextRcfe.length,
                kaiser: nextRcfe.length,
                healthNet: 0,
              },
              authCheck.context
            );
          }
        } catch (cacheError) {
          console.warn('[h2022-status] Failed to patch Firestore cache after member refresh:', cacheError);
        }
      }

      return NextResponse.json({
        success: true,
        action: 'pull_member',
        source: 'caspio-live',
        pulledAt: new Date().toISOString(),
        clientId2: row.clientId2 || clientId2,
        row,
        eligibleForList,
        keepOnRcfeLookup,
      });
    }

    // H2022 Status page is Kaiser-only (Health Net removed from this tool).
    const planScope: PlanScope = 'kaiser';

    if (
      action === 'pull_rcfe_missing_h2022' ||
      action === 'lookup_rcfe_missing_h2022' ||
      action === 'rcfe_missing_h2022'
    ) {
      const { authRows, rcfeRows } = await pullKaiserH2022PageFromCaspio();
      const rows = rcfeRows;
      const pulledAt = new Date().toISOString();
      const summary = rcfeLookupSummary(rows);
      const authSummary = summarizeRows(authRows);
      let storedAt: string | null = null;
      if (persist) {
        const written = await writeStatusCache(adminDb, CACHE_ID_RCFE_MISSING, {
          rows,
          summary,
          pulledAt,
          storedByUid: authCheck.context.uid,
          storedByEmail: authCheck.context.email,
        });
        await writeStatusCache(adminDb, CACHE_ID_AUTH_DATES, {
          rows: authRows,
          summary: authSummary,
          pulledAt,
          storedByUid: authCheck.context.uid,
          storedByEmail: authCheck.context.email,
        });
        storedAt = written.storedAt;
      }
      return NextResponse.json({
        success: true,
        action: 'pull_rcfe_missing_h2022',
        planScope: 'kaiser',
        source: 'caspio-live',
        pulledAt,
        storedAt,
        summary,
        rows,
        authRows,
        authSummary,
      });
    }

    const { authRows, rcfeRows } = await pullKaiserH2022PageFromCaspio();
    const rows = authRows;
    const pulledAt = new Date().toISOString();
    const summary = summarizeRows(rows);
    const rcfeSummary = rcfeLookupSummary(rcfeRows);
    let storedAt: string | null = null;
    if (persist) {
      const written = await writeStatusCache(adminDb, CACHE_ID_AUTH_DATES, {
        rows,
        summary,
        pulledAt,
        storedByUid: authCheck.context.uid,
        storedByEmail: authCheck.context.email,
      });
      await writeStatusCache(adminDb, CACHE_ID_RCFE_MISSING, {
        rows: rcfeRows,
        summary: rcfeSummary,
        pulledAt,
        storedByUid: authCheck.context.uid,
        storedByEmail: authCheck.context.email,
      });
      storedAt = written.storedAt;
    }

    return NextResponse.json({
      success: true,
      action: 'pull_h2022_dates',
      planScope,
      source: 'caspio-live',
      pulledAt,
      storedAt,
      summary,
      rows,
      rcfeRows,
      rcfeSummary,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to pull H2022 dates.';
    const lower = message.toLowerCase();
    const isFirebaseAuthFailure =
      lower.includes('active two-factor') ||
      lower.includes('auth token') ||
      lower.includes('admin privileges') ||
      lower.includes('authorization bearer') ||
      lower.includes('missing authorization');
    const isCaspioAuthFailure =
      lower.includes('caspio token') ||
      lower.includes('caspio credentials') ||
      lower.includes('access_token');
    return NextResponse.json(
      {
        success: false,
        error: isCaspioAuthFailure
          ? `Caspio auth failed while pulling H2022 dates: ${message}`
          : isFirebaseAuthFailure
            ? `Auth failed: ${message}`
            : message,
      },
      { status: isFirebaseAuthFailure ? 403 : isCaspioAuthFailure ? 502 : 500 }
    );
  }
}
