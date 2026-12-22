import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import {
  ALFT_COMMENTARY_IMPORTANCE_HEADLINE,
  ALFT_COMMENTARY_IMPORTANCE_POINTS,
  ALFT_COMMENTARY_IMPORTANCE_SUMMARY,
  SW_TIER_DEFINITIONS_PATH,
} from '@/lib/alft-tier-recommendation';
import { cn } from '@/lib/utils';

/** Prominent reminder of why the ALFT commentary matters (SW instructions + form). */
export function AlftCommentaryImportanceNote({
  compact = false,
  className,
}: {
  /** Compact = headline + summary only (used inline on the form). */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-md border-2 border-amber-400 bg-amber-50 p-3 text-amber-950 print:hidden',
        className
      )}
      role="note"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="space-y-1.5">
          <div className="text-sm font-semibold">{ALFT_COMMENTARY_IMPORTANCE_HEADLINE}</div>
          <p className="text-xs leading-relaxed sm:text-sm">{ALFT_COMMENTARY_IMPORTANCE_SUMMARY}</p>
          {!compact ? (
            <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed sm:text-sm">
              {ALFT_COMMENTARY_IMPORTANCE_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          ) : null}
          <p className="text-xs">
            <Link href={SW_TIER_DEFINITIONS_PATH} target="_blank" className="font-semibold underline">
              Open Tier Level Descriptions
            </Link>{' '}
            for the wording to use for each tier.
          </p>
        </div>
      </div>
    </div>
  );
}
