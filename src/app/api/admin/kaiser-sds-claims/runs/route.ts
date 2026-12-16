import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  KAISER_SDS_CLAIM_RUNS_COLLECTION,
  saveKaiserSdsEdiFileLog,
  toKaiserSdsEdiFileLogEntry,
  type KaiserSdsEdiFileClaim,
  type KaiserSdsEdiFileSource,
} from '@/lib/kaiser-sds-edi-file-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
    return NextResponse.json({ success: true, runs });
  } catch (error: any) {
    console.error('[kaiser-sds-claims/runs GET]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load SDS claim runs.') },
      { status: 500 }
    );
  }
}
