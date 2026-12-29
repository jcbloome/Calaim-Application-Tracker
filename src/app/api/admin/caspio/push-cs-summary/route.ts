import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { getCaspioServerAccessToken, getCaspioServerConfig } from '@/lib/caspio-server-auth';
import { caspioWriteBlockedResponse, isCaspioWriteReadOnly } from '@/lib/caspio-write-guard';
import {
  evaluateIdentityConflict,
  extractIdentitySignals,
  identityTokenLookupKeys,
} from '@/lib/member-identity';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { applyIlsClaimsWorkflowFieldsToMemberData } from '@/lib/caspio-ils-claims-workflow';
import {
  dedupeIlsNotesBlocks,
  looksLikeOriginalIlsImportNotes,
  mergeNotesAvoidingIlsDuplicate,
  stripOriginalIlsImportNotes,
} from '@/lib/ils-admin-notes';
import { isValidKaiserMrnForCaspioPush, KAISER_MRN_CASPIO_PUSH_HELP } from '@/lib/kaiser-region';
import { canPushWithoutAssignedStaff } from '@/lib/kaiser-staff-unassigned';
import {
  isKaiserReferralSubmitted,
  KAISER_T2038_REQUESTED_FIELD_CANDIDATES,
  kaiserT2038RequestedDateFromApplication,
} from '@/lib/kaiser-t2038-requested-date';

import {
  buildCaspioPayloadDebugSummary,
  buildEqualsClause,
  buildMemberDataFromMapping,
  CALAIM_STATUS_FIELD,
  canonicalizeApplicationData,
  clean,
  DEFAULT_DIAGNOSTIC_CODE,
  DEFAULT_KAISER_TIER_VALUE,
  DIAGNOSTIC_ICD_CODE_1_FIELD,
  ELIGIBILITY_SOURCE_FIELD,
  esc,
  extractMediCalNumberFromApplication,
  hasValue,
  HOLD_FOR_SOCIAL_WORKER_FIELD,
  HOLD_FOR_SOCIAL_WORKER_VALUE,
  isRequiredPrePushKaiserStatus,
  KAISER_STAFF_ASSIGNMENT_FIELD_CANDIDATES,
  KAISER_STATUS_FIELD,
  LAST_ELIGIBILITY_CHECK_FIELD_CANDIDATES,
  looksLikeClientId2,
  looksLikeHoldForSocialWorkerField,
  looksLikeMediCalField,
  looksLikeMrnField,
  looksLikePkField,
  looksLikeSyntheticFixtureValue,
  MCO_AND_TIER_FIELD,
  MEDICAL_NUMBER_FIELD_CANDIDATES,
  MEMBER_COUNTY_FIELD,
  MONTHLY_INCOME_FIELD,
  NAME_WHERE_RESIDING_FIELD,
  NORMAL_HOUSING_SITUATION_FIELD,
  normalizeFieldName,
  normalizeKaiserStatusForPush,
  normalizePushableCalAimStatusForApi,
  parseDuplicateOrBlankField,
  pickFirstNonEmpty,
  PRE_ASSESSMENT_NOTES_FIELD_CANDIDATES,
  PRE_PUSH_KAISER_STATUS_HELP,
  SNF_DIVERSION_OR_TRANSITION_FIELD,
  SNF_DIVERSION_REASON_FIELD_CANDIDATES,
  toCaspioDate,
  toCaspioDiagnosticCodeIcd1,
  toCaspioSexValue,
  UNKNOWN_CONTACT_PLACEHOLDER,
  UNKNOWN_REQUIRED_VALUE,
} from '@/lib/cs-summary-caspio-mapping';
let adminDb: any = null;
try {
  if (!getApps().length) {
    const app = initializeApp({
      projectId: process.env.FIREBASE_PROJECT_ID || 'studio-2881432245-f1d94',
    });
    adminDb = getFirestore(app);
  } else {
    adminDb = getFirestore();
  }
} catch (error) {
  console.warn('Firebase Admin init failed for Caspio push mapping fallback:', error);
}
type MappingDraftMeta = {
  draftName?: string;
  savedAtIso?: string;
  lockedAtIso?: string;
  source?: string;
} | null;

const getSharedLockedMapping = async (): Promise<{
  lockedMappings: Record<string, string> | null;
  mappingDraftMeta: MappingDraftMeta;
}> => {
  if (!adminDb) return { lockedMappings: null, mappingDraftMeta: null };
  try {
    const sharedSnap = await adminDb.collection('admin-settings').doc('caspio-field-mapping').get();
    if (!sharedSnap.exists) return { lockedMappings: null, mappingDraftMeta: null };
    const data = (sharedSnap.data() || {}) as Record<string, any>;
    const locked = data?.lockedMappings;
    const draftName = clean(data?.lockedDraftName);
    const savedAtIso = clean(data?.lockedDraftSavedAtIso);
    const lockedAtIso = clean(data?.lockedAtIso);
    const mappingDraftMeta: MappingDraftMeta =
      draftName || savedAtIso || lockedAtIso
        ? {
            draftName: draftName || undefined,
            savedAtIso: savedAtIso || undefined,
            lockedAtIso: lockedAtIso || undefined,
            source: 'shared',
          }
        : null;
    if (!locked || typeof locked !== 'object') return { lockedMappings: null, mappingDraftMeta };
    const entries = Object.entries(locked).filter(([k, v]) => hasValue(k) && hasValue(v));
    if (!entries.length) return { lockedMappings: null, mappingDraftMeta };
    return {
      lockedMappings: Object.fromEntries(entries) as Record<string, string>,
      mappingDraftMeta,
    };
  } catch (error) {
    console.warn('Failed to load shared locked Caspio mapping in API:', error);
    return { lockedMappings: null, mappingDraftMeta: null };
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchTableFieldNames(baseUrl: string, token: string, tableName: string): Promise<string[]> {
  const encodedTable = encodeURIComponent(tableName);
  const endpoints = [
    `${baseUrl}/tables/${encodedTable}/fields`,
    `${baseUrl}/tables/${encodedTable}/columns`,
  ];
  for (const url of endpoints) {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) continue;
    const json = await res.json().catch(() => ({} as any));
    const list = Array.isArray(json?.Result) ? json.Result : [];
    const names = list
      .map((item: any) => clean(item?.Name || item?.name))
      .filter(Boolean);
    if (names.length > 0) return names;
  }
  return [];
}

async function syncClientPrimaryContactByClientId2(params: {
  baseUrl: string;
  token: string;
  clientId2: string;
  primaryContactFirstName: string;
  primaryContactLastName: string;
  memberFirstName: string;
  memberLastName: string;
}): Promise<void> {
  const clientId2 = clean(params.clientId2);
  if (!clientId2) return;
  const primaryFirst = clean(params.primaryContactFirstName);
  const primaryLast = clean(params.primaryContactLastName);
  if (!primaryFirst && !primaryLast) return;

  const clientTable = 'connect_tbl_clients';
  const whereCandidates = [
    buildEqualsClause('client_ID2', clientId2),
    buildEqualsClause('Client_ID2', clientId2),
    `client_ID2='${esc(clientId2)}'`,
    `Client_ID2='${esc(clientId2)}'`,
  ].filter(Boolean);

  let pkId = 0;
  for (const where of whereCandidates) {
    const lookupUrl =
      `${params.baseUrl}/tables/${clientTable}/records` +
      `?q.where=${encodeURIComponent(where)}` +
      `&q.select=${encodeURIComponent('PK_ID,client_ID2,Client_ID2,First_Name,Last_Name,Senior_First,Senior_Last')}` +
      `&q.limit=1`;
    const lookupResponse = await fetch(lookupUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
    });
    if (!lookupResponse.ok) continue;
    const lookupJson = await lookupResponse.json().catch(() => ({} as any));
    const row = Array.isArray(lookupJson?.Result) ? lookupJson.Result[0] : null;
    pkId = Number(row?.PK_ID || row?.pk_id || 0);
    if (pkId) break;
  }
  if (!pkId) return;

  const updateUrl =
    `${params.baseUrl}/tables/${clientTable}/records?q.where=${encodeURIComponent(`PK_ID=${pkId}`)}`;
  const payload: Record<string, string> = {};
  if (primaryFirst) payload.First_Name = primaryFirst;
  if (primaryLast) payload.Last_Name = primaryLast;
  if (clean(params.memberFirstName)) payload.Senior_First = clean(params.memberFirstName);
  if (clean(params.memberLastName)) payload.Senior_Last = clean(params.memberLastName);

  const response = await fetch(updateUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.text().catch(() => '');
    console.warn('Client primary-contact sync failed in connect_tbl_clients:', {
      status: response.status,
      errorPreview: clean(err).slice(0, 300),
      pkId,
      clientId2,
    });
  }
}

const applyAuthorizedPartyFieldsFromApplication = (params: {
  memberData: Record<string, any>;
  applicationData: Record<string, any>;
  mapping?: Record<string, string> | null;
  resolveTableField: (candidates: string[]) => string;
}) => {
  const { memberData, applicationData, mapping, resolveTableField } = params;
  const primaryFirst = clean(
    applicationData?.bestContactFirstName || applicationData?.contactFirstName
  );
  const primaryLast = clean(
    applicationData?.bestContactLastName || applicationData?.contactLastName
  );
  const primaryRelationship = clean(
    applicationData?.bestContactRelationship || applicationData?.contactRelationship
  );
  const primaryPhone = clean(
    applicationData?.bestContactPhone || applicationData?.contactPhone
  );
  const primaryEmail = clean(
    applicationData?.bestContactEmail || applicationData?.contactEmail
  ).toLowerCase();
  const primaryLanguage = clean(applicationData?.bestContactLanguage);

  // Drop mis-mapped primary-contact writes (e.g. bestContactPhone → Best_Contact_Phone,
  // or bestContactFirstName → First_Name) so we don't update member phone/name columns.
  // Best_Contact_Email is an intentional primary-contact target and is kept.
  Object.entries(mapping || {}).forEach(([csField, caspioField]) => {
    const csNormalized = normalizeFieldName(csField);
    if (
      !csNormalized.startsWith('bestcontact') &&
      csNormalized !== 'contactfirstname' &&
      csNormalized !== 'contactlastname' &&
      csNormalized !== 'contactphone' &&
      csNormalized !== 'contactemail'
    ) {
      return;
    }
    const caspioNormalized = normalizeFieldName(String(caspioField || ''));
    if (!caspioNormalized || !Object.prototype.hasOwnProperty.call(memberData, caspioField)) return;
    const isAuthorizedTarget =
      caspioNormalized.startsWith('authorizedparty') || caspioNormalized.startsWith('primarycontact');
    if (isAuthorizedTarget) return;
    // Keep Best_Contact_Email — Caspio uses it for primary contact email.
    if (caspioNormalized === 'bestcontactemail') return;
    const isWrongTarget =
      caspioNormalized === 'firstname' ||
      caspioNormalized === 'lastname' ||
      caspioNormalized.startsWith('bestcontact') ||
      caspioNormalized === 'bestphone' ||
      caspioNormalized === 'bestcontactnumber' ||
      caspioNormalized === 'memberphone' ||
      caspioNormalized === 'phonenumber';
    if (isWrongTarget) {
      delete memberData[caspioField];
    }
  });

  const setOverwrite = (candidates: string[], value: string) => {
    if (!value || /^unknown$/i.test(value)) return;
    const fieldName = resolveTableField(candidates);
    if (!fieldName) return;
    memberData[fieldName] = value;
  };

  const setAllMatching = (candidates: string[], value: string) => {
    if (!value || /^unknown$/i.test(value)) return;
    const seen = new Set<string>();
    for (const candidate of candidates) {
      const fieldName = resolveTableField([candidate]);
      if (!fieldName || seen.has(fieldName)) continue;
      seen.add(fieldName);
      memberData[fieldName] = value;
    }
  };

  setOverwrite(['Authorized_Party_First', 'Primary_Contact_First'], primaryFirst);
  setOverwrite(['Authorized_Party_Last', 'Primary_Contact_Last'], primaryLast);
  setOverwrite(
    ['Authorized_Party_Relationship', 'Primary_Contact_Relationship'],
    primaryRelationship
  );
  setOverwrite(['Authorized_Party_Phone', 'Primary_Contact_Phone'], primaryPhone);
  // Primary contact email belongs on both Caspio email columns when present.
  setAllMatching(
    ['Authorized_Party_Email', 'Primary_Contact_Email', 'Best_Contact_Email'],
    primaryEmail
  );
  setOverwrite(
    ['Authorized_Party_Language', 'Primary_Contact_Language'],
    primaryLanguage
  );
};

async function createClientAndGetClientId2(
  baseUrl: string,
  token: string,
  memberFirstName: string,
  memberLastName: string,
  primaryContactFirstName: string,
  primaryContactLastName: string
): Promise<string> {
  const clientTable = 'connect_tbl_clients';
  const whereCandidates = [
    `Senior_First='${esc(memberFirstName)}' AND Senior_Last='${esc(memberLastName)}'`,
    `First_Name='${esc(primaryContactFirstName)}' AND Last_Name='${esc(primaryContactLastName)}'`,
    `First_Name='${esc(memberFirstName)}' AND Last_Name='${esc(memberLastName)}'`,
  ];
  const lookupOrderCandidates = ['client_ID2 DESC', 'Client_ID2 DESC', 'PK_ID DESC'];
  const lookupExistingClient = async (): Promise<{ clientId2: string; row: Record<string, any> | null }> => {
    for (const where of whereCandidates) {
      for (const orderBy of lookupOrderCandidates) {
        const lookupUrl =
          `${baseUrl}/tables/${clientTable}/records` +
          `?q.where=${encodeURIComponent(where)}` +
          `&q.select=${encodeURIComponent('PK_ID,client_ID2,Client_ID2,Record_ID,Senior_First,Senior_Last,First_Name,Last_Name')}` +
          `&q.orderBy=${encodeURIComponent(orderBy)}` +
          `&q.limit=1`;
        const lookupResponse = await fetch(lookupUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });

        if (!lookupResponse.ok) continue;
        const lookupJson = await lookupResponse.json().catch(() => ({} as any));
        const row = Array.isArray(lookupJson?.Result) ? lookupJson.Result[0] : null;
        const clientId2 = clean(row?.client_ID2 || row?.Client_ID2 || row?.clientid2 || row?.Record_ID);
        if (clientId2) return { clientId2, row: row || null };
      }
    }
    return { clientId2: '', row: null };
  };

  const updateClientNameFields = async (pkId: number) => {
    const safePk = Number(pkId || 0);
    if (!safePk) return;
    const where = `PK_ID=${safePk}`;
    const updateUrl = `${baseUrl}/tables/${clientTable}/records?q.where=${encodeURIComponent(where)}`;
    const response = await fetch(updateUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        First_Name: primaryContactFirstName,
        Last_Name: primaryContactLastName,
        Senior_First: memberFirstName,
        Senior_Last: memberLastName,
      }),
    });
    if (!response.ok) {
      const err = await response.text().catch(() => '');
      console.warn('Client name-field sync failed in connect_tbl_clients:', {
        status: response.status,
        errorPreview: clean(err).slice(0, 300),
        pkId: safePk,
      });
    }
  };

  const createUrl = `${baseUrl}/tables/${clientTable}/records`;
  const createPayload = {
    // Primary contact identity on client row.
    First_Name: primaryContactFirstName,
    Last_Name: primaryContactLastName,
    // Member identity for reliable Senior_* lookup in clients table.
    Senior_First: memberFirstName,
    Senior_Last: memberLastName,
  };

  const createResponse = await fetch(createUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(createPayload),
  });
  if (!createResponse.ok) {
    const err = await createResponse.text().catch(() => '');
    throw new Error(`Failed to create client in connect_tbl_clients: ${createResponse.status} ${err}`);
  }
  const createJson = await createResponse.json().catch(() => ({} as any));
  const createResultRow = Array.isArray(createJson?.Result) ? createJson.Result[0] : createJson?.Result;
  const directClientId2 = clean(
    createResultRow?.client_ID2 ||
      createResultRow?.Client_ID2 ||
      createResultRow?.clientid2 ||
      createResultRow?.Record_ID
  );
  if (directClientId2) {
    const createdPkId = Number(createResultRow?.PK_ID || createResultRow?.pk_id || 0);
    if (createdPkId) await updateClientNameFields(createdPkId);
    return directClientId2;
  }

  // If create response omitted client_ID2, poll for the latest matching row.
  // We intentionally do NOT reuse a pre-existing name match before creation,
  // because that can incorrectly tie a new member to an old Client_ID2.
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const existing = await lookupExistingClient();
    if (existing.clientId2) {
      const existingPkId = Number(existing.row?.PK_ID || existing.row?.pk_id || 0);
      if (existingPkId) await updateClientNameFields(existingPkId);
      return existing.clientId2;
    }

    await sleep(250 * attempt);
  }

  throw new Error('Client was created, but generated client_ID2 was not available after retries.');
}

async function resolveClientNotesUserId(params: {
  baseUrl: string;
  token: string;
  clientId2: string;
  preferredUserId?: string;
}): Promise<number> {
  const preferredNumeric = Number.parseInt(clean(params.preferredUserId), 10);
  if (Number.isFinite(preferredNumeric) && preferredNumeric > 0) {
    return preferredNumeric;
  }

  try {
    const where = buildEqualsClause('Client_ID2', params.clientId2);
    if (where) {
      const url =
        `${params.baseUrl}/tables/connect_tbl_clientnotes/records` +
        `?q.where=${encodeURIComponent(where)}` +
        `&q.select=${encodeURIComponent('User_ID')}` +
        `&q.orderBy=${encodeURIComponent('Time_Stamp DESC')}` +
        `&q.limit=1`;
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${params.token}`,
          'Content-Type': 'application/json',
        },
      });
      if (response.ok) {
        const json = await response.json().catch(() => ({} as any));
        const row = Array.isArray(json?.Result) ? json.Result[0] : null;
        const parsed = Number.parseInt(clean(row?.User_ID), 10);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    }
  } catch {
    // Fall back to safe default below.
  }

  return 1;
}

async function syncPrePushNoteToClientNotes(params: {
  baseUrl: string;
  token: string;
  clientId2: string;
  preAssessmentNotes: string;
  firstName: string;
  lastName: string;
  assignedStaffId: string;
  assignedStaffName: string;
  applicationReference?: string;
  pushedByName?: string;
}) {
  const clientId2 = clean(params.clientId2);
  const prePushNotes = clean(params.preAssessmentNotes);
  if (!prePushNotes) {
    return { success: true, skipped: true, reason: 'no-pre-push-notes' as const };
  }
  if (!clientId2) {
    return { success: false, skipped: true, reason: 'missing-client-id2' as const };
  }

  try {
    const resolvedUserId = await resolveClientNotesUserId({
      baseUrl: params.baseUrl,
      token: params.token,
      clientId2,
      preferredUserId: params.assignedStaffId,
    });
    const pushedByName = clean(params.pushedByName);
    const pushLabel = pushedByName ? `Admin push by ${pushedByName}` : 'Admin push';
    const suffix = params.applicationReference
      ? ` [${pushLabel}: ${params.applicationReference}]`
      : ` [${pushLabel}]`;
    const basePayload: Record<string, any> = {
      Client_ID2: /^\d+$/.test(clientId2) ? Number(clientId2) : clientId2,
      User_ID: resolvedUserId,
      Comments: `${prePushNotes}${suffix}`,
      Time_Stamp: new Date().toISOString(),
    };
    const payload: Record<string, any> = {
      ...basePayload,
      Follow_Up_Status: '🟢Open',
    };
    if (hasValue(params.assignedStaffId)) payload.Follow_Up_Assignment = params.assignedStaffId;
    if (hasValue(params.assignedStaffName)) {
      payload.Assigned_First = params.assignedStaffName;
      payload.User_Full_Name = params.assignedStaffName;
    }

    const insertUrl = `${params.baseUrl}/tables/connect_tbl_clientnotes/records`;
    const postNote = async (notePayload: Record<string, any>) => {
      const insertResponse = await fetch(insertUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(notePayload),
      });
      if (insertResponse.ok) return { ok: true as const, errorText: '' };
      const errorText = await insertResponse.text().catch(() => '');
      return { ok: false as const, errorText: `Caspio note insert failed: ${insertResponse.status} ${errorText}` };
    };
    const firstAttempt = await postNote(payload);
    if (!firstAttempt.ok) {
      // Some client-notes environments do not expose optional assignment/status columns.
      const fallbackAttempt = await postNote(basePayload);
      if (!fallbackAttempt.ok) {
        const secondFallbackPayload = { ...basePayload };
        delete secondFallbackPayload.Time_Stamp;
        const secondFallback = await postNote(secondFallbackPayload);
        if (!secondFallback.ok) {
          throw new Error([firstAttempt.errorText, fallbackAttempt.errorText, secondFallback.errorText].filter(Boolean).join(' | '));
        }
      }
    }

    return { success: true, skipped: false, reason: 'inserted' as const };
  } catch (error: any) {
    console.warn('Failed to sync pre-push notes to connect_tbl_clientnotes:', {
      clientId2,
      error: clean(error?.message || 'unknown'),
    });
    return { success: false, skipped: false, reason: 'insert-failed' as const, error: clean(error?.message || 'unknown') };
  }
}

export async function POST(request: NextRequest) {
  const apiAuth = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!apiAuth.ok) {
    return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
  }
  try {
    if (isCaspioWriteReadOnly()) {
      return NextResponse.json(caspioWriteBlockedResponse(), { status: 423 });
    }

    const body = await request.json().catch(() => ({} as any));
    const rawApplicationData = body?.applicationData || null;
    const applicationData = rawApplicationData && typeof rawApplicationData === 'object'
      ? canonicalizeApplicationData(rawApplicationData as Record<string, any>)
      : null;
    const providedMapping = (body?.mapping || null) as Record<string, string> | null;
    const notesOnly = Boolean(body?.notesOnly);
    const skeletonPush = Boolean(body?.skeletonPush);
    const updateExistingOnly = Boolean(body?.updateExistingOnly);
    const pushedByName = clean(body?.pushedByName);
    const sharedMappingPayload = await getSharedLockedMapping();
    const fallbackMapping = sharedMappingPayload?.lockedMappings || null;
    const requestedMappingDraftMeta = (() => {
      const raw = body?.mappingDraftMeta;
      if (!raw || typeof raw !== 'object') return null;
      const draftName = clean((raw as any)?.draftName);
      const savedAtIso = clean((raw as any)?.savedAtIso);
      const lockedAtIso = clean((raw as any)?.lockedAtIso);
      const source = clean((raw as any)?.source);
      if (!draftName && !savedAtIso && !lockedAtIso && !source) return null;
      return {
        draftName: draftName || undefined,
        savedAtIso: savedAtIso || undefined,
        lockedAtIso: lockedAtIso || undefined,
        source: source || undefined,
      };
    })();
    const resolvedMappingDraftMeta = requestedMappingDraftMeta || sharedMappingPayload?.mappingDraftMeta || null;
    const mapping =
      providedMapping && typeof providedMapping === 'object' && Object.keys(providedMapping).length > 0
        ? providedMapping
        : fallbackMapping;
    if (!applicationData || typeof applicationData !== 'object') {
      return NextResponse.json({ success: false, message: 'Application data is required.' }, { status: 400 });
    }

    const firstName = clean(applicationData.memberFirstName);
    const lastName = clean(applicationData.memberLastName);
    const primaryContactFirstNameDefault = clean(
      applicationData?.bestContactFirstName ||
      applicationData?.referrerFirstName ||
      firstName
    );
    const primaryContactLastNameDefault = clean(
      applicationData?.bestContactLastName ||
      applicationData?.referrerLastName ||
      lastName
    );
    const assignedStaffName = clean(applicationData?.assignedStaffName);
    const assignedStaffId = clean(applicationData?.assignedStaffId);
    const requestedCalAIMStatusRaw = clean(applicationData?.caspioCalAIMStatus || applicationData?.CalAIM_Status);
    const requestedKaiserStatusRaw = normalizeKaiserStatusForPush(
      clean(applicationData?.kaiserStatus || applicationData?.Kaiser_Status)
    );
    const kaiserAuthorizationMode = clean(applicationData?.kaiserAuthorizationMode).toLowerCase();
    const isAlreadySent = Boolean(applicationData?.caspioSent);
    const intakeType = clean(applicationData?.intakeType).toLowerCase();
    const applicationStatus = clean(applicationData?.status).toLowerCase();
    const isAuthReceivedMode =
      kaiserAuthorizationMode === 'authorization_received' ||
      Boolean(applicationData?.kaiserAuthReceivedViaIls) ||
      intakeType === 'kaiser_auth_received_via_ils' ||
      applicationStatus === 'authorization received (doc collection)';
    const requestedKaiserStatus = requestedKaiserStatusRaw;
    const requestedSocialWorkerHold = clean(
      applicationData?.holdForSocialWorkerStatus ||
      applicationData?.Hold_For_Social_Worker_Visit ||
      applicationData?.Hold_For_Social_Worker ||
      applicationData?.hold_for_social_worker ||
      HOLD_FOR_SOCIAL_WORKER_VALUE
    ) || HOLD_FOR_SOCIAL_WORKER_VALUE;
    const requestedMediCalNumber = clean(
      extractMediCalNumberFromApplication(applicationData as Record<string, any>) ||
      applicationData?.MediCal_Number ||
      applicationData?.Medical_Number
    );
    const requestedMonthlyIncome = clean(
      applicationData?.proofIncomeActualAmount ||
      applicationData?.monthlyIncome ||
      applicationData?.Monthly_Income
    );
    const resolvedLastEligibilityCheckDate = toCaspioDate(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'lastEligibilityCheckDate',
        'lastEligibilityCheckAt',
        'last_eligibility_check_date',
        'last_eligibility_check_at',
        'eligibilityCheckDate',
        'eligibilityCheckedAt',
        'eligibilityVerifiedAt',
        'verifiedAt',
      ])
    );
    const omitOriginalIlsImportNotes = Boolean(
      notesOnly ||
        applicationData?.caspioNotesLastPushedAt ||
        (Boolean(applicationData?.caspioSent) && updateExistingOnly)
    );
    const preAssessmentNotesRaw = clean(
      applicationData?.preAssessmentCareNeedsNotes ||
      applicationData?.pre_assessment_care_needs_notes ||
      applicationData?.preAssessmentNotes ||
      applicationData?.Pre_Assessment_Care_Needs_Notes
    );
    const adminIntakeNotesRaw = clean(
      applicationData?.adminNotes ||
      applicationData?.notes ||
      applicationData?.adminIntakeNotes
    );
    // After the original MIF / ILS spreadsheet details were pushed once, later
    // CS Summary note updates should only send the new/updated notes text.
    const preAssessmentNotes = omitOriginalIlsImportNotes
      ? stripOriginalIlsImportNotes(preAssessmentNotesRaw)
      : preAssessmentNotesRaw;
    const adminIntakeNotes = omitOriginalIlsImportNotes
      ? stripOriginalIlsImportNotes(adminIntakeNotesRaw)
      : adminIntakeNotesRaw;
    const mergedIntakeNotes = (() => {
      if (omitOriginalIlsImportNotes) {
        // Prefer updated pre-assessment notes only; do not re-attach original MIF dump.
        if (preAssessmentNotes) return preAssessmentNotes;
        if (adminIntakeNotes && !looksLikeOriginalIlsImportNotes(adminIntakeNotes)) {
          return adminIntakeNotes;
        }
        return preAssessmentNotes || '';
      }
      if (preAssessmentNotes && adminIntakeNotes) {
        return dedupeIlsNotesBlocks(
          mergeNotesAvoidingIlsDuplicate(preAssessmentNotes, adminIntakeNotes)
        );
      }
      return dedupeIlsNotesBlocks(preAssessmentNotes || adminIntakeNotes);
    })();
    const snfDiversionReasonNotes = clean(
      applicationData?.snfDiversionReason ||
      applicationData?.SNFDiversionReason ||
      applicationData?.SNF_Diversion_Reason ||
      applicationData?.SNF_Diversion_Notes
    );
    const careManagerName = clean(
      applicationData?.careManagerName ||
      applicationData?.caseManagerName ||
      applicationData?.Care_Manager_Name ||
      applicationData?.Care_Manager ||
      applicationData?.careManager
    );
    const careManagerPhone = clean(
      applicationData?.careManagerPhone ||
      applicationData?.caseManagerPhone ||
      applicationData?.Care_Manager_Phone
    );
    const careManagerEmail = clean(
      applicationData?.careManagerEmail ||
      applicationData?.caseManagerEmail ||
      applicationData?.Care_Manager_Email
    );
    const primaryContactNotesLine = (() => {
      if (omitOriginalIlsImportNotes) return '';
      const first = clean(
        applicationData?.bestContactFirstName || applicationData?.contactFirstName
      );
      const last = clean(
        applicationData?.bestContactLastName || applicationData?.contactLastName
      );
      const name = `${first} ${last}`.trim();
      const phone = clean(
        applicationData?.bestContactPhone || applicationData?.contactPhone
      );
      const email = clean(
        applicationData?.bestContactEmail || applicationData?.contactEmail
      ).toLowerCase();
      const relationship = clean(
        applicationData?.bestContactRelationship || applicationData?.contactRelationship
      );
      if (!name && !phone && !email) return '';
      const bits = [
        name ? `Name: ${name}` : '',
        relationship ? `Relationship: ${relationship}` : '',
        phone ? `Phone: ${phone}` : '',
        email ? `Email: ${email}` : '',
      ].filter(Boolean);
      return `Primary Contact: ${bits.join(' | ')}`;
    })();
    const careManagerNotesLine = (() => {
      if (omitOriginalIlsImportNotes) return '';
      if (!careManagerName) return '';
      const contactBits = [
        careManagerPhone ? `Phone: ${careManagerPhone}` : '',
        careManagerEmail ? `Email: ${careManagerEmail}` : '',
      ].filter(Boolean);
      if (contactBits.length === 0) return `ILS Care Manager: ${careManagerName}`;
      return `ILS Care Manager: ${careManagerName} (${contactBits.join(' | ')})`;
    })();
    const basePushNotes = (() => {
      const noteBlocks: string[] = [];
      if (mergedIntakeNotes && snfDiversionReasonNotes) {
        if (normalizeFieldName(mergedIntakeNotes) === normalizeFieldName(snfDiversionReasonNotes)) {
          noteBlocks.push(mergedIntakeNotes);
        } else {
          noteBlocks.push(`${mergedIntakeNotes}\n\nSNF Diversion Reason: ${snfDiversionReasonNotes}`);
        }
      } else if (mergedIntakeNotes) {
        noteBlocks.push(mergedIntakeNotes);
      } else if (snfDiversionReasonNotes) {
        noteBlocks.push(`SNF Diversion Reason: ${snfDiversionReasonNotes}`);
      }
      return noteBlocks.join('\n\n').trim();
    })();
    const combinedPushNotes = (() => {
      const blocks = [basePushNotes, primaryContactNotesLine, careManagerNotesLine].filter(Boolean);
      if (blocks.length === 0) return '';
      // Avoid duplicating primary-contact / care-manager lines already present in intake notes.
      return blocks
        .filter((block, index) => {
          if (index === 0) return true;
          const normalizedBlock = normalizeFieldName(block);
          return !blocks.slice(0, index).some((earlier) =>
            normalizeFieldName(earlier).includes(normalizedBlock)
          );
        })
        .join('\n\n')
        .trim();
    })();
    // Keep pre-assessment notes field writes aligned with merged intake content.
    const preAssessmentNotesForMemberField = mergedIntakeNotes || preAssessmentNotes;
    const isDraftLikeForPush =
      clean(applicationData?.status).toLowerCase() === 'draft' ||
      Boolean(applicationData?.createdByAdmin) ||
      Boolean(applicationData?.allowDraftCaspioPush);
    const normalizedHealthPlan = clean(
      applicationData?.healthPlan || applicationData?.CalAIM_MCO || applicationData?.calaimMco
    ).toLowerCase();
    const isKaiserApplication =
      normalizedHealthPlan === 'kaiser' ||
      normalizedHealthPlan.includes('kaiser') ||
      kaiserAuthorizationMode === 'authorization_received' ||
      kaiserAuthorizationMode === 'authorization_needed' ||
      Boolean(applicationData?.kaiserAuthReceivedViaIls) ||
      Boolean(requestedKaiserStatus);
    const isHealthNetApplication =
      normalizedHealthPlan.includes('health net') ||
      normalizedHealthPlan.includes('healthnet') ||
      normalizedHealthPlan === 'hn';
    const requestedCalAIMStatus = (() => {
      // ILS auth-received intake (single-auth PDF + spreadsheet skeleton) must
      // always push Authorized, even if draft UI state still shows Pending —
      // unless staff explicitly chose an inactive outcome (Member Died, etc.).
      const explicitPushable = normalizePushableCalAimStatusForApi(requestedCalAIMStatusRaw);
      if (explicitPushable && explicitPushable !== 'Authorized' && explicitPushable !== 'Pending') {
        return explicitPushable;
      }
      if (isAuthReceivedMode && (!explicitPushable || explicitPushable === 'Authorized')) {
        return 'Authorized';
      }
      // Do not invent CalAIM Status when unset — staff must choose a pushable status.
      if (explicitPushable) return explicitPushable;
      // In Kaiser auth-request flow, UI can display/store T2038 Requested while
      // CalAIM_Status in Caspio must remain Pending/Authorized.
      if (isKaiserApplication && /^t2038\s*requested$/i.test(requestedCalAIMStatusRaw)) return 'Pending';
      return '';
    })();
    const explicitBestContactFirstName = clean(
      (rawApplicationData as Record<string, any> | null)?.bestContactFirstName ||
      (rawApplicationData as Record<string, any> | null)?.contactFirstName
    );
    const explicitBestContactLastName = clean(
      (rawApplicationData as Record<string, any> | null)?.bestContactLastName ||
      (rawApplicationData as Record<string, any> | null)?.contactLastName
    );
    const isSkeletonLikePush = skeletonPush || (isKaiserApplication && isDraftLikeForPush);
    const primaryContactFirstName = clean(
      isSkeletonLikePush
        ? (explicitBestContactFirstName || UNKNOWN_CONTACT_PLACEHOLDER)
        : primaryContactFirstNameDefault
    );
    const primaryContactLastName = clean(
      isSkeletonLikePush
        ? (explicitBestContactLastName || UNKNOWN_CONTACT_PLACEHOLDER)
        : primaryContactLastNameDefault
    );
    if (!firstName || !lastName) {
      return NextResponse.json(
        { success: false, message: 'Member first and last name are required.' },
        { status: 400 }
      );
    }
    // Eligibility is completed by assigned staff on the portal after assignment — not required to push.
    // Exception: Kaiser members can be pushed as "Unassigned" while CalAIM_Status = Pending and
    // Kaiser_Status = T2038 Requested (authorization not received yet). Staff are assigned later.
    const unassignedStaffPushAllowed =
      isKaiserApplication &&
      canPushWithoutAssignedStaff({
        unassignedChosen:
          (rawApplicationData as Record<string, any> | null)?.kaiserStaffUnassigned ??
          (applicationData as Record<string, any>)?.kaiserStaffUnassigned,
        kaiserStatus: requestedKaiserStatus,
        calaimStatus: requestedCalAIMStatus,
      });
    if (!assignedStaffName && !assignedStaffId && !unassignedStaffPushAllowed) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-assigned-staff',
          message:
            'Assign staff before pushing this application to Caspio. (Choosing "Unassigned" is only allowed with CalAIM Status Pending and Kaiser Status "T2038 Requested".)',
        },
        { status: 400 }
      );
    }
    if (!requestedCalAIMStatus) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-calaim-status',
          message:
            'Select CalAIM Status on the main application page before pushing to Caspio (Authorized, Pending, Member Died, Not Interested, Closed, Denied, or Non-Active).',
        },
        { status: 400 }
      );
    }
    if (isKaiserApplication && !requestedKaiserStatus) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-kaiser-status',
          message: 'Select Kaiser Status on the main application page before pushing this Kaiser application.',
        },
        { status: 400 }
      );
    }
    if (isKaiserApplication && !isRequiredPrePushKaiserStatus(requestedKaiserStatus)) {
      return NextResponse.json(
        {
          success: false,
          code: 'invalid-kaiser-status',
          message: PRE_PUSH_KAISER_STATUS_HELP,
        },
        { status: 400 }
      );
    }
    if (
      isKaiserApplication &&
      !isAuthReceivedMode &&
      !isSkeletonLikePush &&
      !isAlreadySent &&
      !notesOnly &&
      !isKaiserReferralSubmitted(applicationData as Record<string, unknown>)
    ) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-kaiser-referral-send',
          message:
            'Send the Kaiser authorization request form before the first Push to Caspio, so Kaiser_T2038_Requested can be included.',
        },
        { status: 400 }
      );
    }
    const kaiserPushMrn = clean(
      applicationData?.memberMrn ||
        applicationData?.medicalRecordNumber ||
        applicationData?.mrn ||
        applicationData?.Member_MRN ||
        applicationData?.Medical_Record_Number ||
        applicationData?.Medical_Record_Number_MRN ||
        applicationData?.confirmMemberMrn
    );
    if (isKaiserApplication && !isValidKaiserMrnForCaspioPush(kaiserPushMrn)) {
      return NextResponse.json(
        {
          success: false,
          code: 'invalid-kaiser-mrn',
          message: KAISER_MRN_CASPIO_PUSH_HELP,
        },
        { status: 400 }
      );
    }
    if (isDraftLikeForPush && !combinedPushNotes) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-pre-push-notes',
            message: 'Pre-assessment notes or SNF diversion reason notes are required before pushing draft applications to Caspio.',
        },
        { status: 400 }
      );
    }
    // Health Net's member ID is the Medi-Cal CIN, so its MRN satisfies this; never for Kaiser.
    const healthNetMrnAsMediCal = isHealthNetApplication
      ? clean(applicationData?.memberMrn || applicationData?.medicalRecordNumber || applicationData?.mrn)
      : '';
    if (!updateExistingOnly && !requestedMediCalNumber && !healthNetMrnAsMediCal) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-medical-number',
          message: 'Medical Number (Medi-Cal/CIN) is required before pushing to Caspio.',
        },
        { status: 400 }
      );
    }

    const caspioConfig = getCaspioServerConfig();
    const token = await getCaspioServerAccessToken(caspioConfig);
    const baseUrl = caspioConfig.restBaseUrl;
    const membersTable = 'CalAIM_tbl_Members';
    const firstNameField = clean(mapping?.memberFirstName) || 'Senior_First';
    const lastNameField = clean(mapping?.memberLastName) || 'Senior_Last';

    const MEMBER_LOOKUP_SELECT_CANDIDATES = [
      // Prefer known-good columns only. Invalid columns in q.select cause Caspio to reject the whole query.
      'PK_ID,Client_ID2,Senior_First,Senior_Last,MRN,Medical_Number,MediCal_Number,MCP_CIN',
      'PK_ID,Client_ID2,Senior_First,Senior_Last,MRN,Medical_Number',
      'PK_ID,Client_ID2,Senior_First,Senior_Last',
      'PK_ID,Client_ID2',
    ];
    const trySearchMember = async (whereClause: string) => {
      for (const selectClause of MEMBER_LOOKUP_SELECT_CANDIDATES) {
        const searchUrl =
          `${baseUrl}/tables/${membersTable}/records` +
          `?q.where=${encodeURIComponent(whereClause)}` +
          `&q.select=${encodeURIComponent(selectClause)}` +
          `&q.orderBy=${encodeURIComponent('PK_ID DESC')}` +
          `&q.limit=1`;
        const response = await fetch(searchUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });
        if (!response.ok) {
          const errorPreview = (await response.text().catch(() => '')).slice(0, 400);
          console.warn('Caspio member lookup failed', {
            status: response.status,
            whereClause,
            selectClause,
            errorPreview,
          });
          continue;
        }
        const json = await response.json().catch(() => ({} as any));
        if (Array.isArray(json?.Result) && json.Result.length > 0) {
          return json.Result[0] as Record<string, any>;
        }
        return null;
      }
      return null;
    };
    const identifierVariants = (raw: unknown) => {
      const value = clean(raw);
      if (!value) return [];
      const compact = value.replace(/[\s-]/g, '');
      const digits = value.replace(/\D/g, '');
      // Include leading-zero strip/pad keys so Excel-style MRNs still match Caspio.
      return Array.from(
        new Set(
          [
            value,
            compact,
            digits,
            ...identityTokenLookupKeys(value),
            ...identityTokenLookupKeys(compact),
            ...identityTokenLookupKeys(digits),
          ].filter((item) => item && item.length >= 4)
        )
      );
    };

    const hintedClientId2 = clean(
      applicationData?.clientId2 ||
        applicationData?.client_ID2 ||
        applicationData?.Client_ID2 ||
        applicationData?.caspioClientId2
    );
    const hintedMrn = clean(
      applicationData?.memberMrn ||
        applicationData?.medicalRecordNumber ||
        applicationData?.mrn ||
        applicationData?.Member_MRN ||
        applicationData?.Medical_Record_Number ||
        applicationData?.Medical_Record_Number_MRN
    );
    const mappedFields = buildMemberDataFromMapping(applicationData, mapping);
    const mappedMrnEntry = Object.entries(mappedFields).find(
      ([fieldName, value]) => looksLikeMrnField(fieldName) && hasValue(value)
    );
    const mappedMediCalEntry = Object.entries(mappedFields).find(
      ([fieldName, value]) => looksLikeMediCalField(fieldName) && hasValue(value)
    );
    const hintedMediCalNumber = clean(
      extractMediCalNumberFromApplication(applicationData as Record<string, any>) ||
      (isHealthNetApplication ? hintedMrn : '') ||
      mappedMediCalEntry?.[1]
    );
    const searchMemberByMedicalNumber = async (medicalNumber: string) => {
      const fieldCandidates = Array.from(
        new Set([
          ...MEDICAL_NUMBER_FIELD_CANDIDATES,
          clean(mappedMediCalEntry?.[0] || ''),
        ].filter(Boolean))
      );
      for (const fieldName of fieldCandidates) {
        for (const candidateValue of identifierVariants(medicalNumber)) {
          const whereClause = buildEqualsClause(fieldName, candidateValue);
          if (whereClause) {
            const row = await trySearchMember(whereClause);
            if (row) return row;
          }
          const quotedRow = await trySearchMember(`${fieldName}='${esc(candidateValue)}'`);
          if (quotedRow) return quotedRow;
        }
      }
      return null;
    };
    const effectiveHintedMrn = clean(
      isHealthNetApplication
        ? hintedMrn || clean(mappedMrnEntry?.[1]) || hintedMediCalNumber
        : hintedMrn || clean(mappedMrnEntry?.[1])
    );
    const applicationReference = clean(
      applicationData?.applicationId ||
      applicationData?.id ||
      body?.applicationId
    );
    if (notesOnly) {
      if (!hintedClientId2) {
        return NextResponse.json(
          {
            success: false,
            code: 'missing-client-id2',
            message: 'Client_ID2 is required to push notes separately.',
          },
          { status: 400 }
        );
      }
      if (!combinedPushNotes) {
        return NextResponse.json(
          {
            success: false,
            code: 'missing-pre-push-notes',
            message: 'Pre-assessment notes or SNF diversion reason notes are required before sending notes to Caspio.',
          },
          { status: 400 }
        );
      }
      const noteSync = await syncPrePushNoteToClientNotes({
        baseUrl,
        token,
        clientId2: hintedClientId2,
        preAssessmentNotes: combinedPushNotes,
        firstName,
        lastName,
        assignedStaffId,
        assignedStaffName,
        applicationReference,
        pushedByName,
      });
      if (!noteSync.success) {
        return NextResponse.json(
          {
            success: false,
            code: 'note-sync-failed',
            message: 'Failed to sync notes to Caspio client notes.',
            noteSync,
            clientId2: hintedClientId2,
          },
          { status: 502 }
        );
      }
      return NextResponse.json({
        success: true,
        message: 'Notes synced to Caspio client notes.',
        clientId2: hintedClientId2,
        noteSync,
        mappingDraftMeta: resolvedMappingDraftMeta,
      });
    }

    let existingRow: Record<string, any> | null = null;
    let existingRowMatchSource: 'client_id2' | 'mrn' | 'medi_cal' | 'name' | null = null;
    let rejectedClientId2MatchReason = '';
    const expectedSignals = extractIdentitySignals(
      {
        memberFirstName: firstName,
        memberLastName: lastName,
        memberMrn: effectiveHintedMrn,
        memberMediCalNum: hintedMediCalNumber,
        clientId2: hintedClientId2,
      },
      {
        mrnFields: ['memberMrn'],
        mediCalFields: ['memberMediCalNum'],
        clientId2Fields: ['clientId2'],
      }
    );
    const isConflictingClientIdMatch = (row: Record<string, any>) => {
      const candidateSignals = extractIdentitySignals(row, {
        firstNameFields: ['Senior_First', 'memberFirstName', 'First_Name'],
        lastNameFields: ['Senior_Last', 'memberLastName', 'Last_Name'],
        mrnFields: ['MRN', 'Member_MRN', 'Medical_Record_Number', 'Medical_Record_Number_MRN', 'MedicalRecordNumber'],
        mediCalFields: ['MCP_CIN', 'MediCal_Number', 'Medical_Number', 'CIN'],
        clientId2Fields: ['client_ID2', 'Client_ID2', 'clientid2'],
      });
      return evaluateIdentityConflict(expectedSignals, candidateSignals);
    };
    const fetchMemberRowsByClientId2 = async (clientId2: string) => {
      const resolvedClientId2 = clean(clientId2);
      if (!resolvedClientId2) return [] as Array<Record<string, any>>;
      const allRows: Array<Record<string, any>> = [];
      const seenPk = new Set<number>();
      // Only use real Caspio column names. `clientid2` is invalid and breaks lookups.
      const clientIdFieldCandidates = ['Client_ID2', 'client_ID2'];
      for (const clientIdField of clientIdFieldCandidates) {
        const whereCandidates = [
          buildEqualsClause(clientIdField, resolvedClientId2),
          `${clientIdField}='${esc(resolvedClientId2)}'`,
        ].filter(Boolean);
        for (const where of whereCandidates) {
          for (const selectClause of MEMBER_LOOKUP_SELECT_CANDIDATES) {
            const searchUrl =
              `${baseUrl}/tables/${membersTable}/records` +
              `?q.where=${encodeURIComponent(where)}` +
              `&q.select=${encodeURIComponent(selectClause)}` +
              `&q.orderBy=${encodeURIComponent('PK_ID DESC')}` +
              `&q.limit=20`;
            const response = await fetch(searchUrl, {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
            });
            if (!response.ok) continue;
            const json = await response.json().catch(() => ({} as any));
            const rows = Array.isArray(json?.Result) ? json.Result : [];
            rows.forEach((row: Record<string, any>) => {
              const pk = Number(row?.PK_ID || row?.pk_id || 0);
              if (pk && seenPk.has(pk)) return;
              if (pk) seenPk.add(pk);
              allRows.push(row);
            });
            if (rows.length) break;
          }
        }
      }
      return allRows;
    };
    if (hintedClientId2) {
      // Canonical Client_ID2 only — invalid aliases like `clientid2` make Caspio return SQL errors.
      const clientIdFieldCandidates = ['Client_ID2', 'client_ID2'];
      const clientIdWhereCandidates: string[] = [];
      for (const clientIdField of clientIdFieldCandidates) {
        const equalsClause = buildEqualsClause(clientIdField, hintedClientId2);
        if (equalsClause) clientIdWhereCandidates.push(equalsClause);
        clientIdWhereCandidates.push(`${clientIdField}='${esc(hintedClientId2)}'`);
      }
      for (const whereByClientId of Array.from(new Set(clientIdWhereCandidates))) {
        if (existingRow) break;
        const candidateRow = await trySearchMember(whereByClientId);
        if (!candidateRow) continue;
        const conflictCheck = isConflictingClientIdMatch(candidateRow);
        if (conflictCheck.isConflict) {
          const hardConflict =
            conflictCheck.reasonCodes.includes('conflict_name_mismatch') ||
            conflictCheck.reasonCodes.includes('conflict_client_id2_mismatch');
          if (hardConflict || !updateExistingOnly) {
            rejectedClientId2MatchReason =
              'Client_ID2 matched a different member identity (name/MRN/medical number mismatch), so that stale Client_ID2 was ignored.';
            console.warn('Caspio push ignored conflicting Client_ID2 identity match.', {
              reasonCodes: conflictCheck.reasonCodes,
              hintedClientId2: hintedClientId2 || null,
              updateExistingOnly,
            });
            continue;
          }
          console.warn('Caspio push accepting Client_ID2 match despite soft identity differences.', {
            reasonCodes: conflictCheck.reasonCodes,
            hintedClientId2: hintedClientId2 || null,
          });
        }
        existingRow = candidateRow;
        existingRowMatchSource = 'client_id2';
      }
      if (!existingRow) {
        const candidateRows = await fetchMemberRowsByClientId2(hintedClientId2);
        for (const candidateRow of candidateRows) {
          const conflictCheck = isConflictingClientIdMatch(candidateRow);
          const hardConflict =
            conflictCheck.reasonCodes.includes('conflict_name_mismatch') ||
            conflictCheck.reasonCodes.includes('conflict_client_id2_mismatch');
          if (conflictCheck.isConflict && (hardConflict || !updateExistingOnly)) {
            rejectedClientId2MatchReason =
              'Client_ID2 matched a different member identity (name/MRN/medical number mismatch), so that stale Client_ID2 was ignored.';
            continue;
          }
          existingRow = candidateRow;
          existingRowMatchSource = 'client_id2';
          break;
        }
      }
      // Last resort for update-only: trust the app's Client_ID2 and update by that column
      // when Caspio lookup failed technically (invalid select/where), not when identity conflicted.
      if (!existingRow && updateExistingOnly && hintedClientId2 && !rejectedClientId2MatchReason) {
        existingRow = { Client_ID2: hintedClientId2 };
        existingRowMatchSource = 'client_id2';
        console.warn('Caspio push falling back to update-by-Client_ID2 without PK lookup.', {
          hintedClientId2,
        });
      }
    }
    if (!existingRow && effectiveHintedMrn) {
      const mrnFieldCandidates = [
        'MRN',
        'Member_MRN',
        'Kaiser_MRN',
        'Medical_Record_Number',
        'Medical_Record_Number_MRN',
        'MedicalRecordNumber',
        // Kaiser MRN is sometimes stored in the CIN column when Medi-Cal number is wrong.
        'MCP_CIN',
      ];
      for (const mrnField of mrnFieldCandidates) {
        if (existingRow) break;
        for (const candidateValue of identifierVariants(effectiveHintedMrn)) {
          const whereByMrn = buildEqualsClause(mrnField, candidateValue);
          if (whereByMrn) {
            existingRow = await trySearchMember(whereByMrn);
            if (existingRow) {
              existingRowMatchSource = 'mrn';
              break;
            }
          }
          const quotedRow = await trySearchMember(`${mrnField}='${esc(candidateValue)}'`);
          if (quotedRow) {
            existingRow = quotedRow;
            existingRowMatchSource = 'mrn';
            break;
          }
        }
      }
    }
    if (!existingRow && hintedMediCalNumber) {
      existingRow = await searchMemberByMedicalNumber(hintedMediCalNumber);
      if (existingRow) existingRowMatchSource = 'medi_cal';
    }
    // Name-only matching can accidentally update the wrong Caspio record when members share names.
    // Default to create-new behavior unless explicitly enabled by the caller.
    const allowNameOnlyMatch =
      String((applicationData as any)?.allowNameOnlyCaspioMatch || '').trim().toLowerCase() === 'true';
    if (!existingRow && allowNameOnlyMatch) {
      const where = `${firstNameField}='${esc(firstName)}' AND ${lastNameField}='${esc(lastName)}'`;
      existingRow = await trySearchMember(where);
      if (existingRow) existingRowMatchSource = 'name';
    }
    if (updateExistingOnly && !existingRow) {
      return NextResponse.json(
        {
          success: false,
          code: 'existing-member-not-found',
          message:
            rejectedClientId2MatchReason
              ? `Update Existing Profile is enabled, but Client_ID2 ${hintedClientId2 || '(missing)'} could not be used: ${rejectedClientId2MatchReason}`
              : 'Update Existing Profile is enabled, but no existing Caspio member was found by Client_ID2/MRN/Medical Number. No new record was created.',
          details: {
            mode: 'update-only',
            hintedClientId2: hintedClientId2 || null,
            hintedMrn: effectiveHintedMrn || null,
            hintedMedicalNumber: hintedMediCalNumber || null,
            rejectedClientId2MatchReason: rejectedClientId2MatchReason || null,
          },
        },
        { status: 409 }
      );
    }

    // Prevent stale draft mappings from sending an invalid hold-column alias.
    // We set this field explicitly below using canonical column naming.
    Object.keys(mappedFields).forEach((fieldName) => {
      if (looksLikeHoldForSocialWorkerField(fieldName)) {
        delete mappedFields[fieldName];
      }
    });
    const explicitlyMappedFieldNames = new Set(Object.keys(mappedFields));
    const mappedClientIdField = Object.keys(mappedFields).find((field) => looksLikeClientId2(field));
    const inferredClientIdFieldFromMap =
      Object.values(mapping || {}).find((field) => looksLikeClientId2(String(field || ''))) || '';
    const clientIdField =
      clean(mappedClientIdField) ||
      clean(String(inferredClientIdFieldFromMap)) ||
      'Client_ID2';
    const existingPkId = Number(existingRow?.PK_ID || existingRow?.pk_id || 0);
    const isUpdate = Boolean(
      existingPkId > 0 ||
        (Boolean(existingRow) && existingRowMatchSource === 'client_id2' && Boolean(hintedClientId2 || clean(existingRow?.Client_ID2 || existingRow?.client_ID2)))
    );
    const existingMatchLabel =
      existingRowMatchSource === 'medi_cal'
        ? 'Medi-Cal number'
        : existingRowMatchSource === 'mrn'
          ? 'MRN'
          : existingRowMatchSource === 'client_id2'
            ? 'Client_ID2'
            : existingRowMatchSource === 'name'
              ? 'name'
              : '';
    const alreadyExistsOnFirstPush = Boolean(
      isUpdate &&
      !isAlreadySent &&
      (existingRowMatchSource === 'medi_cal' || existingRowMatchSource === 'mrn' || existingRowMatchSource === 'client_id2')
    );
    const alreadyExistsMessage = alreadyExistsOnFirstPush
      ? `Record already created in Caspio (matched by ${existingMatchLabel}). The existing profile was updated. No new row was created.`
      : '';
    const memberData: Record<string, any> = { ...mappedFields };
    if (!memberData[firstNameField]) memberData[firstNameField] = firstName;
    if (!memberData[lastNameField]) memberData[lastNameField] = lastName;
    const existingClientId2 = clean(existingRow?.client_ID2 || existingRow?.Client_ID2);
    const canReuseExistingClientId2 = Boolean(existingClientId2);
    if (canReuseExistingClientId2) {
      memberData[clientIdField] = existingClientId2;
      const explicitPrimaryFirst = clean(
        (applicationData as Record<string, any>)?.bestContactFirstName ||
          (applicationData as Record<string, any>)?.contactFirstName
      );
      const explicitPrimaryLast = clean(
        (applicationData as Record<string, any>)?.bestContactLastName ||
          (applicationData as Record<string, any>)?.contactLastName
      );
      if (
        (explicitPrimaryFirst || explicitPrimaryLast) &&
        !/^unknown$/i.test(explicitPrimaryFirst) &&
        !/^unknown$/i.test(explicitPrimaryLast)
      ) {
        await syncClientPrimaryContactByClientId2({
          baseUrl,
          token,
          clientId2: existingClientId2,
          primaryContactFirstName: explicitPrimaryFirst || primaryContactFirstName,
          primaryContactLastName: explicitPrimaryLast || primaryContactLastName,
          memberFirstName: firstName,
          memberLastName: lastName,
        }).catch((error) => {
          console.warn('Existing client primary-contact sync failed:', {
            clientId2: existingClientId2,
            error: clean((error as Error)?.message || error).slice(0, 300),
          });
        });
      }
    } else {
      Object.keys(memberData).forEach((fieldName) => {
        if (looksLikeClientId2(fieldName)) {
          delete memberData[fieldName];
        }
      });
      if (!isUpdate) {
        let generatedClientId2 = '';
        let lastClientId2Conflict = '';
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          generatedClientId2 = await createClientAndGetClientId2(
            baseUrl,
            token,
            firstName,
            lastName,
            primaryContactFirstName,
            primaryContactLastName
          );
          const memberRowsWithClientId2 = await fetchMemberRowsByClientId2(generatedClientId2);
          const conflictingRows = memberRowsWithClientId2
            .map((row) => ({ row, conflict: isConflictingClientIdMatch(row) }))
            .filter((entry) => entry.conflict.isConflict);
          if (conflictingRows.length === 0) {
            lastClientId2Conflict = '';
            break;
          }
          lastClientId2Conflict =
            `Generated Client_ID2 "${generatedClientId2}" already belongs to another member identity in CalAIM_tbl_Members.`;
          console.warn('Caspio push rejected conflicting generated Client_ID2; retrying with a fresh client row.', {
            attempt,
            generatedClientId2,
            conflictingCount: conflictingRows.length,
            reasonCodes: Array.from(
              new Set(conflictingRows.flatMap((entry) => entry.conflict.reasonCodes))
            ),
          });
          generatedClientId2 = '';
        }
        if (!generatedClientId2) {
          return NextResponse.json(
            {
              success: false,
              code: 'client-id2-conflict',
              message: 'Unable to allocate a unique Client_ID2 for this member. Please retry push.',
              details: {
                reason: lastClientId2Conflict || 'Unknown Client_ID2 conflict while creating member.',
              },
            },
            { status: 409 }
          );
        }
        memberData[clientIdField] = generatedClientId2;
      }
    }
    memberData[CALAIM_STATUS_FIELD] = requestedCalAIMStatus;
    if (isKaiserApplication && requestedKaiserStatus) {
      memberData[KAISER_STATUS_FIELD] = requestedKaiserStatus;
    }
    if (requestedMonthlyIncome && !hasValue(memberData[MONTHLY_INCOME_FIELD])) {
      memberData[MONTHLY_INCOME_FIELD] = requestedMonthlyIncome;
    }
    const requestedCurrentLocationName = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'currentLocationName',
        'Name_Where_Residing',
        'ispFacilityName',
        'ISP_Facility_Name',
        'ispLocationName',
        'rcfeName',
        'RCFE_Name',
      ])
    );
    const memberFieldNames = await fetchTableFieldNames(baseUrl, token, membersTable).catch(() => []);
    const fieldNameByNormalized = new Map<string, string>();
    memberFieldNames.forEach((name) => {
      fieldNameByNormalized.set(normalizeFieldName(name), name);
    });
    const resolveTableField = (candidates: string[]) => {
      for (const candidate of candidates) {
        const normalized = normalizeFieldName(candidate);
        const exact = fieldNameByNormalized.get(normalized);
        if (exact) return exact;
      }
      return '';
    };
    if (isKaiserApplication) {
      const requestedDate = kaiserT2038RequestedDateFromApplication(
        applicationData as Record<string, unknown>
      );
      if (requestedDate) {
        const requestedDateField =
          resolveTableField([...KAISER_T2038_REQUESTED_FIELD_CANDIDATES]) || 'Kaiser_T2038_Requested';
        memberData[requestedDateField] = requestedDate;
      }
    }
    // Always push CS "Current Location Name" into Caspio Name_Where_Residing.
    if (requestedCurrentLocationName) {
      const nameWhereResidingField =
        resolveTableField([NAME_WHERE_RESIDING_FIELD, 'Name_Where_Residing', 'NameWhereResiding']) ||
        NAME_WHERE_RESIDING_FIELD;
      memberData[nameWhereResidingField] = requestedCurrentLocationName;
    }
    const setIfMissingField = (fieldName: string, value: unknown) => {
      if (!fieldName) return;
      if (hasValue(memberData[fieldName])) return;
      const normalizedValue = clean(value);
      if (!normalizedValue) return;
      memberData[fieldName] = normalizedValue;
    };
    const resolvedCountyValue = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'memberCounty',
        'memberCustomaryCounty',
        'customaryCounty',
        'currentCounty',
        'county',
        'Member_County',
        'Current_County',
        'Medi-Cal Coverage County',
        'MediCalCoverageCounty',
      ])
    );
    const resolvedSexValue = toCaspioSexValue(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'memberSex',
        'memberGender',
        'sex',
        'gender',
        'Member_Gender_Code',
      ])
    );
    const resolvedDiagnosticCode = toCaspioDiagnosticCodeIcd1(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'Diagnostic_Code_ICD_1',
        'Diagnostic_ICD_Code_1',
        'Diagnostic_Code',
        'diagnosticCode',
        'DiagnosticICDCode1',
      ])
    );
    const resolvedMemberEmail = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'memberEmail',
        'Senior_Email',
        'Member_Email',
        'Email',
      ])
    ).toLowerCase();
    const memberCountyFieldName = resolveTableField([
      MEMBER_COUNTY_FIELD,
      'Member_County',
      'membercounty',
      'county',
    ]);
    const sexFieldName = resolveTableField(['Sex', 'Member_Sex', 'Gender', 'membersex']);
    const snfDiversionTransitionFieldName = resolveTableField([
      SNF_DIVERSION_OR_TRANSITION_FIELD,
      'SNF_Diversion_or_Transition',
      'SNFDiversionOrTransition',
    ]);
    const eligibilitySourceFieldName = resolveTableField([ELIGIBILITY_SOURCE_FIELD, 'EligibilitySource']);
    const normalHousingFieldName = resolveTableField([NORMAL_HOUSING_SITUATION_FIELD, 'NormalHousingSituation']);
    const diagnosticIcd1FieldName = resolveTableField([
      DIAGNOSTIC_ICD_CODE_1_FIELD,
      'Diagnostic_Code_ICD_1',
      'Diagnostic_ICD_Code_1',
      'DiagnosticICDCode1',
      'Diagnostic_Code',
    ]);
    // Prefer real member county whenever present (do not leave Member_County blank / Unknown).
    if (memberCountyFieldName && resolvedCountyValue) {
      memberData[memberCountyFieldName] = resolvedCountyValue;
    } else {
      setIfMissingField(memberCountyFieldName, UNKNOWN_REQUIRED_VALUE);
    }
    setIfMissingField(sexFieldName, resolvedSexValue || UNKNOWN_REQUIRED_VALUE);
    setIfMissingField(snfDiversionTransitionFieldName, UNKNOWN_REQUIRED_VALUE);
    setIfMissingField(eligibilitySourceFieldName, UNKNOWN_REQUIRED_VALUE);
    setIfMissingField(normalHousingFieldName, UNKNOWN_REQUIRED_VALUE);
    // MCP / Normal Housing address (used on claims). Prefer staff-entered eligibility values.
    const mcpHousingName = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'normalHousingName',
        'Normal_Housing_Name',
        'mcpHousingName',
        'customaryLocationName',
        'memberCustomaryLocation',
        'customaryLocationType',
      ])
    );
    const mcpHousingStreet = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'normalHousingStreet',
        'Normal_Housing_Street',
        'Normal_Housing_Address',
        'memberCustomaryAddress',
        'customaryAddress',
      ])
    );
    const mcpHousingCity = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'normalHousingCity',
        'Normal_Housing_City',
        'memberCustomaryCity',
        'customaryCity',
      ])
    );
    const mcpHousingState = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'normalHousingState',
        'Normal_Housing_State',
        'memberCustomaryState',
        'customaryState',
      ])
    );
    const mcpHousingZip = clean(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'normalHousingZip',
        'Normal_Housing_Zip',
        'memberCustomaryZip',
        'customaryZip',
      ])
    );
    const writeMcpHousingField = (candidates: string[], value: string) => {
      if (!value) return;
      const fieldName = resolveTableField(candidates);
      if (!fieldName) return;
      memberData[fieldName] = value;
    };
    writeMcpHousingField(['Normal_Housing_Name', 'NormalHousingName'], mcpHousingName);
    writeMcpHousingField(
      ['Normal_Housing_Street', 'Normal_Housing_Address', 'NormalHousingStreet'],
      mcpHousingStreet
    );
    writeMcpHousingField(['Normal_Housing_City', 'NormalHousingCity'], mcpHousingCity);
    writeMcpHousingField(['Normal_Housing_State', 'NormalHousingState'], mcpHousingState);
    writeMcpHousingField(['Normal_Housing_Zip', 'NormalHousingZip'], mcpHousingZip);
    if (diagnosticIcd1FieldName) {
      const existingDiagnostic = clean(memberData[diagnosticIcd1FieldName]);
      if (!existingDiagnostic || existingDiagnostic === '00' || existingDiagnostic === '0') {
        memberData[diagnosticIcd1FieldName] = resolvedDiagnosticCode || DEFAULT_DIAGNOSTIC_CODE;
      }
    }
    const seniorEmailFieldName = resolveTableField(['Senior_Email', 'Member_Email', 'Email']);
    const canonicalSeniorEmailField =
      memberFieldNames.find((name) => normalizeFieldName(name) === 'senioremail') ||
      (fieldNameByNormalized.has(normalizeFieldName('Senior_Email')) ? 'Senior_Email' : '');
    if (resolvedMemberEmail) {
      if (canonicalSeniorEmailField) {
        memberData[canonicalSeniorEmailField] = resolvedMemberEmail;
      }
      setIfMissingField(seniorEmailFieldName, resolvedMemberEmail);
    }
    applyAuthorizedPartyFieldsFromApplication({
      memberData,
      applicationData: applicationData as Record<string, any>,
      mapping,
      resolveTableField,
    });
    const requestedKaiserStaffAssigned = clean(
      applicationData?.kaiserStaffAssigned ||
      applicationData?.kaiserStaffAssignment ||
      applicationData?.Kaiser_Staff_Assignment ||
      applicationData?.assignedStaff ||
      assignedStaffName ||
      assignedStaffId
    );
    if (requestedKaiserStaffAssigned) {
      const exactKaiserStaffAssignmentField = fieldNameByNormalized.get(
        normalizeFieldName('Kaiser_Staff_Assignment')
      );
      const exactKaiserUserAssignmentField = fieldNameByNormalized.get(
        normalizeFieldName('Kaiser_User_Assignment')
      );
      const kaiserStaffFieldName =
        KAISER_STAFF_ASSIGNMENT_FIELD_CANDIDATES.find((name) =>
          fieldNameByNormalized.has(normalizeFieldName(name))
        ) ||
        memberFieldNames.find((name) => {
          const normalized = normalizeFieldName(name);
          return normalized.includes('kaiser') && normalized.includes('staff') && normalized.includes('assign');
        }) ||
        '';
      if (exactKaiserStaffAssignmentField) {
        memberData[exactKaiserStaffAssignmentField] = requestedKaiserStaffAssigned;
      }
      if (exactKaiserUserAssignmentField) {
        memberData[exactKaiserUserAssignmentField] = requestedKaiserStaffAssigned;
      }
      if (kaiserStaffFieldName) {
        memberData[kaiserStaffFieldName] = requestedKaiserStaffAssigned;
      }
    }
    if (resolvedLastEligibilityCheckDate) {
      const lastEligibilityCheckField =
        LAST_ELIGIBILITY_CHECK_FIELD_CANDIDATES.find((name) =>
          fieldNameByNormalized.has(normalizeFieldName(name))
        ) || '';
      if (lastEligibilityCheckField && !hasValue(memberData[lastEligibilityCheckField])) {
        memberData[lastEligibilityCheckField] = resolvedLastEligibilityCheckDate;
      }
    }
    const mappedMedicalField = Object.keys(memberData).find((fieldName) => looksLikeMediCalField(fieldName)) || '';
    const mediCalFieldName =
      clean(mappedMedicalField) ||
      MEDICAL_NUMBER_FIELD_CANDIDATES.find((name) => fieldNameByNormalized.has(normalizeFieldName(name))) ||
      '';
    const canonicalMedicalNumberField =
      memberFieldNames.find((name) => normalizeFieldName(name) === 'medicalnumber') ||
      (fieldNameByNormalized.has(normalizeFieldName('Medical_Number')) ? 'Medical_Number' : '');
    if (hintedMediCalNumber) {
      if (canonicalMedicalNumberField && !hasValue(memberData[canonicalMedicalNumberField])) {
        memberData[canonicalMedicalNumberField] = hintedMediCalNumber;
      }
      if (mediCalFieldName && !hasValue(memberData[mediCalFieldName])) {
        memberData[mediCalFieldName] = hintedMediCalNumber;
      }
    }
    if (mediCalFieldName) {
      Object.keys(memberData).forEach((key) => {
        if (key === mediCalFieldName) return;
        if (normalizeFieldName(key) === 'medicalnumber') return;
        // Keep any fields the admin explicitly mapped (e.g., MCP_CIN for MRN).
        // Only dedupe non-mapped fallback aliases to avoid dropping intended columns.
        if (looksLikeMediCalField(key) && !explicitlyMappedFieldNames.has(key)) {
          delete memberData[key];
        }
      });
    }
    if (preAssessmentNotesForMemberField) {
      const mappedNotesField = Object.keys(memberData).find(
        (name) =>
          normalizeFieldName(name).includes('preassessment') &&
          normalizeFieldName(name).includes('notes')
      );
      const notesFieldName =
        mappedNotesField ||
        PRE_ASSESSMENT_NOTES_FIELD_CANDIDATES.find((name) => fieldNameByNormalized.has(normalizeFieldName(name)));
      if (notesFieldName) {
        memberData[notesFieldName] = preAssessmentNotesForMemberField;
      }
    }
    if (snfDiversionReasonNotes) {
      const mappedDiversionField = Object.keys(memberData).find((name) =>
        normalizeFieldName(name).includes('snfdiversionreason')
      );
      const diversionReasonFieldName =
        mappedDiversionField ||
        SNF_DIVERSION_REASON_FIELD_CANDIDATES.find((name) =>
          fieldNameByNormalized.has(normalizeFieldName(name))
        );
      if (diversionReasonFieldName) {
        memberData[diversionReasonFieldName] = snfDiversionReasonNotes;
      }
    }
    const holdFieldCandidates = [
      HOLD_FOR_SOCIAL_WORKER_FIELD,
      'Hold_For_Social_Worker',
      'Hold_for_Social_Worker_Visit',
      'Hold_for_Social_Worker',
      'HoldForSocialWorker',
    ];
    const holdFieldName =
      holdFieldCandidates.find((name) => fieldNameByNormalized.has(normalizeFieldName(name))) ||
      HOLD_FOR_SOCIAL_WORKER_FIELD;
    // Always put pushed members into Social Worker hold queue.
    memberData[holdFieldName] = requestedSocialWorkerHold;
    const ilsClaimsWorkflowFieldsApplied = applyIlsClaimsWorkflowFieldsToMemberData({
      memberData,
      applicationData,
      resolveTableField,
    });
    if (ilsClaimsWorkflowFieldsApplied.length > 0) {
      console.info('Caspio push applied ILS/claims workflow fields:', {
        fields: ilsClaimsWorkflowFieldsApplied,
        applicationId: clean(applicationData?.id),
      });
    }
    Object.keys(memberData).forEach((key) => {
      if (looksLikePkField(key)) delete memberData[key];
    });
    const removedSyntheticFields: string[] = [];
    Object.entries(memberData).forEach(([fieldName, rawValue]) => {
      const value = clean(rawValue);
      if (!value) return;
      if (!looksLikeSyntheticFixtureValue(value)) return;
      delete memberData[fieldName];
      removedSyntheticFields.push(fieldName);
    });
    if (removedSyntheticFields.length > 0) {
      console.warn('Caspio push stripped synthetic values:', {
        removedSyntheticFields,
        removedCount: removedSyntheticFields.length,
      });
    }
    if (Object.keys(memberData).length === 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-mapping',
          message: 'No mapped Caspio fields were found. Please lock mapping in Admin → Caspio Test (shared mapping) first.',
        },
        { status: 400 }
      );
    }

    if (!isUpdate && isKaiserApplication) {
      // Only set default tier on first insert for Kaiser applications.
      memberData[MCO_AND_TIER_FIELD] = DEFAULT_KAISER_TIER_VALUE;
    }
    const updateClientId2 = clean(
      existingRow?.Client_ID2 ||
        existingRow?.client_ID2 ||
        hintedClientId2 ||
        ''
    );
    const updateWhere = isUpdate
      ? existingPkId > 0
        ? `PK_ID=${existingPkId}`
        : buildEqualsClause('Client_ID2', updateClientId2) || `Client_ID2='${esc(updateClientId2)}'`
      : '';
    if (isUpdate && !updateWhere) {
      return NextResponse.json(
        {
          success: false,
          code: 'missing-update-key',
          message: 'Unable to update Caspio member because neither PK_ID nor Client_ID2 was available for the update filter.',
          details: {
            existingPkId: existingPkId || null,
            updateClientId2: updateClientId2 || null,
            hintedClientId2: hintedClientId2 || null,
          },
        },
        { status: 409 }
      );
    }
    const upsertUrl = isUpdate
      ? `${baseUrl}/tables/${membersTable}/records?q.where=${encodeURIComponent(updateWhere)}`
      : `${baseUrl}/tables/${membersTable}/records`;
    const createUrl = `${baseUrl}/tables/${membersTable}/records`;
    const upsertMethod = isUpdate ? 'PUT' : 'POST';
    const doUpsert = async (payload: Record<string, any>) =>
      fetch(upsertUrl, {
      method: upsertMethod,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const doCreate = async (payload: Record<string, any>) =>
      fetch(createUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    const doUpdateByPk = async (pkId: number, payload: Record<string, any>) => {
      const safePk = Number(pkId || 0);
      if (!safePk) return null;
      const where = `PK_ID=${safePk}`;
      const updateUrl = `${baseUrl}/tables/${membersTable}/records?q.where=${encodeURIComponent(where)}`;
      return fetch(updateUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    };
    const finalizeSuccessResponse = async (payload: Record<string, any>) => {
      const resolvedClientId2 = clean(
        payload?.clientId2 ||
        memberData[clientIdField] ||
        existingRow?.client_ID2 ||
        existingRow?.Client_ID2 ||
        hintedClientId2
      );
      const noteSync = await syncPrePushNoteToClientNotes({
        baseUrl,
        token,
        clientId2: resolvedClientId2,
        preAssessmentNotes: combinedPushNotes,
        firstName,
        lastName,
        assignedStaffId,
        assignedStaffName,
        applicationReference,
        pushedByName,
      });
      return NextResponse.json({
        success: true,
        ...payload,
        clientId2: resolvedClientId2,
        clientId2Guard: rejectedClientId2MatchReason
          ? {
              staleClientId2Ignored: true,
              reason: rejectedClientId2MatchReason,
            }
          : undefined,
        noteSync,
        mappingDraftMeta: resolvedMappingDraftMeta,
      });
    };
    let upsertResponse = await doUpsert(memberData);
    if (!upsertResponse.ok) {
      const firstErrorBody = await upsertResponse.text().catch(() => '');
      const holdPattern = /columnnotfound/i.test(firstErrorBody) && /hold[_\s-]*for[_\s-]*social[_\s-]*worker/i.test(firstErrorBody);
      if (holdPattern) {
        const fallbackData = { ...memberData };
        Object.keys(fallbackData).forEach((key) => {
          if (looksLikeHoldForSocialWorkerField(key)) delete fallbackData[key];
        });
        // Retry with canonical field in case table metadata was stale or endpoint returned a variant.
        fallbackData[HOLD_FOR_SOCIAL_WORKER_FIELD] = requestedSocialWorkerHold;
        upsertResponse = await doUpsert(fallbackData);
        if (upsertResponse.ok) {
          const result = await upsertResponse.json().catch(() => ({} as any));
          return finalizeSuccessResponse({
            message: isUpdate
              ? `Successfully updated Caspio profile for "${firstName} ${lastName}".`
              : `Successfully published CS Summary for "${firstName} ${lastName}" to Caspio.`,
            mode: isUpdate ? 'update' : 'create',
            clientId2: clean(memberData[clientIdField]),
            data: result,
          });
        }
        // Last-chance fallback: some Caspio environments expose no hold column on this table.
        // Keep the member update unblocked by retrying without hold-related fields.
        const noHoldData = { ...memberData };
        Object.keys(noHoldData).forEach((key) => {
          if (looksLikeHoldForSocialWorkerField(key)) delete noHoldData[key];
        });
        upsertResponse = await doUpsert(noHoldData);
        if (upsertResponse.ok) {
          const result = await upsertResponse.json().catch(() => ({} as any));
          return finalizeSuccessResponse({
            message: isUpdate
              ? `Successfully updated Caspio profile for "${firstName} ${lastName}" (hold column not available on this table).`
              : `Successfully published CS Summary for "${firstName} ${lastName}" to Caspio (hold column not available on this table).`,
            mode: isUpdate ? 'update' : 'create',
            clientId2: clean(memberData[clientIdField]),
            warning: 'hold-field-missing',
            data: result,
          });
        }
      }
      const caspioError = await upsertResponse.text().catch(() => '') || firstErrorBody;
      console.warn('Caspio upsert failed diagnostics:', {
        status: upsertResponse.status,
        mode: isUpdate ? 'update' : 'create',
        existingRowMatchSource,
        duplicateBlankField: parseDuplicateOrBlankField(caspioError) || null,
        errorPreview: clean(caspioError).slice(0, 1000),
        payloadSummary: buildCaspioPayloadDebugSummary(memberData),
      });
      const duplicateBlankField = parseDuplicateOrBlankField(caspioError);
      if (!isUpdate && duplicateBlankField) {
        const duplicateValue = clean(
          memberData[duplicateBlankField] ||
          hintedMediCalNumber ||
          mappedMediCalEntry?.[1] ||
          memberData[mediCalFieldName]
        );
        const isLikelyDuplicate = Boolean(duplicateValue);
        let recoveredRow: Record<string, any> | null = null;
        if (looksLikeMediCalField(duplicateBlankField) && duplicateValue) {
          recoveredRow = await searchMemberByMedicalNumber(duplicateValue);
        }
        if (!recoveredRow && duplicateValue) {
          const exactWhere = buildEqualsClause(duplicateBlankField, duplicateValue);
          if (exactWhere) recoveredRow = await trySearchMember(exactWhere);
        }
        if (!recoveredRow && firstName && lastName) {
          recoveredRow = await trySearchMember(
            `${firstNameField}='${esc(firstName)}' AND ${lastNameField}='${esc(lastName)}'`
          );
        }

        const recoveredPk = Number(recoveredRow?.PK_ID || recoveredRow?.pk_id || 0);
        if (recoveredPk) {
          const updateFromDuplicateResponse = await doUpdateByPk(recoveredPk, memberData);
          if (updateFromDuplicateResponse?.ok) {
            const updateResult = await updateFromDuplicateResponse.json().catch(() => ({} as any));
            return finalizeSuccessResponse({
              message: alreadyExistsMessage || `Successfully updated Caspio profile for "${firstName} ${lastName}" (matched existing record by ${duplicateBlankField}).`,
              mode: 'update',
              code: alreadyExistsOnFirstPush ? 'caspio-record-already-exists' : undefined,
              alreadyExists: alreadyExistsOnFirstPush,
              matchedBy: existingRowMatchSource,
              clientId2: clean(memberData[clientIdField] || recoveredRow?.client_ID2 || recoveredRow?.Client_ID2),
              recoveredFromDuplicateField: duplicateBlankField,
              data: updateResult,
            });
          }
        }
        if (!recoveredPk && !isLikelyDuplicate && looksLikeMediCalField(duplicateBlankField) && hintedMediCalNumber) {
          const forceMediCalCreateData: Record<string, any> = { ...memberData };
          forceMediCalCreateData[duplicateBlankField] = hintedMediCalNumber;
          if (canonicalMedicalNumberField) {
            forceMediCalCreateData[canonicalMedicalNumberField] = hintedMediCalNumber;
          }
          if (mediCalFieldName && duplicateBlankField !== mediCalFieldName) {
            forceMediCalCreateData[mediCalFieldName] = hintedMediCalNumber;
          }
          const forcedCreateResponse = await doCreate(forceMediCalCreateData);
          if (forcedCreateResponse.ok) {
            const forcedCreateResult = await forcedCreateResponse.json().catch(() => ({} as any));
            return finalizeSuccessResponse({
              message: `Successfully published CS Summary for "${firstName} ${lastName}" to Caspio (forced MediCal retry).`,
              mode: 'create',
              warning: 'forced-medical-number-retry',
              clientId2: clean(forceMediCalCreateData[clientIdField]),
              data: forcedCreateResult,
            });
          }
        }
      }
      const duplicateBlankMessage = duplicateBlankField
        ? looksLikeMediCalField(duplicateBlankField)
          ? 'Record already created in Caspio (matched by Medi-Cal number). No new row was created.'
          : `Caspio rejected this push because field "${duplicateBlankField}" is duplicate or blank.`
        : '';
      return NextResponse.json(
        {
          success: false,
          code: duplicateBlankField
            ? 'caspio-duplicate-or-blank'
            : (isUpdate ? 'caspio-update-failed' : 'caspio-insert-failed'),
          message: duplicateBlankMessage || (isUpdate
            ? 'Failed to update member record in Caspio.'
            : 'Failed to insert member record in Caspio.'),
          details: {
            caspioStatus: upsertResponse.status,
            caspioError,
            duplicateBlankField: duplicateBlankField || null,
            memberName: `${firstName} ${lastName}`.trim(),
            clientIdField,
            holdFieldTried: holdFieldName,
            membersTableFieldCount: memberFieldNames.length,
            mode: isUpdate ? 'update' : 'create',
          },
        },
        { status: 500 }
      );
    }

    const result = await upsertResponse.json().catch(() => ({} as any));
    return finalizeSuccessResponse({
      message: alreadyExistsMessage || (isUpdate
        ? `Successfully updated Caspio profile for "${firstName} ${lastName}".`
        : `Successfully published CS Summary for "${firstName} ${lastName}" to Caspio.`),
      mode: isUpdate ? 'update' : 'create',
      code: alreadyExistsOnFirstPush ? 'caspio-record-already-exists' : undefined,
      alreadyExists: alreadyExistsOnFirstPush,
      matchedBy: existingRowMatchSource,
      clientId2: clean(memberData[clientIdField]),
      data: result,
    });
  } catch (error: any) {
    console.error('Caspio push API error:', error);
    const rawError = String(error?.message || 'Unknown error');
    const isAuthFailure =
      /Failed to get Caspio access token/i.test(rawError) ||
      /invalid_client/i.test(rawError) ||
      /Client authentication failed/i.test(rawError) ||
      /Caspio credentials are not configured/i.test(rawError);
    return NextResponse.json(
      {
        success: false,
        code: isAuthFailure ? 'caspio-auth-failed' : 'internal',
        message: isAuthFailure
          ? 'Caspio rejected the API credentials (invalid_client). Update CASPIO_CLIENT_ID and CASPIO_CLIENT_SECRET in .env.local (or your host env), then restart the Next.js server and try again.'
          : 'Unexpected error while publishing CS Summary to Caspio.',
        details: { rawError },
      },
      { status: isAuthFailure ? 401 : 500 }
    );
  }
}

