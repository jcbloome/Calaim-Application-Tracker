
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
    title: 'Managed Care Plans We Work With',
    content: [
      'Connections is currently contracted with Kaiser for the CS for Assisted Living Transitions.',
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
