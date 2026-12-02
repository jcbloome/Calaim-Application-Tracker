import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  getCaspioCredentialsFromEnv,
  getCaspioToken,
  normalizeCaspioBlankValue,
} from '@/lib/caspio-api-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Light plan-scoped pull for eligibility — keep well under App Hosting limits. */
export const maxDuration = 120;

const MEMBERS_TABLE = 'CalAIM_tbl_Members';
const CACHE_COLLECTION = 'caspio_members_cache';
const SETTINGS_COLLECTION = 'admin-settings';
const SETTINGS_DOC_ID = 'caspio-members-sync';
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
/** Slim docs → larger batches stay under Firestore commit size. */
const FIRESTORE_BATCH_LIMIT = 250;

const PLAN_MCO: Record<string, string> = {
  healthnet: 'Health Net',
  kaiser: 'Kaiser',
};

/**
 * Only fields the eligibility checker needs. Writing full Caspio rows (~100+ columns)
 * made Pull latest take 60–90s and hit the browser abort timer.
 */
const CACHE_WRITE_KEYS = [
  'Client_ID2',
  'Senior_First',
  'Senior_Last',
  'Birth_Date',
  'Sex',
  'Gender',
  'MCP_CIN',
  'MediCal_Number',
  'Medical_Number',
  'MRN',
  'Member_MRN',
  'CalAIM_MCO',
  'CalAIM_Status',
  'Kaiser_Status',
  'Kaiser_ID_Status',
  'Member_County',
  'MemberCity',
  'Authorization_Start_Date_T2038',
  'Authorization_End_Date_T2038',
  'Authorization_Start_Date_H2022',
  'Authorization_End_Date_H2022',
  'RCFE_Name',
  'RCFE_Admin_Email',
  'RCFE_Administrator_Email',
  'CalAIM_RCFE_Owner_Email',
  'RCFE_Owner_Email',
] as const;

function pickEligibilityFields(raw: Record<string, unknown>, mco: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of CACHE_WRITE_KEYS) {
    if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim() !== '') {
      out[key] = raw[key];
    }
  }
  const clientId2 = String(raw.Client_ID2 || raw.client_ID2 || '').trim();
  if (clientId2) out.Client_ID2 = clientId2;
  out.CalAIM_MCO = String(raw.CalAIM_MCO || mco).trim() || mco;
  // Normalized aliases used by the members list mapper.
  if (out.Senior_First) out.memberFirstName = out.Senior_First;
  if (out.Senior_Last) out.memberLastName = out.Senior_Last;
  if (out.Birth_Date) out.memberDob = out.Birth_Date;
  if (out.Member_County) out.memberCounty = out.Member_County;
  return out;
}

/**
 * CalAIM_tbl_Members has no Date_Modified. Do not use q.select — several select aliases
 * 400 and the fallback to full-row payloads made upserts take ~90s.
 */
async function fetchPlanMembers(params: {
  accessToken: string;
  baseUrl: string;
  mco: string;
}): Promise<any[]> {
  const { accessToken, baseUrl, mco } = params;
  const escaped = mco.replace(/'/g, "''");
  const where = `CalAIM_MCO='${escaped}'`;

  const results: any[] = [];
  for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber += 1) {
    const sp = new URLSearchParams();
    sp.set('q.where', where);
    sp.set('q.pageSize', String(PAGE_SIZE));
    sp.set('q.pageNumber', String(pageNumber));
    const url = `${baseUrl}/integrations/rest/v3/tables/${MEMBERS_TABLE}/records?${sp.toString()}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Caspio fetch failed (${res.status}): ${String(text || res.statusText).slice(0, 300)}`);
    }
    const data = (await res.json().catch(() => ({}))) as any;
    const page = Array.isArray(data?.Result) ? data.Result : [];
    results.push(...page.map((row: Record<string, unknown>) => normalizeCaspioBlankValue(row)));
    if (page.length < PAGE_SIZE) break;
  }
  return results;
}

/**
 * Light on-demand Caspio → Firestore pull for Batch Eligibility only.
 * Skips the heavy members-cache sync (app propagation, activity flood, RCFE maps, schema refresh).
 */
export async function POST(req: NextRequest) {
  const started = Date.now();
  const authz = await requireAdminApiAuth(req);
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const planKey = String(body?.plan || 'healthnet').trim().toLowerCase();
    const mco = PLAN_MCO[planKey];
    if (!mco) {
      return NextResponse.json({ success: false, error: 'Unknown plan' }, { status: 400 });
    }
    const adminDb = authz.adminDb;
    const settingsRef = adminDb.collection(SETTINGS_COLLECTION).doc(SETTINGS_DOC_ID);
    const settingsSnap = await settingsRef.get();
    const settings = (settingsSnap.exists ? settingsSnap.data() : {}) as Record<string, any>;
    const pullByPlan = (settings?.eligibilityLastPullByPlan || {}) as Record<string, string>;

    const credentials = getCaspioCredentialsFromEnv();
    const accessToken = await getCaspioToken(credentials);
    const fetchStarted = Date.now();
    const rawMembers = await fetchPlanMembers({
      accessToken,
      baseUrl: credentials.baseUrl,
      mco,
    });
    const fetchMs = Date.now() - fetchStarted;

    const now = new Date();
    const nowIso = now.toISOString();
    let upserted = 0;
    let skippedMissingId = 0;
    const writeStarted = Date.now();

    const pendingCommits: Promise<unknown>[] = [];
    const flushCommits = async () => {
      if (!pendingCommits.length) return;
      await Promise.all(pendingCommits.splice(0, pendingCommits.length));
    };
    for (let i = 0; i < rawMembers.length; i += FIRESTORE_BATCH_LIMIT) {
      const slice = rawMembers.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = adminDb.batch();
      for (const raw of slice) {
        const clientId2 = String(raw?.Client_ID2 || raw?.client_ID2 || '').trim();
        if (!clientId2) {
          skippedMissingId += 1;
          continue;
        }
        const slim = pickEligibilityFields(raw as Record<string, unknown>, mco);
        const docRef = adminDb.collection(CACHE_COLLECTION).doc(clientId2);
        batch.set(
          docRef,
          {
            ...slim,
            cachedAt: nowIso,
            lastSyncedFromCaspio: FieldValue.serverTimestamp(),
            eligibilityPullAt: nowIso,
            eligibilityPullPlan: planKey,
          },
          { merge: true }
        );
        upserted += 1;
      }
      pendingCommits.push(batch.commit());
      // Cap concurrent commits so we don't overwhelm Firestore.
      if (pendingCommits.length >= 4) await flushCommits();
    }
    await flushCommits();
    const writeMs = Date.now() - writeStarted;

    await settingsRef.set(
      {
        eligibilityLastPullByPlan: {
          ...(pullByPlan || {}),
          [planKey]: nowIso,
        },
        eligibilityLastPullSummary: {
          plan: planKey,
          mco,
          mode: 'full-plan',
          since: null,
          fetched: rawMembers.length,
          upserted,
          skippedMissingId,
          fetchMs,
          writeMs,
          totalMs: Date.now() - started,
          at: nowIso,
        },
      },
      { merge: true }
    );

    console.log(
      `[batch-eligibility/pull-caspio] ok plan=${planKey} fetched=${rawMembers.length} upserted=${upserted} fetchMs=${fetchMs} writeMs=${writeMs} totalMs=${Date.now() - started}`
    );

    return NextResponse.json({
      success: true,
      plan: planKey,
      mco,
      mode: 'full-plan',
      since: null,
      fetched: rawMembers.length,
      upserted,
      skippedMissingId,
      lastPulledAt: nowIso,
      timing: { fetchMs, writeMs, totalMs: Date.now() - started },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to pull members from Caspio';
    console.error('[batch-eligibility/pull-caspio]', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
