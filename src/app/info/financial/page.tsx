'use client';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { PublicHeader } from '@/components/PublicHeader';
import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { GlossaryDialog } from '@/components/GlossaryDialog';

const infoSections = [
  {
    title: 'Share of Cost (SOC)',
    content: [
      'Members cannot apply for CalAIM with a SOC. It must be eliminated before becoming eligible to apply for CalAIM.',
      "A Share of Cost (SOC) is like a monthly deductible for Medi-Cal. It's the amount of money you may have to pay each month towards medical-related services or supplies before your Medi-Cal coverage begins to pay.",
      'This happens when your income is above the limit for free Medi-Cal but you still qualify for the program.',
      <>Read more about eliminating share of cost at the <a href="https://canhr.org/understanding-the-share-of-cost-for-medi-cal/" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">California Advocates for Nursing Home Reform (CANHR)</a>.</>,
      <div key="soc-wdp" className="mt-4 not-prose rounded-lg border border-border bg-slate-50 p-4">
        <div className="text-base font-semibold text-gray-900">
          Eliminating Medi-Cal Share of Cost: The Key to CalAIM
        </div>
        <div className="mt-2 space-y-3 text-sm text-gray-700 leading-relaxed">
          <p>
            If you have Medi-Cal with a Share of Cost, you may be missing out on life-changing benefits. Programs like CalAIM
            (which provides care coordination and placement in residential care homes) generally require members to have{' '}
            <span className="font-semibold">Full-Scope, $0 Share of Cost</span> Medi-Cal.
          </p>
          <p>
            For many seniors and disabled individuals, a monthly income above <span className="font-semibold">$1,856</span> for a single
            person, or <span className="font-semibold">$2,510</span> for a couple, triggers a high Share of Cost. These current limits stay
            in effect until the 2027 federal poverty levels take effect on April 1, 2027. However, California&apos;s{' '}
            <span className="font-semibold">250% Working Disabled Program (WDP)</span> offers a legal way to eliminate that cost and keep
            more of your money.
          </p>
        </div>

        <div className="mt-4 font-semibold text-gray-900">How the 250% Working Disabled Program Works</div>
        <ul className="mt-2 list-disc pl-5 space-y-2 text-sm text-gray-700">
          <li>
            <span className="font-semibold">Higher income allowed</span>: countable net income must be under 250% of the Federal Poverty Level,
            about <span className="font-semibold">$3,325</span> per month for a single person and{' '}
            <span className="font-semibold">$4,510</span> for a couple, with a{' '}
            <span className="font-semibold">$0 monthly premium</span> and <span className="font-semibold">$0 Share of Cost</span>. These 2026
            limits stay in effect through March 31, 2027. DHCS applies the 2027 poverty-level rates to this program on April 1, 2027. The
            2027 Social Security cost-of-living increase is disregarded for Working Disabled Program eligibility until that date.
          </li>
          <li>
            <span className="font-semibold">Broad definition of &quot;work&quot;</span>: no traditional full-time job required. &quot;Working&quot; can include
            part-time tasks like pet sitting, consulting for a neighbor, or even recycling. No minimum hours or minimum pay required.
          </li>
          <li>
            <span className="font-semibold">Income protection</span>: most disability-related income, including Social Security Disability/SSDI or
            private disability, is not counted toward the limit. Even if SSDI converted to Social Security Retirement, it may still be exempt.
            Other unearned income, such as a pension, must stay below the 2027 SSI/SSP independent-living standard of{' '}
            <span className="font-semibold">$1,268.94</span>.
          </li>
          <li>
            <span className="font-semibold">Asset limit</span>: countable assets must be under{' '}
            <span className="font-semibold">$130,000</span> for an individual and <span className="font-semibold">$195,000</span> for a couple
            through at least June 30, 2027. A lower limit of $21,000 for an individual and $31,000 for a couple is scheduled no sooner than
            July 1, 2027.
          </li>
          <li>
            <span className="font-semibold">CalAIM ready</span>: once Share of Cost is $0, you can qualify for CalAIM services, including Enhanced
            Care Management and Community Supports for care home placement.
          </li>
        </ul>

        <div className="mt-5 font-semibold text-gray-900">To switch from a Share of Cost plan</div>
        <div className="mt-2 text-sm text-gray-700 leading-relaxed">
          You do not need a brand-new Medi-Cal application. Take these steps with your county office:
        </div>
        <ol className="mt-2 list-decimal pl-5 space-y-2 text-sm text-gray-700">
          <li>
            <span className="font-semibold">Gather proof of work.</span> A paystub, self-employment records, or a signed and dated note from a
            friend, neighbor, or relative stating what work you did for them and how much they paid you is enough.
          </li>
          <li>
            <span className="font-semibold">Confirm the income and asset limits above.</span> Countable net income must stay under the current
            250% limit, other unearned income must stay under $1,268.94, and countable assets must stay under $130,000 for an individual.
          </li>
          <li>
            <span className="font-semibold">Contact your county Medi-Cal worker.</span> Call your local county social services office, log into{' '}
            <a className="text-primary hover:underline" href="https://www.benefitscal.com" target="_blank" rel="noopener noreferrer">
              BenefitsCal
            </a>
            , or visit an office in person and say:{' '}
            <span className="font-semibold">
              &quot;I have a disability, I am working, and I want to be evaluated for the 250% Working Disabled Program to eliminate my Share of Cost.&quot;
            </span>
          </li>
          <li>
            <span className="font-semibold">Submit your work proof.</span> Upload the paystub or signed work letter through BenefitsCal, mail it,
            or drop it off at your county office. If you need help getting the county to process the change, call the DHCS Working Disabled
            Program Support Unit at{' '}
            <a className="text-primary hover:underline" href="tel:19164459891">(916) 445-9891</a>.
          </li>
        </ol>

        <div className="mt-5 font-semibold text-gray-900">Additional SOC Reduction Strategies (County Eligibility Process)</div>
        <div className="mt-2 space-y-3 text-sm text-gray-700 leading-relaxed">
          <div>
            <div className="font-semibold text-gray-900">1. The &quot;Excess Income&quot; Room and Board Adjustment</div>
            <div>
              Under California law (and often reflected in RCFE admission agreements), there is a distinction
              between what an SSI recipient pays and what a private-pay or high-income resident pays.
            </div>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>
                <span className="font-semibold">The SSI Rate Cap:</span> for residents on SSI, room and board is
                strictly capped (around $1,475.07 for 2027).
              </li>
              <li>
                <span className="font-semibold">The Non-SSI Exception:</span> if a member has income other than
                SSI, the facility may charge the basic room and board amount plus additional contract-based charges.
              </li>
              <li>
                <span className="font-semibold">The Strategy:</span> increasing room and board obligations on the
                admission agreement (minus the $186 personal needs allowance) may reduce countable income.
              </li>
              <li>
                <span className="font-semibold">Practical rule of thumb:</span> paying about 90% of monthly income
                toward room and board can eliminate SOC. This method can only be implemented once the member has moved
                into assisted living.
              </li>
            </ul>
          </div>

          <div>
            <div className="font-semibold text-gray-900">2. Purchase Supplemental Insurance (Often the Cleanest Fix)</div>
            <div>
              Lower gross countable income before SOC calculation by documenting deductible premiums and insurance
              deductions.
            </div>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>
                <span className="font-semibold">Dental/Vision/Health premiums:</span> monthly premiums are
                deductible by the county.
              </li>
              <li>
                <span className="font-semibold">Medicare Part B/D:</span> ensure all premiums are captured by the
                county eligibility worker. The 2027 Medicare Part B premium is $209.40.
              </li>
            </ul>
          </div>

          <div>
            <div className="font-semibold text-gray-900">3. Use Spousal Impoverishment Protections (HCBS Waiver)</div>
            <div>
              Married couples or registered domestic partners may reduce SOC by applying HCBS spousal protections.
            </div>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>
                <span className="font-semibold">Spousal deeming protection:</span> the community spouse&apos;s income is excluded; SOC is based on the applicant spouse&apos;s countable income.
              </li>
              <li>
                <span className="font-semibold">MMMNA allocation:</span> if the community spouse&apos;s income is below <span className="font-semibold">$4,218</span> (2027 MMMNA), income can be allocated to reach that floor. The 2027 community spouse resource allowance is $168,720.
              </li>
              <li>
                <span className="font-semibold">SOC outcome:</span> once county staff apply these protections correctly, SOC is often lowered substantially and may be reduced to $0.
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-4 font-semibold text-gray-900">Summary of Where to Go</div>
        <div className="mt-2 text-sm text-gray-700 leading-relaxed">
          Take the following to the <span className="font-semibold">County Social Services Eligibility Worker</span>{' '}
          (not the health plan):
        </div>
        <ul className="mt-2 list-disc pl-5 space-y-1 text-sm text-gray-700">
          <li>
            <span className="font-semibold">Revised admission agreement:</span> showing higher room and board
            obligation up to available income.
          </li>
          <li>
            <span className="font-semibold">Insurance proof:</span> monthly supplemental premium documentation.
          </li>
        </ul>
        <div className="mt-3 rounded border border-cyan-300 bg-cyan-50 p-3 text-sm text-gray-700">
          <span className="font-semibold">Crucial note:</span> once county deductions are entered and the case
          reflects zero SOC, the CalAIM managed care plan typically sees eligibility updates in about 24-48 hours.
        </div>

        <div className="mt-4 font-semibold text-gray-900">Who to Contact for Help</div>
        <div className="mt-2 space-y-3 text-sm text-gray-700 leading-relaxed">
          <div>
            <div className="font-semibold text-gray-900">1. HICAP (Health Insurance Counseling &amp; Advocacy Program)</div>
            <div>Free, unbiased counseling on Medicare and Medi-Cal. Experts at the Working Disabled Program.</div>
            <div>
              <span className="font-semibold">Phone:</span>{' '}
              <a className="text-primary hover:underline" href="tel:18004340222">1-800-434-0222</a>
            </div>
            <div>
              <span className="font-semibold">Website:</span>{' '}
              <a className="text-primary hover:underline" href="https://aging.ca.gov/hicap" target="_blank" rel="noopener noreferrer">
                aging.ca.gov/hicap
              </a>
            </div>
          </div>

          <div>
            <div className="font-semibold text-gray-900">2. Health Consumer Alliance (HCA)</div>
            <div>Free legal assistance for Californians struggling with Medi-Cal eligibility or high Share of Cost.</div>
            <div>
              <span className="font-semibold">Phone:</span>{' '}
              <a className="text-primary hover:underline" href="tel:18888043536">1-888-804-3536</a>
            </div>
            <div>
              <span className="font-semibold">Website:</span>{' '}
              <a className="text-primary hover:underline" href="https://healthconsumer.org" target="_blank" rel="noopener noreferrer">
                healthconsumer.org
              </a>
            </div>
          </div>

          <div>
            <div className="font-semibold text-gray-900">3. Your Local County Social Services (DPSS)</div>
            <div>
              Use the switch steps above to call, visit, or contact your local county eligibility worker through{' '}
              <a className="text-primary hover:underline" href="https://www.benefitscal.com" target="_blank" rel="noopener noreferrer">
                BenefitsCal.com
              </a>
              . Ask for an evaluation for the 250% Working Disabled Program.
            </div>
          </div>

          <div>
            <div className="font-semibold text-gray-900">4. DHCS Working Disabled Program Support Unit</div>
            <div>Call if you need help getting the county to process the change from Share of Cost to the 250% Working Disabled Program.</div>
            <div>
              <span className="font-semibold">Phone:</span>{' '}
              <a className="text-primary hover:underline" href="tel:19164459891">(916) 445-9891</a>
            </div>
          </div>
        </div>
      </div>,
    ],
  },
];

export default function InfoFinancialPage() {
  const orderedInfoSections = [infoSections[0]];

  return (
    <>
      <PublicHeader />
      <main className="flex-grow">
        <div className="container mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
          <div className="mb-10">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              Program Information Page 4
            </h1>
            <div className="mt-4">
              <GlossaryDialog />
            </div>
          </div>

          {orderedInfoSections.map((section, index) => (
            <Card key={index} className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-xl sm:text-2xl">{section.title}</CardTitle>
              </CardHeader>
              <CardContent className="prose prose-sm max-w-none text-gray-700">
                {section.content.map((paragraph, pIndex) => (
                  <div key={pIndex} className="mb-4 last:mb-0">
                    {paragraph}
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
          <div className="mt-8 w-full border-t pt-4">
            <div className="text-left mb-2">
              <span className="text-sm text-muted-foreground">Page 4 of 5</span>
            </div>
            <div className="flex items-center justify-between">
              <Link href="/info/payments" className="text-sm font-medium text-primary hover:underline">
                <ArrowLeft className="mr-1 h-4 w-4 inline" /> Previous
              </Link>
              <Link href="/info/eligibility" className="text-sm font-medium text-primary hover:underline">
                Next <ArrowRight className="ml-1 h-4 w-4 inline" />
              </Link>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
