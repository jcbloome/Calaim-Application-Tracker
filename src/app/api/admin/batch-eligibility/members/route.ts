import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { isMemberDiedCalaimStatus, type BatchEligibilityMember } from '@/lib/batch-eligibility';
import {
  fetchCaspioRecords,
  getCaspioCredentialsFromEnv,
  getCaspioToken,
} from '@/lib/caspio-api-utils';
import { resolveKaiserRegion, stripMrnSeparators } from '@/lib/kaiser-region';
import {
  buildRcfeBulkEmailIndexes,
  extractMemberRcfeEmails,
  extractMemberRcfeName,
  extractMemberRcfeOwner,
  joinRcfeEmails,
  resolveRcfeBulkEmailContact,
} from '@/lib/rcfe-bulk-email-fields';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const PLAN_MCO: Record<string, { cacheMco: string | null; matches: (value: string) => boolean }> = {
  healthnet: {
    cacheMco: 'Health Net',
    matches: (v) => v.includes('health net') || v.includes('healthnet'),
  },
  kaiser: {
    cacheMco: 'Kaiser',
    matches: (v) => v.includes('kaiser'),
  },
  /** Both plans — used only to match 271 decode rows to Caspio (avoids false "not matched"). */
  all: {
    cacheMco: null,
    matches: () => true,
  },
};

const s = (value: unknown) => String(value ?? '').trim();
const first = (...values: unknown[]) => values.map(s).find(Boolean) || '';

/** Normalize Caspio / Firestore birth dates for 271 name+DOB matching. */
const toBirthDateString = (value: unknown): string => {
  if (value == null || value === '') return '';
  if (typeof value === 'object') {
    const anyVal = value as { toDate?: () => Date; _seconds?: number; seconds?: number };
    try {
      if (typeof anyVal.toDate === 'function') {
        const d = anyVal.toDate();
        if (!Number.isNaN(d.getTime())) {
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
      }
      const sec = Number(anyVal._seconds ?? anyVal.seconds ?? 0);
      if (sec > 0) {
        const d = new Date(sec * 1000);
        if (!Number.isNaN(d.getTime())) {
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
      }
    } catch {
      // fall through
    }
  }
  const raw = s(value);
  if (!raw || raw === '[object Object]') return '';
  return raw;
};

/** Members of one plan from the Firestore members cache, for batch eligibility files.
 * Firestore-only — never auto-calls Caspio. Fresh Caspio data is on-demand via
 * POST /api/caspio/members-cache/sync ("Pull latest from Caspio" on the checker page).
 */
export async function GET(req: NextRequest) {
  const adminCheck = await requireAdminApiAuth(req);
  if (!adminCheck.ok) {
    return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
  }
  const planKey = s(req.nextUrl.searchParams.get('plan')).toLowerCase() || 'healthnet';
  const plan = PLAN_MCO[planKey];
  if (!plan) return NextResponse.json({ success: false, error: 'Unknown plan' }, { status: 400 });

  try {
    // Plan-scoped only (Health Net ~1–2k, Kaiser similar). Project only eligibility fields —
    // full cache docs are huge and made Reload/Pull's follow-up load take 30–60s.
    const MEMBER_SELECT = [
      'Client_ID2',
      'client_ID2',
      'Senior_First',
      'memberFirstName',
      'Senior_Last',
      'memberLastName',
      'Birth_Date',
      'memberDob',
      'Sex',
      'Gender',
      'MCP_CIN',
      'MediCal_Number',
      'Medical_Number',
      'MRN',
      'Member_MRN',
      'memberMrn',
      'CalAIM_MCO',
      'CalAIM_Status',
      'caspioCalAIMStatus',
      'Kaiser_Status',
      'Kaiser_ID_Status',
      'kaiserStatus',
      'Member_County',
      'memberCounty',
      'MemberCity',
      'Authorization_Start_Date_T2038',
      'Authorization_End_Date_T2038',
      'Authorization_Start_Date_H2022',
      'Authorization_End_Date_H2022',
      'RCFE_Name',
      'RCFE_Registered_ID',
      'RCFE_Admin_Email',
      'RCFE_Administrator_Email',
      'CalAIM_RCFE_Owner_Email',
      'CalAIM_RCFE_Owner_First',
      'CalAIM_RCFE_Owner_Last',
      'RCFE_Owner_Email',
      'eligibilityPullAt',
      'cachedAt',
      'lastSyncedFromCaspio',
      'deletedFromCaspio',
    ] as const;
    // Plan-scoped equality for the builder list. 271 decode matching uses plan=all on the client
    // so MCO label variants (e.g. "Kaiser Permanente") still match CalAIM_Status.
    const planQuery = plan.cacheMco
      ? adminCheck.adminDb
          .collection('caspio_members_cache')
          .where('CalAIM_MCO', '==', plan.cacheMco)
          .select(...MEMBER_SELECT)
          .limit(5000)
      : adminCheck.adminDb.collection('caspio_members_cache').select(...MEMBER_SELECT).limit(15000);
    const [planSnap, settingsSnap, registrationSnap] = await Promise.all([
      planQuery.get(),
      adminCheck.adminDb.collection('admin-settings').doc('caspio-members-sync').get().catch(() => null),
      // Same registration contacts as RCFE Bulk Email (user + administrator emails).
      adminCheck.adminDb
        .collection('caspio_rcfe_registration_cache')
        .limit(3000)
        .get()
        .catch(() => null),
    ]);

    const indexDocs = planSnap.docs as Array<{ id: string; data: () => Record<string, any> }>;

    const indexRows: Array<Record<string, unknown>> = [];
    for (const doc of indexDocs) {
      const d = doc.data();
      if (d.deletedFromCaspio === true) continue;
      indexRows.push(d);
    }
    let registrationRows: Array<Record<string, unknown>> = registrationSnap
      ? registrationSnap.docs.map((doc: { data: () => Record<string, unknown> }) => doc.data())
      : [];
    // If the Firestore registration cache was never backfilled, pull live Caspio once (best-effort).
    if (!registrationRows.length) {
      try {
        const credentials = getCaspioCredentialsFromEnv();
        const token = await getCaspioToken(credentials);
        const live = await fetchCaspioRecords(
          credentials,
          token,
          'CalAIM_tbl_New_RCFE_Registration',
          '1=1',
          1000
        );
        registrationRows = Array.isArray(live) ? (live as Array<Record<string, unknown>>) : [];
      } catch (regErr) {
        console.warn('[batch-eligibility/members] RCFE registration lookup skipped:', regErr);
      }
    }
    const indexes = buildRcfeBulkEmailIndexes(indexRows, registrationRows);

    let latestSyncMs = 0;
    const members: BatchEligibilityMember[] = [];
    for (const doc of planSnap.docs as Array<{ id: string; data: () => Record<string, any> }>) {
      const d = doc.data();
      if (d.deletedFromCaspio === true) continue;
      const calaimStatusRaw = first(d.CalAIM_Status, d.caspioCalAIMStatus);
      // Keep Member Died in plan=all so 271 decode can match and drop them from results.
      if (planKey !== 'all' && isMemberDiedCalaimStatus(calaimStatusRaw)) continue;
      const mco = s(d.CalAIM_MCO).toLowerCase();
      if (!plan.matches(mco)) continue;
      // Prefer eligibilityPullAt / cachedAt (written by Pull latest) over webhook-only lastSyncedFromCaspio.
      const pullIso = first(d.eligibilityPullAt, d.cachedAt);
      const pullMs = pullIso ? Date.parse(pullIso) : 0;
      const syncedMs =
        (Number.isFinite(pullMs) && pullMs > 0 ? pullMs : 0) ||
        Number(d.lastSyncedFromCaspio?._seconds || d.lastSyncedFromCaspio?.seconds || 0) * 1000;
      if (syncedMs > latestSyncMs) latestSyncMs = syncedMs;
      // Kaiser records keep the Kaiser MRN in MCP_CIN and the Medi-Cal CIN in MediCal_Number.
      const isKaiser = planKey === 'kaiser' || mco.includes('kaiser');
      const mrn = stripMrnSeparators(
        isKaiser || planKey === 'all'
          ? first(d.memberMrn, d.MCP_CIN, d.MRN, d.Member_MRN)
          : first(d.memberMrn, d.MRN, d.Member_MRN)
      );
      const healthPlan = first(d.CalAIM_MCO) || (isKaiser ? 'Kaiser' : '');
      // RCFE_Name + owner (First/Last/Email) + admin/registration contacts — same as RCFE Bulk Email.
      const bulkContact = resolveRcfeBulkEmailContact(d, indexes);
      const directEmails = extractMemberRcfeEmails(d);
      const owner = extractMemberRcfeOwner(d);
      const rcfeName =
        bulkContact.rcfeName ||
        extractMemberRcfeName(d) ||
        first(d.RCFE_Name);
      const rcfeAdminEmail = joinRcfeEmails([
        ...(owner.email ? [owner.email] : []),
        ...bulkContact.emails,
        ...directEmails,
      ]);
      members.push({
        clientId2: first(d.Client_ID2, d.client_ID2, doc.id),
        firstName: first(d.Senior_First, d.memberFirstName),
        lastName: first(d.Senior_Last, d.memberLastName),
        birthDate: toBirthDateString(d.Birth_Date) || toBirthDateString(d.memberDob) || first(d.Birth_Date, d.memberDob),
        sex: first(d.Sex, d.Gender).toUpperCase().slice(0, 1),
        medicalId: isKaiser
          ? first(d.MediCal_Number, d.Medical_Number)
          : first(d.MCP_CIN, d.MediCal_Number, d.Medical_Number),
        mrn,
        region: isKaiser
          ? resolveKaiserRegion({ county: d.Member_County || d.memberCounty, city: d.MemberCity, mrn })
          : '',
        healthPlan,
        calaimStatus: calaimStatusRaw || '(no status)',
        kaiserStatus: first(d.Kaiser_Status, d.Kaiser_ID_Status, d.kaiserStatus),
        authStartT2038: first(d.Authorization_Start_Date_T2038),
        authEndT2038: first(d.Authorization_End_Date_T2038),
        authStartH2022: first(d.Authorization_Start_Date_H2022),
        authEndH2022: first(d.Authorization_End_Date_H2022),
        county: first(d.Member_County, d.memberCounty),
        rcfeName,
        rcfeAdminEmail,
        rcfeOwnerFirst: owner.first,
        rcfeOwnerLast: owner.last,
        rcfeOwnerEmail: owner.email,
      });
    }
    members.sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
    const settings = settingsSnap?.exists ? (settingsSnap.data() as Record<string, any>) : {};
    const pullByPlan = (settings?.eligibilityLastPullByPlan || {}) as Record<string, string>;
    const planPullIso = String(pullByPlan[planKey] || '').trim();
    const planPullMs = planPullIso ? Date.parse(planPullIso) : 0;
    const lastPulledMs = Math.max(latestSyncMs, Number.isFinite(planPullMs) ? planPullMs : 0);
    return NextResponse.json({
      success: true,
      members,
      /** When this plan was last pulled from Caspio (eligibility Pull latest / cache write). */
      lastSyncedIso: lastPulledMs ? new Date(lastPulledMs).toISOString() : null,
      lastPulledAt: planPullIso || (lastPulledMs ? new Date(lastPulledMs).toISOString() : null),
    });
  } catch (error: any) {
    console.error('[batch-eligibility/members] failed', error);
    return NextResponse.json({ success: false, error: error?.message || 'Failed to load members' }, { status: 500 });
  }
}
