import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { fetchAllCalAIMMembers, getCaspioCredentialsFromEnv } from '@/lib/caspio-api-utils';
import {
  ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
  ILS_MIF_MASTER_COLLECTION,
  ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
  ILS_MIF_UPLOADED_FILES_COLLECTION,
  ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION,
} from '@/lib/ils-mif-parse';
import { isKaiserPlan } from '@/lib/t2038-claims';
import {
  buildT2038AuthDigitCheckRows,
  mapCaspioMemberForAuthCheck,
  summarizeT2038AuthDigitCheck,
  type T2038AuthCheckMifRow,
} from '@/lib/kaiser-t2038-auth-digit-check';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

const MIF_SELECT = [
  'memberFirstName',
  'memberLastName',
  'memberMrn',
  'memberMediCalNum',
  'clientId2',
  'caspioMatchedClientId2',
  'memberDob',
  'authorizationNumberT2038',
  'authorizationStartT2038',
  'authorizationEndT2038',
  'sourceFileName',
  'mifDateKey',
  'mifOriginalColumns',
] as const;

const clean = (value: unknown) => String(value ?? '').trim();

function asMifRow(
  data: Record<string, unknown>,
  source: T2038AuthCheckMifRow['source'],
  extras?: { sourceFileName?: string; mifDateKey?: string; runId?: string }
): T2038AuthCheckMifRow | null {
  const memberFirstName = clean(data.memberFirstName);
  const memberLastName = clean(data.memberLastName);
  if (!memberFirstName || !memberLastName) return null;
  return {
    source,
    sourceFileName: clean(extras?.sourceFileName || data.sourceFileName),
    mifDateKey: clean(extras?.mifDateKey || data.mifDateKey),
    runId: clean(extras?.runId),
    clientId2: clean(data.clientId2 || data.caspioMatchedClientId2),
    memberFirstName,
    memberLastName,
    memberMrn: clean(data.memberMrn),
    memberMediCalNum: clean(data.memberMediCalNum),
    memberDob: clean(data.memberDob),
    authorizationNumberT2038: data.authorizationNumberT2038,
    authorizationStartT2038: data.authorizationStartT2038,
    authorizationEndT2038: data.authorizationEndT2038,
    mifOriginalColumns:
      data.mifOriginalColumns && typeof data.mifOriginalColumns === 'object'
        ? (data.mifOriginalColumns as Record<string, unknown>)
        : null,
  };
}

async function mapInChunks<T, R>(items: T[], size: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    out.push(...(await Promise.all(chunk.map(mapper))));
  }
  return out;
}

export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const forceRefresh = String(request.nextUrl.searchParams.get('refresh') || '').trim() === 'true';
    const credentials = getCaspioCredentialsFromEnv();
    const cacheCollection = authz.adminDb.collection('caspio_members_cache');

    const [caspioResult, cacheSnap, masterSnap, runsSnap, uploadsSnap] = await Promise.all([
      fetchAllCalAIMMembers(credentials, { includeRawData: true, forceRefresh }),
      cacheCollection.where('CalAIM_MCO', '==', 'Kaiser').limit(10000).get().catch(() => null),
      authz.adminDb.collection(ILS_MIF_MASTER_COLLECTION).select(...MIF_SELECT).get(),
      authz.adminDb.collection(ILS_MIF_CONSOLIDATION_RUNS_COLLECTION).select('createdAtIso', 'sourceFiles').get(),
      authz.adminDb.collection(ILS_MIF_UPLOADED_FILES_COLLECTION).select('fileName', 'mifDateKey').get(),
    ]);

    const mergedByClient = new Map<string, Record<string, unknown>>();
    const upsert = (raw: Record<string, unknown>) => {
      if (raw?.deletedFromCaspio === true) return;
      if (!isKaiserPlan(raw.CalAIM_MCO || raw.memberHealthPlan)) return;
      const mapped = mapCaspioMemberForAuthCheck(raw);
      if (!mapped?.clientId2) return;
      const existing = mergedByClient.get(mapped.clientId2) || {};
      mergedByClient.set(mapped.clientId2, { ...existing, ...raw, Client_ID2: mapped.clientId2 });
    };

    if (cacheSnap?.docs) {
      for (const doc of cacheSnap.docs) {
        upsert({ ...(doc.data() as Record<string, unknown>), Client_ID2: doc.data()?.Client_ID2 || doc.id });
      }
    }
    const liveMembers = Array.isArray(caspioResult.rawMembers)
      ? (caspioResult.rawMembers as Array<Record<string, unknown>>)
      : ((caspioResult.members || []) as Array<Record<string, unknown>>);
    liveMembers.forEach(upsert);

    const caspioMembers = Array.from(mergedByClient.values())
      .map((raw) => mapCaspioMemberForAuthCheck(raw))
      .filter((row): row is NonNullable<typeof row> => Boolean(row));

    const mifRows: T2038AuthCheckMifRow[] = [];
    masterSnap.docs.forEach((docSnap: { id: string; data: () => Record<string, unknown> }) => {
      if (docSnap.id === '_meta') return;
      const row = asMifRow(docSnap.data() || {}, 'master');
      if (row) mifRows.push(row);
    });

    const runDocs = runsSnap.docs as Array<{
      id: string;
      data: () => Record<string, unknown>;
      ref: { collection: (name: string) => { select: (...fields: string[]) => { get: () => Promise<{ docs: Array<{ data: () => Record<string, unknown> }> }> } } };
    }>;
    const runMemberLists = await mapInChunks(runDocs, 6, async (runDoc) => {
      const snap = await runDoc.ref.collection(ILS_MIF_RUN_MEMBERS_SUBCOLLECTION).select(...MIF_SELECT).get();
      return snap.docs
        .map((docSnap) => asMifRow(docSnap.data() || {}, 'run', { runId: runDoc.id }))
        .filter((row): row is T2038AuthCheckMifRow => Boolean(row));
    });
    runMemberLists.forEach((list) => mifRows.push(...list));

    const uploadDocs = uploadsSnap.docs as Array<{
      id: string;
      data: () => Record<string, unknown>;
      ref: { collection: (name: string) => { select: (...fields: string[]) => { get: () => Promise<{ docs: Array<{ data: () => Record<string, unknown> }> }> } } };
    }>;
    const uploadMemberLists = await mapInChunks(uploadDocs, 8, async (uploadDoc) => {
      const meta = uploadDoc.data() || {};
      const snap = await uploadDoc.ref
        .collection(ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION)
        .select(...MIF_SELECT)
        .get();
      return snap.docs
        .map((docSnap) =>
          asMifRow(docSnap.data() || {}, 'upload', {
            sourceFileName: clean(meta.fileName),
            mifDateKey: clean(meta.mifDateKey),
          })
        )
        .filter((row): row is T2038AuthCheckMifRow => Boolean(row));
    });
    uploadMemberLists.forEach((list) => mifRows.push(...list));

    const rows = buildT2038AuthDigitCheckRows({ caspioMembers, mifRows });
    const summary = summarizeT2038AuthDigitCheck(rows, {
      uploadedFiles: uploadsSnap.size,
      consolidationRuns: runsSnap.size,
    });

    return NextResponse.json({
      success: true,
      rows,
      summary,
      fetchedAt: new Date().toISOString(),
      sources: {
        caspioMembers: caspioMembers.length,
        liveCaspio: liveMembers.length,
        cacheKaiser: cacheSnap?.size || 0,
        masterRows: masterSnap.size,
        mifRowsLoaded: mifRows.length,
        refresh: forceRefresh,
      },
    });
  } catch (error: unknown) {
    console.error('[kaiser-t2038-auth-digit-check]', error);
    return NextResponse.json(
      {
        success: false,
        error: String((error as { message?: string })?.message || 'Failed to check T2038 authorization numbers.'),
      },
      { status: 500 }
    );
  }
}
