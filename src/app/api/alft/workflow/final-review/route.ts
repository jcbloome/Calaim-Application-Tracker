import { NextRequest, NextResponse } from 'next/server';
import { isHardcodedAdminEmail } from '@/lib/admin-emails';
import { ispWorkflowActionUrl, notifyAlftWorkflowParties } from '@/lib/alft-workflow-notify';
import type { KaiserRnVisitCompleteResult } from '@/lib/kaiser-rn-visit-complete';
import {
  isAlftRnAdminOverride,
  resolveEffectiveRnRecommendedTier,
} from '@/lib/alft-tier-recommendation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = {
  idToken?: string;
  intakeId?: string;
  rnTierAdminReviewed?: boolean;
  rnTierAdminNotes?: string | null;
  /** Admin's final tier (1–5): the RN's tier when they agree, or their own suggestion. Blank = agree with the RN. */
  adminApprovedTier?: string | null;
};

const clean = (v: unknown, max = 400) => String(v ?? '').trim().slice(0, max);

const isOverrideYes = (value: unknown) => {
  const raw = clean(value, 20).toLowerCase();
  return raw === 'yes' || raw === 'true' || raw === '1';
};

const isTierValue = (value: unknown) => /^[1-5]$/.test(clean(value, 10));

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Body;
    const idToken = clean(body?.idToken, 12000);
    const intakeId = clean(body?.intakeId, 220);
    if (!idToken) return NextResponse.json({ success: false, error: 'Missing idToken' }, { status: 400 });
    if (!intakeId) return NextResponse.json({ success: false, error: 'Missing intakeId' }, { status: 400 });

    const adminModule = await import('@/firebase-admin');
    const admin = adminModule.default;
    const adminDb = adminModule.adminDb;
    const adminAuth = adminModule.adminAuth;

    const decoded = await adminAuth.verifyIdToken(idToken);
    const uid = clean(decoded?.uid, 128);
    const email = clean((decoded as any)?.email, 220).toLowerCase();
    const name = clean((decoded as any)?.name, 160) || email || 'Manager';
    if (!uid) return NextResponse.json({ success: false, error: 'Invalid token' }, { status: 401 });

    let isAdmin = Boolean((decoded as any)?.admin) || Boolean((decoded as any)?.superAdmin);
    if (!isAdmin && isHardcodedAdminEmail(email)) isAdmin = true;
    if (!isAdmin) {
      const [adminRole, superAdminRole] = await Promise.all([
        adminDb.collection('roles_admin').doc(uid).get(),
        adminDb.collection('roles_super_admin').doc(uid).get(),
      ]);
      isAdmin = adminRole.exists || superAdminRole.exists;
    }

    const [meSnap, intakeSnapEarly] = await Promise.all([
      adminDb.collection('users').doc(uid).get().catch(() => null),
      adminDb.collection('standalone_upload_submissions').doc(intakeId).get(),
    ]);
    if (!intakeSnapEarly.exists) return NextResponse.json({ success: false, error: 'ALFT intake not found' }, { status: 404 });
    const intakeEarly = intakeSnapEarly.data() || {};
    const finalOwnerEmail = clean(
      (intakeEarly as any)?.alftStaffEmail ||
        (intakeEarly as any)?.workflowRouting?.finalReviewOwnerEmail ||
        (intakeEarly as any)?.assignedManager?.email,
      220
    ).toLowerCase();
    const isAssignedFinalOwner = Boolean(finalOwnerEmail && email === finalOwnerEmail);
    const me = meSnap?.exists ? (meSnap.data() as any) : null;
    const isKaiserStaff = Boolean(me?.isKaiserStaff || me?.isKaiserAssignmentManager);
    const canReview = isAdmin || isAssignedFinalOwner || isKaiserStaff;
    if (!canReview) {
      return NextResponse.json(
        { success: false, error: 'Assigned Connections staff (or admin) is required for this final ALFT review step.' },
        { status: 403 }
      );
    }

    const intakeRef = adminDb.collection('standalone_upload_submissions').doc(intakeId);
    const intake = intakeEarly;
    const toolCode = clean((intake as any)?.toolCode, 50).toUpperCase();
    const docType = clean((intake as any)?.documentType, 120).toLowerCase();
    const isAlft = toolCode === 'ALFT' || docType.includes('alft');
    if (!isAlft) return NextResponse.json({ success: false, error: 'This intake is not an ALFT upload' }, { status: 400 });

    const answers = ((intake as any)?.alftForm?.exactPacketAnswers || {}) as Record<string, unknown>;
    const rnAdminOverride = isAlftRnAdminOverride(intake) || isOverrideYes(answers.p14_admin_override_rn);
    const mswAdminOverride = isOverrideYes(answers.p14_admin_override_msw);
    const hasSignedPacket = Boolean(
      clean((intake as any)?.alftSignature?.packetPdfStoragePath, 1000) ||
        clean((intake as any)?.alftSignature?.signaturePagePdfStoragePath, 1000)
    );
    const rnSigned = Boolean(
      (intake as any)?.alftSignature?.rnSignedAt ||
        (intake as any)?.alftForm?.rnSignedAt ||
        clean(answers.p14_rn_signed_at, 80) ||
        rnAdminOverride
    );
    if (!hasSignedPacket && !rnSigned) {
      return NextResponse.json(
        { success: false, error: 'Complete SW + RN signatures before final manager review.' },
        { status: 409 }
      );
    }

    const tierRec = ((intake as any)?.alftRnTierRecommendation || {}) as Record<string, any>;
    const resolved = resolveEffectiveRnRecommendedTier(intake);
    const rnTier = isTierValue(resolved.tier) ? clean(resolved.tier, 10) : '';
    const rnJustification =
      clean(resolved.justification, 8000) ||
      clean(tierRec?.justification, 8000) ||
      clean(answers.p14_rn_tier_justification || answers.p13_commentary_section, 8000);
    if (!rnTier) {
      return NextResponse.json(
        {
          success: false,
          error: rnAdminOverride
            ? 'RN recommended tier is required. With RN override (SW is also RN), select Tier 1–5 in the RN section or ensure the SW recommended a tier, Save Form Edits, then Complete Final Review.'
            : 'RN recommended tier is required before final approval. Select Tier 1–5 in the RN signature section, Save Form Edits, then Complete Final Review.',
        },
        { status: 409 }
      );
    }
    const alreadyReviewed = Boolean(clean(tierRec?.adminReviewedAtIso, 80) || tierRec?.adminReviewedAt);
    // Admin-override completed ISPs: completing final review implies tier review confirmation.
    const confirmTierReview =
      Boolean(body?.rnTierAdminReviewed) || alreadyReviewed || (rnAdminOverride && mswAdminOverride) || rnAdminOverride;
    if (!confirmTierReview) {
      return NextResponse.json(
        {
          success: false,
          error: 'Confirm you reviewed the RN recommended tier before final approval (needed for tier-level request).',
        },
        { status: 400 }
      );
    }
    const adminTierNotes = clean(body?.rnTierAdminNotes, 4000) || clean(tierRec?.adminNotes, 4000) || null;
    // Tier the admin is requesting: their own pick, else a previously stored pick, else the RN's tier.
    const approvedTier = isTierValue(body?.adminApprovedTier)
      ? clean(body?.adminApprovedTier, 10)
      : isTierValue(tierRec?.adminApprovedTier)
        ? clean(tierRec?.adminApprovedTier, 10)
        : rnTier;
    const adminAgreesWithRnTier = approvedTier === rnTier;
    const reviewedAtIso = new Date().toISOString();

    await intakeRef.set(
      {
        alftRnTierRecommendation: {
          ...tierRec,
          tier: rnTier,
          justification: rnJustification,
          recommendedByName:
            clean(tierRec?.recommendedByName, 160) ||
            clean(resolved.recommendedByName, 160) ||
            'RN',
          source:
            clean(tierRec?.source, 40) ||
            (resolved.source === 'sw_override_fallback' ? 'sw_override_fallback' : 'rn'),
          status: 'admin_reviewed',
          adminReviewedAtIso: alreadyReviewed ? clean(tierRec?.adminReviewedAtIso, 80) || reviewedAtIso : reviewedAtIso,
          adminReviewedAt: admin.firestore.FieldValue.serverTimestamp(),
          adminReviewedByUid: uid,
          adminReviewedByEmail: email || null,
          adminReviewedByName: name || null,
          adminNotes: adminTierNotes,
          adminApprovedTier: approvedTier,
          adminAgreesWithRnTier,
        },
        'alftForm.exactPacketAnswers.p14_rn_recommended_tier': rnTier,
        'alftForm.exactPacketAnswers.p14_admin_approved_tier': approvedTier,
        alftManagerReview: {
          status: 'approved',
          reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
          reviewedByUid: uid,
          reviewedByEmail: email || null,
          reviewedByName: name || null,
          rnTierReviewed: true,
          rnRecommendedTier: rnTier,
          adminApprovedTier: approvedTier,
          adminAgreesWithRnTier,
        },
        workflowStatus: 'manager_review_complete_ready_to_send',
        workflowStage: 'manager_final_review_complete',
        workflowRouting: {
          nextStepKey: 'send_to_jocelyn',
          nextStepLabel: 'Send/print to Jocelyn (ILS package)',
          nextRecipientName: null,
          nextRecipientEmail: null,
          finalReviewOwnerName: name || null,
          finalReviewOwnerEmail: email || finalOwnerEmail || null,
        },
        // Ready for staff to submit the Kaiser/Connections tier-level request using RN recommendation.
        alftTierLevelRequest: {
          status: 'ready_to_submit',
          recommendedTier: approvedTier,
          rnRecommendedTier: rnTier,
          readyAt: admin.firestore.FieldValue.serverTimestamp(),
          readyByUid: uid,
          readyByName: name || null,
        },
        workflowUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    try {
      const memberName = clean((intake as any)?.memberName, 160) || 'Member';
      const mrn = clean((intake as any)?.medicalRecordNumber || (intake as any)?.kaiserMrn, 80);
      await notifyAlftWorkflowParties({
        admin,
        adminDb,
        intakeId,
        memberName,
        mrn: mrn || undefined,
        title: 'ALFT final review complete',
        message: `${memberName} • MRN ${mrn || '—'}\nFinal review completed by ${name}. Ready for send/print step.`,
        type: 'alft_final_review_complete',
        stageLabel: 'Staff final review complete',
        nextAction: 'Packet is ready to send/print to Jocelyn (ILS package).',
        triggeredBy: name,
        assignedStaff: {
          uid: clean((intake as any)?.alftStaffUid, 128) || undefined,
          email: clean((intake as any)?.alftStaffEmail, 220).toLowerCase() || undefined,
          name: clean((intake as any)?.alftStaffName, 160) || 'ALFT Reviewer',
        },
        includeAlftReviewers: true,
        sendEmails: false,
        actionUrl: ispWorkflowActionUrl(intakeId),
        createdBy: uid,
        createdByName: name,
      });
    } catch {
      // best-effort only
    }

    // Caspio client note: staff final review complete.
    try {
      const memberId = clean(
        (intake as any)?.memberClientId || (intake as any)?.clientId2 || (intake as any)?.Client_ID2 || (intake as any)?.memberId,
        120
      );
      if (memberId) {
        const { appendCaspioClientNote } = await import('@/lib/caspio-client-notes');
        const memberName = clean((intake as any)?.memberName, 160) || 'Member';
        const mrn = clean((intake as any)?.medicalRecordNumber || (intake as any)?.kaiserMrn, 80);
        await appendCaspioClientNote({
          clientId2: memberId,
          comments: [
            'ISP finally approved by admin. Ready for send/print.',
            `Member: ${memberName || memberId}.`,
            adminAgreesWithRnTier
              ? `Tier ${approvedTier} requested (admin agrees with RN recommendation).`
              : `Tier ${approvedTier} requested (admin suggestion; RN recommended Tier ${rnTier}).`,
            mrn ? `MRN: ${mrn}.` : '',
            `Approved by: ${name || email || '—'}.`,
          ]
            .filter(Boolean)
            .join(' '),
          assignedStaffName: name || undefined,
          sourceTag: 'isp-finally-approved',
        });
      }
    } catch (noteErr) {
      console.warn('[alft/workflow/final-review] Caspio note failed:', noteErr);
    }

    // Caspio Kaiser_Status -> "RN Visit Complete" + email the Kaiser_User_Assignment staff member.
    // Best-effort and run once per intake (a prior fully-successful run is kept; a failed one retries on the next call).
    let kaiserRnVisitComplete: KaiserRnVisitCompleteResult | { skipped: true } | null = null;
    try {
      const prior = ((intake as any)?.alftKaiserRnVisitComplete || {}) as Record<string, any>;
      if (prior?.done && clean(prior?.tierRequested, 10) === approvedTier) {
        kaiserRnVisitComplete = { skipped: true };
      } else {
        const clientId2 = clean(
          (intake as any)?.memberClientId || (intake as any)?.clientId2 || (intake as any)?.Client_ID2 || (intake as any)?.memberId,
          120
        );
        const { markKaiserRnVisitCompleteAndNotify } = await import('@/lib/kaiser-rn-visit-complete');
        const outcome = await markKaiserRnVisitCompleteAndNotify({
          adminDb,
          clientId2,
          memberName: clean((intake as any)?.memberName, 160) || 'Member',
          mrn: clean((intake as any)?.medicalRecordNumber || (intake as any)?.kaiserMrn, 80),
          intakeId,
          approvedTier,
          actorName: name,
          actorEmail: email,
          actorUid: uid,
        });
        kaiserRnVisitComplete = outcome;
        // Done = Caspio is (now) at RN Visit Complete or intentionally left alone, and the staff member was emailed.
        const done = !outcome.errors.length && outcome.staffEmailed;
        await intakeRef.set(
          {
            alftKaiserRnVisitComplete: {
              done,
              at: admin.firestore.FieldValue.serverTimestamp(),
              byEmail: email || null,
              caspioUpdated: outcome.caspioUpdated,
              tierRequested: approvedTier,
              tierRequestedPushed: Boolean(outcome.tierRequestedPushed),
              previousKaiserStatus: outcome.previousKaiserStatus || null,
              kaiserStatus: outcome.kaiserStatus || null,
              caspioSkippedReason: outcome.caspioSkippedReason || null,
              assignmentName: outcome.assignmentName || null,
              staffEmail: outcome.staffEmail || null,
              staffEmailed: outcome.staffEmailed,
              errors: outcome.errors,
            },
          },
          { merge: true }
        );
      }
    } catch (syncErr: any) {
      console.warn('[alft/workflow/final-review] Kaiser RN Visit Complete sync failed:', syncErr);
      kaiserRnVisitComplete = {
        caspioUpdated: false,
        previousKaiserStatus: '',
        kaiserStatus: '',
        assignmentName: '',
        staffEmailed: false,
        staffNotifiedInApp: false,
        errors: [String(syncErr?.message || 'Kaiser status / staff email step failed')],
      };
    }

    return NextResponse.json({ success: true, intakeId, kaiserRnVisitComplete });
  } catch (e: any) {
    console.error('[alft/workflow/final-review] error', e);
    return NextResponse.json({ success: false, error: e?.message || 'Failed to complete final review' }, { status: 500 });
  }
}

