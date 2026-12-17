import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { getCaspioCredentialsFromEnv, getCaspioToken } from '@/lib/caspio-api-utils';
import { CONNECTIONS_CLAIM_SUBMIT_TABLE } from '@/lib/kaiser-t2038-connections-claim-submit';
import {
  applyStep3CaspioEnrichment,
  isClaimStatusSubmitted,
  KAISER_SDS_CLAIM_RUNS_COLLECTION,
  markKaiserSdsEdiFileLogStep3Complete,
  saveKaiserSdsEdiFileLog,
  toKaiserSdsEdiFileLogEntry,
  type KaiserSdsEdiFileClaim,
  type KaiserSdsEdiFileLogEntry,
  type KaiserSdsEdiFileSource,
} from '@/lib/kaiser-sds-edi-file-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function fetchSubmittedClaimPkIds(pkIds: string[]): Promise<Set<string>> {
  const submitted = new Set<string>();
  const unique = [...new Set(pkIds.map((id) => String(id || '').trim()).filter((id) => /^\d+$/.test(id)))];
  if (!unique.length) return submitted;
  try {
    const credentials = getCaspioCredentialsFromEnv();
    const token = await getCaspioToken(credentials);
    for (let i = 0; i < unique.length; i += 100) {
      const chunk = unique.slice(i, i + 100);
      const params = new URLSearchParams();
      params.set('q.where', `PK_ID IN (${chunk.join(',')})`);
      params.set('q.limit', '1000');
      const url = `${credentials.baseUrl}/integrations/rest/v3/tables/${CONNECTIONS_CLAIM_SUBMIT_TABLE}/records?${params.toString()}`;
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) continue;
      const json = (await response.json().catch(() => ({}))) as {
        Result?: Array<Record<string, unknown>>;
      };
      for (const row of json.Result || []) {
        const pkId = String(row.PK_ID || '').trim();
        if (pkId && isClaimStatusSubmitted(row.Claim_Status)) submitted.add(pkId);
      }
    }
  } catch (error) {
    console.warn('[kaiser-sds-claims/runs] Caspio Step 3 enrichment failed', error);
  }
  return submitted;
}

async function enrichRunsWithStep3Status(
  adminDb: any,
  runs: KaiserSdsEdiFileLogEntry[]
): Promise<KaiserSdsEdiFileLogEntry[]> {
  const pkIds = runs.flatMap((run) =>
    (run.claims || [])
      .map((claim) => String(claim.caspioClaimPkId || '').trim())
      .filter(Boolean)
  );
  const submittedPkIds = await fetchSubmittedClaimPkIds(pkIds);
  const enriched = runs.map((run) => applyStep3CaspioEnrichment(run, submittedPkIds));

  // Persist Step 3 done for older batches that were already Claim Submitted in Caspio.
  await Promise.all(
    enriched.map(async (run) => {
      if (run.step3CompletedAt || !run.step3Complete || !(run.step3PkCount || 0)) return;
      try {
        await markKaiserSdsEdiFileLogStep3Complete(adminDb, {
          fileLogId: run.id,
          actorName: 'Caspio (inferred)',
          actorEmail: '',
          completedAt: new Date().toISOString(),
        });
      } catch {
        // Non-fatal — UI still greys from step3Complete enrichment.
      }
    })
  );

  return enriched.map((run) =>
    run.step3CompletedAt || !run.step3Complete
      ? run
      : {
          ...run,
          step3CompletedAt: run.step3CompletedAt || new Date().toISOString(),
          step3CompletedByName: run.step3CompletedByName || 'Caspio (inferred)',
        }
  );
}

/** Log a downloaded Kaiser SDS 837P batch, including the generated file. */
export async function POST(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const sourceRaw = String(body.source || 'sds_claims').trim();
    const source: KaiserSdsEdiFileSource = sourceRaw === 'claim_audit' ? 'claim_audit' : 'sds_claims';
    const edi = String(body.edi || '');
    const claims = Array.isArray(body.claims)
      ? (body.claims as Array<Partial<KaiserSdsEdiFileClaim>>)
      : Array.isArray(body.clientIds)
        ? (body.clientIds as unknown[]).map((id) => ({
            patientControlNumber: String(id || '').trim(),
            clientId2: String(id || '').trim(),
          }))
        : [];

    const { adminDb } = await import('@/firebase-admin');
    const run = await saveKaiserSdsEdiFileLog(adminDb, {
      source,
      action: String(body.action || 'sds_page').trim(),
      fileName: String(body.fileName || '').trim(),
      edi,
      serviceDate: String(body.serviceDate || '').trim(),
      skippedCount: Number(body.skippedCount) || 0,
      claims,
      createdByEmail: authz.email || '',
      createdByName: authz.name || '',
    });
    return NextResponse.json({ success: true, run });
  } catch (error: any) {
    console.error('[kaiser-sds-claims/runs POST]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to log SDS claim run.') },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const { adminDb } = await import('@/firebase-admin');
    const id = String(request.nextUrl.searchParams.get('id') || '').trim();
    if (id) {
      const snap = await adminDb.collection(KAISER_SDS_CLAIM_RUNS_COLLECTION).doc(id).get();
      if (!snap.exists) {
        return NextResponse.json({ success: false, error: 'Generated file log not found.' }, { status: 404 });
      }
      const run = toKaiserSdsEdiFileLogEntry(snap.id, snap.data() as Record<string, unknown>, {
        includeEdi: true,
      });
      if (!run.edi) {
        return NextResponse.json(
          { success: false, error: 'This older log entry did not store the generated 837P file.' },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, run });
    }

    const limit = Math.min(100, Math.max(1, Number(request.nextUrl.searchParams.get('limit')) || 40));
    const snap = await adminDb
      .collection(KAISER_SDS_CLAIM_RUNS_COLLECTION)
      .orderBy('createdAtIso', 'desc')
      .limit(limit)
      .get();
    const runs = snap.docs.map((doc) =>
      toKaiserSdsEdiFileLogEntry(doc.id, doc.data() as Record<string, unknown>)
    );
    const enriched = await enrichRunsWithStep3Status(adminDb, runs);
    return NextResponse.json({ success: true, runs: enriched });
  } catch (error: any) {
    console.error('[kaiser-sds-claims/runs GET]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load SDS claim runs.') },
      { status: 500 }
    );
  }
}
