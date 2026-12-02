import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  getCaspioCredentialsFromEnv,
  getCaspioToken,
  normalizeCaspioBlankValue,
  transformCaspioMember,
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
const MAX_PAGES = 10;
const FIRESTORE_BATCH_LIMIT = 100;

const PLAN_MCO: Record<string, string> = {
  healthnet: 'Health Net',
  kaiser: 'Kaiser',
};

/** Eligibility-needed columns only — keeps Caspio payloads small. */
const ELIGIBILITY_SELECT = [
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
  'Date_Modified',
].join(',');

function toCaspioDate(d: Date): string {
  // Caspio Date_Modified comparisons use ISO-like strings.
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

async function fetchPlanMembers(params: {
  accessToken: string;
  baseUrl: string;
  mco: string;
  since: Date | null;
}): Promise<any[]> {
  const { accessToken, baseUrl, mco, since } = params;
  const escaped = mco.replace(/'/g, "''");
  const parts = [`CalAIM_MCO='${escaped}'`];
  if (since) parts.push(`Date_Modified>'${toCaspioDate(since)}'`);
  const where = parts.join(' AND ');

  const results: any[] = [];
  for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber += 1) {
    const attempt = async (includeSelect: boolean) => {
      const sp = new URLSearchParams();
      sp.set('q.where', where);
      sp.set('q.pageSize', String(PAGE_SIZE));
      sp.set('q.pageNumber', String(pageNumber));
      if (includeSelect) sp.set('q.select', ELIGIBILITY_SELECT);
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
        return { ok: false as const, status: res.status, text };
      }
      const data = (await res.json().catch(() => ({}))) as any;
      const page = Array.isArray(data?.Result) ? data.Result : [];
      return { ok: true as const, page };
    };

    let res = await attempt(true);
    if (!res.ok && (res.status === 400 || /invalid column|bad request/i.test(res.text || ''))) {
      res = await attempt(false);
    }
    if (!res.ok) {
      throw new Error(`Caspio fetch failed (${res.status}): ${String(res.text || '').slice(0, 240)}`);
    }
    results.push(...res.page.map((row: Record<string, unknown>) => normalizeCaspioBlankValue(row)));
    if (res.page.length < PAGE_SIZE) break;
  }
  return results;
}

/**
 * Light on-demand Caspio → Firestore pull for Batch Eligibility only.
 * Skips the heavy members-cache sync (app propagation, activity flood, RCFE maps, schema refresh).
 */
export async function POST(req: NextRequest) {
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
    const forceFull = String(body?.mode || '').trim().toLowerCase() === 'full';

    const adminDb = authz.adminDb;
    const settingsRef = adminDb.collection(SETTINGS_COLLECTION).doc(SETTINGS_DOC_ID);
    const settingsSnap = await settingsRef.get();
    const settings = (settingsSnap.exists ? settingsSnap.data() : {}) as Record<string, any>;
    const pullByPlan = (settings?.eligibilityLastPullByPlan || {}) as Record<string, string>;
    const lastPullRaw = String(pullByPlan[planKey] || settings?.lastManualSyncAt || settings?.lastSyncAt || '').trim();
    const lastPullAt = !forceFull && lastPullRaw ? new Date(lastPullRaw) : null;
    const since =
      lastPullAt && !Number.isNaN(lastPullAt.getTime())
        ? // Re-pull a small overlap window so edge edits are not missed.
          new Date(lastPullAt.getTime() - 5 * 60 * 1000)
        : null;

    const credentials = getCaspioCredentialsFromEnv();
    const accessToken = await getCaspioToken(credentials);
    const rawMembers = await fetchPlanMembers({
      accessToken,
      baseUrl: credentials.baseUrl,
      mco,
      since,
    });

    const now = new Date();
    const nowIso = now.toISOString();
    let upserted = 0;
    let skippedMissingId = 0;

    for (let i = 0; i < rawMembers.length; i += FIRESTORE_BATCH_LIMIT) {
      const slice = rawMembers.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = adminDb.batch();
      for (const raw of slice) {
        const clientId2 = String(raw?.Client_ID2 || raw?.client_ID2 || '').trim();
        if (!clientId2) {
          skippedMissingId += 1;
          continue;
        }
        const normalized = normalizeCaspioBlankValue(raw);
        const transformed = normalizeCaspioBlankValue(transformCaspioMember(normalized as any));
        const docRef = adminDb.collection(CACHE_COLLECTION).doc(clientId2);
        batch.set(
          docRef,
          {
            ...normalized,
            ...transformed,
            Client_ID2: clientId2,
            CalAIM_MCO: String(normalized?.CalAIM_MCO || mco).trim() || mco,
            cachedAt: nowIso,
            lastSyncedFromCaspio: FieldValue.serverTimestamp(),
            eligibilityPullAt: nowIso,
            eligibilityPullPlan: planKey,
          },
          { merge: true }
        );
        upserted += 1;
      }
      await batch.commit();
    }

    await settingsRef.set(
      {
        eligibilityLastPullByPlan: {
          ...(pullByPlan || {}),
          [planKey]: nowIso,
        },
        eligibilityLastPullSummary: {
          plan: planKey,
          mco,
          mode: since ? 'incremental' : 'full-plan',
          since: since ? since.toISOString() : null,
          fetched: rawMembers.length,
          upserted,
          skippedMissingId,
          at: nowIso,
        },
      },
      { merge: true }
    );

    return NextResponse.json({
      success: true,
      plan: planKey,
      mco,
      mode: since ? 'incremental' : 'full-plan',
      since: since ? since.toISOString() : null,
      fetched: rawMembers.length,
      upserted,
      skippedMissingId,
      lastPulledAt: nowIso,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to pull members from Caspio';
    console.error('[batch-eligibility/pull-caspio]', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
