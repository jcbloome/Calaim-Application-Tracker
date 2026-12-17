import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { fetchAllCalAIMMembers, getCaspioCredentialsFromEnv, getCaspioToken } from '@/lib/caspio-api-utils';
import {
  buildConnectionsT2038ClaimPreview,
  buildEdiForConnectionsClaimPreviews,
  CONNECTIONS_CLAIM_SUBMIT_TABLE,
  resolveConnectionsClaimUserIdFk,
  validateConnectionsClaimDateOfService,
  type ClaimSubmitSubmitter,
  type ConnectionsT2038ClaimPreview,
} from '@/lib/kaiser-t2038-connections-claim-submit';
import {
  appendClaimAuditActivity,
  appendClaimPushedLog,
  appendClaimSdsSubmitLog,
  CASPIO_CLAIM_ACCEPTANCE_PENDING,
  CASPIO_CLAIM_STATUS_SUBMITTED,
  CASPIO_CLAIM_SUBMIT_DATE_FIELDS,
  pickCaspioClaimSubmitDateField,
  collectServiceDatesFromClaimRow,
  compactClaimRecordForStorage,
  DEFAULT_NOTES_CLAIMABLE_REASON,
  formatMonthLabel,
  evaluateAuthEndShortGapException,
  isBlankStatusQueueDos,
  isClaimRowSubmitted,
  isKaiserT2038ClaimRecord,
  isUnlinkedBlankClaimOrphan,
  justificationDocId,
  KAISER_T2038_CLAIM_AUDIT_CLAIMS_COLLECTION,
  KAISER_T2038_CLAIM_AUDIT_JUSTIFICATIONS_COLLECTION,
  KAISER_T2038_CLAIMS_PUSHED_LOG_COLLECTION,
  KAISER_T2038_SDS_SUBMIT_LOG_COLLECTION,
  monthKeyFromDate,
  normalizeClientId2Key,
  parseClaimServiceDate,
  pickClaimMcpPlan,
  type ClaimPushedLogEntry,
  type MonthJustification,
} from '@/lib/kaiser-t2038-claim-audit';
import { formatUsDate, parseDateOnly } from '@/lib/t2038-claims';
import { buildKaiserSdsCms1500SampleFromRawMember } from '@/lib/kaiser-sds-cms1500';
import {
  markKaiserSdsEdiFileLogStep3Complete,
  saveKaiserSdsEdiFileLog,
} from '@/lib/kaiser-sds-edi-file-log';
import {
  DEFAULT_T2038_CLAIM_SETTINGS,
  sanitizeT2038ClaimSettings,
  T2038_CLAIMS_SETTINGS_DOC,
} from '@/lib/t2038-claims';
import { DEFAULT_EDI_270_SETTINGS, EDI_SETTINGS_DOC_ID, type Edi270Settings } from '@/lib/x12-270';
import { BATCH_ELIGIBILITY_TEMPLATES_COLLECTION } from '@/lib/batch-eligibility';
import { getAllStaff } from '@/lib/staff-directory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

type ClaimTarget = { clientId2: string; monthKey: string };

function normalizeClientId2(value: unknown) {
  return String(value ?? '')
    .trim()
    .replace(/^0+(?=\d)/, '');
}

function parseTargets(body: Record<string, unknown>): ClaimTarget[] {
  const raw = Array.isArray(body.targets) ? body.targets : [];
  const out: ClaimTarget[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const row = (item || {}) as Record<string, unknown>;
    const clientId2 = String(row.clientId2 || '').trim();
    const monthKey = String(row.monthKey || '').trim();
    if (!clientId2 || !/^\d{4}-\d{2}$/.test(monthKey)) continue;
    const key = `${clientId2}__${monthKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ clientId2, monthKey });
  }
  return out;
}

async function loadMembersByClientId2() {
  const credentials = getCaspioCredentialsFromEnv();
  const result = await fetchAllCalAIMMembers(credentials, {
    includeRawData: true,
    forceRefresh: false,
    cacheTtlMs: 15 * 60 * 1000,
  });
  const rawMembers = (
    Array.isArray(result.rawMembers) ? result.rawMembers : result.members || []
  ) as Array<Record<string, unknown>>;
  const byId = new Map<string, Record<string, unknown>>();
  for (const raw of rawMembers) {
    const id = String(raw.Client_ID2 || raw.client_ID2 || raw.clientId2 || '').trim();
    if (!id) continue;
    byId.set(id, raw);
    const normalized = normalizeClientId2(id);
    if (normalized && !byId.has(normalized)) byId.set(normalized, raw);
  }
  return { byId, credentials };
}

async function loadClaimSettingsAndEdi() {
  let settings = DEFAULT_T2038_CLAIM_SETTINGS;
  let edi: Edi270Settings = { ...DEFAULT_EDI_270_SETTINGS };
  try {
    const { adminDb } = await import('@/firebase-admin');
    const [claimSnap, ediSnap] = await Promise.all([
      adminDb.doc(T2038_CLAIMS_SETTINGS_DOC).get(),
      adminDb.collection(BATCH_ELIGIBILITY_TEMPLATES_COLLECTION).doc(EDI_SETTINGS_DOC_ID).get(),
    ]);
    if (claimSnap.exists) settings = sanitizeT2038ClaimSettings(claimSnap.data());
    if (ediSnap.exists) edi = { ...DEFAULT_EDI_270_SETTINGS, ...(ediSnap.data() as Edi270Settings) };
  } catch {
    // keep defaults
  }
  return { settings, edi };
}

function normalizePersonKey(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function splitPersonName(name: string): { firstName: string; lastName: string } {
  const cleaned = String(name || '').trim();
  if (!cleaned) return { firstName: '', lastName: '' };
  if (cleaned.includes(',')) {
    const [last, first] = cleaned.split(',').map((part) => part.trim());
    return { firstName: first || '', lastName: last || '' };
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return { firstName: parts[0] || '', lastName: parts.slice(1).join(' ') };
}

function parseUsersRegistrationRow(row: Record<string, unknown>) {
  const userId = String(
    row.User_ID || row.user_id || row.ID || row.Table_ID || row.connect_tbl_usersregistration_User_ID || ''
  ).trim();
  const firstName = String(
    row.User_First || row.First_Name || row.FirstName || row.connect_tbl_usersregistration_User_First || ''
  ).trim();
  const lastName = String(
    row.User_Last || row.Last_Name || row.LastName || row.connect_tbl_usersregistration_User_Last || ''
  ).trim();
  const email = String(row.Email || row.User_Email || row.email || row.Work_Email || '')
    .trim()
    .toLowerCase();
  const fullName = String(
    row.User_First_Last ||
      row.User_Full_Name ||
      row.connect_tbl_usersregistration_User_First_Last ||
      `${firstName} ${lastName}`
  ).trim();
  return { userId, firstName, lastName, email, fullName };
}

/** Load connect_tbl_usersregistration rows (Firestore cache first, then Caspio). */
async function loadUsersRegistrationRows(adminDb: any): Promise<Record<string, unknown>[]> {
  try {
    const snap = await adminDb.collection('caspio_usersregistration_cache').limit(1500).get();
    if (!snap.empty) {
      return snap.docs.map((doc: { data: () => Record<string, unknown> }) => doc.data() || {});
    }
  } catch (err) {
    console.warn(
      '[kaiser-t2038-claim-submit] usersregistration cache load failed:',
      String((err as { message?: string })?.message || err)
    );
  }
  try {
    const credentials = getCaspioCredentialsFromEnv();
    const token = await getCaspioToken(credentials);
    for (const table of [
      'connect_tbl_usersregistration',
      'tbl_usersregistration',
      'usersregistration',
    ]) {
      const url = `${credentials.baseUrl}/integrations/rest/v3/tables/${encodeURIComponent(
        table
      )}/records?q.pageSize=500&q.pageNumber=1`;
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      });
      if (!response.ok) continue;
      const data = await response.json().catch(() => ({}));
      const rows = Array.isArray(data?.Result) ? data.Result : [];
      if (rows.length) return rows as Record<string, unknown>[];
    }
  } catch (err) {
    console.warn(
      '[kaiser-t2038-claim-submit] usersregistration Caspio load failed:',
      String((err as { message?: string })?.message || err)
    );
  }
  return [];
}

/**
 * Resolve User_First / User_Last / User_IDfk for the Kaiser Staff who is pushing.
 * Match connect_tbl_usersregistration by email, then by Kaiser Staff name (staff directory / auth name).
 */
async function resolveSubmitterFromKaiserStaff(
  adminDb: any,
  authz: { email?: string; name?: string; uid?: string }
): Promise<ClaimSubmitSubmitter> {
  const email = String(authz.email || '').trim().toLowerCase();
  let authName = String(authz.name || '').trim();

  // Prefer Firestore user display name when token name is blank.
  if (!authName && adminDb && authz.uid) {
    try {
      const userSnap = await adminDb.collection('users').doc(authz.uid).get();
      if (userSnap.exists) {
        const data = userSnap.data() || {};
        authName = String(data.displayName || data.name || data.fullName || '').trim();
      }
    } catch {
      // keep authName blank
    }
  }

  const staffFromEmail = getAllStaff().find((staff) => staff.email.toLowerCase() === email);
  const kaiserStaffName = String(staffFromEmail?.name || authName || '').trim();
  const fromAuth = splitPersonName(authName || kaiserStaffName);
  const fallbackId = resolveConnectionsClaimUserIdFk(email);

  const rows = await loadUsersRegistrationRows(adminDb);
  const nameKeys = new Set(
    [
      normalizePersonKey(kaiserStaffName),
      normalizePersonKey(authName),
      normalizePersonKey(`${fromAuth.firstName} ${fromAuth.lastName}`),
      normalizePersonKey(`${fromAuth.lastName} ${fromAuth.firstName}`),
      normalizePersonKey(`${fromAuth.lastName}, ${fromAuth.firstName}`),
    ].filter(Boolean)
  );

  let match: ReturnType<typeof parseUsersRegistrationRow> | null = null;
  if (email) {
    match =
      rows.map(parseUsersRegistrationRow).find((row) => row.email && row.email === email) || null;
  }
  if (!match && nameKeys.size) {
    match =
      rows.map(parseUsersRegistrationRow).find((row) => {
        const candidates = [
          normalizePersonKey(row.fullName),
          normalizePersonKey(`${row.firstName} ${row.lastName}`),
          normalizePersonKey(`${row.lastName} ${row.firstName}`),
          normalizePersonKey(`${row.lastName}, ${row.firstName}`),
        ];
        return candidates.some((key) => key && nameKeys.has(key));
      }) || null;
  }

  if (match) {
    const userIdNum = Number(match.userId);
    return {
      email: email || match.email,
      firstName: match.firstName || fromAuth.firstName,
      lastName: match.lastName || fromAuth.lastName,
      userIdFk: match.userId
        ? Number.isFinite(userIdNum) && userIdNum > 0
          ? userIdNum
          : match.userId
        : fallbackId,
    };
  }

  return {
    email,
    firstName: fromAuth.firstName,
    lastName: fromAuth.lastName,
    userIdFk: fallbackId,
  };
}

function rememberLastDos(map: Map<string, Date>, clientId2: string, date: Date) {
  const keys = [clientId2, normalizeClientId2(clientId2), normalizeClientId2Key(clientId2)].filter(
    Boolean
  );
  for (const key of keys) {
    const prev = map.get(key);
    if (!prev || date.getTime() > prev.getTime()) map.set(key, date);
  }
}

function rememberOccupiedMonth(map: Map<string, Set<string>>, clientId2: string, monthKey: string) {
  const key = String(monthKey || '').trim();
  if (!key) return;
  const keys = [clientId2, normalizeClientId2(clientId2), normalizeClientId2Key(clientId2)].filter(
    Boolean
  );
  for (const clientKey of keys) {
    const set = map.get(clientKey) || new Set<string>();
    set.add(key);
    map.set(clientKey, set);
  }
}

/**
 * Latest Date_of_Service + occupied calendar months from inventory / tool pushes.
 * Any Caspio claim row (blank or submitted) occupies its service month.
 */
async function loadLastDosByClientId2(
  adminDb: any,
  clientId2s: string[]
): Promise<{ lastByClient: Map<string, Date>; occupiedByClient: Map<string, Set<string>> }> {
  const wanted = new Set(
    clientId2s
      .map((id) => String(id || '').trim())
      .filter(Boolean)
      .flatMap((id) => [id, normalizeClientId2(id), normalizeClientId2Key(id)].filter(Boolean))
  );
  const lastByClient = new Map<string, Date>();
  const occupiedByClient = new Map<string, Set<string>>();
  if (!adminDb || !wanted.size) return { lastByClient, occupiedByClient };
  try {
    const [claimsSnap, justSnap] = await Promise.all([
      adminDb.collection(KAISER_T2038_CLAIM_AUDIT_CLAIMS_COLLECTION).limit(20000).get(),
      adminDb.collection(KAISER_T2038_CLAIM_AUDIT_JUSTIFICATIONS_COLLECTION).limit(5000).get(),
    ]);
    claimsSnap.docs.forEach((doc: { data: () => Record<string, unknown> }) => {
      const data = doc.data() || {};
      if (data.deleted === true) return;
      const record =
        data.record && typeof data.record === 'object'
          ? (data.record as Record<string, unknown>)
          : data;
      const clientId2 = String(
        record.Client_ID2 || record.client_ID2 || data.Client_ID2 || data.client_ID2 || data.clientId2 || ''
      ).trim();
      if (!clientId2 || !wanted.has(clientId2)) return;
      const dates = collectServiceDatesFromClaimRow(record);
      const fallback = parseClaimServiceDate(record.Date_of_Service || data.Date_of_Service);
      const allDates = dates.length ? dates : fallback ? [fallback] : [];
      for (const date of allDates) {
        rememberOccupiedMonth(occupiedByClient, clientId2, monthKeyFromDate(date));
        if (isClaimRowSubmitted(record)) rememberLastDos(lastByClient, clientId2, date);
      }
    });
    justSnap.docs.forEach((doc: { data: () => Record<string, unknown> }) => {
      const data = doc.data() || {};
      if (!String(data.caspioPushedAt || '').trim()) return;
      const clientId2 = String(data.clientId2 || '').trim();
      if (!clientId2 || !wanted.has(clientId2)) return;
      const dos =
        parseClaimServiceDate(data.caspioDateOfService) ||
        parseClaimServiceDate(data.dateOfService);
      if (dos) {
        rememberLastDos(lastByClient, clientId2, dos);
        rememberOccupiedMonth(occupiedByClient, clientId2, monthKeyFromDate(dos));
      }
      const monthKey = String(data.monthKey || '').trim();
      if (monthKey) rememberOccupiedMonth(occupiedByClient, clientId2, monthKey);
    });
  } catch (err) {
    console.warn(
      '[kaiser-t2038-claim-submit] last claimed DOS / occupied months load failed:',
      String((err as { message?: string })?.message || err)
    );
  }
  return { lastByClient, occupiedByClient };
}

function buildPreviewsForTargets(
  targets: ClaimTarget[],
  byId: Map<string, Record<string, unknown>>,
  submitter: ClaimSubmitSubmitter,
  settings: ReturnType<typeof sanitizeT2038ClaimSettings>,
  lastDosByClient: Map<string, Date> = new Map(),
  occupiedMonthsByClient: Map<string, Set<string>> = new Map()
) {
  const previews: ConnectionsT2038ClaimPreview[] = [];
  const missing: ClaimTarget[] = [];
  // Process earliest months first; chain occupied months within the same request.
  const ordered = [...targets].sort((a, b) => {
    const byClient = a.clientId2.localeCompare(b.clientId2);
    if (byClient) return byClient;
    return a.monthKey.localeCompare(b.monthKey);
  });
  const runningLastDos = new Map<string, Date>(lastDosByClient);
  const runningOccupied = new Map<string, Set<string>>();
  for (const [clientId, months] of occupiedMonthsByClient.entries()) {
    runningOccupied.set(clientId, new Set(months));
  }

  const occupiedForClient = (clientId2: string) => {
    const keys = [clientId2, normalizeClientId2(clientId2), normalizeClientId2Key(clientId2)].filter(
      Boolean
    ) as string[];
    const merged = new Set<string>();
    for (const key of keys) {
      const set = runningOccupied.get(key);
      if (set) set.forEach((month) => merged.add(month));
    }
    return merged;
  };
  const rememberOccupied = (clientId2: string, monthKey: string) => {
    const keys = [clientId2, normalizeClientId2(clientId2), normalizeClientId2Key(clientId2)].filter(
      Boolean
    ) as string[];
    for (const key of keys) {
      const set = runningOccupied.get(key) || new Set<string>();
      set.add(monthKey);
      runningOccupied.set(key, set);
    }
  };

  for (const target of ordered) {
    const raw =
      byId.get(target.clientId2) ||
      byId.get(normalizeClientId2(target.clientId2)) ||
      null;
    if (!raw) {
      missing.push(target);
      previews.push({
        id: `${target.clientId2}__${target.monthKey}`,
        clientId2: target.clientId2,
        monthKey: target.monthKey,
        monthLabel: target.monthKey,
        dateOfService: '',
        dateOfServiceIso: '',
        lastDateOfService: '',
        dosAdjustedForLastClaim: false,
        shortGapAuthEndException: null,
        memberName: target.clientId2,
        blockers: [`Member Client_ID2 ${target.clientId2} not found in CalAIM_tbl_Members cache`],
        displayFields: [],
        caspioBody: {},
        fromMember: {},
      });
      continue;
    }
    const lastDos =
      runningLastDos.get(target.clientId2) ||
      runningLastDos.get(normalizeClientId2(target.clientId2)) ||
      null;
    const preview = buildConnectionsT2038ClaimPreview({
      rawMember: raw,
      monthKey: target.monthKey,
      submitter,
      settings,
      lastDateOfService: lastDos,
      occupiedMonthKeys: occupiedForClient(target.clientId2),
    });
    previews.push(preview);
    if (preview.dateOfService && !preview.blockers.length) {
      rememberOccupied(target.clientId2, target.monthKey);
      const parsed = preview.dateOfServiceIso
        ? new Date(
            Number(preview.dateOfServiceIso.slice(0, 4)),
            Number(preview.dateOfServiceIso.slice(4, 6)) - 1,
            Number(preview.dateOfServiceIso.slice(6, 8))
          )
        : null;
      if (parsed && !Number.isNaN(parsed.getTime())) {
        runningLastDos.set(target.clientId2, parsed);
        const normalized = normalizeClientId2(target.clientId2);
        if (normalized) runningLastDos.set(normalized, parsed);
      }
    }
  }
  // Keep response order aligned with request targets when possible.
  const byKey = new Map(previews.map((preview) => [`${preview.clientId2}__${preview.monthKey}`, preview]));
  const sortedForResponse = targets
    .map((target) => byKey.get(`${target.clientId2}__${target.monthKey}`))
    .filter(Boolean) as ConnectionsT2038ClaimPreview[];
  return { previews: sortedForResponse.length ? sortedForResponse : previews, missing };
}

type UnsubmittedClaimRow = {
  id: string;
  caspioClaimPkId: string;
  clientId2: string;
  memberName: string;
  monthKey: string;
  monthLabel: string;
  caspioDateOfService: string;
  claimStatus: string;
};

async function fetchCaspioClaimsByPks(
  credentials: ReturnType<typeof getCaspioCredentialsFromEnv>,
  pks: string[]
): Promise<Array<Record<string, unknown>>> {
  if (!pks.length) return [];
  const token = await getCaspioToken(credentials);
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < pks.length; i += 100) {
    const chunk = pks.slice(i, i + 100).filter((pk) => /^\d+$/.test(pk));
    if (!chunk.length) continue;
    const params = new URLSearchParams();
    params.set('q.where', `PK_ID IN (${chunk.join(',')})`);
    params.set('q.limit', '1000');
    const url = `${credentials.baseUrl}/integrations/rest/v3/tables/${CONNECTIONS_CLAIM_SUBMIT_TABLE}/records?${params.toString()}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.warn(
        `[kaiser-t2038-claim-submit] blank-PK refresh failed (HTTP ${response.status}): ${text.slice(0, 160)}`
      );
      continue;
    }
    const json = (await response.json().catch(() => ({}))) as { Result?: Array<Record<string, unknown>> };
    if (Array.isArray(json.Result)) out.push(...json.Result);
  }
  return out;
}

type MemberCacheLite = {
  mco: string;
  firstName: string;
  lastName: string;
  authEnd: string;
};

/** CalAIM_MCO (+ name) from Firestore members cache — used to drop Health Net from Kaiser SDS. */
async function loadMemberCacheLiteByClientId2(
  adminDb: any,
  clientIds: string[]
): Promise<Map<string, MemberCacheLite>> {
  const out = new Map<string, MemberCacheLite>();
  const unique = [
    ...new Set(
      clientIds
        .map((id) => normalizeClientId2Key(id) || String(id || '').trim())
        .filter(Boolean)
    ),
  ];
  const chunkSize = 40;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (clientId2) => {
        try {
          const direct = await adminDb.collection('caspio_members_cache').doc(clientId2).get();
          let data: Record<string, unknown> | null = direct.exists ? direct.data() || {} : null;
          if (!data && /^\d+$/.test(clientId2)) {
            const snap = await adminDb
              .collection('caspio_members_cache')
              .where('Client_ID2', '==', clientId2)
              .limit(1)
              .get();
            if (!snap.empty) data = snap.docs[0].data() || {};
          }
          if (!data) return;
          const mco = pickClaimMcpPlan(data);
          const firstName = String(
            data.Senior_First || data.memberFirstName || data.Client_First || ''
          ).trim();
          const lastName = String(
            data.Senior_Last || data.memberLastName || data.Client_Last || ''
          ).trim();
          const authEnd = String(
            data.Authorization_End_Date_T2038 ||
              data.Authorization_End_T2038 ||
              data.Auth_End ||
              data.authorizationEnd ||
              ''
          ).trim();
          out.set(clientId2, { mco, firstName, lastName, authEnd });
          const rawId = String(data.Client_ID2 || data.client_ID2 || '').trim();
          const normalized = normalizeClientId2Key(rawId);
          if (normalized && normalized !== clientId2) {
            out.set(normalized, { mco, firstName, lastName, authEnd });
          }
        } catch {
          // best-effort — missing cache still filtered by claim MCP when present
        }
      })
    );
  }
  return out;
}

/**
 * Blank Claim_Status inventory for SDS. Re-reads those PK rows from Caspio first so statuses
 * updated outside the tracker (Payment Received / Claim Submitted) drop out of the queue.
 * Only DOS on/before today, last 3 months, ≥30 days after last claimed DOS, and sole claim
 * in that calendar month. Kaiser T2038 only — Health Net (claim MCP or member CalAIM_MCO) is excluded.
 */
async function loadUnsubmittedClaimInventory(adminDb: any): Promise<UnsubmittedClaimRow[]> {
  const snap = await adminDb.collection(KAISER_T2038_CLAIM_AUDIT_CLAIMS_COLLECTION).limit(20000).get();
  const blankDocs: Array<{
    ref: { set: (data: Record<string, unknown>, opts: { merge: boolean }) => Promise<unknown> };
    pkId: string;
    record: Record<string, unknown>;
    data: Record<string, unknown>;
  }> = [];
  /** clientKey::monthKey → claim PK ids (any Claim_Status). */
  const monthClaimPks = new Map<string, Set<string>>();
  /** Latest non-blank Claim_Status DOS per client (for ≥30-day spacing). */
  const lastSubmittedDosByClient = new Map<string, Date>();
  /** Calendar months that already have a non-blank Claim_Status row. */
  const submittedMonthsByClient = new Map<string, Set<string>>();
  const seenPk = new Set<string>();
  const rememberMonthPk = (clientKey: string, monthKey: string, pkId: string) => {
    if (!clientKey || !monthKey || !pkId) return;
    const key = `${clientKey}::${monthKey}`;
    const set = monthClaimPks.get(key) || new Set<string>();
    set.add(pkId);
    monthClaimPks.set(key, set);
  };
  snap.docs.forEach(
    (doc: {
      ref: { set: (data: Record<string, unknown>, opts: { merge: boolean }) => Promise<unknown> };
      data: () => Record<string, unknown>;
    }) => {
      const data = doc.data() || {};
      if (data.deleted === true) return;
      const record =
        data.record && typeof data.record === 'object'
          ? (data.record as Record<string, unknown>)
          : data;
      const clientId2 = normalizeClientId2Key(
        record.Client_ID2 || record.client_ID2 || data.clientId2 || ''
      );
      const dates = collectServiceDatesFromClaimRow(record);
      const dosDate = dates[0] || parseClaimServiceDate(record.Date_of_Service);
      const monthKey = dosDate ? monthKeyFromDate(dosDate) : '';
      const pkId = String(record.PK_ID || data.pkId || '').trim();
      if (clientId2 && monthKey && pkId) rememberMonthPk(clientId2, monthKey, pkId);
      if (isClaimRowSubmitted(record)) {
        if (clientId2 && dosDate) {
          const prev = lastSubmittedDosByClient.get(clientId2);
          if (!prev || dosDate.getTime() > prev.getTime()) {
            lastSubmittedDosByClient.set(clientId2, dosDate);
          }
        }
        if (clientId2 && monthKey) {
          const set = submittedMonthsByClient.get(clientId2) || new Set<string>();
          set.add(monthKey);
          submittedMonthsByClient.set(clientId2, set);
        }
        return;
      }
      // Junk duplicates with no Client_ID2 / MCP (e.g. Ganguet 6058–6060) — not SDS targets.
      if (isUnlinkedBlankClaimOrphan(record)) return;
      // Explicit non-Kaiser MCP on the claim row — never SDS for this Kaiser tool.
      if (!isKaiserT2038ClaimRecord(record, { allowUnknown: true })) return;
      if (!pkId || seenPk.has(pkId)) return;
      seenPk.add(pkId);
      blankDocs.push({ ref: doc.ref, pkId, record, data });
    }
  );

  const memberCache = await loadMemberCacheLiteByClientId2(
    adminDb,
    blankDocs.map((row) =>
      String(row.record.Client_ID2 || row.record.client_ID2 || row.data.clientId2 || '')
    )
  );

  const liveByPk = new Map<string, Record<string, unknown>>();
  let livePkLookupOk = false;
  try {
    const credentials = getCaspioCredentialsFromEnv();
    const liveRows = await fetchCaspioClaimsByPks(
      credentials,
      blankDocs.map((row) => row.pkId)
    );
    livePkLookupOk = true;
    for (const row of liveRows) {
      const pk = String(row.PK_ID || '').trim();
      if (pk) liveByPk.set(pk, row);
    }
  } catch (err) {
    console.warn('[kaiser-t2038-claim-submit] live blank-status sync failed; using inventory only', err);
  }

  const nowIso = new Date().toISOString();
  const out: UnsubmittedClaimRow[] = [];
  let droppedHealthNet = 0;
  let droppedMissingLive = 0;
  for (const blank of blankDocs) {
    const live = liveByPk.get(blank.pkId);
    // When Caspio PK lookup succeeded but this PK is gone, the blank was deleted in Caspio —
    // soft-delete inventory so SDS does not keep showing stale Firestore blanks.
    if (livePkLookupOk && !live) {
      droppedMissingLive += 1;
      try {
        await blank.ref.set(
          {
            deleted: true,
            deletedReason: 'missing_from_caspio',
            deletedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } catch {
        // skip soft-delete failures
      }
      continue;
    }
    const record = live ? { ...blank.record, ...live, PK_ID: blank.pkId } : blank.record;
    if (live) {
      const compact = compactClaimRecordForStorage(record);
      try {
        await blank.ref.set(
          {
            record: compact,
            pkId: blank.pkId,
            clientId2: String(compact.Client_ID2 || blank.data.clientId2 || ''),
            updatedAt: nowIso,
            deleted: false,
          },
          { merge: true }
        );
      } catch {
        // keep going — UI still uses in-memory record
      }
    }
    if (isClaimRowSubmitted(record)) continue;
    const clientId2 = String(
      record.Client_ID2 || record.client_ID2 || blank.data.clientId2 || ''
    ).trim();
    const clientKey = normalizeClientId2Key(clientId2) || clientId2;
    const memberLite = clientKey ? memberCache.get(clientKey) : undefined;
    // Kaiser T2038 SDS only — drop Health Net by claim MCP or member CalAIM_MCO (e.g. 10979).
    // allowUnknown: keep blank-MCP Kaiser rows when members cache has no hit.
    if (
      !isKaiserT2038ClaimRecord(record, {
        memberMco: memberLite?.mco,
        allowUnknown: true,
      })
    ) {
      droppedHealthNet += 1;
      try {
        await blank.ref.set(
          {
            deleted: true,
            deletedReason: 'non_kaiser_mcp',
            deletedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } catch {
        // skip soft-delete failures
      }
      continue;
    }
    const first =
      String(record.Client_First || '').trim() || memberLite?.firstName || '';
    const last = String(record.Client_Last || '').trim() || memberLite?.lastName || '';
    const memberName = [last, first].filter(Boolean).join(', ') || clientId2 || blank.pkId;
    const dates = collectServiceDatesFromClaimRow(record);
    const dosDate = dates[0] || parseClaimServiceDate(record.Date_of_Service);
    const caspioDateOfService = dosDate ? formatUsDate(dosDate) : '';
    const monthKey = dosDate ? monthKeyFromDate(dosDate) : '';
    // SDS / blank-status: last 3 months, DOS ≤ today, ≥30d after last claimed (or auth-end short gap).
    const lastSubmitted = clientKey ? lastSubmittedDosByClient.get(clientKey) || null : null;
    const occupiedSubmitted = clientKey
      ? Array.from(submittedMonthsByClient.get(clientKey) || [])
      : null;
    if (
      !isBlankStatusQueueDos(
        caspioDateOfService || record.Date_of_Service,
        undefined,
        lastSubmitted,
        memberLite?.authEnd || null,
        occupiedSubmitted
      )
    ) {
      continue;
    }
    if (!clientKey || !monthKey) continue;
    const peers = monthClaimPks.get(`${clientKey}::${monthKey}`) || new Set<string>();
    if (peers.size !== 1 || !peers.has(blank.pkId)) continue;
    const shortGap = evaluateAuthEndShortGapException({
      dateOfService: caspioDateOfService || String(record.Date_of_Service || ''),
      lastClaimedDos: lastSubmitted,
      authEnd: memberLite?.authEnd || null,
      occupiedMonthKeys: occupiedSubmitted,
    });
    if (shortGap) {
      console.info(
        `[kaiser-t2038-claim-submit] SDS inventory ${shortGap.summary} · client ${clientId2} · PK ${blank.pkId}`
      );
    }
    out.push({
      id: blank.pkId,
      caspioClaimPkId: blank.pkId,
      clientId2,
      memberName,
      monthKey,
      monthLabel: monthKey ? formatMonthLabel(monthKey) : '',
      caspioDateOfService,
      claimStatus: '',
    });
  }
  if (droppedHealthNet > 0) {
    console.info(
      `[kaiser-t2038-claim-submit] SDS inventory dropped ${droppedHealthNet} non-Kaiser / Health Net blank Claim_Status row(s)`
    );
  }
  if (droppedMissingLive > 0) {
    console.info(
      `[kaiser-t2038-claim-submit] SDS inventory soft-deleted ${droppedMissingLive} blank row(s) missing from Caspio (deleted PKs)`
    );
  }
  out.sort((a, b) => {
    const byName = a.memberName.localeCompare(b.memberName, undefined, { sensitivity: 'base' });
    if (byName) return byName;
    return String(b.caspioDateOfService).localeCompare(String(a.caspioDateOfService));
  });
  return out;
}

function parseClaimPkIds(body: Record<string, unknown>): string[] {
  return Array.isArray(body.claimPkIds)
    ? (body.claimPkIds as unknown[]).map((value) => String(value || '').trim()).filter(Boolean)
    : [];
}

function claimRowFromLiveCaspio(
  live: Record<string, unknown>,
  fallback?: Partial<UnsubmittedClaimRow>
): UnsubmittedClaimRow {
  const pkId = String(live.PK_ID || fallback?.caspioClaimPkId || '').trim();
  const clientId2 = String(
    live.Client_ID2 || live.client_ID2 || fallback?.clientId2 || ''
  ).trim();
  const first = String(live.Client_First || '').trim();
  const last = String(live.Client_Last || '').trim();
  const memberName =
    [last, first].filter(Boolean).join(', ') || fallback?.memberName || clientId2 || pkId;
  const dates = collectServiceDatesFromClaimRow(live);
  const dosDate = dates[0] || parseClaimServiceDate(live.Date_of_Service);
  const caspioDateOfService = dosDate
    ? formatUsDate(dosDate)
    : String(fallback?.caspioDateOfService || '').trim();
  const monthKey = dosDate ? monthKeyFromDate(dosDate) : String(fallback?.monthKey || '').trim();
  return {
    id: pkId,
    caspioClaimPkId: pkId,
    clientId2,
    memberName,
    monthKey,
    monthLabel: monthKey ? formatMonthLabel(monthKey) : '',
    caspioDateOfService,
    claimStatus: String(live.Claim_Status || fallback?.claimStatus || '').trim(),
  };
}

/**
 * SDS 837P from already-in-Caspio rows (blank or resubmit). Never inserts a new claim.
 */
function buildSdsEdiFromClaimRows(
  selected: UnsubmittedClaimRow[],
  byId: Map<string, Record<string, unknown>>,
  submitter: ClaimSubmitSubmitter,
  settings: typeof DEFAULT_T2038_CLAIM_SETTINGS,
  edi: Edi270Settings
) {
  const selectedWithMonth = selected.map((row) => {
    let monthKey = String(row.monthKey || '').trim();
    if (!monthKey && row.caspioDateOfService) {
      const dos = parseClaimServiceDate(row.caspioDateOfService);
      if (dos) monthKey = monthKeyFromDate(dos);
    }
    return { ...row, monthKey };
  });
  const claimTargets: ClaimTarget[] = [];
  const skippedPrep: Array<{ id: string; memberName: string; reason: string }> = [];
  for (const row of selectedWithMonth) {
    if (!row.clientId2) {
      skippedPrep.push({
        id: row.caspioClaimPkId,
        memberName: row.memberName || row.caspioClaimPkId,
        reason: 'Missing Client_ID2 on claim row',
      });
      continue;
    }
    if (!row.monthKey) {
      skippedPrep.push({
        id: row.caspioClaimPkId,
        memberName: row.memberName || row.clientId2,
        reason: `Missing Date_of_Service (PK ${row.caspioClaimPkId})`,
      });
      continue;
    }
    claimTargets.push({ clientId2: row.clientId2, monthKey: row.monthKey });
  }
  const rebuilt = buildPreviewsForTargets(
    claimTargets,
    byId,
    submitter,
    settings,
    new Map<string, Date>()
  );
  const dosByKey = new Map(
    selectedWithMonth.map((row) => [`${row.clientId2}__${row.monthKey}`, row.caspioDateOfService])
  );
  const ediPreviews: ConnectionsT2038ClaimPreview[] = [];
  const seenPreview = new Set<string>();
  for (const preview of rebuilt.previews) {
    const key = `${preview.clientId2}__${preview.monthKey}`;
    const storedDos = dosByKey.get(key);
    const dateOfService = storedDos || preview.dateOfService;
    if (!dateOfService) {
      skippedPrep.push({
        id: preview.id,
        memberName: preview.memberName,
        reason: 'No Date_of_Service for SDS line',
      });
      continue;
    }
    seenPreview.add(key);
    ediPreviews.push({
      ...preview,
      dateOfService,
      caspioBody: { ...preview.caspioBody, Date_of_Service: dateOfService },
      blockers: [],
    });
  }
  for (const row of selectedWithMonth) {
    const key = `${row.clientId2}__${row.monthKey}`;
    if (!row.clientId2 || !row.monthKey || seenPreview.has(key)) continue;
    if (!row.caspioDateOfService) continue;
    const raw = byId.get(row.clientId2) || byId.get(normalizeClientId2(row.clientId2)) || null;
    if (!raw) {
      skippedPrep.push({
        id: row.caspioClaimPkId,
        memberName: row.memberName || row.clientId2,
        reason: `Member Client_ID2 ${row.clientId2} not found for SDS EDI`,
      });
      continue;
    }
    const fallback = buildConnectionsT2038ClaimPreview({
      rawMember: raw,
      monthKey: row.monthKey,
      submitter,
      settings,
      lastDateOfService: null,
    });
    ediPreviews.push({
      ...fallback,
      dateOfService: row.caspioDateOfService,
      caspioBody: { ...fallback.caspioBody, Date_of_Service: row.caspioDateOfService },
      blockers: [],
    });
  }
  const ediBundle = buildEdiForConnectionsClaimPreviews(ediPreviews, byId, edi, settings);
  return {
    selectedWithMonth,
    ediBundle,
    skipped: [...skippedPrep, ...(ediBundle.skipped || [])],
  };
}

/** Recent SDS-marked Kaiser claims that staff can re-download individually. */
async function loadSdsResubmitInventory(adminDb: any): Promise<
  Array<UnsubmittedClaimRow & { claimSubmitToMcp: string; submittedAt: string }>
> {
  const snap = await adminDb.collection(KAISER_T2038_SDS_SUBMIT_LOG_COLLECTION).limit(2000).get();
  const latestByPk = new Map<
    string,
    {
      clientId2: string;
      memberName: string;
      monthKey: string;
      caspioDateOfService: string;
      claimSubmitToMcp: string;
      submittedAt: string;
    }
  >();
  const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  snap.docs.forEach((doc: { data: () => Record<string, unknown> }) => {
    const data = doc.data() || {};
    const pkId = String(data.caspioClaimPkId || '').trim();
    if (!pkId) return;
    const submittedAt = String(data.submittedAt || '').trim();
    const submittedMs = submittedAt ? Date.parse(submittedAt) : 0;
    if (submittedMs && submittedMs < cutoffMs) return;
    const prev = latestByPk.get(pkId);
    if (prev && String(prev.submittedAt).localeCompare(submittedAt) >= 0) return;
    latestByPk.set(pkId, {
      clientId2: String(data.clientId2 || '').trim(),
      memberName: String(data.memberName || '').trim(),
      monthKey: String(data.monthKey || '').trim(),
      caspioDateOfService: String(data.caspioDateOfService || '').trim(),
      claimSubmitToMcp: String(data.claimSubmitToMcp || '').trim(),
      submittedAt,
    });
  });
  const pkIds = [...latestByPk.keys()];
  const liveByPk = new Map<string, Record<string, unknown>>();
  try {
    const credentials = getCaspioCredentialsFromEnv();
    const liveRows = await fetchCaspioClaimsByPks(credentials, pkIds);
    for (const row of liveRows) {
      const pk = String(row.PK_ID || '').trim();
      if (pk) liveByPk.set(pk, row);
    }
  } catch (err) {
    console.warn('[kaiser-t2038-claim-submit] SDS resubmit live Caspio read failed', err);
  }
  const memberCache = await loadMemberCacheLiteByClientId2(
    adminDb,
    [...latestByPk.values()].map((row) => row.clientId2)
  );
  const out: Array<UnsubmittedClaimRow & { claimSubmitToMcp: string; submittedAt: string }> = [];
  for (const [pkId, log] of latestByPk) {
    const live = liveByPk.get(pkId);
    const record = live || {
      PK_ID: pkId,
      Client_ID2: log.clientId2,
      Date_of_Service: log.caspioDateOfService,
      Claim_Status: CASPIO_CLAIM_STATUS_SUBMITTED,
    };
    const clientId2 = String(record.Client_ID2 || log.clientId2 || '').trim();
    const clientKey = normalizeClientId2Key(clientId2) || clientId2;
    const memberLite = clientKey ? memberCache.get(clientKey) : undefined;
    if (
      !isKaiserT2038ClaimRecord(record, {
        memberMco: memberLite?.mco,
        allowUnknown: true,
      })
    ) {
      continue;
    }
    const row = claimRowFromLiveCaspio(record, {
      caspioClaimPkId: pkId,
      clientId2,
      memberName: log.memberName,
      monthKey: log.monthKey,
      caspioDateOfService: log.caspioDateOfService,
    });
    if (memberLite && (!row.memberName || row.memberName === clientId2)) {
      row.memberName = [memberLite.lastName, memberLite.firstName].filter(Boolean).join(', ') || row.memberName;
    }
    out.push({
      ...row,
      claimSubmitToMcp:
        String(
          live?.Claim_Submit_Date_To_MCP || live?.Claim_Submit_To_MCP || log.claimSubmitToMcp || ''
        ).trim() || log.claimSubmitToMcp,
      submittedAt: log.submittedAt,
    });
  }
  out.sort((a, b) => {
    const byTime = String(b.submittedAt).localeCompare(String(a.submittedAt));
    if (byTime) return byTime;
    const byName = a.memberName.localeCompare(b.memberName, undefined, { sensitivity: 'base' });
    if (byName) return byName;
    return String(a.caspioDateOfService).localeCompare(String(b.caspioDateOfService));
  });
  return out;
}

async function fetchCaspioClaimByPk(
  credentials: ReturnType<typeof getCaspioCredentialsFromEnv>,
  token: string,
  pkId: string
): Promise<Record<string, unknown> | null> {
  const params = new URLSearchParams();
  params.set('q.where', `PK_ID=${pkId}`);
  params.set('q.limit', '1');
  const url = `${credentials.baseUrl}/integrations/rest/v3/tables/${CONNECTIONS_CLAIM_SUBMIT_TABLE}/records?${params.toString()}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) return null;
  const json = (await response.json().catch(() => ({}))) as { Result?: Array<Record<string, unknown>> };
  return Array.isArray(json.Result) && json.Result[0] ? json.Result[0] : null;
}

async function putCaspioClaimFields(
  credentials: ReturnType<typeof getCaspioCredentialsFromEnv>,
  token: string,
  pkId: string,
  payload: Record<string, string>
) {
  const url = `${credentials.baseUrl}/integrations/rest/v3/tables/${CONNECTIONS_CLAIM_SUBMIT_TABLE}/records?q.where=${encodeURIComponent(`PK_ID=${pkId}`)}`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const text = await response.text().catch(() => '');
  return { ok: response.ok, status: response.status, text };
}

async function updateCaspioClaimSubmitted(
  credentials: ReturnType<typeof getCaspioCredentialsFromEnv>,
  token: string,
  pkId: string,
  submitDateUs: string
) {
  const live = await fetchCaspioClaimByPk(credentials, token, pkId);
  const preferred = pickCaspioClaimSubmitDateField(live);
  const dateFields = [
    preferred,
    ...CASPIO_CLAIM_SUBMIT_DATE_FIELDS.filter((field) => field !== preferred),
  ];
  let lastError = '';
  let usedField = preferred;
  let acceptanceWritten = false;
  for (const dateField of dateFields) {
    // Prefer writing Claim_Acceptance Pending with Claim Submitted + submit date.
    const payloadAttempts: Array<Record<string, string>> = [
      {
        Claim_Status: CASPIO_CLAIM_STATUS_SUBMITTED,
        Claim_Acceptance: CASPIO_CLAIM_ACCEPTANCE_PENDING,
        [dateField]: submitDateUs,
      },
      {
        Claim_Status: CASPIO_CLAIM_STATUS_SUBMITTED,
        [dateField]: submitDateUs,
      },
    ];
    for (const payload of payloadAttempts) {
      const result = await putCaspioClaimFields(credentials, token, pkId, payload);
      if (result.ok) {
        usedField = dateField;
        acceptanceWritten = Object.prototype.hasOwnProperty.call(payload, 'Claim_Acceptance');
        const verified = await fetchCaspioClaimByPk(credentials, token, pkId);
        const status = String(verified?.Claim_Status || '').trim();
        if (status && status !== CASPIO_CLAIM_STATUS_SUBMITTED) {
          throw new Error(
            `Caspio PK_ID ${pkId} Claim_Status is "${status}" after update (expected ${CASPIO_CLAIM_STATUS_SUBMITTED}).`
          );
        }
        return { payload, dateField: usedField, acceptanceWritten };
      }
      lastError = `Caspio update failed for PK_ID ${pkId} (HTTP ${result.status}): ${
        result.text.slice(0, 220) || 'update rejected'
      }`;
      // Unknown Claim_Acceptance — retry without it on same date field.
      if (
        Object.prototype.hasOwnProperty.call(payload, 'Claim_Acceptance') &&
        /FieldNotFound|not found|does not exist|Claim_Acceptance/i.test(result.text)
      ) {
        continue;
      }
      // Unknown date column — try the other submit-date field name.
      if (/FieldNotFound|not found|does not exist/i.test(result.text)) {
        break;
      }
      throw new Error(lastError);
    }
  }
  throw new Error(lastError || `Caspio update failed for PK_ID ${pkId}`);
}

async function insertCaspioClaim(
  credentials: ReturnType<typeof getCaspioCredentialsFromEnv>,
  token: string,
  body: Record<string, string | number>
) {
  // response=rows returns the inserted record (PK_ID) when the table allows it.
  const url = `${credentials.baseUrl}/integrations/rest/v3/tables/${CONNECTIONS_CLAIM_SUBMIT_TABLE}/records?response=rows`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text().catch(() => '');
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  if (!response.ok) {
    console.error('[kaiser-t2038-claim-submit] Caspio insert failed', {
      status: response.status,
      bodyKeys: Object.keys(body),
      response: text.slice(0, 500),
    });
    throw new Error(
      `Caspio insert failed (HTTP ${response.status}): ${text.slice(0, 280) || response.statusText}`
    );
  }
  // Some Caspio apps return 200 with Message / success:false instead of HTTP 4xx.
  const message = String(json.Message || json.message || json.Error || json.error || '').trim();
  if (/fail|error|invalid|denied|required/i.test(message) && !json.Result) {
    console.error('[kaiser-t2038-claim-submit] Caspio insert rejected', {
      bodyKeys: Object.keys(body),
      response: text.slice(0, 500),
    });
    throw new Error(`Caspio insert rejected: ${message.slice(0, 280)}`);
  }
  const result = Array.isArray(json.Result) ? json.Result[0] : json.Result || json;
  return result as Record<string, unknown>;
}

async function logGeneratedClaimAuditEdi(opts: {
  adminDb: any;
  authz: { email?: string; name?: string };
  body: Record<string, unknown>;
  action: string;
  edi: string;
  skippedCount: number;
  claims: Array<{
    clientId2?: string;
    memberName?: string;
    dateOfService?: string;
    caspioClaimPkId?: string;
    monthKey?: string;
    patientControlNumber?: string;
  }>;
  fallbackFileName: string;
}) {
  if (!opts.edi) return '';
  try {
    const saved = await saveKaiserSdsEdiFileLog(opts.adminDb, {
      source: 'claim_audit',
      action: opts.action,
      fileName: String(opts.body.fileName || '').trim() || opts.fallbackFileName,
      edi: opts.edi,
      skippedCount: opts.skippedCount,
      claims: opts.claims,
      createdByEmail: opts.authz.email || '',
      createdByName: opts.authz.name || '',
    });
    return saved.id;
  } catch (error) {
    console.error('[kaiser-t2038-claim-submit] SDS file log failed', error);
    return '';
  }
}

function claimsFromEdiBundle(
  ediClaims: Array<{
    patientControlNumber?: string;
    lastName?: string;
    firstName?: string;
    serviceDateYyyymmdd?: string;
  }>,
  rows: Array<{
    clientId2?: string;
    memberName?: string;
    caspioDateOfService?: string;
    caspioClaimPkId?: string;
    monthKey?: string;
  }> = []
) {
  return ediClaims.map((claim, index) => {
    const control = String(claim.patientControlNumber || '').trim();
    const row =
      rows.find((candidate) => {
        const clientId2 = String(candidate.clientId2 || '').trim();
        return (
          Boolean(clientId2) &&
          (control === clientId2 ||
            control.startsWith(`${clientId2}-`) ||
            control.includes(`-${clientId2}-`))
        );
      }) ||
      rows[index] ||
      {};
    return {
      clientId2: String(row.clientId2 || '').trim(),
      memberName:
        String(row.memberName || '').trim() ||
        [claim.lastName, claim.firstName].filter(Boolean).join(', '),
      dateOfService: String(row.caspioDateOfService || claim.serviceDateYyyymmdd || '').trim(),
      caspioClaimPkId: String(row.caspioClaimPkId || '').trim(),
      monthKey: String(row.monthKey || '').trim(),
      patientControlNumber: control,
    };
  });
}

export async function POST(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || 'preview').trim().toLowerCase();
    const targets = parseTargets(body);
    if (
      !targets.length &&
      action !== 'edi_pushed' &&
      action !== 'list_pushed' &&
      action !== 'list_unsubmitted' &&
      action !== 'edi_unsubmitted' &&
      action !== 'mark_sds_submitted' &&
      action !== 'list_sds_submitted' &&
      action !== 'list_sds_resubmit' &&
      action !== 'edi_resubmit' &&
      action !== 'reopen_sds_unsubmitted' &&
      action !== 'cms1500_samples'
    ) {
      return NextResponse.json(
        { success: false, error: 'Provide targets: [{ clientId2, monthKey }].' },
        { status: 400 }
      );
    }

    const { adminDb } = await import('@/firebase-admin');

    if (action === 'list_unsubmitted') {
      const entries = await loadUnsubmittedClaimInventory(adminDb);
      return NextResponse.json({
        success: true,
        action: 'list_unsubmitted',
        entries,
        message:
          'Already in Caspio with blank Claim_Status — do not insert again. Select for SDS EDI, then mark Claim Submitted after transmit.',
      });
    }

    if (action === 'list_sds_resubmit') {
      const entries = await loadSdsResubmitInventory(adminDb);
      return NextResponse.json({
        success: true,
        action: 'list_sds_resubmit',
        entries,
        message:
          'Recent SDS-marked Kaiser claims. Select one or more to re-download 837P. Reopen Claim_Status if SDS rejected the first upload.',
      });
    }

    if (action === 'list_sds_submitted') {
      const snap = await adminDb.collection(KAISER_T2038_SDS_SUBMIT_LOG_COLLECTION).limit(2000).get();
      const entries = snap.docs.map((doc: { id: string; data: () => Record<string, unknown> }) => {
        const data = doc.data() || {};
        return {
          id: doc.id,
          clientId2: String(data.clientId2 || '').trim(),
          monthKey: String(data.monthKey || '').trim(),
          memberName: String(data.memberName || '').trim(),
          caspioClaimPkId: String(data.caspioClaimPkId || '').trim(),
          caspioDateOfService: String(data.caspioDateOfService || '').trim(),
          claimSubmitToMcp: String(data.claimSubmitToMcp || '').trim(),
          claimStatus: String(data.claimStatus || '').trim(),
          submittedAt: String(data.submittedAt || '').trim(),
          actorName: String(data.actorName || '').trim(),
          actorEmail: String(data.actorEmail || '').trim(),
          batchId: String(data.batchId || '').trim(),
        };
      });
      entries.sort((a: { submittedAt: string }, b: { submittedAt: string }) =>
        String(b.submittedAt).localeCompare(String(a.submittedAt))
      );
      return NextResponse.json({ success: true, action: 'list_sds_submitted', entries });
    }

    if (action === 'list_pushed') {
      const snap = await adminDb
        .collection(KAISER_T2038_CLAIMS_PUSHED_LOG_COLLECTION)
        .limit(2000)
        .get();
      const entries: ClaimPushedLogEntry[] = snap.docs.map(
        (doc: { id: string; data: () => Record<string, unknown> }) => {
          const data = doc.data() || {};
          return {
            id: doc.id,
            clientId2: String(data.clientId2 || '').trim(),
            monthKey: String(data.monthKey || '').trim(),
            memberName: String(data.memberName || '').trim(),
            monthLabel:
              String(data.monthLabel || '').trim() ||
              formatMonthLabel(String(data.monthKey || '').trim()),
            caspioPushedAt: String(data.caspioPushedAt || '').trim(),
            caspioClaimPkId: String(data.caspioClaimPkId || '').trim(),
            caspioDateOfService: String(data.caspioDateOfService || '').trim(),
            table: String(data.table || CONNECTIONS_CLAIM_SUBMIT_TABLE).trim(),
            actorName: String(data.actorName || '').trim(),
            actorEmail: String(data.actorEmail || '').trim(),
            actorUid: String(data.actorUid || '').trim(),
            wasRepushOverride: Boolean(data.wasRepushOverride),
            repushOverrideReason: String(data.repushOverrideReason || '').trim(),
            shortGapAuthEndException: Boolean(data.shortGapAuthEndException),
            shortGapAuthEndReason: String(data.shortGapAuthEndReason || '').trim(),
          };
        }
      );
      entries.sort((a, b) => String(b.caspioPushedAt).localeCompare(String(a.caspioPushedAt)));

      // Fallback: synthesize from justifications when the dedicated log is still empty.
      if (!entries.length) {
        const justSnap = await adminDb
          .collection(KAISER_T2038_CLAIM_AUDIT_JUSTIFICATIONS_COLLECTION)
          .limit(5000)
          .get();
        for (const doc of justSnap.docs as Array<{
          id: string;
          data: () => Record<string, unknown>;
        }>) {
          const data = doc.data() || {};
          const pushedAt = String(data.caspioPushedAt || '').trim();
          if (!pushedAt) continue;
          const clientId2 = String(data.clientId2 || '').trim();
          const monthKey = String(data.monthKey || '').trim();
          if (!clientId2 || !monthKey) continue;
          entries.push({
            id: `synth-${doc.id}`,
            clientId2,
            monthKey,
            memberName: String(data.memberName || '').trim(),
            monthLabel: formatMonthLabel(monthKey),
            caspioPushedAt: pushedAt,
            caspioClaimPkId: String(data.caspioClaimPkId || '').trim(),
            caspioDateOfService: String(data.caspioDateOfService || '').trim(),
            table: CONNECTIONS_CLAIM_SUBMIT_TABLE,
            actorName: String(data.justifiedBy || data.justifiedByEmail || '').trim(),
            actorEmail: String(data.justifiedByEmail || '').trim(),
            actorUid: String(data.uid || '').trim(),
            wasRepushOverride: false,
            repushOverrideReason: '',
            shortGapAuthEndException: false,
            shortGapAuthEndReason: '',
          });
        }
        entries.sort((a, b) => String(b.caspioPushedAt).localeCompare(String(a.caspioPushedAt)));
      }

      return NextResponse.json({ success: true, action: 'list_pushed', entries });
    }

    const [{ byId, credentials }, { settings, edi }, submitter] = await Promise.all([
      loadMembersByClientId2(),
      loadClaimSettingsAndEdi(),
      resolveSubmitterFromKaiserStaff(adminDb, {
        email: authz.email,
        name: authz.name,
        uid: authz.uid,
      }),
    ]);
    const timingMaps =
      targets.length > 0
        ? await loadLastDosByClientId2(
            adminDb,
            targets.map((target) => target.clientId2)
          )
        : { lastByClient: new Map<string, Date>(), occupiedByClient: new Map<string, Set<string>>() };
    const lastDosByClient = timingMaps.lastByClient;
    const occupiedMonthsByClient = timingMaps.occupiedByClient;
    const { previews, missing } =
      targets.length > 0
        ? buildPreviewsForTargets(
            targets,
            byId,
            submitter,
            settings,
            lastDosByClient,
            occupiedMonthsByClient
          )
        : { previews: [] as ConnectionsT2038ClaimPreview[], missing: [] as ClaimTarget[] };

    if (action === 'cms1500_samples') {
      const inventory = await loadUnsubmittedClaimInventory(adminDb);
      const samples = [];
      const skipped: Array<{ id: string; memberName: string; reason: string }> = [];
      for (const row of inventory) {
        const clientId2 = String(row.clientId2 || '').trim();
        const raw = byId.get(clientId2) || byId.get(normalizeClientId2(clientId2)) || null;
        const dos = parseDateOnly(row.caspioDateOfService) || parseClaimServiceDate(row.caspioDateOfService);
        if (!clientId2 || !raw) {
          skipped.push({
            id: row.caspioClaimPkId,
            memberName: row.memberName || clientId2 || row.caspioClaimPkId,
            reason: 'Member not found for CMS-1500 sample',
          });
          continue;
        }
        if (!dos) {
          skipped.push({
            id: row.caspioClaimPkId,
            memberName: row.memberName || clientId2,
            reason: 'Missing Date_of_Service for CMS-1500 sample',
          });
          continue;
        }
        samples.push({
          id: row.caspioClaimPkId,
          caspioClaimPkId: row.caspioClaimPkId,
          clientId2,
          memberName: row.memberName,
          monthKey: row.monthKey,
          monthLabel: row.monthLabel,
          dateOfService: row.caspioDateOfService,
          sample: buildKaiserSdsCms1500SampleFromRawMember(raw, clientId2, settings, dos),
        });
      }
      return NextResponse.json({
        success: true,
        action: 'cms1500_samples',
        samples,
        skipped,
        settings,
      });
    }

    if (action === 'preview') {
      return NextResponse.json({
        success: true,
        action: 'preview',
        table: CONNECTIONS_CLAIM_SUBMIT_TABLE,
        submitter,
        previewCount: previews.length,
        readyCount: previews.filter((row) => row.blockers.length === 0).length,
        blockedCount: previews.filter((row) => row.blockers.length > 0).length,
        missingMemberCount: missing.length,
        previews,
      });
    }

    if (action === 'push') {
      // Push one claim at a time when previewId is set; otherwise push all ready claims.
      const previewId = String(body.previewId || '').trim();
      const allowRepushOverride = body.allowRepushOverride === true;
      const repushOverrideReason = String(body.repushOverrideReason || '').trim();
      if (allowRepushOverride && repushOverrideReason.length < 8) {
        return NextResponse.json(
          {
            success: false,
            error: 'Re-push override requires a reason (at least 8 characters).',
          },
          { status: 400 }
        );
      }
      let toPush = previewId
        ? previews.filter((row) => row.id === previewId)
        : previews.filter((row) => row.blockers.length === 0);
      // Fallback: match target client+month when id string differs after rebuild.
      if (previewId && !toPush.length && targets.length === 1) {
        const target = targets[0];
        toPush = previews.filter(
          (row) => row.clientId2 === target.clientId2 && row.monthKey === target.monthKey
        );
      }
      if (!toPush.length) {
        return NextResponse.json(
          {
            success: false,
            error: previewId
              ? `No ready preview for id ${previewId}${
                  previews[0]?.blockers?.length
                    ? ` (${previews.map((row) => row.blockers.join('; ')).filter(Boolean).join(' · ')})`
                    : ''
                }.`
              : 'No claimable previews ready to push (all blocked).',
            previews,
          },
          { status: 400 }
        );
      }

      const token = await getCaspioToken(credentials);
      const results: Array<{
        id: string;
        clientId2: string;
        monthKey: string;
        ok: boolean;
        alreadyPushed?: boolean;
        repushOverride?: boolean;
        pkId?: string;
        caspioPushedAt?: string;
        error?: string;
        caspioBody: Record<string, string | number>;
      }> = [];

      const dateOfServiceOverride = String(body.dateOfService || '').trim();

      for (const preview of toPush) {
        const docId = justificationDocId(preview.clientId2, preview.monthKey);
        const ref = adminDb.collection(KAISER_T2038_CLAIM_AUDIT_JUSTIFICATIONS_COLLECTION).doc(docId);
        try {
          const existing = await ref.get();
          const existingData = (existing.exists ? existing.data() : {}) as Record<string, unknown>;
          const alreadyAt = String(existingData?.caspioPushedAt || '').trim();
          if (alreadyAt && !allowRepushOverride) {
            // Hard-block re-push unless staff explicitly overrides.
            results.push({
              id: preview.id,
              clientId2: preview.clientId2,
              monthKey: preview.monthKey,
              ok: false,
              alreadyPushed: true,
              pkId: String(existingData?.caspioClaimPkId || ''),
              caspioPushedAt: alreadyAt,
              error: `Already pushed on ${alreadyAt.slice(0, 10)} — cannot push again without override.`,
              caspioBody: preview.caspioBody,
            });
            continue;
          }

          const overrideDos =
            toPush.length === 1 && dateOfServiceOverride ? dateOfServiceOverride : '';
          const finalDos = overrideDos || preview.dateOfService;
          const lastDos =
            lastDosByClient.get(preview.clientId2) ||
            lastDosByClient.get(normalizeClientId2(preview.clientId2)) ||
            lastDosByClient.get(normalizeClientId2Key(preview.clientId2)) ||
            null;
          const occupied =
            occupiedMonthsByClient.get(preview.clientId2) ||
            occupiedMonthsByClient.get(normalizeClientId2(preview.clientId2)) ||
            occupiedMonthsByClient.get(normalizeClientId2Key(preview.clientId2)) ||
            new Set<string>();
          const authEnd = String(preview.caspioBody?.Auth_End || '').trim();
          // Re-push override of the same month is allowed; other occupied months still block.
          const occupiedForPush = new Set(occupied);
          if (alreadyAt && allowRepushOverride) occupiedForPush.delete(preview.monthKey);
          const timing = validateConnectionsClaimDateOfService({
            dateOfService: finalDos,
            lastDateOfService: lastDos,
            occupiedMonthKeys: occupiedForPush,
            authEnd,
          });
          const shortGapFlag =
            timing.shortGapAuthEndException ||
            (preview as { shortGapAuthEndException?: typeof timing.shortGapAuthEndException })
              .shortGapAuthEndException ||
            null;
          const fieldBlockers = (preview.blockers || []).filter(
            (msg) =>
              !/Date_of_Service|after today|one claim per calendar month|already has a Caspio claim|days after last claimed|since last claimed/i.test(
                msg
              )
          );
          const allBlockers = [...timing.blockers, ...fieldBlockers];
          if (allBlockers.length) {
            results.push({
              id: preview.id,
              clientId2: preview.clientId2,
              monthKey: preview.monthKey,
              ok: false,
              error: allBlockers.join(' · '),
              caspioBody: preview.caspioBody,
            });
            continue;
          }

          const caspioBody = {
            ...preview.caspioBody,
            ...(finalDos ? { Date_of_Service: finalDos } : {}),
          };

          const inserted = await insertCaspioClaim(credentials, token, caspioBody);
          const pkId = String(
            (inserted as Record<string, unknown>)?.PK_ID ||
              (inserted as Record<string, unknown>)?.Record_ID ||
              ''
          );
          const caspioPushedAt = new Date().toISOString();
          const wasRepush = Boolean(alreadyAt);
          const payload: MonthJustification = {
            clientId2: preview.clientId2,
            monthKey: preview.monthKey,
            disposition: 'claimable',
            reason: DEFAULT_NOTES_CLAIMABLE_REASON,
            justifiedBy: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
            justifiedByEmail: String(authz.email || '').trim(),
            updatedAt: caspioPushedAt,
            caspioPushedAt,
            caspioClaimPkId: pkId,
            caspioDateOfService: finalDos,
          };
          await ref.set(
            {
              ...payload,
              uid: authz.uid,
              ...(wasRepush
                ? {
                    caspioRepushOverrideAt: caspioPushedAt,
                    caspioRepushOverrideReason: repushOverrideReason,
                    caspioPriorClaimPkId: String(existingData?.caspioClaimPkId || ''),
                  }
                : {}),
            },
            { merge: true }
          );
          if (shortGapFlag) {
            console.info(
              `[kaiser-t2038-claim-submit] ${shortGapFlag.summary} · client ${preview.clientId2}`
            );
          }
          await appendClaimAuditActivity(adminDb, {
            clientId2: preview.clientId2,
            monthKey: preview.monthKey,
            memberName: preview.memberName || '',
            action: wasRepush ? 'claim_repush_override' : 'claim_pushed',
            summary: wasRepush
              ? `Re-pushed ${preview.monthLabel || preview.monthKey} to Caspio (override)${
                  finalDos ? ` · DOS ${finalDos}` : ''
                }${pkId ? ` · PK_ID ${pkId}` : ''} · ${repushOverrideReason}${
                  shortGapFlag ? ` · ${shortGapFlag.summary}` : ''
                }`
              : `Pushed ${preview.monthLabel || preview.monthKey} to Caspio${
                  finalDos ? ` · DOS ${finalDos}` : ''
                }${pkId ? ` · PK_ID ${pkId}` : ''}${shortGapFlag ? ` · ${shortGapFlag.summary}` : ''}`,
            actorName: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
            actorEmail: String(authz.email || '').trim(),
            actorUid: String(authz.uid || ''),
            createdAt: caspioPushedAt,
            meta: {
              caspioClaimPkId: pkId,
              caspioDateOfService: finalDos || '',
              table: CONNECTIONS_CLAIM_SUBMIT_TABLE,
              ...(wasRepush ? { repushOverrideReason, priorPushedAt: alreadyAt } : {}),
              ...(shortGapFlag
                ? {
                    shortGapAuthEndException: 'true',
                    shortGapAuthEndReason: shortGapFlag.summary,
                    shortGapDaysAfterLast: String(shortGapFlag.daysAfterLast),
                    shortGapAuthEnd: shortGapFlag.authEnd,
                  }
                : {}),
            },
          });
          await appendClaimPushedLog(adminDb, {
            clientId2: preview.clientId2,
            monthKey: preview.monthKey,
            memberName: preview.memberName || '',
            monthLabel: preview.monthLabel || formatMonthLabel(preview.monthKey),
            caspioPushedAt,
            caspioClaimPkId: pkId,
            caspioDateOfService: finalDos || '',
            table: CONNECTIONS_CLAIM_SUBMIT_TABLE,
            actorName: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
            actorEmail: String(authz.email || '').trim(),
            actorUid: String(authz.uid || ''),
            wasRepushOverride: wasRepush,
            repushOverrideReason: wasRepush ? repushOverrideReason : '',
            shortGapAuthEndException: Boolean(shortGapFlag),
            shortGapAuthEndReason: shortGapFlag?.summary || '',
          });
          // Chain month occupancy for multi-month batches in the same request.
          const parsedFinal = parseDateOnly(finalDos);
          if (parsedFinal) {
            rememberLastDos(lastDosByClient, preview.clientId2, parsedFinal);
            rememberOccupiedMonth(
              occupiedMonthsByClient,
              preview.clientId2,
              monthKeyFromDate(parsedFinal)
            );
          }
          rememberOccupiedMonth(occupiedMonthsByClient, preview.clientId2, preview.monthKey);
          results.push({
            id: preview.id,
            clientId2: preview.clientId2,
            monthKey: preview.monthKey,
            ok: true,
            pkId,
            caspioPushedAt,
            caspioBody,
            alreadyPushed: wasRepush,
            repushOverride: wasRepush,
          });
        } catch (err: unknown) {
          results.push({
            id: preview.id,
            clientId2: preview.clientId2,
            monthKey: preview.monthKey,
            ok: false,
            error: String((err as { message?: string })?.message || err),
            caspioBody: preview.caspioBody,
          });
        }
      }

      const pushed = results.filter((row) => row.ok);
      const already = results.filter((row) => row.alreadyPushed && !row.ok);
      const failed = results.filter((row) => !row.ok);
      const ediTargets = toPush.filter((preview) =>
        results.some((row) => row.id === preview.id && row.ok)
      );
      const ediBundle = buildEdiForConnectionsClaimPreviews(ediTargets, byId, edi, settings);
      const fileLogId = await logGeneratedClaimAuditEdi({
        adminDb,
        authz,
        body,
        action: 'push',
        edi: ediBundle.edi,
        skippedCount: ediBundle.skipped.length,
        claims: claimsFromEdiBundle(ediBundle.claims),
        fallbackFileName: `kaiser-t2038-sds-pushed-${new Date().toISOString().slice(0, 10)}.edi`,
      });

      return NextResponse.json({
        success: failed.length === 0,
        action: 'push',
        table: CONNECTIONS_CLAIM_SUBMIT_TABLE,
        pushedCount: pushed.length,
        alreadyPushedCount: already.length,
        failedCount: failed.length,
        results,
        edi: ediBundle.edi,
        ediIncluded: ediBundle.included,
        ediSkipped: ediBundle.skipped,
        fileLogId,
        error:
          failed.length > 0
            ? failed.map((row) => row.error || `${row.clientId2}/${row.monthKey} failed`).join(' · ')
            : undefined,
        message:
          failed.length === 0
            ? `Pushed ${pushed.length} claim(s) to ${CONNECTIONS_CLAIM_SUBMIT_TABLE}${
                already.length ? ` · ${already.length} already pushed` : ''
              }. Download EDI for Smart Data Solutions.`
            : `Pushed ${pushed.length}, failed ${failed.length}: ${failed
                .map((row) => row.error || 'unknown')
                .join(' · ')}`,
      });
    }

    if (action === 'edi' || action === 'edi_pushed') {
      let ediPreviews = previews.filter((row) => row.blockers.length === 0);
      if (action === 'edi_pushed') {
        const pushedDosByKey = new Map<string, string>();
        let pushedTargets: ClaimTarget[] = targets;

        if (!pushedTargets.length) {
          const snap = await adminDb
            .collection(KAISER_T2038_CLAIM_AUDIT_JUSTIFICATIONS_COLLECTION)
            .limit(5000)
            .get();
          const discovered: ClaimTarget[] = [];
          snap.docs.forEach((doc: { data: () => Record<string, unknown> }) => {
            const data = doc.data() || {};
            if (!String(data.caspioPushedAt || '').trim()) return;
            const clientId2 = String(data.clientId2 || '').trim();
            const monthKey = String(data.monthKey || '').trim();
            if (!clientId2 || !/^\d{4}-\d{2}$/.test(monthKey)) return;
            discovered.push({ clientId2, monthKey });
            const dos = String(data.caspioDateOfService || '').trim();
            if (dos) pushedDosByKey.set(`${clientId2}__${monthKey}`, dos);
          });
          pushedTargets = discovered;
        } else {
          // Prefer stored DOS from justifications for selected targets.
          const snap = await adminDb
            .collection(KAISER_T2038_CLAIM_AUDIT_JUSTIFICATIONS_COLLECTION)
            .limit(5000)
            .get();
          const wanted = new Set(pushedTargets.map((t) => `${t.clientId2}__${t.monthKey}`));
          snap.docs.forEach((doc: { data: () => Record<string, unknown> }) => {
            const data = doc.data() || {};
            if (!String(data.caspioPushedAt || '').trim()) return;
            const clientId2 = String(data.clientId2 || '').trim();
            const monthKey = String(data.monthKey || '').trim();
            const key = `${clientId2}__${monthKey}`;
            if (!wanted.has(key)) return;
            const dos = String(data.caspioDateOfService || '').trim();
            if (dos) pushedDosByKey.set(key, dos);
          });
        }

        const timing = await loadLastDosByClientId2(
          adminDb,
          pushedTargets.map((target) => target.clientId2)
        );
        const rebuilt = buildPreviewsForTargets(
          pushedTargets,
          byId,
          submitter,
          settings,
          timing.lastByClient,
          timing.occupiedByClient
        );
        // Already-pushed claims use the stored DOS; skip re-applying "future DOS" / spacing
        // blockers that would block a brand-new push — these rows already went to Caspio.
        const ready: ConnectionsT2038ClaimPreview[] = [];
        for (const preview of rebuilt.previews) {
          const storedDos = pushedDosByKey.get(`${preview.clientId2}__${preview.monthKey}`);
          const dateOfService = storedDos || preview.dateOfService;
          if (!dateOfService) continue;
          ready.push({
            ...preview,
            dateOfService,
            caspioBody: { ...preview.caspioBody, Date_of_Service: dateOfService },
            blockers: [],
          });
        }
        ediPreviews = ready;
      }
      const ediBundle = buildEdiForConnectionsClaimPreviews(ediPreviews, byId, edi, settings);
      const fileLogId = await logGeneratedClaimAuditEdi({
        adminDb,
        authz,
        body,
        action,
        edi: ediBundle.edi,
        skippedCount: ediBundle.skipped.length,
        claims: claimsFromEdiBundle(
          ediBundle.claims,
          ediPreviews.map((preview) => ({
            clientId2: preview.clientId2,
            memberName: preview.memberName,
            caspioDateOfService: preview.dateOfService,
            monthKey: preview.monthKey,
          }))
        ),
        fallbackFileName: `kaiser-t2038-sds-pushed-${new Date().toISOString().slice(0, 10)}.edi`,
      });
      return NextResponse.json({
        success: true,
        action,
        edi: ediBundle.edi,
        included: ediBundle.included,
        skipped: ediBundle.skipped,
        previews: ediPreviews,
        fileLogId,
      });
    }

    if (action === 'edi_unsubmitted') {
      // Already in Caspio (blank Claim_Status) — SDS only, never insert a new claim row.
      const pkIds = parseClaimPkIds(body);
      const inventory = await loadUnsubmittedClaimInventory(adminDb);
      const selected = pkIds.length
        ? inventory.filter((row) => pkIds.includes(row.caspioClaimPkId))
        : inventory;
      if (!selected.length) {
        return NextResponse.json(
          {
            success: false,
            error: 'No blank Claim_Status claims selected (already inputted in Caspio).',
          },
          { status: 400 }
        );
      }
      const built = buildSdsEdiFromClaimRows(selected, byId, submitter, settings, edi);
      if (!built.ediBundle.edi) {
        return NextResponse.json(
          {
            success: false,
            action: 'edi_unsubmitted',
            error:
              built.skipped[0]?.reason ||
              'EDI builder returned an empty file for the selected blank Claim_Status claims.',
            skipped: built.skipped,
            selectedCount: selected.length,
            included: 0,
          },
          { status: 400 }
        );
      }
      const fileLogId = await logGeneratedClaimAuditEdi({
        adminDb,
        authz,
        body,
        action: 'edi_unsubmitted',
        edi: built.ediBundle.edi,
        skippedCount: built.skipped.length,
        claims: claimsFromEdiBundle(built.ediBundle.claims, selected),
        fallbackFileName: `kaiser-t2038-sds-unsubmitted-${new Date().toISOString().slice(0, 10)}.edi`,
      });
      return NextResponse.json({
        success: true,
        action: 'edi_unsubmitted',
        edi: built.ediBundle.edi,
        included: built.ediBundle.included,
        skipped: built.skipped,
        selectedCount: selected.length,
        fileLogId,
        message:
          'SDS 837P for claims already in Caspio (blank Claim_Status). After portal transmit, mark Claim Submitted.',
      });
    }

    if (action === 'edi_resubmit') {
      // Re-download SDS 837P for claims already marked submitted (e.g. SDS rejected Shannon / Perez).
      const pkIds = parseClaimPkIds(body);
      if (!pkIds.length) {
        return NextResponse.json(
          { success: false, error: 'Select one or more SDS claim PK_IDs to re-download.' },
          { status: 400 }
        );
      }
      const inventory = await loadSdsResubmitInventory(adminDb);
      const byPk = new Map(inventory.map((row) => [row.caspioClaimPkId, row]));
      const missing = pkIds.filter((pkId) => !byPk.has(pkId));
      const selected: UnsubmittedClaimRow[] = [];
      if (missing.length) {
        const liveRows = await fetchCaspioClaimsByPks(credentials, missing);
        for (const live of liveRows) {
          if (
            !isKaiserT2038ClaimRecord(live, {
              allowUnknown: true,
            })
          ) {
            continue;
          }
          selected.push(claimRowFromLiveCaspio(live));
        }
      }
      for (const pkId of pkIds) {
        const row = byPk.get(pkId);
        if (row) selected.push(row);
      }
      const unique = new Map(selected.map((row) => [row.caspioClaimPkId, row]));
      const selectedRows = pkIds
        .map((pkId) => unique.get(pkId))
        .filter(Boolean) as UnsubmittedClaimRow[];
      if (!selectedRows.length) {
        return NextResponse.json(
          {
            success: false,
            error: 'No Kaiser SDS claims found for the selected PK_IDs.',
          },
          { status: 400 }
        );
      }
      const built = buildSdsEdiFromClaimRows(selectedRows, byId, submitter, settings, edi);
      if (!built.ediBundle.edi) {
        return NextResponse.json(
          {
            success: false,
            action: 'edi_resubmit',
            error:
              built.skipped[0]?.reason ||
              'EDI builder returned an empty file for the selected SDS resubmit claims.',
            skipped: built.skipped,
            selectedCount: selectedRows.length,
            included: 0,
          },
          { status: 400 }
        );
      }
      const fileLogId = await logGeneratedClaimAuditEdi({
        adminDb,
        authz,
        body,
        action: 'edi_resubmit',
        edi: built.ediBundle.edi,
        skippedCount: built.skipped.length,
        claims: claimsFromEdiBundle(built.ediBundle.claims, selectedRows),
        fallbackFileName: `kaiser-t2038-sds-resubmit-${new Date().toISOString().slice(0, 10)}.edi`,
      });
      return NextResponse.json({
        success: true,
        action: 'edi_resubmit',
        edi: built.ediBundle.edi,
        included: built.ediBundle.included,
        skipped: built.skipped,
        selectedCount: selectedRows.length,
        fileLogId,
        message:
          'SDS 837P resubmit file. Upload in SDS. Caspio Claim_Status is unchanged unless you reopen the rows first.',
      });
    }

    if (action === 'mark_sds_submitted') {
      const pkIds = Array.isArray(body.claimPkIds)
        ? (body.claimPkIds as unknown[])
            .map((value) => String(value || '').trim())
            .filter(Boolean)
        : [];
      const submitDateRaw = String(body.claimSubmitToMcp || body.submitDate || '').trim();
      const forceAlreadySubmitted = Boolean(
        body.forceAlreadySubmitted || body.confirmAlreadyMarked || body.override
      );
      // Default to today when staff omit the date after SDS upload.
      const submitParsed =
        parseDateOnly(submitDateRaw) || parseDateOnly(new Date().toLocaleDateString('en-US'));
      if (!pkIds.length) {
        return NextResponse.json(
          { success: false, error: 'Provide claimPkIds for claims transmitted to SDS.' },
          { status: 400 }
        );
      }
      if (!submitParsed) {
        return NextResponse.json(
          { success: false, error: 'Provide claimSubmitToMcp date (MM/DD/YYYY).' },
          { status: 400 }
        );
      }
      const submitDateUs = formatUsDate(submitParsed);
      const inventory = await loadUnsubmittedClaimInventory(adminDb);
      const byPk = new Map(inventory.map((row) => [row.caspioClaimPkId, row]));
      // Also allow marking when inventory already refreshed — load raw claims by PK.
      const token = await getCaspioToken(credentials);

      // Warn when Step 3 already ran for these claim rows (unless staff confirm override).
      if (!forceAlreadySubmitted) {
        const liveRows = await fetchCaspioClaimsByPks(credentials, pkIds);
        const alreadyMarked = liveRows
          .map((row) => {
            const pkId = String(row.PK_ID || row.pkId || '').trim();
            const status = String(row.Claim_Status || '').trim();
            const statusNorm = status.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
            if (statusNorm !== 'claim submitted') return null;
            const meta = byPk.get(pkId);
            const memberName =
              String(
                row.Client_Name ||
                  [row.Client_Last, row.Client_First].filter(Boolean).join(', ') ||
                  meta?.memberName ||
                  ''
              ).trim() || pkId;
            const dos = String(
              row.Date_of_Service || row.DOS || meta?.caspioDateOfService || ''
            ).trim();
            const acceptance = String(row.Claim_Acceptance || '').trim();
            const submitDate = String(
              row.Claim_Submit_Date_To_MCP || row.Claim_Submit_To_MCP || ''
            ).trim();
            return {
              pkId,
              memberName,
              dateOfService: dos,
              claimStatus: status,
              claimAcceptance: acceptance,
              claimSubmitToMcp: submitDate,
            };
          })
          .filter(Boolean) as Array<{
          pkId: string;
          memberName: string;
          dateOfService: string;
          claimStatus: string;
          claimAcceptance: string;
          claimSubmitToMcp: string;
        }>;
        if (alreadyMarked.length) {
          const sample = alreadyMarked
            .slice(0, 6)
            .map((row) =>
              [row.memberName, row.dateOfService ? `DOS ${row.dateOfService}` : '', `PK ${row.pkId}`]
                .filter(Boolean)
                .join(' · ')
            )
            .join('\n');
          return NextResponse.json(
            {
              success: false,
              needsConfirmAlreadyMarked: true,
              alreadyMarkedCount: alreadyMarked.length,
              alreadyMarked,
              error: `${alreadyMarked.length} claim(s) already have Claim_Status = Claim Submitted. Confirm to overwrite.`,
              message: `${alreadyMarked.length} claim(s) were already marked Step 3 before:\n${sample}${
                alreadyMarked.length > 6 ? '\n…' : ''
              }`,
            },
            { status: 409 }
          );
        }
      }

      const batchId = `sds-${Date.now().toString(36)}`;
      const submittedAt = new Date().toISOString();
      const results: Array<{
        pkId: string;
        ok: boolean;
        error?: string;
        clientId2?: string;
        dateOfService?: string;
      }> = [];

      for (const pkId of pkIds) {
        const meta = byPk.get(pkId);
        try {
          const updated = await updateCaspioClaimSubmitted(credentials, token, pkId, submitDateUs);
          // Update Firestore claim inventory so audit queues drop the blank-status row.
          const claimSnap = await adminDb
            .collection(KAISER_T2038_CLAIM_AUDIT_CLAIMS_COLLECTION)
            .where('pkId', '==', pkId)
            .limit(5)
            .get();
          for (const doc of claimSnap.docs as Array<{
            ref: { set: (data: Record<string, unknown>, opts: { merge: boolean }) => Promise<unknown> };
            data: () => Record<string, unknown>;
          }>) {
            const data = doc.data() || {};
            const record =
              data.record && typeof data.record === 'object'
                ? { ...(data.record as Record<string, unknown>) }
                : { ...data };
            record.Claim_Status = CASPIO_CLAIM_STATUS_SUBMITTED;
            if (updated.acceptanceWritten) {
              record.Claim_Acceptance = CASPIO_CLAIM_ACCEPTANCE_PENDING;
            }
            record[updated.dateField] = submitDateUs;
            record.Claim_Submit_Date_To_MCP = submitDateUs;
            record.Claim_Submit_To_MCP = submitDateUs;
            record.PK_ID = record.PK_ID || pkId;
            const compact = compactClaimRecordForStorage(record);
            await doc.ref.set(
              {
                record: compact,
                pkId,
                clientId2: String(compact.Client_ID2 || data.clientId2 || meta?.clientId2 || ''),
                updatedAt: submittedAt,
              },
              { merge: true }
            );
          }
          const clientId2 = meta?.clientId2 || '';
          const monthKey = meta?.monthKey || '';
          const dos = meta?.caspioDateOfService || '';
          await appendClaimSdsSubmitLog(adminDb, {
            clientId2,
            monthKey,
            memberName: meta?.memberName || '',
            caspioClaimPkId: pkId,
            caspioDateOfService: dos,
            claimSubmitToMcp: submitDateUs,
            claimStatus: CASPIO_CLAIM_STATUS_SUBMITTED,
            submittedAt,
            actorName: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
            actorEmail: String(authz.email || '').trim(),
            actorUid: String(authz.uid || ''),
            batchId,
          });
          if (clientId2 && monthKey) {
            await appendClaimAuditActivity(adminDb, {
              clientId2,
              monthKey,
              memberName: meta?.memberName || '',
              action: 'sds_submitted',
              summary: `SDS uploaded · Claim_Status ${CASPIO_CLAIM_STATUS_SUBMITTED} · Claim_Acceptance ${CASPIO_CLAIM_ACCEPTANCE_PENDING} · Claim_Submit_Date_To_MCP ${submitDateUs}${
                dos ? ` · DOS ${dos}` : ''
              } · PK_ID ${pkId}`,
              actorName: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
              actorEmail: String(authz.email || '').trim(),
              actorUid: String(authz.uid || ''),
              createdAt: submittedAt,
              meta: {
                caspioClaimPkId: pkId,
                claimSubmitToMcp: submitDateUs,
                claimStatus: CASPIO_CLAIM_STATUS_SUBMITTED,
                claimAcceptance: CASPIO_CLAIM_ACCEPTANCE_PENDING,
                batchId,
              },
            });
          }
          results.push({ pkId, ok: true, clientId2, dateOfService: dos });
        } catch (err: unknown) {
          results.push({
            pkId,
            ok: false,
            error: String((err as { message?: string })?.message || err),
            clientId2: meta?.clientId2 || '',
            dateOfService: meta?.caspioDateOfService || '',
          });
        }
      }

      const okCount = results.filter((row) => row.ok).length;
      const failCount = results.filter((row) => !row.ok).length;
      let fileLogIdsMarked: string[] = [];
      if (okCount > 0) {
        try {
          fileLogIdsMarked = await markKaiserSdsEdiFileLogStep3Complete(adminDb, {
            fileLogId: String(body.fileLogId || '').trim(),
            claimPkIds: results.filter((row) => row.ok).map((row) => row.pkId),
            actorName: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
            actorEmail: String(authz.email || '').trim(),
            completedAt: submittedAt,
          });
        } catch (err) {
          console.error('[kaiser-t2038-claim-submit] Step 3 file-log mark failed', err);
        }
      }
      return NextResponse.json({
        success: failCount === 0,
        action: 'mark_sds_submitted',
        batchId,
        claimSubmitToMcp: submitDateUs,
        claimStatus: CASPIO_CLAIM_STATUS_SUBMITTED,
        claimAcceptance: CASPIO_CLAIM_ACCEPTANCE_PENDING,
        updatedCount: okCount,
        failedCount: failCount,
        fileLogIdsMarked,
        results,
        message:
          failCount === 0
            ? `Marked ${okCount} claim(s) Claim Submitted · Claim_Acceptance Pending · Claim_Submit_Date_To_MCP ${submitDateUs}`
            : `Updated ${okCount}, failed ${failCount}`,
        error:
          failCount > 0
            ? results
                .filter((row) => !row.ok)
                .map((row) => row.error || row.pkId)
                .join(' · ')
            : undefined,
      });
    }

    if (action === 'reopen_sds_unsubmitted') {
      const pkIds = parseClaimPkIds(body);
      if (!pkIds.length) {
        return NextResponse.json(
          { success: false, error: 'Provide claimPkIds to reopen as blank Claim_Status.' },
          { status: 400 }
        );
      }
      const token = await getCaspioToken(credentials);
      const reopenedAt = new Date().toISOString();
      const results: Array<{ pkId: string; ok: boolean; error?: string; clientId2?: string }> = [];
      for (const pkId of pkIds) {
        try {
          const live = await fetchCaspioClaimByPk(credentials, token, pkId);
          if (!live) throw new Error(`Caspio PK_ID ${pkId} not found.`);
          if (
            !isKaiserT2038ClaimRecord(live, {
              allowUnknown: true,
            })
          ) {
            throw new Error(`PK_ID ${pkId} is not a Kaiser T2038 claim.`);
          }
          const dateField = pickCaspioClaimSubmitDateField(live);
          const payload: Record<string, string> = { Claim_Status: '' };
          const put = await putCaspioClaimFields(credentials, token, pkId, payload);
          if (!put.ok) {
            throw new Error(
              `Caspio reopen failed for PK_ID ${pkId} (HTTP ${put.status}): ${
                put.text.slice(0, 220) || 'update rejected'
              }`
            );
          }
          const verified = await fetchCaspioClaimByPk(credentials, token, pkId);
          if (!verified) {
            throw new Error(`Caspio PK_ID ${pkId} could not be re-read after reopen.`);
          }
          if (isClaimRowSubmitted(verified)) {
            throw new Error(
              `Caspio PK_ID ${pkId} still has Claim_Status "${String(verified.Claim_Status || '').trim()}".`
            );
          }
          const claimSnap = await adminDb
            .collection(KAISER_T2038_CLAIM_AUDIT_CLAIMS_COLLECTION)
            .where('pkId', '==', pkId)
            .limit(5)
            .get();
          for (const doc of claimSnap.docs as Array<{
            ref: { set: (data: Record<string, unknown>, opts: { merge: boolean }) => Promise<unknown> };
            data: () => Record<string, unknown>;
          }>) {
            const data = doc.data() || {};
            const record =
              data.record && typeof data.record === 'object'
                ? { ...(data.record as Record<string, unknown>) }
                : { ...data };
            record.Claim_Status = '';
            record.PK_ID = record.PK_ID || pkId;
            const compact = compactClaimRecordForStorage(record);
            await doc.ref.set(
              {
                record: compact,
                pkId,
                clientId2: String(compact.Client_ID2 || data.clientId2 || live.Client_ID2 || ''),
                updatedAt: reopenedAt,
              },
              { merge: true }
            );
          }
          const clientId2 = String(live.Client_ID2 || '').trim();
          const dates = collectServiceDatesFromClaimRow(live);
          const dosDate = dates[0] || parseClaimServiceDate(live.Date_of_Service);
          const monthKey = dosDate ? monthKeyFromDate(dosDate) : '';
          const memberName = [live.Client_Last, live.Client_First]
            .map((part) => String(part || '').trim())
            .filter(Boolean)
            .join(', ');
          if (clientId2 && monthKey) {
            await appendClaimAuditActivity(adminDb, {
              clientId2,
              monthKey,
              memberName,
              action: 'sds_reopened',
              summary: `SDS resubmit · reopened Claim_Status blank · PK_ID ${pkId}${
                dateField && live[dateField] ? ` · prior ${dateField} ${live[dateField]}` : ''
              }`,
              actorName: String(authz.name || authz.email || authz.uid || 'Admin').trim(),
              actorEmail: String(authz.email || '').trim(),
              actorUid: String(authz.uid || ''),
              createdAt: reopenedAt,
              meta: { caspioClaimPkId: pkId },
            });
          }
          results.push({ pkId, ok: true, clientId2 });
        } catch (err: unknown) {
          results.push({
            pkId,
            ok: false,
            error: String((err as { message?: string })?.message || err),
          });
        }
      }
      const okCount = results.filter((row) => row.ok).length;
      const failCount = results.filter((row) => !row.ok).length;
      return NextResponse.json({
        success: failCount === 0,
        action: 'reopen_sds_unsubmitted',
        updatedCount: okCount,
        failedCount: failCount,
        results,
        message:
          failCount === 0
            ? `Reopened ${okCount} claim(s) to blank Claim_Status for SDS resubmit.`
            : `Reopened ${okCount}, failed ${failCount}`,
        error:
          failCount > 0
            ? results
                .filter((row) => !row.ok)
                .map((row) => row.error || row.pkId)
                .join(' · ')
            : undefined,
      });
    }

    return NextResponse.json(
      {
        success: false,
        error: `Unknown action "${action}". Use preview | push | edi | edi_pushed | list_pushed | list_unsubmitted | edi_unsubmitted | mark_sds_submitted | list_sds_submitted | list_sds_resubmit | edi_resubmit | reopen_sds_unsubmitted | cms1500_samples.`,
      },
      { status: 400 }
    );
  } catch (err: unknown) {
    console.error('[kaiser-t2038-claim-submit]', err);
    return NextResponse.json(
      { success: false, error: String((err as { message?: string })?.message || err) },
      { status: 500 }
    );
  }
}
