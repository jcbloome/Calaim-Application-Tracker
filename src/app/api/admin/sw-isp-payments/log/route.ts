import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  SW_ISP_INVOICES_COLLECTION,
  SW_ISP_INVOICE_LOG_COLLECTION,
  buildInvoiceLogDoc,
  mapInvoiceDoc,
  mapInvoiceLogDoc,
} from '@/lib/sw-isp-invoice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Super admin: permanent record of every invoice event (submitted / paid / unpaid / deleted). */
export async function GET(req: NextRequest) {
  const authz = await requireAdminApiAuth(req, { requireSuperAdmin: true });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const logCol = authz.adminDb.collection(SW_ISP_INVOICE_LOG_COLLECTION);

    // One-time backfill: invoices submitted before the log existed get a "submitted" entry (idempotent ids).
    try {
      const [logSnap, invoiceSnap] = await Promise.all([
        logCol.where('event', '==', 'submitted').limit(10000).get(),
        authz.adminDb.collection(SW_ISP_INVOICES_COLLECTION).limit(3000).get(),
      ]);
      const logged = new Set<string>(logSnap.docs.map((d: any) => String(d.data()?.invoiceId || '')));
      const adminModule = await import('@/firebase-admin');
      const FieldValue = adminModule.default.firestore.FieldValue;
      const missing = invoiceSnap.docs.filter((d: any) => !logged.has(d.id));
      for (let i = 0; i < missing.length; i += 400) {
        const batch = authz.adminDb.batch();
        missing.slice(i, i + 400).forEach((d: any) => {
          const inv = mapInvoiceDoc(d.id, d.data() || {});
          batch.set(logCol.doc(`backfill_submitted_${d.id}`), {
            ...buildInvoiceLogDoc(inv as any, 'submitted', { uid: inv.swUid, email: inv.swEmail, name: inv.swName }, 'Backfilled from existing invoice'),
            atIso: inv.submittedAtIso || new Date().toISOString(),
            createdAt: FieldValue.serverTimestamp(),
          });
        });
        await batch.commit();
      }
    } catch (backfillErr) {
      console.warn('[api/admin/sw-isp-payments/log] backfill skipped:', backfillErr);
    }

    const snap = await logCol.orderBy('atIso', 'desc').limit(10000).get();
    const entries = snap.docs.map((d: any) => mapInvoiceLogDoc(d.id, d.data() || {}));
    return NextResponse.json({ success: true, entries, fetchedAt: new Date().toISOString() });
  } catch (error: any) {
    console.error('[api/admin/sw-isp-payments/log GET]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load invoice log') },
      { status: 500 }
    );
  }
}
