'use client';

import React, { Suspense } from 'react';
import { PrintableChangeInConditionForm } from '@/components/forms/PrintableChangeInConditionForm';
import { useSearchParams } from 'next/navigation';

function PrintableChangeInConditionContent() {
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const memberName = searchParams.get('memberName') || '';
  const memberMrn = searchParams.get('memberMrn') || '';
  const applicationId = searchParams.get('applicationId') || '';
  const languageParam = String(searchParams.get('lang') || 'en').toLowerCase();
  const language = languageParam === 'es' || languageParam === 'vi' ? languageParam : 'en';

  return (
    <PrintableChangeInConditionForm
      memberName={memberName}
      memberMrn={memberMrn}
      applicationId={applicationId}
      showPrintButton={true}
      language={language}
    />
  );
}

export default function PrintableChangeInConditionPage() {
  return (
    <div className="min-h-screen bg-gray-50 print:bg-white">
      <main className="container mx-auto py-8 px-4 print:p-0">
        <Suspense fallback={<div className="flex justify-center items-center h-64">Loading...</div>}>
          <PrintableChangeInConditionContent />
        </Suspense>
      </main>
    </div>
  );
}
