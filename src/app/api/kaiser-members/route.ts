import { NextRequest, NextResponse } from 'next/server';
import { isInternalServiceRequest, requireAdminApiAuth } from '@/lib/admin-api-auth';
import { getCaspioCredentialsFromEnv, getCaspioToken } from '@/lib/caspio-api-utils';
import { findCountyByCityAndZip } from '@/lib/california-cities';

type CacheValue = { expiresAt: number; value: any; inFlight?: Promise<any> };
const g = globalThis as any;
const CACHE_KEY = '__api_kaiser_members_cache_v2__';
const CACHE_TTL_MS = 5 * 60 * 1000;

const normalizeCalaimStatus = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const CALAIM_STATUS_ALIASES: Record<string, string> = {
  authorized: 'Authorized',
  pending: 'Pending',
  'non active': 'Non_Active',
  'member died': 'Member Died',
  died: 'Member Died',
  'authorized on hold': 'Authorized on hold',
  h2022: 'H2022',
  'authorization ended': 'Authorization Ended',
  denied: 'Denied',
  'not interested': 'Not interested',
  'no longer interested': 'Not interested',
  'member not interested': 'Not interested',
  'member no longer interested': 'Not interested',
  'pending to switch': 'Pending to switch',
};

const isUnresolvedTemplateToken = (value: string) => {
  const normalized = String(value || '').trim();
  if (!normalized) return false;
  if (/^\{\{\s*@field:[^}]+\}\}$/i.test(normalized)) return true;
  if (/^\(\(\s*@field:[^)]+\)\)$/i.test(normalized)) return true;
  return false;
};

const toCanonicalCalaimStatus = (value: unknown) => {
  const raw = String(value ?? '').trim();
  if (!raw) return 'No CalAIM Status';
  return CALAIM_STATUS_ALIASES[normalizeCalaimStatus(raw)] || raw;
};

/** Cover-sheet / ISP fields surfaced on Kaiser member objects (cache + live Caspio). */
const COVER_SHEET_FIELD_PICKS = {
  ISP_Assessment_Date: [
    'ISP_Assessment_Date',
    'Assessment_Date',
    'Date_of_Assessment',
    'ISP_Date_of_Assessment',
    'ALFT_Assessment_Date',
  ],
  ISP_RN: ['ISP_RN', 'RN_Assigned', 'Registered_Nurse_Assigned', 'RN_Name'],
  ISP_Social_Worker: ['ISP_Social_Worker', 'Social_Worker_Assigned'],
  Kaiser_North_or_South: ['Kaiser_North_or_South'],
  Did_Submit_ALW_Application: ['Did_Submit_ALW_Application'],
  At_ALW_Facility: ['At_ALW_Facility'],
  On_ALW_Waitlist: ['On_ALW_Waitlist'],
  ALW_Counties: ['ALW_Counties', 'ALW_County', 'Alw_County', 'alw_county', 'ALW_counties'],
  ALW_County: ['ALW_Counties', 'ALW_County', 'Alw_County', 'alw_county', 'ALW_counties'],
  In_ALW_County: ['In_ALW_County', 'In_ALW_county'],
  Requested_Tier_Level: ['Requested_Tier_Level', 'Tiered_Level_of_Care'],
  Tiered_Level_of_Care: ['Tiered_Level_of_Care', 'Requested_Tier_Level'],
  Verified_Move_In_Date: ['Verified_Move_In_Date', 'Move_In_Date', 'Date_Member_Moved_Into_Facility'],
  Where_Living: ['Where_Living', 'Describe_Member_Living_Situation', 'Member_Current_Living_Situation', 'Current_Living_Situation'],
  Describe_Member_Living_Situation: [
    'Describe_Member_Living_Situation',
    'Member_Current_Living_Situation',
    'Current_Living_Situation',
    'Where_Living',
  ],
} as const;

const pickCoverSheetFields = (member: Record<string, unknown>) => {
  const out: Record<string, string> = {};
  for (const [target, keys] of Object.entries(COVER_SHEET_FIELD_PICKS)) {
    out[target] = pickFirstPopulated(member, [...keys]);
  }
  return out;
};

const pickFirstPopulated = (row: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = String(row?.[key] ?? '').trim();
    if (value && !isUnresolvedTemplateToken(value)) return value;
  }
  return '';
};

const composeAddress = (...parts: Array<unknown>) =>
  parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(', ')
    .replace(/,\s*,/g, ', ')
    .trim();

const isUnknownCounty = (value: unknown) => {
  const normalized = String(value ?? '').trim().toLowerCase();
  return !normalized || normalized === 'unknown';
};

const resolveMemberCounty = (row: Record<string, unknown>, storedCounty?: unknown) => {
  const stored = String(storedCounty ?? '').trim();
  if (!isUnknownCounty(stored)) return stored;
  const city = pickFirstPopulated(row, [
    'Normal_Housing_City',
    'Home_City',
    'Member_City',
    'MemberCity',
    'City',
    'memberCustomaryCity',
  ]);
  const zip = pickFirstPopulated(row, [
    'Normal_Housing_Zip',
    'Home_Zip',
    'Member_Zip',
    'Zip',
    'memberCustomaryZip',
  ]);
  const address = composeAddress(
    pickFirstPopulated(row, ['Normal_Housing_Street', 'Normal_Housing_Address', 'Home_Address', 'memberCustomaryAddress', 'memberAddress']),
    city,
    zip
  );
  const zipFromAddress = address.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] || '';
  return findCountyByCityAndZip(city, zip || zipFromAddress) || stored || 'Unknown';
};

const buildNormalHousingAddress = (row: Record<string, unknown>) =>
  composeAddress(
    pickFirstPopulated(row, ['Normal_Housing_Street', 'Normal_Housing_Address', 'Home_Address']),
    pickFirstPopulated(row, ['Normal_Housing_City', 'Home_City', 'Member_City', 'MemberCity', 'City']),
    pickFirstPopulated(row, ['Normal_Housing_State', 'Home_State', 'Member_State', 'State']),
    pickFirstPopulated(row, ['Normal_Housing_Zip', 'Home_Zip', 'Member_Zip', 'Zip'])
  );

const resolveBirthDate = (row: Record<string, unknown>) => pickFirstPopulated(row, ['Birth_Date']);

const normalizeText = (value: unknown) => String(value ?? '').trim().toLowerCase();
const toIsoString = (value: unknown) => {
  try {
    if (!value) return '';
    const withToDate = value as { toDate?: () => Date };
    if (typeof withToDate?.toDate === 'function') {
      const d = withToDate.toDate();
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    }
    const d = new Date(String(value));
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  } catch {
    return '';
  }
};
const isTruthy = (value: unknown) => {
  const v = normalizeText(value);
  return Boolean(v) && !['false', '0', 'no', 'null', 'undefined'].includes(v);
};
const isKaiserDraftApplication = (app: Record<string, unknown>) => {
  const healthPlan = normalizeText(app?.healthPlan || app?.Health_Plan || app?.health_plan || '');
  const intakeType = normalizeText(app?.intakeType || '');
  const intakeSource = normalizeText(app?.intakeSource || '');
  const authMode = normalizeText(app?.kaiserAuthorizationMode || '');
  return (
    healthPlan.includes('kaiser') ||
    intakeType === 'kaiser_auth_received_via_ils' ||
    intakeSource === 'ils_single_authorization_sheet' ||
    intakeSource === 'ils_spreadsheet_batch' ||
    authMode === 'authorization_received' ||
    isTruthy(app?.kaiserAuthReceivedViaIls)
  );
};
const isClosedOrInactiveKaiserStatus = (value: unknown) => {
  const n = normalizeText(value);
  return (
    n === 'case closed' ||
    n === 'case close' ||
    n === 'denied' ||
    n === 'not interested' ||
    n === 'non active' ||
    n === 'nonactive' ||
    n.includes('case closed')
  );
};
const deriveDraftKaiserStatus = (app: Record<string, unknown>) => {
  const explicit = String(app?.kaiserStatus || app?.Kaiser_Status || '').trim();
  if (explicit) return explicit;
  if (isTruthy(app?.kaiserAuthReceivedViaIls) || normalizeText(app?.kaiserAuthorizationMode) === 'authorization_received') {
    return 'T2038 Received, Need First Contact';
  }
  return '';
};
const toDraftKaiserMember = (docId: string, app: Record<string, unknown>) => {
  const memberFirstName = String(app?.memberFirstName || app?.Member_First_Name || '').trim();
  const memberLastName = String(app?.memberLastName || app?.Member_Last_Name || '').trim();
  const hasMemberName = Boolean(memberFirstName || memberLastName);
  if (!hasMemberName) return null;

  const clientId2 = String(app?.clientId2 || app?.client_ID2 || app?.caspioClientId2 || '').trim();
  const syntheticClientId2 = clientId2 || `draft-${docId}`;
  // Only explicit assignment counts — do not attribute to whoever created/submitted the draft
  // (that put closed intakes like Catherine Tan under Lisselotte Ventura).
  const staffAssigned = String(app?.assignedStaffName || app?.Kaiser_User_Assignment || '').trim();
  const memberCounty = resolveMemberCounty(
    app as Record<string, unknown>,
    app?.memberCounty || app?.memberCustomaryCounty || app?.currentCounty || app?.Member_County || ''
  );
  const memberPhone = String(app?.memberPhone || app?.contactPhone || app?.bestContactPhone || '').trim();
  const memberEmail = String(app?.contactEmail || app?.bestContactEmail || app?.referrerEmail || '').trim();
  const kaiserStatus = deriveDraftKaiserStatus(app);
  const calaimStatus = toCanonicalCalaimStatus(app?.caspioCalAIMStatus ?? app?.CalAIM_Status ?? 'Authorized');
  const lastUpdatedIso =
    toIsoString(app?.lastUpdated) ||
    toIsoString(app?.updatedAt) ||
    toIsoString(app?.createdAt) ||
    new Date().toISOString();
  const createdAtIso = toIsoString(app?.createdAt) || lastUpdatedIso;

  return {
    ISP_Current_Location: '',
    ISP_Contact_Phone: '',
    ISP_Contact_Email: '',
    ISP_Contact_Confirm_Field: '',
    id: `draft-${docId}`,
    Client_ID2: syntheticClientId2,
    client_ID2: syntheticClientId2,
    memberName: `${memberLastName || 'Unknown'}, ${memberFirstName || 'Member'}`,
    memberFirstName: memberFirstName || 'Unknown',
    memberLastName: memberLastName || 'Member',
    Senior_Last_First_ID: `${memberLastName || 'Unknown'}, ${memberFirstName || 'Member'}`,
    memberCounty,
    memberMrn: String(app?.MCP_CIN || app?.memberMrn || app?.Member_MRN || '').trim(),
    Birth_Date: resolveBirthDate(app as Record<string, unknown>),
    birthDate: resolveBirthDate(app as Record<string, unknown>),
    memberPhone,
    memberEmail,
    CalAIM_MCO: 'Kaiser',
    CalAIM_Status: calaimStatus,
    ILS_Connected: '',
    Kaiser_Status: kaiserStatus,
    Kaiser_ID_Status: '',
    SW_ID: '',
    Kaiser_User_Assignment: staffAssigned,
    ALFT_Assigned: '',
    Kaiser_Next_Step_Date: String(app?.nextStepDate || app?.Kaiser_Next_Step_Date || '').trim(),
    Vetting_Sent: String(app?.Vetting_Sent || app?.vettingSentDate || '').trim(),
    T2038_Auth_Email_Kaiser: '',
    Social_Worker_Assigned: '',
    Change_of_Condition: '',
    Staff_Assigned: staffAssigned,
    RCFE_Name: '',
    RCFE_Admin_Name: '',
    RCFE_Admin_Email: '',
    CalAIM_RCFE_Owner_Email: '',
    RCFE_Address: '',
    RCFE_City: '',
    RCFE_State: '',
    RCFE_Zip: '',
    pathway: String(app?.pathway || 'Kaiser Draft Intake').trim() || 'Kaiser Draft Intake',
    Next_Step_Due_Date: String(app?.nextStepDate || app?.Next_Step_Due_Date || '').trim(),
    workflow_step: String(app?.workflowStep || '').trim(),
    workflow_notes: String(app?.workflowNotes || '').trim(),
    last_updated: lastUpdatedIso,
    created_at: createdAtIso,
    Authorization_End_Date_T2038: String(app?.Authorization_End_T2038 || app?.Authorization_End_Date_T2038 || '').trim(),
    Next_Auth_Start_T2038: String(app?.Next_Auth_Start_T2038 || '').trim(),
    Next_Auth_End_T2038: String(app?.Next_Auth_End_T2038 || '').trim(),
    Need_More_Contact_Info_ILS: '',
    Hold_For_Social_Worker: '',
    source: 'application-draft',
    applicationId: docId,
    caspioSent: Boolean(app?.caspioSent),
  };
};
const appendDraftKaiserMembers = async (adminDb: any, baseMembers: any[]) => {
  try {
    const [kaiserIntakeSnap, kaiserHealthPlanSnap, authModeSnap] = await Promise.all([
      adminDb.collection('applications').where('kaiserAuthReceivedViaIls', '==', true).limit(3000).get(),
      adminDb.collection('applications').where('healthPlan', '==', 'Kaiser').limit(3000).get(),
      adminDb.collection('applications').where('kaiserAuthorizationMode', '==', 'authorization_received').limit(3000).get(),
    ]);

    const draftsById = new Map<string, Record<string, unknown>>();
    [kaiserIntakeSnap, kaiserHealthPlanSnap, authModeSnap].forEach((snap) => {
      snap.docs.forEach((doc: any) => {
        draftsById.set(doc.id, doc.data() as Record<string, unknown>);
      });
    });

    const existingClientIds = new Set(
      baseMembers.map((m) => String(m?.Client_ID2 || m?.client_ID2 || '').trim().toLowerCase()).filter(Boolean)
    );
    const existingMrns = new Set(
      baseMembers
        .map((m) => String(m?.memberMrn || m?.MCP_CIN || m?.MRN || '').replace(/\D/g, ''))
        .filter((mrn) => mrn.length >= 6)
    );
    const draftMembers: any[] = [];
    draftsById.forEach((app, appId) => {
      if (!isKaiserDraftApplication(app)) return;
      if (Boolean(app?.caspioSent)) return;
      const statusText = normalizeText(app?.status || '');
      const kaiserStatusText = normalizeText(app?.kaiserStatus || app?.Kaiser_Status || '');
      // Closed / abandoned intakes must not appear on staff workload cards.
      if (
        isClosedOrInactiveKaiserStatus(statusText) ||
        isClosedOrInactiveKaiserStatus(kaiserStatusText) ||
        statusText.includes('closed') ||
        statusText === 'cancelled' ||
        statusText === 'canceled' ||
        statusText === 'archived'
      ) {
        return;
      }
      const isDraftLike =
        statusText === 'draft' ||
        statusText === 'authorization received (doc collection)' ||
        !statusText;
      if (!isDraftLike) return;
      const candidate = toDraftKaiserMember(appId, app);
      if (!candidate) return;
      if (isClosedOrInactiveKaiserStatus(candidate.Kaiser_Status)) return;
      const candidateClientId = String(candidate?.Client_ID2 || '').trim().toLowerCase();
      if (candidateClientId && existingClientIds.has(candidateClientId)) return;
      // Already in Caspio under another Client_ID2 — drop the unpushed draft ghost.
      const candidateMrn = String(candidate?.memberMrn || '').replace(/\D/g, '');
      if (candidateMrn.length >= 6 && existingMrns.has(candidateMrn)) return;
      draftMembers.push(candidate);
    });

    if (!draftMembers.length) return baseMembers;
    return [...baseMembers, ...draftMembers];
  } catch (error) {
    console.warn('Failed to append Kaiser draft applications to tracker response:', error);
    return baseMembers;
  }
};

export async function GET(request: NextRequest) {
  const apiAuth = isInternalServiceRequest(request)
    ? ({ ok: true } as const)
    : await requireAdminApiAuth(request, { requireTwoFactor: false, allowIlsPackagePortal: true });
  if (!apiAuth.ok) {
    return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
  }
  try {
    const requestedClientId2 = String(request.nextUrl.searchParams.get('clientId2') || '').trim();
    const preferCaspio = request.nextUrl.searchParams.get('refresh') === '1' || request.nextUrl.searchParams.get('source') === 'caspio';
    const requestedNameQuery = String(
      request.nextUrl.searchParams.get('q') || request.nextUrl.searchParams.get('lastName') || ''
    ).trim();
    const isTargetedCaspioLookup = Boolean(requestedClientId2 || requestedNameQuery);

    // Default: read from Firestore cache so Kaiser tracker doesn't hammer Caspio.
    if (!preferCaspio) {
      const adminModule = await import('@/firebase-admin');
      const adminDb = adminModule.adminDb;
      const snapshot = await adminDb
        .collection('caspio_members_cache')
        .where('CalAIM_MCO', '==', 'Kaiser')
        .limit(5000)
        .get();
      const cached = snapshot.docs.map((doc) => doc.data());

      if (cached.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'Kaiser members cache is empty. Click "Sync from Caspio" to load data.',
            members: [],
            count: 0,
            timestamp: new Date().toISOString(),
          },
          { status: 409 }
        );
      }

      const transformedMembers = cached.map((member: any) => ({
        caspioRaw: member,
        ...pickCoverSheetFields(member),
        // Prefer ISP-specific fields for ALFT location/contact context.
        // Current Location only — do not fall back to MCP Member_Address / Normal Housing.
        Name_Where_Residing: pickFirstPopulated(member, ['Name_Where_Residing', 'NameWhereResiding']),
        Current_Address: pickFirstPopulated(member, ['Current_Address', 'Current_Street']),
        Current_City: pickFirstPopulated(member, ['Current_City']),
        Current_State: pickFirstPopulated(member, ['Current_State']),
        Current_Zip: pickFirstPopulated(member, ['Current_Zip']),
        ISP_Current_Location: pickFirstPopulated(member, ['ISP_Current_Location']),
        ISP_Current_Address: pickFirstPopulated(member, ['ISP_Current_Address']),
        ISP_Current_City: pickFirstPopulated(member, ['ISP_Current_City']),
        ISP_Current_State: pickFirstPopulated(member, ['ISP_Current_State']),
        ISP_Current_Zip: pickFirstPopulated(member, ['ISP_Current_Zip']),
        ISP_Location_Type: pickFirstPopulated(member, ['ISP_Location_Type']),
        ISP_Contact_Location: pickFirstPopulated(member, ['ISP_Contact_Location']),
        ISP_Contact_First: pickFirstPopulated(member, ['ISP_Contact_First', 'Contact_First']),
        ISP_Contact_Last: pickFirstPopulated(member, ['ISP_Contact_Last', 'Contact_Last']),
        ISP_Contact_Address: pickFirstPopulated(member, ['ISP_Contact_Address']),
        ISP_Contact_City: pickFirstPopulated(member, ['ISP_Contact_City']),
        ISP_Contact_State: pickFirstPopulated(member, ['ISP_Contact_State']),
        ISP_Contact_Zip: pickFirstPopulated(member, ['ISP_Contact_Zip']),
        ISP_Contact_Name: pickFirstPopulated(member, ['ISP_Contact_Name', 'Contact_Name', 'RCFE_Admin_Name']),
        ISP_Contact_Phone: pickFirstPopulated(member, ['ISP_Contact_Phone', 'Member_Phone']),
        ISP_Contact_Email: pickFirstPopulated(member, ['ISP_Contact_Email', 'Member_Email']),
        ISP_Contact_Confirm_Field: pickFirstPopulated(member, [
          'ISP_Contact_Confirm_Field',
          'ISP_Contact_Confirm_Date',
          'ISP_Contact_Confirm',
          'ISP_Confirm_Date',
        ]),
        id: member.Client_ID2 || member.client_ID2 || `member-${Math.random().toString(36).substring(7)}`,
        Client_ID2: member.Client_ID2 || member.client_ID2,
        client_ID2: member.Client_ID2 || member.client_ID2,
        memberName:
          member.Senior_Last_First_ID ||
          member.Senior_Last_First ||
          member.Senior_Last_First_Id ||
          member.Senior_Last_First_ID ||
          member.memberName ||
          `${member.Senior_Last || 'Unknown'}, ${member.Senior_First || 'Member'}`,
        memberFirstName: member.Senior_First || member.memberFirstName || 'Unknown',
        memberLastName: member.Senior_Last || member.memberLastName || 'Member',
        Senior_Last_First_ID:
          member.Senior_Last_First_ID ||
          member.Senior_Last_First ||
          member.Senior_Last_First_Id ||
          `${member.Senior_Last || 'Unknown'}, ${member.Senior_First || 'Member'}`,
        memberCounty: resolveMemberCounty(member, member.Member_County || member.memberCounty),
        Member_MRN: member.Member_MRN || member.MRN || member.Medical_Record_Number || '',
        MCP_CIN: member.MCP_CIN || member.MediCal_Number || member.Medical_Number || '',
        memberMediCalNum:
          member.MCP_CIN ||
          member.MediCal_Number ||
          member.Medical_Number ||
          member.memberMediCalNum ||
          '',
        // Prefer MCP_CIN for Kaiser ALFT display; ILS MIF matching also reads Member_MRN / MCP_CIN above.
        memberMrn: member.MCP_CIN || member.Member_MRN || member.memberMrn || member.MediCal_Number || '',
        Birth_Date: resolveBirthDate(member),
        birthDate: resolveBirthDate(member),
        memberPhone: pickFirstPopulated(member, [
          'Best_Contact_Phone',
          'Best_Phone',
          'Senior_Phone',
          'SeniorPhone',
          'Senior_Phone_Number',
          'Cell_Phone',
          'CellPhone',
          'Phone',
          'Best_Contact_Number',
          'Member_Phone',
          'Phone_Number',
          'MemberPhone',
          'memberPhone',
          'Primary_Phone_Number',
          'Home_Phone_Number',
          'Primary_Phone',
          'Home_Phone',
          'ISP_Contact_Phone',
          'Authorized_Party_Phone',
          'Contact_Phone',
          'Emergency_Contact_Phone',
        ]),
        Best_Contact_Phone: pickFirstPopulated(member, [
          'Best_Contact_Phone',
          'Best_Contact_Number',
          'Best_Phone',
          'Senior_Phone',
          'Cell_Phone',
          'Member_Phone',
          'Phone',
          'ISP_Contact_Phone',
          'Authorized_Party_Phone',
          'Primary_Phone_Number',
          'Home_Phone_Number',
        ]),
        memberAddress:
          buildNormalHousingAddress(member) ||
          pickFirstPopulated(member, [
            'Member_Address',
            'Address',
            'Street_Address',
            'Home_Address',
            'ISP_Current_Address',
          ]),
        Normal_Housing_Street: pickFirstPopulated(member, ['Normal_Housing_Street', 'Normal_Housing_Address']),
        Normal_Housing_City: pickFirstPopulated(member, ['Normal_Housing_City']),
        Normal_Housing_State: pickFirstPopulated(member, ['Normal_Housing_State']),
        Normal_Housing_Zip: pickFirstPopulated(member, ['Normal_Housing_Zip']),
        memberSex: pickFirstPopulated(member, ['memberSex', 'Sex', 'Gender', 'Member_Gender', 'Senior_Gender']),
        memberPrimaryLanguage: pickFirstPopulated(member, [
          'memberPrimaryLanguage',
          'Primary_Language',
          'Member_Language',
          'memberLanguage',
          'Language',
        ]),
        ispCurrentAddressStreet: pickFirstPopulated(member, ['ISP_Current_Address', 'ISP_Contact_Address']),
        ispCurrentAddressCity: pickFirstPopulated(member, ['ISP_Current_City', 'ISP_Contact_City']),
        ispCurrentAddressState: pickFirstPopulated(member, ['ISP_Current_State', 'ISP_Contact_State']),
        ispCurrentAddressZip: pickFirstPopulated(member, ['ISP_Current_Zip', 'ISP_Contact_Zip']),
        ispFacilityName: pickFirstPopulated(member, ['ISP_Current_Location', 'ISP_Contact_Location']),
        memberEmail: member.Senior_Email || member.Member_Email || member.memberEmail || '',
        CalAIM_MCO: member.CalAIM_MCO,
        CalAIM_Status: toCanonicalCalaimStatus(
          member.CalAIM_Status ??
            member.calaim_status ??
            member.CALAIM_STATUS ??
            member.CalAIMStatus ??
            ''
        ),
        ILS_Connected: member.ILS_Connected || '',
        Kaiser_Status: member.Kaiser_Status || member.Kaiser_ID_Status || '',
        Kaiser_ID_Status: member.Kaiser_ID_Status,
        ALW_Counties: pickFirstPopulated(member, [
          'ALW_Counties',
          'ALW_County',
          'Alw_County',
          'alw_county',
          'ALW_counties',
        ]),
        ALW_County: pickFirstPopulated(member, [
          'ALW_Counties',
          'ALW_County',
          'Alw_County',
          'alw_county',
          'ALW_counties',
        ]),
        In_ALW_County: pickFirstPopulated(member, ['In_ALW_County', 'In_ALW_county']),
        Room_and_Board_Amount: pickFirstPopulated(member, [
          'Room_and_Board_Amount',
          'Members_Financial_Responsibility',
          'Client_Financial_Responsibility',
          'Financial_Responsibility',
          'Expected_Room_Board_Payment',
        ]),
        SW_ID: member.SW_ID,
        Kaiser_User_Assignment: member.Kaiser_User_Assignment,
        ALFT_Assigned: member.ALFT_Assigned || '',
        Kaiser_Next_Step_Date: member.Kaiser_Next_Step_Date,
        Vetting_Sent: member.Vetting_Sent || member.Vetting_Sent_Date || '',
        T2038_Auth_Email_Kaiser: member.T2038_Auth_Email_Kaiser || '',
        Social_Worker_Assigned: member.Social_Worker_Assigned || '',
        Change_of_Condition: pickFirstPopulated(member, ['Change_of_Condition']),
        Authorized_Party_First: pickFirstPopulated(member, ['Authorized_Party_First']),
        Authorized_Party_Last: pickFirstPopulated(member, ['Authorized_Party_Last']),
        Authorized_Party_Phone: pickFirstPopulated(member, ['Authorized_Party_Phone']),
        Authorized_Party_Email: pickFirstPopulated(member, ['Authorized_Party_Email']),
        Authorized_Party_Relationship: pickFirstPopulated(member, ['Authorized_Party_Relationship']),
        Staff_Assigned: member.Kaiser_User_Assignment || member.Staff_Assigned || '',
        RCFE_Name: member.RCFE_Name || '',
        RCFE_Admin_Name: member.RCFE_Admin_Name || member.RCFE_Administrator || member.RCFE_Admin || '',
        RCFE_Admin_Email: member.RCFE_Admin_Email || member.RCFE_Administrator_Email || member.RCFE_AdminEmail || '',
        CalAIM_RCFE_Owner_Email:
          member.CalAIM_RCFE_Owner_Email || member.RCFE_Owner_Email || member.CalAIM_RCFE_OwnerEmail || '',
        RCFE_Address: member.RCFE_Address || member.RCFE_Street || member.RCFE_Street_Address || '',
        RCFE_City: member.RCFE_City || '',
        RCFE_State: member.RCFE_State || '',
        RCFE_Zip: member.RCFE_Zip || '',
        pathway: member.Pathway || member.CalAIM_Pathway || 'Kaiser',
        Next_Step_Due_Date: member.Next_Step_Due_Date || member.next_steps_date || '',
        workflow_step: member.workflow_step || '',
        workflow_notes: member.workflow_notes || '',
        last_updated: member.Date_Modified || member.last_updated || new Date().toISOString(),
        created_at: member.Date_Created || member.created_at || new Date().toISOString(),
        Kaiser_T2038_Requested: member.Kaiser_T2038_Requested || member.Kaiser_T2038_Requested_Date || member.Kaiser_T038_Requested || '',
        Kaiser_T2038_Requested_Date: member.Kaiser_T2038_Requested_Date || member.Kaiser_T2038_Requested || member.Kaiser_T038_Requested || '',
        Kaiser_T2038_Received_Date: member.Kaiser_T2038_Received_Date || member.Kaiser_T038_Received || member.Kaiser_T2038_Received || '',
        Kaiser_Tier_Level_Requested: member.Kaiser_Tier_Level_Requested || member.Kaiser_Tier_Level_Requested_Date || member.Tier_Level_Request_Date || member.Tier_Level_Requested_Date || member.Tier_Request_Date || '',
        Kaiser_Tier_Level_Requested_Date:
          member.Kaiser_Tier_Level_Requested ||
          member.Kaiser_Tier_Level_Requested_Date ||
          member.Tier_Level_Request_Date ||
          member.Tier_Level_Requested_Date ||
          member.Tier_Request_Date ||
          '',
        Kaiser_Tier_Level_Received_Date:
          member.Kaiser_Tier_Level_Received_Date ||
          member.Kaiser_Tier_Level_Received ||
          member.Tier_Level_Received_Date ||
          member.Tier_Received_Date ||
          '',
        ILS_RCFE_Sent_For_Contract_Date: member.ILS_RCFE_Sent_For_Contract_Date || member.ILS_RCFE_Sent_For_Contract || '',
        ILS_RCFE_Received_Contract_Date: member.ILS_RCFE_Received_Contract_Date || member.ILS_RCFE_Received_Contract || '',
        Authorization_Start_Date_H2022: member.Authorization_Start_Date_H2022 || '',
        Authorization_End_Date_H2022: member.Authorization_End_Date_H2022 || '',
        Auth_Ext_Request_Date_H2022: member.Auth_Ext_Request_Date_H2022 || '',
        Authorization_End_Date_T2038: member.Authorization_End_Date_T2038 || member.Authorization_End_T2038 || '',
        Next_Auth_Start_T2038: member.Next_Auth_Start_T2038 || '',
        Next_Auth_End_T2038: member.Next_Auth_End_T2038 || '',
        Need_More_Contact_Info_ILS: member.Need_More_Contact_Info_ILS || '',
        Kaiser_H2022_Requested: member.Kaiser_H2022_Requested || '',
        Kaiser_H2022_Received: member.Kaiser_H2022_Received || '',
        Hold_For_Social_Worker: member.Hold_For_Social_Worker || member.Hold_For_Social_Worker_Visit || '',
      }));

      const mergedMembers = await appendDraftKaiserMembers(adminDb, transformedMembers);
      const filteredMembers = requestedClientId2
        ? mergedMembers.filter(
            (member: any) =>
              String(member?.Client_ID2 || member?.client_ID2 || '').trim().toLowerCase() ===
              requestedClientId2.toLowerCase()
          )
        : mergedMembers;

      const responseBody = {
        success: true,
        members: filteredMembers,
        count: filteredMembers.length,
        timestamp: new Date().toISOString(),
        source: 'firestore-cache',
      };

      return NextResponse.json(responseBody, {
        headers: { 'Cache-Control': 'no-store', 'X-Data-Source': 'firestore-cache' },
      });
    }

    const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
    const now = Date.now();
    // Never reuse the full-list in-memory cache for a single Client_ID2 / name pull — that must be a
    // fresh Caspio query. Also skip stale full-list hits when refresh=1.
    const cache: CacheValue | undefined = g[CACHE_KEY];
    const allowInMemoryListCache = !forceRefresh && !isTargetedCaspioLookup;
    if (allowInMemoryListCache && cache?.value && cache.expiresAt > now) {
      return NextResponse.json(
        { ...cache.value, source: cache.value?.source || 'caspio-live-memory' },
        {
          headers: { 'Cache-Control': 'no-store', 'X-Server-Cache': 'HIT', 'X-Data-Source': 'caspio-live-memory' },
        }
      );
    }
    if (allowInMemoryListCache && cache?.inFlight) {
      const value = await cache.inFlight;
      return NextResponse.json(
        { ...value, source: value?.source || 'caspio-live-memory' },
        {
          headers: { 'Cache-Control': 'no-store', 'X-Server-Cache': 'HIT-INFLIGHT', 'X-Data-Source': 'caspio-live-memory' },
        }
      );
    }

    const compute = async () => {
      console.log('🔍 Fetching Kaiser members from Caspio...');

      const credentials = getCaspioCredentialsFromEnv();

    console.log('🔧 Environment check:', {
      hasBaseUrl: true,
      hasClientId: true,
      hasClientSecret: true,
      baseUrl: credentials.baseUrl ? `${credentials.baseUrl.substring(0, 20)}...` : 'undefined'
    });

      // Get OAuth token
      console.log('🔐 Getting Caspio OAuth token...');
      const accessToken = await getCaspioToken(credentials);

    // Fetch Kaiser members from CalAIM_tbl_Members where CalAIM_MCO = 'Kaiser'
    // using explicit pageSize/pageNumber pagination so we do not truncate at 500.
    console.log('📊 Fetching Kaiser members with robust pagination...');
    const restBaseUrl = credentials.baseUrl.replace(/\/$/, '').endsWith('/integrations/rest/v3')
      ? credentials.baseUrl.replace(/\/$/, '')
      : `${credentials.baseUrl.replace(/\/$/, '')}/integrations/rest/v3`;
    const pageSize = isTargetedCaspioLookup ? 25 : 250;
    const maxPages = isTargetedCaspioLookup ? 4 : 80;
    const allMembers: any[] = [];
    const seen = new Set<string>();
    const safeClientId2 = requestedClientId2.replace(/'/g, "''");
    const clientIdLooksNumeric = /^\d+$/.test(safeClientId2);
    const escapeCaspioLiteral = (value: string) => value.replace(/'/g, "''");
    const resolveNameLookupToken = (raw: string) => {
      const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
      if (!cleaned) return '';
      if (cleaned.includes(',')) {
        return cleaned.split(',')[0].trim();
      }
      const parts = cleaned.split(' ').filter(Boolean);
      if (parts.length >= 2) return parts[parts.length - 1];
      return cleaned;
    };
    const nameLookupToken = resolveNameLookupToken(requestedNameQuery);
    const safeNameToken = escapeCaspioLiteral(nameLookupToken);
    // Prefer exact Client_ID2 match. Try numeric (unquoted) first when the id is digits-only,
    // because Caspio may store Client_ID2 as Number.
    // Name lookups use Senior_Last / Senior_Last_First_ID starts-with.
    const whereCandidates = requestedClientId2
      ? clientIdLooksNumeric
        ? [
            `CalAIM_MCO='Kaiser' AND Client_ID2=${safeClientId2}`,
            `CalAIM_MCO='Kaiser' AND Client_ID2='${safeClientId2}'`,
          ]
        : [`CalAIM_MCO='Kaiser' AND Client_ID2='${safeClientId2}'`]
      : safeNameToken
        ? [
            `CalAIM_MCO='Kaiser' AND Senior_Last LIKE '${safeNameToken}%'`,
            `CalAIM_MCO='Kaiser' AND Senior_Last_First_ID LIKE '${safeNameToken}%'`,
          ]
        : ["CalAIM_MCO='Kaiser'"];

    for (const whereClause of whereCandidates) {
      allMembers.length = 0;
      seen.clear();
      for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
        const queryUrl = `${restBaseUrl}/tables/CalAIM_tbl_Members/records?q.where=${encodeURIComponent(
          whereClause
        )}&q.pageSize=${pageSize}&q.pageNumber=${pageNumber}`;

        const membersResponse = await fetch(queryUrl, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        });

        if (!membersResponse.ok) {
          if (pageNumber === 1) {
            // Try next where candidate when filtering a single Client_ID2 / name.
            if (isTargetedCaspioLookup && whereCandidates.length > 1) break;
            throw new Error(`Failed to fetch Kaiser members from Caspio (HTTP ${membersResponse.status})`);
          }
          break;
        }

        const pageData = await membersResponse.json();
        const rows = Array.isArray(pageData?.Result) ? pageData.Result : [];
        if (rows.length === 0) break;

        for (const row of rows) {
          const key = String(row?.Client_ID2 || row?.client_ID2 || row?.id || row?.ID || '').trim();
          if (key) {
            if (seen.has(key)) continue;
            seen.add(key);
          }
          allMembers.push(row);
        }

        console.log(`📄 Page ${pageNumber}: ${rows.length} rows (running unique total ${allMembers.length})`);
        if (rows.length < pageSize) break;
      }
      if (allMembers.length > 0 || !isTargetedCaspioLookup) break;
    }

    if (allMembers.length === 0) {
      if (isTargetedCaspioLookup) {
        return {
          success: true,
          members: [],
          count: 0,
          timestamp: new Date().toISOString(),
          source: 'caspio-live',
          clientId2: requestedClientId2 || undefined,
          q: requestedNameQuery || undefined,
        };
      }
      throw new Error('No Kaiser members returned from Caspio');
    }

    console.log(`✅ FINAL RESULT: Fetched ${allMembers.length} total Kaiser members`);
    
    // Create a combined response object
    const membersData: {
      Result: any[];
      TotalRecords: number;
      PaginationInfo: { totalPages: number; recordsPerPage: number; totalRecords: number };
      PageInfo?: unknown;
    } = {
      Result: allMembers,
      TotalRecords: allMembers.length,
      PaginationInfo: {
        totalPages: 1,
        recordsPerPage: allMembers.length,
        totalRecords: allMembers.length
      }
    };
    console.log(`✅ Successfully fetched ${membersData.Result?.length || 0} Kaiser members via pagination`);
    
    // COMPREHENSIVE API RESPONSE DEBUG
    console.log('🔍 FULL API RESPONSE STRUCTURE:');
    console.log('  - hasResult:', !!membersData.Result);
    console.log('  - resultLength:', membersData.Result?.length || 0);
    console.log('  - hasPageInfo:', !!membersData.PageInfo);
    console.log('  - responseKeys:', Object.keys(membersData));
    if (membersData.Result?.[0]) {
      console.log('  - firstRecordKeys:', Object.keys(membersData.Result[0]));
    }
    
    // Check if we might be hitting the API limit
    if (membersData.Result && membersData.Result.length >= 9000) {
      console.log('⚠️  WARNING: Fetched 9000+ records - might be hitting API limit!');
    }
    
    // Check for pagination
    if (membersData.PageInfo) {
      console.log('📄 PAGINATION DETECTED:', membersData.PageInfo);
    }
    
    // Count total records vs limit requested
    console.log('📊 API LIMITS CHECK:');
    console.log('  - requested: 10000');
    console.log('  - received:', membersData.Result?.length || 0);
    console.log('  - percentage:', ((membersData.Result?.length || 0) / 10000 * 100).toFixed(1) + '%');

    // Log the first member to see available fields
    if (membersData.Result && membersData.Result.length > 0) {
      console.log('📋 Sample member fields:', Object.keys(membersData.Result[0]));
      console.log('📋 Name fields check:', {
        Senior_First: membersData.Result[0].Senior_First,
        Senior_Last: membersData.Result[0].Senior_Last,
        memberFirstName: membersData.Result[0].memberFirstName,
        memberLastName: membersData.Result[0].memberLastName,
        FirstName: membersData.Result[0].FirstName,
        LastName: membersData.Result[0].LastName
      });
      
      // Log date fields specifically for ILS Report debugging
      console.log('📅 Date fields check:', {
        Kaiser_T2038_Requested_Date: membersData.Result[0].Kaiser_T2038_Requested_Date,
        Kaiser_T2038_Received_Date: membersData.Result[0].Kaiser_T2038_Received_Date,
        Kaiser_Tier_Level_Requested_Date: membersData.Result[0].Kaiser_Tier_Level_Requested_Date,
        Kaiser_Tier_Level_Received_Date: membersData.Result[0].Kaiser_Tier_Level_Received_Date,
        ILS_RCFE_Sent_For_Contract_Date: membersData.Result[0].ILS_RCFE_Sent_For_Contract_Date,
        ILS_RCFE_Received_Contract_Date: membersData.Result[0].ILS_RCFE_Received_Contract_Date,
        // Also check for alternative field names
        Kaiser_T038_Requested: membersData.Result[0].Kaiser_T038_Requested,
        Kaiser_T038_Received: membersData.Result[0].Kaiser_T038_Received,
        Kaiser_Tier_Level_Requested: membersData.Result[0].Kaiser_Tier_Level_Requested,
        Kaiser_Tier_Level_Received: membersData.Result[0].Kaiser_Tier_Level_Received
      });
      
      // Debug social worker vs user/staff assignment fields
      console.log('🔍 SOCIAL WORKER vs USER/STAFF ASSIGNMENT DEBUG:', {
        Social_Worker_Assigned: membersData.Result[0].Social_Worker_Assigned, // Actual social workers
        Kaiser_User_Assignment: membersData.Result[0].Kaiser_User_Assignment, // Users/staff
        Hold_For_Social_Worker: membersData.Result[0].Hold_For_Social_Worker, // Hold status
        Kaiser_Next_Step_Date: membersData.Result[0].Kaiser_Next_Step_Date,
        note: 'Using Social_Worker_Assigned for social workers, Hold_For_Social_Worker for visit status'
      });
      
      // Show ALL field names to help identify the correct staff field
      console.log('🔍 ALL AVAILABLE FIELDS:', Object.keys(membersData.Result[0]).sort());
      
      // Debug ALL social worker assignments from raw API
      const allSocialWorkers = [...new Set(
        membersData.Result
          .filter((member: any) => member.Social_Worker_Assigned && member.Social_Worker_Assigned.trim() !== '')
          .map((member: any) => member.Social_Worker_Assigned)
      )];
      
      console.log('🔍 ALL SOCIAL WORKERS FROM RAW API:', allSocialWorkers);
      console.log('🔍 TOTAL UNIQUE SOCIAL WORKERS:', allSocialWorkers.length);
      
      console.log('🔍 SOCIAL WORKER MEMBER COUNTS FROM RAW API:');
      allSocialWorkers.forEach(sw => {
        const swMembers = membersData.Result.filter((member: any) => 
          member.Social_Worker_Assigned === sw
        );
        console.log(`  - ${sw}: ${swMembers.length} members`);
      });
      
      // Debug Billy specifically with multiple variations
      const billyVariations = ['billy', 'buckhalter', 'Billy', 'Buckhalter'];
      let totalBillyMembers = 0;
      
      billyVariations.forEach(variation => {
        const members = membersData.Result.filter((member: any) => 
          member.Social_Worker_Assigned && member.Social_Worker_Assigned.toLowerCase().includes(variation.toLowerCase())
        );
        if (members.length > 0) {
          console.log(`🔍 BILLY VARIATION "${variation}": ${members.length} members`);
          totalBillyMembers = Math.max(totalBillyMembers, members.length);
        }
      });
      
      console.log('🔍 BILLY TOTAL MEMBER COUNT FROM RAW API:', totalBillyMembers);
      
      // Show exact Billy assignments
      const billyMembers = membersData.Result.filter((member: any) => 
        member.Social_Worker_Assigned && member.Social_Worker_Assigned.toLowerCase().includes('billy')
      );
      
      console.log('🔍 BILLY EXACT ASSIGNMENTS:', billyMembers.slice(0, 10).map(m => ({
        name: m.Senior_Last_First_ID,
        sw: m.Social_Worker_Assigned,
        status: m.CalAIM_Status,
        clientId: m.Client_ID2
      })));
      
      // Check if there are members with similar names
      const possibleBillyNames = membersData.Result
        .filter((member: any) => member.Social_Worker_Assigned && 
          (member.Social_Worker_Assigned.includes('Buck') || 
           member.Social_Worker_Assigned.includes('Billy') ||
           member.Social_Worker_Assigned.includes('76')))
        .map((member: any) => member.Social_Worker_Assigned);
      
      const uniqueBillyNames = [...new Set(possibleBillyNames)];
      console.log('🔍 POSSIBLE BILLY NAME VARIATIONS:', uniqueBillyNames);
      
      // Debug the specific fields we're looking for
      console.log('🔍 FIELD MAPPING DEBUG - RAW CASPIO DATA:', {
        Senior_Last_First_ID: membersData.Result[0].Senior_Last_First_ID,
        Senior_First: membersData.Result[0].Senior_First,
        Senior_Last: membersData.Result[0].Senior_Last,
        RCFE_Name: membersData.Result[0].RCFE_Name,
        RCFE_Address: membersData.Result[0].RCFE_Address,
        RCFE_City: membersData.Result[0].RCFE_City,
        RCFE_Zip: membersData.Result[0].RCFE_Zip,
        CalAIM_Status: membersData.Result[0].CalAIM_Status,
        Social_Worker_Assigned: membersData.Result[0].Social_Worker_Assigned,
        Member_County: membersData.Result[0].Member_County,
        totalRecords: membersData.Result.length
      });
      
      // Show first member's complete raw data
      console.log('🔍 COMPLETE FIRST MEMBER RAW DATA:', membersData.Result[0]);
      
      console.log('📋 Sample member data:', membersData.Result[0]);
    }

    // Transform the data to match expected format
      const transformedMembers = (membersData.Result || []).map((member: any) => ({
      caspioRaw: member,
      ...pickCoverSheetFields(member),
      // Prefer ISP-specific fields for ALFT location/contact context.
      // Current Location only — do not fall back to MCP Member_Address / Normal Housing.
      Name_Where_Residing: pickFirstPopulated(member, ['Name_Where_Residing', 'NameWhereResiding']),
      Current_Address: pickFirstPopulated(member, ['Current_Address', 'Current_Street']),
      Current_City: pickFirstPopulated(member, ['Current_City']),
      Current_State: pickFirstPopulated(member, ['Current_State']),
      Current_Zip: pickFirstPopulated(member, ['Current_Zip']),
      ISP_Current_Location: pickFirstPopulated(member, ['ISP_Current_Location']),
      ISP_Current_Address: pickFirstPopulated(member, ['ISP_Current_Address']),
      ISP_Current_City: pickFirstPopulated(member, ['ISP_Current_City']),
      ISP_Current_State: pickFirstPopulated(member, ['ISP_Current_State']),
      ISP_Current_Zip: pickFirstPopulated(member, ['ISP_Current_Zip']),
      ISP_Location_Type: pickFirstPopulated(member, ['ISP_Location_Type']),
      ISP_Contact_Location: pickFirstPopulated(member, ['ISP_Contact_Location']),
      ISP_Contact_First: pickFirstPopulated(member, ['ISP_Contact_First', 'Contact_First']),
      ISP_Contact_Last: pickFirstPopulated(member, ['ISP_Contact_Last', 'Contact_Last']),
      ISP_Contact_Address: pickFirstPopulated(member, ['ISP_Contact_Address']),
      ISP_Contact_City: pickFirstPopulated(member, ['ISP_Contact_City']),
      ISP_Contact_State: pickFirstPopulated(member, ['ISP_Contact_State']),
      ISP_Contact_Zip: pickFirstPopulated(member, ['ISP_Contact_Zip']),
      ISP_Contact_Name: pickFirstPopulated(member, ['ISP_Contact_Name', 'Contact_Name', 'RCFE_Admin_Name']),
      ISP_Contact_Phone: pickFirstPopulated(member, ['ISP_Contact_Phone', 'Member_Phone']),
      ISP_Contact_Email: pickFirstPopulated(member, ['ISP_Contact_Email', 'Member_Email']),
      ISP_Contact_Confirm_Field: pickFirstPopulated(member, [
        'ISP_Contact_Confirm_Field',
        'ISP_Contact_Confirm_Date',
        'ISP_Contact_Confirm',
        'ISP_Confirm_Date',
      ]),
      id: String(member.Client_ID2 || member.client_ID2 || '').trim() || `member-${Math.random().toString(36).substring(7)}`,
      Client_ID2: String(member.Client_ID2 || member.client_ID2 || '').trim(),
      client_ID2: String(member.Client_ID2 || member.client_ID2 || '').trim(),
      // Use Senior_Last_First_ID as primary name field, fallback to constructed name
      memberName: member.Senior_Last_First_ID || `${member.Senior_Last || 'Unknown'}, ${member.Senior_First || 'Member'}`,
      memberFirstName: member.Senior_First || 'Unknown',
      memberLastName: member.Senior_Last || 'Member',
      Senior_Last_First_ID: member.Senior_Last_First_ID || `${member.Senior_Last || 'Unknown'}, ${member.Senior_First || 'Member'}`,
      memberCounty: resolveMemberCounty(member, member.Member_County || member.County),
      Member_MRN: member.Member_MRN || member.MRN || member.Medical_Record_Number || '',
      MCP_CIN: member.MCP_CIN || member.MediCal_Number || member.Medical_Number || '',
      memberMediCalNum:
        member.MCP_CIN ||
        member.MediCal_Number ||
        member.Medical_Number ||
        member.memberMediCalNum ||
        '',
      // Prefer MCP_CIN for Kaiser ALFT, fallback to legacy fields.
      memberMrn: member.MCP_CIN || member.Member_MRN || member.memberMrn || member.MediCal_Number || '',
      Birth_Date: resolveBirthDate(member),
      birthDate: resolveBirthDate(member),
      memberPhone: pickFirstPopulated(member, [
        'Best_Contact_Phone',
        'Best_Phone',
        'Senior_Phone',
        'SeniorPhone',
        'Senior_Phone_Number',
        'Cell_Phone',
        'CellPhone',
        'Phone',
        'Best_Contact_Number',
        'memberPhone',
        'Member_Phone',
        'Phone_Number',
        'MemberPhone',
        'Primary_Phone_Number',
        'Home_Phone_Number',
        'Primary_Phone',
        'Home_Phone',
        'ISP_Contact_Phone',
        'Authorized_Party_Phone',
        'Contact_Phone',
        'Emergency_Contact_Phone',
      ]),
      Best_Contact_Phone: pickFirstPopulated(member, [
        'Best_Contact_Phone',
        'Best_Contact_Number',
        'Best_Phone',
        'Senior_Phone',
        'Cell_Phone',
        'Member_Phone',
        'Phone',
        'ISP_Contact_Phone',
        'Authorized_Party_Phone',
        'Primary_Phone_Number',
        'Home_Phone_Number',
      ]),
      memberAddress:
        buildNormalHousingAddress(member) ||
        pickFirstPopulated(member, [
          'Member_Address',
          'Address',
          'Street_Address',
          'Home_Address',
          'ISP_Current_Address',
        ]),
      Normal_Housing_Street: pickFirstPopulated(member, ['Normal_Housing_Street', 'Normal_Housing_Address']),
      Normal_Housing_City: pickFirstPopulated(member, ['Normal_Housing_City']),
      Normal_Housing_State: pickFirstPopulated(member, ['Normal_Housing_State']),
      Normal_Housing_Zip: pickFirstPopulated(member, ['Normal_Housing_Zip']),
      memberSex: pickFirstPopulated(member, ['memberSex', 'Sex', 'Gender', 'Member_Gender', 'Senior_Gender']),
      memberPrimaryLanguage: pickFirstPopulated(member, [
        'memberPrimaryLanguage',
        'Primary_Language',
        'Member_Language',
        'memberLanguage',
        'Language',
      ]),
      ispCurrentAddressStreet: pickFirstPopulated(member, ['ISP_Current_Address', 'ISP_Contact_Address']),
      ispCurrentAddressCity: pickFirstPopulated(member, ['ISP_Current_City', 'ISP_Contact_City']),
      ispCurrentAddressState: pickFirstPopulated(member, ['ISP_Current_State', 'ISP_Contact_State']),
      ispCurrentAddressZip: pickFirstPopulated(member, ['ISP_Current_Zip', 'ISP_Contact_Zip']),
      ispFacilityName: pickFirstPopulated(member, ['ISP_Current_Location', 'ISP_Contact_Location']),
      memberEmail: member.Senior_Email || member.memberEmail || member.Member_Email || '',
      CalAIM_MCO: member.CalAIM_MCO,
      CalAIM_Status: toCanonicalCalaimStatus(
        member.CalAIM_Status ??
          member.calaim_status ??
          member.CALAIM_STATUS ??
          member.CalAIMStatus ??
          ''
      ),
      ILS_Connected: member.ILS_Connected || '',
      Kaiser_Status: member.Kaiser_Status || member.Kaiser_ID_Status || '',
      Kaiser_ID_Status: member.Kaiser_ID_Status,
      ALW_Counties: pickFirstPopulated(member, [
        'ALW_Counties',
        'ALW_County',
        'Alw_County',
        'alw_county',
        'ALW_counties',
      ]),
      ALW_County: pickFirstPopulated(member, [
        'ALW_Counties',
        'ALW_County',
        'Alw_County',
        'alw_county',
        'ALW_counties',
      ]),
      In_ALW_County: pickFirstPopulated(member, ['In_ALW_County', 'In_ALW_county']),
      Room_and_Board_Amount: pickFirstPopulated(member, [
        'Room_and_Board_Amount',
        'Members_Financial_Responsibility',
        'Client_Financial_Responsibility',
        'Financial_Responsibility',
        'Expected_Room_Board_Payment',
      ]),
      SW_ID: member.SW_ID,
      Kaiser_User_Assignment: member.Kaiser_User_Assignment,
      ALFT_Assigned: member.ALFT_Assigned || '',
      Kaiser_Next_Step_Date: member.Kaiser_Next_Step_Date,
      // Kaiser authorization-only email flag (used for summary categorization)
      T2038_Auth_Email_Kaiser: member.T2038_Auth_Email_Kaiser || '',
        // Use Social_Worker_Assigned field for actual social workers (Kaiser_User_Assignment contains users/staff)
        Social_Worker_Assigned: member.Social_Worker_Assigned || '',
      Change_of_Condition: pickFirstPopulated(member, ['Change_of_Condition']),
      Authorized_Party_First: pickFirstPopulated(member, ['Authorized_Party_First']),
      Authorized_Party_Last: pickFirstPopulated(member, ['Authorized_Party_Last']),
      Authorized_Party_Phone: pickFirstPopulated(member, ['Authorized_Party_Phone']),
      Authorized_Party_Email: pickFirstPopulated(member, ['Authorized_Party_Email']),
      Authorized_Party_Relationship: pickFirstPopulated(member, ['Authorized_Party_Relationship']),
      // Kaiser Tracker expects Staff_Assigned field (using Kaiser_User_Assignment for staff assignments)
      Staff_Assigned: member.Kaiser_User_Assignment || member.Staff_Assigned || '',
      RCFE_Name: member.RCFE_Name || '',
      RCFE_Admin_Name: member.RCFE_Admin_Name || member.RCFE_Administrator || member.RCFE_Admin || '',
      RCFE_Admin_Email: member.RCFE_Admin_Email || member.RCFE_Administrator_Email || member.RCFE_AdminEmail || '',
      CalAIM_RCFE_Owner_Email:
        member.CalAIM_RCFE_Owner_Email || member.RCFE_Owner_Email || member.CalAIM_RCFE_OwnerEmail || '',
      RCFE_Address: member.RCFE_Address || member.RCFE_Street || member.RCFE_Street_Address || '',
      RCFE_City: member.RCFE_City || '',
      RCFE_State: member.RCFE_State || '',
      RCFE_Zip: member.RCFE_Zip || '',
      pathway: member.Pathway || member.CalAIM_Pathway || 'Kaiser',
      Next_Step_Due_Date: member.Next_Step_Due_Date || member.next_steps_date || '',
      workflow_step: member.workflow_step || '',
      workflow_notes: member.workflow_notes || '',
      last_updated: member.Date_Modified || new Date().toISOString(),
      created_at: member.Date_Created || new Date().toISOString(),
      
      // ILS Report Date Fields - try multiple possible field names
      Kaiser_T2038_Requested: member.Kaiser_T2038_Requested || member.Kaiser_T2038_Requested_Date || member.Kaiser_T038_Requested || '',
      Kaiser_T2038_Requested_Date: member.Kaiser_T2038_Requested_Date || member.Kaiser_T2038_Requested || member.Kaiser_T038_Requested || '',
      Kaiser_T2038_Received_Date: member.Kaiser_T2038_Received_Date || member.Kaiser_T038_Received || member.Kaiser_T2038_Received || '',
      Kaiser_Tier_Level_Requested: member.Kaiser_Tier_Level_Requested || member.Kaiser_Tier_Level_Requested_Date || member.Tier_Level_Request_Date || member.Tier_Level_Requested_Date || member.Tier_Request_Date || '',
      Kaiser_Tier_Level_Requested_Date:
        member.Kaiser_Tier_Level_Requested ||
        member.Kaiser_Tier_Level_Requested_Date ||
        member.Tier_Level_Request_Date ||
        member.Tier_Level_Requested_Date ||
        member.Tier_Request_Date ||
        '',
      Kaiser_Tier_Level_Received_Date:
        member.Kaiser_Tier_Level_Received_Date ||
        member.Kaiser_Tier_Level_Received ||
        member.Tier_Level_Received_Date ||
        member.Tier_Received_Date ||
        '',
      ILS_RCFE_Sent_For_Contract_Date: member.ILS_RCFE_Sent_For_Contract_Date || member.ILS_RCFE_Sent_For_Contract || '',
      ILS_RCFE_Received_Contract_Date: member.ILS_RCFE_Received_Contract_Date || member.ILS_RCFE_Received_Contract || '',
      Authorization_Start_Date_H2022: member.Authorization_Start_Date_H2022 || '',
      Authorization_End_Date_H2022: member.Authorization_End_Date_H2022 || '',
      Auth_Ext_Request_Date_H2022: member.Auth_Ext_Request_Date_H2022 || '',
      Vetting_Sent: member.Vetting_Sent || member.Vetting_Sent_Date || '',
      Authorization_End_Date_T2038: member.Authorization_End_Date_T2038 || member.Authorization_End_T2038 || '',
      Next_Auth_Start_T2038: member.Next_Auth_Start_T2038 || '',
      Next_Auth_End_T2038: member.Next_Auth_End_T2038 || '',
      Need_More_Contact_Info_ILS: member.Need_More_Contact_Info_ILS || '',
      Kaiser_H2022_Requested: member.Kaiser_H2022_Requested || '',
      Kaiser_H2022_Received: member.Kaiser_H2022_Received || '',
      
      // Hold status for social worker visits
      Hold_For_Social_Worker: member.Hold_For_Social_Worker || '',
      
      // Add any other fields needed by the Kaiser tracker
      }));

      return {
        success: true,
        members: transformedMembers,
        count: transformedMembers.length,
        timestamp: new Date().toISOString(),
        source: 'caspio-live',
        clientId2: requestedClientId2 || undefined,
        q: requestedNameQuery || undefined,
      };
    };

    const inFlight = compute();
    // Only cache full Kaiser list responses — never overwrite with a Client_ID2 / name pull.
    if (!isTargetedCaspioLookup) {
      g[CACHE_KEY] = { expiresAt: 0, value: undefined, inFlight } as CacheValue;
    }
    const responseBody = await inFlight;

    // Persist a live single-member pull into Firestore so Cover Sheet required fields stay fresh
    // after "Refresh Selected from Caspio" (includes ISP_Assessment_Date and related columns).
    if (requestedClientId2 && Array.isArray(responseBody?.members) && responseBody.members.length > 0) {
      try {
        const adminModule = await import('@/firebase-admin');
        const adminDb = adminModule.adminDb;
        const admin = adminModule.default;
        // Fields that must mirror live Caspio even when empty — merge:true otherwise keeps stale values.
        const clearWhenEmpty = [
          'RCFE_Name',
          'RCFE_Address',
          'RCFE_Street',
          'RCFE_Street_Address',
          'RCFE_City',
          'RCFE_State',
          'RCFE_Zip',
          'Facility_Name',
          'Facility_Address',
          'ISP_Current_Location',
          'ISP_Current_Address',
          'ISP_Current_City',
          'ISP_Current_State',
          'ISP_Current_Zip',
          'ISP_Contact_Location',
          'ISP_Contact_Address',
          'ISP_Contact_City',
          'ISP_Contact_State',
          'ISP_Contact_Zip',
          'ISP_Location_Type',
          'Where_Living',
          'Describe_Member_Living_Situation',
          'Best_Contact_Phone',
          'Member_Phone',
          'Cell_Phone',
          'Did_Submit_ALW_Application',
          'ISP_Assessment_Date',
          'ISP_RN',
          'ISP_Social_Worker',
          'Room_and_Board_Amount',
          'Requested_Tier_Level',
          'At_ALW_Facility',
          'On_ALW_Waitlist',
          'ALW_Counties',
          'ALW_County',
          'In_ALW_County',
        ] as const;
        for (const member of responseBody.members as any[]) {
          const clientId2 = String(member?.Client_ID2 || member?.client_ID2 || '').trim();
          if (!clientId2) continue;
          const raw = (member?.caspioRaw && typeof member.caspioRaw === 'object' ? member.caspioRaw : {}) as Record<
            string,
            unknown
          >;
          const cover = pickCoverSheetFields({ ...raw, ...member });
          const payload: Record<string, unknown> = {
            ...raw,
            ...cover,
            Client_ID2: clientId2,
            client_ID2: clientId2,
            CalAIM_MCO: String(raw.CalAIM_MCO || member?.CalAIM_MCO || 'Kaiser'),
            _liveRefreshAt: admin.firestore.FieldValue.serverTimestamp(),
            _liveRefreshSource: 'kaiser-members-clientId2',
          };
          for (const field of clearWhenEmpty) {
            const fromRaw = raw[field];
            const fromCover = (cover as Record<string, unknown>)[field];
            const fromMember = member?.[field];
            const liveValue = [fromRaw, fromCover, fromMember]
              .map((v) => String(v ?? '').trim())
              .find(Boolean);
            payload[field] = liveValue || '';
          }
          await adminDb.collection('caspio_members_cache').doc(clientId2).set(payload, { merge: true });
        }
      } catch (cacheWriteError) {
        console.warn('Failed to upsert live Kaiser member into Firestore cache:', cacheWriteError);
      }
    }

    if (!isTargetedCaspioLookup) {
      g[CACHE_KEY] = { expiresAt: Date.now() + CACHE_TTL_MS, value: responseBody } as CacheValue;
    }

    return NextResponse.json(responseBody, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Server-Cache': 'MISS',
        'X-Data-Source': 'caspio-live',
      },
    });

  } catch (error) {
    console.error('❌ Error in Kaiser members API:', error);
    return NextResponse.json({ 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error occurred' 
    }, { status: 500 });
  }
}