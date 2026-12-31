import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/firebase-admin';
import { isHardcodedAdminEmail } from '@/lib/admin-emails';
import {
  MEMBER_PORTAL_ACTIVITY_COLLECTION,
  MEMBER_PORTAL_VISIT_ACTION,
  MEMBER_PORTAL_VISIT_DEBOUNCE_MS,
  normalizeMemberPortalApplicationId,
  shouldRecordMemberPortalVisit,
} from '@/lib/member-portal-activity';
import { hasPortalAuthorizedEmail } from '@/lib/portal-access';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseAuthToken(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  if (!authHeader) return null;
  const [type, token] = authHeader.split(' ');
  if (!type || type.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

function asUidList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => String(entry || '').trim()).filter(Boolean);
}

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof (value as { seconds?: number }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  const parsed = new Date(String(value)).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

async function isStaffAccount(uid: string, email: string): Promise<boolean> {
  if (isHardcodedAdminEmail(email)) return true;
  const [adminRole, superRole, socialWorker] = await Promise.all([
    adminDb.doc(`roles_admin/${uid}`).get(),
    adminDb.doc(`roles_super_admin/${uid}`).get(),
    adminDb.doc(`socialWorkers/${uid}`).get(),
  ]);
  if (adminRole.exists || superRole.exists) return true;
  return socialWorker.exists && socialWorker.data()?.isActive === true;
}

function userCanAccessApplication(
  uid: string,
  email: string,
  userAppExists: boolean,
  userData: Record<string, unknown>,
  adminData: Record<string, unknown>
): boolean {
  if (userAppExists) return true;
  const linked = new Set<string>([
    ...asUidList(adminData.portalLinkedUids),
    ...asUidList(userData.portalLinkedUids),
    String(adminData.userId || '').trim(),
    String(userData.userId || '').trim(),
  ]);
  if (linked.has(uid)) return true;
  return hasPortalAuthorizedEmail(adminData, email) || hasPortalAuthorizedEmail(userData, email);
}

function serializeTimestamp(value: unknown): string | null {
  const ms = toMillis(value);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

/** Staff read of visits for one application. General loginLogs stay account-wide. */
export async function GET(request: NextRequest) {
  try {
    const apiAuth = await requireAdminApiAuth(request, { requireTwoFactor: false });
    if (!apiAuth.ok) {
      return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
    }

    const applicationId = normalizeMemberPortalApplicationId(
      request.nextUrl.searchParams.get('applicationId')
    );
    if (!applicationId) {
      return NextResponse.json({ success: false, error: 'applicationId is required' }, { status: 400 });
    }

    const snap = await adminDb
      .collection(MEMBER_PORTAL_ACTIVITY_COLLECTION)
      .where('applicationId', '==', applicationId)
      .limit(80)
      .get();

    const visits = snap.docs.map((docSnap) => {
      const data = docSnap.data() || {};
      return {
        id: docSnap.id,
        applicationId,
        userId: String(data.userId || ''),
        userEmail: String(data.userEmail || ''),
        userName: String(data.userName || data.userEmail || ''),
        action: String(data.action || MEMBER_PORTAL_VISIT_ACTION),
        portal: String(data.portal || 'user'),
        success: data.success !== false,
        timestamp: serializeTimestamp(data.timestamp) || serializeTimestamp(data.createdAt),
        createdAt: serializeTimestamp(data.createdAt),
      };
    });

    return NextResponse.json({ success: true, visits });
  } catch (error: any) {
    console.error('record-member-portal-activity GET error:', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load portal activity') },
      { status: 500 }
    );
  }
}

/**
 * Records that a family/referrer portal user opened this particular application.
 * General member-portal logins stay on loginLogs and are not copied onto every member.
 */
export async function POST(request: NextRequest) {
  try {
    const token = parseAuthToken(request);
    if (!token) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    let uid = '';
    let email = '';
    let displayName = '';
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      uid = String(decoded.uid || '').trim();
      email = String(decoded.email || '').trim().toLowerCase();
      displayName = String(decoded.name || '').trim();
    } catch {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (!uid) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (await isStaffAccount(uid, email)) {
      return NextResponse.json({ success: true, skipped: 'staff' });
    }

    const body = await request.json().catch(() => ({}));
    const applicationId = normalizeMemberPortalApplicationId(body?.applicationId);
    if (!applicationId) {
      return NextResponse.json({ success: false, error: 'applicationId is required' }, { status: 400 });
    }

    const userAppRef = adminDb.doc(`users/${uid}/applications/${applicationId}`);
    const adminAppRef = adminDb.doc(`applications/${applicationId}`);
    const [userSnap, adminSnap] = await Promise.all([userAppRef.get(), adminAppRef.get()]);
    const userData = (userSnap.exists ? userSnap.data() || {} : {}) as Record<string, unknown>;
    const adminData = (adminSnap.exists ? adminSnap.data() || {} : {}) as Record<string, unknown>;

    if (!userSnap.exists && !adminSnap.exists) {
      return NextResponse.json({ success: false, error: 'Application not found' }, { status: 404 });
    }
    if (!userCanAccessApplication(uid, email, userSnap.exists, userData, adminData)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const lastVisitSnap = await adminDb
      .collection(MEMBER_PORTAL_ACTIVITY_COLLECTION)
      .where('applicationId', '==', applicationId)
      .limit(80)
      .get();
    const lastVisitMs = lastVisitSnap.docs.reduce((max, docSnap) => {
      const data = docSnap.data() || {};
      if (String(data.userId || '').trim() !== uid) return max;
      const ms = Math.max(toMillis(data.timestamp), toMillis(data.createdAt));
      return ms > max ? ms : max;
    }, 0);
    const nowMs = Date.now();
    const recordVisit = shouldRecordMemberPortalVisit(lastVisitMs, nowMs, MEMBER_PORTAL_VISIT_DEBOUNCE_MS);

    const visitPatch: Record<string, unknown> = {
      memberPortalLastAccessedAt: FieldValue.serverTimestamp(),
      memberPortalLastAccessedByUid: uid,
      memberPortalLastAccessedByEmail: email || null,
    };
    const existingFirst =
      toMillis(adminData.memberPortalFirstAccessedAt) || toMillis(userData.memberPortalFirstAccessedAt);
    if (!existingFirst) {
      visitPatch.memberPortalFirstAccessedAt = FieldValue.serverTimestamp();
    }
    if (recordVisit) {
      visitPatch.memberPortalVisitCount = FieldValue.increment(1);
    }

    const writes: Array<Promise<unknown>> = [];
    if (userSnap.exists) writes.push(userAppRef.set(visitPatch, { merge: true }));
    if (adminSnap.exists) writes.push(adminAppRef.set(visitPatch, { merge: true }));

    if (recordVisit) {
      writes.push(
        adminDb.collection(MEMBER_PORTAL_ACTIVITY_COLLECTION).add({
          applicationId,
          userId: uid,
          userEmail: email || null,
          userName: displayName || email || null,
          action: MEMBER_PORTAL_VISIT_ACTION,
          portal: 'user',
          success: true,
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
          userAgent: String(request.headers.get('user-agent') || '').slice(0, 500) || null,
        })
      );
    }

    await Promise.all(writes);
    return NextResponse.json({ success: true, recorded: recordVisit });
  } catch (error: any) {
    console.error('record-member-portal-activity error:', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to record portal activity') },
      { status: 500 }
    );
  }
}
