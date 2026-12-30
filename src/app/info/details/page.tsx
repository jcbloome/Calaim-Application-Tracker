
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
import {
  SNF_DIVERSION_BASE_REQUIREMENTS,
  SNF_DIVERSION_CLINICAL_CRITERIA,
  SNF_DIVERSION_ELIGIBILITY_CRITERIA_INTRO,
  SNF_DIVERSION_HOME_SUPPORT_CRITERIA,
  SNF_DIVERSION_PATHWAY_FIRST_SENTENCE,
  SNF_DIVERSION_PATHWAY_REST,
  SNF_PATHWAY_DIFFERENCE_INTRO,
  SNF_TRANSITION_PATHWAY_EXPLANATION,
} from '@/app/forms/cs-summary-form/snf-diversion-criteria';

const infoSections = [
  {
    title: 'Managed Care Plans We Work With',
    content: [
      'Connections is currently contracted with Kaiser for the CS for Assisted Living Facility Transitions (ALFT).',
    ],
    list: [
      <>Kaiser: Serving members in various counties in California, including <strong>Los Angeles</strong>, <strong>Sacramento</strong>, <strong>Riverside</strong>, <strong>San Bernardino</strong>, <strong>Ventura</strong>, <strong>San Diego</strong>, and <strong>Orange</strong>, as well as other counties statewide.</>,
    ],
  },
  {
    title: 'Switching to Kaiser',
    content: [
      'If you are in another Medi-Cal managed care plan and you would like to work with Connections, you will need to switch.',
      <>You can change your health plan by contacting <a href="https://www.healthcareoptions.dhcs.ca.gov/en/enroll" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">California Health Care Options</a> at 1-800-430-4263 or visiting their website.</>,
      'Generally, changes made by the end of the month are effective on the first day of the following month.',
    ],
  },
  {
    title: 'Skilled Nursing Facility (SNF) Diversion and Skilled Nursing Facility (SNF) Transition',
    content: [
      SNF_PATHWAY_DIFFERENCE_INTRO,
      <p key="snf-transition-pathway">
        <strong>SNF Transition:</strong> {SNF_TRANSITION_PATHWAY_EXPLANATION}
      </p>,
      <div key="snf-diversion-pathway" className="space-y-2">
        <p>
          <strong>SNF Diversion:</strong> {SNF_DIVERSION_PATHWAY_FIRST_SENTENCE}
        </p>
        <ul className="list-disc pl-5 space-y-2">
          {SNF_DIVERSION_BASE_REQUIREMENTS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>{SNF_DIVERSION_PATHWAY_REST}</p>
      </div>,
    ],
  },
  {
    title: 'SNF Diversion Eligibility Requirements',
    content: [
      SNF_DIVERSION_ELIGIBILITY_CRITERIA_INTRO,
      <div key="diversion-home" className="space-y-2">
        <p className="font-semibold">Stricter rules on existing community and home supports</p>
        <ul className="list-disc pl-5 space-y-2">
          {SNF_DIVERSION_HOME_SUPPORT_CRITERIA.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>,
      <div key="diversion-clinical" className="space-y-2">
        <p className="font-semibold">Tighter clinical documentation by the care team</p>
        <ul className="list-disc pl-5 space-y-2">
          {SNF_DIVERSION_CLINICAL_CRITERIA.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>,
      'Every SNF Diversion application must include a Documented Change in Circumstance or Medical Condition form. A care professional, such as the primary physician or hospice nurse, must complete and sign this form. Family members and RCFE or ARF administrators cannot complete it.',
    ],
  },
];


export default function InfoDetailsPage() {
  return (
    <>
      <PublicHeader />
      <main className="flex-grow container mx-auto px-4 py-8 sm:px-6">
        <div className="max-w-4xl mx-auto space-y-6">
            <div className="mb-10">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                Program Information Page 2
              </h1>
              <div className="mt-4">
                <GlossaryDialog />
              </div>
            </div>

            {infoSections.map((section, index) => (
                <Card
                  key={index}
                  id={section.title === 'SNF Diversion Eligibility Requirements' ? 'snf-diversion-eligibility' : undefined}
                  className="shadow-sm"
                >
                <CardHeader>
                    <CardTitle className="text-xl sm:text-2xl">{section.title}</CardTitle>
                </CardHeader>
                    <CardContent className="prose prose-sm max-w-none text-gray-700">
                        {section.content.map((paragraph, pIndex) => (
                        <div key={pIndex} className="mb-4 last:mb-0">
                            {paragraph}
                        </div>
                        ))}
                        {section.list && (
                        <ul className="list-disc pl-5 space-y-2 mt-4">
                            {section.list.map((item, i) => (
                            <li key={i}>{item}</li>
                            ))}
                        </ul>
                        )}
                    </CardContent>
                </Card>
            ))}
            <div className="mt-8 w-full border-t pt-4">
                    <div className="text-left mb-2">
                        <span className="text-sm text-muted-foreground">Page 2 of 5</span>
                    </div>
                    <div className="flex items-center justify-between">
                        <Link href="/info" className="text-sm font-medium text-primary hover:underline">
                            <ArrowLeft className="mr-1 h-4 w-4 inline" /> Previous
                        </Link>
                        <Link href="/info/payments" className="text-sm font-medium text-primary hover:underline">
                            Next <ArrowRight className="ml-1 h-4 w-4 inline" />
                        </Link>
                    </div>
                </div>
        </div>
      </main>
    </>
  );
}
