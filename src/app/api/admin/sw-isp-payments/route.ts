import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { SW_ISP_INVOICES_COLLECTION, mapInvoiceDoc, mmDdYyyyToIsoDate } from '@/lib/sw-isp-invoice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Super admin: all social worker ISP invoices (member, visit date, amount, paid status). */
export async function GET(req: NextRequest) {
  const authz = await requireAdminApiAuth(req, { requireSuperAdmin: true });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const snap = await authz.adminDb
      .collection(SW_ISP_INVOICES_COLLECTION)
      .orderBy('visitDate', 'desc')
      .limit(3000)
      .get();
    const invoices = snap.docs.map((d: any) => mapInvoiceDoc(d.id, d.data() || {}));
    return NextResponse.json({ success: true, invoices, fetchedAt: new Date().toISOString() });
  } catch (error: any) {
    console.error('[api/admin/sw-isp-payments GET]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load invoices') },
      { status: 500 }
    );
  }
}

/** Super admin: mark invoices paid (with the date the social worker was paid) or undo. */
export async function POST(req: NextRequest) {
  const authz = await requireAdminApiAuth(req, { requireSuperAdmin: true });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      invoiceIds?: unknown;
      action?: string;
      paidDate?: string;
      paymentReference?: string;
    };
    const invoiceIds = Array.isArray(body?.invoiceIds)
      ? Array.from(new Set(body.invoiceIds.map((id) => String(id || '').trim()).filter(Boolean)))
      : [];
    if (invoiceIds.length === 0) {
      return NextResponse.json({ success: false, error: 'No invoices selected' }, { status: 400 });
    }
    if (invoiceIds.length > 400) {
      return NextResponse.json({ success: false, error: 'Select 400 invoices or fewer at a time' }, { status: 400 });
    }
    const action = String(body?.action || '').trim();
    if (action !== 'mark_paid' && action !== 'mark_unpaid') {
      return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
    }

    let paidDate = '';
    if (action === 'mark_paid') {
      paidDate = mmDdYyyyToIsoDate(body?.paidDate);
      if (!paidDate) {
        return NextResponse.json({ success: false, error: 'A valid paid date is required' }, { status: 400 });
      }
    }
    const paymentReference = String(body?.paymentReference || '').trim().slice(0, 200);

    const adminModule = await import('@/firebase-admin');
    const FieldValue = adminModule.default.firestore.FieldValue;
    const refs = invoiceIds.map((id) => authz.adminDb.collection(SW_ISP_INVOICES_COLLECTION).doc(id));
    const snaps = await authz.adminDb.getAll(...refs);

    const batch = authz.adminDb.batch();
    let updated = 0;
    const missing: string[] = [];
    const nowIso = new Date().toISOString();
    snaps.forEach((snap: any, idx: number) => {
      if (!snap.exists) {
        missing.push(invoiceIds[idx]);
        return;
      }
      if (action === 'mark_paid') {
        batch.set(
          snap.ref,
          {
            status: 'paid',
            paidDate,
            paidAtIso: nowIso,
            paidByName: authz.name || authz.email,
            paidByEmail: authz.email,
            paymentReference,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        batch.set(
          snap.ref,
          {
            status: 'submitted',
            paidDate: '',
            paidAtIso: '',
            paidByName: '',
            paidByEmail: '',
            paymentReference: '',
            unpaidAtIso: nowIso,
            unpaidByEmail: authz.email,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      updated += 1;
    });
    if (updated > 0) await batch.commit();

    return NextResponse.json({ success: true, updated, missing });
  } catch (error: any) {
    console.error('[api/admin/sw-isp-payments POST]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to update invoices') },
      { status: 500 }
    );
  }
}
