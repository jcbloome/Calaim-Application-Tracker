import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { splitEmailList } from '@/lib/rcfe-bulk-email-fields';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLLECTION = 'rcfe_bulk_email_additional_logs';

type AdditionalLogEntry = {
  id: string;
  emails: string[];
  note: string;
  listMode: string;
  addedByEmail: string;
  addedByUid: string;
  createdAtIso: string;
};

export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const limitRaw = Number(request.nextUrl.searchParams.get('limit') || 40);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 100) : 40;
    const snap = await authz.adminDb
      .collection(COLLECTION)
      .orderBy('createdAtIso', 'desc')
      .limit(limit)
      .get();

    const entries: AdditionalLogEntry[] = snap.docs.map((doc: { id: string; data: () => Record<string, unknown> }) => {
      const data = doc.data() || {};
      const emailsRaw = Array.isArray(data.emails) ? data.emails : [];
      return {
        id: doc.id,
        emails: emailsRaw
          .map((e: unknown) => String(e || '').trim().toLowerCase())
          .filter(Boolean),
        note: String(data.note || '').trim(),
        listMode: String(data.listMode || '').trim(),
        addedByEmail: String(data.addedByEmail || '').trim(),
        addedByUid: String(data.addedByUid || '').trim(),
        createdAtIso: String(data.createdAtIso || '').trim(),
      };
    });

    return NextResponse.json({ success: true, entries });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load additional email log';
    console.error('[rcfe-bulk-email/additional-log] GET failed:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      emails?: unknown;
      note?: unknown;
      listMode?: unknown;
    };

    const emails = [
      ...new Set(
        (Array.isArray(body.emails)
          ? body.emails.flatMap((value) => splitEmailList(value))
          : splitEmailList(body.emails)
        ).filter(Boolean)
      ),
    ];

    if (!emails.length) {
      return NextResponse.json(
        { success: false, error: 'At least one valid email is required' },
        { status: 400 }
      );
    }

    const note = String(body.note || '').trim();
    const listMode = String(body.listMode || '').trim();
    const createdAtIso = new Date().toISOString();
    const addedByEmail = String(authz.email || '').trim();
    const addedByUid = String(authz.uid || '').trim();
    const ref = await authz.adminDb.collection(COLLECTION).add({
      emails,
      note,
      listMode,
      addedByEmail,
      addedByUid,
      createdAtIso,
      createdAt: createdAtIso,
    });

    return NextResponse.json({
      success: true,
      entry: {
        id: ref.id,
        emails,
        note,
        listMode,
        addedByEmail,
        addedByUid,
        createdAtIso,
      } satisfies AdditionalLogEntry,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to log additional emails';
    console.error('[rcfe-bulk-email/additional-log] POST failed:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
