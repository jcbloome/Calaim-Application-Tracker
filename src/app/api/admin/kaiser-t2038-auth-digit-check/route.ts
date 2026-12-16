import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { fetchAllCalAIMMembers, getCaspioCredentialsFromEnv, getCaspioToken } from '@/lib/caspio-api-utils';
import { caspioWriteBlockedResponse, isCaspioWriteReadOnly } from '@/lib/caspio-write-guard';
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
  caspioAuthUpdateFromMif,
  caspioHousingUpdateFromMif,
  mapCaspioMemberForAuthCheck,
  summarizeT2038AuthDigitCheck,
  type T2038AuthCheckMifRow,
  type T2038AuthDigitCheckRow,
  type T2038AuthDigitCheckSummary,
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
  'memberResidentialAddress',
  'memberResidentialCity',
  'memberResidentialZip',
  'memberAddress',
  'memberCity',
  'memberZip',
  'memberState',
  'sourceFileName',
  'mifDateKey',
  'mifOriginalColumns',
] as const;

const UPDATE_ACTIONS = [
  'update_auth',
  'update_address',
  'update_all_auth',
  'update_all_address',
  'update_all',
] as const;

type UpdateAction = (typeof UPDATE_ACTIONS)[number];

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
    memberResidentialAddress: data.memberResidentialAddress,
    memberResidentialCity: data.memberResidentialCity,
    memberResidentialZip: data.memberResidentialZip,
    memberAddress: data.memberAddress,
    memberCity: data.memberCity,
    memberZip: data.memberZip,
    memberState: data.memberState,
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

async function loadAuthCheck(opts: {
  adminDb: { collection: (name: string) => any };
  forceRefresh: boolean;
}): Promise<{
  rows: T2038AuthDigitCheckRow[];
  summary: T2038AuthDigitCheckSummary;
  sources: Record<string, number | boolean>;
}> {
  const credentials = getCaspioCredentialsFromEnv();
  const cacheCollection = opts.adminDb.collection('caspio_members_cache');

  const [caspioResult, cacheSnap, masterSnap, runsSnap, uploadsSnap] = await Promise.all([
    fetchAllCalAIMMembers(credentials, { includeRawData: true, forceRefresh: opts.forceRefresh }),
    cacheCollection.where('CalAIM_MCO', '==', 'Kaiser').limit(10000).get().catch(() => null),
    opts.adminDb.collection(ILS_MIF_MASTER_COLLECTION).select(...MIF_SELECT).get(),
    opts.adminDb.collection(ILS_MIF_CONSOLIDATION_RUNS_COLLECTION).select('createdAtIso', 'sourceFiles').get(),
    opts.adminDb.collection(ILS_MIF_UPLOADED_FILES_COLLECTION).select('fileName', 'mifDateKey').get(),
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

  return {
    rows,
    summary,
    sources: {
      caspioMembers: caspioMembers.length,
      liveCaspio: liveMembers.length,
      cacheKaiser: cacheSnap?.size || 0,
      masterRows: masterSnap.size,
      mifRowsLoaded: mifRows.length,
      refresh: opts.forceRefresh,
    },
  };
}

async function putCaspioMemberFields(clientId2: string, updates: Record<string, string>) {
  const credentials = getCaspioCredentialsFromEnv();
  const token = await getCaspioToken(credentials);
  const escapedClientId2 = clientId2.replace(/'/g, "''");
  const whereClause = `Client_ID2='${escapedClientId2}'`;
  const apiUrl = `${credentials.baseUrl}/integrations/rest/v3/tables/CalAIM_tbl_Members/records?q.where=${encodeURIComponent(whereClause)}`;
  const caspioRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(updates),
  });
  if (!caspioRes.ok) {
    const text = await caspioRes.text().catch(() => '');
    throw new Error(`Caspio update failed (${caspioRes.status}): ${text}`.slice(0, 500));
  }
  const payload = (await caspioRes.json().catch(() => ({}))) as { RecordsAffected?: number };
  if (typeof payload.RecordsAffected === 'number' && payload.RecordsAffected < 1) {
    throw new Error('Caspio did not update a matching member record.');
  }
}

function patchForRow(row: T2038AuthDigitCheckRow, action: UpdateAction): Record<string, string> | null {
  const patch: Record<string, string> = {};
  if (action === 'update_auth' || action === 'update_all_auth' || action === 'update_all') {
    const authPatch = caspioAuthUpdateFromMif(row);
    if (authPatch) Object.assign(patch, authPatch);
  }
  if (action === 'update_address' || action === 'update_all_address' || action === 'update_all') {
    const addressPatch = caspioHousingUpdateFromMif(row);
    if (addressPatch) Object.assign(patch, addressPatch);
  }
  return Object.keys(patch).length ? patch : null;
}

function targetRows(rows: T2038AuthDigitCheckRow[], action: UpdateAction, clientIds: string[]) {
  const wanted = new Set(clientIds.filter(Boolean));
  if (action === 'update_auth' || action === 'update_address') {
    return rows.filter((row) => wanted.has(row.clientId2) && patchForRow(row, action));
  }
  return rows.filter((row) => patchForRow(row, action));
}

export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const forceRefresh = String(request.nextUrl.searchParams.get('refresh') || '').trim() === 'true';
    const loaded = await loadAuthCheck({ adminDb: authz.adminDb, forceRefresh });
    return NextResponse.json({
      success: true,
      rows: loaded.rows,
      summary: loaded.summary,
      fetchedAt: new Date().toISOString(),
      sources: loaded.sources,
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

export async function POST(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  if (isCaspioWriteReadOnly()) {
    return NextResponse.json(caspioWriteBlockedResponse(), { status: 423 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = clean(body.action) as UpdateAction;
    if (!UPDATE_ACTIONS.includes(action)) {
      return NextResponse.json({ success: false, error: 'Unknown update action.' }, { status: 400 });
    }
    const clientIds = Array.isArray(body.clientIds)
      ? body.clientIds.map((value) => clean(value)).filter(Boolean)
      : [clean(body.clientId2)].filter(Boolean);
    if ((action === 'update_auth' || action === 'update_address') && !clientIds.length) {
      return NextResponse.json({ success: false, error: 'clientId2 is required.' }, { status: 400 });
    }

    const loaded = await loadAuthCheck({ adminDb: authz.adminDb, forceRefresh: true });
    const rowsToUpdate = targetRows(loaded.rows, action, clientIds);
    if (!rowsToUpdate.length) {
      return NextResponse.json({
        success: true,
        updated: 0,
        failed: 0,
        skipped: clientIds.length || loaded.rows.length,
        results: [],
        message: 'No Caspio records needed an update from the MIF.',
      });
    }

    const results: Array<{ clientId2: string; ok: boolean; fields: string[]; error?: string }> = [];
    await mapInChunks(rowsToUpdate, 3, async (row) => {
      const patch = patchForRow(row, action);
      if (!patch) {
        results.push({ clientId2: row.clientId2, ok: true, fields: [] });
        return;
      }
      try {
        await putCaspioMemberFields(row.clientId2, patch);
        await authz.adminDb
          .collection('caspio_members_cache')
          .doc(row.clientId2)
          .set({ ...patch, Client_ID2: row.clientId2 }, { merge: true })
          .catch(() => null);
        results.push({ clientId2: row.clientId2, ok: true, fields: Object.keys(patch) });
      } catch (error: unknown) {
        results.push({
          clientId2: row.clientId2,
          ok: false,
          fields: Object.keys(patch),
          error: String((error as { message?: string })?.message || 'Caspio update failed.'),
        });
      }
    });

    const updated = results.filter((row) => row.ok && row.fields.length).length;
    const failed = results.filter((row) => !row.ok).length;
    try {
      await authz.adminDb.collection('kaiser_t2038_auth_check_caspio_updates').add({
        action,
        updated,
        failed,
        clientIds: results.map((row) => row.clientId2),
        actorUid: authz.uid,
        actorEmail: authz.email || null,
        actorName: authz.name || null,
        createdAtIso: new Date().toISOString(),
      });
    } catch {
      // Audit log is best-effort.
    }

    return NextResponse.json({
      success: failed === 0,
      updated,
      failed,
      results,
      error: failed ? `${failed} Caspio update${failed === 1 ? '' : 's'} failed.` : undefined,
    });
  } catch (error: unknown) {
    console.error('[kaiser-t2038-auth-digit-check POST]', error);
    return NextResponse.json(
      {
        success: false,
        error: String((error as { message?: string })?.message || 'Failed to update Caspio from the MIF.'),
      },
      { status: 500 }
    );
  }
}
