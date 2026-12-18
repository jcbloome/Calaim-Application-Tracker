// Create Application: building admin notes and populating the member form from an ILS row.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useToast } from '@/hooks/use-toast';
import { KaiserIlsImportRow, normalizeUsZip, normalizeEligibilityStatus } from './components/kaiser-ils-import-helpers';
import { buildSingleAuthPdfDetailsNotes, stripSingleAuthPdfDetailsHeading } from '@/lib/ils-admin-notes';
import { buildIlsMifAddressNotesLines } from '@/lib/ils-mif-parse';
import { parseMemberName, normalizePhoneDigits, formatPhoneDashed, toNameCase, parseAddressParts, inferCountyFromCityZip, inferStateFromCityZip, isCountyUndetermined, COUNTY_UNDETERMINED_MESSAGE } from './components/service-request-parsing';
import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';
import type { CreateAppState } from './use-create-app-state';


type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppIlsFormParams = {
  state: CreateAppState;
  toast: Toast;
};

export function useCreateAppIlsForm({ state, toast }: UseCreateAppIlsFormParams) {
  const {
    setMemberData,
  } = state;

const buildIlsRowAdminNotes = (row: KaiserIlsImportRow) => {
    if (row.sourceType === 'single_auth_pdf') {
      const base = buildSingleAuthPdfDetailsNotes({
        sourceFileName: row.sourceFileName,
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberMrn: row.memberMrn,
        memberMediCalNum: row.memberMediCalNum,
        memberDob: row.memberDob,
        memberCustomaryAddress: row.memberAddress,
        memberCustomaryCity: row.memberCity,
        memberCustomaryState: row.memberState,
        memberCustomaryZip: row.memberZip,
        memberCustomaryCounty: row.memberCounty,
        memberPhone: row.memberPhone,
        contactPhone: row.contactPhone,
        memberEmail: row.memberEmail,
        contactEmail: row.contactEmail || row.emergencyContactEmail,
        careManagerName: row.careManagerName,
        careManagerPhone: row.careManagerPhone,
        careManagerEmail: row.careManagerEmail,
        referringOrganization: row.referringOrganization,
        emergencyContactName: row.emergencyContactName,
        emergencyContactRelationship: row.emergencyContactRelationship,
        emergencyContactPhone: row.emergencyContactPhone,
        emergencyContactEmail: row.emergencyContactEmail,
        Authorization_Number_T038: row.authorizationNumberT2038,
        Authorization_Start_T2038: row.authorizationStartT2038,
        Authorization_End_T2038: row.authorizationEndT2038,
        Diagnostic_Code: row.diagnosticCode,
        cptCode: row.cptCode,
      });
      const leftover = stripSingleAuthPdfDetailsHeading(row.extraAdminNotes || '');
      if (!leftover) {
        return (
          base ||
          [
            'Single Auth PDF Details',
            row.mifMasterExists
              ? `On Consolidated MIF Master: Yes (${row.mifMasterMatchedBy || 'match'}${
                  row.mifMasterMatchLabel ? ` - ${row.mifMasterMatchLabel}` : ''
                })`
              : 'On Consolidated MIF Master: No',
          ].join('\n')
        );
      }
      const baseLower = base.toLowerCase();
      const uniqueExtraLines = leftover
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => {
          const label = line.split(':')[0]?.trim().toLowerCase() || '';
          if (!label) return false;
          // Keep spreadsheet-style extras (language/age/plan/provider/instructions) not already present.
          return !baseLower.includes(`${label}:`);
        });
      const mifMasterLine = row.mifMasterExists
        ? `On Consolidated MIF Master: Yes (${row.mifMasterMatchedBy || 'match'}${
            row.mifMasterMatchLabel ? ` - ${row.mifMasterMatchLabel}` : ''
          })`
        : 'On Consolidated MIF Master: No';
      return [base, ...uniqueExtraLines, mifMasterLine].filter(Boolean).join('\n');
    }

    const heading = 'ILS Spreadsheet Details';
    const addressLines = buildIlsMifAddressNotesLines(row);
    const lines = [
      heading,
      `Source File: ${row.sourceFileName || 'Unknown'}`,
      ...addressLines,
      row.referringOrganization ? `Referring Organization: ${row.referringOrganization}` : '',
      row.careManagerName ? `Referring Individual: ${row.careManagerName}` : '',
      row.careManagerPhone ? `Referring Individual Phone: ${row.careManagerPhone}` : '',
      row.careManagerEmail ? `Referring Individual Email: ${row.careManagerEmail}` : '',
      row.emergencyContactName ? `Emergency/Alternate Contact: ${row.emergencyContactName}` : '',
      row.emergencyContactRelationship ? `Emergency Contact Relationship: ${row.emergencyContactRelationship}` : '',
      row.emergencyContactPhone ? `Emergency Contact Phone: ${row.emergencyContactPhone}` : '',
      row.emergencyContactEmail ? `Emergency Contact Email: ${row.emergencyContactEmail}` : '',
      row.dateReceivedRequestForAuthorization
        ? `Date Received Request for Authorization: ${row.dateReceivedRequestForAuthorization}`
        : '',
      row.dateOfReferralAuthorizationDecision
        ? `Date of Referral Authorization Decision: ${row.dateOfReferralAuthorizationDecision}`
        : '',
      row.mifMasterExists
        ? `On Consolidated MIF Master: Yes (${row.mifMasterMatchedBy || 'match'}${
            row.mifMasterMatchLabel ? ` - ${row.mifMasterMatchLabel}` : ''
          })`
        : 'On Consolidated MIF Master: No',
      row.extraAdminNotes || '',
    ].filter(Boolean);
    return lines.join('\n');
  };
  const resolveEmergencyContactFieldsFromIlsRow = (row: KaiserIlsImportRow) => {
    const emergencyName = parseMemberName(row.emergencyContactName || '');
    const contactPhoneRaw = row.emergencyContactPhone || row.contactPhone || '';
    const contactPhone = normalizePhoneDigits(contactPhoneRaw)
      ? formatPhoneDashed(normalizePhoneDigits(contactPhoneRaw))
      : String(contactPhoneRaw || '').trim();
    const referringEmail = String(row.careManagerEmail || '')
      .trim()
      .toLowerCase();
    // Prefer emergency email; ignore contactEmail when it was the referral-source email.
    const emergencyEmail = String(row.emergencyContactEmail || '')
      .trim()
      .toLowerCase();
    const legacyContactEmail = String(row.contactEmail || '')
      .trim()
      .toLowerCase();
    const contactEmail =
      emergencyEmail ||
      (legacyContactEmail && legacyContactEmail !== referringEmail ? legacyContactEmail : '');
    const contactRelationship = sanitizeRelationshipLabel(
      toNameCase(String(row.emergencyContactRelationship || '').trim())
    );
    const emergencyContactName = String(row.emergencyContactName || '').trim();
    return {
      contactFirstName: emergencyName.firstName,
      contactLastName: emergencyName.lastName,
      contactPhone,
      contactEmail,
      contactRelationship,
      emergencyContactName,
      emergencyContactPhone: contactPhone,
      emergencyContactRelationship: contactRelationship,
      emergencyContactEmail: contactEmail,
    };
  };
  const populateMemberDataFromIlsRow = (row: KaiserIlsImportRow, options?: { silent?: boolean }) => {
    const notes = buildIlsRowAdminNotes(row);
    const normalizedAddress = toNameCase(row.memberAddress || '');
    const normalizedCity = toNameCase(row.memberCity || '');
    const normalizedZip = normalizeUsZip(row.memberZip || parseAddressParts(row.memberAddress || '').zip || '');
    const normalizedCounty = toNameCase(
      inferCountyFromCityZip({ city: normalizedCity, zip: normalizedZip }) || row.memberCounty || ''
    );
    const normalizedState = String(
      inferStateFromCityZip({ city: normalizedCity, zip: normalizedZip }) || row.memberState || ''
    )
      .trim()
      .toUpperCase();
    const emergencyContact = resolveEmergencyContactFieldsFromIlsRow(row);
    setMemberData((prev) => ({
      ...prev,
      memberFirstName: row.memberFirstName || '',
      memberLastName: row.memberLastName || '',
      memberMrn: row.memberMrn || '',
      memberMediCalNum: row.memberMediCalNum || '',
      confirmMemberMediCalNum: row.memberMediCalNum || '',
      memberSex: row.memberSex || '',
      parsedSourceType: row.sourceType || '',
      createServiceDeliveryFormPdf: row.sourceType === 'spreadsheet',
      memberDob: row.memberDob || '',
      memberPhone: row.memberPhone || '',
      memberEmail: row.memberEmail || '',
      memberCustomaryAddress: normalizedAddress,
      memberCustomaryCity: normalizedCity,
      memberCustomaryState: normalizedState,
      memberCustomaryZip: normalizedZip,
      memberCustomaryCounty: normalizedCounty,
      Authorization_Number_T038: row.authorizationNumberT2038 || '',
      Authorization_Start_T2038: row.authorizationStartT2038 || '',
      Authorization_End_T2038: row.authorizationEndT2038 || '',
      Diagnostic_Code: row.diagnosticCode || '',
      careManagerName: row.careManagerName || '',
      careManagerPhone: row.careManagerPhone || '',
      careManagerEmail: row.careManagerEmail || '',
      contactFirstName: emergencyContact.contactFirstName,
      contactLastName: emergencyContact.contactLastName,
      contactPhone: emergencyContact.contactPhone,
      contactEmail: emergencyContact.contactEmail,
      contactRelationship: emergencyContact.contactRelationship,
      eligibilityCheckStatus: normalizeEligibilityStatus(row.eligibilityCheckStatus),
      kaiserStatus: row.kaiserStatus || '',
      notes,
    }));
    if (!options?.silent) {
      const countyUndetermined = isCountyUndetermined({
        city: normalizedCity,
        zip: normalizedZip,
        county: normalizedCounty,
      });
      toast({
        title: countyUndetermined ? 'County cannot be determined' : 'Member loaded into form',
        description: countyUndetermined
          ? COUNTY_UNDETERMINED_MESSAGE
          : `${row.memberFirstName || ''} ${row.memberLastName || ''}`.trim() +
            (normalizedZip ? ` • ZIP ${normalizedZip}` : ''),
        variant: countyUndetermined ? 'destructive' : 'default',
      });
    }
  };

  return {
    buildIlsRowAdminNotes,
    resolveEmergencyContactFieldsFromIlsRow,
    populateMemberDataFromIlsRow,
  };
}
