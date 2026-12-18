/**
 * MCP Address for Member — MIF residential / customary snapshot used for Caspio
 * Normal_Housing_* and admin CS Summary. Prefer staff-saved Normal_Housing, then
 * create-app / MIF customary fields, then residential aliases.
 */

import { composeReferralAddressLine } from '@/lib/kaiser-referral-addresses';
import { findCountyByCityAndZip } from '@/lib/california-cities';
import { normalizeUsStateCode } from '@/lib/us-states';

export const MCP_ADDRESS_LABEL = 'MCP Address for Member';
export const MCP_ADDRESS_HINT =
  "The member's address on file with the health plan (from the MIF, or the Kaiser portal during eligibility) — not where they are staying now.";
export const CURRENT_LOCATION_LABEL = 'Current Location';
export const CURRENT_LOCATION_HINT =
  'Where the member is staying right now (home, SNF, hospital, RCFE) — not the MCP Address for Member.';

const clean = (value: unknown) => String(value ?? '').trim();

const pickFirst = (...values: unknown[]) => {
  for (const value of values) {
    const text = clean(value);
    if (text) return text;
  }
  return '';
};

export type McpMemberAddress = {
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  county: string;
  line: string;
  /** Street + city + state + zip all present (name optional). */
  isComplete: boolean;
  /** Any address fragment present. */
  hasAny: boolean;
  /** Where the street came from (for UI copy). */
  source:
    | 'normal_housing'
    | 'customary'
    | 'member_customary'
    | 'residential'
    | 'member_address'
    | 'none';
};

function sourceForStreet(
  app: Record<string, unknown>,
  street: string
): McpMemberAddress['source'] {
  if (!street) return 'none';
  if (
    clean(app.normalHousingStreet) === street ||
    clean(app.Normal_Housing_Street) === street ||
    clean(app.Normal_Housing_Address) === street
  ) {
    return 'normal_housing';
  }
  if (clean(app.customaryAddress) === street) return 'customary';
  if (clean(app.memberCustomaryAddress) === street) return 'member_customary';
  if (
    clean(app.memberResidentialAddress) === street ||
    clean(app.mifResidentialAddress) === street
  ) {
    return 'residential';
  }
  if (clean(app.memberAddress) === street) return 'member_address';
  return 'member_customary';
}

/** Pull Member Residential / Member Address lines from ILS Spreadsheet Details notes. */
function addressFromAdminNotes(notesRaw: unknown): {
  street: string;
  city: string;
  state: string;
  zip: string;
  county: string;
} {
  const notes = String(notesRaw || '');
  if (!notes.trim()) {
    return { street: '', city: '', state: '', zip: '', county: '' };
  }
  const pickNote = (...labels: string[]) => {
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = notes.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*:\\s*(.+)`, 'i'));
      const value = clean(match?.[1] || '');
      if (value) return value;
    }
    return '';
  };
  return {
    street: pickNote(
      'Member Residential Address',
      'Member Address',
      'Member Mailing Address'
    ),
    city: pickNote(
      'Member Residential City',
      'Member Mailing City',
      'Member City',
      'City'
    ),
    state: pickNote('Member Residential State', 'Member State', 'State'),
    zip: pickNote(
      'Member Residential Zip Code',
      'Member Mailing Zip Code',
      'Member Zip',
      'ZIP',
      'Zip'
    ),
    county: pickNote('Medi-Cal Coverage County', 'Member County', 'County'),
  };
}

/** Resolve MCP / MIF member address from an application (or create-app) record. */
export function resolveMcpMemberAddress(
  source: Record<string, unknown> | null | undefined
): McpMemberAddress {
  const app = source && typeof source === 'object' ? source : {};
  const fromNotes = addressFromAdminNotes(app.adminNotes || app.notes);

  const name = pickFirst(
    app.normalHousingName,
    app.Normal_Housing_Name,
    app.mcpHousingName,
    app.customaryLocationName,
    app.memberCustomaryLocation,
    app.customaryLocationType
  );
  const street = pickFirst(
    app.normalHousingStreet,
    app.Normal_Housing_Street,
    app.Normal_Housing_Address,
    app.customaryAddress,
    app.memberCustomaryAddress,
    app.memberResidentialAddress,
    app.mifResidentialAddress,
    app.MIF_Residential_Address,
    app['Member Residential Address'],
    app.memberAddress,
    fromNotes.street
  );
  const city = pickFirst(
    app.normalHousingCity,
    app.Normal_Housing_City,
    app.customaryCity,
    app.memberCustomaryCity,
    app.memberResidentialCity,
    app.mifResidentialCity,
    app.MIF_Residential_City,
    app.memberCity,
    app.memberMailingCity,
    fromNotes.city
  );
  const state =
    normalizeUsStateCode(
      pickFirst(
        app.normalHousingState,
        app.Normal_Housing_State,
        app.customaryState,
        app.memberCustomaryState,
        app.mifResidentialState,
        app.MIF_Residential_State,
        app.memberState,
        fromNotes.state,
        street || city ? 'CA' : ''
      )
    ) || (street || city ? 'CA' : '');
  const zip = pickFirst(
    app.normalHousingZip,
    app.Normal_Housing_Zip,
    app.customaryZip,
    app.memberCustomaryZip,
    app.memberResidentialZip,
    app.mifResidentialZip,
    app.MIF_Residential_Zip,
    app.memberZip,
    app.memberMailingZip,
    fromNotes.zip
  );
  const county = pickFirst(
    app.customaryCounty,
    app.memberCustomaryCounty,
    app.memberCounty,
    fromNotes.county,
    findCountyByCityAndZip(city, zip) || ''
  );
  const line = composeReferralAddressLine({ street, city, state, zip });
  const isComplete = Boolean(street && city && state && zip);
  const hasAny = Boolean(street || city || zip || county || name);

  return {
    name,
    street,
    city,
    state,
    zip,
    county,
    line,
    isComplete,
    hasAny,
    source: sourceForStreet(app, street),
  };
}

/** Fields for eligibility MCP inputs / Normal_Housing save payload. */
export function mcpMemberAddressToNormalHousingFields(address: McpMemberAddress) {
  return {
    normalHousingName: address.name,
    normalHousingStreet: address.street,
    normalHousingCity: address.city,
    normalHousingState: address.state || (address.street || address.city ? 'CA' : ''),
    normalHousingZip: address.zip,
  };
}
