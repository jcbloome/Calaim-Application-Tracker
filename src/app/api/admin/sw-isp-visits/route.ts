import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  SW_ISP_INVOICES_COLLECTION,
  SW_ISP_VISITS_COLLECTION,
  mapInvoiceDoc,
  mapVisitDoc,
} from '@/lib/sw-isp-invoice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Admin log of social worker ISP visits (who visited which member, and when). Invoice status is informational only. */
export async function GET(req: NextRequest) {
  const authz = await requireAdminApiAuth(req);
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const [visitSnap, invoiceSnap] = await Promise.all([
      authz.adminDb.collection(SW_ISP_VISITS_COLLECTION).orderBy('visitDate', 'desc').limit(3000).get(),
      authz.adminDb.collection(SW_ISP_INVOICES_COLLECTION).limit(3000).get(),
    ]);

    const invoiceStatusByVisitId = new Map<string, string>();
    invoiceSnap.docs.forEach((d: any) => {
      const inv = mapInvoiceDoc(d.id, d.data() || {});
      invoiceStatusByVisitId.set(inv.visitId, inv.status);
    });

    const visits = visitSnap.docs.map((d: any) => {
      const visit = mapVisitDoc(d.id, d.data() || {});
      return { ...visit, invoiceStatus: invoiceStatusByVisitId.get(visit.id) || 'none' };
    });

    return NextResponse.json({ success: true, visits, fetchedAt: new Date().toISOString() });
  } catch (error: any) {
    console.error('[api/admin/sw-isp-visits]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load SW visit log') },
      { status: 500 }
    );
  }
}
