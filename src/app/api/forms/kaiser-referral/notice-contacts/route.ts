import { NextRequest, NextResponse } from 'next/server';
import { requireStaffOrSocialWorkerApiAuth } from '@/lib/admin-api-auth';
import admin, { adminDb } from '@/firebase-admin';
import { resolveKaiserReferralNoticeRecipients } from '@/lib/kaiser-referral-family-notice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function resolveApplicationDoc(params: {
  applicationId: string;
  userId?: string;
}): Promise<Record<string, any> | null> {
  const applicationId = String(params.applicationId || '').trim();
  const userId = String(params.userId || '').trim();
  if (!applicationId) return null;

  if (userId) {
    const userAppSnap = await adminDb.doc(`users/${userId}/applications/${applicationId}`).get();
    if (userAppSnap.exists) return (userAppSnap.data() || {}) as Record<string, any>;
  }

  const adminAppSnap = await adminDb.collection('applications').doc(applicationId).get();
  if (adminAppSnap.exists) return (adminAppSnap.data() || {}) as Record<string, any>;

  const groupSnap = await adminDb
    .collectionGroup('applications')
    .where(admin.firestore.FieldPath.documentId(), '==', applicationId)
    .limit(1)
    .get();
  if (!groupSnap.empty) return (groupSnap.docs[0].data() || {}) as Record<string, any>;

  return null;
}

export async function GET(request: NextRequest) {
  const apiAuth = await requireStaffOrSocialWorkerApiAuth(request);
  if (!apiAuth.ok) {
    return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
  }

  const applicationId = String(request.nextUrl.searchParams.get('applicationId') || '').trim();
  const userId = String(request.nextUrl.searchParams.get('userId') || '').trim();
  if (!applicationId) {
    return NextResponse.json({
      success: true,
      referrerName: '',
      referrerEmail: '',
      primaryName: '',
      primaryEmail: '',
    });
  }

  const application = await resolveApplicationDoc({ applicationId, userId });
  if (!application) {
    return NextResponse.json({ success: false, error: 'Application not found.' }, { status: 404 });
  }

  const contacts = resolveKaiserReferralNoticeRecipients(application);
  return NextResponse.json({
    success: true,
    referrerName: contacts.referrerName,
    referrerEmail: contacts.referrerEmail,
    primaryName: contacts.primaryName,
    primaryEmail: contacts.primaryEmail,
  });
}
