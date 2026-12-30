'use client';

import React from 'react';
import { PrintableFormLayout } from './PrintableFormLayout';
import { PrintableField, PrintableFormSection } from './PrintableFormFields';
import { WaiversCompletionNotice } from './WaiversCompletionNotice';

interface PrintableWaiversFormProps {
  memberName?: string;
  memberMrn?: string;
  applicationId?: string;
  showPrintButton?: boolean;
  signerType?: string;
  signerName?: string;
  signerRelationship?: string;
  signatureDate?: string;
  monthlyIncome?: string;
  incomeSource?: string;
  ackHipaa?: boolean;
  ackLiability?: boolean;
  ackFoc?: boolean;
  ackRoomAndBoard?: boolean;
  focChoice?: string;
}

export function PrintableWaiversForm({ 
  memberName = '',
  memberMrn = '',
  applicationId,
  showPrintButton = true,
  signerType = '',
  signerName = '',
  signerRelationship = '',
  signatureDate = '',
  monthlyIncome = '',
  incomeSource = '',
  ackHipaa = false,
  ackLiability = false,
  ackFoc = false,
  ackRoomAndBoard = false,
  focChoice = '',
}: PrintableWaiversFormProps) {
  const normalizedSignerType = String(signerType || '').trim().toLowerCase();
  const signerTypePrintableValue =
    normalizedSignerType === 'representative'
      ? 'Authorized Representative (POA)'
      : normalizedSignerType === 'member'
        ? 'Member'
        : '';
  const focChoicePrintableValue =
    String(focChoice || '').trim().toLowerCase() === 'decline'
      ? 'I choose to decline Community Supports services for community transition'
      : String(focChoice || '').trim().toLowerCase() === 'accept'
        ? 'I choose to accept Community Supports services for community transition'
        : '';

  return (
    <PrintableFormLayout
      title="Waivers & Authorizations"
      subtitle="HIPAA Authorization, Liability Waiver, Freedom of Choice, Room and Board Commitment, and Medi-Cal Share of Cost Determination"
      formType="waivers"
      applicationData={{ id: applicationId }}
      showPrintButton={showPrintButton}
    >
      <WaiversCompletionNotice variant="printable" />
      {/* Member Details */}
      <PrintableFormSection title="Member Details">
        <PrintableField
          label="Member Name"
          value={memberName}
          required
          width="half"
        />
        <PrintableField
          label="MRN"
          value={memberMrn}
          required
          width="half"
        />
      </PrintableFormSection>

      {/* MRN Guidelines */}
      <div className="mb-6 p-4 bg-blue-50 print:bg-gray-50 border border-blue-200 print:border-gray-400 rounded-lg print:rounded-none">
        <div className="flex items-start gap-3">
          <div className="text-blue-600 print:text-black text-lg">💡</div>
          <div>
            <h4 className="font-semibold text-blue-900 print:text-black text-sm mb-2">MRN Guidelines:</h4>
            <div className="text-xs text-blue-800 print:text-black space-y-1">
              <div><strong>Kaiser:</strong> Use your specific Kaiser MRN (often starts with zeros)</div>
            </div>
          </div>
        </div>
      </div>

      {/* HIPAA Authorization */}
      <PrintableFormSection title="HIPAA Authorization">
        <div className="col-span-full space-y-4 text-sm print:text-xs">
          <p>
            This form, when completed and signed by you (member or POA), authorizes the use and/or 
            disclosure of your protected health information. The information authorized for release may 
            include information related to HIV/AIDS, mental health, and substance use, unless specified otherwise.
          </p>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 print:gap-6">
            <div>
              <p className="font-semibold">Authorized to disclose:</p>
              <p>Any health care related agency or person providing information for the purpose of applying 
              for the CalAIM CS for Assisted Living Transitions</p>
            </div>
            <div>
              <p className="font-semibold">Authorized to receive:</p>
              <p>Connections Care Home Consultants, LLC</p>
            </div>
          </div>

          <div>
            <p className="font-semibold mb-2">Description of Information to be Disclosed</p>
            <p className="mb-2">The information to be disclosed includes, but is not limited to:</p>
            <ul className="list-disc list-inside space-y-1 ml-4">
              <li>Demographic information (Name, DOB, Social Security Number, Medi-Cal ID)</li>
              <li>Medical history and physical examination reports</li>
              <li>Individual Service Plans (ISP) and Functional Assessments</li>
              <li>Level of Care (LOC) Tier determinations</li>
              <li>Physician orders and medication lists</li>
            </ul>
          </div>

          <div>
            <p className="font-semibold mb-2">Purpose of Disclosure</p>
            <p className="mb-2">This information will be used specifically for:</p>
            <ul className="list-disc list-inside space-y-1 ml-4">
              <li>Determining eligibility for CalAIM Community Supports</li>
              <li>Conducting clinical assessments for tier-level placement</li>
              <li>Facilitating transition and admission into a contracted RCFE/ARF</li>
              <li>Coordinating billing and claims processing between the Facility, Connections, and the MCP</li>
            </ul>
          </div>

          <div className="space-y-2">
            <div>
              <p className="font-semibold">My Rights:</p>
              <p>
                The member (or POA) may revoke this authorization at any time by written notice. Revocation applies
                prospectively and does not affect disclosures already made in reliance on this authorization before
                written revocation is received.
              </p>
            </div>
            <div>
              <p className="font-semibold">Use Limitation:</p>
              <p>
                Information disclosed under this authorization is limited to what is reasonably necessary for program
                eligibility, placement coordination, transition support, and related care/billing coordination.
              </p>
            </div>
          </div>

          <PrintableField
            label="I have read and understood the HIPAA Authorization section"
            value={ackHipaa}
            type="checkbox"
            options={['Yes, I understand and agree']}
            width="full"
          />
        </div>
      </PrintableFormSection>

      {/* Liability Waiver */}
      <PrintableFormSection title="Member/POA Waiver and Release of Liability">
        <div className="col-span-full space-y-4 text-sm print:text-xs">
          <div>
            <p className="font-semibold mb-2">1. Acknowledgment of Independent Entities</p>
            <p>
              The undersigned (Member or Power of Attorney/Legal Authorized Representative) acknowledges that 
              Connections Care Home Consultants LLC (&quot;CONNECTIONS&quot;) is a referral and administrative consultant. 
              I understand that the Residential Care Facilities for the Elderly (RCFE) or Adult Residential 
              Facilities (ARF) referred by CONNECTIONS are independent businesses. They are not owned, operated, 
              managed, or supervised by CONNECTIONS.
            </p>
          </div>

          <div>
            <p className="font-semibold mb-2">2. Assumption of Risk</p>
            <p>
              I understand that placement in a care facility involves inherent risks, including but not limited 
              to medical emergencies, physical injuries, falls, or complications from care. I voluntarily assume 
              all risks associated with the Member&apos;s residency and care at any facility selected, whether or not 
              referred by CONNECTIONS.
            </p>
          </div>

          <div>
            <p className="font-semibold mb-2">3. Release and Waiver of Liability</p>
            <p>
              To the maximum extent permitted by law, I, on behalf of myself, the Member, and our heirs or estate, 
              hereby release, forever discharge, and hold harmless Connections Care Home Consultants LLC, its officers, 
              employees, and agents from any and all liability, claims, and demands of whatever kind or nature, either 
              in law or in equity, which arise or may hereafter arise from the Member&apos;s placement at a facility. This 
              includes, but is not limited to, liability for: Physical Injury or Death, Clinical Care, Safety Issues, 
              or Infections/Illness.
            </p>
          </div>

          <div>
            <p className="font-semibold mb-2">4. Covenant Not to Sue</p>
            <p>
              I agree that I will not initiate any legal action, lawsuit, or administrative claim against CONNECTIONS 
              for damages, injuries, or losses caused by the acts, omissions, or conditions of a third-party care facility. 
              I acknowledge that my sole legal recourse for matters involving the quality of care or physical safety 
              resides against the facility providing the direct care.
            </p>
          </div>

          <div>
            <p className="font-semibold mb-2">5. RN Assessment (ISP) Disclosure</p>
            <p>
              I understand that while a CONNECTIONS RN may perform an Individual Service Plan (ISP) for the purpose 
              of CalAIM tier-level determination, this assessment does not constitute the &quot;management of care.&quot; The 
              facility is solely responsible for creating its own care plan and ensuring the Member&apos;s daily needs 
              and safety are met.
            </p>
          </div>

          <PrintableField
            label="I have read and understood the Waiver and Release of Liability section"
            value={ackLiability}
            type="checkbox"
            options={['Yes, I understand and agree']}
            width="full"
          />
        </div>
      </PrintableFormSection>

      {/* Freedom of Choice */}
      <PrintableFormSection title="Freedom of Choice Waiver">
        <div className="col-span-full space-y-4 text-sm print:text-xs">
          <p>
            I (or my POA) understand I have a choice to receive services in the community. Community Supports 
            for Community Transition are available to help me. I (or my POA) can choose to accept or decline 
            these services.
          </p>
          
          <p>
            If I accept these services, I will receive assistance from Connections Care Home Consultants to 
            move into a community-based setting like an assisted living facility. They will help me find a 
            place, coordinate paperwork, and ensure I am settled in. This will be authorized and paid for by 
            my Managed Care Plan.
          </p>
          
          <p>
            If I decline these services, I am choosing to remain where I am, and I will not receive the 
            transition support services offered by this program at this time.
          </p>

          <PrintableField
            label="I have read and understood the Freedom of Choice Waiver section"
            value={ackFoc}
            type="checkbox"
            options={['Yes, I understand']}
            width="full"
          />

          <div className="mt-6">
            <h4 className="font-semibold mb-3">My Choice:</h4>
            <PrintableField
              label=""
              value={focChoicePrintableValue}
              type="radio"
              options={[
                'I choose to accept Community Supports services for community transition',
                'I choose to decline Community Supports services for community transition'
              ]}
              width="full"
            />
          </div>
        </div>
      </PrintableFormSection>

      {/* Room and Board + SOC */}
      <PrintableFormSection title="Room and Board Commitment & Medi-Cal SOC Determination">
        <div className="col-span-full space-y-4 text-sm print:text-xs">
          <p>
            I understand the member is responsible for paying the RCFE/ARF the room and board portion, while the
            Managed Care Plan pays the assisted living service portion.
          </p>
          <p>I understand Room and Board payment depends on the member&apos;s monthly income.</p>
          <p>
            I acknowledge that inability to pay any room and board portion may impact eligibility for this community
            support program.
          </p>

          <p>
            CalAIM applicants must have a zero Medi-Cal Share of Cost (SOC) before enrollment can proceed. Monthly
            income helps determine if there may be a Medi-Cal Share of Cost (SOC). Generally, a monthly income of more
            than $1,856 (single)/$2,510 (couple) will have a Medi-Cal SOC. These current limits stay in effect until April 1, 2027.
          </p>
          <p className="text-xs text-gray-700 print:text-black">
            If the member&apos;s monthly income is over $1,856, the family should confirm there is no Medi-Cal SOC. For
            example, a Medicare Part B deduction ($209.40 in 2027) can reduce countable income and SOC.
          </p>
          <p className="text-xs text-gray-700 print:text-black">
            Families can go to benefitscal.com to see if there is Medi-Cal SOC.
          </p>
          <p className="text-xs text-gray-700 print:text-black">
            Members who receive less than $1,661.08 in 2027 may be eligible for the Non-Medical Out-of-Home Care (NMOHC)
            payment. The member generally pays the RCFE $1,475 and receives back $186 for personal-needs expenses.
          </p>
          <p className="text-xs text-gray-700 print:text-black">
            Proof of income might need to be furnished as part of this application process (for
            example, an annual award letter or 3 months of bank statements showing Social Security income).
          </p>
          <PrintableField
            label="What is the member's monthly income?"
            value={monthlyIncome}
            required
            width="full"
          />
          <PrintableField
            label="Where is source of member's monthly income?"
            value={incomeSource}
            type="checkbox"
            options={['SSI', 'SSA', 'SSD', 'Other']}
            required
            width="full"
          />
          <PrintableField
            label="I have read and understood the Room and Board Commitment and Medi-Cal SOC Determination sections"
            value={ackRoomAndBoard}
            type="checkbox"
            options={['Yes, I understand and agree']}
            width="full"
          />
          <p>
            For more information about the room and board payment, SOC, or NMOHC, see our program information page:
            https://connectcalaim.com/info/eligibility
          </p>

        </div>
      </PrintableFormSection>

      {/* Signature Section */}
      <div className="mt-12 print:mt-16">
        <h3 className="text-lg font-semibold mb-4">Signature for All Sections</h3>
        <p className="text-sm print:text-xs italic text-gray-600 print:text-black mb-4">
          Under penalty of perjury, the person signing must be either the member or the authorized representative (POA) for the member.
        </p>

        <PrintableField
          label="I am the:"
          value={signerTypePrintableValue}
          type="radio"
          options={['Member', 'Authorized Representative (POA)']}
          width="full"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 print:gap-8 mt-6">
          <PrintableField
            label="Signature (Full Name)"
            value={signerName}
            required
            width="full"
          />
          <PrintableField
            label="Date"
            value={signatureDate}
            required
            width="full"
          />
        </div>
        <div className="mt-2">
          <PrintableField
            label="If authorized representative, what is relationship to member? (if not A/R please put N/A)"
            value={signerRelationship}
            width="full"
          />
        </div>
      </div>
    </PrintableFormLayout>
  );
}