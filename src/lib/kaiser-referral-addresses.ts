/**
 * Kaiser referral address helpers.
 * Section 2.2 (where member currently lives) must NOT use MCP / Normal Housing / customary mailing.
 * For SNF, use Caspio Current Location (ISP_Current_* / ISP_Contact_*) only.
 */

import {
  getIspLocationSnapshot,
  getRcfeLocationSnapshot,
  type IspLocationSnapshot,
} from '@/lib/isp-visit-location';

const clean = (value: unknown) => String(value ?? '').trim();

const isBlankOrUnknown = (value: unknown) => {
  const next = clean(value);
  if (!next) return true;
  return /^(unknown|n\/?a|none|null|-)$/i.test(next);
};

/** A referral current-location address needs a street. State-only values such as "CA" are incomplete. */
export function isUsableKaiserReferralAddress(value: unknown): boolean {
  const line = clean(value);
  if (!line || isBlankOrUnknown(line)) return false;
  if (/^[A-Za-z]{2}$/.test(line)) return false;
  return /\d/.test(line);
}

export function composeReferralAddressLine(parts: {
  street?: unknown;
  city?: unknown;
  state?: unknown;
  zip?: unknown;
}): string {
  const street = clean(parts.street);
  const city = clean(parts.city);
  const state = clean(parts.state);
  const zip = clean(parts.zip);
  const cityStateZip = [city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [street, cityStateZip]
    .filter(Boolean)
    .join(', ')
    .replace(/,\s*,/g, ', ')
    .trim();
}

function snapshotToLine(snapshot: IspLocationSnapshot): string {
  return composeReferralAddressLine({
    street: snapshot.street,
    city: snapshot.city,
    state: snapshot.state,
    zip: snapshot.zip,
  });
}

function pickFirstLine(...candidates: string[]): string {
  for (const candidate of candidates) {
    if (!isBlankOrUnknown(candidate)) return clean(candidate);
  }
  return '';
}

function pickFirstUsableAddress(...candidates: string[]): string {
  for (const candidate of candidates) {
    if (isUsableKaiserReferralAddress(candidate)) return clean(candidate);
  }
  return '';
}

function pickField(source: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const wanted = key.toLowerCase();
    const direct = source[key];
    if (!isBlankOrUnknown(direct)) return clean(direct);
    for (const [k, value] of Object.entries(source || {})) {
      if (k.toLowerCase() === wanted && !isBlankOrUnknown(value)) return clean(value);
    }
  }
  return '';
}

/**
 * Flatten Caspio member + nested caspioRaw so ISP/RCFE helpers can read fields.
 */
export function flattenKaiserMemberSource(
  source: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!source || typeof source !== 'object') return {};
  const raw =
    source.caspioRaw && typeof source.caspioRaw === 'object'
      ? (source.caspioRaw as Record<string, unknown>)
      : {};
  return { ...raw, ...source };
}

/**
 * Member mailing address (MCP / Normal Housing / customary). Used for Section A mailing only.
 */
export function resolveKaiserReferralMailingAddress(
  source: Record<string, unknown> | null | undefined
): string {
  const flat = flattenKaiserMemberSource(source);

  const customary = composeReferralAddressLine({
    street: flat.customaryAddress || flat.memberCustomaryAddress,
    city: flat.customaryCity || flat.memberCustomaryCity,
    state: flat.customaryState || flat.memberCustomaryState,
    zip: flat.customaryZip || flat.memberCustomaryZip,
  });
  if (customary) return customary;

  const normalHousing = composeReferralAddressLine({
    street:
      flat.Normal_Housing_Street ||
      flat.Normal_Housing_Address ||
      flat['Normal Housing Street'] ||
      flat['Normal Housing Address'],
    city: flat.Normal_Housing_City || flat['Normal Housing City'],
    state: flat.Normal_Housing_State || flat['Normal Housing State'],
    zip: flat.Normal_Housing_Zip || flat['Normal Housing Zip'],
  });
  if (normalHousing) return normalHousing;

  // Application-only: do not treat currentAddress as mailing when customary exists elsewhere.
  return '';
}

/**
 * Caspio current living location for Kaiser referral Section 2.2.
 * Prefers Name_Where_Residing + Current_Address/City/State/Zip, then ISP_Current_* / ISP_Contact_*.
 * Never MCP Member Address / Normal Housing.
 */
export function resolveCaspioCurrentLocationFields(
  source: Record<string, unknown> | null | undefined
): { name: string; address: string } {
  if (!source || typeof source !== 'object') return { name: '', address: '' };
  const raw =
    source.caspioRaw && typeof source.caspioRaw === 'object'
      ? (source.caspioRaw as Record<string, unknown>)
      : null;
  // Read caspioRaw first so API aliases that fill ISP_Current_* from MCP Member_Address cannot win.
  const layers = raw ? [raw, source] : [source];
  const pick = (keys: string[]) => {
    for (const layer of layers) {
      const value = pickField(layer, keys);
      if (value) return value;
    }
    return '';
  };
  const name = pick([
    'Name_Where_Residing',
    'NameWhereResiding',
    'ISP_Contact_Location',
    'ISP_Current_Location',
  ]);
  const address = composeReferralAddressLine({
    street: pick([
      'Current_Address',
      'Current_Street',
      'ISP_Contact_Address',
      'ISP_Current_Address',
    ]),
    city: pick(['Current_City', 'ISP_Contact_City', 'ISP_Current_City']),
    state: pick(['Current_State', 'ISP_Contact_State', 'ISP_Current_State']),
    zip: pick(['Current_Zip', 'ISP_Contact_Zip', 'ISP_Current_Zip']),
  });
  return { name, address: isUsableKaiserReferralAddress(address) ? address : '' };
}

/** True when member is currently in a SNF (section 2.2 choice A). */
export function isKaiserReferralSnfLiving(
  source: Record<string, unknown> | null | undefined
): boolean {
  const flat = flattenKaiserMemberSource(source);
  const explicitChoice = pickField(flat, ['ALF_2_2_Choice', 'alft22Choice']).toUpperCase();
  if (explicitChoice === 'A') return true;

  const text = [
    pickField(flat, [
      'ISP_Location_Type',
      'Where_Living',
      'Describe_Member_Living_Situation',
      'Member_Current_Living_Situation',
      'Current_Living_Situation',
      'ISP_Current_Location',
      'currentLocation',
      'currentLocationType',
    ]),
    pickField(flat, ['SNF_Diversion_or_Transition', 'Pathway', 'pathway']),
  ]
    .join(' ')
    .toLowerCase();

  if (/\bsnf\b/.test(text) || text.includes('skilled nursing') || text.includes('nursing facility')) {
    // Pathway "SNF Diversion" alone means diverting FROM SNF (often still home) — only treat as
    // currently in SNF when location/type text says so, or pathway is Transition.
    if (text.includes('snf diversion') && !text.includes('snf transition')) {
      const locationOnly = pickField(flat, [
        'ISP_Location_Type',
        'Where_Living',
        'Describe_Member_Living_Situation',
        'Member_Current_Living_Situation',
        'Current_Living_Situation',
        'ISP_Current_Location',
        'currentLocation',
        'currentLocationType',
      ]).toLowerCase();
      return (
        /\bsnf\b/.test(locationOnly) ||
        locationOnly.includes('skilled nursing') ||
        locationOnly.includes('nursing facility')
      );
    }
    return true;
  }
  return false;
}

/**
 * Where the member currently lives (Section 2.2 facility name + address).
 * Prefers Caspio Name_Where_Residing + Current_Address/City/State/Zip.
 * SNF: Caspio current-location fields only — never MCP Member Address / Normal Housing.
 * Otherwise: Caspio current location, then application current location, then RCFE / ISP helpers.
 * State-only leftovers such as "CA" are skipped so a full street address can prefill.
 */
export function resolveKaiserReferralCurrentLocation(
  source: Record<string, unknown> | null | undefined
): { name: string; address: string } {
  const flat = flattenKaiserMemberSource(source);
  const caspioCurrent = resolveCaspioCurrentLocationFields(flat);

  const appName = isBlankOrUnknown(flat.currentLocationName) ? '' : clean(flat.currentLocationName);
  const appAddress = composeReferralAddressLine({
    street: flat.currentAddress || flat.currentStreet,
    city: flat.currentCity,
    state: flat.currentState,
    zip: flat.currentZip,
  });

  if (isKaiserReferralSnfLiving(flat)) {
    return {
      name: pickFirstLine(caspioCurrent.name, appName),
      address: pickFirstUsableAddress(caspioCurrent.address, appAddress),
    };
  }

  const appRcfeName = isBlankOrUnknown(flat.rcfeName) ? '' : clean(flat.rcfeName);
  const appRcfeAddress = isBlankOrUnknown(flat.rcfeAddress) ? '' : clean(flat.rcfeAddress);

  const appIspName = isBlankOrUnknown(flat.ispFacilityName) ? '' : clean(flat.ispFacilityName);
  const appIspAddress = isBlankOrUnknown(flat.ispAddress)
    ? ''
    : composeReferralAddressLine({
        street: flat.ispAddress,
        city: flat.ispCity,
        state: flat.ispState,
        zip: flat.ispZip,
      });

  const isp = getIspLocationSnapshot(flat);
  const rcfe = getRcfeLocationSnapshot(flat);
  const ispLine = snapshotToLine(isp);
  const rcfeLine = snapshotToLine(rcfe);

  // Prefer true Caspio / application current location. Skip state-only leftovers such as "CA".
  const name = pickFirstLine(
    caspioCurrent.name,
    appName,
    appRcfeName,
    appIspName,
    isp.name,
    rcfe.name
  );
  const address = pickFirstUsableAddress(
    caspioCurrent.address,
    appAddress,
    ispLine,
    rcfeLine,
    appRcfeAddress,
    appIspAddress
  );

  return { name, address };
}
