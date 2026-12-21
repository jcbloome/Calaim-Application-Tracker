import { NextRequest, NextResponse } from 'next/server';
import { isHardcodedAdminEmail } from '@/lib/admin-emails';
import { sendAlftCompletedWorkflowEmail, sendAlftFinalApprovalSwClaimEmail } from '@/app/actions/send-email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clean = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);
const JOCELYN_EMAIL = 'jocelyn@ilshealth.com';
const DEYDRY_SEND_EMAIL = 'deydry@carehomefinders.com';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { idToken?: string; intakeId?: string; overrideRecipientEmail?: string };
    const idToken = clean(body?.idToken, 8000);
    const intakeId = clean(body?.intakeId, 200);
    const overrideRecipientEmail = clean(body?.overrideRecipientEmail, 220).toLowerCase();
    if (!idToken) return NextResponse.json({ success: false, error: 'Missing idToken' }, { status: 400 });
    if (!intakeId) return NextResponse.json({ success: false, error: 'Missing intakeId' }, { status: 400 });

    const adminModule = await import('@/firebase-admin');
    const admin = adminModule.default;
    const adminDb = adminModule.adminDb;

    const decoded = await admin.auth().verifyIdToken(idToken);
    const uid = clean(decoded?.uid, 128);
    const email = clean((decoded as any)?.email, 220).toLowerCase();
    if (!uid) return NextResponse.json({ success: false, error: 'Invalid token' }, { status: 401 });

    let isAdmin = Boolean((decoded as any)?.admin) || Boolean((decoded as any)?.superAdmin) || isHardcodedAdminEmail(email);
    if (!isAdmin) {
      const [adminRole, superAdminRole] = await Promise.all([
        adminDb.collection('roles_admin').doc(uid).get(),
        adminDb.collection('roles_super_admin').doc(uid).get(),
      ]);
      isAdmin = adminRole.exists || superAdminRole.exists;
    }
    const meSnap = await adminDb.collection('users').doc(uid).get().catch(() => null);
    const me = meSnap?.exists ? (meSnap.data() as any) : null;
    const isKaiserAssignmentManager = Boolean(me?.isKaiserAssignmentManager);
    const isKaiserStaff = Boolean(me?.isKaiserStaff);
    const allowed = isAdmin || isKaiserAssignmentManager || isKaiserStaff;
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Kaiser staff/manager (or admin) access required to send completed ALFT to Jocelyn.' },
        { status: 403 }
      );
    }
    if (!isAdmin && email !== DEYDRY_SEND_EMAIL) {
      return NextResponse.json(
        { success: false, error: 'This step is assigned to Deydry. Ask Deydry to send/print the completed ALFT packet to Jocelyn.' },
        { status: 403 }
      );
    }

    const intakeRef = adminDb.collection('standalone_upload_submissions').doc(intakeId);
    const intakeSnap = await intakeRef.get();
    if (!intakeSnap.exists) return NextResponse.json({ success: false, error: 'ALFT intake not found' }, { status: 404 });
    const intake = intakeSnap.data() || {};

    const memberName = clean((intake as any)?.memberName, 180) || 'Member';
    const mrn =
      clean((intake as any)?.medicalRecordNumber, 80) ||
      clean((intake as any)?.kaiserMrn, 80) ||
      clean((intake as any)?.mediCalNumber, 80) ||
      '';

    const managerReviewStatus = clean((intake as any)?.alftManagerReview?.status, 80).toLowerCase();
    if (managerReviewStatus !== 'approved') {
      return NextResponse.json(
        { success: false, error: 'Final Kaiser manager review must be approved before sending completed ALFT.' },
        { status: 409 }
      );
    }

    const to = overrideRecipientEmail || JOCELYN_EMAIL;
    const requestId = clean((intake as any)?.alftSignature?.requestId, 200);
    let signaturePageUrl = '';
    let packetUrl = '';
    if (requestId) {
      const requestSnap = await adminDb.collection('alft_signature_requests').doc(requestId).get();
      const requestData = requestSnap.exists ? requestSnap.data() : null;
      const signaturePath = clean(requestData?.outputs?.signaturePagePdfStoragePath, 1000);
      const packetPath = clean(requestData?.outputs?.packetPdfStoragePath, 1000);
      const { getAdminBucket } = adminModule;
      const bucket = getAdminBucket();
      const expiresAt = Date.now() + 1000 * 60 * 60 * 24 * 7;
      if (signaturePath) {
        try {
          const [url] = await bucket.file(signaturePath).getSignedUrl({ action: 'read', expires: expiresAt });
          signaturePageUrl = url;
        } catch {
          signaturePageUrl = '';
        }
      }
      if (packetPath) {
        try {
          const [url] = await bucket.file(packetPath).getSignedUrl({ action: 'read', expires: expiresAt });
          packetUrl = url;
        } catch {
          packetUrl = '';
        }
      }
    }

    const originalFiles = Array.isArray((intake as any)?.files) ? (intake as any).files : [];
    const revisionFiles = Array.isArray((intake as any)?.alftRevisions) ? (intake as any).alftRevisions : [];
    const summary = clean((intake as any)?.alftForm?.transitionSummary, 800);

    await sendAlftCompletedWorkflowEmail({
      to,
      memberName,
      mrn: mrn || undefined,
      intakeId,
      summary: summary || undefined,
      packetUrl: packetUrl || undefined,
      signaturePageUrl: signaturePageUrl || undefined,
      originalFiles,
      revisionFiles,
    });

    // Notify assigned SW of final approval; they submit/track their invoice in the app (My Invoices), not Caspio.
    try {
      const memberId = clean(
        (intake as any)?.memberClientId || (intake as any)?.clientId2 || (intake as any)?.Client_ID2,
        120
      );
      let swEmail = clean((intake as any)?.assignedSwEmail || (intake as any)?.socialWorkerEmail, 220).toLowerCase();
      let swName = clean((intake as any)?.assignedSwName || (intake as any)?.socialWorkerAssigned, 160);
      if (memberId) {
        const assignmentSnap = await adminDb.collection('alft_assignments').doc(memberId).get().catch(() => null);
        const assignment = assignmentSnap?.exists ? (assignmentSnap.data() as any) : null;
        if (assignment) {
          swEmail =
            clean(assignment.assignedSwEmail, 220).toLowerCase() ||
            clean(assignment.workflowInvites?.recipientEmail, 220).toLowerCase() ||
            swEmail;
          swName = clean(assignment.assignedSwName, 160) || swName;
        }
      }
      if (swEmail && swEmail.includes('@')) {
        await sendAlftFinalApprovalSwClaimEmail({
          to: swEmail,
          socialWorkerName: swName || undefined,
          memberName,
          mrn: mrn || undefined,
        }).catch((err) => {
          console.warn('[alft/workflow/send-completed] SW claim email failed:', err);
        });
      }
    } catch (swNotifyErr) {
      console.warn('[alft/workflow/send-completed] SW claim notify skipped:', swNotifyErr);
    }

    await intakeRef.set(
      {
        status: 'completed',
        workflowStatus: 'completed_sent_to_jocelyn',
        workflowStage: 'completed_email_sent',
        workflowRouting: {
          nextStepKey: 'completed',
          nextStepLabel: 'Completed',
          nextRecipientName: 'Jocelyn',
          nextRecipientEmail: to,
        },
        workflowUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        alftCompletionEmail: {
          to,
          sentByUid: uid,
          sentByEmail: email || null,
          sentAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    try {
      const managerUsersSnap = await adminDb
        .collection('users')
        .where('isKaiserAssignmentManager', '==', true)
        .limit(50)
        .get()
        .catch(() => null);
      const superAdminsSnap = await adminDb.collection('roles_super_admin').limit(100).get().catch(() => null);
      const reviewSettingsSnap = await adminDb.collection('system_settings').doc('review_notifications').get().catch(() => null);
      const reviewRecipients = ((reviewSettingsSnap?.data() as any)?.recipients || {}) as Record<string, any>;
      const rnVisitAssignerUids = Object.entries(reviewRecipients)
        .filter(([, rec]) => Boolean((rec as any)?.enabled) && Boolean((rec as any)?.kaiserRnVisitAssigner))
        .map(([key, rec]) => clean((rec as any)?.uid || key, 128))
        .filter(Boolean);

      const recipientUids = new Set<string>(rnVisitAssignerUids);
      (managerUsersSnap?.docs || []).forEach((d: any) => recipientUids.add(clean(d.id, 128)));
      (superAdminsSnap?.docs || []).forEach((d: any) => recipientUids.add(clean(d.id, 128)));
      if (recipientUids.size > 0) {
        await Promise.all(
          Array.from(recipientUids).map((recipientUid) =>
            adminDb.collection('staff_notifications').add({
              userId: recipientUid,
              recipientName: 'Kaiser Manager',
              title: 'ALFT completed and sent',
              message: `${memberName} • MRN ${mrn || '—'}\nCompleted packet was sent to Jocelyn.`,
              memberName,
              type: 'alft_completed_sent_jocelyn',
              priority: 'Priority',
              status: 'Open',
              isRead: false,
              source: 'system',
              createdBy: uid,
              createdByName: email || 'Manager',
              senderName: email || 'Manager',
              senderId: uid,
              timestamp: admin.firestore.FieldValue.serverTimestamp(),
              actionUrl: `/admin/alft-tracker?focus=${encodeURIComponent(intakeId)}`,
              standaloneUploadId: intakeId,
            })
          )
        );
      }
    } catch {
      // best-effort only
    }

    // Caspio client note: completed packet sent.
    try {
      const memberId = clean(
        (intake as any)?.memberClientId || (intake as any)?.clientId2 || (intake as any)?.Client_ID2 || (intake as any)?.memberId,
        120
      );
      if (memberId) {
        const { appendCaspioClientNote } = await import('@/lib/caspio-client-notes');
        await appendCaspioClientNote({
          clientId2: memberId,
          comments: [
            'ISP/ALFT completed packet sent / submitted.',
            `Member: ${memberName || memberId}.`,
            mrn ? `MRN: ${mrn}.` : '',
            `Sent to: ${to}.`,
            `Sent by: ${email || '—'}.`,
          ]
            .filter(Boolean)
            .join(' '),
          assignedStaffName: email || undefined,
          sourceTag: 'alft-completed-sent',
        });
      }
    } catch (noteErr) {
      console.warn('[alft/workflow/send-completed] Caspio note failed:', noteErr);
    }

    return NextResponse.json({ success: true, to });
  } catch (e: any) {
    console.error('[alft/workflow/send-completed] error', e);
    return NextResponse.json({ success: false, error: e?.message || 'Failed to send completed ALFT email' }, { status: 500 });
  }
}

