import { NextRequest, NextResponse } from 'next/server';
import { requireStaffOrSocialWorkerApiAuth } from '@/lib/admin-api-auth';
import {
  SW_ISP_GAS_DAYS_COLLECTION,
  SW_ISP_EXTRA_HOUR_FEE_CENTS,
  SW_ISP_GAS_FEE_CENTS,
  SW_ISP_INVOICES_COLLECTION,
  SW_ISP_INVOICE_LOG_COLLECTION,
  SW_ISP_VISITS_COLLECTION,
  SW_ISP_VISIT_FEE_CENTS,
  SW_ISP_VISIT_HOURS,
  buildInvoiceLogDoc,
  buildSwIspGasDayId,
  mapInvoiceDoc,
  mapVisitDoc,
  normalizeSwIspExtraHours,
} from '@/lib/sw-isp-invoice';
import { loadIspApprovalByVisitId } from '@/lib/sw-isp-invoice-approval';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

class InvoiceError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Social worker's own invoices + visits that still need an invoice. */
export async function GET(req: NextRequest) {
  const authz = await requireStaffOrSocialWorkerApiAuth(req);
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  if (!authz.isSocialWorker) {
    return NextResponse.json({ success: false, error: 'Social worker access required' }, { status: 403 });
  }

  try {
    const { adminDb, uid } = authz;
    const [invoiceSnap, visitSnap] = await Promise.all([
      adminDb.collection(SW_ISP_INVOICES_COLLECTION).where('swUid', '==', uid).limit(1000).get(),
      adminDb.collection(SW_ISP_VISITS_COLLECTION).where('swUid', '==', uid).limit(1000).get(),
    ]);

    const invoiceDocs = invoiceSnap.docs.map((d: any) => mapInvoiceDoc(d.id, d.data() || {}));
    // An invoice is only payable once admin has approved the ISP (it stays on hold if the ISP is returned).
    const approval = await loadIspApprovalByVisitId(
      adminDb,
      invoiceDocs.filter((i: any) => i.status !== 'paid').map((i: any) => i.visitId || i.id)
    );
    const invoices = invoiceDocs
      .map((i: any) => ({
        ...i,
        ispApproved: i.status === 'paid' ? true : Boolean(approval.get(i.visitId || i.id)?.approved),
      }))
      .sort((a: any, b: any) => (b.visitDate || '').localeCompare(a.visitDate || '') || b.submittedAtIso.localeCompare(a.submittedAtIso));
    const invoicedVisitIds = new Set(invoices.map((i: any) => i.visitId));

    const pendingVisits = visitSnap.docs
      .map((d: any) => mapVisitDoc(d.id, d.data() || {}))
      .filter((v: any) => !invoicedVisitIds.has(v.id))
      .sort((a: any, b: any) => (b.visitDate || '').localeCompare(a.visitDate || ''));

    const gasDates = Array.from(new Set(pendingVisits.map((v: any) => v.visitDate).filter(Boolean)));
    const gasLockSnaps = await Promise.all(
      gasDates.map((date) => adminDb.collection(SW_ISP_GAS_DAYS_COLLECTION).doc(buildSwIspGasDayId(uid, date as string)).get())
    );
    const gasAlreadyBilled = new Set<string>();
    gasDates.forEach((date, idx) => {
      if (gasLockSnaps[idx].exists) gasAlreadyBilled.add(date as string);
    });

    return NextResponse.json({
      success: true,
      rates: {
        visitHours: SW_ISP_VISIT_HOURS,
        visitFeeCents: SW_ISP_VISIT_FEE_CENTS,
        gasFeeCents: SW_ISP_GAS_FEE_CENTS,
        extraHourFeeCents: SW_ISP_EXTRA_HOUR_FEE_CENTS,
      },
      invoices,
      pendingVisits: pendingVisits.map((v: any) => ({
        ...v,
        gasEligible: !gasAlreadyBilled.has(v.visitDate),
      })),
    });
  } catch (error: any) {
    console.error('[api/sw/isp-invoices GET]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load invoices') },
      { status: 500 }
    );
  }
}

/** Submit an invoice for one ISP visit: $70 visit ($35/hour x 2) + $20 gas (gas only once per social worker per day). */
export async function POST(req: NextRequest) {
  const authz = await requireStaffOrSocialWorkerApiAuth(req);
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  if (!authz.isSocialWorker) {
    return NextResponse.json({ success: false, error: 'Social worker access required' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      visitId?: string;
      attest?: boolean;
      notes?: string;
      /** true = a super admin approved extra time for this visit. */
      extraTimeApproved?: boolean;
      /** 1 or 2 extra hours (only used when extraTimeApproved is true). */
      extraHours?: number;
      /** Name of the super admin who approved the extra time. */
      extraApprovedBy?: string;
    };
    const visitId = String(body?.visitId || '').trim();
    if (!visitId) {
      return NextResponse.json({ success: false, error: 'Missing visitId' }, { status: 400 });
    }
    if (body?.attest !== true) {
      return NextResponse.json(
        { success: false, error: 'You must confirm the visit was completed before submitting an invoice.' },
        { status: 400 }
      );
    }
    const notes = String(body?.notes || '').trim().slice(0, 1000);
    const extraTimeApproved = body?.extraTimeApproved === true;
    const extraHours = extraTimeApproved ? normalizeSwIspExtraHours(body?.extraHours) : 0;
    if (extraTimeApproved && extraHours === 0) {
      return NextResponse.json(
        { success: false, error: 'Choose 1 or 2 extra hours that were approved by a super admin.' },
        { status: 400 }
      );
    }
    const extraApprovedBy = extraTimeApproved ? String(body?.extraApprovedBy || '').trim().slice(0, 120) : '';
    if (extraTimeApproved && !extraApprovedBy) {
      return NextResponse.json(
        { success: false, error: 'Enter the name of the super admin who approved the extra time.' },
        { status: 400 }
      );
    }
    const extraFeeCents = extraHours * SW_ISP_EXTRA_HOUR_FEE_CENTS;

    const { adminDb, uid } = authz;
    const adminModule = await import('@/firebase-admin');
    const FieldValue = adminModule.default.firestore.FieldValue;

    const visitRef = adminDb.collection(SW_ISP_VISITS_COLLECTION).doc(visitId);
    const invoiceRef = adminDb.collection(SW_ISP_INVOICES_COLLECTION).doc(visitId);

    const invoice = await adminDb.runTransaction(async (tx: any) => {
      const visitSnap = await tx.get(visitRef);
      if (!visitSnap.exists) throw new InvoiceError('Visit not found. Submit the ISP first.', 404);
      const visit = mapVisitDoc(visitSnap.id, visitSnap.data() || {});
      if (visit.swUid !== uid) throw new InvoiceError('This visit belongs to a different social worker.', 403);
      if (!visit.visitDate) throw new InvoiceError('Visit is missing a visit date.', 400);

      const invoiceSnap = await tx.get(invoiceRef);
      if (invoiceSnap.exists) throw new InvoiceError('An invoice was already submitted for this visit.', 409);

      const gasRef = adminDb.collection(SW_ISP_GAS_DAYS_COLLECTION).doc(buildSwIspGasDayId(uid, visit.visitDate));
      const gasSnap = await tx.get(gasRef);
      const gasAvailable = !gasSnap.exists;

      const visitFeeCents = SW_ISP_VISIT_FEE_CENTS;
      const gasFeeCents = gasAvailable ? SW_ISP_GAS_FEE_CENTS : 0;
      const nowIso = new Date().toISOString();

      const doc = {
        visitId,
        swUid: uid,
        swEmail: authz.email || visit.swEmail,
        swName: visit.swName || authz.name || authz.email,
        memberId: visit.memberId,
        memberName: visit.memberName,
        memberMrn: visit.memberMrn,
        facilityName: visit.facilityName,
        visitDate: visit.visitDate,
        visitHours: SW_ISP_VISIT_HOURS,
        visitFeeCents,
        extraTimeApproved,
        extraHours,
        extraFeeCents,
        extraApprovedBy,
        gasFeeCents,
        totalCents: visitFeeCents + extraFeeCents + gasFeeCents,
        gasNote: gasAvailable ? '' : 'Gas already billed for another visit on this date',
        notes,
        status: 'submitted',
        submittedAtIso: nowIso,
        paidAtIso: '',
        paidDate: '',
        paidByName: '',
        paidByEmail: '',
        paymentReference: '',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      tx.set(invoiceRef, doc);
      // Permanent record-keeping log (never deleted, even if the invoice is later deleted).
      tx.set(adminDb.collection(SW_ISP_INVOICE_LOG_COLLECTION).doc(), {
        ...buildInvoiceLogDoc({ ...doc, id: visitId }, 'submitted', {
          uid,
          email: authz.email || visit.swEmail,
          name: visit.swName || authz.name || authz.email,
        }),
        createdAt: FieldValue.serverTimestamp(),
      });
      if (gasAvailable) {
        tx.set(gasRef, {
          swUid: uid,
          visitDate: visit.visitDate,
          invoiceId: visitId,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      return mapInvoiceDoc(visitId, doc);
    });

    return NextResponse.json({ success: true, invoice });
  } catch (error: any) {
    if (error instanceof InvoiceError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[api/sw/isp-invoices POST]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to submit invoice') },
      { status: 500 }
    );
  }
}
