'use client';

import { useMemo } from 'react';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { computeCaspioPushReadiness } from './caspio-push-readiness';

/** Compact Push to Caspio checklist for the application page header (same rules as the dialog). */
export function CaspioPushReadinessStrip({ application }: { application: unknown }) {
  const { missingRequiredReadiness, readinessComplete } = useMemo(
    () => computeCaspioPushReadiness(application),
    [application]
  );
  const app = (application || {}) as Record<string, unknown>;
  if (app.caspioSent) return null;

  if (readinessComplete) {
    return (
      <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Ready to Push to Caspio
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="flex items-center gap-1 text-xs font-medium text-red-700">
        <CircleAlert className="h-3.5 w-3.5" />
        Before Push to Caspio ({missingRequiredReadiness.length}):
      </span>
      {missingRequiredReadiness.map((item) => (
        <span
          key={item.key}
          className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] text-red-800"
        >
          {item.label}
        </span>
      ))}
    </div>
  );
}
