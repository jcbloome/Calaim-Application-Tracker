import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  SW_ISP_GAS_DAYS_COLLECTION,
  SW_ISP_INVOICES_COLLECTION,
  SW_ISP_INVOICE_LOG_COLLECTION,
  buildInvoiceLogDoc,
  buildSwIspGasDayId,
  mapInvoiceDoc,
  mmDdYyyyToIsoDate,
} from '@/lib/sw-isp-invoice';
import { loadIspApprovalByVisitId } from '@/lib/sw-isp-invoice-approval';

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
    const base = snap.docs.map((d: any) => mapInvoiceDoc(d.id, d.data() || {}));
    // Invoices are only payable once admin has approved the social worker's ISP.
    const approval = await loadIspApprovalByVisitId(
      authz.adminDb,
      base.filter((i: any) => i.status !== 'paid').map((i: any) => i.visitId || i.id)
    );
    const invoices = base.map((i: any) => {
      if (i.status === 'paid') return { ...i, ispApproved: true, ispWorkflowStatus: '' };
      const info = approval.get(i.visitId || i.id);
      return { ...i, ispApproved: Boolean(info?.approved), ispWorkflowStatus: info?.workflowStatus || '' };
    });
    return NextResponse.json({ success: true, invoices, fetchedAt: new Date().toISOString() });
  } catch (error: any) {
    console.error('[api/admin/sw-isp-payments GET]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load invoices') },
      { status: 500 }
    );
  }
}

/** Super admin: mark invoices paid (with the date the social worker was paid), undo, or delete (logged). */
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
      /** Optional note stored in the log when deleting. */
      reason?: string;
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
    if (action !== 'mark_paid' && action !== 'mark_unpaid' && action !== 'delete') {
      return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
    }
    const deleteReason = String(body?.reason || '').trim().slice(0, 300);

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

    // Only invoices whose ISP has been approved by admin can be paid.
    const notApproved = new Set<string>();
    if (action === 'mark_paid') {
      const approval = await loadIspApprovalByVisitId(
        authz.adminDb,
        snaps.filter((s: any) => s.exists).map((s: any) => String(s.data()?.visitId || s.id))
      );
      snaps.forEach((s: any) => {
        if (!s.exists) return;
        if (!approval.get(String(s.data()?.visitId || s.id))?.approved) notApproved.add(s.id);
      });
      if (notApproved.size > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `${notApproved.size} selected invoice${notApproved.size === 1 ? ' is' : 's are'} on hold: the ISP has not been approved by admin yet (or was returned for revisions). Deselect them and try again.`,
            notApprovedIds: Array.from(notApproved),
          },
          { status: 409 }
        );
      }
    }

    // Collect write operations, then commit in chunks (Firestore batches max out at 500 writes).
    const ops: Array<(b: any) => void> = [];
    let updated = 0;
    const missing: string[] = [];
    const nowIso = new Date().toISOString();
    const actor = { uid: authz.uid, email: authz.email, name: authz.name || authz.email };
    const logRef = () => authz.adminDb.collection(SW_ISP_INVOICE_LOG_COLLECTION).doc();

    snaps.forEach((snap: any, idx: number) => {
      if (!snap.exists) {
        missing.push(invoiceIds[idx]);
        return;
      }
      const data = (snap.data() || {}) as Record<string, unknown>;
      const record = mapInvoiceDoc(snap.id, data);
      if (action === 'mark_paid') {
        ops.push((b) =>
          b.set(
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
          )
        );
        ops.push((b) =>
          b.set(logRef(), {
            ...buildInvoiceLogDoc(record as any, 'paid', actor, [`Paid ${paidDate}`, paymentReference].filter(Boolean).join(' · ')),
            createdAt: FieldValue.serverTimestamp(),
          })
        );
      } else if (action === 'mark_unpaid') {
        ops.push((b) =>
          b.set(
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
          )
        );
        ops.push((b) =>
          b.set(logRef(), {
            ...buildInvoiceLogDoc(record as any, 'unpaid', actor, 'Marked unpaid'),
            createdAt: FieldValue.serverTimestamp(),
          })
        );
      } else {
        // delete: the invoice is removed, but a full snapshot stays in the permanent log.
        ops.push((b) =>
          b.set(logRef(), {
            ...buildInvoiceLogDoc(
              record as any,
              'deleted',
              actor,
              [record.status === 'paid' ? 'Deleted while marked paid' : '', deleteReason].filter(Boolean).join(' · ')
            ),
            createdAt: FieldValue.serverTimestamp(),
          })
        );
        ops.push((b) => b.delete(snap.ref));
        // Free the once-per-day gas reimbursement if this invoice was holding it.
        if (record.gasFeeCents > 0 && record.swUid && record.visitDate) {
          const gasRef = authz.adminDb
            .collection(SW_ISP_GAS_DAYS_COLLECTION)
            .doc(buildSwIspGasDayId(record.swUid, record.visitDate));
          ops.push((b) => b.delete(gasRef));
        }
      }
      updated += 1;
    });
    for (let i = 0; i < ops.length; i += 400) {
      const batch = authz.adminDb.batch();
      ops.slice(i, i + 400).forEach((op) => op(batch));
      await batch.commit();
    }

    return NextResponse.json({ success: true, updated, missing });
  } catch (error: any) {
    console.error('[api/admin/sw-isp-payments POST]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to update invoices') },
      { status: 500 }
    );
  }
}
