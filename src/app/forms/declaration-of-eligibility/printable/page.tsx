'use client';

import React, { Suspense } from 'react';
import { PrintableDeclarationForm } from '@/components/forms/PrintableDeclarationForm';
import { useSearchParams } from 'next/navigation';
import { DECLARATION_OF_ELIGIBILITY_MOTHBALLED } from '@/lib/declaration-of-eligibility';

function PrintableDeclarationContent() {
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const memberName = searchParams.get('memberName') || '';
  const memberMrn = searchParams.get('memberMrn') || '';
  const applicationId = searchParams.get('applicationId') || '';

  if (DECLARATION_OF_ELIGIBILITY_MOTHBALLED) {
    return (
      <div className="mx-auto max-w-xl rounded-md border bg-white p-6 text-sm text-slate-700">
        <h1 className="text-lg font-semibold text-slate-900">Declaration of Eligibility</h1>
        <p className="mt-2">
          This form is mothballed for now and is not required from members. It will be restored when plan instructions are confirmed.
        </p>
      </div>
    );
  }

  return (
    <PrintableDeclarationForm
      memberName={memberName}
      memberMrn={memberMrn}
      applicationId={applicationId}
      showPrintButton={true}
    />
  );
}

export default function PrintableDeclarationOfEligibilityPage() {
  return (
    <div className="min-h-screen bg-gray-50 print:bg-white">
      <main className="container mx-auto py-8 px-4 print:p-0">
        <Suspense fallback={<div className="flex justify-center items-center h-64">Loading...</div>}>
          <PrintableDeclarationContent />
        </Suspense>
      </main>
    </div>
  );
}
