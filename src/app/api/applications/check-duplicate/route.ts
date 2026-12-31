import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/firebase-admin';
import {
  evaluateApplicationDuplicates,
  isKaiserHealthPlan,
} from '@/lib/application-duplicate-check';
import {
  loadApplicationRecord,
  lookupApplicationDuplicateHits,
} from '@/lib/application-duplicate-lookup';
import { hasPortalAuthorizedEmail } from '@/lib/portal-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseBearer(request: NextRequest): string {
  const header = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ? String(match[1]).trim() : '';
}

function asUidList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => String(entry || '').trim()).filter(Boolean);
}

async function callerCanContinueApplication(
  uid: string,
  email: string,
  hitPath: string,
  applicationId: string
): Promise<boolean> {
  const data =
    (await loadApplicationRecord({
      applicationId,
      path: hitPath,
      memberFirstName: '',
      memberLastName: '',
      memberMrn: '',
      status: '',
      healthPlan: '',
      isAdminSeed: false,
      matchedBy: 'mrn',
    })) || {};
  const ownerUid = String(data.userId || '').trim();
  if (ownerUid && ownerUid === uid) return true;
  if (asUidList(data.portalLinkedUids).includes(uid)) return true;
  if (email && hasPortalAuthorizedEmail(data, email)) return true;
  if (hitPath.startsWith(`users/${uid}/`)) return true;
  return false;
}

export async function POST(request: NextRequest) {
  try {
    const token = parseBearer(request);
    if (!token) {
      return NextResponse.json({ success: false, error: 'Sign in required.' }, { status: 401 });
    }
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = String(decoded.uid || '').trim();
    const email = String(decoded.email || '').trim().toLowerCase();

    const body = (await request.json().catch(() => ({}))) as {
      memberMrn?: string;
      memberFirstName?: string;
      memberLastName?: string;
      healthPlan?: string;
      excludeApplicationId?: string;
      allowLinkAdminSeed?: boolean;
    };

    const memberMrn = String(body.memberMrn || '').trim();
    const memberFirstName = String(body.memberFirstName || '').trim();
    const memberLastName = String(body.memberLastName || '').trim();
    const healthPlan = String(body.healthPlan || '').trim();
    const excludeApplicationId = String(body.excludeApplicationId || '').trim();
    const allowLinkAdminSeed = body.allowLinkAdminSeed !== false;

    if (!memberMrn) {
      return NextResponse.json({
        success: true,
        blocked: false,
        message: '',
        samePersonMatches: [],
        differentNameMatches: [],
        linkableAdminSeedId: null,
        continueApplicationId: null,
        skipped: true,
        reason: 'missing_mrn',
      });
    }

    const hits = await lookupApplicationDuplicateHits(memberMrn);
    const evaluated = evaluateApplicationDuplicates({
      hits,
      incoming: { memberFirstName, memberLastName },
      excludeApplicationId,
      allowLinkAdminSeed,
    });

    const matches = [...evaluated.samePersonMatches, ...evaluated.differentNameMatches];
    let continueApplicationId: string | null = null;
    for (const hit of matches) {
      if (await callerCanContinueApplication(uid, email, hit.path, hit.applicationId)) {
        continueApplicationId = hit.applicationId;
        break;
      }
    }

    const planKnownNonKaiser = Boolean(healthPlan) && !isKaiserHealthPlan(healthPlan);
    const blocked = matches.length > 0 && !continueApplicationId;
    const message = blocked
      ? evaluated.message ||
        `An application already exists for this member (MRN ${memberMrn}). A second application is not allowed. Open the existing application instead. If you only need to send documents and cannot open that application, use Upload Documents.`
      : continueApplicationId
        ? 'An application already exists for this member. Continue the existing application instead of starting a new one.'
        : evaluated.message;

    return NextResponse.json({
      success: true,
      blocked,
      message,
      samePersonMatches: evaluated.samePersonMatches,
      differentNameMatches: evaluated.differentNameMatches,
      linkableAdminSeedId: evaluated.linkableAdminSeedId,
      continueApplicationId,
      planKnownNonKaiser,
    });
  } catch (error: any) {
    console.error('[applications/check-duplicate]', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Duplicate check failed.') },
      { status: 500 }
    );
  }
}
