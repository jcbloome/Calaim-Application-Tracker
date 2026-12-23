import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import {
  getLatestIlsMifWorkbookMeta,
  ILS_MIF_WORKBOOK_MAX_BYTES,
  readIlsMifWorkbookBytes,
  saveIlsMifWorkbook,
} from '@/lib/ils-mif-workbook-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET  /api/admin/ils-mif/workbook            → latest original ILS MIF workbook (with RTF tab) as bytes
 * GET  /api/admin/ils-mif/workbook?meta=1     → metadata only (JSON)
 * POST /api/admin/ils-mif/workbook            → raw .xlsx body + `x-file-name` header; saved as the newest copy
 */
export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false, allowIlsPackagePortal: true });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  try {
    const meta = await getLatestIlsMifWorkbookMeta(authz.adminDb);
    if (!meta) {
      return NextResponse.json(
        {
          success: false,
          error:
            'No ILS MIF workbook with an RTF tab is saved yet. Upload the original ILS CS MIF workbook once (here or in the MIF Consolidator) and it will be available on demand after that.',
        },
        { status: 404 }
      );
    }
    if (request.nextUrl.searchParams.get('meta') === '1') {
      return NextResponse.json({ success: true, workbook: meta });
    }
    const bytes = await readIlsMifWorkbookBytes(meta);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Cache-Control': 'no-store',
        'X-File-Name': encodeURIComponent(meta.fileName),
        'X-Uploaded-At': meta.uploadedAtIso,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to load the latest ILS MIF workbook') },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false, allowIlsPackagePortal: true });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  try {
    const fileName = decodeURIComponent(String(request.headers.get('x-file-name') || '').trim());
    if (!fileName || !/\.(xlsx|xlsm|xls)$/i.test(fileName)) {
      return NextResponse.json({ success: false, error: 'An .xlsx file name is required.' }, { status: 400 });
    }
    const buffer = Buffer.from(await request.arrayBuffer());
    if (!buffer.byteLength) {
      return NextResponse.json({ success: false, error: 'Empty file.' }, { status: 400 });
    }
    if (buffer.byteLength > ILS_MIF_WORKBOOK_MAX_BYTES) {
      return NextResponse.json({ success: false, error: 'Workbook is too large to save.' }, { status: 413 });
    }
    const workbook = await saveIlsMifWorkbook({
      adminDb: authz.adminDb,
      fileName,
      buffer,
      uploadedBy: authz.email || authz.name || '',
    });
    return NextResponse.json({ success: true, workbook });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to save the ILS MIF workbook') },
      { status: 500 }
    );
  }
}
