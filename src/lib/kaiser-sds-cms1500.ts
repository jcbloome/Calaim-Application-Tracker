/**
 * CMS-1500 field preview for Kaiser SDS T2038 claims.
 * Values match the 837P SDS generator (and the Claim.MD paper layout staff review).
 */
import {
  parseDateOnly,
  sdsBillingZip,
  T2038_PROC_CODE,
  type T2038ClaimSettings,
} from '@/lib/t2038-claims';
import type { KaiserSdsClaimRow } from '@/lib/kaiser-sds-t2038-claims';
import {
  DEFAULT_837P_RENDERING_FIRST_NAME,
  DEFAULT_837P_RENDERING_LAST_NAME,
} from '@/lib/x12-837p';

export type Cms1500SampleFields = {
  memberLabel: string;
  clientId2: string;
  box1InsuranceType: 'OTHER';
  box1aInsuredId: string;
  box2PatientName: string;
  box3Dob: string;
  box3Sex: string;
  box4InsuredName: string;
  box5PatientAddress: string;
  box5City: string;
  box5State: string;
  box5Zip: string;
  box6Relationship: 'SELF';
  box7InsuredAddress: string;
  box7City: string;
  box7State: string;
  box7Zip: string;
  box11dOtherPlan: 'NO';
  box12Signature: string;
  box13Signature: string;
  box21Diagnosis: string;
  box21IcdInd: '0';
  box23PriorAuth: string;
  box24aFrom: string;
  box24aTo: string;
  box24bPos: string;
  box24dCpt: string;
  box24dModifier: string;
  box24eDiagPointer: 'A';
  box24fCharge: string;
  box24gUnits: string;
  box24hEpsdt: '';
  box24iQualifier: 'ZZ';
  box24jTaxonomy: string;
  box25TaxId: string;
  box25Ein: 'X';
  box26PatientAccount: string;
  box27AcceptAssignment: 'YES';
  box28TotalCharge: string;
  box29AmountPaid: string;
  box31Signature: string;
  box31Date: string;
  box32FacilityName: string;
  box32Address: string;
  box32CityStateZip: string;
  box32aNpi: string;
  box33BillingName: string;
  box33Address: string;
  box33CityStateZip: string;
  box33Phone: string;
  box33aNpi: string;
  box33bTaxonomy: string;
  payerName: string;
  payerId: string;
};

const mmddyy = (value: Date | null) => {
  if (!value) return '';
  const mm = String(value.getMonth() + 1).padStart(2, '0');
  const dd = String(value.getDate()).padStart(2, '0');
  const yy = String(value.getFullYear()).slice(-2);
  return `${mm} ${dd} ${yy}`;
};

const slashDate = (value: Date | null) => {
  if (!value) return '';
  const mm = String(value.getMonth() + 1).padStart(2, '0');
  const dd = String(value.getDate()).padStart(2, '0');
  return `${mm}/${dd}/${value.getFullYear()}`;
};

const money = (value: string) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toFixed(2) : value;
};

/** Build a fully filled CMS-1500 sample for one Kaiser SDS member. */
export function buildKaiserSdsCms1500Sample(
  row: KaiserSdsClaimRow,
  settings: T2038ClaimSettings,
  serviceDate: Date,
  signedAt = new Date()
): Cms1500SampleFields {
  const dob = parseDateOnly(row.dateOfBirth);
  const dos = parseDateOnly(serviceDate) || serviceDate;
  const diagnosis = (settings.diag1 || 'R69').replace(/\./g, '').toUpperCase();
  const zip = String(row.zip || '').replace(/\D/g, '').slice(0, 9);
  const billZip = sdsBillingZip(settings.billZip);
  const taxonomy = (settings.billTaxonomy || '251B00000X').trim().toUpperCase();
  const charge = money(settings.charge || '432.00');
  const patientName = [row.memberLastName, row.memberFirstName].filter(Boolean).join(', ');
  const addressLine = row.address || '';
  const city = row.city || '';
  const state = row.state || 'CA';

  return {
    memberLabel: row.memberName || patientName || 'Unnamed',
    clientId2: row.clientId2,
    box1InsuranceType: 'OTHER',
    box1aInsuredId: row.memberId,
    box2PatientName: patientName,
    box3Dob: slashDate(dob),
    box3Sex: row.gender === 'M' || row.gender === 'F' ? row.gender : row.gender || '',
    box4InsuredName: patientName,
    box5PatientAddress: addressLine,
    box5City: city,
    box5State: state,
    box5Zip: zip,
    box6Relationship: 'SELF',
    box7InsuredAddress: addressLine,
    box7City: city,
    box7State: state,
    box7Zip: zip,
    box11dOtherPlan: 'NO',
    box12Signature: 'SIGNATURE ON FILE',
    box13Signature: 'SIGNATURE ON FILE',
    box21Diagnosis: diagnosis,
    box21IcdInd: '0',
    box23PriorAuth: row.authorizationNumber,
    box24aFrom: mmddyy(dos),
    box24aTo: mmddyy(dos),
    box24bPos: settings.placeOfService || '13',
    box24dCpt: T2038_PROC_CODE,
    box24dModifier: settings.mod1 || 'U4',
    box24eDiagPointer: 'A',
    box24fCharge: charge,
    box24gUnits: settings.units || '1',
    box24hEpsdt: '',
    box24iQualifier: 'ZZ',
    box24jTaxonomy: taxonomy,
    box25TaxId: settings.billTaxId.replace(/\D/g, ''),
    box25Ein: 'X',
    box26PatientAccount: row.clientId2,
    box27AcceptAssignment: 'YES',
    box28TotalCharge: charge,
    box29AmountPaid: '0.00',
    box31Signature: `${(settings.renderLastName || DEFAULT_837P_RENDERING_LAST_NAME).toUpperCase()}, ${(
      settings.renderFirstName || DEFAULT_837P_RENDERING_FIRST_NAME
    ).toUpperCase()}`,
    box31Date: slashDate(signedAt),
    box32FacilityName: settings.facilityName || settings.billName,
    box32Address: settings.billAddress,
    box32CityStateZip: `${settings.billCity}, ${settings.billState} ${billZip}`,
    box32aNpi: settings.facilityNpi || settings.billNpi,
    box33BillingName: settings.providerName || settings.billName,
    box33Address: settings.billAddress,
    box33CityStateZip: `${settings.billCity}, ${settings.billState} ${billZip}`,
    box33Phone: settings.billPhone || '800-330-5993',
    box33aNpi: settings.billNpi,
    box33bTaxonomy: `ZZ${taxonomy}`,
    payerName: settings.kaiserPayerName || 'KAISER FOUNDATION HEALTH PLAN',
    payerId: settings.kaiserPayerId || '81397',
  };
}
