import { stripMrnSeparators } from '@/lib/kaiser-region';

/**
 * Pure CS Summary -> Caspio field mapping used by /api/admin/caspio/push-cs-summary.
 * No network or Firestore access here so the mapping can be unit-tested.
 */

export const clean = (value: unknown) => String(value ?? '').trim();
export const esc = (value: unknown) => clean(value).replace(/'/g, "''");
export const looksLikeClientId2 = (fieldName: string) => /client[_\s-]*id2/i.test(clean(fieldName));
export const looksLikeHoldForSocialWorkerField = (fieldName: string) =>
  /hold[_\s-]*for[_\s-]*social[_\s-]*worker/i.test(clean(fieldName));
export const normalizeFieldName = (fieldName: unknown) =>
  clean(fieldName)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
export const hasValue = (value: unknown) => clean(value).length > 0;
export const normalizeKaiserStatusForPush = (status: string) => {
  const trimmed = clean(status);
  if (!trimmed) return '';
  // Guard common typo variant seen in saved statuses.
  return trimmed.replace(/\bT20238\b/gi, 'T2038');
};
export const looksLikeSexField = (fieldName: string) => {
  const normalized = normalizeFieldName(fieldName);
  return normalized === 'sex' || normalized === 'gender' || normalized === 'membersex' || normalized === 'membergender';
};
// Caspio Has_Legal_Representative / HasLegalRep only accepts Yes|No.
// CS Summary keeps broader values; coerce on push only.
export const toCaspioLegalRepChoice = (
  value: unknown,
  applicationData?: Record<string, any> | null
): 'Yes' | 'No' => {
  const normalized = normalizeFieldName(value);
  switch (normalized) {
    case 'sameasprimary':
    case 'sameassubmitter':
    case 'different':
    case 'capacityhaspoa':
    case 'yes':
      return 'Yes';
    case 'nocapacityhasrep':
    case 'requires': {
      // "Requires" on the form means member needs a legal rep; treat as Yes only if contact was provided.
      const hasRepContact =
        hasValue(applicationData?.repFirstName) ||
        hasValue(applicationData?.repLastName) ||
        hasValue(applicationData?.LegalRepFirstName) ||
        hasValue(applicationData?.LegalRepLastName);
      return hasRepContact ? 'Yes' : 'No';
    }
    case 'notapplicable':
    case 'nohasrep':
    case 'unknown':
    case 'no':
    default:
      return 'No';
  }
};
export const looksLikeHasLegalRepField = (fieldName: string) => {
  const normalized = normalizeFieldName(fieldName);
  return (
    normalized === 'haslegalrep' ||
    normalized === 'haslegalrepresentative' ||
    normalized === 'legalrep' ||
    normalized === 'legalrepresentative' ||
    normalized.includes('haslegalrep')
  );
};
export const looksLikeDiagnosticIcd1Field = (fieldName: string) => {
  const normalized = normalizeFieldName(fieldName);
  return (
    normalized === 'diagnosticcodeicd1' ||
    normalized === 'diagnosticicdcode1' ||
    normalized === 'diagnosticcode' ||
    normalized === 'diagnosticicd1' ||
    (normalized.includes('diagnostic') && normalized.includes('icd') && normalized.includes('1'))
  );
};
/** Map app/legacy values onto Caspio Diagnostic_Code_ICD_1 (default R69; never push "00"). */
export const toCaspioDiagnosticCodeIcd1 = (value: unknown): string => {
  const cleaned = clean(value);
  if (!cleaned || cleaned === '00' || cleaned === '0') return DEFAULT_DIAGNOSTIC_CODE;
  return cleaned;
};
export const looksLikeMemberCountyField = (fieldName: string) => {
  const normalized = normalizeFieldName(fieldName);
  return (
    normalized === 'membercounty' ||
    normalized === 'county' ||
    normalized === 'membercustomarycounty' ||
    normalized === 'customarycounty' ||
    normalized === 'currentcounty'
  );
};
export const toCaspioSexValue = (value: unknown): 'F' | 'M' | '' => {
  const raw = clean(value).toLowerCase();
  if (!raw) return '';
  if (raw === 'f' || raw === 'female' || raw === 'woman' || raw === 'girl') return 'F';
  if (raw === 'm' || raw === 'male' || raw === 'man' || raw === 'boy') return 'M';
  return '';
};
export const looksLikeMrnField = (fieldName: string) => {
  const normalized = normalizeFieldName(fieldName);
  return (
    normalized === 'mrn' ||
    normalized.includes('membermrn') ||
    normalized.includes('kaisermrn') ||
    normalized.includes('medicalrecordnumber')
  );
};
export const looksLikeMediCalField = (fieldName: string) => {
  const normalized = normalizeFieldName(fieldName);
  if (looksLikeMrnField(fieldName)) return false;
  return (
    normalized.includes('medicalnumber') ||
    normalized.includes('medicalnum') ||
    normalized.includes('medcalnumber') ||
    normalized.includes('medcalnum') ||
    normalized === 'medicalnumber' ||
    normalized.includes('medic') ||
    normalized.includes('mcpcin') ||
    normalized === 'cin' ||
    normalized.includes('cinnumber')
  );
};
export const looksLikeMedicalNumberField = (fieldName: string) => {
  return looksLikeMediCalField(fieldName) || looksLikeMrnField(fieldName);
};
export const looksLikePkField = (fieldName: string) => /^pk_id$/i.test(clean(fieldName));
export const looksLikeNumericId = (value: unknown) => /^-?\d+(?:\.\d+)?$/.test(clean(value));
export const buildEqualsClause = (fieldName: string, value: unknown) => {
  const normalizedValue = clean(value);
  if (!normalizedValue) return '';
  // Preserve leading-zero identifiers (e.g., CIN/MRN) as text; unquoted numeric
  // comparisons can drop the leading zero and miss existing Caspio rows.
  if (/^0\d+$/.test(normalizedValue)) {
    return `${fieldName}='${esc(normalizedValue)}'`;
  }
  return looksLikeNumericId(normalizedValue)
    ? `${fieldName}=${normalizedValue}`
    : `${fieldName}='${esc(normalizedValue)}'`;
};
export const parseDuplicateOrBlankField = (errorText: string) => {
  const raw = String(errorText || '');
  const lower = raw.toLowerCase();
  if (!lower.includes('duplicate or blank values are not allowed')) return '';
  const m = raw.match(/field\s+['"]([^'"]+)['"]/i);
  return clean(m?.[1] || '');
};
export const HOLD_FOR_SOCIAL_WORKER_FIELD = 'Hold_For_Social_Worker_Visit';
export const HOLD_FOR_SOCIAL_WORKER_VALUE = '🔴 Hold';
export const CALAIM_STATUS_FIELD = 'CalAIM_Status';
export const MEMBER_COUNTY_FIELD = 'Member_County';
export const SNF_DIVERSION_OR_TRANSITION_FIELD = 'SNF_Diversion_or_Transition';
export const ELIGIBILITY_SOURCE_FIELD = 'Eligibility_Source';
export const NORMAL_HOUSING_SITUATION_FIELD = 'Normal_Housing_Situation';
/** Caspio Kaiser members table field (Yes/No list / ICD text). */
export const DIAGNOSTIC_ICD_CODE_1_FIELD = 'Diagnostic_Code_ICD_1';
export const UNKNOWN_REQUIRED_VALUE = 'Unknown';
/** Kaiser default when app has no ICD (replaces legacy placeholder "00"). */
export const DEFAULT_DIAGNOSTIC_CODE = 'R69';
export const MONTHLY_INCOME_FIELD = 'Monthly_Income';
/** Caspio field for CS Summary "Current Location Name" (facility / SNF / ALF name). */
export const NAME_WHERE_RESIDING_FIELD = 'Name_Where_Residing';
export const MCO_AND_TIER_FIELD = 'MCO_and_Tier';
export const DEFAULT_KAISER_TIER_VALUE = 'Kaiser-0';
export const KAISER_STATUS_FIELD = 'Kaiser_Status';
export const REQUIRED_PRE_PUSH_KAISER_STATUSES = [
  'T2038 Received, Need First Contact',
  'T2038 Received, doc collection',
  'T2038, Not Requested, Doc Collection',
  'T2038 Requested',
  'Not interested',
] as const;
export const REQUIRED_PRE_PUSH_KAISER_STATUS_NORMALIZED = new Set(
  REQUIRED_PRE_PUSH_KAISER_STATUSES.map((status) => normalizeFieldName(status))
);
export const isRequiredPrePushKaiserStatus = (status: string) =>
  REQUIRED_PRE_PUSH_KAISER_STATUS_NORMALIZED.has(normalizeFieldName(status));
export const PRE_PUSH_KAISER_STATUS_HELP =
  'Select Kaiser Status before pushing to Caspio: "T2038 Received, Need First Contact", "T2038 Received, doc collection", "T2038, Not Requested, Doc Collection", "T2038 Requested", or "Not interested".';
export const PUSHABLE_INACTIVE_CALAIM = new Set([
  'closed',
  'denied',
  'member died',
  'non-active',
  'non active',
  'not interested',
]);
export const normalizePushableCalAimStatusForApi = (value: unknown) => {
  const raw = clean(value);
  if (!raw) return '';
  if (/^authorized$/i.test(raw)) return 'Authorized';
  if (/^pending$/i.test(raw)) return 'Pending';
  const key = raw.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (key === 'member died' || key === 'died' || key === 'deceased' || key.includes('member died')) {
    return 'Member Died';
  }
  if (key === 'closed' || key === 'case closed') return 'Closed';
  if (key === 'denied') return 'Denied';
  if (key === 'non active' || key === 'nonactive' || key === 'inactive') return 'Non-Active';
  if (key.includes('not interested') || key.includes('no longer interested')) return 'Not Interested';
  if (PUSHABLE_INACTIVE_CALAIM.has(key)) return raw;
  return '';
};
export const UNKNOWN_CONTACT_PLACEHOLDER = 'Unknown';
export const KAISER_STAFF_ASSIGNMENT_FIELD_CANDIDATES = [
  'Kaiser_User_Assignment',
  'Kaiser_User_Assigned',
  'Kaiser_Staff_Assignment',
  'Kaiser_Staff_Assigned',
  'Kaiser_Staff',
];
export const PRE_ASSESSMENT_NOTES_FIELD_CANDIDATES = [
  'Pre_Assessment_Care_Needs_Notes',
  'Pre_Assessment_Notes',
  'Care_Needs_Notes',
  'Care_Notes',
];
export const SNF_DIVERSION_REASON_FIELD_CANDIDATES = [
  'SNFDiversionReason',
  'SNF_Diversion_Reason',
  'SNF_Diversion_Notes',
  'Diversion_Reason',
];
export const LAST_ELIGIBILITY_CHECK_FIELD_CANDIDATES = [
  'Last_Eligibility_Check',
  'LastEligibilityCheck',
  'Eligibility_Check_Date',
  'Last_Eligibility_Date',
];
export const MEDICAL_NUMBER_FIELD_CANDIDATES = [
  'Medical_Number',
  'MedicalNumber',
  'MediCal_Number',
  'Medi_Cal_Number',
  'MediCalNumber',
  'Medi_Cal',
  'MediCal',
  'MC',
  'MCP_CIN',
  'CIN',
  'CIN_Number',
];
export const MEDI_CAL_APPLICATION_FIELD_CANDIDATES = [
  'confirmMemberMediCalNum',
  'memberMediCalNum',
  'memberMediCalNumber',
  'MediCal_Number',
  'Medi_Cal_Number',
  'Medi_Cal',
  'MediCal',
  'Medical_Number',
  'MCP_CIN',
  'cin',
  'CIN',
  'MC',
];
export const MEDI_CAL_CS_FIELD_ALIASES = new Set([
  'medicalnumber',
  'medicalnum',
  'medical',
  'medcalnumber',
  'medcalnum',
  'medic',
  'mcpcin',
  'cin',
  'cinnumber',
]);
export const extractMediCalNumberFromApplication = (applicationData: Record<string, any>) => {
  for (const key of MEDI_CAL_APPLICATION_FIELD_CANDIDATES) {
    const value = clean(applicationData?.[key]);
    if (value) return value;
  }
  for (const [key, rawValue] of Object.entries(applicationData || {})) {
    if (!looksLikeMedicalNumberField(key)) continue;
    const value = clean(rawValue);
    if (!value) continue;
    return value;
  }
  return '';
};
export const pickFirstNonEmpty = (source: Record<string, any>, candidates: string[]) => {
  for (const key of candidates) {
    const value = source?.[key];
    if (value !== undefined && value !== null && clean(value) !== '') {
      return value;
    }
  }
  return '';
};
export const toCaspioDate = (value: unknown) => {
  const raw = clean(value);
  if (!raw) return '';
  // Calendar dates (DOB etc.) must not shift a day when the host is not in UTC.
  const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return `${isoDate[2]}/${isoDate[3]}/${isoDate[1]}`;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    const mmddyyyy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (mmddyyyy) {
      const mm = String(mmddyyyy[1]).padStart(2, '0');
      const dd = String(mmddyyyy[2]).padStart(2, '0');
      const yyyy = mmddyyyy[3];
      return `${mm}/${dd}/${yyyy}`;
    }
    return '';
  }
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
};
export const MRN_APPLICATION_KEYS = [
  'memberMrn',
  'confirmMemberMrn',
  'medicalRecordNumber',
  'mrn',
  'Member_MRN',
  'Medical_Record_Number',
  'Medical_Record_Number_MRN',
];

export const canonicalizeApplicationData = (raw: Record<string, any>) => {
  const app = { ...(raw || {}) } as Record<string, any>;
  for (const key of MRN_APPLICATION_KEYS) {
    if (typeof app[key] === 'string') app[key] = stripMrnSeparators(app[key]);
  }
  const normalizedEntries = Object.entries(app).reduce((acc, [key, value]) => {
    const normalizedKey = normalizeFieldName(key);
    if (!normalizedKey) return acc;
    if (acc[normalizedKey] === undefined && clean(value) !== '') {
      acc[normalizedKey] = value;
    }
    return acc;
  }, {} as Record<string, any>);

  const setIfMissing = (targetKey: string, value: unknown) => {
    if (app[targetKey] !== undefined && app[targetKey] !== null && clean(app[targetKey]) !== '') return;
    if (value === undefined || value === null || clean(value) === '') return;
    app[targetKey] = value;
  };
  const fromNormalized = (normalizedKey: string) => normalizedEntries[normalizeFieldName(normalizedKey)];

  setIfMissing('memberFirstName', pickFirstNonEmpty(app, [
    'memberFirstName',
    'Member_First_Name',
    'Senior_First',
    'firstName',
    'First_Name',
  ]) || fromNormalized('member first name') || fromNormalized('senior first'));
  setIfMissing('memberLastName', pickFirstNonEmpty(app, [
    'memberLastName',
    'Member_Last_Name',
    'Senior_Last',
    'lastName',
    'Last_Name',
  ]) || fromNormalized('member last name') || fromNormalized('senior last'));
  setIfMissing('memberMrn', pickFirstNonEmpty(app, [
    'memberMrn',
    'medicalRecordNumber',
    'mrn',
    'Member_MRN',
    'MRN',
    'Medical_Record_Number',
  ]) || fromNormalized('member mrn') || fromNormalized('medical record number'));
  const mediCalNumber = extractMediCalNumberFromApplication(app);
  setIfMissing('memberMediCalNum', mediCalNumber);
  setIfMissing('confirmMemberMediCalNum', mediCalNumber);
  setIfMissing('memberSex', pickFirstNonEmpty(app, [
    'memberSex',
    'memberGender',
    'sex',
    'gender',
    'Member_Gender_Code',
  ]) || fromNormalized('member sex') || fromNormalized('member gender') || fromNormalized('sex'));
  setIfMissing('memberCounty', pickFirstNonEmpty(app, [
    'memberCounty',
    'memberCustomaryCounty',
    'customaryCounty',
    'currentCounty',
    'county',
    'Member_County',
  ]) || fromNormalized('member county') || fromNormalized('county'));
  setIfMissing('memberEmail', pickFirstNonEmpty(app, [
    'memberEmail',
    'Senior_Email',
    'Member_Email',
    'Email',
  ]) || fromNormalized('member email') || fromNormalized('senior email'));
  setIfMissing('bestContactFirstName', pickFirstNonEmpty(app, [
    'bestContactFirstName',
    'referrerFirstName',
    'repFirstName',
    'contactFirstName',
  ]) || fromNormalized('best contact first name'));
  setIfMissing('bestContactLastName', pickFirstNonEmpty(app, [
    'bestContactLastName',
    'referrerLastName',
    'repLastName',
    'contactLastName',
  ]) || fromNormalized('best contact last name'));
  setIfMissing('bestContactEmail', pickFirstNonEmpty(app, [
    'bestContactEmail',
    'referrerEmail',
    'repEmail',
    'contactEmail',
  ]) || fromNormalized('best contact email'));
  setIfMissing('bestContactPhone', pickFirstNonEmpty(app, [
    'bestContactPhone',
    'referrerPhone',
    'repPhone',
    'contactPhone',
  ]) || fromNormalized('best contact phone'));
  setIfMissing('careManagerName', pickFirstNonEmpty(app, [
    'careManagerName',
    'caseManagerName',
    'Care_Manager_Name',
    'Care_Manager',
    'caseManager',
    'careManager',
  ]) || fromNormalized('care manager name') || fromNormalized('care manager') || fromNormalized('case manager'));
  setIfMissing('careManagerPhone', pickFirstNonEmpty(app, [
    'careManagerPhone',
    'caseManagerPhone',
    'Care_Manager_Phone',
    'caseManagerContact',
  ]) || fromNormalized('care manager phone') || fromNormalized('case manager phone'));
  setIfMissing('careManagerEmail', pickFirstNonEmpty(app, [
    'careManagerEmail',
    'caseManagerEmail',
    'Care_Manager_Email',
  ]) || fromNormalized('care manager email') || fromNormalized('case manager email'));
  setIfMissing('healthPlan', pickFirstNonEmpty(app, [
    'healthPlan',
    'CalAIM_MCO',
    'calaimMco',
    'memberHealthPlan',
    'CalAIM_MCP',
  ]) || fromNormalized('health plan') || fromNormalized('calaim mco'));
  setIfMissing('snfDiversionReason', pickFirstNonEmpty(app, [
    'snfDiversionReason',
    'SNFDiversionReason',
    'SNF_Diversion_Reason',
    'SNF_Diversion_Notes',
    'Diversion_Reason',
  ]) || fromNormalized('snf diversion reason') || fromNormalized('snf diversion notes') || fromNormalized('diversion reason'));
  const ispLocationTypeValue = pickFirstNonEmpty(app, [
    'ispLocationType',
    'ispLocation',
    'ISPLocationType',
    'ISP_Location_Type',
    'isp_location_type',
  ]) || fromNormalized('isp location type') || fromNormalized('isp location');
  setIfMissing('ispLocationType', ispLocationTypeValue);
  // Keep backwards compatibility with older saved mappings that used ispLocation.
  setIfMissing('ispLocation', ispLocationTypeValue);
  const ispAddressValue = pickFirstNonEmpty(app, [
    'ispAddress',
    'ISP_Address',
    'isp_location_address',
    'ISPLocationAddress',
    'ispStreetAddress',
  ]) || fromNormalized('isp address');
  setIfMissing('ispAddress', ispAddressValue);
  const ispCityValue = pickFirstNonEmpty(app, [
    'ispCity',
    'ISP_City',
    'isp_location_city',
    'ISPLocationCity',
  ]) || fromNormalized('isp city');
  setIfMissing('ispCity', ispCityValue);
  const ispStateValue = pickFirstNonEmpty(app, [
    'ispState',
    'ISP_State',
    'isp_location_state',
    'ISPLocationState',
  ]) || fromNormalized('isp state');
  setIfMissing('ispState', ispStateValue);
  const ispZipValue = pickFirstNonEmpty(app, [
    'ispZip',
    'ISP_Zip',
    'ISP_ZIP',
    'isp_location_zip',
    'ISPLocationZip',
  ]) || fromNormalized('isp zip');
  setIfMissing('ispZip', ispZipValue);
  const ispFacilityNameValue = pickFirstNonEmpty(app, [
    'currentLocationName',
    'ispFacilityName',
    'ISP_Facility_Name',
    'ispLocationName',
    'ISPLocationName',
    'ispFacility',
    'Name_Where_Residing',
  ]) || fromNormalized('current location name') || fromNormalized('isp facility name') || fromNormalized('isp location name');
  setIfMissing('ispFacilityName', ispFacilityNameValue);
  // Preserve older mapping key variants for location/facility naming.
  setIfMissing('ispLocationName', ispFacilityNameValue);
  setIfMissing(
    'currentLocationName',
    pickFirstNonEmpty(app, [
      'currentLocationName',
      'Name_Where_Residing',
      'ispFacilityName',
      'ISP_Facility_Name',
      'ispLocationName',
      'rcfeName',
      'RCFE_Name',
    ]) || fromNormalized('current location name') || fromNormalized('name where residing')
  );

  // MCP / Normal Housing (claims mailing) — filled at eligibility for T2038 auth-request pushes.
  const normalHousingNameValue = pickFirstNonEmpty(app, [
    'normalHousingName',
    'Normal_Housing_Name',
    'mcpHousingName',
    'customaryLocationName',
    'memberCustomaryLocation',
    'customaryLocationType',
  ]) || fromNormalized('normal housing name') || fromNormalized('customary location name');
  const normalHousingStreetValue = pickFirstNonEmpty(app, [
    'normalHousingStreet',
    'Normal_Housing_Street',
    'Normal_Housing_Address',
    'memberCustomaryAddress',
    'customaryAddress',
    'memberResidentialAddress',
    'memberAddress',
  ]) || fromNormalized('customary address') || fromNormalized('normal housing street');
  const normalHousingCityValue = pickFirstNonEmpty(app, [
    'normalHousingCity',
    'Normal_Housing_City',
    'memberCustomaryCity',
    'customaryCity',
    'memberResidentialCity',
    'memberCity',
    'memberMailingCity',
  ]) || fromNormalized('customary city') || fromNormalized('normal housing city');
  const normalHousingStateValue = pickFirstNonEmpty(app, [
    'normalHousingState',
    'Normal_Housing_State',
    'memberCustomaryState',
    'customaryState',
    'memberState',
  ]) || fromNormalized('customary state') || fromNormalized('normal housing state');
  const normalHousingZipValue = pickFirstNonEmpty(app, [
    'normalHousingZip',
    'Normal_Housing_Zip',
    'memberCustomaryZip',
    'customaryZip',
    'memberResidentialZip',
    'memberZip',
    'memberMailingZip',
  ]) || fromNormalized('customary zip') || fromNormalized('normal housing zip');
  setIfMissing('normalHousingName', normalHousingNameValue);
  setIfMissing('Normal_Housing_Name', normalHousingNameValue);
  setIfMissing('normalHousingStreet', normalHousingStreetValue);
  setIfMissing('Normal_Housing_Street', normalHousingStreetValue);
  setIfMissing('customaryAddress', normalHousingStreetValue);
  setIfMissing('memberCustomaryAddress', normalHousingStreetValue);
  setIfMissing('normalHousingCity', normalHousingCityValue);
  setIfMissing('Normal_Housing_City', normalHousingCityValue);
  setIfMissing('customaryCity', normalHousingCityValue);
  setIfMissing('memberCustomaryCity', normalHousingCityValue);
  setIfMissing('normalHousingState', normalHousingStateValue);
  setIfMissing('Normal_Housing_State', normalHousingStateValue);
  setIfMissing('customaryState', normalHousingStateValue);
  setIfMissing('memberCustomaryState', normalHousingStateValue);
  setIfMissing('normalHousingZip', normalHousingZipValue);
  setIfMissing('Normal_Housing_Zip', normalHousingZipValue);
  setIfMissing('customaryZip', normalHousingZipValue);
  setIfMissing('memberCustomaryZip', normalHousingZipValue);

  return app;
};


export const getApplicationValueByCsField = (applicationData: any, csField: string) => {
  const direct = applicationData?.[csField];
  if (direct !== undefined && direct !== null && direct !== '') return direct;
  const normalizedTarget = normalizeFieldName(csField);
  if (!normalizedTarget || !applicationData || typeof applicationData !== 'object') return '';
  if (
    normalizedTarget === 'membermrn' ||
    normalizedTarget === 'mrn' ||
    normalizedTarget === 'medicalrecordnumber' ||
    normalizedTarget === 'medicalrecordnumbermrn' ||
    normalizedTarget === 'kaisermrn'
  ) {
    const mrnValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'memberMrn',
      'medicalRecordNumber',
      'mrn',
      'Member_MRN',
      'MRN',
      'Medical_Record_Number',
      'Medical_Record_Number_MRN',
    ]);
    if (hasValue(mrnValue)) return mrnValue;
  }
  if (
    normalizedTarget === 'sex' ||
    normalizedTarget === 'gender' ||
    normalizedTarget === 'membersex'
  ) {
    const sexValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'sex',
      'gender',
      'memberSex',
      'memberGender',
    ]);
    const normalizedSex = toCaspioSexValue(sexValue);
    if (normalizedSex) return normalizedSex;
  }
  if (
    normalizedTarget === 'membercounty' ||
    normalizedTarget === 'county'
  ) {
    const countyValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'memberCounty',
      'memberCustomaryCounty',
      'currentCounty',
      'customaryCounty',
      'county',
      'member_county',
      'Member_County',
      'Current_County',
      'Medi-Cal Coverage County',
      'MediCalCoverageCounty',
    ]);
    if (hasValue(countyValue)) return countyValue;
  }
  if (looksLikeDiagnosticIcd1Field(csField)) {
    return toCaspioDiagnosticCodeIcd1(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'Diagnostic_Code_ICD_1',
        'Diagnostic_ICD_Code_1',
        'Diagnostic_Code',
        'diagnosticCode',
        'DiagnosticICDCode1',
      ])
    );
  }
  if (looksLikeHasLegalRepField(csField)) {
    return toCaspioLegalRepChoice(
      pickFirstNonEmpty(applicationData as Record<string, any>, [
        'hasLegalRep',
        'HasLegalRep',
        'legalRepresentative',
      ]),
      applicationData as Record<string, any>
    );
  }
  if (MEDI_CAL_CS_FIELD_ALIASES.has(normalizedTarget)) {
    const mediCalValue = extractMediCalNumberFromApplication(applicationData as Record<string, any>);
    if (mediCalValue) return mediCalValue;
  }
  if (
    normalizedTarget === 'memberemail' ||
    normalizedTarget === 'senioremail' ||
    normalizedTarget === 'email'
  ) {
    const memberEmailValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'memberEmail',
      'Senior_Email',
      'Member_Email',
      'Email',
    ]);
    if (hasValue(memberEmailValue)) return String(memberEmailValue).trim().toLowerCase();
  }
  if (normalizedTarget === 'isplocation' || normalizedTarget === 'isplocationtype') {
    const ispLocationValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'ispLocationType',
      'ispLocation',
      'ISPLocationType',
      'ISP_Location_Type',
      'isp_location_type',
    ]);
    if (hasValue(ispLocationValue)) return ispLocationValue;
  }
  if (normalizedTarget === 'ispaddress') {
    const ispAddressValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'ispAddress',
      'ISP_Address',
      'isp_location_address',
      'ISPLocationAddress',
      'ispStreetAddress',
    ]);
    if (hasValue(ispAddressValue)) return ispAddressValue;
  }
  if (normalizedTarget === 'ispcity') {
    const ispCityValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'ispCity',
      'ISP_City',
      'isp_location_city',
      'ISPLocationCity',
    ]);
    if (hasValue(ispCityValue)) return ispCityValue;
  }
  if (normalizedTarget === 'ispstate') {
    const ispStateValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'ispState',
      'ISP_State',
      'isp_location_state',
      'ISPLocationState',
    ]);
    if (hasValue(ispStateValue)) return ispStateValue;
  }
  if (normalizedTarget === 'ispzip') {
    const ispZipValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'ispZip',
      'ISP_Zip',
      'ISP_ZIP',
      'isp_location_zip',
      'ISPLocationZip',
    ]);
    if (hasValue(ispZipValue)) return ispZipValue;
  }
  if (normalizedTarget === 'ispfacilityname' || normalizedTarget === 'isplocationname') {
    const ispFacilityNameValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'currentLocationName',
      'ispFacilityName',
      'ISP_Facility_Name',
      'ispLocationName',
      'ISPLocationName',
      'ispFacility',
      'rcfeName',
      'RCFE_Name',
      'Name_Where_Residing',
    ]);
    if (hasValue(ispFacilityNameValue)) return ispFacilityNameValue;
  }
  if (
    normalizedTarget === 'ispcurrentlocation' ||
    normalizedTarget === 'namewhereresiding' ||
    normalizedTarget === 'currentlocationname'
  ) {
    const currentLocationNameValue = pickFirstNonEmpty(applicationData as Record<string, any>, [
      'currentLocationName',
      'Name_Where_Residing',
      'ispFacilityName',
      'ISP_Facility_Name',
      'ispLocationName',
      'ISPLocationName',
      'ispFacility',
      'rcfeName',
      'RCFE_Name',
    ]);
    if (hasValue(currentLocationNameValue)) return currentLocationNameValue;
  }
  for (const [key, value] of Object.entries(applicationData)) {
    if (normalizeFieldName(key) === normalizedTarget && value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return '';
};

export const looksLikeSyntheticFixtureValue = (value: string) => {
  const normalized = clean(value);
  const lower = normalized.toLowerCase();
  if (!lower) return false;
  if (
    lower === 'unknown' ||
    lower === 'unknown contact' ||
    lower === 'mrn-pending' ||
    lower === 'n/a' ||
    lower === 'na' ||
    lower === '-' ||
    lower === 'dummy' ||
    lower === '5550000000'
  ) {
    return true;
  }
  if (lower.includes('@placeholder.')) return true;
  if (/^test[_\s-]/i.test(normalized)) return true;
  if (/[_-]\d{4,}$/.test(normalized) && /^test/i.test(normalized)) return true;
  return false;
};
export const summarizeDebugValue = (raw: unknown) => {
  const value = clean(raw);
  if (!value) return { kind: 'empty', length: 0, preview: '' };
  const lower = value.toLowerCase();
  const isSynthetic =
    lower.includes('pending') ||
    lower.includes('unknown') ||
    lower.includes('placeholder') ||
    lower.includes('dummy') ||
    lower.includes('@placeholder.') ||
    lower.includes('mrn-pending');
  if (isSynthetic) {
    return { kind: 'synthetic', length: value.length, preview: value.slice(0, 80) };
  }
  if (/^\d+$/.test(value)) {
    return { kind: 'numeric', length: value.length, preview: `[numeric:${value.length}]` };
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(value)) {
    return { kind: 'date-like', length: value.length, preview: '[date-like]' };
  }
  return { kind: 'text', length: value.length, preview: `[text:${value.length}]` };
};
export const buildCaspioPayloadDebugSummary = (payload: Record<string, any>) =>
  Object.entries(payload || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([field, rawValue]) => ({
      field,
      ...summarizeDebugValue(rawValue),
    }));

export const buildMemberDataFromMapping = (
  applicationData: any,
  mapping?: Record<string, string> | null
) => {
  const memberData: Record<string, any> = {};
  if (!mapping || typeof mapping !== 'object') return memberData;

  Object.entries(mapping).forEach(([csField, caspioField]) => {
    if (!caspioField) return;
    const value = getApplicationValueByCsField(applicationData, csField);
    if (value === undefined || value === null || value === '') return;
    if (looksLikeSexField(caspioField)) {
      const normalizedSex = toCaspioSexValue(value);
      if (!normalizedSex) return;
      memberData[caspioField] = normalizedSex;
      return;
    }
    if (looksLikeHasLegalRepField(caspioField) || looksLikeHasLegalRepField(csField)) {
      memberData[caspioField] = toCaspioLegalRepChoice(value, applicationData as Record<string, any>);
      return;
    }
    if (looksLikeDiagnosticIcd1Field(caspioField) || looksLikeDiagnosticIcd1Field(csField)) {
      memberData[caspioField] = toCaspioDiagnosticCodeIcd1(value);
      return;
    }
    if (looksLikeMemberCountyField(caspioField) || looksLikeMemberCountyField(csField)) {
      const countyValue = clean(value);
      if (!countyValue) return;
      memberData[caspioField] = countyValue;
      return;
    }
    memberData[caspioField] = value;
  });

  return memberData;
};
