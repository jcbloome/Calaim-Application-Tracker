import { NextRequest, NextResponse } from 'next/server';
import { getCaspioCredentialsFromEnv, getCaspioToken, transformCaspioMember } from '@/lib/caspio-api-utils';
import { isHardcodedAdminEmail } from '@/lib/admin-emails';
import { writeChangeEvents } from '@/lib/global-change-log-server';
import { mapMemberActivityLog, toChangeEventInput } from '@/lib/global-change-log-mappers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Full Caspio → Firestore member sync regularly exceeds App Hosting's short default
// request window and returns HTTP 503 with an empty body. Allow up to 5 minutes.
export const maxDuration = 300;

type SyncMode = 'incremental' | 'full';

const MEMBERS_TABLE = 'CalAIM_tbl_Members';
const RCFE_TABLE = 'CalAIM_tbl_New_RCFE_Registration';
const CACHE_COLLECTION = 'caspio_members_cache';
const SETTINGS_COLLECTION = 'admin-settings';
const SETTINGS_DOC_ID = 'caspio-members-sync';
const UPDATED_FIELD = 'Date_Modified';
const TABLE_FIELDS_SETTINGS_DOC_ID = 'caspio-table-fields';

type MemberActivityType =
  | 'status_change'
  | 'pathway_change'
  | 'date_update'
  | 'assignment_change'
  | 'note_added'
  | 'form_update'
  | 'authorization_change';

type MemberActivityCategory =
  | 'pathway'
  | 'kaiser'
  | 'application'
  | 'assignment'
  | 'communication'
  | 'authorization'
  | 'system';

type MemberActivityPriority = 'low' | 'normal' | 'high' | 'urgent';

const PAGE_SIZE = 1000;
const MAX_PAGES = 50; // safety cap
// Keep this conservative because member cache docs can be large and
// Firestore rejects oversized commit payloads with "Transaction too big".
const FIRESTORE_BATCH_LIMIT = 100;

const MEMBERS_SELECT_FIELDS: string[] = [
  'Client_ID2',
  'Senior_First',
  'Senior_Last',
  'Senior_Last_First_ID',
  'Member_County',
  'ALW_County',
  'ALW_Counties',
  'In_ALW_County',
  'At_ALW_Facility',
  'On_ALW_Waitlist',
  'Did_Submit_ALW_Application',
  'MemberCity',
  'CalAIM_MCO',
  'SNF_Diversion_or_Transition',
  'CalAIM_Status',
  'Kaiser_Status',
  'ILS_Connected',
  'Kaiser_ID_Status',
  'Kaiser_User_Assignment',
  'ALFT_Assigned',
  'Kaiser_Next_Step_Date',
  'T2038_Auth_Email_Kaiser',
  'Social_Worker_Assigned',
  'SW_One_Time_Kaiser',
  'Hold_For_Social_Worker',
  // Newer Caspio schema uses this field for SW visit holds.
  'Hold_For_Social_Worker_Visit',
  // Caspio column name appears to be this variant in some environments.
  'Hold_for_Social_Worker',
  'SW_ID',
  // RN assigned for in-person ALFT / ISP (when RN does assessment instead of MSW).
  'RN_ID',
  'RN_Name',
  'RN_Assigned',
  'Registered_Nurse_Assigned',
  'Registered_Nurse_ID',
  // Authorization tracking (used to suspend SW visits after auth ends for Kaiser).
  'Authorization_Start_Date_T2038',
  'Authorization_End_Date_T2038',
  'Next_Auth_Start_T2038',
  'Next_Auth_End_T2038',
  'Authorization_Start_Date_H2022',
  'Authorization_End_Date_H2022',
  'Next_Auth_Start_H2022',
  'Next_Auth_End_H2022',
  'Need_More_Contact_Info_ILS',
  'Kaiser_H2022_Requested',
  'Kaiser_H2022_Received',
  'Auth_Ext_Request_Date_H2022',
  'RCFE_Registered_ID',
  'RCFE_Name',
  'RCFE_Admin_Email',
  'RCFE_Administrator_Email',
  'CalAIM_RCFE_Owner_Email',
  'CalAIM_RCFE_Owner_First',
  'CalAIM_RCFE_Owner_Last',
  'RCFE_Owner_Email',
  'RCFE_Address',
  'RCFE_City',
  'RCFE_State',
  'RCFE_Zip',
  'RCFE_County',
  'Room_and_Board_Amount',
  'Describe_Member_Living_Situation',
  'Member_Current_Living_Situation',
  'Current_Living_Situation',
  'Where_Living',
  // RCFE admin contact (joined from CalAIM_tbl_New_RCFE_Registration during sync)
  'RCFE_Administrator',
  'RCFE_Administrator_Phone',
  'RCFE_Owner_Phone',
  'RCFE_Admin_RCFE_Owner_Phone',
  'RCFE_Admin_Phone',
  'Number_of_Beds',
  'Pathway',
  'Next_Step_Due_Date',
  'workflow_step',
  'workflow_notes',
  'Birth_Date',
  'Sex',
  'Gender',
  'Member_Gender',
  'Senior_Gender',
  'Primary_Language',
  'Member_Language',
  'Language',
  // Kaiser MRN — required for ILS MIF consolidator "In Caspio" matching by MRN.
  // (MCP_CIN / MediCal_Number are listed below; name-only no longer counts as In Caspio.)
  'Member_MRN',
  'MRN',
  'Medical_Record_Number',
  'Member_Phone',
  'Senior_Phone',
  'Best_Contact_Phone',
  'Best_Contact_Number',
  'Best_Phone',
  'Authorized_Party_First',
  'Authorized_Party_Last',
  'Authorized_Party_Phone',
  'Authorized_Party_Email',
  'Authorized_Party_Relationship',
  'Member_Email',
  'Senior_Email',
  'Member_Address',
  'Member_City',
  'Member_State',
  'Member_Zip',
  'Address',
  'City',
  'State',
  'Zip',
  // Kaiser referral Section 2.2 (ALF / Board and Care facility name + address).
  'Name_Where_Residing',
  'Current_Address',
  'Current_Street',
  'Current_City',
  'Current_State',
  'Current_Zip',
  // ISP current location (known Caspio Members columns). Do not request ISP_Contact_Address/City/State/Zip
  // or RCFE_Street aliases here — invalid columns reject the whole Kaiser sync select.
  'ISP_Current_Location',
  'ISP_Current_Address',
  'ISP_Current_City',
  'ISP_Current_State',
  'ISP_Current_Zip',
  // Kaiser Cover Sheet required/optional Caspio fields
  'ISP_Assessment_Date',
  'Assessment_Date',
  'Date_of_Assessment',
  'ISP_Date_of_Assessment',
  'ALFT_Assessment_Date',
  'ISP_RN',
  'ISP_Social_Worker',
  'Kaiser_North_or_South',
  'Requested_Tier_Level',
  'Tiered_Level_of_Care',
  'Verified_Move_In_Date',
  'Move_In_Date',
  'Date_Member_Moved_Into_Facility',
  'Client_Financial_Responsibility',
  'Financial_Responsibility',
  'Members_Financial_Responsibility',
  // Member normal/home address fields used for ALFT page 2 home address prefill.
  'Normal_Housing_Street',
  'Normal_Housing_Address',
  'Normal_Housing_City',
  'Normal_Housing_State',
  'Normal_Housing_Zip',
  'Home_Address',
  'Home_City',
  'Home_State',
  'Home_Zip',
  'Facility_Name',
  'ISP_Contact_Phone',
  'ISP_Contact_Email',
  'ISP_Contact_2_First',
  'ISP_Contact_2_Last',
  'ISP_Contact_2_Email',
  'ISP_Contact_2_Phone',
  'ISP_Contact_2_Relationship',
  'ISP_Contact_Confirm_Field',
  'MCP_CIN',
  'MediCal_Number',
  'Date_Modified',
  'Date_Created',
  'Kaiser_T2038_Requested',
  'Kaiser_T2038_Requested_Date',
  'Kaiser_T2038_Received_Date',
  'Kaiser_T2038_Received',
  'Kaiser_T038_Received',
  'Kaiser_Tier_Level_Requested',
  'Kaiser_Tier_Level_Requested_Date',
  'Tier_Level_Request_Date',
  'Tier_Level_Requested_Date',
  'Tier_Request_Date',
  'Kaiser_Tier_Level_Received_Date',
  'Kaiser_Tier_Level_Received',
  'Tier_Level_Received_Date',
  'Tier_Received_Date',
  'ILS_RCFE_Sent_For_Contract_Date',
  'ILS_RCFE_Received_Contract_Date',
];

function toCaspioComparableDate(value: Date): string {
  // Caspio comparisons are most reliable when we send a stable ISO-like string.
  // Avoid milliseconds and timezone suffix.
  return value.toISOString().slice(0, 19);
}

async function getCachedCaspioTableFields(params: { adminDb: any; tableName: string }): Promise<string[]> {
  const { adminDb, tableName } = params;
  try {
    const snap = await adminDb.collection(SETTINGS_COLLECTION).doc(TABLE_FIELDS_SETTINGS_DOC_ID).get();
    const data = snap.exists ? (snap.data() as any) : null;
    const tableData = (data?.tables && (data.tables as Record<string, any>)[tableName]) || null;
    const fields = Array.isArray(tableData?.fields) ? tableData.fields : [];
    return fields
      .filter((f: any) => typeof f === 'string' && f.trim().length > 0)
      .map((f: string) => f.trim());
  } catch {
    return [];
  }
}

async function fetchCaspioTableFields(params: {
  accessToken: string;
  baseUrl: string;
  tableName: string;
}): Promise<string[]> {
  const { accessToken, baseUrl, tableName } = params;
  const restBaseUrl = baseUrl.replace(/\/$/, '').endsWith('/integrations/rest/v3')
    ? baseUrl.replace(/\/$/, '')
    : `${baseUrl.replace(/\/$/, '')}/integrations/rest/v3`;

  const encodedTableName = encodeURIComponent(tableName);

  // Try schema endpoint first (often includes fields inline).
  const schemaUrl = `${restBaseUrl}/tables/${encodedTableName}`;
  const schemaResponse = await fetch(schemaUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (schemaResponse.ok) {
    const schemaData = (await schemaResponse.json().catch(() => ({}))) as any;
    const inlineFields = Array.isArray(schemaData?.Result?.Fields)
      ? schemaData.Result.Fields.map((f: any) => f?.Name).filter(Boolean)
      : [];
    if (inlineFields.length > 0) {
      return inlineFields.map((n: any) => String(n).trim()).filter((n: string) => n.length > 0);
    }
  }

  // Fallback to /fields or /columns endpoints.
  for (const endpoint of ['fields', 'columns'] as const) {
    const url = `${restBaseUrl}/tables/${encodedTableName}/${endpoint}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) continue;
    const data = (await res.json().catch(() => ({}))) as any;
    const rows = Array.isArray(data?.Result) ? data.Result : [];
    const names = rows.map((r: any) => r?.Name).filter(Boolean);
    if (names.length > 0) {
      return names.map((n: any) => String(n).trim()).filter((n: string) => n.length > 0);
    }
  }

  return [];
}

async function writeCachedCaspioTableFields(params: { adminDb: any; tableName: string; fields: string[] }) {
  const { adminDb, tableName, fields } = params;
  try {
    const adminModule = await import('@/firebase-admin');
    const admin = adminModule.default;
    await adminDb
      .collection(SETTINGS_COLLECTION)
      .doc(TABLE_FIELDS_SETTINGS_DOC_ID)
      .set(
        {
          tables: {
            [tableName]: {
              fields,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            },
          },
        },
        { merge: true }
      );
  } catch {
    // best-effort only
  }
}

function normalizeRawMember(raw: any) {
  const sanitizedRaw = normalizeCaspioBlankValue(raw || {});
  const clientId2 = String(
    sanitizedRaw?.Client_ID2 || sanitizedRaw?.client_ID2 || sanitizedRaw?.clientId2 || ''
  ).trim();
  const normalized = {
    ...sanitizedRaw,
    client_ID2: sanitizedRaw?.client_ID2 ?? sanitizedRaw?.Client_ID2 ?? sanitizedRaw?.clientId2 ?? clientId2,
  };
  return { clientId2, normalized };
}

function normalizeCaspioBlankValue(value: any): any {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const normalized = value
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/\u00a0/g, ' ')
      .trim();
    return normalized;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeCaspioBlankValue(entry));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    Object.entries(value as Record<string, any>).forEach(([k, v]) => {
      out[k] = normalizeCaspioBlankValue(v);
    });
    return out;
  }
  return value;
}

function cleanComparable(value: unknown): string {
  return String(value ?? '').trim();
}

function canonicalComparable(value: unknown): string {
  return cleanComparable(value).toLowerCase();
}

function docMatchesClientId(data: Record<string, any>, clientIdRaw: string): boolean {
  const target = canonicalComparable(clientIdRaw);
  if (!target) return false;
  const candidates = [
    data?.client_ID2,
    data?.clientId2,
    data?.Client_ID2,
    data?.caspioClientId2,
  ];
  return candidates.some((candidate) => canonicalComparable(candidate) === target);
}

function getApplicationKaiserStatus(appData: Record<string, any> | null | undefined): string {
  if (!appData) return '';
  return cleanComparable(appData.kaiserStatus || appData.Kaiser_Status || appData.kaiser_status);
}

function getApplicationCalAIMStatus(appData: Record<string, any> | null | undefined): string {
  if (!appData) return '';
  return cleanComparable(appData.caspioCalAIMStatus || appData.CalAIM_Status || appData.calaimStatus || appData.calaim_status);
}

async function findApplicationRefsByClientId2(params: {
  adminDb: any;
  clientId2: string;
}): Promise<Array<any>> {
  const { adminDb } = params;
  const clientId2 = cleanComparable(params.clientId2);
  if (!clientId2) return [];

  const refsByPath = new Map<string, any>();
  const fieldVariants = ['client_ID2', 'clientId2', 'Client_ID2', 'caspioClientId2'];
  const queryValues: Array<string | number> = [clientId2];
  if (/^-?\d+(\.\d+)?$/.test(clientId2)) {
    const numericClientId2 = Number(clientId2);
    if (Number.isFinite(numericClientId2)) {
      queryValues.push(numericClientId2);
    }
  }
  for (const field of fieldVariants) {
    for (const queryValue of queryValues) {
      // Fast path: root applications collection (no collection-group index dependency).
      try {
        const rootSnap = await adminDb.collection('applications').where(field, '==', queryValue).limit(200).get();
        rootSnap.docs.forEach((doc: any) => refsByPath.set(String(doc.ref.path || ''), doc.ref));
      } catch {
        // best effort; continue to collection-group attempt
      }

      try {
        const snap = await adminDb.collectionGroup('applications').where(field, '==', queryValue).limit(200).get();
        snap.docs.forEach((doc: any) => refsByPath.set(String(doc.ref.path || ''), doc.ref));
      } catch {
        // best effort; keep scanning other field variants / value types
      }
    }
  }

  // Final fallback: indexless scan and normalized in-code matching.
  if (refsByPath.size === 0) {
    try {
      const rootScan = await adminDb.collection('applications').limit(2000).get();
      rootScan.docs
        .filter((doc: any) => docMatchesClientId((doc.data() || {}) as Record<string, any>, clientId2))
        .forEach((doc: any) => refsByPath.set(String(doc.ref.path || ''), doc.ref));
    } catch {
      // best effort fallback only
    }

    if (refsByPath.size === 0) {
      try {
        const groupScan = await adminDb.collectionGroup('applications').limit(2000).get();
        groupScan.docs
          .filter((doc: any) => docMatchesClientId((doc.data() || {}) as Record<string, any>, clientId2))
          .forEach((doc: any) => refsByPath.set(String(doc.ref.path || ''), doc.ref));
      } catch {
        // best effort fallback only
      }
    }
  }

  return Array.from(refsByPath.values()).filter(Boolean);
}

async function propagateKaiserStatusToApplications(params: {
  adminDb: any;
  statusByClientId2: Map<string, string>;
}): Promise<{ updated: number; clientsTouched: number }> {
  const { adminDb, statusByClientId2 } = params;
  if (!statusByClientId2.size) return { updated: 0, clientsTouched: 0 };

  const adminModule = await import('@/firebase-admin');
  const admin = adminModule.default;
  let updated = 0;
  let clientsTouched = 0;

  for (const [clientId2Raw, kaiserStatusRaw] of statusByClientId2.entries()) {
    const clientId2 = cleanComparable(clientId2Raw);
    const kaiserStatus = cleanComparable(kaiserStatusRaw);
    if (!clientId2 || !kaiserStatus) continue;

    const refs = await findApplicationRefsByClientId2({ adminDb, clientId2 });
    if (refs.length === 0) continue;
    clientsTouched += 1;

    const snaps = await adminDb.getAll(...refs);
    const refsToUpdate = snaps
      .filter((snap: any) => snap?.exists)
      .filter((snap: any) => getApplicationKaiserStatus((snap.data() || {}) as Record<string, any>) !== kaiserStatus)
      .map((snap: any) => snap.ref);

    for (let i = 0; i < refsToUpdate.length; i += FIRESTORE_BATCH_LIMIT) {
      const batchRefs = refsToUpdate.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = adminDb.batch();
      batchRefs.forEach((ref: any) => {
        batch.set(
          ref,
          {
            kaiserStatus,
            lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
            kaiserStatusSyncedFromCaspioAt: admin.firestore.FieldValue.serverTimestamp(),
            kaiserStatusSyncSource: 'caspio_members_cache_sync',
          },
          { merge: true }
        );
      });
      await batch.commit();
      updated += batchRefs.length;
    }
  }

  return { updated, clientsTouched };
}

async function propagateCalAIMStatusToApplications(params: {
  adminDb: any;
  statusByClientId2: Map<string, string>;
}): Promise<{ updated: number; clientsTouched: number }> {
  const { adminDb, statusByClientId2 } = params;
  if (!statusByClientId2.size) return { updated: 0, clientsTouched: 0 };

  const adminModule = await import('@/firebase-admin');
  const admin = adminModule.default;
  let updated = 0;
  let clientsTouched = 0;

  for (const [clientId2Raw, calaimStatusRaw] of statusByClientId2.entries()) {
    const clientId2 = cleanComparable(clientId2Raw);
    const calaimStatus = cleanComparable(calaimStatusRaw);
    if (!clientId2 || !calaimStatus) continue;

    const refs = await findApplicationRefsByClientId2({ adminDb, clientId2 });
    if (refs.length === 0) continue;
    clientsTouched += 1;

    const snaps = await adminDb.getAll(...refs);
    const refsToUpdate = snaps
      .filter((snap: any) => snap?.exists)
      .filter((snap: any) => getApplicationCalAIMStatus((snap.data() || {}) as Record<string, any>) !== calaimStatus)
      .map((snap: any) => snap.ref);

    for (let i = 0; i < refsToUpdate.length; i += FIRESTORE_BATCH_LIMIT) {
      const batchRefs = refsToUpdate.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = adminDb.batch();
      batchRefs.forEach((ref: any) => {
        batch.set(
          ref,
          {
            caspioCalAIMStatus: calaimStatus,
            CalAIM_Status: calaimStatus,
            lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
            calaimStatusSyncedFromCaspioAt: admin.firestore.FieldValue.serverTimestamp(),
            calaimStatusSyncSource: 'caspio_members_cache_sync',
          },
          { merge: true }
        );
      });
      await batch.commit();
      updated += batchRefs.length;
    }
  }

  return { updated, clientsTouched };
}

async function propagateCalAIMMcoToApplications(params: {
  adminDb: any;
  mcoByClientId2: Map<string, string>;
}): Promise<{ updated: number; clientsTouched: number }> {
  const { adminDb, mcoByClientId2 } = params;
  if (!mcoByClientId2.size) return { updated: 0, clientsTouched: 0 };

  const { buildFormerlyHealthNetPersistPatch, hasKaiserAuthOrPlan } = await import(
    '@/lib/formerly-health-net'
  );
  const adminModule = await import('@/firebase-admin');
  const admin = adminModule.default;
  let updated = 0;
  let clientsTouched = 0;

  for (const [clientId2Raw, mcoRaw] of mcoByClientId2.entries()) {
    const clientId2 = cleanComparable(clientId2Raw);
    const calaimMco = cleanComparable(mcoRaw);
    if (!clientId2 || !calaimMco) continue;

    const refs = await findApplicationRefsByClientId2({ adminDb, clientId2 });
    if (refs.length === 0) continue;
    clientsTouched += 1;

    const snaps = await adminDb.getAll(...refs);
    for (let i = 0; i < snaps.length; i += FIRESTORE_BATCH_LIMIT) {
      const chunk = snaps.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = adminDb.batch();
      let chunkUpdates = 0;

      chunk.forEach((snap: any) => {
        if (!snap?.exists) return;
        const data = (snap.data() || {}) as Record<string, any>;
        const existingMco = cleanComparable(
          data.caspioCalAIM_MCO || data.CalAIM_MCO || data.calaimMco || ''
        );
        const formerlyPatch =
          hasKaiserAuthOrPlan(data) || data.healthPlan
            ? buildFormerlyHealthNetPersistPatch({
                caspioMco: calaimMco,
                calaimStatus: data.caspioCalAIMStatus || data.CalAIM_Status,
              })
            : null;
        const needsMcoWrite = existingMco !== calaimMco;
        const needsFormerly =
          Boolean(formerlyPatch) && data.formerlyHealthNet !== true;
        if (!needsMcoWrite && !needsFormerly) return;

        batch.set(
          snap.ref,
          {
            caspioCalAIM_MCO: calaimMco,
            CalAIM_MCO: calaimMco,
            ...(formerlyPatch || {}),
            lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
            calaimMcoSyncedFromCaspioAt: admin.firestore.FieldValue.serverTimestamp(),
            calaimMcoSyncSource: 'caspio_members_cache_sync',
          },
          { merge: true }
        );
        chunkUpdates += 1;
      });

      if (chunkUpdates > 0) {
        await batch.commit();
        updated += chunkUpdates;
      }
    }
  }

  return { updated, clientsTouched };
}

function buildSwSearchKeys(member: Record<string, any>): string[] {
  const keys = new Set<string>();

  const normalize = (value: unknown) =>
    String(value ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const addTokens = (value: unknown) => {
    const n = normalize(value);
    if (!n) return;
    for (const token of n.split(' ')) {
      const t = token.trim();
      if (t.length >= 3) keys.add(t);
    }
  };

  const addEmailLocalTokens = (value: unknown) => {
    const s = String(value ?? '').trim().toLowerCase();
    if (!s.includes('@')) return;
    const local = s.split('@')[0] || '';
    for (const part of local.split(/[._+\-]/g)) {
      const p = normalize(part);
      if (p && p.length >= 3) keys.add(p);
    }
  };

  addTokens(member?.Social_Worker_Assigned ?? member?.social_worker_assigned);
  addTokens(member?.ALFT_Assigned ?? member?.alft_assigned);
  addTokens(member?.Staff_Assigned ?? member?.staff_assigned ?? member?.Kaiser_User_Assignment ?? member?.kaiser_user_assignment);
  addTokens(member?.SW_ID ?? member?.sw_id);
  addEmailLocalTokens(member?.Staff_Assigned ?? member?.staff_assigned ?? member?.Kaiser_User_Assignment ?? member?.kaiser_user_assignment);

  // Keep it bounded so docs don't grow unexpectedly.
  return Array.from(keys).slice(0, 30);
}

async function fetchRcfeAdminContactMap(params: { accessToken: string; baseUrl: string }) {
  const { accessToken, baseUrl } = params;

  const restBaseUrl = baseUrl.replace(/\/$/, '').endsWith('/integrations/rest/v3')
    ? baseUrl.replace(/\/$/, '')
    : `${baseUrl.replace(/\/$/, '')}/integrations/rest/v3`;

  const pageSize = 250;
  const maxPages = 250;
  const selectFields = [
    'RCFE_Registered_ID',
    'RCFE_Name',
    'RCFE_Administrator',
    'RCFE_Admin_RCFE_Owner_Phone',
    'RCFE_Administrator_Phone',
  ].join(',');

  const byRegisteredId = new Map<string, { name: string; phone: string }>();
  const byName = new Map<string, { name: string; phone: string }>();

  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
    const url = `${restBaseUrl}/tables/${encodeURIComponent(RCFE_TABLE)}/records?q.pageSize=${pageSize}&q.pageNumber=${pageNumber}&q.select=${encodeURIComponent(
      selectFields
    )}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) break;
    const data = (await res.json().catch(() => ({}))) as any;
    const rows = Array.isArray(data?.Result) ? data.Result : [];
    if (rows.length === 0) break;

    rows.forEach((r: any) => {
      const rid = String(r?.RCFE_Registered_ID || r?.ID || r?.id || '').trim();
      const rcfeName = String(r?.RCFE_Name || r?.Name || '').trim();
      const adminName = String(r?.RCFE_Administrator || '').trim();
      const adminPhone = String(
        r?.RCFE_Admin_RCFE_Owner_Phone || r?.RCFE_Administrator_Phone || ''
      ).trim();
      if (!adminName && !adminPhone) return;
      const payload = { name: adminName, phone: adminPhone };
      if (rid && !byRegisteredId.has(rid)) byRegisteredId.set(rid, payload);
      if (rcfeName && !byName.has(rcfeName)) byName.set(rcfeName, payload);
    });

    if (rows.length < pageSize) break;
  }

  return { byRegisteredId, byName };
}

async function requireAdmin(idToken: string) {
  const adminModule = await import('@/firebase-admin');
  const adminAuth = adminModule.adminAuth;
  const adminDb = adminModule.adminDb;

  const decoded = await adminAuth.verifyIdToken(idToken);
  const uid = decoded.uid;
  const email = String((decoded as any)?.email || '').trim().toLowerCase();

  if (!uid) {
    return { ok: false as const, status: 401, error: 'Invalid token' };
  }

  // Fast-path: trust custom claims set by `/api/auth/admin-session`
  // (avoids relying on Firestore role reads for admin gating).
  const hasAdminClaim = Boolean((decoded as any)?.admin);
  const hasSuperAdminClaim = Boolean((decoded as any)?.superAdmin);
  if (hasAdminClaim || hasSuperAdminClaim) {
    return { ok: true as const, uid, adminDb };
  }

  // Email allow-list always wins.
  if (isHardcodedAdminEmail(email)) {
    return { ok: true as const, uid, adminDb };
  }

  const [adminRole, superAdminRole] = await Promise.all([
    adminDb.collection('roles_admin').doc(uid).get(),
    adminDb.collection('roles_super_admin').doc(uid).get(),
  ]);

  let isAdmin = adminRole.exists || superAdminRole.exists;

  // Backward-compat: some roles were stored by email instead of UID.
  if (!isAdmin && email) {
    const [emailAdminRole, emailSuperAdminRole] = await Promise.all([
      adminDb.collection('roles_admin').doc(email).get(),
      adminDb.collection('roles_super_admin').doc(email).get(),
    ]);
    isAdmin = emailAdminRole.exists || emailSuperAdminRole.exists;
  }

  if (!isAdmin) {
    return { ok: false as const, status: 403, error: 'Admin privileges required' };
  }

  return { ok: true as const, uid, adminDb };
}

async function fetchUpdatedMembersFromCaspio(params: {
  accessToken: string;
  baseUrl: string;
  since: Date | null;
  updatedField: string | null;
  selectFields: string[] | null;
  mcoFilter?: string[];
  /** Exact Caspio Kaiser_Status values (e.g. ISP Workflow: RN Visit Needed only). */
  kaiserStatusFilter?: string[];
}) {
  const { accessToken, baseUrl, since, updatedField, selectFields, mcoFilter, kaiserStatusFilter } =
    params;

  const select = Array.isArray(selectFields) && selectFields.length > 0 ? selectFields.join(',') : null;
  const escapedMcos = (Array.isArray(mcoFilter) ? mcoFilter : [])
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .map((value) => value.replace(/'/g, "''"));
  const mcoWhere =
    escapedMcos.length > 0
      ? `(${escapedMcos.map((value) => `CalAIM_MCO='${value}'`).join(' OR ')})`
      : null;
  const escapedStatuses = (Array.isArray(kaiserStatusFilter) ? kaiserStatusFilter : [])
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .map((value) => value.replace(/'/g, "''"));
  const statusWhere =
    escapedStatuses.length > 0
      ? `(${escapedStatuses.map((value) => `Kaiser_Status='${value}'`).join(' OR ')})`
      : null;
  const sinceWhere = since && updatedField ? `${updatedField}>'${toCaspioComparableDate(since)}'` : null;
  const where = [sinceWhere, mcoWhere, statusWhere].filter(Boolean).join(' AND ') || null;

  const results: any[] = [];
  for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber += 1) {
    const attempt = async (opts: { includeWhere: boolean; includeSelect: boolean }) => {
      const sp = new URLSearchParams();
      if (opts.includeWhere && where) sp.set('q.where', where);
      sp.set('q.pageSize', String(PAGE_SIZE));
      sp.set('q.pageNumber', String(pageNumber));
      if (opts.includeSelect && select) sp.set('q.select', select);

      const url = `${baseUrl}/integrations/rest/v3/tables/${MEMBERS_TABLE}/records?${sp.toString()}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { ok: false as const, status: res.status, statusText: res.statusText, text, url };
      }

      const data = (await res.json().catch(() => ({}))) as any;
      const page = Array.isArray(data?.Result) ? data.Result : [];
      return { ok: true as const, page, url };
    };

    // Prefer strict query; fall back if Caspio rejects the select (invalid column / URI too long / etc.).
    let res = await attempt({ includeWhere: true, includeSelect: true });
    if (!res.ok && select) {
      const textLower = String(res.text || '').toLowerCase();
      const shouldDropSelect =
        res.status === 400 ||
        textLower.includes('invalid column') ||
        textLower.includes('bad request') ||
        textLower.includes('uri') ||
        textLower.includes('request url');
      if (shouldDropSelect) {
        console.warn(
          '⚠️ Caspio members select rejected; retrying without q.select:',
          String(res.text || res.statusText).slice(0, 240)
        );
        res = await attempt({ includeWhere: true, includeSelect: false });
      }
    }
    if (!res.ok) {
      const textLower = String(res.text || '').toLowerCase();
      const invalidColumn = textLower.includes('invalid column');
      // Only drop Date_Modified filtering — never drop an MCO scope (that would pull the
      // entire members table and hang App Hosting / the eligibility "Pull latest" button).
      if (invalidColumn && sinceWhere && (mcoWhere || statusWhere)) {
        const scopedOnly = [mcoWhere, statusWhere].filter(Boolean).join(' AND ');
        const attemptMcoOnly = async () => {
          const sp = new URLSearchParams();
          sp.set('q.where', scopedOnly);
          sp.set('q.pageSize', String(PAGE_SIZE));
          sp.set('q.pageNumber', String(pageNumber));
          const url = `${baseUrl}/integrations/rest/v3/tables/${MEMBERS_TABLE}/records?${sp.toString()}`;
          const r = await fetch(url, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            cache: 'no-store',
          });
          if (!r.ok) {
            const text = await r.text().catch(() => '');
            return { ok: false as const, status: r.status, statusText: r.statusText, text, url };
          }
          const data = (await r.json().catch(() => ({}))) as any;
          const page = Array.isArray(data?.Result) ? data.Result : [];
          return { ok: true as const, page, url };
        };
        res = await attemptMcoOnly();
      } else if (invalidColumn && where && !mcoWhere) {
        res = await attempt({ includeWhere: false, includeSelect: false });
      }
    }

    if (!res.ok) {
      throw new Error(
        `Caspio fetch failed (${res.status}): ${res.text || res.statusText}\nResource: "${res.url}"`
      );
    }

    results.push(...res.page);
    if (res.page.length < PAGE_SIZE) break;
  }

  return results;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const mode = (String(body?.mode || 'full') as SyncMode) || 'full';
    const mcoFilter = Array.isArray(body?.mcoFilter)
      ? body.mcoFilter
          .map((value: unknown) => String(value || '').trim())
          .filter((value: string) => value.length > 0)
      : [];
    const kaiserStatusFilter = Array.isArray(body?.kaiserStatusFilter)
      ? body.kaiserStatusFilter
          .map((value: unknown) => String(value || '').trim())
          .filter((value: string) => value.length > 0)
      : [];
    const hasScopedMcoFilter = mcoFilter.length > 0;
    const hasScopedStatusFilter = kaiserStatusFilter.length > 0;
    // Status-scoped pulls (ISP Workflow RN Visit Needed) must not prune the full cache or hang on RCFE maps.
    const hasScopedPull = hasScopedMcoFilter || hasScopedStatusFilter;

    // Allow trusted schedulers (Cloud Scheduler / GitHub Actions) to call this endpoint without an interactive admin idToken.
    // Matches the existing `/api/cron/reminders` pattern: Authorization: Bearer ${CRON_SECRET}
    const authHeader = req.headers.get('authorization');
    const cronAuthorized = Boolean(process.env.CRON_SECRET && authHeader === `Bearer ${process.env.CRON_SECRET}`);

    const adminModule = await import('@/firebase-admin');
    const admin = adminModule.default;
    let adminDb: any = adminModule.adminDb;
    let uid = 'cron';

    if (!cronAuthorized) {
      const idToken = String(body?.idToken || '').trim();
      if (!idToken) {
        return NextResponse.json({ success: false, error: 'Missing idToken' }, { status: 400 });
      }

      const adminCheck = await requireAdmin(idToken);
      if (!adminCheck.ok) {
        return NextResponse.json({ success: false, error: adminCheck.error }, { status: adminCheck.status });
      }

      adminDb = adminCheck.adminDb;
      uid = adminCheck.uid;
    }

    const settingsRef = adminDb.collection(SETTINGS_COLLECTION).doc(SETTINGS_DOC_ID);
    const settingsSnap = await settingsRef.get();
    const settings = (settingsSnap.exists ? (settingsSnap.data() as any) : {}) as any;

    const now = new Date();
    const lastSyncAtRaw = settings?.lastSyncAt ? new Date(String(settings.lastSyncAt)) : null;
    const since = mode === 'incremental' ? lastSyncAtRaw : null;

    const credentials = getCaspioCredentialsFromEnv();
    const accessToken = await getCaspioToken(credentials);

    // Load RCFE admin contacts once per sync (best-effort).
    // Skip on scoped MCO syncs (e.g. Kaiser Cover Sheet) to keep App Hosting under timeout —
    // member rows already carry RCFE_* fields for search/cover-sheet work.
    let rcfeAdminByRegisteredId: Map<string, { name: string; phone: string }> | null = null;
    let rcfeAdminByName: Map<string, { name: string; phone: string }> | null = null;
    if (!hasScopedPull) {
      try {
        const maps = await fetchRcfeAdminContactMap({ accessToken, baseUrl: credentials.baseUrl });
        rcfeAdminByRegisteredId = maps.byRegisteredId;
        rcfeAdminByName = maps.byName;
      } catch (e) {
        console.warn('⚠️ Could not load RCFE admin contact map (best-effort):', e);
      }
    }

    // Determine which columns exist in Caspio so we don't request invalid ones.
    // Always refresh schema when Sync is clicked with mode=full so stale field caches
    // (e.g. ISP_Contact_Address aliases) cannot break the Kaiser members select.
    let availableFields = await getCachedCaspioTableFields({ adminDb, tableName: MEMBERS_TABLE });
    const cachedLower = new Set(availableFields.map((f) => String(f).trim().toLowerCase()));
    const criticalFields = ['client_id2', 'social_worker_assigned', 'hold_for_social_worker'];
    const cacheLooksStale = availableFields.length > 0 && criticalFields.some((f) => !cachedLower.has(f));
    const forceSchemaRefresh = mode === 'full' || availableFields.length === 0 || cacheLooksStale;

    if (forceSchemaRefresh) {
      try {
        availableFields = await fetchCaspioTableFields({
          accessToken,
          baseUrl: credentials.baseUrl,
          tableName: MEMBERS_TABLE,
        });
        if (availableFields.length > 0) {
          await writeCachedCaspioTableFields({ adminDb, tableName: MEMBERS_TABLE, fields: availableFields });
        }
      } catch {
        // If the cache existed but refresh failed, keep the cached list to avoid blocking sync entirely.
        if (availableFields.length === 0) {
          availableFields = [];
        }
      }
    }

    const availableLower = new Set(availableFields.map((f) => String(f).trim().toLowerCase()));
    const selectFields =
      availableLower.size > 0
        ? MEMBERS_SELECT_FIELDS.filter((f) => availableLower.has(String(f).trim().toLowerCase()))
        : null;
    const updatedField =
      availableLower.size > 0 && availableLower.has(UPDATED_FIELD.toLowerCase()) ? UPDATED_FIELD : null;

    // If we've never synced, treat "incremental" as full.
    // Also, if our selected field set has changed since last run, force a full sync once so new fields
    // (e.g. Hold_for_Social_Worker) get backfilled for all cached members.
    const selectSignature = (selectFields || []).slice().sort().join('|') || 'none';
    const lastSelectSignature = String(settings?.lastSelectSignature || '').trim();
    // Force a one-time full backfill when:
    // - we have a prior incremental watermark (`since`), AND
    // - we don't have a previous signature yet (new feature rollout), OR it changed.
    const fieldSetChanged =
      !!since && (lastSelectSignature === '' || lastSelectSignature !== selectSignature);
    // Scoped MCO pulls (eligibility checker / Kaiser tracker) must stay incremental when asked —
    // forcing a full backfill of ~2k Health Net rows regularly hangs the browser request.
    const effectiveMode: SyncMode =
      mode === 'incremental' && (!since || (fieldSetChanged && !hasScopedPull)) ? 'full' : mode;
    const shouldLogPerMember = effectiveMode === 'incremental' && !!since;

    let rawMembers: any[] = [];
    if (effectiveMode === 'full') {
      const full = await fetchUpdatedMembersFromCaspio({
        accessToken,
        baseUrl: credentials.baseUrl,
        since: null,
        updatedField,
        selectFields,
        mcoFilter,
        kaiserStatusFilter,
      });
      rawMembers = full;
    } else {
      rawMembers = await fetchUpdatedMembersFromCaspio({
        accessToken,
        baseUrl: credentials.baseUrl,
        // If we can't filter by modified time (column missing), fall back to full pull.
        since: updatedField ? since : null,
        updatedField,
        selectFields,
        mcoFilter,
        kaiserStatusFilter,
      });
    }

    let upserted = 0;
    let skippedMissingId = 0;
    let maxModified: Date | null = since ? new Date(since) : null;
    const seenClientIds = new Set<string>();
    const caspioKaiserStatusChanges = new Map<string, string>();
    const caspioCalAIMStatusChanges = new Map<string, string>();
    const caspioCalAIMMcoByClientId2 = new Map<string, string>();

    const chunkSize = FIRESTORE_BATCH_LIMIT;
    for (let i = 0; i < rawMembers.length; i += chunkSize) {
      const slice = rawMembers.slice(i, i + chunkSize);
      const batch = adminDb.batch();

      const prepared: Array<{
        clientId2: string;
        docRef: FirebaseFirestore.DocumentReference;
        newDoc: Record<string, any>;
      }> = [];

      slice.forEach((raw) => {
        const { clientId2, normalized } = normalizeRawMember(raw);
        if (!clientId2) {
          skippedMissingId += 1;
          return;
        }
        seenClientIds.add(clientId2);

        const transformed = normalizeCaspioBlankValue(transformCaspioMember(normalized as any));
        const calaimStatusRaw = String((normalized as any)?.CalAIM_Status ?? (normalized as any)?.calaim_status ?? '').trim();
        const calaimStatus =
          calaimStatusRaw && calaimStatusRaw.toLowerCase() === 'authorized'
            ? 'Authorized'
            : calaimStatusRaw || (normalized as any)?.CalAIM_Status;
        const mcoRaw = String((normalized as any)?.CalAIM_MCO ?? (normalized as any)?.calAIM_MCO ?? '').trim();
        const calaimMco = mcoRaw || (normalized as any)?.CalAIM_MCO;

        const modifiedRaw =
          (updatedField ? (raw as any)?.[updatedField] : undefined) ||
          raw?.Date_Modified ||
          raw?.date_modified ||
          raw?.last_updated;
        const modifiedDate = modifiedRaw ? new Date(String(modifiedRaw)) : null;
        if (modifiedDate && !Number.isNaN(modifiedDate.getTime())) {
          if (!maxModified || modifiedDate.getTime() > maxModified.getTime()) {
            maxModified = modifiedDate;
          }
        }

        const docRef = adminDb.collection(CACHE_COLLECTION).doc(clientId2);
        const baseDoc = {
          ...normalized,
          ...transformed,
          Client_ID2: clientId2,
          CalAIM_Status: calaimStatus,
          caspioCalAIMStatus: calaimStatus,
          CalAIM_MCO: calaimMco,
          cachedAt: now.toISOString(),
        };

        // Join RCFE admin contact into the member cache doc (best-effort).
        // We prefer matching by RCFE_Registered_ID; fall back to RCFE_Name if needed.
        try {
          const existingAdmin = String((baseDoc as any)?.RCFE_Administrator || '').trim();
          const existingPhone = String((baseDoc as any)?.RCFE_Administrator_Phone || '').trim();
          if ((!existingAdmin || !existingPhone) && (rcfeAdminByRegisteredId || rcfeAdminByName)) {
            const rid = String((baseDoc as any)?.RCFE_Registered_ID || '').trim();
            const rn = String((baseDoc as any)?.RCFE_Name || '').trim();
            const hit =
              (rid && rcfeAdminByRegisteredId?.get(rid)) ||
              (rn && rcfeAdminByName?.get(rn)) ||
              null;
            if (hit) {
              if (!existingAdmin && hit.name) (baseDoc as any).RCFE_Administrator = hit.name;
              if (!existingPhone && hit.phone) (baseDoc as any).RCFE_Administrator_Phone = hit.phone;
            }
          }
        } catch {
          // ignore
        }
        const newDoc = {
          ...baseDoc,
          sw_search_keys: buildSwSearchKeys(baseDoc),
        };

        // Do NOT enqueue every member for application MCO propagation here — a full/scoped
        // Kaiser sync would walk ~2k Client_ID2 → application lookups and take minutes.
        // MCO deltas are recorded only when the cache doc actually changes (below).

        prepared.push({ clientId2, docRef, newDoc });
        batch.set(docRef, newDoc, { merge: true });
        upserted += 1;
      });

      await batch.commit();

      // Write activity logs for incremental syncs only (keeps initial full sync from flooding the log).
      if (shouldLogPerMember && prepared.length > 0) {
        const existingSnaps = await adminDb.getAll(...prepared.map((p) => p.docRef));

        const activityDocs: Array<Record<string, any>> = [];
        const assignmentChangeUpdates: Array<{
          docRef: FirebaseFirestore.DocumentReference;
          from: string;
          to: string;
          field: string;
        }> = [];
        const holdChangeUpdates: Array<{
          docRef: FirebaseFirestore.DocumentReference;
          from: string;
          to: string;
          field: string;
        }> = [];
        for (let idx = 0; idx < prepared.length; idx += 1) {
          const p = prepared[idx];
          const snap = existingSnaps[idx];
          const oldData = snap?.exists ? (snap.data() as any) : null;
          if (!oldData) continue;

          const trackedKeys = [
            'Kaiser_Status',
            'CalAIM_Status',
            'pathway',
            'Social_Worker_Assigned',
            'Kaiser_User_Assignment',
            'Staff_Assigned',
            'Hold_For_Social_Worker',
            'RCFE_Name',
          ];

          const changes = trackedKeys
            .map((key) => {
              const oldVal = oldData?.[key];
              const newVal = p.newDoc?.[key];
              const oldStr = oldVal == null ? '' : String(oldVal);
              const newStr = newVal == null ? '' : String(newVal);
              if (oldStr === newStr) return null;
              return { key, oldStr, newStr };
            })
            .filter(Boolean) as Array<{ key: string; oldStr: string; newStr: string }>;

          if (changes.length === 0) continue;

          const oldKaiserStatus = cleanComparable(oldData?.Kaiser_Status);
          const newKaiserStatus = cleanComparable(p.newDoc?.Kaiser_Status);
          if (newKaiserStatus && oldKaiserStatus !== newKaiserStatus) {
            caspioKaiserStatusChanges.set(p.clientId2, newKaiserStatus);
          }
          const oldCalAIMStatus = cleanComparable(oldData?.CalAIM_Status);
          const newCalAIMStatus = cleanComparable(p.newDoc?.CalAIM_Status);
          if (newCalAIMStatus && oldCalAIMStatus !== newCalAIMStatus) {
            caspioCalAIMStatusChanges.set(p.clientId2, newCalAIMStatus);
          }
          const oldCalAIMMco = cleanComparable(oldData?.CalAIM_MCO);
          const newCalAIMMco = cleanComparable(p.newDoc?.CalAIM_MCO);
          if (newCalAIMMco && oldCalAIMMco !== newCalAIMMco) {
            caspioCalAIMMcoByClientId2.set(p.clientId2, newCalAIMMco);
          }

          const pickPrimaryKey = () => {
            const order = [
              'Kaiser_Status',
              'CalAIM_Status',
              'pathway',
              'Hold_For_Social_Worker',
              'Social_Worker_Assigned',
              'Kaiser_User_Assignment',
              'Staff_Assigned',
              'RCFE_Name',
            ];
            for (const k of order) {
              if (changes.some((c) => c.key === k)) return k;
            }
            return changes[0].key;
          };

          const primaryKey = pickPrimaryKey();
          const primary = changes.find((c) => c.key === primaryKey) || changes[0];

          const typeByKey: Record<string, MemberActivityType> = {
            Kaiser_Status: 'status_change',
            CalAIM_Status: 'authorization_change',
            pathway: 'pathway_change',
            Hold_For_Social_Worker: 'status_change',
            Social_Worker_Assigned: 'assignment_change',
            Kaiser_User_Assignment: 'assignment_change',
            Staff_Assigned: 'assignment_change',
            RCFE_Name: 'form_update',
          };

          const categoryByKey: Record<string, MemberActivityCategory> = {
            Kaiser_Status: 'kaiser',
            CalAIM_Status: 'authorization',
            pathway: 'pathway',
            Hold_For_Social_Worker: 'assignment',
            Social_Worker_Assigned: 'assignment',
            Kaiser_User_Assignment: 'assignment',
            Staff_Assigned: 'assignment',
            RCFE_Name: 'application',
          };

          const priority: MemberActivityPriority =
            ['Kaiser_Status', 'CalAIM_Status', 'pathway', 'Hold_For_Social_Worker'].includes(primaryKey)
              ? 'high'
              : 'normal';

          const requiresNotification =
            ['Kaiser_Status', 'CalAIM_Status', 'pathway', 'Hold_For_Social_Worker'].includes(primaryKey);

          const memberName = String(p.newDoc?.memberName || oldData?.memberName || '').trim();
          const changeSummary = changes
            .slice(0, 3)
            .map((c) => `${c.key}: "${c.oldStr}" → "${c.newStr}"`)
            .join('; ');

          activityDocs.push({
            clientId2: p.clientId2,
            activityType: typeByKey[primaryKey] || 'form_update',
            category: categoryByKey[primaryKey] || 'system',
            title: `${primaryKey} Updated`,
            description: memberName
              ? `${primaryKey} updated for ${memberName} (${p.clientId2}). ${changeSummary}`
              : `${primaryKey} updated for ${p.clientId2}. ${changeSummary}`,
            oldValue: primary.oldStr,
            newValue: primary.newStr,
            fieldChanged: primaryKey,
            changedBy: 'caspio_sync',
            changedByName: 'Caspio Sync',
            priority,
            requiresNotification,
            source: 'caspio_sync',
            relatedData: {
              mode: effectiveMode,
              since: since ? since.toISOString() : null,
              changedFields: changes.map((c) => c.key),
            },
            timestamp: new Date().toISOString(),
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          // Mark "new assignment" metadata for roster UI.
          // This is used to show a new icon next to newly assigned members.
          const swChange = changes.find((c) => c.key === 'Social_Worker_Assigned' || c.key === 'Kaiser_User_Assignment');
          if (swChange) {
            assignmentChangeUpdates.push({
              docRef: p.docRef,
              from: String(swChange.oldStr || '').trim(),
              to: String(swChange.newStr || '').trim(),
              field: String(swChange.key || '').trim(),
            });
          }

          const holdChange = changes.find((c) => c.key === 'Hold_For_Social_Worker');
          if (holdChange) {
            holdChangeUpdates.push({
              docRef: p.docRef,
              from: String(holdChange.oldStr || '').trim(),
              to: String(holdChange.newStr || '').trim(),
              field: String(holdChange.key || '').trim(),
            });
          }
        }

        // Persist assignment change metadata back to the cache docs.
        // Keep it separate from activity logs so we don't exceed write limits.
        if (assignmentChangeUpdates.length > 0) {
          for (let j = 0; j < assignmentChangeUpdates.length; j += FIRESTORE_BATCH_LIMIT) {
            const chunk = assignmentChangeUpdates.slice(j, j + FIRESTORE_BATCH_LIMIT);
            const ub = adminDb.batch();
            chunk.forEach((u) => {
              ub.set(
                u.docRef,
                {
                  assignmentChangedAt: now.toISOString(),
                  assignmentChangedFrom: u.from || null,
                  assignmentChangedTo: u.to || null,
                  assignmentChangedField: u.field || null,
                },
                { merge: true }
              );
            });
            await ub.commit();
          }
        }

        // Persist hold change metadata back to the cache docs (for "reactivated this week" roster badges).
        if (holdChangeUpdates.length > 0) {
          for (let j = 0; j < holdChangeUpdates.length; j += FIRESTORE_BATCH_LIMIT) {
            const chunk = holdChangeUpdates.slice(j, j + FIRESTORE_BATCH_LIMIT);
            const ub = adminDb.batch();
            chunk.forEach((u) => {
              ub.set(
                u.docRef,
                {
                  holdChangedAt: now.toISOString(),
                  holdChangedFrom: u.from || null,
                  holdChangedTo: u.to || null,
                  holdChangedField: u.field || null,
                },
                { merge: true }
              );
            });
            await ub.commit();
          }
        }

        // Write activities in batches under Firestore limits.
        for (let j = 0; j < activityDocs.length; j += FIRESTORE_BATCH_LIMIT) {
          const chunk = activityDocs.slice(j, j + FIRESTORE_BATCH_LIMIT);
          const ab = adminDb.batch();
          const mirrored: ReturnType<typeof toChangeEventInput>[] = [];
          chunk.forEach((doc) => {
            const ref = adminDb.collection('member_activities').doc();
            ab.set(ref, doc);
            mirrored.push(toChangeEventInput(mapMemberActivityLog(ref.id, doc as Record<string, any>)));
          });
          await ab.commit();
          await writeChangeEvents(mirrored, { adminDb });
        }
      }
    }

    const appKaiserStatusSync = await propagateKaiserStatusToApplications({
      adminDb,
      statusByClientId2: caspioKaiserStatusChanges,
    });
    const appCalAIMStatusSync = await propagateCalAIMStatusToApplications({
      adminDb,
      statusByClientId2: caspioCalAIMStatusChanges,
    });
    const appCalAIMMcoSync = await propagateCalAIMMcoToApplications({
      adminDb,
      mcoByClientId2: caspioCalAIMMcoByClientId2,
    });

    // Full sync should be authoritative: remove cache docs that no longer exist in Caspio.
    // This prevents stale assignments/counts from lingering in admin dashboards.
    let pruned = 0;
    if (effectiveMode === 'full' && !hasScopedPull) {
      const cacheSnap = await adminDb.collection(CACHE_COLLECTION).select().limit(10000).get();
      const staleIds = cacheSnap.docs
        .map((doc: any) => String(doc.id || '').trim())
        .filter((id: string) => !!id && !seenClientIds.has(id));
      pruned = staleIds.length;

      for (let i = 0; i < staleIds.length; i += FIRESTORE_BATCH_LIMIT) {
        const chunk = staleIds.slice(i, i + FIRESTORE_BATCH_LIMIT);
        const dbBatch = adminDb.batch();
        chunk.forEach((id: string) => {
          dbBatch.delete(adminDb.collection(CACHE_COLLECTION).doc(id));
        });
        await dbBatch.commit();
      }
    }

    const nextSyncAt = maxModified ? maxModified.toISOString() : now.toISOString();
    const runAtIso = now.toISOString();
    const runTrigger = cronAuthorized ? 'auto' : 'manual';
    if (hasScopedPull) {
      await settingsRef.set(
        {
          ilsKaiserLastManualSyncAt: runAtIso,
          ilsKaiserLastSyncAt: nextSyncAt,
          ilsKaiserLastMode: effectiveMode,
          ilsKaiserLastSummary: {
            fetched: rawMembers.length,
            upserted,
            skippedMissingId,
            pruned,
            mcoFilter,
            kaiserStatusFilter,
          },
        },
        { merge: true }
      );
    } else {
      await settingsRef.set(
        {
          lastSyncAt: nextSyncAt,
          lastRunAt: runAtIso,
          lastMode: effectiveMode,
          lastRunByUid: uid,
          lastRunTrigger: runTrigger,
          ...(cronAuthorized
            ? {
                lastAutoSyncAt: runAtIso,
                lastAutoSyncMode: effectiveMode,
              }
            : {
                lastManualSyncAt: runAtIso,
                lastManualSyncMode: effectiveMode,
                lastManualSyncByUid: uid,
              }),
          lastSelectSignature: selectSignature,
          lastRunSummary: {
            fetched: rawMembers.length,
            upserted,
            skippedMissingId,
            pruned,
            appKaiserStatusUpdated: appKaiserStatusSync.updated,
            appKaiserStatusClientsTouched: appKaiserStatusSync.clientsTouched,
            appCalAIMStatusUpdated: appCalAIMStatusSync.updated,
            appCalAIMStatusClientsTouched: appCalAIMStatusSync.clientsTouched,
            appCalAIMMcoUpdated: appCalAIMMcoSync.updated,
            appCalAIMMcoClientsTouched: appCalAIMMcoSync.clientsTouched,
          },
        },
        { merge: true }
      );
    }

    // Always log a lightweight system activity for the sync itself.
    try {
      await adminDb.collection('member_activities').add({
        clientId2: 'SYSTEM',
        activityType: 'form_update',
        category: 'system',
        title: 'Members cache synced',
        description: `Caspio members cache sync completed (mode=${effectiveMode}, fetched=${rawMembers.length}, upserted=${upserted}).`,
        fieldChanged: 'caspio_members_cache',
        changedBy: uid,
        changedByName: 'Admin',
        priority: 'low',
        requiresNotification: false,
        source: 'system_auto',
        relatedData: {
          mode: effectiveMode,
          since: since ? since.toISOString() : null,
          lastSyncAt: nextSyncAt,
          pruned,
        },
        timestamp: new Date().toISOString(),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch {
      // best-effort only
    }

    return NextResponse.json({
      success: true,
      mode: effectiveMode,
      mcoFilter,
      kaiserStatusFilter,
      scopedSync: hasScopedPull,
      since: since ? since.toISOString() : null,
      lastSyncAt: nextSyncAt,
      fetched: rawMembers.length,
      upserted,
      skippedMissingId,
      pruned,
      appKaiserStatusUpdated: appKaiserStatusSync.updated,
      appKaiserStatusClientsTouched: appKaiserStatusSync.clientsTouched,
      appCalAIMStatusUpdated: appCalAIMStatusSync.updated,
      appCalAIMStatusClientsTouched: appCalAIMStatusSync.clientsTouched,
      appCalAIMMcoUpdated: appCalAIMMcoSync.updated,
      appCalAIMMcoClientsTouched: appCalAIMMcoSync.clientsTouched,
    });
  } catch (error: any) {
    console.error('❌ Error syncing Caspio members cache:', error);
    const rawMessage = String(error?.message || '');
    // Caspio itself is down / throttled (HTML 5xx page). Return a clear message instead of raw HTML.
    const upstream = rawMessage.match(/^Caspio fetch failed \((50[0-4])\)/);
    if (upstream) {
      const code = upstream[1];
      return NextResponse.json(
        {
          success: false,
          caspioUnavailable: true,
          caspioStatus: Number(code),
          error: `Caspio is temporarily unavailable (HTTP ${code}). Showing the last cached data — try Sync again in a few minutes. If it keeps failing, check Caspio's status or API usage limits.`,
        },
        { status: 502 }
      );
    }
    return NextResponse.json(
      { success: false, error: rawMessage || 'Failed to sync members cache' },
      { status: 500 }
    );
  }
}

