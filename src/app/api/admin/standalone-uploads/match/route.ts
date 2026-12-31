import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { matchStandaloneUploadApplications } from '@/lib/standalone-upload-match';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clean = (value: unknown, max = 80) => String(value ?? '').trim().slice(0, max);

export async function GET(req: NextRequest) {
  try {
    const adminCheck = await requireAdminApiAuth(req, { requireTwoFactor: true });
    if (!adminCheck.ok) {
      return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
    }

    const { searchParams } = new URL(req.url);
    const memberMrn = clean(searchParams.get('mrn'));
    const memberName = clean(searchParams.get('name'), 160);
    if (!memberMrn) {
      return NextResponse.json({ success: false, error: 'mrn is required' }, { status: 400 });
    }

    const applications = await matchStandaloneUploadApplications({ memberMrn, memberName });
    return NextResponse.json({
      success: true,
      applications,
      nameMismatch: applications.some((app) => app.nameMismatch),
    });
  } catch (error: any) {
    console.error('[admin/standalone-uploads/match] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to match applications for this MRN' },
      { status: 500 }
    );
  }
}
