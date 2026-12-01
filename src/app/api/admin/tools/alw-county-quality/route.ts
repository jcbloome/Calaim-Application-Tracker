import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { fetchAllCalAIMMembers, getCaspioCredentialsFromEnv } from '@/lib/caspio-api-utils';
import { collectAlwCountyQuality } from '@/lib/alw-county-quality';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Read-only ALW county data-quality counts from Caspio CalAIM_tbl_Members (ALW_Counties / In_ALW_County).
 * Counts and distinct values only — no names, member IDs, or addresses.
 */
export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const forceRefresh = String(request.nextUrl.searchParams.get('refresh') || '').trim() === 'true';
    const credentials = getCaspioCredentialsFromEnv();
    const result = await fetchAllCalAIMMembers(credentials, {
      includeRawData: true,
      forceRefresh,
    });
    const rawMembers = Array.isArray(result.rawMembers)
      ? result.rawMembers
      : (result.members as Array<Record<string, unknown>>) || [];

    const summary = collectAlwCountyQuality(rawMembers as Array<Record<string, unknown>>);

    return NextResponse.json({
      success: true,
      ...summary,
      fetchedAt: new Date().toISOString(),
      source: 'CalAIM_tbl_Members',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load ALW county quality.';
    console.error('[alw-county-quality]', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
