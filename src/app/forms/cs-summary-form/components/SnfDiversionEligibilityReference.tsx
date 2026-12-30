'use client';

import Link from 'next/link';
import {
  CHANGE_IN_CONDITION_FORM_NAME,
  SNF_DIVERSION_PAGE2_PATH,
} from '@/lib/change-in-condition-form';
import { snfDiversionLocationHint } from '../snf-diversion-criteria';

export function SnfDiversionEligibilityReference({
  currentLocation,
}: {
  currentLocation?: string | null;
}) {
  const locationHint = snfDiversionLocationHint(currentLocation);

  return (
    <div className="space-y-2 text-sm">
      <p>
        See{' '}
        <Link href={SNF_DIVERSION_PAGE2_PATH} className="font-medium text-primary underline" target="_blank">
          Program Information Page 2
        </Link>{' '}
        for the full SNF Diversion Eligibility Requirements, including the stricter state criteria.
      </p>
      <p>
        Every SNF Diversion application must include the {CHANGE_IN_CONDITION_FORM_NAME} form. A care
        professional, such as the primary physician or hospice nurse, must document the change in
        circumstance or medical condition and sign it. Family members and RCFE administrators cannot
        complete this form.
      </p>
      {locationHint ? <p className="text-muted-foreground">{locationHint}</p> : null}
    </div>
  );
}
