'use client';

import React from 'react';
import { PrintableFormLayout } from './PrintableFormLayout';
import { acronyms } from '@/lib/data';

interface PrintableProgramInfoFormProps {
  applicationId?: string;
  showPrintButton?: boolean;
}

export function PrintableProgramInfoForm({ 
  applicationId,
  showPrintButton = true 
}: PrintableProgramInfoFormProps) {
  return (
    <PrintableFormLayout
      title="CalAIM Program Information & Acknowledgment"
      subtitle="Community Support for Assisted Living Transitions"
      formType="generic"
      applicationData={{ id: applicationId }}
      showPrintButton={showPrintButton}
    >
      {/* Acronym Reference */}
      <div className="col-span-full mb-8 p-4 print:p-6 bg-blue-50 print:bg-white border print:border-black">
        <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
          Quick Reference - Key Terms
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {acronyms.map((acronym) => (
            <div key={acronym.term} className="text-sm print:text-xs">
              <strong className="text-gray-900 print:text-black">{acronym.term}:</strong>{' '}
              <span className="text-gray-700 print:text-black">{acronym.definition}</span>
            </div>
          ))}
        </div>
      </div>

      {/* The Role of Connections */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          The Role of Connections Care Home Consultants
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed">
          For 35 years Connections has helped private paid families find care homes. We are excited to also
          help Medi-Cal members find care home placement as a Community Support partner with managed care plans
          (MCP) for the California Advancing and Innovating Medi-Cal (CalAIM) program. Our role is to assist
          with understanding the program, finding participating facilities, coordinating paperwork and
          assessments, and liaising with your MCP to request authorization for the CS.
        </p>
      </div>

      {/* CalAIM + Community Supports */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          What are CalAIM and Community Supports (CS)?
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed">
          California Advancing and Innovating Medi-Cal (CalAIM) is California&apos;s statewide effort to improve
          Medi-Cal by focusing on whole-person care, reducing health disparities, and better coordinating
          medical and social services through managed care plans.
        </p>
        <p className="mt-3 text-sm print:text-xs text-gray-700 print:text-black leading-relaxed">
          CalAIM has two components: Enhanced Care Management (ECM), which provides ongoing case management for
          members with complex care needs, and Community Supports (CS), optional Medi-Cal services that address
          needs affecting health outcomes. This portal is related to one CS service, Assisted Living Facility Transitions (ALFT),
          which helps eligible members in skilled nursing facilities or in the community who are at risk of
          premature institutionalization transition to assisted living settings.
        </p>
      </div>

      {/* Types of Assisted Living */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Types of Assisted Living (RCFEs/ARFs)
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed mb-4">
          Assisted living--also known as residential care facilities for the elderly (RCFEs) or adult residential
          facilities (ARFs)--comes in various sizes, each offering a different environment. Connections can help
          you find a setting that best suits your needs:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="p-4 print:p-4 bg-gray-50 print:bg-white border print:border-black">
            <h3 className="font-semibold text-gray-900 print:text-black mb-2">Small, Home-Like Settings</h3>
            <p className="text-sm print:text-xs text-gray-700 print:text-black">
              Typically 4-6 bed homes that provide a high staff-to-resident ratio. This environment offers 
              more personalized attention and a quieter, more intimate living experience.
            </p>
          </div>
          <div className="p-4 print:p-4 bg-gray-50 print:bg-white border print:border-black">
            <h3 className="font-semibold text-gray-900 print:text-black mb-2">Large, Community Settings</h3>
            <p className="text-sm print:text-xs text-gray-700 print:text-black">
              Often 100+ bed facilities that feature amenities like group dining rooms, a wide variety of 
              planned activities, and social opportunities. Staff is available as needed to provide care and support.
            </p>
          </div>
        </div>
      </div>

      {/* Medicare vs. Medi-Cal */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Medicare vs. Medi-Cal
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed">
          Medicare is a federal health insurance program mainly for people 65 or older. Medi-Cal is California&apos;s
          Medicaid program for low-income individuals. The CalAIM program is a Medi-Cal benefit.
        </p>
      </div>

      {/* Managed Care Plans */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Managed Care Plans We Work With
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed mb-4">
          Connections is currently contracted with <strong>Kaiser</strong> for the CS for Assisted Living Facility Transitions (ALFT).
        </p>
        <div className="grid grid-cols-1 gap-4">
          <div className="p-4 print:p-4 border print:border-black">
            <h3 className="font-semibold text-gray-900 print:text-black">Kaiser Permanente</h3>
            <p className="text-sm print:text-xs text-gray-700 print:text-black">
              Serving members in various counties in California, including <strong>Los Angeles</strong>, <strong>Sacramento</strong>, <strong>Riverside</strong>, <strong>San Bernardino</strong>, <strong>Ventura</strong>, <strong>San Diego</strong>, and <strong>Orange</strong>, as well as other counties statewide.
            </p>
          </div>
        </div>
      </div>

      {/* Switching to Kaiser */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Switching to Kaiser
        </h2>
        <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
          <p>If you are in another Medi-Cal managed care plan and you would like to work with Connections, you will need to switch.</p>
          <p>You can change your health plan by contacting <a href="https://www.healthcareoptions.dhcs.ca.gov/en/enroll" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-black hover:underline">California Health Care Options</a> at 1-800-430-4263 or visiting their website.</p>
          <p>Generally, changes made by the end of the month are effective on the first day of the following month.</p>
        </div>
      </div>

      {/* SNF Diversion and SNF Transition */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Skilled Nursing Facility (SNF) Diversion and Skilled Nursing Facility (SNF) Transition
        </h2>
        <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
          <p>SNF Diversion and SNF Transition both help a member move to assisted living, an RCFE or ARF. The difference is where the member is coming from.</p>
          <p><strong>SNF Transition:</strong> SNF Transition is for a member transferring from a skilled nursing facility to assisted living. The member has resided in a SNF for at least 60 consecutive days. Those days may combine Medicare and Medi-Cal stays, including back-and-forth stays between the SNF and a hospital. A member recently discharged from a SNF after that 60-day stay is also considered SNF Transition.</p>
          <p><strong>SNF Diversion:</strong> SNF Diversion is for a member transferring to assisted living from home, a hospital, assisted living, or another community setting.</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Interested in remaining in the community; and</li>
            <li>Is able to safely reside in an RCFE with appropriate and cost-effective supports and services; and</li>
            <li>Must be currently at medically necessary SNF level of care: for example, require substantial help with activities of daily living (help with dressing, bathing, incontinence, etc.) or be at risk of premature institutionalization; and meet the criteria to receive those services in an RCFE or ARF.</li>
          </ul>
          <p>Without this support, the member would need to reside in a SNF. A hospital stay or a short-term SNF rehab stay is considered under SNF Diversion when the member otherwise meets the diversion rules.</p>
        </div>
      </div>

      {/* SNF Diversion Eligibility Requirements */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          SNF Diversion Eligibility Requirements
        </h2>
        <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
          <p>As of January, 2027, the state has imposed stricter SNF Diversion eligibility requirements.</p>
          <p className="font-semibold">Stricter rules on existing community and home supports</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>IHSS exhaustion: If the member lives in a private home or subsidized housing, the referral must document that authorized or available In-Home Supportive Services (IHSS) cannot reliably meet Activities of Daily Living (ADL) or Instrumental Activities of Daily Living (IADL) needs, making it unsafe to remain at home.</li>
            <li>Change in circumstance for current ALF residents: A member already living in an RCFE or ARF cannot qualify only by meeting the general nursing facility level of care. The care team must document a new change in circumstance or medical condition that puts the member at imminent 90-day risk of SNF admission without ALFT funding.</li>
          </ul>
          <p className="font-semibold">Tighter clinical documentation by the care team</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>No self-attestation for risk: The 90-day imminent risk of SNF admission cannot be based only on a family or member request. It must be substantiated in medical records by the member’s health care team.</li>
            <li>Short-term facility stays: A member in an acute hospital or short-term post-acute SNF rehab stay is not automatically treated as diversion. The member must still meet every community-diversion risk trigger, such as documented home care failure or functional decline, to be considered outside the standard 60-day SNF residency rule, as attested by the care team (for example, a doctor).</li>
          </ul>
          <p>Every SNF Diversion application must include a Documented Change in Circumstance or Medical Condition form. A care professional, such as the primary physician or hospice nurse, must complete and sign this form. Family members and RCFE or ARF administrators cannot complete it.</p>
        </div>
      </div>

      {/* Benefitscal.com */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Benefitscal.com
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed">
          A one stop shop to apply and review Medi-Cal benefits including possible share of cost information
          and to add for the member an authorized representative/power of attorney.
        </p>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed mt-2">
          Visit{' '}
          <a href="https://www.benefitscal.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-black hover:underline">
            www.benefitscal.com
          </a>{' '}
          for current SOC verification and more information.
        </p>
      </div>

      {/* NMOHC */}
      <div className="col-span-full mb-8 p-4 print:p-6 bg-cyan-50 print:bg-white border print:border-black">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4">
          Non-Medical Out-of-Home Care (NMOHC) Payment
        </h2>
        <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
          <p>
            NMOHC is a payment supplement that boosts a person&apos;s monthly SSI check because they live in a
            licensed assisted living home rather than an apartment or house.
          </p>
          <p>
            In California, if a person lives in a Residential Care Facility for the Elderly (RCFE), the state
            recognizes that costs are much higher than someone living independently. To help cover this, the person
            moves from the &quot;Independent Living&quot; rate to the &quot;NMOHC&quot; rate.
          </p>
          <p>
            <strong>1. Confirm Financial Eligibility (The &quot;Paper&quot; Test)</strong>
          </p>
          <p>
            Since NMOHC is part of the SSI program, you can verify the financial requirements now.
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Income: For 2027, total &quot;countable&quot; monthly income must be less than $1,661.07.</li>
            <li>Assets: For 2027, an individual must have less than $2,000 in countable resources ($3,000 for a couple).</li>
            <li>Note: One car and the primary home are usually excluded from this limit.</li>
          </ul>
          <p>
            <strong>2. Verification with Social Security (The &quot;Pre-Move&quot; Call)</strong>
          </p>
          <p>
            Visit a local Social Security office in person for a living arrangement interview to confirm NMOHC
            eligibility and the supplement amount.
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Tell them the person plans to move into a licensed RCFE.</li>
            <li>Ask for the new SSI payment calculation based on the 2027 NMOHC rate.</li>
          </ul>
          <p>
            <strong>3. Program Information Pathways</strong>
          </p>
          <p>
            <strong>Supplemental Security Income (SSI)</strong>
          </p>
          <p>
            This is the most direct pathway. If the member already receives SSI, the monthly payment is automatically
            bumped up to the NMOHC rate (approximately $1,661.07 in 2027) once they move into a licensed Residential
            Care Facility for the Elderly (RCFE). Of this amount, the member typically keeps a small Personal Needs
            Allowance ($186), and the remainder is paid to the facility for room and board.
          </p>
          <p>
            <strong>Social Security Administration (SSA) and SSDI</strong>
          </p>
          <p>
            If the member&apos;s primary income is SSA (Retirement) or SSDI (Disability), they can still access the
            NMOHC pathway, provided monthly income is lower than the current NMOHC rate.
          </p>
          <p>
            <strong>The &quot;Gap&quot; strategy</strong>
          </p>
          <p>
            If the SSDI/SSA check is, for example, $1,200, it is higher than the standard SSI limit, but lower than
            the NMOHC rate ($1,661.07).
          </p>
          <p>
            <strong>How it works</strong>
          </p>
          <p>
            Once the member moves into assisted living, SSA considers the NMOHC rate as the new income ceiling.
            Because a $1,200 income is below that ceiling, the member may become eligible for a small SSI supplement.
            This technical SSI eligibility then triggers the full NMOHC rate for the facility.
          </p>
        </div>
      </div>

      {/* Room and Board / Assisted Living Payments */}
      <div className="col-span-full mb-8 p-4 print:p-6 bg-yellow-50 print:bg-white border print:border-black">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4">
          &quot;Room and Board&quot; and &quot;Assisted Living&quot; Payments
        </h2>
        <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
          <p>
            The MCP member is responsible for paying the RCFE the &apos;room and board&apos; portion and the MCP is
            responsible for paying the RCFE the &apos;assisted living&apos; portion.
          </p>
          <p>
            For members eligible for SSI/SSP and the 2027 Non-Medical Out of Home Care payment (NMOHC), SSI/SSP is bumped up to $1,661.07. The member usually retains $186 for personal needs expenses and the RCFE receives the $1,475.07 balance as payment for &quot;room and board&quot;. Also, members eligible for the NMOHC will pay at least $1,475.07 to the RCFE. Members who receive more than this amount can pay more for &apos;room and board&apos; for a private room or to open up RCFEs in more expensive areas.
          </p>
          <p>
            Members not eligible for the NMOHC will still have a &apos;room and board&apos; obligation but the amount could be flexible depending on the RCFE and the assessed tiered level.
          </p>
          <p>
            Members who cannot pay any room and board portion usually are not eligible for the CS since program requirements mandate a &apos;room and board&apos; payment from the member (or their family).
          </p>
          <p>
            Working with CalAIM is at the discretion of the RCFEs. Many RCFEs, especially in more expensive areas, most likely will not participate in CalAIM. Families looking to place members in expensive real estate areas should have the realistic expectation that CalAIM RCFEs might only be located in more affordable areas.
          </p>
          <p>
            The &quot;assisted living&quot; payment paid by the MCP is a fixed rate based on level of care but may not
            align with market rate in certain counties or for all RCFEs. Supplementing the &quot;room and board&quot; to
            arrive at market rate is at the discretion of the families.
          </p>
        </div>
      </div>

      {/* Share of Cost */}
      <div className="col-span-full mb-8 p-4 print:p-6 bg-red-50 print:bg-white border print:border-black">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4">
          Share of Cost (SOC)
        </h2>
        <div className="space-y-4 text-sm print:text-xs text-gray-700 print:text-black">
          <p className="font-semibold text-red-700 print:text-black">
            Members cannot apply for CalAIM with a SOC. It must be eliminated before becoming eligible to apply for CalAIM.
          </p>
          <p>
            A Share of Cost (SOC) is like a monthly deductible for Medi-Cal. It is the amount of money you may
            have to pay each month toward medical-related services or supplies before your Medi-Cal coverage begins to pay.
          </p>
          <p>
            This usually happens when income is above the limit for free Medi-Cal but the person still qualifies for the program.
          </p>
          <p>
            For information on reducing SOC, visit{' '}
            <a href="https://canhr.org/understanding-the-share-of-cost-for-medi-cal/" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-black hover:underline">
              canhr.org/understanding-the-share-of-cost-for-medi-cal
            </a>{' '}
            or contact your county case worker.
          </p>
          <div className="mt-4 rounded border border-zinc-300 bg-white p-3">
            <h3 className="text-base font-semibold text-gray-900 print:text-black">
              Eliminating Medi-Cal Share of Cost: The Key to CalAIM
            </h3>
            <div className="mt-2 space-y-2">
              <p>
                If you have Medi-Cal with a Share of Cost, you may be missing out on life-changing benefits.
                Programs like CalAIM (which provides care coordination and placement in residential care homes)
                generally require members to have <strong>Full-Scope, $0 Share of Cost</strong> Medi-Cal.
              </p>
              <p>
                For many seniors and disabled individuals, a monthly income above <strong>$1,856</strong> for a single person, or <strong>$2,510</strong> for a couple,
                triggers a high Share of Cost. These current limits stay in effect until the 2027 federal poverty levels take effect on April 1, 2027. However, California&apos;s <strong>250% Working Disabled Program (WDP)</strong> offers
                a legal way to eliminate that cost and keep more of your money.
              </p>
            </div>

            <h4 className="mt-3 font-semibold text-gray-900 print:text-black">How the 250% Working Disabled Program Works</h4>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li><strong>Higher income allowed:</strong> countable net income must be under 250% of the Federal Poverty Level, about <strong>$3,325</strong> per month for a single person and <strong>$4,510</strong> for a couple, with a <strong>$0 monthly premium</strong> and <strong>$0 Share of Cost</strong>. These 2026 limits stay in effect through March 31, 2027. DHCS applies the 2027 poverty-level rates to this program on April 1, 2027. The 2027 Social Security cost-of-living increase is disregarded for Working Disabled Program eligibility until that date.</li>
              <li><strong>Broad definition of &quot;work&quot;:</strong> no traditional full-time job required. &quot;Working&quot; can include part-time tasks like pet sitting, consulting for a neighbor, or even recycling. No minimum hours or minimum pay required.</li>
              <li><strong>Income protection:</strong> most disability-related income, including Social Security Disability/SSDI or private disability, is not counted toward the limit. Even if SSDI converted to Social Security Retirement, it may still be exempt. Other unearned income, such as a pension, must stay below the 2027 SSI/SSP independent-living standard of <strong>$1,268.94</strong>.</li>
              <li><strong>Asset limit:</strong> countable assets must be under <strong>$130,000</strong> for an individual and <strong>$195,000</strong> for a couple through at least June 30, 2027. A lower limit of $21,000 for an individual and $31,000 for a couple is scheduled no sooner than July 1, 2027.</li>
              <li><strong>CalAIM ready:</strong> once Share of Cost is $0, you can qualify for CalAIM services, including Enhanced Care Management and Community Supports for care home placement.</li>
            </ul>
            <h4 className="mt-4 font-semibold text-gray-900 print:text-black">To switch from a Share of Cost plan</h4>
            <p className="mt-1">You do not need a brand-new Medi-Cal application. Take these steps with your county office:</p>
            <ol className="mt-1 list-decimal pl-5 space-y-1">
              <li><strong>Gather proof of work.</strong> A paystub, self-employment records, or a signed and dated note from a friend, neighbor, or relative stating what work you did for them and how much they paid you is enough.</li>
              <li><strong>Confirm the income and asset limits above.</strong> Countable net income must stay under the current 250% limit, other unearned income must stay under $1,268.94, and countable assets must stay under $130,000 for an individual.</li>
              <li><strong>Contact your county Medi-Cal worker.</strong> Call your local county social services office, log into <a href="https://www.benefitscal.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-black hover:underline">BenefitsCal</a>, or visit an office in person and say: <strong>&quot;I have a disability, I am working, and I want to be evaluated for the 250% Working Disabled Program to eliminate my Share of Cost.&quot;</strong></li>
              <li><strong>Submit your work proof.</strong> Upload the paystub or signed work letter through BenefitsCal, mail it, or drop it off at your county office. If you need help getting the county to process the change, call the DHCS Working Disabled Program Support Unit at (916) 445-9891.</li>
            </ol>

            <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Additional SOC Reduction Strategies (County Eligibility Process)</h4>
            <div className="mt-2 space-y-3">
              <div>
                <p className="font-semibold text-gray-900 print:text-black">1. The &quot;Excess Income&quot; Room and Board Adjustment</p>
                <p>Under California law (and often reflected in RCFE admission agreements), there is a distinction between what an SSI recipient pays and what a private-pay or high-income resident pays.</p>
                <ul className="mt-1 list-disc pl-5 space-y-1">
                  <li><strong>The SSI Rate Cap:</strong> for residents on SSI, room and board is strictly capped (around $1,475.07 for 2027).</li>
                  <li><strong>The Non-SSI Exception:</strong> if a member has income other than SSI, the facility may charge the basic room and board amount plus additional contract-based charges.</li>
                  <li><strong>The Strategy:</strong> increasing room and board obligations on the admission agreement (minus the $186 personal needs allowance) may reduce countable income.</li>
                  <li><strong>Practical rule of thumb:</strong> paying about 90% of monthly income toward room and board can eliminate SOC. This method can only be implemented once the member has moved into assisted living.</li>
                </ul>
              </div>
              <div>
                <p className="font-semibold text-gray-900 print:text-black">2. Purchase Supplemental Insurance (Often the Cleanest Fix)</p>
                <p>Lower gross countable income before SOC calculation by documenting deductible premiums and insurance deductions.</p>
                <ul className="mt-1 list-disc pl-5 space-y-1">
                  <li><strong>Dental/Vision/Health premiums:</strong> monthly premiums are deductible by the county.</li>
                  <li><strong>Medicare Part B/D:</strong> ensure all premiums are captured by the county eligibility worker. The 2027 Medicare Part B premium is $209.40.</li>
                </ul>
              </div>
              <div>
                <p className="font-semibold text-gray-900 print:text-black">3. Use Spousal Impoverishment Protections (HCBS Waiver)</p>
                <p>Married couples or registered domestic partners may reduce SOC by applying HCBS spousal protections.</p>
                <ul className="mt-1 list-disc pl-5 space-y-1">
                  <li><strong>Spousal deeming protection:</strong> the community spouse&apos;s income is excluded; SOC is based on the applicant spouse&apos;s countable income.</li>
                  <li><strong>MMMNA allocation:</strong> if the community spouse&apos;s income is below <strong>$4,218</strong> (2027 MMMNA), income can be allocated to reach that floor. The 2027 community spouse resource allowance is $168,720.</li>
                  <li><strong>SOC outcome:</strong> once county staff apply these protections correctly, SOC is often lowered substantially and may be reduced to $0.</li>
                </ul>
              </div>
            </div>
            <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Summary of Where to Go</h4>
            <p className="mt-1">
              Take the following to the <strong>County Social Services Eligibility Worker</strong> (not the health plan):
            </p>
            <ul className="mt-1 list-disc pl-5 space-y-1">
              <li><strong>Revised admission agreement:</strong> showing higher room and board obligation up to available income.</li>
              <li><strong>Insurance proof:</strong> monthly supplemental premium documentation.</li>
            </ul>
            <div className="mt-2 rounded border border-cyan-300 bg-cyan-50 p-2">
              <strong>Crucial note:</strong> once county deductions are entered and the case reflects zero SOC, the CalAIM managed care plan typically sees eligibility updates in about 24-48 hours.
            </div>
            <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Who to Contact for Help</h4>
            <div className="mt-2 space-y-2">
              <p><strong>1. HICAP (Health Insurance Counseling &amp; Advocacy Program)</strong><br />Free, unbiased counseling on Medicare and Medi-Cal. Experts at the Working Disabled Program.<br /><strong>Phone:</strong> 1-800-434-0222<br /><strong>Website:</strong> aging.ca.gov/hicap</p>
              <p><strong>2. Health Consumer Alliance (HCA)</strong><br />Free legal assistance for Californians struggling with Medi-Cal eligibility or high Share of Cost.<br /><strong>Phone:</strong> 1-888-804-3536<br /><strong>Website:</strong> healthconsumer.org</p>
              <p><strong>3. Your Local County Social Services (DPSS)</strong><br />Use the switch steps above to call, visit, or contact your local county eligibility worker through BenefitsCal.com. Ask for an evaluation for the 250% Working Disabled Program.</p>
              <p><strong>4. DHCS Working Disabled Program Support Unit</strong><br />Call if you need help getting the county to process the change from Share of Cost to the 250% Working Disabled Program.<br /><strong>Phone:</strong> (916) 445-9891</p>
            </div>
          </div>
        </div>
      </div>

      {/* Individual Service Plan */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          Individual Service Plan (ISP)
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black leading-relaxed">
          An Individual Service Plan (ISP) is a comprehensive assessment conducted by the Managed Care Plan&apos;s 
          (MCP) clinical team to determine the member&apos;s care needs and to approve them for the program. The 
          ISP assessment is a critical step for getting the MCP&apos;s authorization. The ISP is done 
          in person by a Connections&apos; MSW/RN to administer a tool to 
          determine level of care (the amount the MCP will pay for the &apos;assisted living&apos; portion). 
          The tiered level is determined by Kaiser.
        </p>
      </div>

      {/* CalAIM Turnaround Time */}
      <div className="col-span-full mb-8">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4 pb-2 border-b print:border-black">
          CalAIM Turnaround Time
        </h2>
        <p className="font-semibold text-sm print:text-xs text-gray-900 print:text-black">For Kaiser (4-8 weeks):</p>
        <ol className="list-decimal pl-5 mt-2 space-y-1 text-sm print:text-xs text-gray-700 print:text-black">
          <li>Compile required documents &amp; Request Authorization.</li>
          <li>Receive authorization determination.</li>
          <li>If approved, send RN (or MSW with RN sign off) to do in-person visit with ISP tool.</li>
          <li>Send ISP tool to Kaiser for tier level.</li>
          <li>Receive tier level and recommend RCFEs to family.</li>
          <li>Once RCFE is selected sent RCFE to Kaiser for contracting and when RCFE receives Kaiser contract member can move into the RCFE.</li>
        </ol>
      </div>

      {/* Next Steps: The Application */}
      <div className="col-span-full mb-8 p-4 print:p-6 bg-green-50 print:bg-white border print:border-black">
        <h2 className="text-xl font-semibold text-gray-900 print:text-black mb-4">
          Next Steps: The Application
        </h2>
        <p className="text-sm print:text-xs text-gray-700 print:text-black">
          The next section is for filling out the CS Summary Form. This is the core of your application.
        </p>
        <p className="mt-2 text-sm print:text-xs text-gray-700 print:text-black">
          Kaiser turnaround is typically 4-8 weeks.
        </p>
        <p className="mt-2 text-sm print:text-xs text-gray-700 print:text-black">
          Based on the selections you make in the summary form (like the pathway), a personalized list of other required documents will be generated for you to upload.
        </p>
      </div>
    </PrintableFormLayout>
  );
}